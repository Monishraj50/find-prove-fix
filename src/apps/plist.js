// Reads Apple property lists, both as text (XML) and in the compact binary form.
function fromBinary(b) {
  const end = b.length - 32, offSize = b[end + 6], refSize = b[end + 7], top = Number(b.readBigUInt64BE(end + 16)), table = Number(b.readBigUInt64BE(end + 24));
  if (!(offSize >= 1 && offSize <= 8 && table < end && table + top * offSize < end)) throw new Error('Damaged property list');
  const num = (at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[at + i]; return v; };
  const read = (i, depth) => {
    if (depth > 40) throw new Error('Damaged property list');
    let at = num(table + i * offSize, offSize);
    const kind = b[at] >> 4;
    let n = b[at++] & 15;
    if (kind === 0) return n === 9 ? true : n === 8 ? false : null;
    if (kind === 1) return n === 3 ? Number(b.readBigInt64BE(at)) : num(at, 2 ** n); // only 8-byte numbers can be negative
    if (kind === 2) return n === 3 ? b.readDoubleBE(at) : b.readFloatBE(at);
    if (kind === 3) return new Date(978307200000 + b.readDoubleBE(at) * 1000);
    if (n === 15) { const size = 2 ** (b[at++] & 15); n = num(at, size); at += size; }
    if (kind === 4) return b.subarray(at, at + n);
    if (kind === 5) return b.toString('latin1', at, at + n);
    if (kind === 6) return Buffer.from(b.subarray(at, at + n * 2)).swap16().toString('utf16le');
    const ref = (k) => read(num(at + k * refSize, refSize), depth + 1);
    if (kind === 10 || kind === 12) return Array.from({ length: n }, (_, k) => ref(k));
    if (kind === 13) return Object.fromEntries(Array.from({ length: n }, (_, k) => [ref(k), ref(k + n)]));
    return null;
  };
  return read(top, 0);
}

const plain = (s) => s.replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(x?)([\da-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10))).replace(/&amp;/g, '&');
function fromXml(text) {
  const tokens = text.replace(/<!--.*?-->|<\?.*?\?>|<!DOCTYPE[^>]*>/gs, '').matchAll(/<(\/?)([a-z]+)[^>]*?(\/?)>([^<]*(?:<!\[CDATA\[.*?\]\]>[^<]*)*)/gs);
  const root = [], stack = [{ list: root }];
  for (const [, close, tag, empty, body] of tokens) {
    const top = stack[stack.length - 1];
    const put = (v) => { if (top.dict) { top.dict[top.key] = v; } else top.list.push(v); };
    if (tag === 'plist') continue;
    if (tag === 'dict' || tag === 'array') {
      if (close) { stack.pop(); continue; }
      const v = tag === 'dict' ? {} : [];
      put(v);
      if (!empty) stack.push(tag === 'dict' ? { dict: v } : { list: v });
    } else if (!close) {
      if (tag === 'key') top.key = plain(body);
      else put(tag === 'true' ? true : tag === 'false' ? false : empty ? '' : tag === 'integer' || tag === 'real' ? Number(body) : tag === 'date' ? new Date(body.trim()) : tag === 'data' ? Buffer.from(body, 'base64') : plain(body));
    }
  }
  if (!root.length) throw new Error('Damaged property list');
  return root[0];
}
const parsePlist = (b) => (b.toString('latin1', 0, 8) === 'bplist00' ? fromBinary(b) : fromXml(b.toString('utf8')));
module.exports = { parsePlist };
