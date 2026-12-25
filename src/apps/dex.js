// Reads Android program code (DEX): classes, texts, and every place where a chosen function is called,
// together with the fixed values it is called with. That way "setAllowFileAccess(false)" is not reported.
// Most apps still name their source files and lines, so a place can be shown as "Main.java, line 42".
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
    const o = oClasses + i * 32, sup = b.readUInt32LE(o + 8), faces = b.readUInt32LE(o + 12), data = b.readUInt32LE(o + 24), c = { name: type(b.readUInt32LE(o)), parent: sup === NONE ? '' : type(sup), interfaces: [], methods: [], at: o };
    if (faces) for (let k = 0; k < b.readUInt32LE(faces); k++) c.interfaces.push(type(b.readUInt16LE(faces + 4 + k * 2)));
    if (data) {
      p = data;
      const [fixed, own, direct, virtual] = [uleb(), uleb(), uleb(), uleb()];
      for (let k = 0; k < (fixed + own) * 2; k++) uleb();
      for (const n of [direct, virtual]) for (let k = 0, id = 0; k < n; k++) { id += uleb(); uleb(); c.methods.push({ id, code: uleb() }); }
    }
    classes.push(c);
  }
  const field = (i) => string(b.readUInt32LE(b.readUInt32LE(0x54) + i * 8 + 4));
  return { b, nStrings, nTypes, nMethods, classes, string, type, proto, method, field };
}

/** Reads one number after the other from this place on. */
const reader = (b, p) => {
  const uleb = () => { let v = 0, s = 0, c; do { c = b[p++]; v |= (c & 0x7f) << s; s += 7; } while (c & 0x80 && s < 35); return v >>> 0; };
  const sleb = () => { let v = 0, s = 0, c; do { c = b[p++]; v |= (c & 0x7f) << s; s += 7; } while (c & 0x80 && s < 35); return c & 0x40 && s < 32 ? v | (-1 << s) : v; };
  return { uleb, sleb, byte: () => b[p++], skip: (n) => { p += n; } };
};
/** The name of the source file of a class, or '' when the app was made without it. Programs that shorten code write something else there. */
const sourceOf = (dex, c) => { const i = dex.b.readUInt32LE(c.at + 16), name = i === NONE ? '' : dex.string(i); return /\.(java|kt|scala|groovy)$/.test(name) ? name : ''; };
/** The line in the source file that this instruction was made from. Before the first known place it is that of the first one. undefined: the app does not say it. */
function lineAt(dex, code, u) {
  const from = dex.b.readUInt32LE(code + 8);
  if (!from) return undefined;
  const r = reader(dex.b, from);
  let line = r.uleb(), address = 0, found;
  for (let n = r.uleb(); n > 0; n--) r.uleb(); // names of the parameters
  for (let i = 0; i < 1e5; i++) {
    const op = r.byte();
    if (op === 0 || op === undefined) break;
    if (op === 1) address += r.uleb();
    else if (op === 2) line += r.sleb();
    else if (op === 3 || op === 4) for (let k = 0; k < op; k++) r.uleb();
    else if (op === 5 || op === 6 || op === 9) r.uleb();
    else if (op >= 10) {
      line += ((op - 10) % 15) - 4; address += Math.floor((op - 10) / 15);
      if (address > u) return found ?? line;
      found = line;
    }
  }
  return found;
}
/** Fixed texts that a class keeps under a name: [[name, number of the text]]. */
function constants(dex, c) {
  const { b } = dex, data = b.readUInt32LE(c.at + 24), values = b.readUInt32LE(c.at + 28), out = [];
  if (!data || !values) return out;
  const f = reader(b, data), names = [], v = reader(b, values);
  const fixed = f.uleb(); f.uleb(); f.uleb(); f.uleb();
  for (let k = 0, id = 0; k < fixed; k++) { id += f.uleb(); f.uleb(); names.push(id); }
  for (let k = 0, n = v.uleb(); k < n && k < names.length; k++) {
    const head = v.byte(), kind = head & 31, size = (head >> 5) + 1;
    if (kind === 0x1c || kind === 0x1d || head === undefined) break; // lists do not hold what is looked for here
    if (kind === 0x1e || kind === 0x1f) continue;
    let value = 0;
    for (let i = 0; i < size; i++) value += v.byte() * 2 ** (8 * i);
    if (kind === 0x17) out.push([dex.field(names[k]), value]);
  }
  return out;
}

/** Short methods that do nothing or always answer the same: 'nothing', 0, 1, or undefined. */
function fixedAnswer(dex, code) {
  if (!code) return undefined;
  const { b } = dex, size = b.readUInt32LE(code + 12), at = code + 16;
  if (size === 1 && b[at] === 0x0e) return 'nothing';
  if (size === 2 && b[at] === 0x12 && b[at + 2] === 0x0f) return b[at + 1] >> 4;
  return undefined;
}

/** Length of the instruction at this place. Tables of data stand between the instructions. */
function lengthOf(b, at) {
  const op = b[at], kind = b[at + 1];
  if (op !== 0 || !kind) return LENGTH[op];
  const count = b.readUInt16LE(at + 2);
  return kind === 1 ? count * 2 + 4 : kind === 2 ? count * 4 + 2 : kind === 3 ? Math.ceil((count * b.readUInt32LE(at + 4)) / 2) + 4 : 1;
}
/** Every text that a method uses: visit(number of the text, place). */
function textsOf(dex, code, visit) {
  const { b } = dex, units = b.readUInt32LE(code + 12), start = code + 16;
  for (let u = 0; u < units; u += lengthOf(b, start + u * 2)) { const at = start + u * 2; if (b[at] === 0x1a) visit(b.readUInt16LE(at + 2), u); else if (b[at] === 0x1b) visit(b.readUInt32LE(at + 2), u); }
}
/** The places in a method where the instruction at "u" can jump to. */
function targets(b, start, u) {
  const at = start + u * 2, op = b[at];
  if (op === 0x28) return [u + b.readInt8(at + 1)];
  if (op === 0x29 || (op >= 0x32 && op <= 0x3d)) return [u + b.readInt16LE(at + 2)];
  if (op === 0x2a) return [u + b.readInt32LE(at + 2)];
  if (op !== 0x2b && op !== 0x2c) return [];
  const table = at + b.readInt32LE(at + 2) * 2, count = b.readUInt16LE(table + 2), first = table + (op === 0x2b ? 8 : 4 + count * 4);
  return Array.from({ length: count }, (_, k) => u + b.readInt32LE(first + k * 4));
}

/**
 * Calls visit({ owner, name, args, caller, types, fixed, place }) for each call of a wanted function. fixed: it needs no object. place: for lineAt().
 * wanted: Map(name -> true). args holds known fixed values: numbers, texts or { from: text }.
 * A value counts as known only if it is the same on every way through the method.
 */
function findCalls(dex, wanted, visit) {
  const { b } = dex, watch = new Array(dex.nMethods);
  let any = false;
  for (let i = 0; i < dex.nMethods; i++) {
    const m = dex.method(i);
    if (wanted.has(m.name) || (m.name === '<init>' && wanted.has(m.owner))) { watch[i] = { ...m, ...dex.proto(m.proto) }; any = true; }
  }
  if (!any) return;
  const invoke = (op) => op >= 0x6e && op <= 0x78 && op !== 0x73;
  for (const c of dex.classes) for (const m of c.methods) {
    if (!m.code) continue;
    const units = b.readUInt32LE(m.code + 12), start = m.code + 16;
    for (let u = 0; u < units; u += lengthOf(b, start + u * 2)) if (invoke(b[start + u * 2]) && watch[b.readUInt16LE(start + u * 2 + 2)]) { follow(c, m, start, units); break; }
  }

  function follow(c, m, start, units) {
    const steps = [], loops = new Map(), waiting = new Map(); // all instructions, jumps back, and what is known at jumps forward
    const same = (x, y) => x === y || (x?.from !== undefined && x.from === y?.from);
    for (let u = 0; u < units; u += lengthOf(b, start + u * 2)) steps.push(u);
    for (const u of steps) for (const to of targets(b, start, u)) if (to <= u) loops.set(to, Math.max(loops.get(to) ?? 0, u));
    let regs = new Map(), last; // last: what the previous call gave back, when it was made from a fixed text
    steps.forEach((u, i) => {
      const at = start + u * 2, op = b[at], aa = b[at + 1], a = aa & 15;
      for (const other of waiting.get(u) || []) { if (!regs) regs = other; else for (const [r, v] of regs) if (!same(v, other.get(r))) regs.delete(r); }
      regs ||= new Map();
      if (loops.has(u)) for (let k = i; k < steps.length && steps[k] <= loops.get(u); k++) { const x = b[start + steps[k] * 2 + 1]; if (b[start + steps[k] * 2]) for (const r of [x, x & 15, x + 1, (x & 15) + 1]) regs.delete(r); }
      if (invoke(op)) {
        const id = b.readUInt16LE(at + 2), first = b.readUInt16LE(at + 4), range = op >= 0x74, count = range ? aa : aa >> 4;
        const list = Array.from({ length: count }, (_, k) => (range ? first + k : k < 4 ? (first >> (k * 4)) & 15 : a));
        const args = list.map((r) => regs.get(r)), text = args.find((x) => typeof x === 'string' || x?.from !== undefined);
        last = text === undefined ? undefined : { from: text.from ?? text };
        if (watch[id]) visit({ ...watch[id], types: watch[id].args, args, caller: c.name, fixed: op === 0x71 || op === 0x77, place: { dex, c, m, u } });
      } else if (op === 0x12) regs.set(a, (aa << 24) >> 28);
      else if (op === 0x13) regs.set(aa, b.readInt16LE(at + 2));
      else if (op === 0x14) regs.set(aa, b.readInt32LE(at + 2));
      else if (op === 0x15) regs.set(aa, b.readInt16LE(at + 2) << 16);
      else if (op === 0x1a || op === 0x1b) regs.set(aa, dex.string(op === 0x1a ? b.readUInt16LE(at + 2) : b.readUInt32LE(at + 2)));
      else if (op === 0x0c) { if (last) regs.set(aa, last); else regs.delete(aa); }
      else if (op === 0x07 || op === 0x01) { const v = regs.get(aa >> 4); if (v === undefined) regs.delete(a); else regs.set(a, v); }
      else if (op === 0x0d) regs.clear(); // the start of a "catch": it can be reached from many places
      else if (!(op >= 0x27 && op <= 0x2c) && !(op >= 0x32 && op <= 0x3d) && op !== 0x0e && op !== 0x0f && op !== 0) { regs.delete(aa); regs.delete(a); regs.delete(aa + 1); regs.delete(a + 1); }
      for (const to of targets(b, start, u)) if (to > u) waiting.set(to, [...(waiting.get(to) || []), new Map(regs)]);
      if ((op >= 0x0e && op <= 0x11) || (op >= 0x27 && op <= 0x2a)) regs = null; // nothing goes on to the next line after "return", "throw" and "goto"
    });
  }
}

const nice = (t) => t.replace(/^L|;$/g, '').replace(/\//g, '.');
module.exports = { readDex, findCalls, fixedAnswer, nice, sourceOf, lineAt, constants, textsOf };
