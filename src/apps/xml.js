// Readers for the two compiled forms of Android XML: binary (inside an APK) and protobuf (inside an App Bundle).
// Both return the same tree: { tag, attrs, children, ns }. ns: what stands before the name of an attribute, if it is not "android:".
// Names are read by attribute number first, because obfuscators often remove the text.
const ATTR = {
  0x01010000: 'theme', 0x01010001: 'label', 0x01010002: 'icon', 0x01010003: 'name', 0x01010006: 'permission', 0x01010007: 'readPermission', 0x01010008: 'writePermission',
  0x01010009: 'protectionLevel', 0x0101000e: 'enabled', 0x0101000f: 'debuggable', 0x01010010: 'exported', 0x01010018: 'authorities', 0x0101001b: 'grantUriPermissions',
  0x0101001d: 'launchMode', 0x0101001e: 'screenOrientation', 0x01010024: 'value', 0x01010025: 'resource', 0x01010026: 'mimeType', 0x01010027: 'scheme', 0x01010028: 'host',
  0x0101002a: 'path', 0x0101002b: 'pathPrefix', 0x0101002c: 'pathPattern', 0x01010095: 'textSize', 0x010100d0: 'id', 0x010100e5: 'clickable', 0x010100f4: 'layout_width',
  0x010100f5: 'layout_height', 0x01010119: 'src', 0x0101013f: 'minWidth', 0x01010140: 'minHeight', 0x0101014f: 'text', 0x01010150: 'hint', 0x01010202: 'targetActivity',
  0x0101020c: 'minSdkVersion', 0x0101021b: 'versionCode', 0x0101021c: 'versionName', 0x01010220: 'inputType', 0x0101026f: 'onClick', 0x01010270: 'targetSdkVersion',
  0x01010271: 'maxSdkVersion', 0x01010272: 'testOnly', 0x01010273: 'contentDescription', 0x01010280: 'allowBackup', 0x01010281: 'glEsVersion', 0x0101028e: 'required',
  0x010103aa: 'importantForAccessibility', 0x010103af: 'supportsRtl', 0x010103c6: 'labelFor', 0x010104ea: 'extractNativeLibs', 0x010104eb: 'fullBackupContent',
  0x010104ec: 'usesCleartextTraffic', 0x010104ee: 'autoVerify', 0x010104f6: 'resizeableActivity', 0x01010527: 'networkSecurityConfig', 0x01010599: 'foregroundServiceType',
  0x01010644: 'usesPermissionFlags', 0x0101063e: 'dataExtractionRules', 0x0101065b: 'localeConfig', 0x0101066c: 'enableOnBackInvokedCallback',
};
const UNITS = ['px', 'dp', 'sp', 'pt', 'in', 'mm'];

/** Android stores sizes as a 24-bit number with a movable point, plus the unit. */
const dimension = (data) => `${+((data & 0xffffff00) * [1 / 256, 1 / 32768, 1 / 8388608, 1 / 2147483648][(data >> 4) & 3]).toFixed(2)}${UNITS[data & 15] || ''}`;

function readStrings(b, at) {
  const count = b.readUInt32LE(at + 8), utf8 = (b.readUInt32LE(at + 16) & 0x100) !== 0;
  const base = at + b.readUInt32LE(at + 20), header = b.readUInt16LE(at + 2), out = [];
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

/** One stored value as text, number or yes/no. References look like "@0x7f010001". */
function readValue(kind, data, strings) {
  if (kind === 0x03) return strings[data];
  if (kind === 0x12) return data !== 0;
  if (kind === 0x01 || kind === 0x07) return `@0x${data.toString(16)}`;
  if (kind === 0x02 || kind === 0x08) return `?0x${data.toString(16)}`;
  if (kind === 0x05) return dimension(data | 0);
  return kind === 0x10 ? data | 0 : data;
}

const space = (node, key, address) => { if (!/\/res\/android$/.test(address || '')) (node.ns ||= {})[key] = address ? 'app:' : ''; };
function parseBinary(b) {
  let strings = [], ids = [], root = null;
  const stack = [];
  for (let at = b.readUInt16LE(2); at + 8 <= b.length;) {
    const type = b.readUInt16LE(at), header = b.readUInt16LE(at + 2), size = b.readUInt32LE(at + 4);
    if (size < 8) throw new Error('This file has a damaged XML file inside');
    if (type === 0x0001) strings = readStrings(b, at);
    else if (type === 0x0180) for (let p = at + header; p < at + size; p += 4) ids.push(b.readUInt32LE(p));
    else if (type === 0x0102) {
      const ext = at + header, node = { tag: strings[b.readUInt32LE(ext + 4)], attrs: {}, children: [] };
      const start = b.readUInt16LE(ext + 8), step = b.readUInt16LE(ext + 10), n = b.readUInt16LE(ext + 12);
      for (let i = 0; i < n; i++) {
        const a = ext + start + i * step, name = b.readUInt32LE(a + 4), key = ATTR[ids[name]] || strings[name] || `0x${(ids[name] || 0).toString(16)}`;
        node.attrs[key] = readValue(b[a + 15], b.readUInt32LE(a + 16), strings);
        space(node, key, strings[b.readUInt32LE(a)]);
      }
      if (stack.length) stack[stack.length - 1].children.push(node); else root = node;
      stack.push(node);
    } else if (type === 0x0104 && stack.length) stack[stack.length - 1].text = (stack[stack.length - 1].text || '') + strings[b.readUInt32LE(at + header)].trim();
    else if (type === 0x0103) stack.pop();
    at += size;
  }
  if (!root) throw new Error('This file has an empty XML file inside');
  return root;
}

/** Reads any protobuf message into { fieldNumber: [values] }. Nested messages stay as bytes until they are read. */
function proto(b) {
  const out = {};
  let at = 0;
  const varint = () => {
    let v = 0n, shift = 0n, c;
    do { c = b[at++]; v |= BigInt(c & 0x7f) << shift; shift += 7n; } while (c & 0x80 && at < b.length);
    return Number(shift > 63n ? BigInt.asIntN(64, v) : v); // ten bytes long means a negative number
  };
  while (at < b.length) {
    const key = varint(), field = Math.floor(key / 8), wire = key & 7;
    let v;
    if (wire === 0) v = varint();
    else if (wire === 2) { const n = varint(); v = b.subarray(at, at + n); at += n; }
    else if (wire === 5) { v = b.readUInt32LE(at); at += 4; } else if (wire === 1) { v = b.readBigUInt64LE(at); at += 8; }
    else throw new Error('This file has a damaged part inside');
    (out[field] = out[field] || []).push(v);
  }
  return out;
}

/** A number, size or yes/no in protobuf form (message "Primitive"). */
function primitive(b) {
  const p = proto(b), v = (n) => p[n]?.[0];
  if (p[13]) return dimension(v(13) | 0);
  if (p[8]) return !!v(8);
  if (p[6]) return v(6) | 0;
  if (p[3]) { const f = Buffer.alloc(4); f.writeUInt32LE(v(3)); return f.readFloatLE(); }
  return v(7) ?? v(9) ?? v(10) ?? v(11) ?? v(12) ?? null;
}

function parseProto(bytes) {
  const read = (node) => {
    const [e] = proto(node)[1] || [];
    if (!e) return null; // only text
    const m = proto(e), out = { tag: String(m[3]?.[0] ?? ''), attrs: {}, children: (m[5] || []).map(read).filter(Boolean) };
    const text = (m[5] || []).map((c) => String(proto(c)[2]?.[0] ?? '')).join('').trim();
    if (text) out.text = text;
    for (const raw of m[4] || []) {
      const a = proto(raw), text = String(a[3]?.[0] ?? '');
      const item = a[6] ? proto(a[6][0]) : {}, ref = item[1] && proto(item[1][0]);
      const key = ATTR[a[5]?.[0]] || String(a[2]?.[0]);
      space(out, key, String(a[1]?.[0] ?? ''));
      out.attrs[key] = ref ? `${ref[1]?.[0] ? '?' : '@'}0x${(ref[2]?.[0] || 0).toString(16)}` : item[7] ? primitive(item[7][0]) : text;
    }
    return out;
  };
  const root = read(bytes);
  if (!root) throw new Error('This file has an empty XML file inside');
  return root;
}

const parseXml = (b) => (b.length > 8 && b.readUInt16LE(0) === 3 && b.readUInt16LE(2) === 8 ? parseBinary(b) : parseProto(b));
const kids = (n, tag) => (n ? n.children.filter((c) => c.tag === tag) : []);
/** Visits a node and everything inside it. */
const walk = (n, fn, parent = null) => { fn(n, parent); n.children.forEach((c) => walk(c, fn, n)); };

module.exports = { parseXml, readStrings, readValue, proto, primitive, kids, walk };
