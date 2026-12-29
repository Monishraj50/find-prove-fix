// Finds out how an Android app is signed, and with which certificate.
const { X509Certificate } = require('crypto');
const KINDS = { 0x7109871a: 'v2', 0xf05368c0: 'v3', 0x1b93ad61: 'v3.1' };

const certificate = (der) => { try { return new X509Certificate(der); } catch { return null; } };

/** files: [{ name, data() }]. Returns { schemes: ['v1', 'v2'], cert }. */
function readSignature(buf, files) {
  const schemes = [];
  let cert = null;
  for (const f of files.filter((x) => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(x.name))) {
    if (!schemes.includes('v1')) schemes.push('v1');
    // The certificate lies inside a larger message: look for "sequence, sequence, version 3".
    const b = f.data();
    for (let at = 0; !cert && at < b.length - 13; at++) if (b[at] === 0x30 && b[at + 1] === 0x82 && b[at + 4] === 0x30 && b[at + 5] === 0x82 && b[at + 8] === 0xa0 && b[at + 9] === 3) cert = certificate(b.subarray(at, at + 4 + b.readUInt16BE(at + 2)));
  }
  // Newer signatures stand in a block directly before the zip's table of contents.
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])), cd = eocd < 0 ? 0 : buf.readUInt32LE(eocd + 16);
  if (cd >= 32 && cd <= buf.length && buf.toString('latin1', cd - 16, cd) === 'APK Sig Block 42') {
    const size = Number(buf.readBigUInt64LE(cd - 24));
    for (let at = cd - size; at > 0 && at + 12 < cd - 24;) {
      const len = Number(buf.readBigUInt64LE(at)), kind = KINDS[buf.readUInt32LE(at + 8)];
      if (!len) break;
      if (kind) {
        if (!schemes.includes(kind)) schemes.push(kind);
        // signers > signer > signed data > (digests, certificates > certificate)
        const digests = at + 12 + 4 + 4 + 4, certs = digests + 4 + buf.readUInt32LE(digests) + 4;
        const found = certificate(buf.subarray(certs + 4, certs + 4 + buf.readUInt32LE(certs)));
        if (found) cert = found;
      }
      at += 8 + len;
    }
  }
  return { schemes: schemes.sort(), cert };
}
module.exports = { readSignature };
