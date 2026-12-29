// Reads compiled program files: Android libraries (ELF) and iPhone programs (Mach-O).
const { parsePlist } = require('./plist');

/** Facts about one Android library, or null when the file is something else. */
function readElf(b) {
  if (b.length < 64 || b.readUInt32BE(0) !== 0x7f454c46) return null;
  const wide = b[4] === 2, n = (o) => (wide ? Number(b.readBigUInt64LE(o)) : b.readUInt32LE(o));
  const ph = n(wide ? 32 : 28), sh = n(wide ? 40 : 32), phSize = b.readUInt16LE(wide ? 54 : 42), phCount = b.readUInt16LE(wide ? 56 : 44), shSize = b.readUInt16LE(wide ? 58 : 46), shCount = b.readUInt16LE(wide ? 60 : 48), names = b.readUInt16LE(wide ? 62 : 50);
  const out = { wide, align: Infinity, relro: false, runnableStack: false, sections: [] };
  for (let i = 0, at = ph; i < phCount && at + phSize <= b.length; i++, at += phSize) {
    const type = b.readUInt32LE(at), flags = b.readUInt32LE(at + (wide ? 4 : 24));
    if (type === 1) out.align = Math.min(out.align, n(at + (wide ? 48 : 28)) || 1);
    if (type === 0x6474e552) out.relro = true;
    if (type === 0x6474e551 && flags & 1) out.runnableStack = true;
  }
  if (sh && sh + shCount * shSize <= b.length && names < shCount) {
    const table = n(sh + names * shSize + (wide ? 24 : 16));
    for (let i = 0; i < shCount; i++) { const s = table + b.readUInt32LE(sh + i * shSize); out.sections.push(b.toString('latin1', s, b.indexOf(0, s))); }
  }
  out.symbols = out.sections.some((s) => s === '.symtab' || s.startsWith('.debug_'));
  out.guarded = b.includes('__stack_chk_fail');
  return out;
}

const CPU = { 0x0100000c: 'arm64', 12: 'armv7', 0x01000007: 'x86_64', 7: 'i386' };
const version = (v) => `${v >>> 16}.${(v >> 8) & 255}${v & 255 ? `.${v & 255}` : ''}`;

function readSlice(b) {
  const magic = b.length > 32 ? b.readUInt32LE(0) : 0, wide = magic === 0xfeedfacf;
  if (!wide && magic !== 0xfeedface) return null;
  const out = { cpu: CPU[b.readUInt32LE(4)] || 'other', movable: !!(b.readUInt32LE(24) & 0x200000), encrypted: false, libraries: [], symbols: [], entitlements: null, bytes: b };
  for (let i = 0, at = wide ? 32 : 28; i < b.readUInt32LE(16) && at + 8 <= b.length; i++) {
    const cmd = b.readUInt32LE(at) & 0x7fffffff, size = b.readUInt32LE(at + 4);
    if (size < 8) break;
    if ((cmd === 0x21 || cmd === 0x2c) && b.readUInt32LE(at + 16)) out.encrypted = true;
    if (cmd === 0x25) Object.assign(out, { minOs: version(b.readUInt32LE(at + 8)), sdk: version(b.readUInt32LE(at + 12)) });
    if (cmd === 0x32) Object.assign(out, { platform: b.readUInt32LE(at + 8), minOs: version(b.readUInt32LE(at + 12)), sdk: version(b.readUInt32LE(at + 16)) });
    if ([0x0c, 0x18].includes(cmd)) out.libraries.push(b.toString('latin1', at + b.readUInt32LE(at + 8), at + size).replace(/\0.*$/s, ''));
    if (cmd === 0x02) {
      const [symbols, count, text, length] = [8, 12, 16, 20].map((o) => b.readUInt32LE(at + o)), step = wide ? 16 : 12;
      for (let k = 0; k < count && symbols + (k + 1) * step <= b.length; k++) {
        const s = symbols + k * step, name = b.readUInt32LE(s);
        if (name && name < length && !(b[s + 4] & 0xe0)) out.symbols.push([b.toString('latin1', text + name, b.indexOf(0, text + name)), (b[s + 4] & 0x0e) === 0]);
      }
    }
    if (cmd === 0x1d) {
      const sig = b.readUInt32LE(at + 8);
      out.signed = true;
      if (sig + 12 < b.length && b.readUInt32BE(sig) === 0xfade0cc0) for (let k = 0; k < b.readUInt32BE(sig + 8); k++) {
        const blob = sig + b.readUInt32BE(sig + 16 + k * 8);
        if (blob + 8 < b.length && b.readUInt32BE(blob) === 0xfade7171) { try { out.entitlements = parsePlist(b.subarray(blob + 8, blob + b.readUInt32BE(blob + 4))); } catch { /* unreadable: treated as unknown */ } }
      }
    }
    at += size;
  }
  out.imports = new Set(out.symbols.filter((s) => s[1]).map((s) => s[0]));
  out.local = out.symbols.length - out.imports.size;
  return out;
}

/** All processor versions inside one iPhone program, or null when the file is something else. */
function readMacho(b) {
  if (b.length < 32) return null;
  if (b.readUInt32BE(0) !== 0xcafebabe) { const one = readSlice(b); return one && [one]; }
  const out = [];
  for (let i = 0; i < Math.min(b.readUInt32BE(4), 8); i++) { const at = 8 + i * 20, o = b.readUInt32BE(at + 8), s = readSlice(b.subarray(o, o + b.readUInt32BE(at + 12))); if (s) out.push(s); }
  return out.length ? out : null;
}
module.exports = { readElf, readMacho };
