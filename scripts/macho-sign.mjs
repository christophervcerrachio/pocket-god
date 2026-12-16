/**
 * An ad-hoc code signature with entitlements, for an iPhone that installs the app with TrollStore (devices.json's
 * "trollstore"): what `ldid -S<entitlements.plist>` writes, in Node alone, so the build needs no other tool.
 * TrollStore keeps a binary's entitlements when it signs it again on the phone; a tool that signs with an Apple ID
 * (Sideloadly, AltStore) signs with its own, so the plain .ipa is built for those (no entitlements asked for).
 *
 * The signature replaces the linker's (ld64.lld -adhoc_codesign), where it was, at the end of __LINKEDIT: a SuperBlob
 * (0xfade0cc0) of a CodeDirectory (SHA-256, version 0x20400, ad hoc, 7 special slots), an empty set of requirements,
 * the entitlements as an XML plist (0xfade7171) and as DER (0xfade7172, as iOS 15 and newer read them), and an empty
 * CMS blob (ad hoc: nobody signs it). The CodeDirectory holds the hash of each 4 KB page of the file before it, and of
 * each other blob in its slot (-2, -5, -7). LC_CODE_SIGNATURE and __LINKEDIT's sizes are set to match, and the pages
 * hashed after that, so the hashes are of the file as it is.
 */
import { createHash } from 'node:crypto';

/** What the app asks TrollStore for: unsandboxed, as a platform app, keeping its own data container (TrollStore's
 *  README, "Unsandboxing"), so that a folder's typed path (/var/mobile/Downloads) opens. */
export const TROLLSTORE_ENTITLEMENTS = {
  'com.apple.private.security.no-sandbox': true,
  'com.apple.private.security.storage.AppDataContainers': true,
  'platform-application': true,
};

const sha256 = (b) => createHash('sha256').update(b).digest();
const be32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const be64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; };
const blob = (magic, body) => Buffer.concat([be32(magic), be32(8 + body.length), body]);

/** Entitlements as an XML plist (booleans, strings, integers, arrays, dictionaries). */
export function entitlementsXml(value) {
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const item = (v, pad) => {
    if (v === true || v === false) return `${pad}<${v}/>`;
    if (typeof v === 'number') return `${pad}<integer>${Math.trunc(v)}</integer>`;
    if (typeof v === 'string') return `${pad}<string>${esc(v)}</string>`;
    if (Array.isArray(v)) return `${pad}<array>\n${v.map((x) => item(x, pad + '\t')).join('\n')}\n${pad}</array>`;
    const keys = Object.keys(v);
    return `${pad}<dict>\n${keys.map((k) => `${pad}\t<key>${esc(k)}</key>\n${item(v[k], pad + '\t')}`).join('\n')}\n${pad}</dict>`;
  };
  return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" '
    + '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n' + item(value, '') + '\n</plist>\n';
}

/** Entitlements as DER, as Apple's tools write them: [APPLICATION 16] { INTEGER 1, the dictionary }, a dictionary
 *  being [CONTEXT 16] of SEQUENCE { UTF8String key, value } in the keys' order, a boolean BOOLEAN, a string
 *  UTF8String, an integer INTEGER, an array SEQUENCE. */
export function entitlementsDer(value) {
  const len = (n) => {
    if (n < 0x80) return Buffer.from([n]);
    const bytes = [];
    for (let m = n; m; m = Math.floor(m / 256)) bytes.unshift(m & 0xff);
    return Buffer.from([0x80 | bytes.length, ...bytes]);
  };
  const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
  const int = (n) => {
    const bytes = [];
    let m = BigInt(Math.trunc(n));
    do { bytes.unshift(Number(m & 0xffn)); m >>= 8n; } while (m !== 0n && m !== -1n);
    if ((n >= 0) !== !(bytes[0] & 0x80)) bytes.unshift(n >= 0 ? 0 : 0xff);
    return Buffer.from(bytes);
  };
  const der = (v) => {
    if (v === true || v === false) return tlv(0x01, Buffer.from([v ? 0xff : 0x00]));
    if (typeof v === 'number') return tlv(0x02, int(v));
    if (typeof v === 'string') return tlv(0x0c, Buffer.from(v, 'utf8'));
    if (Array.isArray(v)) return tlv(0x30, Buffer.concat(v.map(der)));
    const keys = Object.keys(v).sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));
    return tlv(0xb0, Buffer.concat(keys.map((k) => tlv(0x30, Buffer.concat([der(k), der(v[k])])))));
  };
  return tlv(0x70, Buffer.concat([tlv(0x02, Buffer.from([1])), der(value)]));
}

/** The binary (a thin arm64 Mach-O executable the linker signed), signed again ad hoc with these entitlements. */
export function signWithEntitlements(macho, { identifier, entitlements }) {
  if (macho.readUInt32LE(0) !== 0xfeedfacf) throw new Error('not a 64-bit Mach-O file');
  const ncmds = macho.readUInt32LE(16);
  let at = 32;
  let sig = -1;
  let linkedit = -1;
  let text = null;
  for (let i = 0; i < ncmds; i++) {
    const cmd = macho.readUInt32LE(at);
    const size = macho.readUInt32LE(at + 4);
    if (cmd === 0x19) {                                         // LC_SEGMENT_64
      const name = macho.subarray(at + 8, at + 24).toString('latin1').replace(/\0+$/, '');
      if (name === '__LINKEDIT') linkedit = at;
      if (name === '__TEXT') text = { fileoff: Number(macho.readBigUInt64LE(at + 40)), filesize: Number(macho.readBigUInt64LE(at + 48)) };
    }
    if (cmd === 0x1d) sig = at;                                 // LC_CODE_SIGNATURE
    at += size;
  }
  if (sig < 0 || linkedit < 0 || !text) throw new Error('the linker\'s signature, __LINKEDIT or __TEXT is missing');
  const codeLimit = macho.readUInt32LE(sig + 8);                // (where the signature starts: the pages before it are hashed)
  const linkeditOff = Number(macho.readBigUInt64LE(linkedit + 40));

  const requirements = blob(0xfade0c01, be32(0));              // (no requirements, as ldid writes for ad hoc)
  const xml = blob(0xfade7171, Buffer.from(entitlementsXml(entitlements), 'utf8'));
  const derBlob = blob(0xfade7172, entitlementsDer(entitlements));
  const cms = blob(0xfade0b01, Buffer.alloc(0));                // (ad hoc: no signer)
  const special = 7;
  const pages = Math.ceil(codeLimit / 4096);
  const ident = Buffer.from(identifier + '\0', 'utf8');
  const headerSize = 88;                                        // (version 0x20400: up to execSegFlags)
  const hashOffset = headerSize + ident.length + special * 32;
  const cdLength = hashOffset + pages * 32;
  const parts = [{ type: 0, length: cdLength }, { type: 2, data: requirements }, { type: 5, data: xml },
    { type: 7, data: derBlob }, { type: 0x10000, data: cms }];
  const indexSize = 12 + parts.length * 8;
  let offset = indexSize;
  for (const p of parts) { p.offset = offset; offset += p.length ?? p.data.length; }
  const total = offset;
  const room = Math.ceil(total / 16) * 16;

  // The file as it will be: its load commands told the signature's new size, then the pages hashed.
  const out = Buffer.alloc(codeLimit + room);
  macho.copy(out, 0, 0, codeLimit);
  out.writeUInt32LE(room, sig + 12);                            // LC_CODE_SIGNATURE datasize
  const linkeditSize = codeLimit + room - linkeditOff;
  out.writeBigUInt64LE(BigInt(linkeditSize), linkedit + 32);    // __LINKEDIT vmsize (as the linker sets it: its file size)
  out.writeBigUInt64LE(BigInt(linkeditSize), linkedit + 48);    // __LINKEDIT filesize

  const slot = (k) => sha256(k === 2 ? requirements : k === 5 ? xml : k === 7 ? derBlob : null);
  const specialHashes = [];
  for (let k = special; k >= 1; k--) specialHashes.push([2, 5, 7].includes(k) ? slot(k) : Buffer.alloc(32));
  const codeHashes = [];
  for (let i = 0; i < pages; i++) codeHashes.push(sha256(out.subarray(i * 4096, Math.min((i + 1) * 4096, codeLimit))));
  const cd = Buffer.concat([
    be32(0xfade0c02), be32(cdLength), be32(0x20400), be32(0x2),         // magic, length, version, flags (ad hoc)
    be32(hashOffset), be32(headerSize), be32(special), be32(pages), be32(codeLimit),
    Buffer.from([32, 2, 0, 12]), be32(0),                                // hash size, SHA-256, platform, 4 KB pages; spare
    be32(0), be32(0), be32(0), be64(0),                                  // scatter, team, spare, codeLimit64
    be64(text.fileoff), be64(text.filesize), be64(1),                    // the executable segment: __TEXT, main binary
    ident, ...specialHashes, ...codeHashes,
  ]);
  if (cd.length !== cdLength) throw new Error('the CodeDirectory came out the wrong size');
  const superBlob = Buffer.concat([
    be32(0xfade0cc0), be32(total), be32(parts.length),
    ...parts.map((p) => Buffer.concat([be32(p.type), be32(p.offset)])),
    cd, ...parts.slice(1).map((p) => p.data),
  ]);
  superBlob.copy(out, codeLimit);
  return out;
}
