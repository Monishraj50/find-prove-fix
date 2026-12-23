// Reads the resource table of an Android app: texts, translations, and which file belongs to which name.
const { readStrings, readValue, proto, primitive } = require('./xml');

// Two letters, or three letters (languages) or digits (regions, "es-419") packed into two bytes.
const letters = (b, at, base = 97) => {
  if (!b[at]) return '';
  if (!(b[at] & 0x80)) return b.toString('latin1', at, at + 2);
  return [b[at + 1] & 0x1f, ((b[at + 1] & 0xe0) >> 5) + ((b[at] & 3) << 3), (b[at] & 0x7c) >> 2].map((x) => String.fromCharCode(base + x)).join('');
};

function fromBinary(b, add) {
  let strings = [];
  for (let at = b.readUInt16LE(2); at + 8 <= b.length;) {
    const type = b.readUInt16LE(at), header = b.readUInt16LE(at + 2), size = b.readUInt32LE(at + 4);
    if (size < 8) return;
    if (type === 0x0001) strings = readStrings(b, at);
    else if (type === 0x0200) {
      const id = b.readUInt32LE(at + 8), types = readStrings(b, at + b.readUInt32LE(at + 268)), keys = readStrings(b, at + b.readUInt32LE(at + 276));
      for (let c = at + header; c + 8 <= at + size;) {
        const kind = b.readUInt16LE(c), len = b.readUInt32LE(c + 4);
        if (len < 8) break;
        if (kind === 0x0201) {
          const typeId = b[c + 8], flags = b[c + 9], count = b.readUInt32LE(c + 12), start = c + b.readUInt32LE(c + 16), cfg = c + 20, cfgSize = b.readUInt32LE(cfg), index = c + b.readUInt16LE(c + 2);
          const script = cfgSize >= 48 ? b.toString('latin1', cfg + 36, cfg + 40).replace(/\0/g, '') : '';
          const config = { lang: [letters(b, cfg + 8), script, letters(b, cfg + 10, 48)].filter(Boolean).join('-'), density: b.readUInt16LE(cfg + 14), orientation: b[cfg + 12],
            night: cfgSize > 29 && (b[cfg + 29] & 0x30) === 0x20, sw: cfgSize > 31 ? b.readUInt16LE(cfg + 30) : 0, large: cfgSize > 28 ? (b[cfg + 28] & 0x0f) >= 3 : false, width: cfgSize > 33 ? b.readUInt16LE(cfg + 32) : 0 };
          for (let i = 0; i < count; i++) {
            let entry = i, off;
            if (flags & 1) { entry = b.readUInt16LE(index + i * 4); off = b.readUInt16LE(index + i * 4 + 2) * 4; }
            else if (flags & 2) { off = b.readUInt16LE(index + i * 2); if (off === 0xffff) continue; off *= 4; }
            else { off = b.readUInt32LE(index + i * 4); if (off === 0xffffffff) continue; }
            const e = start + off, ef = b.readUInt16LE(e + 2);
            const compact = ef & 8, key = keys[compact ? b.readUInt16LE(e) : b.readUInt32LE(e + 4)];
            const value = compact ? readValue(ef >> 8, b.readUInt32LE(e + 4), strings) : ef & 1 ? null : readValue(b[e + 11], b.readUInt32LE(e + 12), strings);
            add((((id << 24) | (typeId << 16) | entry) >>> 0), types[typeId - 1], key, config, value, !compact && ef & 1 ? b.readUInt32LE(e + 8) : 0);
          }
        }
        c += len;
      }
    }
    at += size;
  }
}

function fromProto(b, add) {
  for (const p of (proto(b)[2] || []).map(proto)) {
    const id = p[1] ? proto(p[1][0])[1]?.[0] || 0x7f : 0x7f;
    for (const t of (p[3] || []).map(proto)) for (const e of (t[3] || []).map(proto)) for (const cv of (e[6] || []).map(proto)) {
      const c = cv[1] ? proto(cv[1][0]) : {}, item = cv[2] && proto(cv[2][0])[4], v = item ? proto(item[0]) : {}, list = cv[2] && proto(cv[2][0])[5], style = list && proto(list[0])[2], from = style && proto(style[0])[1];
      const value = v[2] ? String(proto(v[2][0])[1]?.[0] ?? '') : v[5] ? String(proto(v[5][0])[1]?.[0]) : v[1] ? `@0x${(proto(v[1][0])[2]?.[0] || 0).toString(16)}` : v[7] ? primitive(v[7][0]) : v[4] ? String(proto(v[4][0])[1]?.[0] ?? '') : null;
      add((((id << 24) | ((t[1] ? proto(t[1][0])[1]?.[0] || 0 : 0) << 16) | (e[1] ? proto(e[1][0])[1]?.[0] || 0 : 0)) >>> 0), String(t[2]?.[0]), String(e[2]?.[0]),
        { lang: String(c[3]?.[0] ?? ''), density: c[18]?.[0] || 0, orientation: c[15]?.[0] || 0, night: c[17]?.[0] === 1, sw: c[9]?.[0] || 0, large: (c[10]?.[0] || 0) >= 3, width: c[7]?.[0] || 0 }, value, from ? proto(from[0])[2]?.[0] || 0 : 0);
    }
  }
}

function readResources(bytes) {
  const byId = new Map(), byName = new Map();
  const add = (id, type, key, config, value, parent = 0) => {
    if (!byId.has(id)) { const r = { id, type, key, values: [] }; byId.set(id, r); byName.set(`${type}/${key}`, r); }
    byId.get(id).values.push({ ...config, value, parent });
  };
  if (bytes) (bytes.length > 12 && bytes.readUInt16LE(0) === 2 ? fromBinary : fromProto)(bytes, add);
  const find = (ref) => (/^@0x/.test(ref) ? byId.get(parseInt(ref.slice(1), 16)) : byName.get(String(ref).replace(/^@\+?/, '')));
  return {
    size: byId.size, find,
    /** Does this theme, or one that it is based on, look different at night? 0x010302e3 is Android's own Theme.DeviceDefault.DayNight. */
    dark(ref, depth = 0) {
      const id = typeof ref === 'number' ? ref : find(ref)?.id ?? parseInt(String(ref).replace(/^@/, ''), 16);
      return id === 0x010302e3 || (depth < 30 && !!byId.get(id)?.values.some((v) => v.night || (v.parent > 0 && this.dark(v.parent, depth + 1))));
    },
    all: (type) => [...byId.values()].filter((r) => r.type === type),
    /** The normal value behind a reference such as "@0x7f010001". Anything else comes back unchanged. */
    value(ref, depth = 0) {
      if (typeof ref !== 'string' || !ref.startsWith('@') || depth > 8) return ref;
      const r = find(ref);
      if (!r) return ref;
      const plain = r.values.filter((v) => !v.night);
      return this.value((plain.find((v) => !v.lang && !v.density) || plain.find((v) => !v.lang) || r.values[0]).value, depth + 1);
    },
  };
}
module.exports = { readResources };
