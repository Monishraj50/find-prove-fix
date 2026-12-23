// Minimal reader for Android binary XML (the format of AndroidManifest.xml inside an APK).
// Attribute names can be stripped by obfuscators, so known ones are resolved by resource id.
const ATTR = {
  0x01010001: 'label', 0x01010003: 'name', 0x01010006: 'permission', 0x0101000f: 'debuggable', 0x01010010: 'exported',
  0x0101020c: 'minSdkVersion', 0x0101021b: 'versionCode', 0x0101021c: 'versionName', 0x01010270: 'targetSdkVersion',
  0x01010280: 'allowBackup', 0x010104ec: 'usesCleartextTraffic', 0x01010527: 'networkSecurityConfig',
};

function readStrings(b, at) {
  const count = b.readUInt32LE(at + 8);
  const utf8 = (b.readUInt32LE(at + 16) & 0x100) !== 0;
  const base = at + b.readUInt32LE(at + 20);
  const header = b.readUInt16LE(at + 2);
  const out = [];
  for (let i = 0; i < count; i++) {
    let p = base + b.readUInt32LE(at + header + i * 4);
    if (utf8) {
      p += b[p] & 0x80 ? 2 : 1;
      let len = b[p++];
      if (len & 0x80) len = ((len & 0x7f) << 8) | b[p++];
      out.push(b.toString('utf8', p, p + len));
    } else {
      let len = b.readUInt16LE(p); p += 2;
      if (len & 0x8000) { len = ((len & 0x7fff) << 16) | b.readUInt16LE(p); p += 2; }
      out.push(b.toString('utf16le', p, p + len * 2));
    }
  }
  return out;
}

/** Returns the root node: { tag, attrs, children } */
function parseAxml(b) {
  if (b.length < 8 || b.readUInt16LE(0) !== 0x0003) throw new Error('AndroidManifest.xml is not valid binary XML');
  let strings = [], ids = [], root = null;
  const stack = [];
  for (let at = b.readUInt16LE(2); at + 8 <= b.length; ) {
    const type = b.readUInt16LE(at), header = b.readUInt16LE(at + 2), size = b.readUInt32LE(at + 4);
    if (size < 8) throw new Error('Corrupt AndroidManifest.xml');
    if (type === 0x0001) strings = readStrings(b, at);
    else if (type === 0x0180) for (let p = at + header; p < at + size; p += 4) ids.push(b.readUInt32LE(p));
    else if (type === 0x0102) {
      const ext = at + header;
      const node = { tag: strings[b.readUInt32LE(ext + 4)], attrs: {}, children: [] };
      const start = b.readUInt16LE(ext + 8), step = b.readUInt16LE(ext + 10), n = b.readUInt16LE(ext + 12);
      for (let i = 0; i < n; i++) {
        const a = ext + start + i * step;
        const nameIdx = b.readUInt32LE(a + 4), kind = b[a + 15], data = b.readUInt32LE(a + 16);
        const name = ATTR[ids[nameIdx]] || strings[nameIdx];
        node.attrs[name] = kind === 0x03 ? strings[data] : kind === 0x12 ? data !== 0 : kind === 0x01 ? '@0x' + data.toString(16) : data;
      }
      if (stack.length) stack[stack.length - 1].children.push(node); else root = node;
      stack.push(node);
    } else if (type === 0x0103) stack.pop();
    at += size;
  }
  if (!root) throw new Error('AndroidManifest.xml is empty');
  return root;
}
module.exports = { parseAxml };
