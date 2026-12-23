// Reads Android program code (DEX): classes, texts, and every place where a chosen function is called,
// together with the fixed values it is called with. That way "setAllowFileAccess(false)" is not reported.
const NONE = 0xffffffff;

/** Length of every instruction in 16-bit units, from the official list of Dalvik instructions. */
const LENGTH = new Uint8Array(256).fill(1);
const len = (n, ...ranges) => ranges.forEach(([a, b = a]) => LENGTH.fill(n, a, b + 1));
len(2, [0x02], [0x05], [0x08], [0x13], [0x15], [0x16], [0x19], [0x1a], [0x1c], [0x1f, 0x20], [0x22, 0x23], [0x29], [0x2d, 0x3d], [0x44, 0x6d], [0x90, 0xaf], [0xd0, 0xe2], [0xfe, 0xff]);
len(3, [0x03], [0x06], [0x09], [0x14], [0x17], [0x1b], [0x24, 0x26], [0x2a, 0x2c], [0x6e, 0x72], [0x74, 0x78], [0xfc, 0xfd]);
len(4, [0xfa, 0xfb]);
len(5, [0x18]);

function readDex(b) {
  if (b.toString('latin1', 0, 4) !== 'dex\n') throw new Error('Damaged program file (DEX)');
  const at = (o) => [b.readUInt32LE(o), b.readUInt32LE(o + 4)];
  const [nStrings, oStrings] = at(0x38), [nTypes, oTypes] = at(0x40), [, oProtos] = at(0x48), [nMethods, oMethods] = at(0x58), [nClasses, oClasses] = at(0x60);
  let p = 0;
  const uleb = () => { let v = 0, s = 0, c; do { c = b[p++]; v |= (c & 0x7f) << s; s += 7; } while (c & 0x80 && s < 35); return v >>> 0; };
  const cache = new Array(nStrings);
  const string = (i) => {
    if (cache[i] === undefined) { p = b.readUInt32LE(oStrings + i * 4); uleb(); cache[i] = b.toString('utf8', p, b.indexOf(0, p)); }
    return cache[i];
  };
  const type = (i) => string(b.readUInt32LE(oTypes + i * 4));
  const proto = (i) => {
    const o = oProtos + i * 12, list = b.readUInt32LE(o + 8), args = [];
    if (list) for (let k = 0; k < b.readUInt32LE(list); k++) args.push(type(b.readUInt16LE(list + 4 + k * 2)));
    return { args, returns: type(b.readUInt32LE(o + 4)) };
  };
  const method = (i) => { const o = oMethods + i * 8; return { owner: type(b.readUInt16LE(o)), name: string(b.readUInt32LE(o + 4)), proto: b.readUInt16LE(o + 2) }; };

  const classes = [];
  for (let i = 0; i < nClasses; i++) {
    const o = oClasses + i * 32, sup = b.readUInt32LE(o + 8), faces = b.readUInt32LE(o + 12), data = b.readUInt32LE(o + 24), c = { name: type(b.readUInt32LE(o)), parent: sup === NONE ? '' : type(sup), interfaces: [], methods: [] };
    if (faces) for (let k = 0; k < b.readUInt32LE(faces); k++) c.interfaces.push(type(b.readUInt16LE(faces + 4 + k * 2)));
    if (data) {
      p = data;
      const [fixed, own, direct, virtual] = [uleb(), uleb(), uleb(), uleb()];
      for (let k = 0; k < (fixed + own) * 2; k++) uleb();
      for (const n of [direct, virtual]) for (let k = 0, id = 0; k < n; k++) { id += uleb(); uleb(); c.methods.push({ id, code: uleb() }); }
    }
    classes.push(c);
  }
  return { b, nStrings, nTypes, nMethods, classes, string, type, proto, method };
}

/** Short methods that do nothing or always answer the same: 'nothing', 0, 1, or undefined. */
function fixedAnswer(dex, code) {
  if (!code) return undefined;
  const { b } = dex, size = b.readUInt32LE(code + 12), at = code + 16;
  if (size === 1 && b[at] === 0x0e) return 'nothing';
  if (size === 2 && b[at] === 0x12 && b[at + 2] === 0x0f) return b[at + 1] >> 4;
  return undefined;
}

/**
 * Calls visit({ owner, name, args, caller }) for each call of a wanted function.
 * wanted: Map(name -> true). args holds known fixed values: numbers, texts or { from: text }.
 */
function findCalls(dex, wanted, visit) {
  const { b } = dex, watch = new Array(dex.nMethods);
  let any = false;
  for (let i = 0; i < dex.nMethods; i++) {
    const m = dex.method(i);
    if (wanted.has(m.name) || (m.name === '<init>' && wanted.has(m.owner))) { watch[i] = { ...m, ...dex.proto(m.proto) }; any = true; }
  }
  if (!any) return;
  for (const c of dex.classes) for (const m of c.methods) {
    if (!m.code) continue;
    const units = b.readUInt32LE(m.code + 12), start = m.code + 16, regs = new Map();
    let last; // what the previous call gave back, when it was made from a fixed text
    for (let u = 0; u < units;) {
      const at = start + u * 2, op = b[at], aa = b[at + 1], a = aa & 15;
      let n = LENGTH[op];
      if (op === 0 && aa) { // data tables between the instructions
        const count = b.readUInt16LE(at + 2);
        n = aa === 1 ? count * 2 + 4 : aa === 2 ? count * 4 + 2 : aa === 3 ? Math.ceil((count * b.readUInt32LE(at + 4)) / 2) + 4 : 1;
        if (aa === 3) n = Math.ceil((count * b.readUInt32LE(at + 4)) / 2) + 4;
      } else if (op >= 0x6e && op <= 0x78 && op !== 0x73) {
        const id = b.readUInt16LE(at + 2), first = b.readUInt16LE(at + 4), range = op >= 0x74, count = range ? aa : aa >> 4;
        const list = Array.from({ length: count }, (_, k) => (range ? first + k : k < 4 ? (first >> (k * 4)) & 15 : a));
        const args = list.map((r) => regs.get(r)), text = args.find((x) => typeof x === 'string' || x?.from !== undefined);
        last = text === undefined ? undefined : { from: text.from ?? text };
        if (watch[id]) visit({ ...watch[id], args, caller: c.name, method: m.id });
      } else if (op === 0x12) regs.set(a, (aa << 24) >> 28);
      else if (op === 0x13) regs.set(aa, b.readInt16LE(at + 2));
      else if (op === 0x14) regs.set(aa, b.readInt32LE(at + 2));
      else if (op === 0x15) regs.set(aa, b.readInt16LE(at + 2) << 16);
      else if (op === 0x1a || op === 0x1b) regs.set(aa, dex.string(op === 0x1a ? b.readUInt16LE(at + 2) : b.readUInt32LE(at + 2)));
      else if (op === 0x0c) { if (last) regs.set(aa, last); else regs.delete(aa); }
      else if (op === 0x07 || op === 0x01) { const v = regs.get(aa >> 4); if (v === undefined) regs.delete(a); else regs.set(a, v); }
      else if (!(op >= 0x27 && op <= 0x2a) && !(op >= 0x32 && op <= 0x3d) && op !== 0x0e && op !== 0x0f) { regs.delete(aa); regs.delete(a); regs.delete(aa + 1); regs.delete(a + 1); }
      u += n;
    }
  }
}

const nice = (t) => t.replace(/^L|;$/g, '').replace(/\//g, '.');
module.exports = { readDex, findCalls, fixedAnswer, nice };
