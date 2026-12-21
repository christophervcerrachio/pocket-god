/*
 * PocketGod's shell (0.0.25): a terminal on the phone's own files, for agents (phone_shell) and for you (Settings >
 * This phone > Terminal), the same on the iPhone and on Android. It runs here, in the page: its commands are written in
 * JavaScript, as a-Shell's run inside its own app, so no program is ever started on the phone. It reaches the phone's
 * files through the app, as the file tools do (ios/app.c, Files.java): / holds Downloads and (0.0.30) Apps, the apps
 * PocketGod houses, the two places it writes, and PocketGod, PocketGod's own folder there, read only. rm moves things to PocketGod's Trash and never deletes them. curl
 * and open go through the app too, and ask as phone_fetch and phone_open do. docs/phone-shell.md says each command.
 *
 *   const sh = PGShell.session(io, {user, levels, ask, device, cwd});
 *   const {out, err, code, cwd} = await sh.run('ls -l | head -3', 90);
 *
 * io(op, args, timeout): the app's answer, as phoneFiles gives it ({ok, ...}); the checks give it a stand-in.
 */
(function (root) {
  'use strict';

  const TE = new TextEncoder();
  const TD = new TextDecoder();
  const utf8 = (s) => TE.encode(String(s));
  const str = (b) => TD.decode(b);
  const EMPTY = new Uint8Array(0);
  const CHUNK = 2 * 1024 * 1024;           // (bytes read from or written to the app at a time)
  const MOST = 64 * 1024 * 1024;           // (the most a command reads whole)
  const SINK = 16 * 1024 * 1024;           // (the most one command's output keeps)
  const STEPS = 200000;                    // (commands and loop turns one command line may take)
  const HOME = '/Downloads';

  class Fail extends Error {}              // a command's own failure, said as "name: message"
  class Parse extends Error {}             // a command line the shell can't read
  class Stop extends Error {}              // out of time, or of steps
  class Leave extends Error { constructor(code) { super('exit'); this.code = code; } }
  class Loop extends Error { constructor(kind, n) { super(kind); this.kind = kind; this.n = n || 1; } }

  // ---- bytes

  function concat(list) {
    let n = 0;
    for (const b of list) n += b.length;
    const out = new Uint8Array(n);
    let at = 0;
    for (const b of list) { out.set(b, at); at += b.length; }
    return out;
  }
  function toB64(b) {
    let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromB64(t) {
    let s;
    try { s = atob(String(t || '')); } catch { throw new Fail('that is not base64'); }
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  function linesOf(b) {
    const t = typeof b === 'string' ? b : str(b);
    if (!t) return [];
    const l = t.split('\n');
    if (l[l.length - 1] === '') l.pop();
    return l;
  }
  const joinLines = (l) => (l.length ? l.join('\n') + '\n' : '');
  function size(n, human) {
    if (!human) return String(n);
    const u = ['', 'K', 'M', 'G', 'T'];
    let i = 0, v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return i === 0 ? String(n) : (v < 10 ? v.toFixed(1) : String(Math.round(v))) + u[i];
  }

  /* What a command writes: kept up to its size (the rest counted, and said). */
  class Sink {
    constructor(cap) { this.parts = []; this.size = 0; this.cap = cap === undefined ? SINK : cap; this.lost = 0; }
    write(b) {
      if (typeof b === 'string') b = utf8(b);
      if (!b || !b.length) return;
      const room = this.cap - this.size;
      if (b.length > room) {
        this.lost += b.length - Math.max(room, 0);
        if (room <= 0) return;
        b = b.subarray(0, room);
      }
      this.parts.push(b);
      this.size += b.length;
    }
    bytes() {
      if (this.parts.length > 1) this.parts = [concat(this.parts)];
      return this.parts[0] || EMPTY;
    }
  }
  /* What comes in: read whole, or a line at a time (read, in a loop). */
  class Input {
    constructor(b) { this.b = b || EMPTY; this.at = 0; }
    rest() { const r = this.b.subarray(this.at); this.at = this.b.length; return r; }
    line() {
      if (this.at >= this.b.length) return null;
      const e = this.b.indexOf(10, this.at);
      const end = e < 0 ? this.b.length : e;
      const s = str(this.b.subarray(this.at, end));
      this.at = e < 0 ? this.b.length : e + 1;
      return s;
    }
  }

  // ---- check sums and compression: CRC-32, MD5, and inflate (zip, gzip), all here so they work on every phone

  let CRC = null;
  function crc32(b, c) {
    if (!CRC) {
      CRC = new Int32Array(256);
      for (let n = 0; n < 256; n++) { let k = n; for (let j = 0; j < 8; j++) k = k & 1 ? 0xedb88320 ^ (k >>> 1) : k >>> 1; CRC[n] = k; }
    }
    c = ~(c || 0);
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
    return ~c >>> 0;
  }
  function md5(b) {
    const K = new Int32Array(64);
    const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
    const n = b.length, blocks = ((n + 8) >>> 6) + 1, w = new Int32Array(blocks * 16);
    for (let i = 0; i < n; i++) w[i >> 2] |= b[i] << ((i % 4) * 8);
    w[n >> 2] |= 0x80 << ((n % 4) * 8);
    w[blocks * 16 - 2] = (n * 8) >>> 0;
    w[blocks * 16 - 1] = Math.floor(n / 536870912);
    let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
    for (let i = 0; i < w.length; i += 16) {
      let A = a0, B = b0, C = c0, D = d0;
      for (let j = 0; j < 64; j++) {
        let F, g;
        if (j < 16) { F = (B & C) | (~B & D); g = j; }
        else if (j < 32) { F = (D & B) | (~D & C); g = (5 * j + 1) % 16; }
        else if (j < 48) { F = B ^ C ^ D; g = (3 * j + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * j) % 16; }
        const s = S[(j >> 4) * 4 + (j % 4)];
        const t = (A + F + K[j] + w[i + g]) | 0;
        A = D; D = C; C = B;
        B = (B + ((t << s) | (t >>> (32 - s)))) | 0;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const h = (x) => { let s = ''; for (let i = 0; i < 4; i++) s += ((x >>> (i * 8)) & 255).toString(16).padStart(2, '0'); return s; };
    return h(a0) + h(b0) + h(c0) + h(d0);
  }
  const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  function huff(lengths) {
    const count = new Uint16Array(16), offs = new Uint16Array(16), symbol = new Uint16Array(lengths.length);
    for (let i = 0; i < lengths.length; i++) count[lengths[i]]++;
    count[0] = 0;
    for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + count[i - 1];
    for (let i = 0; i < lengths.length; i++) if (lengths[i]) symbol[offs[lengths[i]]++] = i;
    return { count, symbol };
  }
  let FIXED = null;
  /* Raw DEFLATE (RFC 1951), as zlib's puff reads it: {bytes, end} (end: where the compressed data stopped). */
  function inflate(data, expect, from) {
    let pos = from || 0, buf = 0, cnt = 0, n = 0;
    let out = new Uint8Array(Math.max(expect || data.length * 3, 1024));
    const damaged = () => new Fail('the compressed data is damaged');
    const need = (k) => {
      if (n + k <= out.length) return;
      let m = out.length * 2;
      while (m < n + k) m *= 2;
      const o = new Uint8Array(m);
      o.set(out.subarray(0, n));
      out = o;
    };
    const bits = (k) => {
      while (cnt < k) {
        if (pos >= data.length) throw new Fail('the compressed data ends too soon');
        buf |= data[pos++] << cnt;
        cnt += 8;
      }
      const v = buf & ((1 << k) - 1);
      buf >>>= k;
      cnt -= k;
      return v;
    };
    const decode = (h) => {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len < 16; len++) {
        code |= bits(1);
        const c = h.count[len];
        if (code - c < first) return h.symbol[index + (code - first)];
        index += c;
        first += c;
        first <<= 1;
        code <<= 1;
      }
      throw damaged();
    };
    let last = 0;
    while (!last) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        buf = 0;
        cnt = 0;
        if (pos + 4 > data.length) throw new Fail('the compressed data ends too soon');
        const len = data[pos] | (data[pos + 1] << 8);
        pos += 4;
        if (pos + len > data.length) throw new Fail('the compressed data ends too soon');
        need(len);
        out.set(data.subarray(pos, pos + len), n);
        n += len;
        pos += len;
        continue;
      }
      let lit, dist;
      if (type === 1) {
        if (!FIXED) {
          const l = new Uint8Array(288);
          for (let i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
          FIXED = [huff(l), huff(new Uint8Array(30).fill(5))];
        }
        lit = FIXED[0];
        dist = FIXED[1];
      } else if (type === 2) {
        const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
        const cl = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) cl[ORDER[i]] = bits(3);
        const ch = huff(cl);
        const lengths = new Uint8Array(nlen + ndist);
        for (let i = 0; i < nlen + ndist;) {
          const sym = decode(ch);
          if (sym < 16) { lengths[i++] = sym; continue; }
          let rep, val = 0;
          if (sym === 16) { if (!i) throw damaged(); val = lengths[i - 1]; rep = 3 + bits(2); }
          else if (sym === 17) rep = 3 + bits(3);
          else rep = 11 + bits(7);
          if (i + rep > nlen + ndist) throw damaged();
          while (rep--) lengths[i++] = val;
        }
        lit = huff(lengths.subarray(0, nlen));
        dist = huff(lengths.subarray(nlen));
      } else throw damaged();
      for (;;) {
        let sym = decode(lit);
        if (sym < 256) { need(1); out[n++] = sym; continue; }
        if (sym === 256) break;
        sym -= 257;
        if (sym >= 29) throw damaged();
        const len = LBASE[sym] + bits(LEXT[sym]);
        const ds = decode(dist);
        if (ds >= 30) throw damaged();
        const d = DBASE[ds] + bits(DEXT[ds]);
        if (d > n) throw damaged();
        need(len);
        for (let i = 0; i < len; i++, n++) out[n] = out[n - d];
      }
    }
    return { bytes: out.subarray(0, n), end: pos };
  }
  /* DEFLATE with every block stored (nothing squeezed): what gzip and tar -z write here. */
  function deflateStored(b) {
    const parts = [];
    let i = 0;
    do {
      const len = Math.min(65535, b.length - i);
      const head = new Uint8Array(5);
      head[0] = i + len >= b.length ? 1 : 0;
      head[1] = len & 255; head[2] = len >> 8; head[3] = ~len & 255; head[4] = (~len >> 8) & 255;
      parts.push(head, b.subarray(i, i + len));
      i += len;
    } while (i < b.length);
    return concat(parts);
  }
  function gunzip(b) {
    if (b[0] !== 0x1f || b[1] !== 0x8b || b[2] !== 8) throw new Fail('not gzip');
    const flags = b[3];
    let p = 10;
    if (flags & 4) p += 2 + (b[p] | (b[p + 1] << 8));
    if (flags & 8) { while (b[p]) p++; p++; }
    if (flags & 16) { while (b[p]) p++; p++; }
    if (flags & 2) p += 2;
    const r = inflate(b, 0, p);
    const crc = (b[r.end] | (b[r.end + 1] << 8) | (b[r.end + 2] << 16) | (b[r.end + 3] << 24)) >>> 0;
    if (r.end + 4 <= b.length && crc !== crc32(r.bytes)) throw new Fail('damaged (its check sum differs)');
    return r.bytes;
  }
  function gzip(b) {
    const head = new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]);
    const tail = new Uint8Array(8);
    const v = new DataView(tail.buffer);
    v.setUint32(0, crc32(b), true);
    v.setUint32(4, b.length >>> 0, true);
    return concat([head, deflateStored(b), tail]);
  }

  // ---- patterns: globs (paths, find -name, ${x%...}) and regular expressions (grep, sed, awk)

  const CLASSES = { alpha: 'a-zA-Z', digit: '0-9', alnum: 'a-zA-Z0-9', upper: 'A-Z', lower: 'a-z', space: ' \\t\\n\\r\\f\\v',
    blank: ' \\t', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f', print: ' -~', graph: '!-~', cntrl: '\\x00-\\x1f\\x7f' };
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const posix = (s) => s.replace(/\[:(\w+):\]/g, (m, k) => CLASSES[k] || m);
  /* Where a [...] opened at i closes ([:class:] inside it, and a ] first in it, kept): its ], or -1. */
  function bracketEnd(p, i) {
    let j = i + 1;
    if (p[j] === '!' || p[j] === '^') j++;
    if (p[j] === ']') j++;
    while (j < p.length) {
      if (p[j] === '[' && p[j + 1] === ':') { const e = p.indexOf(':]', j + 2); if (e > 0) { j = e + 2; continue; } }
      if (p[j] === ']') return j;
      j++;
    }
    return -1;
  }
  function globSrc(p, path) {
    let s = '';
    for (let i = 0; i < p.length; i++) {
      const ch = p[i];
      if (ch === '\\' && i + 1 < p.length) { s += escRe(p[++i]); continue; }
      if (ch === '*') { s += path ? '[^/]*' : '[\\s\\S]*'; continue; }
      if (ch === '?') { s += path ? '[^/]' : '[\\s\\S]'; continue; }
      if (ch === '[') {
        const e = bracketEnd(p, i);
        if (e > 0) {
          let body = p.slice(i + 1, e);
          if (body[0] === '!') body = '^' + body.slice(1);
          s += '[' + posix(body.replace(/\\/g, '\\\\')) + ']';
          i = e;
          continue;
        }
      }
      s += escRe(ch);
    }
    return s;
  }
  const globRegex = (p, ci) => new RegExp('^' + globSrc(p, false) + '$', ci ? 'i' : '');
  const hasGlob = (s) => /(^|[^\\])[*?[]/.test(s);
  /* A basic regular expression (grep's and sed's own) as JavaScript reads one. */
  function bre(p) {
    let out = '';
    for (let i = 0; i < p.length; i++) {
      const ch = p[i];
      if (ch === '\\' && i + 1 < p.length) {
        const nx = p[++i];
        if ('(){}|+?'.includes(nx)) out += nx;
        else if (nx === '<' || nx === '>') out += '\\b';
        else out += '\\' + nx;
        continue;
      }
      if ('(){}|+?'.includes(ch)) { out += '\\' + ch; continue; }
      if (ch === '[') {                                          // (a bracket's inside is taken as it is)
        const e = p.indexOf(']', i + (p[i + 1] === '^' ? 3 : 2));
        if (e > 0) { out += posix(p.slice(i, e + 1)); i = e; continue; }
      }
      out += ch;
    }
    return out;
  }
  const ere = (p) => posix(p.replace(/\\([<>])/g, '\\b'));
  function regex(src, flags, what) {
    try { return new RegExp(src, flags); } catch (e) { throw new Fail(`${what || 'that pattern'} isn't one this shell reads: ${e.message}`); }
  }

  // ---- reading a command line: words, operators and here-documents, then the commands they make

  const OPCHARS = ';&|()<>';
  const OPS = ['<<<', '&&', '||', ';;', '<<-', '&>>', '<<', '>>', '&>', '>&', '<&', '|', '&', ';', '(', ')', '<', '>'];
  /* Where the bracket opened before i closes (depth: how many are open), quotes skipped: just past it, or -1. */
  function closing(s, i, depth) {
    while (i < s.length) {
      const ch = s[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === "'") { const e = s.indexOf("'", i + 1); if (e < 0) return -1; i = e + 1; continue; }
      if (ch === '"') {
        i++;
        while (i < s.length && s[i] !== '"') { if (s[i] === '\\') i++; i++; }
        i++;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')' && --depth === 0) return i + 1;
      i++;
    }
    return -1;
  }
  /* Where ${ opened at i closes, ${...} inside it and quotes skipped: just past its }, or -1. */
  function braceEnd(s, i) {
    let depth = 1;
    i += 2;
    while (i < s.length) {
      const ch = s[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === "'") { const e = s.indexOf("'", i + 1); if (e < 0) return -1; i = e + 1; continue; }
      if (ch === '"') { i++; while (i < s.length && s[i] !== '"') { if (s[i] === '\\') i++; i++; } i++; continue; }
      if (ch === '$' && s[i + 1] === '{') { depth++; i += 2; continue; }
      if (ch === '$' && s[i + 1] === '(') { const e = closing(s, i + 2, 1); if (e < 0) return -1; i = e; continue; }
      if (ch === '}' && --depth === 0) return i + 1;
      i++;
    }
    return -1;
  }
  function readDollar(s, i, q) {
    if (s[i] === '`') {
      let j = i + 1, src = '';
      while (j < s.length && s[j] !== '`') {
        if (s[j] === '\\' && '$`\\'.includes(s[j + 1])) { src += s[j + 1]; j += 2; continue; }
        src += s[j++];
      }
      if (j >= s.length) throw new Parse('a ` is never closed');
      return { part: { t: 'c', src, q }, end: j + 1 };
    }
    const nx = s[i + 1];
    if (nx === '(' && s[i + 2] === '(') {
      const e = closing(s, i + 3, 2);
      if (e < 0) throw new Parse('a $(( is never closed');
      return { part: { t: 'a', src: s.slice(i + 3, e - 2), q }, end: e };
    }
    if (nx === '(') {
      const e = closing(s, i + 2, 1);
      if (e < 0) throw new Parse('a $( is never closed');
      return { part: { t: 'c', src: s.slice(i + 2, e - 1), q }, end: e };
    }
    if (nx === '{') {
      const e = braceEnd(s, i);
      if (e < 0) throw new Parse('a ${ is never closed');
      return { part: { t: 'v', expr: s.slice(i + 2, e - 1), q }, end: e };
    }
    if (nx === "'" && !q) {                                      // $'...': \n, \t and the rest read as text
      let j = i + 2, raw = '';
      while (j < s.length && s[j] !== "'") { if (s[j] === '\\' && j + 1 < s.length) { raw += s[j] + s[j + 1]; j += 2; continue; } raw += s[j++]; }
      if (j >= s.length) throw new Parse("a $' is never closed");
      return { part: { t: 's', v: unescape(raw).text, q: true }, end: j + 1 };
    }
    const m = /^([A-Za-z_][A-Za-z0-9_]*|[0-9?#@*$!-])/.exec(s.slice(i + 1, i + 80));
    if (m) return { part: { t: 'v', expr: m[1], q }, end: i + 1 + m[1].length };
    return null;
  }
  /* Inside double quotes (or a here-document's text, endCh null): text, with $ and ` expansions. */
  function readDouble(s, i, endCh) {
    const parts = [];
    let lit = '';
    const flush = () => { if (lit) { parts.push({ t: 's', v: lit, q: true }); lit = ''; } };
    while (i < s.length) {
      const ch = s[i];
      if (endCh && ch === endCh) { flush(); return { parts, end: i + 1 }; }
      if (ch === '\\' && i + 1 < s.length && (endCh ? '$`"\\\n' : '$`\\\n').includes(s[i + 1])) {
        if (s[i + 1] !== '\n') lit += s[i + 1];
        i += 2;
        continue;
      }
      if (ch === '$' || ch === '`') {
        const r = readDollar(s, i, true);
        if (r) { flush(); parts.push(r.part); i = r.end; continue; }
      }
      lit += ch;
      i++;
    }
    if (endCh) throw new Parse('a " is never closed');
    flush();
    return { parts, end: i };
  }
  /* What follows the operator in ${x#word}, ${x/a/b}, ${x:-word}: quotes kept as quotes, spaces as text. */
  function operand(s) {
    const parts = [];
    let lit = '';
    const flush = () => { if (lit) { parts.push({ t: 's', v: lit, q: false }); lit = ''; } };
    for (let i = 0; i < s.length;) {
      const ch = s[i];
      if (ch === '\\' && i + 1 < s.length) { flush(); parts.push({ t: 's', v: s[i + 1], q: true }); i += 2; continue; }
      if (ch === "'") { const e = s.indexOf("'", i + 1); if (e < 0) { lit += s.slice(i); break; } flush(); parts.push({ t: 's', v: s.slice(i + 1, e), q: true }); i = e + 1; continue; }
      if (ch === '"') { flush(); const r = readDouble(s, i + 1, '"'); parts.push(...r.parts); if (!r.parts.length) parts.push({ t: 's', v: '', q: true }); i = r.end; continue; }
      if (ch === '$' || ch === '`') { const r = readDollar(s, i, false); if (r) { flush(); parts.push(r.part); i = r.end; continue; } }
      lit += ch;
      i++;
    }
    flush();
    return parts;
  }
  function readWord(s, i) {
    const start = i, parts = [];
    let lit = '';
    const flush = () => { if (lit) { parts.push({ t: 's', v: lit, q: false }); lit = ''; } };
    if (s[i] === '~' && (i + 1 >= s.length || s[i + 1] === '/' || /[\s;&|()<>]/.test(s[i + 1]))) { parts.push({ t: '~' }); i++; }
    while (i < s.length) {
      const ch = s[i];
      if (ch === '<' && s[i + 1] === '(' && i === start) {           // <(commands): a file holding what they write
        const e = closing(s, i + 2, 1);
        if (e < 0) throw new Parse('a <( is never closed');
        parts.push({ t: 'ps', src: s.slice(i + 2, e - 1) });
        i = e;
        continue;
      }
      if (ch === '(' && /^[A-Za-z_][A-Za-z0-9_]*\+?=$/.test(s.slice(start, i))) {   // name=(a list), an array's words
        const e = closing(s, i + 1, 1);
        if (e < 0) throw new Parse('a ( is never closed');
        flush();
        parts.push({ t: 'arr', src: s.slice(i + 1, e - 1) });
        i = e;
        continue;
      }
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || OPCHARS.includes(ch)) break;
      if (ch === '\\') {
        if (s[i + 1] === '\n') { i += 2; continue; }
        flush();
        if (i + 1 < s.length) parts.push({ t: 's', v: s[i + 1], q: true });
        i += 2;
        continue;
      }
      if (ch === "'") {
        const e = s.indexOf("'", i + 1);
        if (e < 0) throw new Parse("a ' is never closed");
        flush();
        parts.push({ t: 's', v: s.slice(i + 1, e), q: true });
        i = e + 1;
        continue;
      }
      if (ch === '"') {
        flush();
        const r = readDouble(s, i + 1, '"');
        parts.push(...r.parts);
        if (!r.parts.length) parts.push({ t: 's', v: '', q: true });
        i = r.end;
        continue;
      }
      if (ch === '$' || ch === '`') {
        const r = readDollar(s, i, false);
        if (r) { flush(); parts.push(r.part); i = r.end; continue; }
      }
      lit += ch;
      i++;
    }
    flush();
    return { parts, end: i, raw: s.slice(start, i) };
  }
  /* Words after which (( opens arithmetic rather than two subshells: where a command may start. */
  const CMD_START = new Set(['for', 'do', 'then', 'else', 'elif', 'if', 'while', 'until', '{', '!', 'time', '}']);
  function lex(s) {
    const toks = [], pending = [];
    let i = 0, want = null;
    const here = (h, at) => {
      const lines = [];
      let j = at;
      while (j < s.length) {
        let e = s.indexOf('\n', j);
        if (e < 0) e = s.length;
        let line = s.slice(j, e);
        if (h.strip) line = line.replace(/^\t+/, '');
        j = e + 1;
        if (line === h.delim) break;
        lines.push(line);
      }
      h.tok.body = lines.length ? lines.join('\n') + '\n' : '';
      h.tok.quoted = h.quoted;
      return Math.min(j, s.length);
    };
    const startsCommand = () => {
      const last = toks[toks.length - 1];
      if (!last || last.k === 'nl') return true;
      if (last.k === 'op') return last.v !== ')' && !REDIRS.includes(last.v);
      return last.k === 'w' && CMD_START.has(last.raw);
    };
    while (i < s.length) {
      const ch = s[i];
      if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
      if (ch === '\\' && s[i + 1] === '\n') { i += 2; continue; }
      if (ch === '\n') {
        toks.push({ k: 'nl', pos: i, end: i + 1 });
        i++;
        while (pending.length) i = here(pending.shift(), i);
        continue;
      }
      if (ch === '#') { while (i < s.length && s[i] !== '\n') i++; continue; }
      if (ch === '<' && s[i + 1] === '(') {
        const w = readWord(s, i);
        toks.push({ k: 'w', parts: w.parts, raw: w.raw, pos: i, end: w.end });
        i = w.end;
        continue;
      }
      if (ch === '(' && s[i + 1] === '(' && startsCommand()) {          // (( ... )): arithmetic, read whole
        const e = closing(s, i + 2, 2);
        if (e < 0) throw new Parse('a (( is never closed');
        toks.push({ k: 'arith', src: s.slice(i + 2, e - 2), pos: i, end: e });
        i = e;
        continue;
      }
      const op = OPCHARS.includes(ch) ? OPS.find((o) => s.startsWith(o, i)) : null;
      if (op) {
        const t = { k: 'op', v: op, pos: i, end: i + op.length };
        toks.push(t);
        i += op.length;
        if (op === '<<' || op === '<<-') want = t;
        continue;
      }
      const w = readWord(s, i);
      if (/^[0-9]$/.test(w.raw) && (s[w.end] === '<' || s[w.end] === '>')) { toks.push({ k: 'io', v: Number(w.raw), pos: i, end: w.end }); i = w.end; continue; }
      toks.push({ k: 'w', parts: w.parts, raw: w.raw, pos: i, end: w.end });
      i = w.end;
      if (want) {
        pending.push({ tok: want, delim: w.parts.map((p) => p.v || '').join(''), quoted: w.parts.some((p) => p.q), strip: want.v === '<<-' });
        want = null;
      }
    }
    while (pending.length) i = here(pending.shift(), i);
    toks.push({ k: 'end', pos: s.length, end: s.length });
    return toks;
  }
  const REDIRS = ['<', '>', '>>', '<<', '<<-', '<<<', '>&', '<&', '&>', '&>>'];
  const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
  const FNAME = /^[A-Za-z_][A-Za-z0-9_.:@-]*$/;
  function parse(s) {
    const t = lex(s);
    let p = 0;
    const plain = (k) => t[k].k === 'w' && t[k].parts.length === 1 && t[k].parts[0].t === 's' && !t[k].parts[0].q;
    const kw = (w) => plain(p) && t[p].raw === w;
    const op = (v) => t[p].k === 'op' && t[p].v === v;
    const near = () => (t[p].k === 'end' ? 'at the end' : `before ${t[p].raw || t[p].v || 'a new line'}`);
    const expect = (w) => { if (!kw(w)) throw new Parse(`${w} was expected ${near()}`); p++; };
    const nls = () => { while (t[p].k === 'nl') p++; };
    const stopped = (stops) => t[p].k === 'end' || (op(')') && stops.includes(')')) || (op(';;') && stops.includes(';;'))
      || stops.some((w) => w !== ')' && w !== ';;' && kw(w));
    function list(stops) {
      const items = [];
      for (;;) {
        while (t[p].k === 'nl' || op(';')) p++;
        if (stopped(stops)) break;
        const from = t[p].pos;
        let item = andOr();
        if (op('&')) { p++; item = { t: 'bg', node: item, src: s.slice(from, t[p - 1].pos).trim() }; }
        items.push(item);
        if (op('(') && item.t !== 'bg') throw new Parse(`a ( can't come here ${near()}: name() { ...; } defines a function, name=(a b) a list`);
        if (op(';;') && !stops.includes(';;')) throw new Parse(';; belongs in a case ... esac');
        if (item.t !== 'bg' && !(t[p].k === 'nl' || op(';') || stopped(stops))) throw new Parse(`a ; or a new line was expected ${near()}`);
      }
      return { t: 'list', items };
    }
    function andOr() {
      let node = pipeline();
      while (op('&&') || op('||')) {
        const o = t[p++].v;
        nls();
        node = { t: o === '&&' ? 'and' : 'or', a: node, b: pipeline() };
      }
      return node;
    }
    function pipeline() {
      let bang = false, timed = false;
      if (kw('time')) { timed = true; p++; if (kw('-p')) p++; }
      if (kw('!')) { bang = true; p++; }
      if (timed && (t[p].k === 'nl' || t[p].k === 'end' || op(';'))) return { t: 'pipe', cmds: [], bang, timed };
      const cmds = [command()];
      while (op('|')) { p++; nls(); cmds.push(command()); }
      return { t: 'pipe', cmds, bang, timed };
    }
    function command() {
      let node;
      if (t[p].k === 'arith') { node = { t: 'arith', src: t[p].src }; p++; }
      else if (kw('if')) node = ifNode();
      else if (kw('for')) node = forNode();
      else if (kw('select')) node = forNode();
      else if (kw('while') || kw('until')) node = whileNode();
      else if (kw('case')) node = caseNode();
      else if (kw('[[')) node = condNode();
      else if (kw('function')) {
        p++;
        if (t[p].k !== 'w' || !FNAME.test(t[p].raw)) throw new Parse('function needs a name');
        const name = t[p++].raw;
        if (op('(')) { p++; if (!op(')')) throw new Parse(`) was expected ${near()}`); p++; }
        nls();
        return { t: 'fdef', name, body: command(), redirs: [] };
      } else if (plain(p) && FNAME.test(t[p].raw) && t[p + 1].k === 'op' && t[p + 1].v === '(' && t[p + 2].k === 'op' && t[p + 2].v === ')') {
        const name = t[p].raw;
        p += 3;
        nls();
        return { t: 'fdef', name, body: command(), redirs: [] };
      } else if (kw('{')) { p++; const body = list(['}']); expect('}'); node = { t: 'group', body }; }
      else if (op('(')) {
        p++;
        const body = list([')']);
        if (!op(')')) throw new Parse(`) was expected ${near()}`);
        p++;
        node = { t: 'sub', body };
      } else return simple();
      node.redirs = [];
      for (let r = redir(); r; r = redir()) node.redirs.push(r);
      return node;
    }
    function redir() {
      let fd = null;
      if (t[p].k === 'io') { fd = t[p].v; p++; }
      if (t[p].k !== 'op' || !REDIRS.includes(t[p].v)) {
        if (fd !== null) throw new Parse('a redirection was expected after its number');
        return null;
      }
      const o = t[p++];
      if (t[p].k !== 'w') throw new Parse(`a file name was expected after ${o.v}`);
      const target = t[p++];
      if (o.v === '<<' || o.v === '<<-') return { op: '<<', fd: fd === null ? 0 : fd, body: o.body || '', quoted: !!o.quoted };
      if (o.v === '<<<') return { op: '<<<', fd: fd === null ? 0 : fd, target: target.parts, raw: target.raw };
      return { op: o.v, fd, target: target.parts, raw: target.raw };
    }
    function simple() {
      const assigns = [], words = [], redirs = [];
      let line = 1;                                        // (its line in the text, for $LINENO)
      for (let k = t[p].pos - 1; k >= 0; k--) if (s[k] === '\n') line++;
      for (;;) {
        const r = redir();
        if (r) { redirs.push(r); continue; }
        if (t[p].k !== 'w') break;
        const a = !words.length ? assignOf(t[p].parts) : null;
        if (a) { assigns.push(a); p++; continue; }
        words.push(t[p++].parts);
      }
      if (!assigns.length && !words.length && !redirs.length) throw new Parse(`a command was expected ${near()}`);
      return { t: 'cmd', assigns, words, redirs, line };
    }
    function ifNode() {
      p++;
      const clauses = [];
      for (;;) {
        const cond = list(['then']);
        expect('then');
        const body = list(['elif', 'else', 'fi']);
        clauses.push({ cond, body });
        if (kw('elif')) { p++; continue; }
        let other = null;
        if (kw('else')) { p++; other = list(['fi']); }
        expect('fi');
        return { t: 'if', clauses, other };
      }
    }
    function forNode() {
      const select = kw('select');
      p++;
      if (t[p].k === 'arith' && !select) {
        const src = t[p++].src;
        const three = splitTop(src, ';');
        if (three.length !== 3) throw new Parse('for ((...)) takes three parts: for ((i=0; i<3; i++))');
        while (op(';') || t[p].k === 'nl') p++;
        const brace = kw('{');
        if (brace) p++; else expect('do');
        const body = list([brace ? '}' : 'done']);
        expect(brace ? '}' : 'done');
        return { t: 'for3', init: three[0], test: three[1], step: three[2], body };
      }
      if (t[p].k !== 'w' || !NAME.test(t[p].raw)) throw new Parse(`${select ? 'select' : 'for'} needs a name, like for f in *.txt`);
      const name = t[p++].raw;
      nls();
      let items = null;
      if (kw('in')) { p++; items = []; while (t[p].k === 'w') items.push(t[p++].parts); }
      while (op(';') || t[p].k === 'nl') p++;
      expect('do');
      const body = list(['done']);
      expect('done');
      return { t: select ? 'select' : 'for', name, items, body };
    }
    function whileNode() {
      const until = kw('until');
      p++;
      const cond = list(['do']);
      expect('do');
      const body = list(['done']);
      expect('done');
      return { t: 'while', until, cond, body };
    }
    function caseNode() {
      p++;
      if (t[p].k !== 'w') throw new Parse('case needs a word to look at, like case "$f" in');
      const word = t[p++].parts;
      nls();
      expect('in');
      const items = [];
      for (;;) {
        nls();
        if (kw('esac')) { p++; break; }
        if (op('(')) p++;
        const pats = [];
        for (;;) {
          if (t[p].k !== 'w') throw new Parse(`a pattern was expected ${near()}`);
          pats.push(t[p++].parts);
          if (op('|')) { p++; continue; }
          break;
        }
        if (!op(')')) throw new Parse(`) was expected after the pattern ${near()}`);
        p++;
        const body = list([';;', 'esac']);
        items.push({ pats, body });
        if (op(';;')) { p++; continue; }
        nls();
        if (kw('esac')) { p++; break; }
        throw new Parse(`;; or esac was expected ${near()}`);
      }
      return { t: 'case', word, items };
    }
    function condNode() {
      p++;
      const BIN = /^(==|=|!=|=~|-eq|-ne|-lt|-le|-gt|-ge|-nt|-ot|-ef)$/;
      const ender = () => kw(']]') || t[p].k === 'end';
      const cor = () => { let a = cand(); while (op('||')) { p++; nls(); a = { t: 'or', a, b: cand() }; } return a; };
      const cand = () => { let a = cnot(); while (op('&&')) { p++; nls(); a = { t: 'and', a, b: cnot() }; } return a; };
      const cnot = () => { if (kw('!')) { p++; return { t: 'not', a: cnot() }; } return cprim(); };
      const cprim = () => {
        nls();
        if (op('(')) { p++; const v = cor(); if (!op(')')) throw new Parse(`) was expected in [[ ]] ${near()}`); p++; return v; }
        if (t[p].k !== 'w' || ender()) throw new Parse(`a word was expected in [[ ]] ${near()}`);
        if (plain(p) && /^-[a-zA-Z]$/.test(t[p].raw) && t[p + 1].k === 'w' && !(t[p + 1].k === 'w' && BIN.test(t[p + 1].raw)) && !(t[p + 1].k === 'w' && t[p + 1].raw === ']]')) {
          const o = t[p++].raw;
          return { t: 'un', o, w: t[p++].parts };
        }
        const a = t[p++].parts;
        let o = null;
        if (op('<') || op('>')) o = t[p++].v;
        else if (t[p].k === 'w' && plain(p) && BIN.test(t[p].raw)) o = t[p++].raw;
        if (!o) return { t: 'un', o: '-n', w: a };
        if (o === '=~') {
          const re = [];
          let depth = 0, prev = null;
          while (t[p].k !== 'end' && !(depth === 0 && (kw(']]') || op('&&') || op('||')))) {
            if (prev && t[p].pos > prev.end && depth === 0) break;
            if (t[p].k === 'w') re.push({ k: 'w', parts: t[p].parts });
            else if (t[p].k === 'op') { if (t[p].v === '(') depth++; if (t[p].v === ')') depth--; re.push({ k: 'lit', v: t[p].v }); }
            else break;
            prev = t[p++];
          }
          return { t: 'bin', o, a, re };
        }
        if (t[p].k !== 'w') throw new Parse(`a word was expected after ${o} ${near()}`);
        return { t: 'bin', o, a, b: t[p++].parts };
      };
      const expr = cor();
      if (!kw(']]')) throw new Parse(`]] was expected ${near()}`);
      p++;
      return { t: 'cond', expr };
    }
    const tree = list([]);
    if (t[p].k !== 'end') throw new Parse(`unexpected ${t[p].raw || t[p].v} ${near()}`);
    return tree;
  }
  /* A word that sets a variable: NAME=, NAME+=, NAME[index]= (its index, and what it is given), or null. */
  function assignOf(parts) {
    const first = parts[0];
    if (!first || first.t !== 's' || first.q) return null;
    const m = /^([A-Za-z_][A-Za-z0-9_]*)(\+?=|\[)/.exec(first.v);
    if (!m) return null;
    if (m[2] !== '[') {
      const rest = parts.slice();
      rest[0] = { t: 's', v: first.v.slice(m[0].length), q: false };
      return { name: m[1], index: null, append: m[2] === '+=', parts: rest };
    }
    const index = [];
    for (let k = 0; k < parts.length; k++) {
      const part = k === 0 ? { t: 's', v: first.v.slice(m[0].length), q: false } : parts[k];
      if (part.t === 's' && !part.q) {
        const close = /\](\+?=)/.exec(part.v);
        if (close) {
          if (close.index) index.push({ t: 's', v: part.v.slice(0, close.index), q: false });
          const rest = [{ t: 's', v: part.v.slice(close.index + close[0].length), q: false }].concat(parts.slice(k + 1));
          return { name: m[1], index, append: close[1] === '+=', parts: rest };
        }
        if (part.v.includes(']')) return null;
      }
      if (part.v !== '' || part.t !== 's') index.push(part);
    }
    return null;
  }
  /* Text split at a character outside brackets and quotes (for ((a; b; c)), and the like). */
  function splitTop(src, ch) {
    const out = [];
    let depth = 0, cur = '';
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth--;
      if (c === ch && depth === 0) { out.push(cur); cur = ''; continue; }
      cur += c;
    }
    out.push(cur);
    return out;
  }

  // ---- arithmetic: $((...)), ((...)), let, for ((...)) and array indexes, with assignment, ++ and --

  const ARITH_OPS = ['<<=', '>>=', '**', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=',
    '&=', '|=', '^=', '+', '-', '*', '/', '%', '<', '>', '=', '!', '~', '&', '|', '^', '?', ':', ',', '(', ')', '[', ']'];
  function arith(src, sh) {
    src = String(src);
    const toks = [];
    for (let at = 0; at < src.length;) {
      const ch = src[at];
      if (/\s/.test(ch)) { at++; continue; }
      let m = /^(?:0[xX][0-9a-fA-F]+|\d+#[0-9a-zA-Z@_]+|\d+)/.exec(src.slice(at));
      if (m) { toks.push({ n: m[0] }); at += m[0].length; continue; }
      m = /^\$?\{?([A-Za-z_][A-Za-z0-9_]*)\}?/.exec(src.slice(at));
      if (m) { toks.push({ id: m[1] }); at += m[0].length; continue; }
      m = /^\$([0-9#?])/.exec(src.slice(at));
      if (m) { toks.push({ n: String(Number(sh.special(m[1])) || 0) }); at += m[0].length; continue; }
      const o = ARITH_OPS.find((x) => src.startsWith(x, at));
      if (!o) throw new Fail(`((${src})): ${ch} isn't arithmetic this shell knows`);
      toks.push({ o });
      at += o.length;
    }
    let p = 0;
    const peek = () => toks[p] || {};
    const isOp = (o) => peek().o === o;
    const num = (t) => {
      if (/^0[xX]/.test(t)) return parseInt(t, 16);
      const b = /^(\d+)#(.+)$/.exec(t);
      if (b) {
        const base = Number(b[1]), D = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ@_';
        let v = 0;
        for (const c of b[2]) { const d = base <= 36 ? D.indexOf(c.toLowerCase()) : D.indexOf(c); if (d < 0 || d >= base) throw new Fail(`${t}: not a number in base ${base}`); v = v * base + d; }
        return v;
      }
      if (/^0\d/.test(t)) { if (/[89]/.test(t)) throw new Fail(`${t}: not an octal number`); return parseInt(t, 8); }
      return Number(t);
    };
    const toInt = (v) => {
      if (v === undefined || v === '') return 0;
      const s = String(v).trim();
      if (/^-?\d+$/.test(s)) return Number(s);
      if (/^-?0[xX][0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
      if (NAME.test(s) && sh.depth < 20) { sh.depth++; try { return toInt(sh.getv(s)); } finally { sh.depth--; } }
      if (s && sh.depth < 20) { sh.depth++; try { return arith(s, sh); } finally { sh.depth--; } }
      return 0;
    };
    // a node: {v} a number, {id, idx} a variable (or an array's element), {u, a}, {b, l, r}, {q, c, a, b}, {as, l, r}
    const primary = () => {
      const t = toks[p++];
      if (!t) throw new Fail(`((${src})) ends too soon`);
      if (t.n !== undefined) return { v: num(t.n) };
      if (t.id !== undefined) {
        if (isOp('[')) { p++; const idx = expr(); if (!isOp(']')) throw new Fail('a ] is missing'); p++; return { id: t.id, idx }; }
        return { id: t.id };
      }
      if (t.o === '(') { const v = expr(); if (!isOp(')')) throw new Fail(`a ) is missing in ((${src}))`); p++; return v; }
      if (['-', '+', '!', '~'].includes(t.o)) return { u: t.o, a: unary() };
      if (t.o === '++' || t.o === '--') return { pre: t.o, a: unary() };
      throw new Fail(`((${src})): ${t.o} isn't understood there`);
    };
    const unary = () => {
      const node = primary();
      if (isOp('++') || isOp('--')) { const o = toks[p++].o; return { post: o, a: node }; }
      return node;
    };
    const PREC = { '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8,
      '+': 9, '-': 9, '*': 10, '/': 10, '%': 10, '**': 11 };
    const binary = (min) => {
      let a = unary();
      for (;;) {
        const o = peek().o;
        const pr = PREC[o];
        if (!pr || pr < min) return a;
        p++;
        const b = binary(o === '**' ? pr : pr + 1);
        a = { b: o, l: a, r: b };
      }
    };
    const ternary = () => {
      const c = binary(1);
      if (!isOp('?')) return c;
      p++;
      const a = assign();
      if (!isOp(':')) throw new Fail('?: needs its :');
      p++;
      return { q: true, c, yes: a, no: assign() };
    };
    const ASSIGN = ['=', '+=', '-=', '*=', '/=', '%=', '<<=', '>>=', '&=', '|=', '^='];
    const assign = () => {
      const l = ternary();
      if (ASSIGN.includes(peek().o)) {
        if (l.id === undefined) throw new Fail(`((${src})): only a variable can be given a value`);
        const o = toks[p++].o;
        return { as: o, l, r: assign() };
      }
      return l;
    };
    const expr = () => { let v = assign(); while (isOp(',')) { p++; v = { comma: true, l: v, r: assign() }; } return v; };
    const get = (n) => toInt(n.idx ? sh.element(n.id, String(ev(n.idx))) : sh.getv(n.id));
    const put = (n, v) => { if (n.idx) sh.setElement(n.id, String(ev(n.idx)), String(v)); else sh.setv(n.id, String(v)); return v; };
    const ops = (o, a, b) => {
      switch (o) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': if (!b) throw new Fail('division by 0'); return Math.trunc(a / b);
        case '%': if (!b) throw new Fail('division by 0'); return a % b;
        case '**': if (b < 0) throw new Fail('a negative exponent'); return Math.pow(a, b);
        case '<<': return a << b;
        case '>>': return a >> b;
        case '<': return +(a < b);
        case '>': return +(a > b);
        case '<=': return +(a <= b);
        case '>=': return +(a >= b);
        case '==': return +(a === b);
        case '!=': return +(a !== b);
        case '&': return a & b;
        case '|': return a | b;
        case '^': return a ^ b;
      }
      throw new Fail(`${o}: not arithmetic`);
    };
    function ev(n) {
      if (n.v !== undefined) return n.v;
      if (n.id !== undefined) return get(n);
      if (n.u) { const a = ev(n.a); return n.u === '-' ? -a : n.u === '+' ? a : n.u === '!' ? +!a : ~a; }
      if (n.pre) { if (n.a.id === undefined) throw new Fail(`${n.pre} needs a variable`); return put(n.a, get(n.a) + (n.pre === '++' ? 1 : -1)); }
      if (n.post) { if (n.a.id === undefined) throw new Fail(`${n.post} needs a variable`); const v = get(n.a); put(n.a, v + (n.post === '++' ? 1 : -1)); return v; }
      if (n.b === '&&') return ev(n.l) ? +!!ev(n.r) : 0;
      if (n.b === '||') return ev(n.l) ? 1 : +!!ev(n.r);
      if (n.b) return ops(n.b, ev(n.l), ev(n.r));
      if (n.q) return ev(n.c) ? ev(n.yes) : ev(n.no);
      if (n.comma) { ev(n.l); return ev(n.r); }
      if (n.as) {
        const r = ev(n.r);
        return put(n.l, n.as === '=' ? r : ops(n.as.slice(0, -1), get(n.l), r));
      }
      return 0;
    }
    if (!toks.length) return 0;
    const tree = expr();
    if (p < toks.length) throw new Fail(`((${src})): ${toks[p].o || toks[p].n || toks[p].id} isn't understood there`);
    return ev(tree);
  }

  // ---- text: escapes, printf's formats, dates

  function escapeAt(s, i) {
    const nx = s[i + 1];
    const simple = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', e: '\x1b', '\\': '\\', '"': '"', '/': '/' };
    if (nx in simple) return { text: simple[nx], end: i + 2 };
    if (nx === 'x') { const m = /^[0-9a-fA-F]{1,2}/.exec(s.slice(i + 2)); if (m) return { text: String.fromCharCode(parseInt(m[0], 16)), end: i + 2 + m[0].length }; }
    if (nx === 'u' || nx === 'U') {                // (a character by its number: \u00e9, \U0001F600)
      const m = (nx === 'u' ? /^[0-9a-fA-F]{1,4}/ : /^[0-9a-fA-F]{1,8}/).exec(s.slice(i + 2));
      const n = m ? parseInt(m[0], 16) : -1;
      if (m && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)) return { text: String.fromCodePoint(n), end: i + 2 + m[0].length };
    }
    if (/[0-7]/.test(nx || '')) { const m = /^0?[0-7]{1,3}/.exec(s.slice(i + 1)); return { text: String.fromCharCode(parseInt(m[0], 8) & 255), end: i + 1 + m[0].length }; }
    if (nx === 'c') return { text: '', end: s.length, stop: true };
    return { text: nx === undefined ? '\\' : '\\' + nx, end: i + 2 };
  }
  function unescape(s) {
    let out = '', stop = false;
    for (let i = 0; i < s.length;) {
      if (s[i] === '\\') { const r = escapeAt(s, i); out += r.text; i = r.end; if (r.stop) { stop = true; break; } continue; }
      out += s[i++];
    }
    return { text: out, stop };
  }
  function gfmt(n, p) {
    if (!Number.isFinite(n)) return String(n);
    if (n === 0) return '0';
    const e = Math.floor(Math.log10(Math.abs(n)));
    let s = e < -4 || e >= p ? n.toExponential(p - 1).replace(/e([+-])(\d)$/, 'e$10$2') : n.toPrecision(p);
    if (s.includes('e')) s = s.replace(/\.?0+e/, 'e');
    else if (s.includes('.')) s = s.replace(/\.?0+$/, '');
    return s;
  }
  function numArg(v) {
    if (typeof v === 'number') return v;
    const t = String(v === undefined ? '' : v).trim();
    if (/^['"]./.test(t)) return t.charCodeAt(1);
    if (/^[-+]?0[xX][0-9a-fA-F]+$/.test(t)) return parseInt(t, 16);
    const n = parseFloat(t);
    return Number.isFinite(n) ? n : 0;
  }
  /* printf's format, as the shell's printf and awk's take it: {text, used} (how many arguments it took). */
  function format(fmt, args, awk) {
    let used = 0, out = '';
    const next = () => (used < args.length ? args[used++] : undefined);
    for (let i = 0; i < fmt.length; i++) {
      const ch = fmt[i];
      if (ch === '\\' && !awk) { const r = escapeAt(fmt, i); out += r.text; i = r.end - 1; if (r.stop) break; continue; }
      if (ch !== '%') { out += ch; continue; }
      const m = /^%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d*))?([diouxXeEfFgGcsb%])/.exec(fmt.slice(i));
      if (!m) { out += ch; continue; }
      i += m[0].length - 1;
      if (m[4] === '%') { out += '%'; continue; }
      const flags = m[1];
      const width = m[2] === '*' ? numArg(next()) : m[2] ? Number(m[2]) : 0;
      const prec = m[3] === undefined ? null : m[3] === '*' ? numArg(next()) : Number(m[3] || 0);
      const v = next();
      let s;
      const sign = (n, body) => (n < 0 ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '') + body;
      switch (m[4]) {
        case 'd': case 'i': { const n = Math.trunc(numArg(v)); let b = String(Math.abs(n)); if (prec !== null) b = b.padStart(prec, '0'); s = sign(n, b); break; }
        case 'u': s = String(Math.trunc(Math.abs(numArg(v)))); break;
        case 'o': s = (Math.trunc(numArg(v)) >>> 0).toString(8); break;
        case 'x': s = (Math.trunc(numArg(v)) >>> 0).toString(16); break;
        case 'X': s = (Math.trunc(numArg(v)) >>> 0).toString(16).toUpperCase(); break;
        case 'f': case 'F': { const n = numArg(v); s = sign(n, Math.abs(n).toFixed(prec === null ? 6 : prec)); break; }
        case 'e': case 'E': {
          const n = numArg(v);
          s = sign(n, Math.abs(n).toExponential(prec === null ? 6 : prec).replace(/e([+-])(\d)$/, 'e$10$2'));
          if (m[4] === 'E') s = s.toUpperCase();
          break;
        }
        case 'g': case 'G': { const n = numArg(v); s = sign(n, gfmt(Math.abs(n), prec === null ? 6 : prec || 1)); if (m[4] === 'G') s = s.toUpperCase(); break; }
        case 'c': s = awk && typeof v === 'number' ? String.fromCharCode(v) : String(v === undefined ? '' : v).slice(0, 1); break;
        case 's': s = String(v === undefined ? '' : v); if (prec !== null) s = s.slice(0, prec); break;
        case 'b': s = unescape(String(v === undefined ? '' : v)).text; break;
      }
      if (s.length < width) {
        if (flags.includes('-')) s = s.padEnd(width);
        else if (flags.includes('0') && /[diouxXeEfFgG]/.test(m[4])) { const sg = /^[-+ ]/.test(s) ? s[0] : ''; s = sg + s.slice(sg.length).padStart(width - sg.length, '0'); }
        else s = s.padStart(width);
      }
      out += s;
    }
    return { text: out, used };
  }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function zone(d) {
    try {
      const z = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find((x) => x.type === 'timeZoneName');
      return z ? z.value : 'local';
    } catch { return 'local'; }
  }
  function strftime(fmt, d, utc) {
    const g = (k) => (utc ? d['getUTC' + k]() : d['get' + k]());
    const p2 = (n) => String(n).padStart(2, '0');
    const off = utc ? 0 : -d.getTimezoneOffset();
    return fmt.replace(/%([a-zA-Z%])/g, (m, k) => {
      switch (k) {
        case 'Y': return String(g('FullYear'));
        case 'y': return p2(g('FullYear') % 100);
        case 'm': return p2(g('Month') + 1);
        case 'd': return p2(g('Date'));
        case 'e': return String(g('Date')).padStart(2, ' ');
        case 'H': return p2(g('Hours'));
        case 'I': return p2(((g('Hours') + 11) % 12) + 1);
        case 'M': return p2(g('Minutes'));
        case 'S': return p2(g('Seconds'));
        case 'p': return g('Hours') < 12 ? 'AM' : 'PM';
        case 'b': case 'h': return MON[g('Month')];
        case 'B': return MONTH[g('Month')];
        case 'a': return DAY[g('Day')];
        case 'A': return DAYS[g('Day')];
        case 'u': return String(g('Day') || 7);
        case 'w': return String(g('Day'));
        case 'j': { const start = utc ? Date.UTC(g('FullYear'), 0, 1) : new Date(g('FullYear'), 0, 1).getTime(); return String(Math.floor((d.getTime() - start) / 86400000) + 1).padStart(3, '0'); }
        case 's': return String(Math.floor(d.getTime() / 1000));
        case 'N': return String(d.getMilliseconds() * 1e6).padStart(9, '0');
        case 'z': return (off >= 0 ? '+' : '-') + p2(Math.floor(Math.abs(off) / 60)) + p2(Math.abs(off) % 60);
        case 'Z': return utc ? 'UTC' : zone(d);
        case 'F': return strftime('%Y-%m-%d', d, utc);
        case 'T': return strftime('%H:%M:%S', d, utc);
        case 'D': return strftime('%m/%d/%y', d, utc);
        case 'R': return strftime('%H:%M', d, utc);
        case 'c': return strftime('%a %b %e %H:%M:%S %Y', d, utc);
        case 'n': return '\n';
        case 't': return '\t';
        case '%': return '%';
        default: return m;
      }
    });
  }
  function lsDate(ms) {
    if (!ms) return ''.padStart(12);
    const d = new Date(ms);
    const recent = Math.abs(Date.now() - d.getTime()) < 182 * 86400000;
    return `${MON[d.getMonth()]} ${String(d.getDate()).padStart(2)} ${recent ? strftime('%H:%M', d) : String(d.getFullYear()).padStart(5)}`;
  }

  // ---- paths: / holds Downloads and Apps (written) and PocketGod (read); the app's own words for them have no first slash

  const ROOTS = ['/Downloads', '/Apps', '/PocketGod'];
  const inside = (a) => a === '/' || ROOTS.some((r) => a === r || a.startsWith(r + '/'));
  const writable = (a) => ['/Downloads', '/Apps'].some((r) => a === r || a.startsWith(r + '/'));
  const outside = (a) => (inside(a) ? '' : ' (this shell sees /Downloads, /Apps and /PocketGod)');
  const baseName = (a) => a.split('/').filter(Boolean).pop() || '/';
  const dirName = (a) => { const p = a.split('/').filter(Boolean); p.pop(); return '/' + p.join('/'); };
  const join = (d, n) => (d === '/' ? '/' + n : d + '/' + n);
  const byName = (x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0);
  /* Links the phone opens that would install an app: refused, the owner's way being the file and the share list. */
  function installLink(url) {
    return /^(apple-magnifier|itms-services|itms-apps|sideloadly|altstore|trollstore):/i.test(String(url || '').trim());
  }

  // ---- flags, as most commands take them: -abc, -n 5, -n5, --name, --name=value; "--" ends them

  function opts(args, takes, longTakes, many) {
    const o = {}, rest = [];
    let i = 0;
    const put = (k, v) => { if ((many || '').includes(k)) (o[k] = o[k] || []).push(v); else o[k] = v; };
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') { i++; break; }
      if (a.startsWith('--') && a.length > 2) {
        const eq = a.indexOf('=');
        const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
        if (eq > 0) put(name, a.slice(eq + 1));
        else if ((longTakes || []).includes(name)) put(name, args[++i]);
        else o[name] = true;
        continue;
      }
      if (a.length > 1 && a[0] === '-' && !/^-\d/.test(a)) {
        for (let k = 1; k < a.length; k++) {
          const ch = a[k];
          if ((takes || '').includes(ch)) {
            const v = k + 1 < a.length ? a.slice(k + 1) : args[++i];
            if (v === undefined) throw new Fail(`-${ch} needs a value`);
            put(ch, v);
            break;
          }
          o[ch] = (o[ch] === true ? 2 : o[ch] > 1 ? o[ch] + 1 : true);
        }
        continue;
      }
      rest.push(a);
    }
    rest.push(...args.slice(i));
    return { o, rest };
  }

  /* {a,b,c} and {1..5} in a word's own unquoted text: one word each (as bash makes them; dash leaves them be). */
  function braces(parts) {
    for (let k = 0; k < parts.length; k++) {
      const p = parts[k];
      if (p.t !== 's' || p.q) continue;
      const m = /\{([^{}]*,[^{}]*|-?\d+\.\.-?\d+|[a-zA-Z]\.\.[a-zA-Z])\}/.exec(p.v);
      if (!m) continue;
      let alts;
      const r = /^(-?\d+)\.\.(-?\d+)$/.exec(m[1]) || /^([a-zA-Z])\.\.([a-zA-Z])$/.exec(m[1]);
      if (r) {
        const num = /\d/.test(r[1]);
        const a = num ? Number(r[1]) : r[1].charCodeAt(0), b = num ? Number(r[2]) : r[2].charCodeAt(0);
        alts = [];
        const wide = num && (/^-?0\d/.test(r[1]) || /^-?0\d/.test(r[2])) ? Math.max(r[1].length, r[2].length) : 0;   // ({01..10})
        const pad = (x) => (x < 0 ? '-' + String(-x).padStart(wide - 1, '0') : String(x).padStart(wide, '0'));
        for (let x = a; a <= b ? x <= b : x >= b; x += a <= b ? 1 : -1) { alts.push(num ? pad(x) : String.fromCharCode(x)); if (alts.length > 10000) break; }
      } else alts = m[1].split(',');
      const out = [];
      for (const alt of alts) {
        const copy = parts.slice();
        copy[k] = { t: 's', v: p.v.slice(0, m.index) + alt + p.v.slice(m.index + m[0].length), q: false };
        out.push(...braces(copy));
      }
      return out;
    }
    return [parts];
  }

  // ---- the session: its folder, its variables, its functions, and running what it is given

  class Return extends Error { constructor(code) { super('return'); this.code = code; } }
  const DECL = new Set(['local', 'declare', 'typeset', 'export', 'readonly']);
  const DEPTH = 100;                       // (functions inside functions, at most)
  const copyArrays = (a) => { const o = {}; for (const k of Object.keys(a)) o[k] = { assoc: a[k].assoc, m: new Map(a[k].m) }; return o; };
  /* Text split as the shell splits words: at IFS (a space, a tab and a new line, unless IFS says otherwise). */
  function ifsSplit(v, ifs, most) {
    if (ifs === undefined) ifs = ' \t\n';
    if (ifs === '') return v === '' ? [] : [v];
    const white = (c) => ' \t\n'.includes(c) && ifs.includes(c);
    const hard = (c) => ifs.includes(c) && !' \t\n'.includes(c);
    const out = [];
    let i = 0, cur = '';
    while (i < v.length && white(v[i])) i++;
    for (; i < v.length; i++) {
      if (most && out.length === most - 1) { cur = v.slice(i); i = v.length; break; }
      const c = v[i];
      if (hard(c) || white(c)) {
        let j = i;
        while (j < v.length && white(v[j])) j++;
        if (j < v.length && hard(v[j])) { j++; while (j < v.length && white(v[j])) j++; }
        else if (hard(c)) { /* (one hard separator) */ }
        out.push(cur);
        cur = '';
        i = j - 1;
        continue;
      }
      cur += c;
    }
    if (most && out.length === most - 1 && cur) {
      let e = cur.length;
      while (e > 0 && white(cur[e - 1])) e--;
      cur = cur.slice(0, e);
    }
    if (cur !== '' ) out.push(cur);
    return out;
  }

  class Session {
    constructor(io, o) {
      this.io = io;
      this.o = o || {};
      this.cwd = inside(this.o.cwd || '') && this.o.cwd !== '/' ? this.o.cwd : HOME;
      this.vars = { HOME, PWD: this.cwd, OLDPWD: this.cwd, USER: this.o.user || 'mobile', SHELL: '/bin/sh', TERM: 'dumb',
        TMPDIR: HOME + '/.tmp', OPTIND: '1', PATH: '/bin' };
      this.arrays = {};                    // name -> {assoc, m: Map(key -> text)}
      this.funcs = {};                     // name -> its body
      this.aliases = {};
      this.locals = [];                    // (one frame for each function running: what its locals hid)
      this.readonly = new Set();
      this.opts = { errexit: false, nounset: false, xtrace: false, pipefail: false };
      this.traps = {};
      this.jobs = [];
      this.lastJob = '';
      this.history = [];
      this.dirs = [];
      this.code = 0;
      this.argv = [];
      this.inCond = 0;
      this.until = Infinity;
      this.steps = 0;
      this.depth = 0;
      this.funcDepth = 0;
      this.funcNames = [];
      this.started = Date.now();
      this.killed = false;
      this.sourcing = 0;
      this.arrays.PIPESTATUS = { assoc: false, m: new Map() };
    }
    get errexit() { return this.opts.errexit; }
    set errexit(v) { this.opts.errexit = !!v; }
    /* One command line: {out, err, code, cwd}, in seconds at most. */
    async run(line, seconds) {
      const out = new Sink(), err = new Sink();
      const limit = seconds || 60;
      this.until = Date.now() + limit * 1000;
      this.steps = 0;
      this.topErr = err;
      this.killed = false;
      const text = String(line || '');
      if (text.trim()) { this.history.push(text); if (this.history.length > 500) this.history.shift(); }
      const io = { input: new Input(EMPTY), out, err };
      let code;
      try {
        code = await this.list(parse(text), io);
      } catch (e) {
        code = this.caught(e, err);
      }
      try { await this.waitAll(); } catch (e) { code = this.caught(e, err); }
      if (this.traps.EXIT) {
        const trap = this.traps.EXIT;
        delete this.traps.EXIT;
        try { await this.list(parse(trap), io); } catch (e) { this.caught(e, err); }
      }
      this.code = code;
      return { out: shown(out), err: shown(err), code, cwd: this.cwd };
    }
    caught(e, err) {
      if (e instanceof Parse) { err.write(`sh: ${e.message}\n`); return 2; }
      if (e instanceof Stop) { err.write(`sh: stopped: ${e.message}\n`); return 124; }
      if (e instanceof Leave) return e.code;
      if (e instanceof Return) return e.code;
      if (e instanceof Loop) return 0;
      if (e instanceof Fail) { err.write(`sh: ${e.message}\n`); return 1; }
      err.write(`sh: ${(e && e.message) || e}\n`);
      return 1;
    }
    tick() {
      if (this.killed) throw new Stop('stopped by kill');
      if (++this.steps > STEPS) throw new Stop(`more than ${STEPS} steps`);
      if (Date.now() > this.until) throw new Stop('out of time');
    }

    // ---- variables: plain ones, lists (name=(a b), name[i]) and tables (declare -A), locals

    getv(name) {
      if (name in this.vars) return this.vars[name];
      const a = this.arrays[name];
      if (a) return a.m.get('0');
      const sp = this.dynamic(name);
      return sp;
    }
    dynamic(name) {
      if (name === 'RANDOM') return String(Math.floor(Math.random() * 32768));
      if (name === 'SECONDS') return String(Math.floor((Date.now() - this.started) / 1000));
      if (name === 'EPOCHSECONDS') return String(Math.floor(Date.now() / 1000));
      if (name === 'FUNCNAME') return this.funcNames[this.funcNames.length - 1];
      if (name === 'PWD') return this.cwd;
      if (name === 'LINENO') return String(this.lineno || 0);
      return undefined;
    }
    setv(name, v) {
      if (this.readonly.has(name)) throw new Fail(`${name}: read only`);
      const a = this.arrays[name];
      if (a) { a.m.set('0', String(v)); return; }
      this.vars[name] = String(v);
    }
    unsetv(name) {
      if (this.readonly.has(name)) throw new Fail(`${name}: read only`);
      delete this.vars[name];
      delete this.arrays[name];
    }
    array(name, assoc) {
      if (this.readonly.has(name)) throw new Fail(`${name}: read only`);
      let a = this.arrays[name];
      if (!a) {
        a = this.arrays[name] = { assoc: !!assoc, m: new Map() };
        if (name in this.vars) { a.m.set('0', this.vars[name]); delete this.vars[name]; }
      }
      return a;
    }
    key(name, raw) {
      const a = this.arrays[name];
      if (a && a.assoc) return raw;
      const n = arith(raw, this);
      if (n < 0) { const ks = this.keys(name); const last = ks.length ? Number(ks[ks.length - 1]) : -1; return String(last + 1 + n); }
      return String(n);
    }
    keys(name) {
      const a = this.arrays[name];
      if (!a) return name in this.vars ? ['0'] : [];
      const ks = Array.from(a.m.keys());
      return a.assoc ? ks : ks.sort((x, y) => Number(x) - Number(y));
    }
    values(name) {
      const a = this.arrays[name];
      if (!a) return name in this.vars ? [this.vars[name]] : [];
      return this.keys(name).map((k) => a.m.get(k));
    }
    element(name, key) {
      const a = this.arrays[name];
      if (!a) return key === '0' ? this.getv(name) : undefined;
      return a.m.get(key);
    }
    setElement(name, key, v) { this.array(name).m.set(key, String(v)); }
    setList(name, list, append, assoc) {
      const a = this.array(name, assoc);
      if (!append) a.m.clear();
      let next = append && !a.assoc ? (this.keys(name).length ? Number(this.keys(name).slice(-1)[0]) + 1 : 0) : 0;
      for (const item of list) {
        if (item && typeof item === 'object') {
          const k = a.assoc ? item.key : String(arith(item.key, this));
          a.m.set(k, item.value);
          if (!a.assoc) next = Number(k) + 1;
        } else if (a.assoc) throw new Fail(`${name}: a table's items are given as [key]=value`);
        else a.m.set(String(next++), item);
      }
    }
    /* Remember what a function's local hides, to put it back when the function ends. */
    hide(name) {
      const frame = this.locals[this.locals.length - 1];
      if (!frame) throw new Fail('local is only for use in a function');
      if (frame.has(name)) return;
      frame.set(name, { had: name in this.vars, v: this.vars[name], arr: this.arrays[name] ? { assoc: this.arrays[name].assoc, m: new Map(this.arrays[name].m) } : null });
      delete this.vars[name];
      delete this.arrays[name];
    }
    unhide(frame) {
      for (const [name, was] of frame) {
        delete this.vars[name];
        delete this.arrays[name];
        if (was.had) this.vars[name] = was.v;
        if (was.arr) this.arrays[name] = was.arr;
      }
    }
    snapshot() {
      return { cwd: this.cwd, vars: Object.assign({}, this.vars), arrays: copyArrays(this.arrays), funcs: Object.assign({}, this.funcs),
        aliases: Object.assign({}, this.aliases), opts: Object.assign({}, this.opts), traps: Object.assign({}, this.traps), argv: this.argv };
    }
    restore(k) {
      this.cwd = k.cwd; this.vars = k.vars; this.arrays = k.arrays; this.funcs = k.funcs;
      this.aliases = k.aliases; this.opts = k.opts; this.traps = k.traps; this.argv = k.argv;
    }
    special(name) {
      if (name === '?') return String(this.code);
      if (name === '#') return String(this.argv.length);
      if (name === '$') return '4242';
      if (name === '!') return this.lastJob;
      if (name === '-') return `${this.opts.errexit ? 'e' : ''}h${this.opts.nounset ? 'u' : ''}${this.opts.xtrace ? 'x' : ''}Bc`;
      if (name === '0') return 'sh';
      if (/^[0-9]+$/.test(name)) return this.argv[Number(name) - 1];
      return undefined;
    }

    // ---- running

    async list(node, io) {
      let code = 0;
      for (const it of node.items) {
        code = await this.exec(it, io);
        this.code = code;
        if (code && this.opts.errexit && !this.inCond && (it.t === 'pipe' || it.t === 'cmd')) throw new Leave(code);
      }
      return code;
    }
    async exec(node, io) {
      this.tick();
      if (node.t === 'list') return this.list(node, io);
      if (node.t === 'bg') return this.background(node, io);
      if (node.t === 'and' || node.t === 'or') {
        this.inCond++;
        let c;
        try { c = await this.exec(node.a, io); } finally { this.inCond--; }
        this.code = c;
        return (c === 0) === (node.t === 'and') ? this.exec(node.b, io) : c;
      }
      if (node.t === 'pipe') return this.pipe(node, io);
      return this.compound(node, io);
    }
    async pipe(node, io) {
      const t0 = Date.now();
      let input = io.input, code = 0;
      const codes = [];
      if (node.bang) this.inCond++;
      try {
        for (let i = 0; i < node.cmds.length; i++) {
          const last = i === node.cmds.length - 1;
          const out = last ? io.out : new Sink();
          const c = await this.compound(node.cmds[i], { input, out, err: io.err });
          codes.push(c);
          if (!last) input = new Input(out.bytes());
        }
      } finally { if (node.bang) this.inCond--; }
      code = codes.length ? codes[codes.length - 1] : 0;
      if (this.opts.pipefail) for (const c of codes) if (c) code = c;
      if (node.cmds.length) this.arrays.PIPESTATUS = { assoc: false, m: new Map(codes.map((c, k) => [String(k), String(c)])) };
      if (node.bang) code = code ? 0 : 1;
      if (node.timed) io.err.write(`\nreal\t${clockTime((Date.now() - t0) / 1000)}\n`);
      this.code = code;
      return code;
    }
    /* cmd &: run on its own, the line going on at once; its output joins the line's; wait waits for it. */
    background(node, io) {
      const child = this.fork();
      const id = this.jobs.length ? this.jobs[this.jobs.length - 1].id + 1 : 1;
      const job = { id, pid: String(4300 + id), src: node.src, state: 'Running', code: null, child, at: Date.now() };
      job.done = (async () => {
        try { job.code = await child.exec(node.node, { input: new Input(EMPTY), out: io.out, err: io.err }); } catch (e) { job.code = child.killed ? 143 : child.caught(e, io.err); }
        job.state = job.code === 143 ? 'Killed' : 'Done';
        return job.code;
      })();
      this.jobs.push(job);
      this.lastJob = job.pid;
      return 0;
    }
    fork() {
      const c = new Session(this.io, this.o);
      const k = this.snapshot();
      c.restore(k);
      c.funcs = this.funcs;
      c.until = this.until;
      c.topErr = this.topErr;
      c.history = this.history;
      return c;
    }
    async waitAll() {
      for (const job of this.jobs) if (job.state === 'Running') await job.done;
      this.jobs = this.jobs.filter((j) => j.state === 'Running');
    }
    async compound(node, io) {
      try {
        return await this.redirected(node.redirs, io, async (cur) => {
          switch (node.t) {
            case 'cmd': return this.simple(node, cur);
            case 'group': return this.list(node.body, cur);
            case 'fdef': this.funcs[node.name] = node.body; return 0;
            case 'sub': {
              const keep = this.snapshot();
              try { return await this.list(node.body, cur); } catch (e) { if (e instanceof Leave) return e.code; throw e; } finally {
                const trap = this.traps.EXIT;                  // (one set in it runs as it ends)
                if (trap && trap !== keep.traps.EXIT) { try { await this.list(parse(trap), cur); } catch (e) { this.caught(e, cur.err); } }
                this.restore(keep);
              }
            }
            case 'arith': {
              const v = arith(await this.arithText(node.src), this);
              return v ? 0 : 1;
            }
            case 'cond': return (await this.cond(node.expr)) ? 0 : 1;
            case 'if':
              for (const c of node.clauses) {
                this.inCond++;
                let r;
                try { r = await this.list(c.cond, cur); } finally { this.inCond--; }
                if (r === 0) return this.list(c.body, cur);
              }
              return node.other ? this.list(node.other, cur) : 0;
            case 'for': {
              const items = node.items ? await this.words(node.items) : this.argv.slice();
              let code = 0;
              for (const v of items) {
                this.tick();
                this.setv(node.name, v);
                try { code = await this.list(node.body, cur); } catch (e) {
                  if (!(e instanceof Loop)) throw e;
                  if (e.n > 1) { e.n--; throw e; }
                  if (e.kind === 'break') break;
                }
              }
              return code;
            }
            case 'for3': {
              let code = 0;
              if (node.init.trim()) arith(await this.arithText(node.init), this);
              for (;;) {
                this.tick();
                if (node.test.trim() && !arith(await this.arithText(node.test), this)) break;
                try { code = await this.list(node.body, cur); } catch (e) {
                  if (!(e instanceof Loop)) throw e;
                  if (e.n > 1) { e.n--; throw e; }
                  if (e.kind === 'break') break;
                }
                if (node.step.trim()) arith(await this.arithText(node.step), this);
              }
              return code;
            }
            case 'select': {
              const items = node.items ? await this.words(node.items) : this.argv.slice();
              let code = 0;
              for (;;) {
                this.tick();
                items.forEach((v, k) => cur.err.write(`${k + 1}) ${v}\n`));
                cur.err.write(`${this.vars.PS3 || '#? '}`);
                const line = cur.input.line();
                if (line === null) { cur.err.write('\n'); return 1; }
                this.vars.REPLY = line;
                const n = Number(line.trim());
                this.setv(node.name, Number.isInteger(n) && n >= 1 && n <= items.length ? items[n - 1] : '');
                try { code = await this.list(node.body, cur); } catch (e) {
                  if (!(e instanceof Loop)) throw e;
                  if (e.n > 1) { e.n--; throw e; }
                  if (e.kind === 'break') break;
                }
              }
              return code;
            }
            case 'while': {
              let code = 0;
              for (;;) {
                this.tick();
                this.inCond++;
                let c;
                try { c = await this.list(node.cond, cur); } finally { this.inCond--; }
                if ((c === 0) === node.until) break;
                try { code = await this.list(node.body, cur); } catch (e) {
                  if (!(e instanceof Loop)) throw e;
                  if (e.n > 1) { e.n--; throw e; }
                  if (e.kind === 'break') break;
                }
              }
              return code;
            }
            case 'case': {
              const word = await this.one(node.word, true);
              for (const item of node.items) {
                for (const pat of item.pats) {
                  const f = (await this.fields(pat, true))[0] || { pat: '' };
                  if (new RegExp('^' + globSrc(f.pat, false) + '$').test(word)) return this.list(item.body, cur);
                }
              }
              return 0;
            }
          }
          throw new Fail('not something this shell does');
        });
      } catch (e) {
        if (e instanceof Fail) { io.err.write(`sh: ${e.message}\n`); return 1; }
        throw e;
      }
    }
    /* [[ ... ]]: tests, == with a pattern, =~ with a regular expression (its groups in BASH_REMATCH). */
    async cond(n) {
      if (n.t === 'and') return (await this.cond(n.a)) && this.cond(n.b);
      if (n.t === 'or') return (await this.cond(n.a)) || this.cond(n.b);
      if (n.t === 'not') return !(await this.cond(n.a));
      if (n.t === 'un') {
        if (n.o === '-v') { const name = await this.one(n.w, true); return name in this.vars || !!this.arrays[name]; }
        const x = await this.one(n.w, true);
        if (n.o === '-z') return x === '';
        if (n.o === '-n') return x !== '';
        return testExpr([n.o, x], this);
      }
      const a = await this.one(n.a, true);
      if (n.o === '=~') {
        let src = '';
        for (const piece of n.re) {
          if (piece.k === 'lit') { src += piece.v; continue; }
          for (const f of await this.fields(piece.parts, true)) src += f.pat.replace(/\\(.)/g, (m, c) => escRe(c));
        }
        const m = regex(ere(src), '', '[[ =~ ]]').exec(a);
        this.arrays.BASH_REMATCH = { assoc: false, m: new Map((m || []).map((x, k) => [String(k), x === undefined ? '' : x])) };
        return !!m;
      }
      const b = await this.one(n.b, true);
      if (n.o === '==' || n.o === '=' || n.o === '!=') {
        const f = (await this.fields(n.b, true))[0] || { pat: '' };
        const same = new RegExp('^' + globSrc(f.pat, false) + '$').test(a);
        return n.o === '!=' ? !same : same;
      }
      if (n.o === '<') return a < b;
      if (n.o === '>') return a > b;
      if (['-eq', '-ne', '-lt', '-le', '-gt', '-ge'].includes(n.o)) {
        const x = arith(a, this), y = arith(b, this);
        return { '-eq': x === y, '-ne': x !== y, '-lt': x < y, '-le': x <= y, '-gt': x > y, '-ge': x >= y }[n.o];
      }
      return testExpr([a, n.o, b], this);
    }
    /* Redirections: what comes in, and where what goes out goes (a file in /Downloads, written once it is done). */
    async redirected(redirs, io, run) {
      if (!redirs || !redirs.length) return run(io);
      const cur = { input: io.input, out: io.out, err: io.err };
      const files = [];
      for (const r of redirs) {
        if (r.op === '<<') { cur.input = new Input(utf8(r.quoted ? r.body : await this.one(readDouble(r.body, 0, null).parts, true))); continue; }
        if (r.op === '<<<') { cur.input = new Input(utf8((await this.one(r.target, true)) + '\n')); continue; }
        const target = await this.one(r.target, true);
        if (r.op === '<') { cur.input = new Input(await this.readFile(target)); continue; }
        if (r.op === '<&') continue;
        const fd = r.fd === null ? 1 : r.fd;
        if (r.op === '>&' && /^[0-9]$/.test(target)) {
          const to = target === '2' ? cur.err : cur.out;
          if (fd === 2) cur.err = to; else cur.out = to;
          continue;
        }
        const both = r.op === '&>' || r.op === '&>>' || r.op === '>&';
        let sink;
        if (target === '/dev/null') sink = new Sink(0);
        else if (target === '/dev/stdout') sink = io.out;
        else if (target === '/dev/stderr') sink = io.err;
        else {
          const a = this.abs(target);
          this.mayWrite(a);
          const st = await this.stat(a);
          if (st && st.dir) throw new Fail(`${target}: a folder`);
          sink = new Sink(MOST);
          files.push({ sink, a, append: r.op === '>>' || r.op === '&>>' });
        }
        if (both) { cur.out = sink; cur.err = sink; } else if (fd === 2) cur.err = sink; else cur.out = sink;
      }
      try {
        return await run(cur);
      } finally {
        for (const f of files) await this.writeFile(f.a, f.sink.bytes(), f.append);
      }
    }
    /* What an assignment gives: its text, or a list's items (name=(...)). */
    async assigned(a) {
      const arr = a.parts.find((x) => x.t === 'arr');
      if (!arr) return this.one(a.parts, true);
      const items = [];
      for (const tk of lex(arr.src)) {
        if (tk.k !== 'w') continue;
        const m = /^\[([^\]]*)\]\+?=/.exec(tk.raw);
        if (m && tk.parts[0] && tk.parts[0].t === 's' && !tk.parts[0].q) {
          const ia = assignOf([{ t: 's', v: 'x' + tk.parts[0].v, q: false }].concat(tk.parts.slice(1)));
          if (ia && ia.index) { items.push({ key: await this.one(ia.index, true), value: await this.one(ia.parts, true) }); continue; }
        }
        items.push(...(await this.expand(tk.parts)));
      }
      return { list: items };
    }
    async assign(a, local) {
      const v = await this.assigned(a);
      if (local) this.hide(a.name);
      if (v && typeof v === 'object') { this.setList(a.name, v.list, a.append, this.arrays[a.name] && this.arrays[a.name].assoc); return; }
      if (a.index) {
        const raw = await this.one(a.index, true);
        const key = this.key(a.name, raw);
        this.setElement(a.name, key, a.append ? (this.element(a.name, key) || '') + v : v);
        return;
      }
      this.setv(a.name, a.append ? (this.getv(a.name) || '') + v : v);
    }
    async simple(node, io) {
      let args, decl = null;
      if (node.line) this.lineno = node.line;
      const first = node.words.length ? await this.expand(node.words[0]) : [];
      if (first.length === 1 && DECL.has(first[0])) {
        args = [first[0]];
        decl = [];
        for (const w of node.words.slice(1)) {
          if (assignOf(w)) { decl.push(w); args.push(await this.one(w.filter((x) => x.t !== 'arr'), true)); continue; }
          for (const x of await this.expand(w)) { decl.push([{ t: 's', v: x, q: true }]); args.push(x); }
        }
      } else args = first.concat(await this.words(node.words.slice(1)));
      if (!args.length) {
        this.lastSub = null;
        for (const a of node.assigns) await this.assign(a);
        return this.lastSub === null ? 0 : this.lastSub;
      }
      if (this.aliases[args[0]] !== undefined && !this.inAlias) {
        this.inAlias = true;
        try { args = (await this.words(parse(this.aliases[args[0]]).items[0].cmds[0].words || [])).concat(args.slice(1)); } catch { /* (an alias that isn't a command) */ } finally { this.inAlias = false; }
      }
      if (this.opts.xtrace) io.err.write(`+ ${args.join(' ')}\n`);
      const saved = {};
      for (const a of node.assigns) { saved[a.name] = this.vars[a.name]; this.vars[a.name] = await this.one(a.parts, true); }
      try {
        return await this.call(args, io, false, decl);
      } finally {
        for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete this.vars[k]; else this.vars[k] = saved[k]; }
      }
    }
    async call(args, io, noFunction, words) {
      this.tick();
      const name = args[0];
      if (this.funcs[name] && !noFunction) return this.callFunction(name, args.slice(1), io);
      const fn = COMMANDS[name];
      if (!fn) {
        if (name.includes('/') || /\.sh$/.test(name)) return this.script(name, args.slice(1), io, false);
        io.err.write(`sh: ${name}: not found (help lists the commands this shell has)\n`);
        return 127;
      }
      const c = new Ctx(this, name, args.slice(1), io);
      if (words) c.words = words;
      try {
        const code = await fn(c);
        return typeof code === 'number' ? code : 0;
      } catch (e) {
        if (e instanceof Fail) { io.err.write(`${name}: ${e.message}\n`); return 1; }
        if (e instanceof SyntaxError || e instanceof RangeError || e instanceof TypeError) { io.err.write(`${name}: ${e.message}\n`); return 2; }
        throw e;
      }
    }
    async callFunction(name, args, io) {
      if (this.funcDepth >= DEPTH) throw new Fail(`${name}: more than ${DEPTH} functions inside each other`);
      const keepArgv = this.argv;
      const frame = new Map();
      this.argv = args;
      this.locals.push(frame);
      this.funcNames.push(name);
      this.funcDepth++;
      try {
        return await this.exec(this.funcs[name], io);
      } catch (e) {
        if (e instanceof Return) return e.code;
        throw e;
      } finally {
        this.funcDepth--;
        this.funcNames.pop();
        this.locals.pop();
        this.unhide(frame);
        this.argv = keepArgv;
      }
    }
    /* Commands from text (sh -c, a script), as a shell of their own: what they change stays there, unless here
       (source). */
    async sub(src, args, io, here) {
      const keep = this.snapshot();
      this.argv = args || [];
      if (here) this.sourcing++;
      try {
        return await this.list(parse(src), io);
      } catch (e) {
        if (e instanceof Leave) return e.code;
        if (e instanceof Return && here) return e.code;
        if (e instanceof Parse) { io.err.write(`sh: ${e.message}\n`); return 2; }
        throw e;
      } finally {
        if (here) { this.argv = keep.argv; this.sourcing--; }
        else {
          const trap = this.traps.EXIT;
          if (trap && trap !== keep.traps.EXIT) { try { await this.list(parse(trap), io); } catch (e) { this.caught(e, io.err); } }
          this.restore(keep);
        }
      }
    }
    async script(name, args, io, here) {
      let text;
      try { text = str(await this.readFile(name)); } catch (e) {
        if (!(e instanceof Fail)) throw e;
        io.err.write(`sh: ${name}: ${e.message}\n`);
        return 127;
      }
      return this.sub(text, args, io, here);
    }

    // ---- words: variables, $(...), $((...)), ~, splitting and globs

    async words(list) {
      const out = [];
      for (const w of list) out.push(...(await this.expand(w)));
      return out;
    }
    async expand(parts) {
      const out = [];
      for (const word of braces(parts)) for (const f of await this.fields(word, false)) out.push(...(f.glob ? await this.glob(f) : [f.text]));
      return out;
    }
    async one(parts, noSplit) {
      return (await this.fields(parts, noSplit)).map((f) => f.text).join(' ');
    }
    async arithText(src) { return this.one(readDouble(String(src), 0, null).parts, true); }
    async fields(parts, noSplit) {
      const out = [];
      let cur = null;
      const add = (s, quoted) => {
        if (!cur) cur = { text: '', pat: '', glob: false };
        cur.text += s;
        if (quoted) cur.pat += s.replace(/[*?[\]\\]/g, '\\$&');
        else { cur.pat += s; if (/[*?[]/.test(s)) cur.glob = true; }
      };
      const ifs = this.vars.IFS;
      for (const p of parts) {
        if (p.t === 's') { add(p.v, p.q); continue; }
        if (p.t === '~') { add(this.vars.HOME || HOME, true); continue; }
        if (p.t === 'arr') { add('(' + p.src + ')', true); continue; }
        if (p.t === 'ps') {
          const bytes = utf8(await this.capture(p.src));
          this.vfiles = this.vfiles || {};
          const name = `/dev/fd/${63 - (Object.keys(this.vfiles).length % 40)}`;
          this.vfiles[name] = bytes;
          add(name, true);
          continue;
        }
        let v;
        if (p.t === 'v') v = await this.param(p.expr);
        else if (p.t === 'c') v = (await this.capture(p.src)).replace(/\n+$/, '');
        else v = String(arith(await this.arithText(p.src), this));
        if (v && typeof v === 'object') {
          if (p.q && !v.star && !noSplit) {
            v.list.forEach((el, k) => { if (k > 0) { out.push(cur || { text: '', pat: '', glob: false }); cur = null; } add(el, true); });
            if (!v.list.length && cur === null) cur = null;
            continue;
          }
          v = v.list.join(v.star ? (ifs === undefined ? ' ' : ifs.slice(0, 1)) : ' ');
        }
        if (v === undefined || v === null) v = '';
        if (p.q || noSplit) { add(v, true); continue; }
        const pieces = ifsSplit(v, ifs);
        const lead = v !== '' && ifs !== '' && (ifs === undefined ? ' \t\n' : ifs).includes(v[0]);
        const trail = v !== '' && ifs !== '' && (ifs === undefined ? ' \t\n' : ifs).includes(v[v.length - 1]);
        if (lead && cur) { out.push(cur); cur = null; }
        pieces.forEach((piece, k) => {
          if (k > 0 && cur) { out.push(cur); cur = null; }
          add(piece, false);
        });
        if (trail && cur) { out.push(cur); cur = null; }
      }
      if (cur) out.push(cur);
      return out;
    }
    /* ${...}, and $name: text, or {list} for $@, ${a[@]} and the like (each its own word when quoted). */
    async param(expr) {
      if (/^[?#$!\-0]$/.test(expr)) return this.special(expr);
      if (expr === '@' || expr === '*') return { list: this.argv.slice(), star: expr === '*' };
      const word = async (w) => this.one(operand(w), true);
      const pattern = async (w) => {
        const fs = await this.fields(operand(w), true);
        return fs.length ? fs[0].pat : '';
      };
      let m = /^#([A-Za-z_][A-Za-z0-9_]*)\[([@*])\]$/.exec(expr);
      if (m) return String(this.keys(m[1]).length);
      m = /^#([A-Za-z_][A-Za-z0-9_]*)\[(.+)\]$/.exec(expr);
      if (m) return String((this.element(m[1], this.key(m[1], await word(m[2]))) || '').length);
      m = /^#([A-Za-z_][A-Za-z0-9_]*|[0-9]+)$/.exec(expr);
      if (m) return String((/^[0-9]+$/.test(m[1]) ? this.argv[Number(m[1]) - 1] || '' : this.getv(m[1]) || '').length);
      if (expr === '#') return String(this.argv.length);
      m = /^!([A-Za-z_][A-Za-z0-9_]*)\[([@*])\]$/.exec(expr);
      if (m) return { list: this.keys(m[1]), star: m[2] === '*' };
      m = /^!([A-Za-z_][A-Za-z0-9_]*)([@*])$/.exec(expr);
      if (m) return { list: Object.keys(this.vars).concat(Object.keys(this.arrays)).filter((k) => k.startsWith(m[1])).sort(), star: m[2] === '*' };
      m = /^!([A-Za-z_][A-Za-z0-9_]*)$/.exec(expr);
      if (m) { const target = this.getv(m[1]); return target ? (await this.param(target)) : ''; }
      m = /^([A-Za-z_][A-Za-z0-9_]*|[0-9]+)(?:\[([^\]]*)\])?([\s\S]*)$/.exec(expr);
      if (!m) throw new Fail(`\${${expr}}: not something this shell expands`);
      const name = m[1], idx = m[2], rest = m[3];
      let v, list = null, star = false;
      if (/^[0-9]+$/.test(name)) v = this.argv[Number(name) - 1];
      else if (idx === '@' || idx === '*') { list = this.values(name); star = idx === '*'; }
      else if (idx !== undefined) v = this.element(name, this.key(name, await word(idx)));
      else v = this.getv(name);
      if (!rest) {
        if (list) return { list, star };
        if (v === undefined && this.opts.nounset) throw new Fail(`${name}: unbound variable`);
        return v === undefined ? '' : String(v);
      }
      const each = async (fn) => (list ? { list: await Promise.all(list.map(fn)), star } : fn(v === undefined ? '' : String(v)));
      m = /^(:?)([-=+?])([\s\S]*)$/.exec(rest);
      if (m) {
        const empty = list ? !list.length : v === undefined || (m[1] && v === '');
        switch (m[2]) {
          case '-': return empty ? word(m[3]) : (list ? { list, star } : v);
          case '=': if (empty) { const w = await word(m[3]); this.setv(name, w); return w; } return list ? { list, star } : v;
          case '+': return empty ? '' : word(m[3]);
          case '?': if (empty) throw new Fail(`${name}: ${(await word(m[3])) || 'not set'}`); return list ? { list, star } : v;
        }
      }
      m = /^(##|#|%%|%)([\s\S]*)$/.exec(rest);
      if (m) {
        const re = new RegExp('^' + globSrc(await pattern(m[2]), false) + '$');
        const mode = m[1];
        return each(async (x) => {
          if (mode === '#') { for (let i = 0; i <= x.length; i++) if (re.test(x.slice(0, i))) return x.slice(i); }
          else if (mode === '##') { for (let i = x.length; i >= 0; i--) if (re.test(x.slice(0, i))) return x.slice(i); }
          else if (mode === '%') { for (let i = x.length; i >= 0; i--) if (re.test(x.slice(i))) return x.slice(0, i); }
          else { for (let i = 0; i <= x.length; i++) if (re.test(x.slice(i))) return x.slice(0, i); }
          return x;
        });
      }
      m = /^\/(\/|#|%)?((?:\\.|[^/])*)(?:\/([\s\S]*))?$/.exec(rest);
      if (m) {
        const mode = m[1] || '', pat = await pattern(m[2]), to = m[3] === undefined ? '' : await word(m[3]);
        const src = globSrc(pat, false);
        return each(async (x) => {
          if (!pat) return mode === '#' ? to + x : mode === '%' ? x + to : x;
          if (mode === '#') { const r = new RegExp('^' + src); for (let i = x.length; i >= 0; i--) if (new RegExp('^' + src + '$').test(x.slice(0, i))) return to + x.slice(i); return x.replace(r, (s0) => s0); }
          if (mode === '%') { for (let i = 0; i <= x.length; i++) if (new RegExp('^' + src + '$').test(x.slice(i))) return x.slice(0, i) + to; return x; }
          const re = new RegExp(src.replace(/\[\\s\\S\]\*/g, '[\\s\\S]*'), mode === '/' ? 'g' : '');
          return x.replace(re, () => to);
        });
      }
      m = /^:(-?\s*[^:]*?|\s*\([^)]*\)[^:]*)(?::([\s\S]*))?$/.exec(rest);
      if (m && !/^[-=+?]/.test(rest.slice(1))) {
        const off = arith(await word(m[1]), this);
        const len = m[2] === undefined ? null : arith(await word(m[2]), this);
        if (list) {
          let from = off < 0 ? Math.max(0, list.length + off) : off;
          const sliceEnd = len === null ? list.length : len < 0 ? list.length + len : from + len;
          return { list: list.slice(from, sliceEnd), star };
        }
        const x = v === undefined ? '' : String(v);
        const from = off < 0 ? Math.max(0, x.length + off) : off;
        if (len === null) return x.slice(from);
        return len < 0 ? x.slice(from, x.length + len) : x.slice(from, from + len);
      }
      m = /^(\^\^|\^|,,|,)([\s\S]*)$/.exec(rest);
      if (m) {
        return each(async (x) => {
          if (m[1] === '^^') return x.toUpperCase();
          if (m[1] === ',,') return x.toLowerCase();
          if (m[1] === '^') return x.slice(0, 1).toUpperCase() + x.slice(1);
          return x.slice(0, 1).toLowerCase() + x.slice(1);
        });
      }
      if (rest === '@Q') return each(async (x) => `'${x.replace(/'/g, "'\\''")}'`);
      if (rest === '@U') return each(async (x) => x.toUpperCase());
      if (rest === '@L') return each(async (x) => x.toLowerCase());
      throw new Fail(`\${${expr}}: not something this shell expands`);
    }
    async capture(src) {
      const out = new Sink();
      const keep = this.snapshot();
      try {
        await this.list(parse(src), { input: new Input(EMPTY), out, err: this.topErr || new Sink() });
      } catch (e) {
        if (!(e instanceof Leave) && !(e instanceof Return)) throw e;
      } finally {
        const code = this.code;
        this.restore(keep);
        this.code = code;
        this.lastSub = code;
      }
      return str(out.bytes());
    }
    async glob(f) {
      const pat = f.pat;
      const absolute = pat.startsWith('/');
      let cur = [{ a: absolute ? '/' : this.cwd, shown: absolute ? '/' : '' }];
      let wild = false, check = false;
      const show = (d, n) => (d.shown === '' ? n : d.shown.endsWith('/') ? d.shown + n : d.shown + '/' + n);
      for (const seg of pat.split('/')) {
        if (seg === '') continue;
        const next = [];
        if (hasGlob(seg)) {
          wild = true;
          check = false;
          const re = new RegExp('^' + globSrc(seg, true) + '$');
          for (const d of cur) {
            let list;
            try { list = await this.entries(d.a); } catch (e) { if (e instanceof Fail) continue; throw e; }
            for (const e of list.sort(byName)) {
              if (e.name.startsWith('.') && !seg.startsWith('.')) continue;
              if (re.test(e.name)) next.push({ a: join(d.a, e.name), shown: show(d, e.name) });
            }
          }
        } else {
          const lit = seg.replace(/\\(.)/g, '$1');
          for (const d of cur) next.push({ a: this.abs(join(d.a, lit)), shown: show(d, lit) });
          if (wild) check = true;
        }
        cur = next;
        if (!cur.length) break;
      }
      if (check) {
        const ok = [];
        for (const x of cur) if (await this.stat(x.a)) ok.push(x);
        cur = ok;
      }
      return cur.length && wild ? cur.map((x) => x.shown + (pat.endsWith('/') ? '/' : '')) : [f.text];
    }

    // ---- the phone's files, through the app

    abs(p) {
      p = String(p);
      if (p === '~' || p.startsWith('~/')) p = HOME + p.slice(1);
      const parts = p.startsWith('/') ? [] : this.cwd.split('/').filter(Boolean);
      for (const seg of p.split('/')) {
        if (!seg || seg === '.') continue;
        if (seg === '..') parts.pop(); else parts.push(seg);
      }
      if (parts[0] === 'PocketGod' && (parts[1] === 'Downloads' || parts[1] === 'Apps')) parts.splice(0, 1);
      return '/' + parts.join('/');
    }
    rel(a) { return a.slice(1); }
    writable(a) { return writable(a); }
    mayWrite(a) {
      if (!writable(a)) throw new Fail(`${a}: read only (this shell writes only in /Downloads and /Apps)`);
    }
    async app(op, args, timeout) {
      const a = await this.io(op, args || {}, timeout || 30000);
      if (!a || !a.ok) throw new Fail(String((a && a.text) || 'the phone said no').replace(/\.$/, ''));
      return a;
    }
    async stat(a) {
      if (a === '/' || ROOTS.includes(a)) return { dir: true, size: 0, mtime: 0 };
      if (!inside(a)) return null;
      const r = await this.io('stat', { path: this.rel(a) }, 20000);
      return r && r.ok ? { dir: !!r.dir, size: Number(r.size) || 0, mtime: Number(r.mtime) || 0 } : null;
    }
    async entries(a) {
      if (!inside(a)) throw new Fail(`${a}: no such folder${outside(a)}`);
      const r = await this.app('list', { path: this.rel(a) });
      return (r.entries || []).map((e) => ({ name: String(e.name), dir: !!e.dir, size: Number(e.size) || 0, mtime: Number(e.mtime) || 0 }));
    }
    async readFile(name, most) {
      if (name === '/dev/null') return EMPTY;
      if (this.vfiles && this.vfiles[name]) return this.vfiles[name];
      if (name === '/dev/stdin' || name === '-') return EMPTY;
      const a = this.abs(name);
      const st = await this.stat(a);
      if (!st) throw new Fail(`${name}: no such file${outside(a)}`);
      if (st.dir) throw new Fail(`${name}: a folder`);
      return this.readRange(a, 0, st.size, most);
    }
    async readRange(a, at, count, most) {
      if (count > (most || MOST)) throw new Fail(`${a}: too big to read whole here (${size(count, true)}; ${size(most || MOST, true)} at most)`);
      const parts = [];
      let got = 0;
      while (got < count) {
        this.tick();
        const r = await this.app('get', { path: this.rel(a), at: at + got, max: Math.min(CHUNK, count - got) }, 60000);
        const b = fromB64(r.data);
        if (!b.length) break;
        parts.push(b);
        got += b.length;
      }
      return concat(parts);
    }
    async writeFile(a, bytes, append) {
      this.mayWrite(a);
      const parts = Math.max(1, Math.ceil(bytes.length / CHUNK));
      for (let i = 0; i < parts; i++) {
        this.tick();
        await this.app('put', { path: this.rel(a), data: toB64(bytes.subarray(i * CHUNK, (i + 1) * CHUNK)), part: i, parts,
          size: append ? -1 : bytes.length, append: !!append }, 60000);
      }
    }
    async mkdirs(a, made) {
      if (a === '/Downloads' || a === '/Apps' || (made && made.has(a))) return;
      this.mayWrite(a);
      await this.app('mkdir', { path: this.rel(a) });
      if (made) made.add(a);
    }
    async trash(a) {
      this.mayWrite(a);
      if (a === '/Downloads' || a === '/Apps') throw new Fail(`${a} stays (it is one of this shell's own folders)`);
      return this.app('trash', { path: this.rel(a) }, 60000);
    }
    /* What the user lets this session do on the phone (its agent's levels: phone.py); Ask asks them there. */
    async permit(item, what) {
      const level = (this.o.levels || {})[item] || 'on';
      const who = this.o.user || 'this agent';
      if (level === 'off') throw new Fail(`${PERMIT[item] || item}: off for ${who} on this phone (${this.o.where || `Settings > Agents > ${who} > On this phone`})`);
      if (level === 'ask') {
        const t0 = Date.now();
        const ok = this.o.ask ? await this.o.ask(item, what) : false;
        this.until += Date.now() - t0;
        if (!ok) throw new Fail(`turned down on the phone (${what})`);
      }
    }
  }
  function clockTime(s) {
    const m = Math.floor(s / 60);
    return `${m}m${(s - m * 60).toFixed(3)}s`;
  }
  const PERMIT = { web: 'Web requests', open: 'Opening links and files', location: 'Location', sensors: 'Sensors and battery',
    network: 'Network and Wi-Fi', bluetooth: 'Bluetooth', traffic: 'Connections', nfc: 'NFC tags', notifications: 'Notifications', crashes: 'Crash reports' };
  /* Output, as agents read it: text, or what it is when it isn't. */
  function shown(s) {
    const b = s.bytes();
    let t = b.indexOf(0) >= 0 ? `(${b.length} bytes that aren't text: send them to a file in /Downloads instead, with > name)\n` : str(b);
    if (s.lost) t += `\n(... ${s.lost} more bytes left out)\n`;
    return t;
  }

  /* What a command is given: its arguments, what comes in, where it writes. */
  class Ctx {
    constructor(sh, name, args, io) {
      this.sh = sh;
      this.name = name;
      this.args = args;
      this.io = io;
      this.input = io.input;
      this.out = io.out;
      this.err = io.err;
    }
    say(s) { this.out.write(s); }
    warn(s) { this.err.write(`${this.name}: ${s}\n`); }
    /* Each file named (- or none: what comes in), its bytes; one that can't be read, said, its bytes null. */
    async inputs(files) {
      if (!files.length) return [{ name: '-', bytes: this.input.rest() }];
      const out = [];
      for (const f of files) {
        if (f === '-') { out.push({ name: '-', bytes: this.input.rest() }); continue; }
        try { out.push({ name: f, bytes: await this.sh.readFile(f) }); } catch (e) {
          if (!(e instanceof Fail)) throw e;
          this.warn(e.message);
          out.push({ name: f, bytes: null });
        }
      }
      return out;
    }
    run(args, input) { return this.sh.call(args, { input: input || new Input(EMPTY), out: this.out, err: this.err }); }
  }

  // ---- the commands

  const COMMANDS = {};
  const HELP = {};
  function cmd(names, usage, fn) {
    for (const n of names.split(' ')) { COMMANDS[n] = fn; HELP[n] = usage; }
  }
  const GROUPS = [
    ['Folders and files', 'ls cd pwd pushd popd dirs tree find du df stat file mkdir rmdir touch cp mv rm ln chmod chown chgrp mktemp dd split basename dirname realpath readlink'],
    ['Reading', 'cat head tail less more wc nl tac rev strings xxd hexdump od cmp diff comm'],
    ['Text', 'grep egrep fgrep sed awk sort uniq cut tr paste join column fold fmt expand unexpand tee xargs'],
    ['Numbers and data', 'bc expr factor seq shuf base64 md5sum sha1sum sha256sum sha384sum sha512sum jq'],
    ['Archives', 'unzip zip tar gzip gunzip zcat'],
    ['The web', 'curl wget dig host nslookup open'],
    ['The phone', 'location sensors battery network ifconfig ip wifi bluetooth ble traffic nfc crashes notify uname hostname whoami nproc date cal'],
    ['The shell', 'echo printf test [ [[ true : false sleep timeout yes env printenv export local declare typeset readonly unset set shopt read mapfile readarray let shift getopts eval alias unalias trap wait jobs kill ps history return exit break continue sh bash source . which type command help clear'],
  ];

  cmd('help', 'help [command]: the commands, or how one is used', async (c) => {
    if (c.args[0]) {
      const u = HELP[c.args[0]];
      if (!u) throw new Fail(`no command ${c.args[0]} here`);
      c.say(u + '\n');
      return 0;
    }
    c.say("PocketGod's shell, on this phone's files: / holds Downloads and Apps (the apps PocketGod houses), the two places "
      + "it writes, and PocketGod, PocketGod's own folder (read only). rm moves things to PocketGod's Trash, never deleting them. help <command> says how one "
      + 'is used.\n\n');
    for (const [g, names] of GROUPS) c.say(`${g}: ${names}\n`);
    c.say('\nJoined with | > >> < << <<< 2> 2>&1 &> && || ; & and $VAR, ${VAR...}, $(...), $((...)), <(...), arrays '
      + '(a=(x y), ${a[@]}, declare -A), functions, if, case, for, for ((...)), while, until, select, [[ ... ]], trap and '
      + 'set -euo pipefail: help if (or another of these words) says more.\n');
  });
  // The shell's own words (not commands): help says how each is written.
  Object.assign(HELP, {
    '[[': '[[ expression ]]: a test without word splitting: -e -f -d -s -z -n, == != (with patterns: [[ $f == *.txt ]]), =~ (a '
      + 'regular expression; its parts in BASH_REMATCH), < > (text order), -eq -ne -lt -le -gt -ge, ! && || and ( )',
    if: 'if commands; then commands; [elif commands; then commands;] [else commands;] fi',
    for: 'for name [in words]; do commands; done, or for ((start; test; step)); do commands; done',
    while: 'while commands; do commands; done (until: while not)',
    until: 'until commands; do commands; done',
    case: 'case word in pattern | pattern) commands ;; ... esac (patterns as in file names: * ? [abc])',
    select: 'select name in words; do commands; done: a numbered menu, read from the input',
    function: 'name() { commands; } or function name { commands; }: its arguments in $1... and $@, local for its own variables, '
      + 'return [n] to leave it',
    time: 'time pipeline: how long it took',
  });

  // -- the shell's own

  cmd('echo', 'echo [-n] [-e] words...', async (c) => {
    let a = c.args, nl = true, esc = false;
    while (a.length && /^-[neE]+$/.test(a[0])) {
      for (const ch of a[0].slice(1)) { if (ch === 'n') nl = false; if (ch === 'e') esc = true; if (ch === 'E') esc = false; }
      a = a.slice(1);
    }
    let t = a.join(' ');
    if (esc) { const r = unescape(t); t = r.text; if (r.stop) nl = false; }
    c.say(t + (nl ? '\n' : ''));
  });
  cmd('printf', 'printf [-v name] format [arguments...]: %s %d %f %x %c %b %q, widths and \\n', async (c) => {
    let into = null, all = c.args;
    if (all[0] === '-v') { into = all[1]; all = all.slice(2); }
    if (!all.length) throw new Fail('a format is needed');
    const fmt = all[0];
    let args = all.slice(1);
    let out = '';
    do {
      const r = format(fmt, args, false);
      out += r.text;
      if (!r.used) break;
      args = args.slice(r.used);
    } while (args.length);
    if (into) { const m = /^([A-Za-z_][A-Za-z0-9_]*)(?:\[(.*)\])?$/.exec(into); if (!m) throw new Fail(`${into}: not a name`); if (m[2] !== undefined) c.sh.setElement(m[1], c.sh.key(m[1], m[2]), out); else c.sh.setv(m[1], out); return 0; }
    c.say(out);
  });
  cmd('pwd', 'pwd: the folder you are in', async (c) => { c.say(c.sh.cwd + '\n'); });
  cmd('cd', 'cd [folder]: /, /Downloads (also ~), /Apps, /PocketGod, or one in them; cd - goes back', async (c) => {
    const to = c.args[0] === undefined ? HOME : c.args[0] === '-' ? c.sh.vars.OLDPWD || HOME : c.args[0];
    const a = c.sh.abs(to);
    const st = await c.sh.stat(a);
    if (!st) throw new Fail(`${to}: no such folder${outside(a)}`);
    if (!st.dir) throw new Fail(`${to}: not a folder`);
    c.sh.vars.OLDPWD = c.sh.cwd;
    c.sh.cwd = a;
    c.sh.vars.PWD = a;
    if (c.args[0] === '-') c.say(a + '\n');
  });
  cmd('true :', 'true: does nothing, and succeeds', async () => 0);
  cmd('false', 'false: does nothing, and fails', async () => 1);
  cmd('exit', 'exit [code]', async (c) => { throw new Leave(c.args.length ? Number(c.args[0]) & 255 : c.sh.code); });
  cmd('break', 'break [n]: out of the loop', async (c) => { throw new Loop('break', Number(c.args[0]) || 1); });
  cmd('continue', 'continue [n]: on to the loop\'s next turn', async (c) => { throw new Loop('continue', Number(c.args[0]) || 1); });
  cmd('env', 'env [NAME=value...] [command...]', async (c) => {
    let i = 0;
    const set = {};
    while (i < c.args.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(c.args[i])) { const a = c.args[i++]; const k = a.indexOf('='); set[a.slice(0, k)] = a.slice(k + 1); }
    if (i < c.args.length) {
      const saved = Object.assign({}, c.sh.vars);
      Object.assign(c.sh.vars, set);
      try { return await c.run(c.args.slice(i), c.input); } finally { c.sh.vars = saved; }
    }
    const all = Object.assign({}, c.sh.vars, set, { PWD: c.sh.cwd });
    c.say(Object.keys(all).sort().map((k) => `${k}=${all[k]}`).join('\n') + '\n');
  });
  cmd('printenv', 'printenv [NAME...]: the variables, or each one named', async (c) => {
    if (!c.args.length) return c.run(['env'], c.input);
    let code = 0;
    for (const n of c.args) { const v = c.sh.getv(n); if (v === undefined) code = 1; else c.say(v + '\n'); }
    return code;
  });
  /* NAME=value, NAME=(a list) and NAME[key]=value words, as export, local, declare and readonly are given them. */
  async function declared(c, words, how) {
    for (const w of words) {
      const a = assignOf(w.parts);
      if (a) {
        if (how.assoc || how.list) c.sh.array(a.name, how.assoc);
        await c.sh.assign(a, how.local);
        if (how.readonly) c.sh.readonly.add(a.name);
        continue;
      }
      const name = w.text;
      if (!FNAME.test(name)) throw new Fail(`${name}: not a name`);
      if (how.local) c.sh.hide(name);
      if (how.assoc || how.list) c.sh.array(name, how.assoc);
      else if (how.local && !(name in c.sh.vars)) c.sh.vars[name] = '';
      else if (how.export && c.sh.getv(name) === undefined) c.sh.vars[name] = '';
      if (how.readonly) c.sh.readonly.add(name);
    }
  }
  /* A builtin's own words, kept as they were written (NAME=(a b) included), with $... in them filled in. */
  async function rawWords(c) {
    return (c.words || c.args.map((a) => [{ t: 's', v: a, q: true }])).map((parts) => ({ parts, text: parts.map((p) => (p.t === 's' ? p.v : '')).join('') }));
  }
  function showDecl(sh, name) {
    const q = (v) => `"${String(v).replace(/(["\\$`])/g, '\\$1')}"`;
    const a = sh.arrays[name];
    if (a) return `declare -${a.assoc ? 'A' : 'a'} ${name}=(${sh.keys(name).map((k) => `[${k}]=${q(a.m.get(k))}`).join(' ')})`;
    if (name in sh.vars) return `declare -- ${name}=${q(sh.vars[name])}`;
    return null;
  }
  cmd('export', 'export NAME=value...', async (c) => {
    if (!c.args.length || c.args[0] === '-p') { for (const k of Object.keys(c.sh.vars).sort()) c.say(`export ${k}='${c.sh.vars[k]}'\n`); return 0; }
    await declared(c, (await rawWords(c)).filter((w) => !/^-/.test(w.text)), { export: true });
  });
  cmd('local', 'local NAME[=value]...: variables of the function it is in, gone when it ends', async (c) => {
    if (!c.sh.locals.length) throw new Fail('local is only for use in a function');
    const words = await rawWords(c);
    const flags = words.filter((w) => /^-[aAirx]+$/.test(w.text)).map((w) => w.text).join('');
    await declared(c, words.filter((w) => !/^-[aAirx]+$/.test(w.text)), { local: true, list: flags.includes('a'), assoc: flags.includes('A'), readonly: flags.includes('r') });
  });
  cmd('declare typeset', 'declare [-a] [-A] [-i] [-r] [-x] [-g] [-p] [-f] [NAME[=value]...]: variables, lists (-a) and tables (-A)', async (c) => {
    const words = await rawWords(c);
    const flags = words.filter((w) => /^[-+][aAirxgpfFlnut]+$/.test(w.text)).map((w) => w.text.slice(1)).join('');
    const rest = words.filter((w) => !/^[-+][aAirxgpfFlnut]+$/.test(w.text));
    if (flags.includes('f') || flags.includes('F')) {
      for (const n of rest.length ? rest.map((w) => w.text) : Object.keys(c.sh.funcs).sort()) {
        if (!c.sh.funcs[n]) return 1;
        c.say(flags.includes('F') ? `declare -f ${n}\n` : `${n} () { ... }\n`);
      }
      return 0;
    }
    if (flags.includes('p') || !rest.length) {
      let code = 0;
      for (const n of rest.length ? rest.map((w) => w.text) : Object.keys(c.sh.vars).concat(Object.keys(c.sh.arrays)).sort()) {
        const d = showDecl(c.sh, n);
        if (d) c.say(d + '\n'); else { c.warn(`${n}: not found`); code = 1; }
      }
      return code;
    }
    const local = c.sh.locals.length > 0 && !flags.includes('g');
    await declared(c, rest, { local, list: flags.includes('a'), assoc: flags.includes('A'), readonly: flags.includes('r') });
    if (flags.includes('i')) for (const w of rest) { const n = (assignOf(w.parts) || { name: w.text }).name; const v = c.sh.getv(n); if (v !== undefined && !c.sh.arrays[n]) c.sh.setv(n, String(arith(v, c.sh))); }
  });
  cmd('readonly', 'readonly NAME[=value]...: variables that can no longer be changed', async (c) => {
    if (!c.args.length) { for (const n of Array.from(c.sh.readonly).sort()) c.say(`readonly ${n}='${c.sh.getv(n) || ''}'\n`); return 0; }
    await declared(c, (await rawWords(c)).filter((w) => !/^-/.test(w.text)), { readonly: true });
  });
  cmd('unset', 'unset [-v] [-f] NAME... (and NAME[key]): variables, list items, functions', async (c) => {
    const fn = c.args[0] === '-f';
    for (const a of c.args.filter((x) => x !== '-f' && x !== '-v')) {
      if (fn) { delete c.sh.funcs[a]; continue; }
      const m = /^([A-Za-z_][A-Za-z0-9_]*)\[(.*)\]$/.exec(a);
      if (m) { const arr = c.sh.arrays[m[1]]; if (arr) arr.m.delete(c.sh.key(m[1], m[2])); continue; }
      if (c.sh.vars[a] === undefined && !c.sh.arrays[a] && c.sh.funcs[a]) { delete c.sh.funcs[a]; continue; }
      c.sh.unsetv(a);
    }
  });
  cmd('set', 'set [-e] [-u] [-x] [-o pipefail] [+...] [-- arguments...]: -e stops at the first command that fails, -u at a variable that isn\'t set', async (c) => {
    if (!c.args.length) { for (const k of Object.keys(c.sh.vars).sort()) c.say(`${k}='${c.sh.vars[k]}'\n`); return 0; }
    const LONG = { errexit: 'errexit', nounset: 'nounset', xtrace: 'xtrace', pipefail: 'pipefail' };
    const SHORT = { e: 'errexit', u: 'nounset', x: 'xtrace' };
    for (let i = 0; i < c.args.length; i++) {
      const a = c.args[i];
      if (a === '--') { c.sh.argv = c.args.slice(i + 1); break; }
      if (a === '-o' || a === '+o') {
        const name = c.args[++i];
        if (name === undefined) { for (const k of Object.keys(LONG)) c.say(`${k.padEnd(15)}${c.sh.opts[k] ? 'on' : 'off'}\n`); continue; }
        if (LONG[name]) c.sh.opts[LONG[name]] = a === '-o';
        continue;
      }
      if (/^[-+][a-zA-Z]+$/.test(a)) {
        for (const ch of a.slice(1)) if (SHORT[ch]) c.sh.opts[SHORT[ch]] = a[0] === '-';
        continue;
      }
      c.sh.argv = c.args.slice(i);
      break;
    }
  });
  cmd('shopt', 'shopt: bash\'s own settings; this shell has none of them to change', async () => 0);
  cmd('read', 'read [-r] [-a list] [-p prompt] [-n count] [-d delimiter] [-s] [-t seconds] [names...]: one line of what comes in, into names (REPLY when none)', async (c) => {
    const { o, rest } = opts(c.args, 'apdtnN');
    if (o.p !== undefined) c.err.write(o.p);
    let line;
    if (o.n !== undefined || o.N !== undefined) {
      const n = Number(o.n !== undefined ? o.n : o.N);
      const b = c.input.b.subarray(c.input.at, c.input.at + Math.max(0, n));
      c.input.at += b.length;
      line = str(b);
      if (o.n !== undefined && line.includes('\n')) { const k = line.indexOf('\n'); c.input.at -= utf8(line.slice(k + 1)).length; line = line.slice(0, k); }
      if (!b.length) return 1;
    } else if (o.d !== undefined) {
      const d = (o.d || '\0').charCodeAt(0);
      if (c.input.at >= c.input.b.length) return 1;
      const e = c.input.b.indexOf(d, c.input.at);
      line = str(c.input.b.subarray(c.input.at, e < 0 ? c.input.b.length : e));
      c.input.at = e < 0 ? c.input.b.length : e + 1;
      if (e < 0) c.missed = true;
    } else {
      line = c.input.line();
      if (line === null) return 1;
    }
    if (!o.r) line = line.replace(/\\(.)/g, '$1');
    const ifs = c.sh.vars.IFS;
    const code = c.missed ? 1 : 0;
    if (o.a !== undefined) { c.sh.setList(o.a, ifsSplit(line, ifs)); return code; }
    if (!rest.length) { c.sh.setv('REPLY', line); return code; }
    const words = ifsSplit(line, ifs, rest.length);
    rest.forEach((n, k) => c.sh.setv(n, words[k] || ''));
    return code;
  });
  cmd('mapfile readarray', 'mapfile [-t] [-n count] [-s skip] [list]: the lines that come in, one item each (MAPFILE when none is named)', async (c) => {
    const { o, rest } = opts(c.args, 'nsdCcu');
    const name = rest[0] || 'MAPFILE';
    const text = str(c.input.rest());
    let lines = text === '' ? [] : text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    if (!o.t) lines = lines.map((l, k) => (k < lines.length - 1 || text.endsWith('\n') ? l + '\n' : l));
    if (o.s) lines = lines.slice(Number(o.s));
    if (o.n && Number(o.n) > 0) lines = lines.slice(0, Number(o.n));
    c.sh.setList(name, lines);
  });
  cmd('return', 'return [code]: out of the function it is in', async (c) => {
    if (!c.sh.locals.length && !c.sh.sourcing) throw new Fail('return is only for use in a function (or a script run with source)');
    throw new Return(c.args.length ? Number(c.args[0]) & 255 : c.sh.code);
  });
  cmd('let', 'let "expression"...: arithmetic, as $((...)) takes it (n++, n+=2 and the rest)', async (c) => {
    if (!c.args.length) throw new Fail('an expression is needed');
    let v = 0;
    for (const a of c.args) v = arith(a, c.sh);
    return v ? 0 : 1;
  });
  cmd('shift', 'shift [n]: the arguments moved along by n (1)', async (c) => {
    const n = c.args.length ? Number(c.args[0]) : 1;
    if (!(n >= 0) || n > c.sh.argv.length) return 1;
    c.sh.argv = c.sh.argv.slice(n);
  });
  cmd('getopts', 'getopts optstring name [arguments...]: the next option, into name (its value into OPTARG)', async (c) => {
    const [spec, name] = c.args;
    if (!spec || !name) throw new Fail('getopts optstring name [arguments...]');
    const args = c.args.length > 2 ? c.args.slice(2) : c.sh.argv;
    const quiet = spec.startsWith(':');
    let ind = Number(c.sh.getv('OPTIND') || 1);
    let at = Number(c.sh.optAt || 1);
    if (ind !== c.sh.optInd) at = 1;
    const word = args[ind - 1];
    if (word === undefined || word === '--' && at === 1 || !word.startsWith('-') || word === '-') {
      if (word === '--') ind++;
      c.sh.setv('OPTIND', String(ind));
      c.sh.setv(name, '?');
      c.sh.optInd = ind;
      return 1;
    }
    const ch = word[at];
    const pos = spec.indexOf(ch);
    delete c.sh.vars.OPTARG;
    const step = () => { if (at + 1 < word.length) at++; else { ind++; at = 1; } };
    if (pos < 0 || ch === ':') {
      c.sh.setv(name, '?');
      if (quiet) c.sh.setv('OPTARG', ch); else c.err.write(`getopts: illegal option -- ${ch}\n`);
      step();
    } else if (spec[pos + 1] === ':') {
      let value;
      if (at + 1 < word.length) { value = word.slice(at + 1); ind++; at = 1; }
      else { value = args[ind]; ind += 2; at = 1; }
      if (value === undefined) {
        if (quiet) { c.sh.setv(name, ':'); c.sh.setv('OPTARG', ch); } else { c.sh.setv(name, '?'); c.err.write(`getopts: option requires an argument -- ${ch}\n`); }
      } else { c.sh.setv(name, ch); c.sh.setv('OPTARG', value); }
    } else { c.sh.setv(name, ch); step(); }
    c.sh.setv('OPTIND', String(ind));
    c.sh.optInd = ind;
    c.sh.optAt = at;
    return 0;
  });
  cmd('eval', 'eval words...: the words joined, then run as a command line here', async (c) => {
    const src = c.args.join(' ');
    if (!src.trim()) return 0;
    return c.sh.list(parse(src), c.io);
  });
  cmd('trap', "trap 'commands' EXIT: run when the command line (or the script) ends", async (c) => {
    if (!c.args.length) { for (const k of Object.keys(c.sh.traps)) c.say(`trap -- '${c.sh.traps[k]}' ${k}\n`); return 0; }
    if (c.args[0] === '-l') { c.say('EXIT\n'); return 0; }
    const [what, ...sigs] = c.args;
    for (const sig of sigs.length ? sigs : []) {
      const k = /^(0|EXIT)$/i.test(sig) ? 'EXIT' : sig.replace(/^SIG/i, '').toUpperCase();
      if (k !== 'EXIT') { c.warn(`${sig}: only EXIT means anything here (nothing sends signals to this shell)`); continue; }
      if (what === '-' || what === '') delete c.sh.traps.EXIT; else c.sh.traps.EXIT = what;
    }
  });
  cmd('alias', "alias [name='command words']...: a name for words this shell puts in its place", async (c) => {
    if (!c.args.length) { for (const k of Object.keys(c.sh.aliases).sort()) c.say(`alias ${k}='${c.sh.aliases[k]}'\n`); return 0; }
    let code = 0;
    for (const a of c.args) {
      const k = a.indexOf('=');
      if (k > 0) c.sh.aliases[a.slice(0, k)] = a.slice(k + 1);
      else if (c.sh.aliases[a] !== undefined) c.say(`alias ${a}='${c.sh.aliases[a]}'\n`);
      else { c.warn(`${a}: not found`); code = 1; }
    }
    return code;
  });
  cmd('unalias', 'unalias [-a] name...', async (c) => {
    if (c.args[0] === '-a') { c.sh.aliases = {}; return 0; }
    for (const a of c.args) delete c.sh.aliases[a];
  });
  cmd('wait', 'wait [pid|%job...]: until the commands run with & are done; their exit code', async (c) => {
    const pick = c.args.length ? c.sh.jobs.filter((j) => c.args.some((a) => a === j.pid || a === `%${j.id}`)) : c.sh.jobs.slice();
    if (c.args.length && !pick.length) return 127;
    let code = 0;
    for (const j of pick) code = await j.done;
    c.sh.jobs = c.sh.jobs.filter((j) => j.state === 'Running');
    return c.args.length ? code : 0;                 // (as bash: waiting for them all says 0)
  });
  cmd('jobs', 'jobs [-l] [-p]: the commands run with &, and how each stands', async (c) => {
    const { o } = opts(c.args, '');
    for (const j of c.sh.jobs) c.say(o.p ? `${j.pid}\n` : `[${j.id}]${j === c.sh.jobs[c.sh.jobs.length - 1] ? '+' : ' '}  ${o.l ? j.pid + ' ' : ''}${j.state.padEnd(22)}${j.src}${j.state === 'Running' ? ' &' : ''}\n`);
  });
  cmd('kill', 'kill [-s signal] pid|%job...: stops a command run with &', async (c) => {
    let code = 0;
    for (const a of c.args.filter((x) => !/^-/.test(x))) {
      const j = c.sh.jobs.find((x) => a === x.pid || a === `%${x.id}`);
      if (!j) { c.warn(`${a}: no such job (this shell starts no program on the phone; its jobs are the commands run with &)`); code = 1; continue; }
      if (j.state === 'Running') { j.child.killed = true; await j.done; j.code = 143; j.state = 'Killed'; }
    }
    return code;
  });
  cmd('ps', 'ps: this shell and the commands it runs with & (no program of the phone runs here)', async (c) => {
    c.say('  PID TTY          TIME CMD\n 4242 pocketgod    0:00 sh\n');
    for (const j of c.sh.jobs) if (j.state === 'Running') c.say(`${j.pid.padStart(5)} pocketgod    0:00 ${j.src}\n`);
  });
  cmd('timeout', 'timeout seconds command [arguments...]: stopped after that long (exit code 124)', async (c) => {
    const [s, ...rest] = c.args;
    const secs = parseFloat(s);
    if (!(secs >= 0) || !rest.length) throw new Fail('timeout seconds command [arguments...]');
    const keep = c.sh.until;
    const mine = Date.now() + secs * 1000;
    c.sh.until = Math.min(keep, mine);
    try { return await c.run(rest, c.input); } catch (e) {
      if (e instanceof Stop && Date.now() >= mine - 5 && mine < keep) return 124;
      throw e;
    } finally { c.sh.until = keep; }
  });
  cmd('history', 'history [n]: the command lines run in this session, numbered', async (c) => {
    const n = c.args.length ? Number(c.args[0]) : c.sh.history.length;
    const from = Math.max(0, c.sh.history.length - n);
    c.sh.history.slice(from).forEach((l, k) => c.say(`${String(from + k + 1).padStart(5)}  ${l.replace(/\n/g, '\n       ')}\n`));
  });
  cmd('pushd', 'pushd folder: there, remembering where you were (popd goes back)', async (c) => {
    const from = c.sh.cwd;
    const code = await c.run(['cd', c.args[0] === undefined ? HOME : c.args[0]], c.input);
    if (code) return code;
    c.sh.dirs.unshift(from);
    c.say([c.sh.cwd].concat(c.sh.dirs).join(' ') + '\n');
  });
  cmd('popd', 'popd: back to the folder pushd left', async (c) => {
    if (!c.sh.dirs.length) throw new Fail('no folder to go back to');
    const to = c.sh.dirs.shift();
    await c.run(['cd', to], c.input);
    c.say([c.sh.cwd].concat(c.sh.dirs).join(' ') + '\n');
  });
  cmd('dirs', 'dirs: the folders pushd remembers', async (c) => { c.say([c.sh.cwd].concat(c.sh.dirs).join(' ') + '\n'); });
  cmd('sleep', 'sleep seconds', async (c) => {
    const s = parseFloat(c.args[0]);
    if (!(s >= 0)) throw new Fail('how many seconds?');
    const ms = Math.min(s * 1000, 60000, Math.max(0, c.sh.until - Date.now()));
    const end = Date.now() + ms;
    while (Date.now() < end) {                       // (a little at a time: kill stops it at once)
      await new Promise((r) => setTimeout(r, Math.min(100, end - Date.now())));
      if (c.sh.killed) throw new Stop('stopped by kill');
    }
    if (ms < s * 1000) throw new Stop('out of time while sleeping');
  });
  cmd('seq', 'seq [-s separator] [-w] [first [step]] last', async (c) => {
    const a = c.args.slice();
    let sep = '\n', wide = false;
    while (a.length && /^-[sw]/.test(a[0])) {
      const f = a.shift();
      if (f === '-s') sep = unescape(a.shift() || '').text;
      else if (f.startsWith('-s')) sep = unescape(f.slice(2)).text;
      else if (f === '-w') wide = true;
    }
    const nums = a.map(Number);
    if (!nums.length || nums.length > 3 || nums.some((x) => !Number.isFinite(x))) throw new Fail('numbers are needed: seq last, seq first last, or seq first step last');
    const [first, step, last] = nums.length === 1 ? [1, 1, nums[0]] : nums.length === 2 ? [nums[0], 1, nums[1]] : nums;
    if (!step) throw new Fail("the step can't be 0");
    const places = Math.max((String(first).split('.')[1] || '').length, (String(step).split('.')[1] || '').length);
    let out = [];
    for (let k = 0, x = first; step > 0 ? x <= last + 1e-9 : x >= last - 1e-9; k++, x = first + k * step) {
      if (k % 1000 === 0) c.sh.tick();
      out.push(x.toFixed(places));
      if (out.length >= 1000000) break;
    }
    if (wide) { let w = 0; for (const s of out) w = Math.max(w, s.length); out = out.map((s) => s.padStart(w, '0')); }
    c.say(out.length ? out.join(sep) + '\n' : '');
  });
  cmd('expr', 'expr 1 + 2 (and - * / %, = != < <= > >=, length text)', async (c) => {
    const a = c.args;
    let r;
    if (a[0] === 'length') r = (a[1] || '').length;
    else if (a.length === 3 && ['=', '==', '!=', '<', '<=', '>', '>='].includes(a[1])) {
      const n = (x) => /^-?\d+$/.test(x);
      const [x, y] = n(a[0]) && n(a[2]) ? [Number(a[0]), Number(a[2])] : [a[0], a[2]];
      r = { '=': x === y, '==': x === y, '!=': x !== y, '<': x < y, '<=': x <= y, '>': x > y, '>=': x >= y }[a[1]] ? 1 : 0;
    } else if (a.length === 1) r = a[0];
    else r = arith(a.join(' '), c.sh);
    c.say(String(r) + '\n');
    return r === 0 || r === '' ? 1 : 0;
  });
  async function testExpr(a, sh) {
    let p = 0;
    const isFile = async (op, x) => {
      const st = await sh.stat(sh.abs(x));
      if (op === '-e' || op === '-r') return !!st;
      if (op === '-f') return !!st && !st.dir;
      if (op === '-d') return !!st && st.dir;
      if (op === '-s') return !!st && st.size > 0;
      if (op === '-w') return !!st && writable(sh.abs(x));
      return false;
    };
    const primary = async () => {
      const w = a[p];
      if (w === '!') { p++; return !(await primary()); }
      if (w === '(') { p++; const v = await or(); if (a[p] === ')') p++; return v; }
      if (/^-[efdsrwxLhz n]$/.test(w) && p + 1 < a.length && !(p + 2 < a.length && /^(=|==|!=|-eq|-ne|-lt|-le|-gt|-ge)$/.test(a[p + 1]))) {
        p += 2;
        const x = a[p - 1];
        if (w === '-z') return x === '';
        if (w === '-n') return x !== '';
        if (w === '-L' || w === '-h' || w === '-x') return false;
        return isFile(w, x);
      }
      if (p + 2 <= a.length - 1 && /^(=|==|!=|<|>|-eq|-ne|-lt|-le|-gt|-ge)$/.test(a[p + 1])) {
        const x = a[p], o = a[p + 1], y = a[p + 2];
        p += 3;
        if (o === '=' || o === '==') return x === y;
        if (o === '!=') return x !== y;
        if (o === '<') return x < y;
        if (o === '>') return x > y;
        const nx = Number(x), ny = Number(y);
        if (!Number.isFinite(nx) || !Number.isFinite(ny) || x.trim() === '' || y.trim() === '') throw new Fail(`${o} compares whole numbers`);
        return { '-eq': nx === ny, '-ne': nx !== ny, '-lt': nx < ny, '-le': nx <= ny, '-gt': nx > ny, '-ge': nx >= ny }[o];
      }
      p++;
      return w !== undefined && w !== '';
    };
    const and = async () => { let v = await primary(); while (a[p] === '-a') { p++; const r = await primary(); v = v && r; } return v; };
    const or = async () => { let v = await and(); while (a[p] === '-o') { p++; const r = await and(); v = v || r; } return v; };
    if (!a.length) return false;
    return or();
  }
  cmd('test [', 'test expression, or [ expression ]: -e -f -d -s -w file, -z -n text, = != texts, -eq -ne -lt -le -gt -ge numbers, ! -a -o', async (c) => {
    let a = c.args;
    if (c.name === '[') {
      if (a[a.length - 1] !== ']') throw new Fail('a ] is missing');
      a = a.slice(0, -1);
    }
    try { return (await testExpr(a, c.sh)) ? 0 : 1; } catch (e) { if (e instanceof Fail) { c.warn(e.message); return 2; } throw e; }
  });
  const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'case', 'esac', 'for', 'select', 'while', 'until', 'do', 'done', 'in', 'function', 'time', '{', '}', '!', '[[', ']]']);
  cmd('which', 'which names...: whether each is one of this shell\'s commands', async (c) => {
    let code = 0;
    for (const n of c.args.filter((x) => !/^-/.test(x))) { if (COMMANDS[n]) c.say(`/bin/${n}\n`); else code = 1; }
    return code;
  });
  cmd('type', 'type [-t] names...: what each is here (an alias, a function, a word of the shell, a command)', async (c) => {
    const { o, rest } = opts(c.args, '');
    let code = 0;
    for (const n of rest) {
      const kind = c.sh.aliases[n] !== undefined ? 'alias' : KEYWORDS.has(n) ? 'keyword' : c.sh.funcs[n] ? 'function' : COMMANDS[n] ? 'builtin' : '';
      if (!kind) { if (!o.t) c.warn(`${n}: not found`); code = 1; continue; }
      if (o.t) c.say(kind + '\n');
      else c.say(kind === 'alias' ? `${n} is aliased to \`${c.sh.aliases[n]}'\n` : kind === 'keyword' ? `${n} is a shell keyword\n`
        : kind === 'function' ? `${n} is a function\n` : `${n} is a command built into PocketGod's shell\n`);
    }
    return code;
  });
  cmd('command', 'command -v name, or command name [arguments]', async (c) => {
    if (c.args[0] === '-v' || c.args[0] === '-V') {
      let code = 0;
      for (const n of c.args.slice(1)) { if (COMMANDS[n] || c.sh.funcs[n] || c.sh.aliases[n] !== undefined || KEYWORDS.has(n)) c.say(`${n}\n`); else code = 1; }
      return code;
    }
    if (!c.args.length) return 0;
    return c.sh.call(c.args, { input: c.input, out: c.out, err: c.err }, true);
  });
  cmd('sh bash', 'sh [-c "commands"] [script [arguments...]]', async (c) => {
    const a = c.args.filter((x) => !/^-[euxo]+$/.test(x) || x === '-c');
    if (a[0] === '-c') return c.sh.sub(a[1] || '', a.slice(2), c.io, false);
    if (!a.length) return c.sh.sub(str(c.input.rest()), [], c.io, false);
    return c.sh.script(a[0], a.slice(1), c.io, false);
  });
  cmd('source .', 'source script [arguments...]: its commands here, what they change kept', async (c) => {
    if (!c.args.length) throw new Fail('name a script');
    return c.sh.script(c.args[0], c.args.slice(1), c.io, true);
  });
  cmd('clear', 'clear: the Terminal screen cleared', async (c) => { c.say('\x1b[2J\x1b[H'); });
  // ---- arithmetic and numbers: bc, factor, shuf, yes, nproc

  /* bc's numbers: a BigInt and how many of its digits are decimals; division keeps scale's decimals, as bc does. */
  const TEN = (n) => 10n ** BigInt(n);
  const bcNum = (n, s) => ({ n, s });
  const bcAlign = (a, s) => (a.s >= s ? a.n : a.n * TEN(s - a.s));
  function bcTrunc(a, s) { return a.s <= s ? a : bcNum(a.n / TEN(a.s - s), s); }
  function bcParseNum(t, ibase) {
    if (ibase && ibase !== 10) {
      let v = 0n;
      for (const ch of t.replace('.', '')) v = v * BigInt(ibase) + BigInt(parseInt(ch, 16));
      return bcNum(v, 0);
    }
    const [i, f = ''] = t.split('.');
    return bcNum(BigInt((i || '0') + f), f.length);
  }
  function bcText(a, obase) {
    const neg = a.n < 0n;
    let n = neg ? -a.n : a.n;
    if (obase && obase !== 10) {
      const whole = n / TEN(a.s);
      const t = whole.toString(obase).toUpperCase();
      return (neg && whole ? '-' : '') + t;
    }
    let t = n.toString().padStart(a.s + 1, '0');
    if (a.s) t = t.slice(0, -a.s) + '.' + t.slice(-a.s);
    if (t.startsWith('0.')) t = t.slice(1);
    if (n === 0n) t = a.s ? '0' : '0';
    if (n === 0n && a.s) t = '0';
    const out = (neg && n !== 0n ? '-' : '') + t;
    if (out.length <= 70) return out;
    let wrapped = '';
    for (let k = 0; k < out.length; k += 69) wrapped += out.slice(k, k + 69) + (k + 69 < out.length ? '\\\n' : '');
    return wrapped;
  }
  function bcMathLib() {
    // e(x), l(x), s(x), c(x), a(x) to `scale` digits, by series in fixed point (a few guard digits)
    const fix = (a, s) => bcAlign(a, s);
    const mul = (x, y, s) => (x * y) / TEN(s);
    const div = (x, y, s) => (x * TEN(s)) / y;
    const exp = (x, s) => {
      let k = 0n;
      while (x > TEN(s) / 2n || x < -TEN(s) / 2n) { x /= 2n; k++; }
      let term = TEN(s), sum = TEN(s);
      for (let i = 1n; term !== 0n && i < 2000n; i++) { term = div(mul(term, x, s), i * TEN(s), s); sum += term; }
      for (; k > 0n; k--) sum = mul(sum, sum, s);
      return sum;
    };
    const ln = (x, s) => {
      if (x <= 0n) throw new Fail('l(x) needs x above 0');
      let k = 0n;
      while (x > 2n * TEN(s)) { x = div(x, 2n * TEN(s), s); k++; }
      while (x < TEN(s) / 2n) { x = mul(x, 2n * TEN(s), s); k--; }
      const y = div(x - TEN(s), x + TEN(s), s), y2 = mul(y, y, s);
      let term = y, sum = 0n;
      for (let i = 1n; term !== 0n && i < 4000n; i += 2n) { sum += term / i; term = mul(term, y2, s); }
      const ln2 = (() => { const y0 = div(TEN(s), 3n * TEN(s), s), q = mul(y0, y0, s); let t = y0, z = 0n; for (let i = 1n; t !== 0n; i += 2n) { z += t / i; t = mul(t, q, s); } return 2n * z; })();
      return 2n * sum + k * ln2;
    };
    const atan = (x, s) => {
      if (x < 0n) return -atan(-x, s);
      if (x > TEN(s)) { const piHalf = 2n * atan(TEN(s), s); return piHalf - atan(div(TEN(s), x, s), s); }
      if (x > TEN(s) / 2n) { // atan(x) = 2 atan(x / (1 + sqrt(1 + x^2)))
        const r = bigSqrt(TEN(s) * TEN(s) + x * x);
        return 2n * atan(div(x, TEN(s) + r, s), s);
      }
      const x2 = mul(x, x, s);
      let term = x, sum = 0n;
      for (let i = 1n; term !== 0n && i < 4000n; i += 2n) { sum += (i % 4n === 1n ? 1n : -1n) * (term / i); term = mul(term, x2, s); }
      return sum;
    };
    const sin = (x, s) => {
      const pi = 4n * atan(TEN(s), s), twoPi = 2n * pi;
      x %= twoPi;
      const x2 = mul(x, x, s);
      let term = x, sum = 0n;
      for (let i = 1n; term !== 0n && i < 2000n; i += 2n) { sum += term; term = -div(mul(term, x2, s), (i + 1n) * (i + 2n) * TEN(s), s); }
      return sum;
    };
    const cos = (x, s) => {
      const pi = 4n * atan(TEN(s), s), twoPi = 2n * pi;
      x %= twoPi;
      const x2 = mul(x, x, s);
      let term = TEN(s), sum = 0n;
      for (let i = 0n; term !== 0n && i < 2000n; i += 2n) { sum += term; term = -div(mul(term, x2, s), (i + 1n) * (i + 2n) * TEN(s), s); }
      return sum;
    };
    return { exp, ln, atan, sin, cos };
  }
  function bigSqrt(v) {
    if (v < 0n) throw new Fail('square root of a negative number');
    if (v < 2n) return v;
    let x = BigInt(Math.floor(Math.sqrt(Number(v))));
    if (x <= 0n) x = 1n;
    for (;;) { const y = (x + v / x) >> 1n; if (y >= x && x * x <= v && (x + 1n) * (x + 1n) > v) return x; if (y === x) return x; x = y; }
  }
  function bcRun(src, mathlib, say) {
    const st = { scale: mathlib ? 20 : 0, ibase: 10, obase: 10, vars: {}, arrays: {} };
    const M = mathlib ? bcMathLib() : null;
    const toks = [];
    for (let i = 0; i < src.length;) {
      const ch = src[i];
      if (ch === '\\' && src[i + 1] === '\n') { i += 2; continue; }
      if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
      if (ch === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; continue; }
      if (ch === '\n' || ch === ';') { toks.push({ o: ';' }); i++; continue; }
      if (ch === '"') { const e = src.indexOf('"', i + 1); toks.push({ str: src.slice(i + 1, e < 0 ? src.length : e) }); i = e < 0 ? src.length : e + 1; continue; }
      let m = /^[0-9A-F]+(\.[0-9A-F]*)?|^\.[0-9A-F]+/.exec(src.slice(i));
      if (m) { toks.push({ n: m[0] }); i += m[0].length; continue; }
      m = /^[a-z_][a-z0-9_]*/.exec(src.slice(i));
      if (m) { toks.push({ id: m[0] }); i += m[0].length; continue; }
      m = /^(\+\+|--|\+=|-=|\*=|\/=|%=|\^=|==|!=|<=|>=|&&|\|\||[-+*/%^()<>=!,{}[\]])/.exec(src.slice(i));
      if (!m) throw new Fail(`${ch}: not something bc reads`);
      toks.push({ o: m[0] });
      i += m[0].length;
    }
    let p = 0;
    const is = (o) => toks[p] && toks[p].o === o;
    const want = (o) => { if (!is(o)) throw new Fail(`bc: ${o} was expected`); p++; };
    const scaleOf = (a) => a.s;
    const get = (name, idx) => {
      if (name === 'scale') return bcNum(BigInt(st.scale), 0);
      if (name === 'ibase') return bcNum(BigInt(st.ibase), 0);
      if (name === 'obase') return bcNum(BigInt(st.obase), 0);
      if (idx) return (st.arrays[name] || {})[bcText(idx)] || bcNum(0n, 0);
      return st.vars[name] || bcNum(0n, 0);
    };
    const set = (name, idx, v) => {
      if (name === 'scale') { st.scale = Number(bcTrunc(v, 0).n); return v; }
      if (name === 'ibase') { st.ibase = Number(bcTrunc(v, 0).n); return v; }
      if (name === 'obase') { st.obase = Number(bcTrunc(v, 0).n); return v; }
      if (idx) { (st.arrays[name] = st.arrays[name] || {})[bcText(idx)] = v; return v; }
      st.vars[name] = v;
      return v;
    };
    const add = (a, b, sign) => { const s = Math.max(a.s, b.s); return bcNum(bcAlign(a, s) + (sign < 0 ? -bcAlign(b, s) : bcAlign(b, s)), s); };
    const mul = (a, b) => { const s = Math.min(a.s + b.s, Math.max(st.scale, a.s, b.s)); return bcTrunc(bcNum(a.n * b.n, a.s + b.s), s); };
    const dv = (a, b) => {
      if (b.n === 0n) throw new Fail('divide by zero');
      const sc = st.scale;
      return bcNum((a.n * TEN(b.s + sc)) / (b.n * TEN(a.s)), sc);
    };
    const mod = (a, b) => { const q = dv(a, b); return add(a, bcNum(q.n * b.n, q.s + b.s), -1); };
    const pow = (a, b) => {
      const e = Number(bcTrunc(b, 0).n);
      if (e === 0) return bcNum(1n, 0);
      let r = bcNum(1n, 0);
      for (let k = 0; k < Math.abs(e); k++) r = bcNum(r.n * a.n, r.s + a.s);
      if (e < 0) return dv(bcNum(1n, 0), r);
      return bcTrunc(r, Math.min(a.s * e, Math.max(st.scale, a.s)));
    };
    const cmp = (a, b) => { const s = Math.max(a.s, b.s); const x = bcAlign(a, s), y = bcAlign(b, s); return x < y ? -1 : x > y ? 1 : 0; };
    const fn = (name, args) => {
      const s = st.scale, g = s + 5;
      const fixed = (a) => bcAlign(a, g);
      const back = (v) => bcTrunc(bcNum(v, g), s);
      if (name === 'sqrt') { const a = args[0]; const sc = Math.max(st.scale, a.s); return bcNum(bigSqrt(bcAlign(a, 2 * sc)), sc); }
      if (name === 'length') { const a = args[0]; const t = (a.n < 0n ? -a.n : a.n).toString(); return bcNum(BigInt(Math.max(t.length, a.s)), 0); }
      if (name === 'scale') return bcNum(BigInt(scaleOf(args[0])), 0);
      if (!M) throw new Fail(`${name}(): the math library is bc -l`);
      if (name === 'e') return back(M.exp(fixed(args[0]), g));
      if (name === 'l') return back(M.ln(fixed(args[0]), g));
      if (name === 'a') return back(M.atan(fixed(args[0]), g));
      if (name === 's') return back(M.sin(fixed(args[0]), g));
      if (name === 'c') return back(M.cos(fixed(args[0]), g));
      throw new Fail(`${name}(): not a function bc has here`);
    };
    const primary = () => {
      const t = toks[p++];
      if (!t) throw new Fail('bc: the expression ends too soon');
      if (t.n !== undefined) return bcParseNum(t.n, st.ibase);
      if (t.o === '(') { const v = expr(); want(')'); return v; }
      if (t.o === '-') return (() => { const v = unary(); return bcNum(-v.n, v.s); })();
      if (t.o === '+') return unary();
      if (t.o === '!') { const v = unary(); return bcNum(v.n === 0n ? 1n : 0n, 0); }
      if (t.o === '++' || t.o === '--') { const id = toks[p++].id; const v = add(get(id), bcNum(1n, 0), t.o === '++' ? 1 : -1); return set(id, null, v); }
      if (t.id !== undefined) {
        if (is('(')) { p++; const args = []; if (!is(')')) { args.push(expr()); while (is(',')) { p++; args.push(expr()); } } want(')'); return fn(t.id, args); }
        let idx = null;
        if (is('[')) { p++; idx = expr(); want(']'); }
        if (is('++') || is('--')) { const o = toks[p++].o; const v = get(t.id, idx); set(t.id, idx, add(v, bcNum(1n, 0), o === '++' ? 1 : -1)); return v; }
        return get(t.id, idx);
      }
      throw new Fail(`bc: ${t.o || t.str} isn't understood there`);
    };
    const unary = () => primary();
    const power = () => { const a = unary(); if (is('^')) { p++; return pow(a, power()); } return a; };
    const term = () => { let a = power(); for (;;) { if (is('*')) { p++; a = mul(a, power()); } else if (is('/')) { p++; a = dv(a, power()); } else if (is('%')) { p++; a = mod(a, power()); } else return a; } };
    const sum = () => { let a = term(); for (;;) { if (is('+')) { p++; a = add(a, term(), 1); } else if (is('-')) { p++; a = add(a, term(), -1); } else return a; } };
    const rel = () => {
      const a = sum();
      const o = toks[p] && toks[p].o;
      if (['<', '>', '<=', '>=', '==', '!='].includes(o)) {
        p++;
        const c = cmp(a, sum());
        return bcNum(BigInt({ '<': c < 0, '>': c > 0, '<=': c <= 0, '>=': c >= 0, '==': c === 0, '!=': c !== 0 }[o] ? 1 : 0), 0);
      }
      return a;
    };
    const not = () => rel();
    const and = () => { let a = not(); while (is('&&')) { p++; const b = not(); a = bcNum(a.n !== 0n && b.n !== 0n ? 1n : 0n, 0); } return a; };
    const or = () => { let a = and(); while (is('||')) { p++; const b = and(); a = bcNum(a.n !== 0n || b.n !== 0n ? 1n : 0n, 0); } return a; };
    const expr = () => {
      const t = toks[p];
      if (t && t.id !== undefined) {
        let q = p + 1, idx = null;
        if (toks[q] && toks[q].o === '[') { const keep = p; p = q + 1; idx = expr(); want(']'); q = p; p = keep; }
        const o = toks[q] && toks[q].o;
        if (o && ['=', '+=', '-=', '*=', '/=', '%=', '^='].includes(o)) {
          p = q + 1;
          const r = expr();
          if (o === '=') return { assigned: set(t.id, idx, r) };
          const cur = get(t.id, idx);
          const v = o === '+=' ? add(cur, r, 1) : o === '-=' ? add(cur, r, -1) : o === '*=' ? mul(cur, r) : o === '/=' ? dv(cur, r) : o === '%=' ? mod(cur, r) : pow(cur, r);
          return { assigned: set(t.id, idx, v) };
        }
      }
      return or();
    };
    const value = (v) => (v && v.assigned ? v.assigned : v);
    const statement = () => {
      if (is(';')) { p++; return; }
      const t = toks[p];
      if (t.id === 'quit' || t.id === 'halt') { p = toks.length; return; }
      if (t.str !== undefined) { p++; say(t.str); return; }
      if (t.id === 'print') {
        p++;
        for (;;) { if (toks[p] && toks[p].str !== undefined) say(toks[p++].str.replace(/\\n/g, '\n')); else say(bcText(value(expr()), st.obase)); if (is(',')) { p++; continue; } break; }
        return;
      }
      if (['if', 'while', 'for', 'define', 'auto', 'return'].includes(t.id)) throw new Fail(`${t.id} isn't part of this bc: the shell's own if, for and while go round it`);
      const v = expr();
      if (!(v && v.assigned)) say(bcText(v, st.obase) + '\n');
      if (p < toks.length && !is(';')) throw new Fail(`bc: ${toks[p].o || toks[p].id || toks[p].n} isn't understood there`);
    };
    while (p < toks.length) statement();
  }
  cmd('bc', 'bc [-l] [file]: a calculator to any number of decimals (scale=N), with sqrt(); -l adds s c a l e and scale=20', async (c) => {
    const { o, rest } = opts(c.args, '');
    let src = '';
    for (const f of await c.inputs(rest)) if (f.bytes) src += str(f.bytes) + '\n';
    const out = [];
    try { bcRun(src, !!o.l, (t) => out.push(t)); } finally { c.say(out.join('')); }
  });
  cmd('factor', 'factor [numbers...]: each number\'s prime factors', async (c) => {
    const nums = c.args.length ? c.args : str(c.input.rest()).split(/\s+/).filter(Boolean);
    for (const t of nums) {
      if (!/^\d+$/.test(t)) { c.warn(`'${t}' is not a valid positive integer`); continue; }
      let n = BigInt(t);
      const f = [];
      for (let d = 2n; d * d <= n; d += d === 2n ? 1n : 2n) { while (n % d === 0n) { f.push(d); n /= d; } if (d % 10001n === 0n) c.sh.tick(); }
      if (n > 1n) f.push(n);
      c.say(`${t}:${f.map((x) => ' ' + x).join('')}\n`);
    }
  });
  cmd('shuf', 'shuf [-n count] [-e words... | -i lo-hi | file]: lines in a random order', async (c) => {
    const { o, rest } = opts(c.args, 'ni');
    let lines;
    if (o.e) lines = rest.slice();
    else if (o.i) { const m = /^(-?\d+)-(-?\d+)$/.exec(o.i); if (!m) throw new Fail('-i lo-hi'); lines = []; for (let k = Number(m[1]); k <= Number(m[2]) && lines.length < 1e6; k++) lines.push(String(k)); }
    else lines = linesOf((await c.inputs(rest))[0].bytes || EMPTY);
    for (let k = lines.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [lines[k], lines[j]] = [lines[j], lines[k]]; }
    if (o.n !== undefined) lines = lines.slice(0, Number(o.n));
    c.say(joinLines(lines));
  });
  cmd('yes', 'yes [text]: the text (y) over and over, until what reads it has enough', async (c) => {
    const line = (c.args.length ? c.args.join(' ') : 'y') + '\n';
    const block = line.repeat(Math.max(1, Math.floor(65536 / line.length)));
    for (let k = 0; k < 64 && c.out.size < 4 * 1024 * 1024; k++) { c.sh.tick(); c.say(block); }
  });
  cmd('nproc', 'nproc: how many processor cores the phone has', async (c) => {
    c.say(String((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || (c.sh.o.device || {}).cores || 1) + '\n');
  });

  // ---- text in columns and lines: fold, fmt, expand, unexpand, comm, join, split, cal

  cmd('fold', 'fold [-w width] [-s] [files...]: long lines broken (at spaces, -s)', async (c) => {
    const { o, rest } = opts(c.args, 'w');
    const w = Number(o.w || 80);
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) continue;
      for (const line of str(f.bytes).split(/(?<=\n)/)) {
        const nl = line.endsWith('\n');
        let t = nl ? line.slice(0, -1) : line;
        let out = '';
        while (t.length > w) {
          let cut = w;
          if (o.s) { const sp = t.lastIndexOf(' ', w - 1); if (sp >= 0) cut = sp + 1; }
          out += t.slice(0, cut) + '\n';
          t = t.slice(cut);
        }
        c.say(out + t + (nl ? '\n' : ''));
      }
    }
  });
  cmd('fmt', 'fmt [-w width] [files...]: paragraphs filled to a width (75)', async (c) => {
    const { o, rest } = opts(c.args, 'w');
    const w = Number(o.w || 75);
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) continue;
      const paras = str(f.bytes).split(/\n[ \t]*\n/);
      c.say(paras.map((p) => {
        const indent = (/^[ \t]*/.exec(p) || [''])[0];
        const words = p.split(/\s+/).filter(Boolean);
        const lines = [];
        let cur = '';
        for (const word of words) {
          if (cur && (indent + cur + ' ' + word).length > w) { lines.push(indent + cur); cur = word; } else cur = cur ? cur + ' ' + word : word;
        }
        if (cur) lines.push(indent + cur);
        return lines.join('\n');
      }).filter((x) => x !== '').join('\n\n') + '\n');
    }
  });
  cmd('expand', 'expand [-t width] [files...]: tabs as spaces', async (c) => {
    const { o, rest } = opts(c.args, 't');
    const tab = Number(o.t || 8);
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) continue;
      c.say(str(f.bytes).split('\n').map((line) => { let out = ''; for (const ch of line) { if (ch === '\t') out += ' '.repeat(tab - (out.length % tab)); else out += ch; } return out; }).join('\n'));
    }
  });
  cmd('unexpand', 'unexpand [-a] [-t width] [files...]: leading spaces as tabs (-a: all)', async (c) => {
    const { o, rest } = opts(c.args, 't');
    const tab = Number(o.t || 8);
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) continue;
      c.say(str(f.bytes).split('\n').map((line) => {
        const lead = (/^ */.exec(line) || [''])[0].length;
        const n = o.a || o.t ? line.length : lead;
        let out = '', k = 0;
        for (; k + tab <= n && /^ +$/.test(line.slice(k, k + tab)); k += tab) out += '\t';
        return out + line.slice(k);
      }).join('\n'));
    }
  });
  cmd('comm', 'comm [-1] [-2] [-3] file1 file2: lines only in the first, only in the second, and in both (sorted files)', async (c) => {
    const o = {}, rest = [];
    for (const a of c.args) { if (/^-[123]+$/.test(a)) for (const ch of a.slice(1)) o[ch] = true; else rest.push(a); }
    if (rest.length !== 2) throw new Fail('two files are needed');
    const [a, b] = (await c.inputs(rest)).map((f) => linesOf(f.bytes || EMPTY));
    let i = 0, j = 0;
    const out = [];
    const col = (k, t) => { if (o[String(k)]) return; let pad = ''; for (let q = 1; q < k; q++) if (!o[String(q)]) pad += '\t'; out.push(pad + t); };
    while (i < a.length || j < b.length) {
      if (j >= b.length || (i < a.length && a[i] < b[j])) col(1, a[i++]);
      else if (i >= a.length || b[j] < a[i]) col(2, b[j++]);
      else { col(3, a[i]); i++; j++; }
    }
    c.say(joinLines(out));
  });
  cmd('join', 'join [-t char] [-1 field] [-2 field] file1 file2: lines of two sorted files with the same key, side by side', async (c) => {
    const { o, rest } = opts(c.args, 't12');
    if (rest.length !== 2) throw new Fail('two files are needed');
    const sep = o.t;
    const split = (l) => (sep ? l.split(sep) : l.trim().split(/[ \t]+/));
    const k1 = Number(o['1'] || 1) - 1, k2 = Number(o['2'] || 1) - 1;
    const [a, b] = (await c.inputs(rest)).map((f) => linesOf(f.bytes || EMPTY).map(split));
    const out = [];
    for (const x of a) for (const y of b) if (x[k1] === y[k2]) out.push([x[k1]].concat(x.filter((_, k) => k !== k1), y.filter((_, k) => k !== k2)).join(sep || ' '));
    c.say(joinLines(out));
  });
  cmd('split', 'split [-l lines | -b bytes[K|M]] [-d] [file [prefix]]: a file in parts (xaa, xab... or x00, x01...) in /Downloads', async (c) => {
    const { o, rest } = opts(c.args, 'lba');
    const [file = '-', prefix = 'x'] = rest;
    const bytes = (await c.inputs([file]))[0].bytes;
    if (!bytes) return 1;
    const width = Number(o.a || 2);
    const name = (k) => {
      if (o.d) return prefix + String(k).padStart(width, '0');
      let s = '';
      for (let q = 0, n = k; q < width; q++) { s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); }
      return prefix + s;
    };
    const parts = [];
    if (o.b) {
      const m = /^(\d+)([KkMm]?)$/.exec(o.b);
      if (!m) throw new Fail('-b takes a size like 1000, 64K or 2M');
      const n = Number(m[1]) * (/k/i.test(m[2]) ? 1024 : /m/i.test(m[2]) ? 1048576 : 1);
      for (let k = 0; k < bytes.length; k += n) parts.push(bytes.subarray(k, k + n));
    } else {
      const n = Number(o.l || 1000);
      const ls = str(bytes).split(/(?<=\n)/);
      for (let k = 0; k < ls.length; k += n) parts.push(utf8(ls.slice(k, k + n).join('')));
    }
    for (let k = 0; k < parts.length; k++) await c.sh.writeFile(c.sh.abs(name(k)), parts[k], false);
  });
  cmd('cal', 'cal [month year | year]: a month\'s calendar (this month when none is named)', async (c) => {
    const now = new Date();
    let months;
    if (c.args.length === 2) months = [[Number(c.args[1]), Number(c.args[0]) - 1]];
    else if (c.args.length === 1) { const y = Number(c.args[0]); months = Array.from({ length: 12 }, (_, k) => [y, k]); }
    else months = [[now.getFullYear(), now.getMonth()]];
    const out = [];
    for (const [y, m] of months) {
      if (!(m >= 0 && m < 12) || !(y > 0)) throw new Fail('cal month year (1-12, and a year)');
      const title = `${MONTH[m]} ${y}`;
      out.push(' '.repeat(Math.floor((20 - title.length) / 2)) + title, 'Su Mo Tu We Th Fr Sa');
      const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
      let row = '   '.repeat(first);
      for (let d = 1; d <= days; d++) {
        row += String(d).padStart(2) + ((first + d) % 7 === 0 ? '' : ' ');
        if ((first + d) % 7 === 0) { out.push(row.replace(/ +$/, '')); row = ''; }
      }
      if (row) out.push(row.replace(/ +$/, ''));
      out.push('');
    }
    c.say(out.join('\n'));
  });

  // ---- files: mktemp, dd

  cmd('mktemp', 'mktemp [-d] [template]: a new empty file (or folder, -d) with a name no other has, in /Downloads/.tmp', async (c) => {
    const { o, rest } = opts(c.args, 'pt');
    let tpl = rest[0] || 'tmp.XXXXXXXXXX';
    const dir = o.p ? c.sh.abs(o.p) : tpl.includes('/') ? '' : c.sh.abs(c.sh.vars.TMPDIR || HOME + '/.tmp');
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let tries = 0; tries < 50; tries++) {
      const name = tpl.replace(/X+$/, (x) => Array.from({ length: x.length }, () => A[Math.floor(Math.random() * A.length)]).join(''));
      const a = dir ? join(dir, name) : c.sh.abs(name);
      if (await c.sh.stat(a)) continue;
      if (dir) await c.sh.mkdirs(dir);
      if (o.d) await c.sh.mkdirs(a); else await c.sh.writeFile(a, EMPTY, false);
      c.say(a + '\n');
      return 0;
    }
    throw new Fail('no free name for that template');
  });
  cmd('dd', 'dd [if=file] [of=file] [bs=N] [count=N] [skip=N] [seek=N]: bytes copied as told (of= in /Downloads)', async (c) => {
    const a = {};
    for (const x of c.args) { const k = x.indexOf('='); if (k > 0) a[x.slice(0, k)] = x.slice(k + 1); }
    const num = (t, d) => { if (t === undefined) return d; const m = /^(\d+)([kKmMgG]?)$/.exec(t); if (!m) throw new Fail(`${t}: not a size`); return Number(m[1]) * ({ k: 1024, m: 1048576, g: 1073741824 }[m[2].toLowerCase()] || 1); };
    const bs = num(a.bs || a.ibs, 512), skip = num(a.skip, 0), count = a.count === undefined ? Infinity : num(a.count, 0);
    const all = a.if ? await c.sh.readFile(a.if) : c.input.rest();
    const from = Math.min(all.length, skip * bs), to = count === Infinity ? all.length : Math.min(all.length, from + count * bs);
    const part = all.subarray(from, to);
    if (a.of) {
      const target = c.sh.abs(a.of);
      let out = part;
      if (a.seek) { const seek = num(a.seek, 0) * bs; const have = (await c.sh.stat(target)) ? await c.sh.readFile(a.of) : EMPTY; out = concat([have.subarray(0, seek), seek > have.length ? new Uint8Array(seek - have.length) : EMPTY, part]); }
      await c.sh.writeFile(target, out, false);
    } else c.out.write(part);
    const recs = (n) => `${Math.floor(n / bs)}+${n % bs ? 1 : 0}`;
    c.err.write(`${recs(part.length)} records in\n${recs(part.length)} records out\n${part.length} bytes copied\n`);
  });

  // ---- names on the internet: nslookup, host, dig, through the phone's own web request (DNS over HTTPS)

  async function dohAsk(c, name, type) {
    const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
    await c.sh.permit('web', `DNS ${type} ${name}`);
    const r = await c.sh.app('fetch', { url, method: 'GET', headers: { accept: 'application/dns-json' }, body: '', save: '', max: 200000 }, 60000);
    let d;
    try { d = JSON.parse(str(fromB64(r.data || ''))); } catch { throw new Fail('the answer was not DNS this shell reads'); }
    return d;
  }
  const DNS_TYPES = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 65: 'HTTPS', 257: 'CAA' };
  const reverseName = (ip) => (ip.includes(':') ? null : ip.split('.').reverse().join('.') + '.in-addr.arpa');
  cmd('nslookup host dig', 'dig [+short] name [type], host name, nslookup name: what a name points to (DNS over HTTPS, from the phone)', async (c) => {
    const short = c.args.includes('+short');
    const words = c.args.filter((x) => !x.startsWith('+') && !x.startsWith('-') && !x.startsWith('@'));
    let [name, type] = c.name === 'dig' ? words : [words[0], (c.args.find((x) => /^-t/.test(x)) || '').replace(/^-t/, '') || words[1]];
    if (!name) throw new Fail(`${c.name} name`);
    if (/^\d+\.\d+\.\d+\.\d+$/.test(name)) { name = reverseName(name); type = 'PTR'; }
    const types = type ? [type.toUpperCase()] : c.name === 'dig' ? ['A'] : ['A', 'AAAA', 'MX'];
    let any = false;
    for (const t of types) {
      const d = await dohAsk(c, name, t);
      const ans = (d.Answer || []).filter((x) => DNS_TYPES[x.type] === t || !type);
      if (d.Status !== 0 && d.Status !== undefined) { c.warn(`${name}: ${{ 2: 'the server failed', 3: 'no such name' }[d.Status] || 'status ' + d.Status}`); return 1; }
      for (const x of ans) {
        any = true;
        const kind = DNS_TYPES[x.type] || x.type;
        if (short) c.say(x.data + '\n');
        else if (c.name === 'dig') c.say(`${x.name}\t${x.TTL}\tIN\t${kind}\t${x.data}\n`);
        else if (c.name === 'host') c.say(kind === 'A' ? `${name} has address ${x.data}\n` : kind === 'AAAA' ? `${name} has IPv6 address ${x.data}\n` : kind === 'MX' ? `${name} mail is handled by ${x.data}\n` : `${name} ${kind} ${x.data}\n`);
        else c.say(`Name:\t${x.name.replace(/\.$/, '')}\n${kind === 'A' || kind === 'AAAA' ? 'Address' : kind}:\t${x.data}\n`);
      }
    }
    if (!any && !short) c.say(`${name}: no ${types.join(' or ')} answer\n`);
    return 0;
  });
  // ---- the phone itself: where it is, its sensors, its network, Bluetooth and NFC around it, a notification

  async function phoneAsk(c, item, what, op, args, seconds) {
    await c.sh.permit(item, what);
    const r = await c.sh.io(op, args || {}, (seconds || 30) * 1000);
    if (!r || !r.ok) throw new Fail(String((r && r.text) || 'the phone said nothing').replace(/\.$/, ''));
    return r;
  }
  const json = (o) => JSON.stringify(o, null, 2) + '\n';
  const fixed = (x, n) => (x == null || !Number.isFinite(Number(x)) ? '?' : Number(x).toFixed(n));
  cmd('location', 'location [-j]: where the phone is (latitude, longitude, how close, altitude, speed, heading)', async (c) => {
    const { o } = opts(c.args, '');
    const r = await phoneAsk(c, 'location', 'where this phone is', 'locate', {}, 45);
    if (o.j) { c.say(json(r)); return 0; }
    c.say(`${fixed(r.lat, 6)}, ${fixed(r.lon, 6)}${r.accuracy >= 0 ? `  within ${fixed(r.accuracy, 0)} m` : ""}\n`);
    if (r.altitude != null) c.say(`altitude ${fixed(r.altitude, 0)} m\n`);
    if (r.speed != null && r.speed >= 0) c.say(`speed ${fixed(r.speed * 3.6, 1)} km/h\n`);
    if (r.course != null && r.course >= 0) c.say(`heading ${fixed(r.course, 0)} deg\n`);
  });
  cmd('sensors', 'sensors [-j]: how the phone is held and moving, its compass, air pressure, steps, battery, storage, heat', async (c) => {
    const { o } = opts(c.args, '');
    const r = await phoneAsk(c, 'sensors', "this phone's sensors", 'sense', {}, 20);
    if (o.j) { c.say(json(r)); return 0; }
    // (a label, then its value in a few words: a line of 40 characters or less reads whole on a phone)
    const line = (label, value) => c.say(`${label.padEnd(10)}${value}\n`);
    const m = r.motion;
    if (m) {
      line('gravity', `${(m.gravity || []).map((x) => fixed(x, 2)).join(' ')} g`);
      if (m.acceleration) line('moving', `${m.acceleration.map((x) => fixed(x, 2)).join(' ')} g`);
      if (m.rotation) line('turning', `${m.rotation.map((x) => fixed(x, 2)).join(' ')} rad/s`);
    }
    if (r.heading) line('compass', `${fixed(r.heading.magnetic, 0)}\u00b0 magnetic${r.heading.true >= 0 ? `, ${fixed(r.heading.true, 0)}\u00b0 true` : ''}`);
    if (r.pressure) line('pressure', `${fixed(r.pressure.kPa, 2)} kPa${r.pressure.relativeAltitude != null ? `, height ${r.pressure.relativeAltitude >= 0 ? '+' : ''}${fixed(r.pressure.relativeAltitude, 1)} m` : ''}`);
    if (r.steps) {
      line('steps', `${r.steps.steps}${r.steps.since === 'midnight' || !r.steps.since ? ' today' : ''}`);
      if (r.steps.since && r.steps.since !== 'midnight') line('', `(since ${r.steps.since})`);
    }
    if (r.light) line('light', `${fixed(r.light.lux, 0)} lux`);
    if (r.proximity) line('proximity', r.proximity.near ? 'near' : 'far');
    if (r.battery) line('battery', `${r.battery.level >= 0 ? Math.round(r.battery.level * 100) + '%' : '?'} ${r.battery.state || ''}${r.battery.lowPower ? ', Low Power' : ''}`);
    if (r.storage) line('storage', `${size(Number(r.storage.free) || 0, true)} free of ${size(Number(r.storage.total) || 0, true)}`);
    if (r.memory) {
      line('memory', `${size(Number(r.memory.total) || 0, true)}${r.memory.free != null ? `, ${size(Number(r.memory.free) || 0, true)} free` : ''}`);
      if (r.memory.app != null) line('', `${size(Number(r.memory.app) || 0, true)} for PocketGod`);
    }
    if (r.thermal) line('heat', r.thermal);
    if (r.device) line('phone', [r.device.model, r.device.system].filter(Boolean).join(', '));
    if (r.missing && r.missing.length) line('not here', r.missing.join(', '));
  });
  cmd('battery', 'battery: how full the battery is, and whether it is charging', async (c) => {
    const r = await phoneAsk(c, 'sensors', "this phone's battery", 'sense', {}, 20);
    const b = r.battery || {};
    c.say(`${b.level >= 0 ? Math.round(b.level * 100) + '%' : 'unknown'} ${b.state || ''}${b.lowPower ? ', Low Power Mode on' : ''}\n`);
  });
  async function network(c) { return phoneAsk(c, 'network', "this phone's network and Wi-Fi", 'network', {}, 30); }
  cmd('network', 'network [-j]: the phone\'s connections and addresses, its Wi-Fi, its mobile network (and on Android, the Wi-Fi around it)', async (c) => {
    const { o } = opts(c.args, '');
    const r = await network(c);
    if (o.j) { c.say(json(r)); return 0; }
    // (each connection, then its addresses under it: lines that read whole on a phone)
    for (const f of r.interfaces || []) {
      c.say(`${f.name}${f.kind ? ` (${f.kind})` : ''}${f.up === false ? ', down' : ''}\n`);
      for (const x of f.addresses || []) c.say(`  ${x.address}${x.prefix != null ? '/' + x.prefix : ''}\n`);
    }
    const u = r.active;
    if (u) {
      c.say(`in use: ${u.kind}${u.interface ? ` (${u.interface})` : ''}${u.metered ? ', metered' : ''}\n`);
      if (u.dns && u.dns.length) c.say(`dns: ${u.dns.join(' ')}\n`);
    }
    const w = r.wifi || {};
    if (w.ssid || w.bssid) c.say(`wifi: ${w.ssid || '?'}${w.rssi != null ? `, ${w.rssi} dBm` : ''}${w.bssid ? `\n  ${w.bssid}` : ''}\n`);
    else if (w.why) c.say(`wifi: (${w.why})\n`);
    if (r.mobile) c.say(`mobile: ${[r.mobile.operator, (r.mobile.kinds || []).join(' '), r.mobile.country].filter(Boolean).join(', ') || '-'}\n`);
    if (r.missing && r.missing.length) c.say(`not readable: ${r.missing.join('; ')}\n`);
  });
  cmd('ifconfig', 'ifconfig [name]: each connection and its addresses', async (c) => {
    const r = await network(c);
    for (const f of (r.interfaces || []).filter((x) => !c.args[0] || x.name === c.args[0])) {
      c.say(`${f.name}: flags=<${f.up === false ? 'DOWN' : 'UP'}${f.kind ? ',' + f.kind.toUpperCase().replace(/[^A-Z]/g, '') : ''}>\n`);
      for (const x of f.addresses || []) c.say(x.address.includes(':') ? `\tinet6 ${x.address} prefixlen ${x.prefix}\n` : `\tinet ${x.address} netmask 0x${((0xffffffff << (32 - (x.prefix || 0))) >>> 0).toString(16).padStart(8, '0')}\n`);
    }
  });
  cmd('ip', 'ip addr (or ip a): each connection and its addresses', async (c) => {
    if (c.args[0] && !/^(a|addr|address)$/.test(c.args[0])) throw new Fail(`${c.args[0]}: only ip addr is here (routes and links are the phone's own)`);
    const r = await network(c);
    (r.interfaces || []).forEach((f, k) => {
      c.say(`${k + 1}: ${f.name}: <${f.up === false ? 'DOWN' : 'UP'}>\n`);
      for (const x of f.addresses || []) c.say(`    ${x.address.includes(':') ? 'inet6' : 'inet'} ${x.address}/${x.prefix}\n`);
    });
  });
  cmd('wifi', 'wifi: the Wi-Fi the phone is on (and on Android, the Wi-Fi networks around it)', async (c) => {
    const r = await network(c);
    const w = r.wifi || {};
    c.say(w.ssid || w.bssid ? `${w.ssid || '(name not readable)'}${w.rssi != null ? `  ${w.rssi} dBm` : ''}${w.frequency ? `  ${w.frequency} MHz` : ''}${w.bssid ? `\n  ${w.bssid}` : ''}\n` : `${w.why || 'not on Wi-Fi'}\n`);
    if (r.nearby && r.nearby.length) {
      c.say(`\naround it, strongest first:\n`);
      for (const n of r.nearby.slice().sort((x, y) => y.rssi - x.rssi)) {
        c.say(`${n.ssid || '(hidden)'}  ${n.rssi} dBm${n.security ? '  ' + n.security : ''}\n  ${n.bssid || ''}  ${n.frequency || '?'} MHz\n`);
      }
    } else if (r.nearbyWhy) c.say(`around it: ${r.nearbyWhy}\n`);
  });
  cmd('bluetooth ble', 'bluetooth [seconds] [-j]: the Bluetooth Low Energy devices around the phone (8 s; 30 at most)', async (c) => {
    const { o, rest } = opts(c.args, '');
    const seconds = Math.max(1, Math.min(30, Math.round(Number(rest[0]) || 8)));
    const r = await phoneAsk(c, 'bluetooth', `For ${seconds} s`, 'bluetooth', { seconds }, seconds + 25);
    if (o.j) { c.say(json(r)); return 0; }
    const list = (r.devices || []).slice().sort((x, y) => (y.rssi || -999) - (x.rssi || -999));
    if (!list.length) { c.say(`nothing heard in ${seconds} s${r.why ? ` (${r.why})` : ''}\n`); return 0; }
    for (const d of list) {                          // (three short lines each: they read whole on a phone)
      c.say(`${d.name || '(no name)'}  ${d.rssi} dBm\n  ${d.id}\n`);
      const more = [d.services && d.services.length ? `services ${d.services.join(' ')}` : '', d.maker ? `maker ${d.maker}` : ''].filter(Boolean);
      if (more.length) c.say(`  ${more.join('; ')}\n`);
    }
  });
  /* (0.0.36) Which app talks to which server: an iPhone's connections (iOS's own list), or the names Android's apps
     look up (PocketGod's VPN on the phone), each app with its servers. */
  cmd('traffic', 'traffic [-a app] [-s seconds] [-j]: which apps talk to which servers (watch seconds first; 30 at most)', async (c) => {
    const { o } = opts(c.args, 'as');
    const seconds = Math.max(0, Math.min(30, Math.round(Number(o.s) || 0)));
    const r = await phoneAsk(c, 'traffic', seconds ? `Watching for ${seconds} s` : 'Which apps talk to which servers', 'traffic', { seconds }, seconds + 40);
    if (o.j) { c.say(json(r)); return 0; }
    const only = String(o.a || '').toLowerCase();
    const flows = (r.flows || []).filter((f) => !only || `${f.app || ''} ${f.id || ''} ${f.process || ''}`.toLowerCase().includes(only));
    if (!flows.length) { c.say(`nothing seen yet${r.note ? ` (${r.note})` : ''}\n`); return 0; }
    const apps = new Map();
    for (const f of flows) { const k = f.app || f.process || '?'; (apps.get(k) || apps.set(k, []).get(k)).push(f); }
    for (const [name, list] of apps) {                // (short lines: they read whole on a phone)
      c.say(`${name}\n`);
      for (const f of list.slice(0, 30)) {
        if (r.how === 'lookups') c.say(`  ${f.host}  ${f.count || 1}x${(f.addresses || []).length ? `\n    ${f.addresses.slice(0, 2).join(' ')}` : ''}\n`);
        else c.say(`  ${String(f.address).includes(':') ? `[${f.address}]` : f.address}:${f.port} ${String(f.proto || '').toUpperCase()}${f.state ? ' ' + f.state : ''}\n    ${Number(f.rx) || 0} in, ${Number(f.tx) || 0} out (bytes)\n`);
      }
    }
    return 0;
  });
  cmd('nfc', 'nfc [-j]: read one NFC tag held to the phone (an iPhone shows its sheet; Android a note)', async (c) => {
    const { o } = opts(c.args, '');
    const r = await phoneAsk(c, 'nfc', 'You hold a tag to the phone', 'nfc', { why: 'A command in the Terminal reads a tag' }, 90);
    if (o.j) { c.say(json(r)); return 0; }
    c.say(`${r.kind || 'tag'}\n`);
    for (const x of r.records || []) c.say(`  ${x.type || 'record'}: ${x.text != null ? x.text : x.uri || x.data || ''}\n`);
  });
  cmd('crashes', 'crashes [-a app] [name]: the phone\'s crash reports, newest first; a name prints one', async (c) => {
    const { o, rest } = opts(c.args, 'a');
    const name = rest[0] || '';
    const r = await phoneAsk(c, 'crashes', name ? `The report ${name}` : 'The list of them', 'crashes', { name, app: o.a || '' }, 30);
    if (name) { c.say(r.text.endsWith('\n') ? r.text : r.text + '\n'); return 0; }
    const list = r.entries || [];
    if (!list.length) { c.say('no crash reports\n'); return 0; }
    for (const e of list) c.say(`${e.name}\n  ${e.at ? new Date(e.at).toLocaleString() : ''}  ${size(Number(e.size) || 0, true)}\n`);
  });
  cmd('notify', 'notify title [text...]: a notification on the phone', async (c) => {
    if (!c.args.length) throw new Fail('notify title [text...]');
    const [title, ...rest] = c.args;
    await phoneAsk(c, 'notifications', `\u201c${title}\u201d ${rest.join(' ')}`, 'notify', { title, text: rest.join(' '), after: 0, from: c.sh.o.user || '' }, 20);
  });
  cmd('uname', 'uname [-a] [-s] [-n] [-r] [-m]', async (c) => {
    const { o } = opts(c.args, '');
    const d = c.sh.o.device || {};
    const parts = [];
    if (o.a || o.s || !Object.keys(o).length) parts.push('PocketGod');
    if (o.a || o.n) parts.push((d.model || 'phone').replace(/\s+/g, '-'));
    if (o.a || o.r) parts.push(d.system || '');
    if (o.a || o.m) parts.push('arm64');
    if (o.a) parts.push('(the shell built into PocketGod)');
    c.say(parts.filter(Boolean).join(' ') + '\n');
  });
  cmd('hostname', 'hostname: which phone this is', async (c) => { c.say(((c.sh.o.device || {}).model || 'phone') + '\n'); });
  cmd('whoami', 'whoami: who this session is (its agent\'s name, or you)', async (c) => { c.say((c.sh.o.user || 'mobile') + '\n'); });
  cmd('date', 'date [-u] [-d @seconds|date] [-I] [+format]', async (c) => {
    const { o, rest } = opts(c.args, 'd', ['date']);
    let d = new Date();
    const when = o.d || o.date;
    if (when) {
      d = /^@-?\d+(\.\d+)?$/.test(when) ? new Date(Number(when.slice(1)) * 1000) : new Date(when);
      if (Number.isNaN(d.getTime())) throw new Fail(`${when}: not a date`);
    }
    const fmt = rest.find((x) => x.startsWith('+'));
    const text = fmt ? fmt.slice(1) : o.I ? '%Y-%m-%d' : o.R ? '%a, %d %b %Y %H:%M:%S %z' : '%a %b %e %H:%M:%S %Z %Y';
    c.say(strftime(text, d, !!o.u) + '\n');
  });

  // -- folders and files

  function modeOf(e, a) {
    const w = writable(a);
    return (e.dir ? 'd' : '-') + (w ? 'rw' : 'r-') + (e.dir ? 'x' : '-') + (e.dir ? 'r-xr-x' : 'r--r--');
  }
  cmd('ls', 'ls [-l] [-a] [-h] [-R] [-t] [-S] [-r] [-d] [-F] [paths...]', async (c) => {
    const { o, rest } = opts(c.args, '');
    const long = o.l || o.g || o.n || o.o;
    const sorted = (list) => {
      list.sort((x, y) => (o.t ? y.mtime - x.mtime : o.S ? y.size - x.size : byName(x, y)) || byName(x, y));
      if (o.r) list.reverse();
      return list;
    };
    const line = (e, a) => (long ? `${modeOf(e, a)}  1 mobile mobile ${size(e.size, o.h).padStart(9)} ${lsDate(e.mtime)} ${e.name}` : e.name)
      + ((o.F || o.p) && e.dir ? '/' : '');
    const targets = rest.length ? rest : ['.'];
    const files = [], dirs = [];
    let code = 0;
    for (const t of targets) {
      const a = c.sh.abs(t);
      const st = await c.sh.stat(a);
      if (!st) { c.warn(`${t}: no such file or folder${outside(a)}`); code = 2; continue; }
      if (st.dir && !o.d) dirs.push({ t, a }); else files.push(Object.assign({ name: t, a }, st));
    }
    let first = true;
    if (files.length) { c.say(sorted(files).map((e) => line(e, e.a)).join('\n') + '\n'); first = false; }
    const many = targets.length > 1 || o.R;
    const walk = async (d, label) => {
      c.sh.tick();
      const list = sorted((await c.sh.entries(d)).filter((e) => o.a || o.A || !e.name.startsWith('.')));
      if (many) c.say(`${first ? '' : '\n'}${label}:\n`);
      first = false;
      if (long) c.say(`total ${Math.ceil(list.reduce((s, e) => s + e.size, 0) / 1024)}\n`);
      if (list.length) c.say(list.map((e) => line(e, join(d, e.name))).join('\n') + '\n');
      if (o.R) for (const e of list) if (e.dir) await walk(join(d, e.name), label.endsWith('/') ? label + e.name : `${label}/${e.name}`);
    };
    for (const d of dirs) {
      try { await walk(d.a, d.t); } catch (e) { if (!(e instanceof Fail)) throw e; c.warn(e.message); code = 2; }
    }
    return code;
  });
  cmd('tree', 'tree [-L depth] [-a] [-d] [folder]', async (c) => {
    const { o, rest } = opts(c.args, 'L');
    const top = rest[0] || '.';
    const a = c.sh.abs(top);
    const st = await c.sh.stat(a);
    if (!st || !st.dir) throw new Fail(`${top}: not a folder${outside(a)}`);
    const most = o.L ? Number(o.L) : 30;
    let nd = 0, nf = 0;
    c.say(top + '\n');
    const walk = async (d, pre, depth) => {
      const list = (await c.sh.entries(d)).filter((e) => (o.a || !e.name.startsWith('.')) && (!o.d || e.dir)).sort(byName);
      for (let i = 0; i < list.length; i++) {
        c.sh.tick();
        const e = list[i], last = i === list.length - 1;
        c.say(`${pre}${last ? '\u2514\u2500\u2500 ' : '\u251c\u2500\u2500 '}${e.name}\n`);
        if (e.dir) { nd++; if (depth < most) await walk(join(d, e.name), pre + (last ? '    ' : '\u2502   '), depth + 1); } else nf++;
      }
    };
    await walk(a, '', 1);
    c.say(`\n${nd} folder${nd === 1 ? '' : 's'}${o.d ? '' : `, ${nf} file${nf === 1 ? '' : 's'}`}\n`);
  });
  cmd('find', 'find [paths] [-name pattern] [-iname pattern] [-path pattern] [-type f|d] [-size [+-]N[ckMG]] [-mtime [+-]days] [-mmin [+-]minutes] [-maxdepth N] [-mindepth N] [-empty] [! or -not] [-o] [-print] [-exec command {} ; or +] [-delete (to the Trash)]', async (c) => {
    let i = 0;
    const paths = [];
    while (i < c.args.length && !/^[-!(]/.test(c.args[i])) paths.push(c.args[i++]);
    if (!paths.length) paths.push('.');
    const groups = [[]];
    const acts = [];
    let maxd = Infinity, mind = 0, negate = false;
    const now = Date.now();
    while (i < c.args.length) {
      const w = c.args[i++];
      const val = () => { if (i >= c.args.length) throw new Fail(`${w} needs a value`); return c.args[i++]; };
      if (w === '!' || w === '-not') { negate = true; continue; }
      if (w === '-o' || w === '-or') { groups.push([]); continue; }
      if (w === '-a' || w === '-and' || w === '(' || w === ')') continue;
      let test = null;
      switch (w) {
        case '-name': { const re = globRegex(val(), false); test = (e) => re.test(e.name); break; }
        case '-iname': { const re = globRegex(val(), true); test = (e) => re.test(e.name); break; }
        case '-path': case '-wholename': { const re = globRegex(val(), false); test = (e) => re.test(e.shown); break; }
        case '-type': { const t = val(); if (t !== 'f' && t !== 'd') throw new Fail('-type takes f (files) or d (folders)'); test = (e) => (t === 'd') === e.dir; break; }
        case '-size': {
          const s = val();
          const m = /^([+-]?)(\d+)([ckMG]?)$/.exec(s);
          if (!m) throw new Fail(`-size ${s}: like +10k, -1M or 512c`);
          const unit = { '': 512, c: 1, k: 1024, M: 1048576, G: 1073741824 }[m[3]], n = Number(m[2]);
          test = (e) => { const u = Math.ceil(e.size / unit); return m[1] === '+' ? u > n : m[1] === '-' ? u < n : u === n; };
          break;
        }
        case '-mtime': case '-mmin': {
          const s = val();
          const m = /^([+-]?)(\d+)$/.exec(s);
          if (!m) throw new Fail(`${w} ${s}: like -2 or +7`);
          const unit = w === '-mtime' ? 86400000 : 60000, n = Number(m[2]);
          test = (e) => { const age = Math.floor((now - e.mtime) / unit); return m[1] === '+' ? age > n : m[1] === '-' ? age < n : age === n; };
          break;
        }
        case '-maxdepth': maxd = Number(val()); continue;
        case '-mindepth': mind = Number(val()); continue;
        case '-empty': test = (e) => (e.dir ? e.empty : e.size === 0); break;
        case '-print': case '-print0': acts.push({ t: 'print', nul: w === '-print0' }); continue;
        case '-delete': acts.push({ t: 'delete' }); continue;
        case '-exec': case '-execdir': {
          const args = [];
          while (i < c.args.length && c.args[i] !== ';' && c.args[i] !== '+') args.push(c.args[i++]);
          if (i >= c.args.length) throw new Fail('-exec needs its ; (written \\; or ";") or +');
          acts.push({ t: 'exec', args, plus: c.args[i++] === '+' });
          continue;
        }
        default: throw new Fail(`${w}: not something this find knows (help find)`);
      }
      const neg = negate;
      negate = false;
      groups[groups.length - 1].push(neg ? (e) => !test(e) : test);
    }
    if (!acts.length) acts.push({ t: 'print' });
    const deep = acts.some((a) => a.t === 'delete');
    const match = (e) => groups.some((g) => g.every((f) => f(e)));
    const batch = [];
    let code = 0;
    const act = async (e) => {
      for (const a of acts) {
        if (a.t === 'print') c.say(e.shown + (a.nul ? '\0' : '\n'));
        else if (a.t === 'delete') { try { await c.sh.trash(e.a); } catch (x) { if (!(x instanceof Fail)) throw x; c.warn(`${e.shown}: ${x.message}`); code = 1; } }
        else if (a.plus) batch.push(e.shown);
        else if (await c.run(a.args.map((x) => x.split('{}').join(e.shown)))) code = 1;
      }
    };
    const walk = async (a, shown, depth, st) => {
      c.sh.tick();
      const e = { a, shown, name: baseName(a), dir: st.dir, size: st.size, mtime: st.mtime };
      let list = [];
      if (st.dir) {
        try { list = (await c.sh.entries(a)).sort(byName); } catch (x) { if (!(x instanceof Fail)) throw x; c.warn(`${shown}: ${x.message}`); code = 1; }
        e.empty = !list.length;
      }
      const here = depth >= mind && match(e);
      if (here && !deep) await act(e);
      if (st.dir && depth < maxd) for (const k of list) await walk(join(a, k.name), shown === '/' ? '/' + k.name : `${shown.replace(/\/+$/, '')}/${k.name}`, depth + 1, k);
      if (here && deep) await act(e);
    };
    for (const p of paths) {
      const a = c.sh.abs(p);
      const st = await c.sh.stat(a);
      if (!st) { c.warn(`${p}: no such file or folder${outside(a)}`); code = 1; continue; }
      await walk(a, p, 0, st);
    }
    for (const a of acts) {
      if (a.t !== 'exec' || !a.plus || !batch.length) continue;
      const args = [];
      for (const x of a.args) if (x === '{}') args.push(...batch); else args.push(x);
      if (await c.run(args)) code = 1;
    }
    return code;
  });
  cmd('du', 'du [-s] [-h] [-a] [-d depth] [paths...]: sizes, in KB (-h: K, M, G)', async (c) => {
    const { o, rest } = opts(c.args, 'd');
    const maxd = o.d !== undefined ? Number(o.d) : o.s ? 0 : Infinity;
    const fmt = (n) => (o.h ? size(n, true) : String(Math.ceil(n / 1024)));
    let code = 0;
    const walk = async (a, shown, depth, st) => {
      c.sh.tick();
      if (!st.dir) { if ((o.a && depth <= maxd) || depth === 0) c.say(`${fmt(st.size)}\t${shown}\n`); return st.size; }
      let total = 0;
      for (const e of (await c.sh.entries(a)).sort(byName)) total += await walk(join(a, e.name), `${shown.replace(/\/+$/, '')}/${e.name}`, depth + 1, e);
      if (depth <= maxd) c.say(`${fmt(total)}\t${shown}\n`);
      return total;
    };
    for (const t of rest.length ? rest : ['.']) {
      const a = c.sh.abs(t);
      const st = await c.sh.stat(a);
      if (!st) { c.warn(`${t}: no such file or folder${outside(a)}`); code = 1; continue; }
      await walk(a, t, 0, st);
    }
    return code;
  });
  cmd('df', 'df [-h]: the room on the phone', async (c) => {
    const { o } = opts(c.args, '');
    const r = await c.sh.app('grants', {});
    const total = Number(r.total), free = Number(r.free);
    if (!(total > 0 && free >= 0)) throw new Fail("this phone's app doesn't say how much room it has");
    const f = (n) => (o.h ? size(n, true) : String(Math.floor(n / 1024)));
    const rows = [['Filesystem', o.h ? 'Size' : '1K-blocks', 'Used', 'Available', 'Use%', 'Mounted on'],
      ['phone', f(total), f(total - free), f(free), `${Math.round((100 * (total - free)) / total)}%`, '/']];
    const w = rows[0].map((_, k) => Math.max(...rows.map((r2) => r2[k].length)));
    c.say(rows.map((r2) => r2.map((x, k) => (k === 0 || k === 5 ? x.padEnd(w[k]) : x.padStart(w[k]))).join('  ').trimEnd()).join('\n') + '\n');
  });
  cmd('stat', 'stat paths...', async (c) => {
    if (!c.args.length) throw new Fail('name a file');
    let code = 0;
    for (const t of c.args) {
      const a = c.sh.abs(t);
      const st = await c.sh.stat(a);
      if (!st) { c.warn(`${t}: no such file or folder${outside(a)}`); code = 1; continue; }
      c.say(`  File: ${t}\n  Size: ${st.size}\tType: ${st.dir ? 'folder' : 'file'}\tWritable: ${writable(a) ? 'yes' : 'no (read only)'}\nModify: ${new Date(st.mtime).toISOString()}\n`);
    }
    return code;
  });
  /* What a file is, by its first bytes (and its name, for apps). */
  function kindOf(b, name, size2) {
    const s = (i, t) => t.split('').every((ch, k) => b[i + k] === ch.charCodeAt(0));
    if (!size2) return 'empty';
    if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5)) {
      if (/\.ipa$/i.test(name)) return 'iOS app (.ipa: a zip archive)';
      if (/\.apk$/i.test(name)) return 'Android app (.apk: a zip archive)';
      return 'Zip archive';
    }
    if (s(0, '\x89PNG')) return `PNG image, ${(b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0} x ${(b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0}`;
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'JPEG image';
    if (s(0, 'GIF8')) return 'GIF image';
    if (s(0, '%PDF')) return 'PDF document';
    if (s(0, 'bplist00')) return 'Binary property list';
    if (b[0] === 0x1f && b[1] === 0x8b) return 'gzip compressed data';
    if (s(257, 'ustar')) return 'tar archive';
    if (s(4, 'ftyp')) {
      const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
      if (/hei|mif1|msf1/.test(brand)) return 'HEIC image';
      if (/M4A|M4B/.test(brand)) return 'MPEG-4 audio (m4a)';
      if (/qt/.test(brand)) return 'QuickTime video';
      return 'MPEG-4 video';
    }
    if (s(0, 'RIFF') && s(8, 'WAVE')) return 'WAV audio';
    if (s(0, 'RIFF') && s(8, 'WEBP')) return 'WebP image';
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'WebM or Matroska media';
    if (s(0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'MP3 audio';
    if (s(0, 'SQLite format 3')) return 'SQLite database';
    if (s(0, '\x7fELF')) return 'ELF program';
    if ((b[0] === 0xcf || b[0] === 0xce) && b[1] === 0xfa && b[2] === 0xed && b[3] === 0xfe) return 'Mach-O program';
    if (b[0] === 0xca && b[1] === 0xfe && b[2] === 0xba && b[3] === 0xbe) return 'Mach-O universal program';
    if (s(0, 'dex\n')) return 'Android Dalvik program (dex)';
    if (b.indexOf(0) >= 0) return 'data';
    const t = str(b).replace(/\uFFFD$/, '');
    if (t.includes('\uFFFD')) return 'data';
    const head = t.trimStart();
    if (head.startsWith('<?xml') && /<plist/.test(head)) return 'XML property list';
    if (head.startsWith('<!DOCTYPE html') || head.startsWith('<html')) return 'HTML text';
    if (/^[{[]/.test(head)) { try { JSON.parse(t); return 'JSON text'; } catch { /* (not whole: text) */ } }
    if (head.startsWith('#!')) return 'script, ' + head.split('\n')[0];
    return /^[\x00-\x7f]*$/.test(t) ? 'ASCII text' : 'UTF-8 text';
  }
  cmd('file', 'file paths...: what each is', async (c) => {
    if (!c.args.length) throw new Fail('name a file');
    let code = 0;
    for (const t of c.args) {
      const a = c.sh.abs(t);
      const st = await c.sh.stat(a);
      if (!st) { c.warn(`${t}: no such file or folder${outside(a)}`); code = 1; continue; }
      if (st.dir) { c.say(`${t}: folder\n`); continue; }
      const b = await c.sh.readRange(a, 0, Math.min(st.size, 8192));
      c.say(`${t}: ${kindOf(b, t, st.size)}\n`);
    }
    return code;
  });
  cmd('mkdir', 'mkdir [-p] folders...', async (c) => {
    const { o, rest } = opts(c.args, 'm');
    if (!rest.length) throw new Fail('name a folder');
    let code = 0;
    for (const p of rest) {
      const a = c.sh.abs(p);
      try {
        c.sh.mayWrite(a);
        const st = await c.sh.stat(a);
        if (st) { if (!st.dir) { c.warn(`${p}: a file has that name`); code = 1; } else if (!o.p) { c.warn(`${p}: it is there already`); code = 1; } continue; }
        if (!o.p && !(await c.sh.stat(dirName(a)))) { c.warn(`${p}: the folder it goes in isn't there (mkdir -p makes that too)`); code = 1; continue; }
        await c.sh.mkdirs(a);
      } catch (e) { if (!(e instanceof Fail)) throw e; c.warn(e.message); code = 1; }
    }
    return code;
  });
  cmd('rmdir', 'rmdir folders...: empty ones, moved to the Trash', async (c) => {
    let code = 0;
    for (const p of c.args) {
      const a = c.sh.abs(p);
      try {
        const st = await c.sh.stat(a);
        if (!st || !st.dir) { c.warn(`${p}: no such folder`); code = 1; continue; }
        if ((await c.sh.entries(a)).length) { c.warn(`${p}: not empty`); code = 1; continue; }
        await c.sh.trash(a);
      } catch (e) { if (!(e instanceof Fail)) throw e; c.warn(e.message); code = 1; }
    }
    return code;
  });
  cmd('touch', 'touch files...: made empty where they aren\'t there (one that is stays as it is)', async (c) => {
    const { rest } = opts(c.args, 'dtr');
    let code = 0;
    for (const p of rest) {
      const a = c.sh.abs(p);
      try { if (!(await c.sh.stat(a))) await c.sh.writeFile(a, EMPTY); else c.sh.mayWrite(a); } catch (e) { if (!(e instanceof Fail)) throw e; c.warn(e.message); code = 1; }
    }
    return code;
  });
  async function copyOrMove(c, move) {
    const { o, rest } = opts(c.args, 't');
    if (rest.length < 2 && !o.t) throw new Fail(`name what to ${move ? 'move' : 'copy'}, and where`);
    const target = o.t || rest.pop();
    const ta = c.sh.abs(target);
    c.sh.mayWrite(ta);
    const tst = await c.sh.stat(ta);
    if (rest.length > 1 && !(tst && tst.dir)) throw new Fail(`${target}: not a folder (more than one thing needs one)`);
    let code = 0;
    for (const s of rest) {
      const sa = c.sh.abs(s);
      try {
        const sst = await c.sh.stat(sa);
        if (!sst) { c.warn(`${s}: no such file or folder${outside(sa)}`); code = 1; continue; }
        if (sst.dir && !move && !(o.r || o.R || o.a)) { c.warn(`${s}: a folder (cp -r copies folders)`); code = 1; continue; }
        if (move) c.sh.mayWrite(sa);
        if (sa === '/Downloads' || sa === '/Apps') throw new Fail(`${s}: ${sa} stays where it is`);
        const to = tst && tst.dir ? join(ta, baseName(sa)) : ta;
        if (to === sa) continue;
        if (to.startsWith(sa + '/')) { c.warn(`${s}: can't go into itself`); code = 1; continue; }
        const there = await c.sh.stat(to);
        if (there && (o.n || o.i)) continue;
        if (there && there.dir) { c.warn(`${target}: a folder of that name is there`); code = 1; continue; }
        await c.sh.app(move ? 'move' : 'copy', { from: c.sh.rel(sa), to: c.sh.rel(to) }, 300000);
        if (o.v) c.say(`'${s}' -> '${to}'\n`);
      } catch (e) { if (!(e instanceof Fail)) throw e; c.warn(e.message); code = 1; }
    }
    return code;
  }
  cmd('cp', 'cp [-r] [-n] [-v] sources... target (into /Downloads or /Apps)', (c) => copyOrMove(c, false));
  cmd('mv', 'mv [-n] [-v] sources... target (within /Downloads and /Apps)', (c) => copyOrMove(c, true));
  cmd('rm', "rm [-r] [-f] paths...: moved to PocketGod's Trash (PocketGod > Trash, read only here), never deleted", async (c) => {
    const { o, rest } = opts(c.args, '');
    if (!rest.length) { if (o.f) return 0; throw new Fail('name what to move to the Trash'); }
    let code = 0;
    for (const p of rest) {
      const a = c.sh.abs(p);
      try {
        const st = await c.sh.stat(a);
        if (!st) { if (!o.f) { c.warn(`${p}: no such file or folder${outside(a)}`); code = 1; } continue; }
        if (st.dir && !(o.r || o.R)) { c.warn(`${p}: a folder (rm -r moves folders to the Trash)`); code = 1; continue; }
        if (a === '/' || ROOTS.includes(a)) { c.warn(`${p}: stays (one of this shell's own folders)`); code = 1; continue; }
        await c.sh.trash(a);
        if (o.v) c.say(`moved to the Trash: ${p}\n`);
      } catch (e) { if (!(e instanceof Fail)) throw e; c.warn(e.message); code = 1; }
    }
    return code;
  });
  cmd('ln', 'ln: links aren\'t made on the phone here (cp copies)', async () => { throw new Fail("links aren't made here: cp copies"); });
  cmd('chmod chown chgrp', 'chmod: who may read and write the phone\'s files is the phone\'s own to say', async () => {
    throw new Fail("the phone's files have no permissions to change here: /Downloads and /Apps are written, /PocketGod read");
  });
  cmd('basename', 'basename path [suffix]', async (c) => {
    if (!c.args.length) throw new Fail('name a path');
    let b = c.args[0].replace(/\/+$/, '').split('/').pop() || '/';
    if (c.args[1] && b.endsWith(c.args[1]) && b !== c.args[1]) b = b.slice(0, -c.args[1].length);
    c.say(b + '\n');
  });
  cmd('dirname', 'dirname path', async (c) => {
    if (!c.args.length) throw new Fail('name a path');
    const p = c.args[0].replace(/\/+$/, '');
    const k = p.lastIndexOf('/');
    c.say((k < 0 ? '.' : k === 0 ? '/' : p.slice(0, k)) + '\n');
  });
  cmd('realpath readlink', 'realpath paths...', async (c) => { for (const p of c.args.filter((x) => !x.startsWith('-'))) c.say(c.sh.abs(p) + '\n'); });

  // -- reading

  cmd('cat less more', 'cat [-n] [files...] (- or none: what comes in)', async (c) => {
    const { o, rest } = opts(c.args, '');
    let code = 0, n = 0;
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) { code = 1; continue; }
      if (o.n) for (const l of linesOf(f.bytes)) c.say(`${String(++n).padStart(6)}\t${l}\n`);
      else c.say(f.bytes);
    }
    return code;
  });
  function headBytes(b, n) {
    if (n < 0) return b.subarray(0, b.length - tailBytes(b, -n).length);
    let at = 0;
    for (let k = 0; k < n; k++) { const e = b.indexOf(10, at); if (e < 0) return b; at = e + 1; }
    return b.subarray(0, at);
  }
  function tailBytes(b, n) {
    let end = b.length;
    if (end && b[end - 1] === 10) end--;
    let at = end;
    for (let k = 0; k < n; k++) { const e = at > 0 ? b.lastIndexOf(10, at - 1) : -1; if (e < 0) return b; at = e; }
    return b.subarray(at + 1);
  }
  const counted = (args) => args.map((a) => (/^-\d+$/.test(a) ? '-n' + a.slice(1) : a));
  cmd('head', 'head [-n lines | -c bytes] [files...]', async (c) => {
    const { o, rest } = opts(counted(c.args), 'nc', ['lines', 'bytes']);
    const ins = await c.inputs(rest);
    let code = 0;
    ins.forEach((f, k) => {
      if (!f.bytes) { code = 1; return; }
      if (ins.length > 1) c.say(`${k ? '\n' : ''}==> ${f.name} <==\n`);
      const cn = o.c !== undefined ? o.c : o.bytes;
      if (cn !== undefined) { const v = Number(cn); c.say(v < 0 ? f.bytes.subarray(0, Math.max(0, f.bytes.length + v)) : f.bytes.subarray(0, v)); return; }
      c.say(headBytes(f.bytes, Number(o.n !== undefined ? o.n : o.lines !== undefined ? o.lines : 10)));
    });
    return code;
  });
  cmd('tail', 'tail [-n lines | -n +from | -c bytes] [files...]', async (c) => {
    const { o, rest } = opts(counted(c.args), 'nc', ['lines', 'bytes']);
    const ins = await c.inputs(rest);
    let code = 0;
    ins.forEach((f, k) => {
      if (!f.bytes) { code = 1; return; }
      if (ins.length > 1) c.say(`${k ? '\n' : ''}==> ${f.name} <==\n`);
      const cn = o.c !== undefined ? o.c : o.bytes;
      if (cn !== undefined) { const s = String(cn); c.say(s.startsWith('+') ? f.bytes.subarray(Number(s.slice(1)) - 1) : f.bytes.subarray(Math.max(0, f.bytes.length - Number(s)))); return; }
      const s = String(o.n !== undefined ? o.n : o.lines !== undefined ? o.lines : 10);
      c.say(s.startsWith('+') ? f.bytes.subarray(headBytes(f.bytes, Math.max(0, Number(s.slice(1)) - 1)).length) : tailBytes(f.bytes, Number(s)));
    });
    return code;
  });
  cmd('wc', 'wc [-l] [-w] [-c] [-m] [files...]', async (c) => {
    const { o, rest } = opts(c.args, '');
    const all = !(o.l || o.w || o.c || o.m);
    const rows = [];
    const T = [0, 0, 0];
    let code = 0;
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) { code = 1; continue; }
      let l = 0;
      for (let at = f.bytes.indexOf(10); at >= 0; at = f.bytes.indexOf(10, at + 1)) l++;
      const t = o.w || o.m || all ? str(f.bytes) : '';
      const w = o.w || all ? (t.match(/\S+/g) || []).length : 0;
      const n = o.m ? Array.from(t).length : f.bytes.length;
      rows.push([l, w, n, f.name === '-' ? '' : f.name]);
      T[0] += l; T[1] += w; T[2] += n;
    }
    if (rows.length > 1) rows.push([T[0], T[1], T[2], 'total']);
    for (const r of rows) {
      const cols = [];
      if (all || o.l) cols.push(r[0]);
      if (all || o.w) cols.push(r[1]);
      if (all || o.c || o.m) cols.push(r[2]);
      const pad = rows.length > 1 || cols.length > 1 ? 7 : 0;
      c.say(cols.map((x) => String(x).padStart(pad)).join(' ') + (r[3] ? ' ' + r[3] : '') + '\n');
    }
    return code;
  });
  cmd('nl', 'nl [files...]: lines numbered (empty ones left as they are)', async (c) => {
    let n = 0;
    for (const f of await c.inputs(c.args)) if (f.bytes) for (const l of linesOf(f.bytes)) c.say(l.trim() ? `${String(++n).padStart(6)}\t${l}\n` : `${l}\n`);
  });
  cmd('tac', 'tac [files...]: lines, last first', async (c) => {
    for (const f of await c.inputs(c.args)) if (f.bytes) c.say(joinLines(linesOf(f.bytes).reverse()));
  });
  cmd('rev', 'rev [files...]: each line backwards', async (c) => {
    for (const f of await c.inputs(c.args)) if (f.bytes) c.say(joinLines(linesOf(f.bytes).map((l) => Array.from(l).reverse().join(''))));
  });
  cmd('strings', 'strings [-n length] [file]: runs of readable characters', async (c) => {
    const { o, rest } = opts(c.args, 'n');
    const n = Number(o.n || 4);
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) continue;
      let run = '';
      for (let i = 0; i <= f.bytes.length; i++) {
        const x = i < f.bytes.length ? f.bytes[i] : 0;
        if ((x >= 32 && x < 127) || x === 9) { run += String.fromCharCode(x); continue; }
        if (run.length >= n) c.say(run + '\n');
        run = '';
        if (i % 65536 === 0) c.sh.tick();
      }
    }
  });
  cmd('xxd hexdump od', 'xxd [-l length] [-s skip] [-p] [file], hexdump -C [-n length] [-s skip] [file]: bytes in hex', async (c) => {
    const { o, rest } = opts(c.args, 'lsn');
    const [f] = await c.inputs(rest.slice(0, 1));
    if (!f.bytes) return 1;
    const skip = Number(o.s || 0);
    const len = o.l !== undefined ? Number(o.l) : o.n !== undefined ? Number(o.n) : Infinity;
    const b = f.bytes.subarray(skip, Math.min(f.bytes.length, skip + len));
    if (o.p) { c.say((hex(b).match(/.{1,60}/g) || []).join('\n') + '\n'); return 0; }
    const asc = (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.');
    const lines = [];
    for (let i = 0; i < b.length; i += 16) {
      const row = b.subarray(i, i + 16);
      if (c.name === 'xxd') {
        let h = '';
        for (let k = 0; k < 16; k += 2) h += (k < row.length ? hex(row.subarray(k, k + 2)) : '').padEnd(4) + ' ';
        lines.push(`${(skip + i).toString(16).padStart(8, '0')}: ${h} ${Array.from(row, asc).join('')}`);
      } else {
        const h = Array.from(row, (x) => x.toString(16).padStart(2, '0'));
        const left = h.slice(0, 8).join(' '), right = h.slice(8).join(' ');
        lines.push(`${(skip + i).toString(16).padStart(8, '0')}  ${left.padEnd(23)}  ${right.padEnd(23)}  |${Array.from(row, asc).join('')}|`);
      }
      if (i % 65536 === 0) c.sh.tick();
    }
    if (c.name !== 'xxd') lines.push((skip + b.length).toString(16).padStart(8, '0'));
    c.say(joinLines(lines));
  });
  cmd('cmp', 'cmp file1 file2: where they first differ', async (c) => {
    const { rest } = opts(c.args, '');
    if (rest.length < 2) throw new Fail('name two files');
    const [a, b] = [await c.sh.readFile(rest[0]), await c.sh.readFile(rest[1])];
    const n = Math.min(a.length, b.length);
    let line = 1;
    for (let i = 0; i < n; i++) {
      if (a[i] !== b[i]) { c.say(`${rest[0]} ${rest[1]} differ: byte ${i + 1}, line ${line}\n`); return 1; }
      if (a[i] === 10) line++;
    }
    if (a.length !== b.length) { c.err.write(`cmp: EOF on ${a.length < b.length ? rest[0] : rest[1]} after byte ${n}\n`); return 1; }
    return 0;
  });
  /* The lines two files share, in order (common start and end first; then the longest common run, as diff finds it). */
  function diffOps(a, b) {
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let ea = a.length, eb = b.length;
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    const A = a.slice(s, ea), B = b.slice(s, eb);
    if (A.length * B.length > 9000000) throw new Fail('too different to compare here (too many lines)');
    const n = A.length, m = B.length;
    const L = new Uint32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * (m + 1) + j] = A[i] === B[j] ? L[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(L[(i + 1) * (m + 1) + j], L[i * (m + 1) + j + 1]);
    const ops = [];
    for (let k = 0; k < s; k++) ops.push(['=', k, k]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && A[i] === B[j]) { ops.push(['=', s + i, s + j]); i++; j++; }
      else if (i < n && (j >= m || L[(i + 1) * (m + 1) + j] >= L[i * (m + 1) + j + 1])) { ops.push(['-', s + i, s + j]); i++; }
      else { ops.push(['+', s + i, s + j]); j++; }
    }
    for (let k = 0; k < a.length - ea; k++) ops.push(['=', ea + k, eb + k]);
    return ops;
  }
  cmd('diff', 'diff [-u] [-U lines] [-q] file1 file2', async (c) => {
    const { o, rest } = opts(c.args, 'U');
    if (rest.length < 2) throw new Fail('name two files');
    const a = linesOf(rest[0] === '-' ? c.input.rest() : await c.sh.readFile(rest[0]));
    const b = linesOf(rest[1] === '-' ? c.input.rest() : await c.sh.readFile(rest[1]));
    const ops = diffOps(a, b);
    if (!ops.some((x) => x[0] !== '=')) return 0;
    if (o.q) { c.say(`Files ${rest[0]} and ${rest[1]} differ\n`); return 1; }
    if (o.u || o.U !== undefined) {
      const ctx = o.U !== undefined ? Number(o.U) : 3;
      c.say(`--- ${rest[0]}\n+++ ${rest[1]}\n`);
      for (let k = 0; k < ops.length;) {
        if (ops[k][0] === '=') { k++; continue; }
        let start = Math.max(0, k - ctx), end = k;
        for (;;) {
          while (end < ops.length && ops[end][0] !== '=') end++;
          let e2 = end;
          while (e2 < ops.length && ops[e2][0] === '=' && e2 - end < 2 * ctx) e2++;
          if (e2 < ops.length && ops[e2][0] !== '=') { end = e2; continue; }
          end = Math.min(ops.length, end + ctx);
          break;
        }
        const hunk = ops.slice(start, end);
        const aStart = hunk[0][1], bStart = hunk[0][2];
        const aCount = hunk.filter((x) => x[0] !== '+').length, bCount = hunk.filter((x) => x[0] !== '-').length;
        c.say(`@@ -${aStart + (aCount ? 1 : 0)},${aCount} +${bStart + (bCount ? 1 : 0)},${bCount} @@\n`);
        for (const x of hunk) c.say(x[0] === '=' ? ` ${a[x[1]]}\n` : x[0] === '-' ? `-${a[x[1]]}\n` : `+${b[x[2]]}\n`);
        k = end;
      }
      return 1;
    }
    for (let k = 0; k < ops.length;) {
      if (ops[k][0] === '=') { k++; continue; }
      let e = k;
      while (e < ops.length && ops[e][0] !== '=') e++;
      const del = ops.slice(k, e).filter((x) => x[0] === '-'), add = ops.slice(k, e).filter((x) => x[0] === '+');
      const ra = del.length ? (del.length > 1 ? `${del[0][1] + 1},${del[del.length - 1][1] + 1}` : `${del[0][1] + 1}`) : `${ops[k][1]}`;
      const rb = add.length ? (add.length > 1 ? `${add[0][2] + 1},${add[add.length - 1][2] + 1}` : `${add[0][2] + 1}`) : `${ops[k][2]}`;
      c.say(`${ra}${del.length && add.length ? 'c' : del.length ? 'd' : 'a'}${rb}\n`);
      for (const x of del) c.say(`< ${a[x[1]]}\n`);
      if (del.length && add.length) c.say('---\n');
      for (const x of add) c.say(`> ${b[x[2]]}\n`);
      k = e;
    }
    return 1;
  });

  // -- text

  cmd('grep egrep fgrep', 'grep [-i] [-v] [-n] [-c] [-l] [-L] [-r] [-E] [-F] [-w] [-x] [-o] [-h] [-H] [-q] [-s] [-m N] [-A N] [-B N] [-C N] [-e pattern]... pattern [files...]', async (c) => {
    const { o, rest } = opts(c.args, 'eABCm', ['regexp', 'max-count', 'include'], 'e');
    const pats = [].concat(o.e || [], o.regexp ? [o.regexp] : []);
    if (!pats.length) { if (!rest.length) throw new Fail('a pattern is needed'); pats.push(rest.shift()); }
    const mode = c.name === 'egrep' || o.E ? 'E' : c.name === 'fgrep' || o.F ? 'F' : 'B';
    let src = pats.map((p) => (mode === 'F' ? escRe(p) : mode === 'E' ? ere(p) : bre(p))).map((p) => `(?:${p})`).join('|');
    if (o.w) src = `\\b(?:${src})\\b`;
    if (o.x) src = `^(?:${src})$`;
    const re = regex(src, o.i ? 'i' : '', 'grep\'s pattern');
    const reAll = regex(src, o.i ? 'gi' : 'g');
    const after = Number(o.A !== undefined ? o.A : o.C !== undefined ? o.C : 0);
    const before = Number(o.B !== undefined ? o.B : o.C !== undefined ? o.C : 0);
    const most = o.m !== undefined ? Number(o.m) : o['max-count'] !== undefined ? Number(o['max-count']) : Infinity;
    const recursive = o.r || o.R;
    let names = rest.length ? rest : recursive ? ['.'] : [];
    const include = o.include ? globRegex(o.include, false) : null;
    if (recursive) {
      const all = [];
      for (const n of names) {
        const a = c.sh.abs(n);
        const st = await c.sh.stat(a);
        if (!st) { if (!o.s) c.warn(`${n}: no such file or folder`); continue; }
        if (!st.dir) { all.push(n); continue; }
        const walk = async (d, shown) => {
          for (const e of (await c.sh.entries(d)).sort(byName)) {
            c.sh.tick();
            const s = `${shown.replace(/\/+$/, '')}/${e.name}`;
            if (e.dir) await walk(join(d, e.name), s);
            else if (!include || include.test(e.name)) all.push(s);
          }
        };
        await walk(a, n);
      }
      names = all;
    }
    const many = (names.length > 1 || recursive) && !o.h;
    const showName = o.H || many;
    let found = false, failed = false;
    const ins = names.length ? names : ['-'];
    for (const name of ins) {
      let b;
      if (name === '-') b = c.input.rest();
      else {
        try {
          const a = c.sh.abs(name);
          const st = await c.sh.stat(a);
          if (st && st.dir) { if (!o.s) c.warn(`${name}: a folder (grep -r looks inside)`); failed = true; continue; }
          b = await c.sh.readFile(name);
        } catch (e) { if (!(e instanceof Fail)) throw e; if (!o.s) c.warn(e.message); failed = true; continue; }
      }
      const shownName = name === '-' ? '(standard input)' : name;
      const binary = b.subarray(0, 8192).indexOf(0) >= 0;
      if (binary && o.I) continue;
      const lines = linesOf(b);
      let count = 0, lastShown = -1;
      const pre = (k, sep) => (showName ? shownName + sep : '') + (o.n ? (k + 1) + sep : '');
      let pendingAfter = 0;
      for (let k = 0; k < lines.length && count < most; k++) {
        if (k % 5000 === 0) c.sh.tick();
        const hit = re.test(lines[k]) !== !!o.v;
        if (!hit) {
          if (pendingAfter > 0 && !(o.c || o.l || o.L || o.q || binary)) { c.say(pre(k, '-') + lines[k] + '\n'); lastShown = k; pendingAfter--; }
          continue;
        }
        count++;
        found = true;
        if (o.q) return 0;
        if (o.c || o.l || o.L || binary) continue;
        if (before || after) {
          const from = Math.max(lastShown + 1, k - before);
          if (lastShown >= 0 && from > lastShown + 1) c.say('--\n');
          for (let j = from; j < k; j++) c.say(pre(j, '-') + lines[j] + '\n');
        }
        if (o.o && !o.v) { reAll.lastIndex = 0; for (const m of lines[k].matchAll(reAll)) if (m[0]) c.say(pre(k, ':') + m[0] + '\n'); }
        else c.say(pre(k, ':') + lines[k] + '\n');
        lastShown = k;
        pendingAfter = after;
      }
      if (o.c) c.say((showName ? shownName + ':' : '') + count + '\n');
      else if (o.l && count) c.say(shownName + '\n');
      else if (o.L && !count) c.say(shownName + '\n');
      else if (binary && count && !o.c) c.say(`Binary file ${shownName} matches\n`);
    }
    if (o.L) return found ? 0 : 1;
    return found ? 0 : failed ? 2 : 1;
  });
  function parseList(list) {
    return String(list).split(',').map((p) => {
      const m = /^(\d*)(-?)(\d*)$/.exec(p.trim());
      if (!m || (!m[1] && !m[3])) throw new Fail(`${p}: like 1,3-5,7-`);
      const a = m[1] ? Number(m[1]) : 1;
      const b = m[2] ? (m[3] ? Number(m[3]) : Infinity) : a;
      return [a, b];
    });
  }
  cmd('cut', 'cut [-d char] [-f list | -c list | -b list] [-s] [files...]: lists like 1,3-5,7-', async (c) => {
    const { o, rest } = opts(c.args, 'dfcb', ['delimiter', 'fields', 'characters', 'bytes']);
    const fieldList = o.f || o.fields, list = fieldList || o.c || o.characters || o.b || o.bytes;
    if (!list) throw new Fail('say which: -f fields, -c characters or -b bytes');
    const ranges = parseList(list);
    const want = (k) => ranges.some(([a, b]) => k >= a && k <= b);
    const d = o.d !== undefined ? o.d : o.delimiter !== undefined ? o.delimiter : '\t';
    let code = 0;
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) { code = 1; continue; }
      const out = [];
      for (const l of linesOf(f.bytes)) {
        if (fieldList) {
          if (!l.includes(d)) { if (!o.s) out.push(l); continue; }
          out.push(l.split(d).filter((_, k) => want(k + 1)).join(d));
        } else out.push(Array.from(l).filter((_, k) => want(k + 1)).join(''));
      }
      c.say(joinLines(out));
    }
    return code;
  });
  function trSet(s) {
    s = unescape(s).text;
    const out = [];
    for (let i = 0; i < s.length; i++) {
      const m = /^\[:(\w+):\]/.exec(s.slice(i));
      if (m) {
        const cls = { upper: 'A-Z', lower: 'a-z', digit: '0-9', alpha: 'a-zA-Z', alnum: 'a-zA-Z0-9', space: ' \t\n\r\f\v', blank: ' \t', punct: '!-/:-@[-`{-~' }[m[1]];
        if (cls === undefined) throw new Fail(`${m[0]}: not a class tr knows`);
        out.push(...trSet(cls));
        i += m[0].length - 1;
        continue;
      }
      if (s[i + 1] === '-' && i + 2 < s.length) {
        const a = s.charCodeAt(i), b = s.charCodeAt(i + 2);
        if (b < a) throw new Fail(`${s[i]}-${s[i + 2]}: a range backwards`);
        for (let x = a; x <= b; x++) out.push(String.fromCharCode(x));
        i += 2;
        continue;
      }
      out.push(s[i]);
    }
    return out;
  }
  cmd('tr', 'tr [-d] [-s] [-c] set1 [set2]: a-z, [:upper:] and the like', async (c) => {
    const { o, rest } = opts(c.args, '');
    if (!rest.length) throw new Fail('a set of characters is needed');
    const a = trSet(rest[0]), b = rest[1] !== undefined ? trSet(rest[1]) : null;
    const inA = (ch) => (o.c || o.C ? !a.includes(ch) : a.includes(ch));
    let out = '', prev = null;
    for (const ch of str(c.input.rest())) {
      let r = ch;
      if (o.d) { if (inA(ch)) continue; }
      else if (b && inA(ch)) { const k = o.c || o.C ? b.length - 1 : a.indexOf(ch); r = b[Math.min(k, b.length - 1)]; }
      if (o.s && r === prev && (b ? b.includes(r) : inA(r))) continue;
      out += r;
      prev = r;
    }
    c.say(out);
  });
  cmd('sort', 'sort [-r] [-n] [-h] [-u] [-f] [-k field[,field]] [-t char] [-o file] [files...]', async (c) => {
    const { o, rest } = opts(c.args, 'kto', ['key', 'field-separator', 'output']);
    let lines = [];
    let code = 0;
    for (const f of await c.inputs(rest)) { if (!f.bytes) { code = 2; continue; } lines.push(...linesOf(f.bytes)); }
    const sep = o.t !== undefined ? o.t : o['field-separator'];
    const keySpec = o.k || o.key;
    let key = null, keyNum = false;
    if (keySpec) {
      const m = /^(\d+)(?:\.\d+)?([a-zA-Z]*)(?:,(\d+)(?:\.\d+)?[a-zA-Z]*)?$/.exec(keySpec);
      if (!m) throw new Fail(`-k ${keySpec}: like -k 2 or -k 2,2n`);
      key = { from: Number(m[1]), to: m[3] ? Number(m[3]) : null };
      keyNum = m[2].includes('n') || m[2].includes('g');
    }
    const keyOf = (l) => {
      if (!key) return l;
      const fs = sep !== undefined ? l.split(sep) : l.trim().split(/\s+/);
      return fs.slice(key.from - 1, key.to ? key.to : undefined).join(sep !== undefined ? sep : ' ');
    };
    const num = (s) => { const m = /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(s); return m ? parseFloat(m[0]) : 0; };
    const human = (s) => { const m = /^\s*([-+]?\d*\.?\d+)\s*([KMGTP]?)/i.exec(s); return m ? parseFloat(m[1]) * Math.pow(1024, ' KMGTP'.indexOf((m[2] || ' ').toUpperCase())) : 0; };
    const cmp = (x0, y0) => {
      let x = keyOf(x0), y = keyOf(y0), r;
      if (o.n || o.g || keyNum) r = num(x) - num(y);
      else if (o.h) r = human(x) - human(y);
      else { if (o.f) { x = x.toLowerCase(); y = y.toLowerCase(); } r = x < y ? -1 : x > y ? 1 : 0; }
      return o.r ? -r : r;
    };
    const full = (x, y) => cmp(x, y) || (o.s || o.u ? 0 : (o.r ? -1 : 1) * (x < y ? -1 : x > y ? 1 : 0));
    lines.sort(full);
    if (o.u) lines = lines.filter((l, k) => k === 0 || cmp(lines[k - 1], l) !== 0);
    const text = joinLines(lines);
    const outFile = o.o || o.output;
    if (outFile) await c.sh.writeFile(c.sh.abs(outFile), utf8(text));
    else c.say(text);
    return code;
  });
  cmd('uniq', 'uniq [-c] [-d] [-u] [-i] [file]', async (c) => {
    const { o, rest } = opts(c.args, '');
    const [f] = await c.inputs(rest.slice(0, 1));
    if (!f.bytes) return 1;
    const lines = linesOf(f.bytes);
    const same = (a, b) => (o.i ? a.toLowerCase() === b.toLowerCase() : a === b);
    const out = [];
    for (let i = 0; i < lines.length;) {
      let j = i + 1;
      while (j < lines.length && same(lines[j], lines[i])) j++;
      const n = j - i;
      if ((!o.d || n > 1) && (!o.u || n === 1)) out.push(o.c ? `${String(n).padStart(7)} ${lines[i]}` : lines[i]);
      i = j;
    }
    c.say(joinLines(out));
  });
  cmd('paste', 'paste [-d chars] [-s] files...: lines side by side', async (c) => {
    const { o, rest } = opts(c.args, 'd');
    const d = unescape(o.d !== undefined ? o.d : '\t').text || '\t';
    const all = [];
    for (const f of await c.inputs(rest)) all.push(f.bytes ? linesOf(f.bytes) : []);
    if (o.s) { for (const l of all) c.say(l.map((x, k) => (k ? d[(k - 1) % d.length] : '') + x).join('') + '\n'); return 0; }
    const n = Math.max(0, ...all.map((l) => l.length));
    for (let k = 0; k < n; k++) c.say(all.map((l, j) => (j ? d[(j - 1) % d.length] : '') + (l[k] === undefined ? '' : l[k])).join('') + '\n');
  });
  cmd('column', 'column -t [-s separators] [files...]: a table, its columns lined up', async (c) => {
    const { o, rest } = opts(c.args, 's');
    const rows = [];
    for (const f of await c.inputs(rest)) if (f.bytes) for (const l of linesOf(f.bytes)) rows.push(o.s ? l.split(new RegExp('[' + escRe(o.s) + ']+')) : l.trim().split(/\s+/));
    if (!o.t) { c.say(joinLines(rows.map((r) => r.join(' ')))); return 0; }
    const w = [];
    for (const r of rows) r.forEach((x, k) => { w[k] = Math.max(w[k] || 0, Array.from(x).length); });
    c.say(joinLines(rows.map((r) => r.map((x, k) => (k < r.length - 1 ? x.padEnd(w[k]) : x)).join('  '))));
  });
  cmd('tee', 'tee [-a] files...: what comes in, out and into each file', async (c) => {
    const { o, rest } = opts(c.args, '');
    const b = c.input.rest();
    c.say(b);
    for (const f of rest) if (f !== '/dev/null') await c.sh.writeFile(c.sh.abs(f), b, !!o.a);
  });
  function splitArgs(text) {
    const out = [];
    const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
    let m;
    while ((m = re.exec(text))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2] !== undefined ? m[2] : m[3]);
    return out;
  }
  cmd('xargs', 'xargs [-n count] [-I replace] [-0] [-d delimiter] [command [arguments...]]', async (c) => {
    const a = c.args;
    let i = 0, n = 0, rep = null, nul = false, delim = null;
    while (i < a.length && a[i].startsWith('-')) {
      const f = a[i++];
      if (f === '-n') n = Number(a[i++]);
      else if (/^-n\d+$/.test(f)) n = Number(f.slice(2));
      else if (f === '-I' || f === '-i') rep = f === '-i' ? '{}' : a[i++];
      else if (f.startsWith('-I')) rep = f.slice(2);
      else if (f === '-0' || f === '--null') nul = true;
      else if (f === '-d') delim = a[i++];
      else if (['-r', '--no-run-if-empty', '-t'].includes(f)) continue;
      else throw new Fail(`${f}: not something this xargs knows`);
    }
    const base = a.slice(i).length ? a.slice(i) : ['echo'];
    const text = str(c.input.rest());
    let items = nul ? text.split('\0') : delim !== null ? text.split(unescape(delim).text) : rep ? text.split('\n') : splitArgs(text);
    items = items.filter((x) => x !== '');
    if (!items.length) return 0;
    let code = 0;
    const one = async (args) => { const r = await c.run(args); if (r) code = r === 127 ? 127 : 123; };
    if (rep) { for (const it of items) await one(base.map((x) => x.split(rep).join(it))); }
    else if (n > 0) { for (let k = 0; k < items.length; k += n) await one(base.concat(items.slice(k, k + n))); }
    else await one(base.concat(items));
    return code;
  });

  // -- sed

  function sedParse(script, extended) {
    const cmds = [];
    let i = 0;
    const s = script;
    const ws = () => { while (i < s.length && /[ \t]/.test(s[i])) i++; };
    const toRe = (src, flags) => regex(extended ? ere(src) : bre(src), flags, 'sed\'s pattern');
    const delimited = (d) => {
      let out = '';
      while (i < s.length && s[i] !== d) {
        if (s[i] === '\\' && s[i + 1] === d) { out += d; i += 2; continue; }
        if (s[i] === '\\' && s[i + 1] === 'n') { out += '\\n'; i += 2; continue; }
        if (s[i] === '\\') { out += s[i] + (s[i + 1] || ''); i += 2; continue; }
        out += s[i++];
      }
      if (s[i] !== d) throw new Fail(`a ${d} is missing in the script`);
      i++;
      return out;
    };
    const addr = () => {
      ws();
      if (/\d/.test(s[i] || '')) { const m = /^\d+/.exec(s.slice(i)); i += m[0].length; return { n: Number(m[0]) }; }
      if (s[i] === '$') { i++; return { last: true }; }
      if (s[i] === '/' || s[i] === '\\') {
        const d = s[i] === '\\' ? s[++i] : '/';
        i++;
        const src = delimited(d);
        let flags = '';
        if (s[i] === 'I') { flags = 'i'; i++; }
        return { re: toRe(src, flags) };
      }
      return null;
    };
    while (i < s.length) {
      while (i < s.length && /[\s;]/.test(s[i])) i++;
      if (i >= s.length) break;
      const a1 = addr();
      let a2 = null;
      if (a1 && s[i] === ',') { i++; a2 = addr(); if (!a2) throw new Fail('an address is missing after ,'); }
      ws();
      let neg = false;
      if (s[i] === '!') { neg = true; i++; ws(); }
      const ch = s[i++];
      const c = { a1, a2, neg, ch, on: false };
      if (ch === 's') {
        const d = s[i++];
        const src = delimited(d), rep = delimited(d);
        let flags = '', nth = 0, print = false;
        while (i < s.length && /[gIipe0-9w]/.test(s[i])) {
          const f = s[i++];
          if (f === 'g') flags += 'g';
          else if (f === 'i' || f === 'I') flags += 'i';
          else if (f === 'p') print = true;
          else if (/\d/.test(f)) nth = nth * 10 + Number(f);
        }
        c.re = toRe(src, flags.includes('i') ? 'gi' : 'g');
        c.global = flags.includes('g');
        c.nth = nth || 1;
        c.print = print;
        c.rep = rep;
      } else if (ch === 'y') {
        const d = s[i++];
        const from = unescape(delimited(d)).text, to = unescape(delimited(d)).text;
        if (Array.from(from).length !== Array.from(to).length) throw new Fail('y needs two sets of the same length');
        c.from = Array.from(from);
        c.to = Array.from(to);
      } else if ('aic'.includes(ch)) {
        ws();
        if (s[i] === '\\') { i++; if (s[i] === '\n') i++; }
        let t = '';
        while (i < s.length && s[i] !== '\n') { if (s[i] === '\\' && i + 1 < s.length) { t += s[i + 1] === 'n' ? '\n' : s[i + 1]; i += 2; continue; } t += s[i++]; }
        c.text = t;
      } else if (!'dpqQ=nN'.includes(ch || '')) {
        throw new Fail(`${ch === undefined ? 'a command' : ch} isn't a sed command this shell knows (s, y, d, p, q, =, a, i, c)`);
      }
      cmds.push(c);
    }
    return cmds;
  }
  function sedReplace(rep, m) {
    let out = '';
    for (let i = 0; i < rep.length; i++) {
      const ch = rep[i];
      if (ch === '\\' && i + 1 < rep.length) {
        const nx = rep[++i];
        if (/\d/.test(nx)) out += m[Number(nx)] || '';
        else if (nx === 'n') out += '\n';
        else if (nx === 't') out += '\t';
        else out += nx;
        continue;
      }
      out += ch === '&' ? m[0] : ch;
    }
    return out;
  }
  function sedRun(cmds, lines, quiet) {
    const out = [];
    let quit = false;
    for (let k = 0; k < lines.length && !quit; k++) {
      let pat = lines[k];
      const lastLine = k === lines.length - 1;
      const appended = [];
      let deleted = false;
      const hits = (a) => (a.n !== undefined ? a.n === k + 1 : a.last ? lastLine : a.re.test(pat));
      for (const c of cmds) {
        let on;
        if (!c.a1) on = true;
        else if (!c.a2) { if (c.a1.re) c.a1.re.lastIndex = 0; on = hits(c.a1); }
        else if (c.on) { if (c.a2.re) c.a2.re.lastIndex = 0; on = true; if (c.a2.n !== undefined ? k + 1 >= c.a2.n : hits(c.a2)) c.on = false; }
        else { if (c.a1.re) c.a1.re.lastIndex = 0; on = hits(c.a1); if (on) c.on = !(c.a2.n !== undefined && c.a2.n <= k + 1); }
        if (c.neg) on = !on;
        if (!on) continue;
        if (c.ch === 's') {
          let n = 0, done = false;
          c.re.lastIndex = 0;
          pat = pat.replace(c.re, (...m) => {
            n++;
            if (done || (!c.global && n !== c.nth) || (c.global && n < c.nth)) return m[0];
            if (!c.global) done = true;
            return sedReplace(c.rep, m);
          });
          if (c.print && n >= c.nth) out.push(pat);
        } else if (c.ch === 'y') pat = Array.from(pat, (ch) => { const j = c.from.indexOf(ch); return j >= 0 ? c.to[j] : ch; }).join('');
        else if (c.ch === 'd') { deleted = true; break; }
        else if (c.ch === 'p') out.push(pat);
        else if (c.ch === '=') out.push(String(k + 1));
        else if (c.ch === 'a') appended.push(c.text);
        else if (c.ch === 'i') out.push(c.text);
        else if (c.ch === 'c') { out.push(c.text); deleted = true; break; }
        else if (c.ch === 'q') { quit = true; break; }
        else if (c.ch === 'Q') { quit = true; deleted = true; break; }
      }
      if (!deleted && !quiet) out.push(pat);
      out.push(...appended);
    }
    return joinLines(out);
  }
  cmd('sed', "sed [-n] [-E] [-i] [-e script]... [script] [files...]: s/pattern/text/[g i p N], y/abc/xyz/, d, p, q, =, a text, i text, c text; at a line, $, /pattern/, or a range", async (c) => {
    const { o, rest } = opts(c.args, 'e', ['expression'], 'e');
    const scripts = [].concat(o.e || [], o.expression ? [o.expression] : []);
    if (!scripts.length) { if (!rest.length) throw new Fail('a script is needed'); scripts.push(rest.shift()); }
    const prog = sedParse(scripts.join('\n'), !!(o.E || o.r));
    if (o.i) {
      if (!rest.length) throw new Fail('-i needs files');
      for (const name of rest) {
        const a = c.sh.abs(name);
        c.sh.mayWrite(a);
        const text = sedRun(sedParse(scripts.join('\n'), !!(o.E || o.r)), linesOf(await c.sh.readFile(name)), !!o.n);
        await c.sh.writeFile(a, utf8(text));
      }
      return 0;
    }
    const lines = [];
    let code = 0;
    for (const f of await c.inputs(rest)) { if (!f.bytes) { code = 2; continue; } lines.push(...linesOf(f.bytes)); }
    c.say(sedRun(prog, lines, !!o.n));
    return code;
  });

  // -- awk: its patterns and actions, fields and arrays, print and printf, and its built-in functions

  const AWK_KEYWORDS = new Set(['BEGIN', 'END', 'if', 'else', 'while', 'for', 'do', 'in', 'break', 'continue', 'next', 'exit', 'print', 'printf', 'delete', 'getline', 'function', 'return']);
  const AWK_FUNCS = new Set(['length', 'substr', 'index', 'split', 'sub', 'gsub', 'match', 'sprintf', 'tolower', 'toupper', 'int', 'sqrt', 'exp', 'log', 'sin', 'cos', 'atan2', 'rand', 'srand', 'system']);
  function awkLex(src) {
    const toks = [];
    let i = 0;
    const OPS2 = ['+=', '-=', '*=', '/=', '%=', '^=', '**', '==', '<=', '>=', '!=', '++', '--', '&&', '||', '!~', '>>'];
    const divides = () => {
      const t = toks[toks.length - 1];
      return !!t && (t.k === 'num' || t.k === 'str' || t.k === 'name' || (t.k === 'op' && [')', ']', '$', '++', '--'].includes(t.v)));
    };
    while (i < src.length) {
      const ch = src[i];
      if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
      if (ch === '\\' && src[i + 1] === '\n') { i += 2; continue; }
      if (ch === '\n') { toks.push({ k: 'nl' }); i++; continue; }
      if (ch === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        const m = /^(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?)/.exec(src.slice(i));
        toks.push({ k: 'num', v: Number(m[0]) });
        i += m[0].length;
        continue;
      }
      if (ch === '"') {
        let j = i + 1, s = '';
        while (j < src.length && src[j] !== '"') {
          if (src[j] === '\\') { const r = escapeAt(src, j); s += r.text; j = r.end; continue; }
          s += src[j++];
        }
        if (j >= src.length) throw new Fail('a " is never closed');
        toks.push({ k: 'str', v: s });
        i = j + 1;
        continue;
      }
      if (ch === '/' && !divides()) {
        let j = i + 1, s = '';
        while (j < src.length && src[j] !== '/') {
          if (src[j] === '\\' && src[j + 1] === '/') { s += '/'; j += 2; continue; }
          if (src[j] === '\\') { s += src[j] + (src[j + 1] || ''); j += 2; continue; }
          if (src[j] === '\n') throw new Fail('a /pattern/ is never closed');
          s += src[j++];
        }
        if (j >= src.length) throw new Fail('a /pattern/ is never closed');
        toks.push({ k: 'ere', v: s });
        i = j + 1;
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        const w = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))[0];
        i += w.length;
        if (AWK_KEYWORDS.has(w)) toks.push({ k: 'kw', v: w });
        else if (AWK_FUNCS.has(w)) toks.push({ k: 'fn', v: w });
        else toks.push({ k: 'name', v: w, call: src[i] === '(' });
        continue;
      }
      const two = OPS2.find((o) => src.startsWith(o, i));
      if (two) { toks.push({ k: 'op', v: two === '**' ? '^' : two }); i += 2; continue; }
      if ('{}()[],;+-*/%^!><|?:~$='.includes(ch)) { toks.push({ k: 'op', v: ch }); i++; continue; }
      throw new Fail(`${ch} isn't understood in the program`);
    }
    toks.push({ k: 'end' });
    return toks;
  }
  function awkParse(src) {
    const t = awkLex(src);
    let p = 0;
    const is = (k, v) => t[p].k === k && (v === undefined || t[p].v === v);
    const op = (v) => is('op', v);
    const show = (x) => (x.k === 'end' ? 'the end' : x.k === 'nl' ? 'a new line' : String(x.v));
    const take = (k, v) => { if (!is(k, v)) throw new Fail(`${v || k} was expected near ${show(t[p])}`); return t[p++]; };
    const nls = () => { while (is('nl')) p++; };
    const semis = () => { while (is('nl') || op(';')) p++; };
    const lvalue = (e) => e && (e.t === 'var' || e.t === 'field' || e.t === 'idx');
    function block() { take('op', '{'); const list = []; semis(); while (!op('}') && !is('end')) { list.push(stmt()); semis(); } take('op', '}'); return { t: 'block', list }; }
    function endStmt() {
      if (op(';') || is('nl')) { p++; return; }
      if (op('}') || is('end')) return;
      throw new Fail(`; or a new line was expected near ${show(t[p])}`);
    }
    function body() { nls(); if (op(';')) { p++; return { t: 'block', list: [] }; } return stmt(); }
    function stmt() {
      if (op('{')) return block();
      if (is('kw', 'if')) {
        p++; take('op', '('); const cnd = expr(); take('op', ')');
        const a = body();
        const save = p;
        semis();
        if (is('kw', 'else')) { p++; return { t: 'if', c: cnd, a, b: body() }; }
        p = save;
        return { t: 'if', c: cnd, a, b: null };
      }
      if (is('kw', 'while')) { p++; take('op', '('); const cnd = expr(); take('op', ')'); return { t: 'while', c: cnd, body: body() }; }
      if (is('kw', 'do')) {
        p++;
        const b = body();
        semis();
        take('kw', 'while'); take('op', '('); const cnd = expr(); take('op', ')');
        endStmt();
        return { t: 'do', c: cnd, body: b };
      }
      if (is('kw', 'for')) {
        p++; take('op', '(');
        if (is('name') && t[p + 1].k === 'kw' && t[p + 1].v === 'in' && t[p + 2].k === 'name' && t[p + 3].k === 'op' && t[p + 3].v === ')') {
          const v = t[p].v, arr = t[p + 2].v;
          p += 4;
          return { t: 'forin', v, arr, body: body() };
        }
        const init = op(';') ? null : simple(); take('op', ';'); nls();
        const cnd = op(';') ? null : expr(); take('op', ';'); nls();
        const step = op(')') ? null : simple(); take('op', ')');
        return { t: 'for', init, c: cnd, step, body: body() };
      }
      if (op(';')) { p++; return { t: 'block', list: [] }; }
      const s = simple();
      endStmt();
      return s;
    }
    function simple() {
      if (is('kw', 'print') || is('kw', 'printf')) {
        const kind = t[p++].v;
        let args = [];
        if (op('(')) {                                   // print (a, b) > "file", or a group that starts a longer one
          const save = p;
          p++;
          const list = exprList(false);
          if (op(')')) {
            p++;
            if (op(';') || is('nl') || op('}') || is('end') || op('>') || op('>>') || op('|')) args = list;
            else p = save;
          } else p = save;
        }
        if (!args.length && !(op(';') || is('nl') || op('}') || is('end') || op('>') || op('>>') || op('|'))) args = exprList(true);
        let to = null, mode = null;
        if (op('>') || op('>>') || op('|')) { mode = t[p++].v; to = cat(true); }
        if (mode === '|') throw new Fail("print | command isn't part of this awk");
        return { t: kind, args, to, mode };
      }
      if (is('kw', 'next')) { p++; return { t: 'next' }; }
      if (is('kw', 'exit')) { p++; const e = op(';') || is('nl') || op('}') || is('end') ? null : expr(); return { t: 'exit', e }; }
      if (is('kw', 'break')) { p++; return { t: 'break' }; }
      if (is('kw', 'continue')) { p++; return { t: 'continue' }; }
      if (is('kw', 'delete')) {
        p++;
        const name = take('name').v;
        let idx = null;
        if (op('[')) { p++; idx = exprList(false); take('op', ']'); }
        return { t: 'delete', name, idx };
      }
      if (is('kw', 'getline') || is('kw', 'function') || is('kw', 'return')) throw new Fail(`${t[p].v} isn't part of this awk`);
      return { t: 'expr', e: expr() };
    }
    function exprList(noGt) { const l = [expr(noGt)]; while (op(',')) { p++; nls(); l.push(expr(noGt)); } return l; }
    function expr(noGt) {
      const left = ternary(noGt);
      if (lvalue(left) && is('op') && ['=', '+=', '-=', '*=', '/=', '%=', '^='].includes(t[p].v)) {
        const o = t[p++].v;
        nls();
        return { t: 'assign', o, l: left, r: expr(noGt) };
      }
      return left;
    }
    function ternary(noGt) {
      const cnd = or(noGt);
      if (!op('?')) return cnd;
      p++; nls();
      const a = ternary(noGt);
      nls(); take('op', ':'); nls();
      return { t: 'cond', c: cnd, a, b: ternary(noGt) };
    }
    function or(noGt) { let a = and(noGt); while (op('||')) { p++; nls(); a = { t: 'or', a, b: and(noGt) }; } return a; }
    function and(noGt) { let a = inExpr(noGt); while (op('&&')) { p++; nls(); a = { t: 'and', a, b: inExpr(noGt) }; } return a; }
    function inExpr(noGt) { let a = match(noGt); while (is('kw', 'in')) { p++; a = { t: 'in', k: [a], arr: take('name').v }; } return a; }
    function match(noGt) {
      let a = rel(noGt);
      while (op('~') || op('!~')) { const o = t[p++].v; a = { t: 'match', a, re: rel(noGt), neg: o === '!~' }; }
      return a;
    }
    function rel(noGt) {
      const a = cat(noGt);
      const ops = noGt ? ['<', '<=', '!=', '==', '>='] : ['<', '<=', '!=', '==', '>=', '>'];
      if (is('op') && ops.includes(t[p].v)) { const o = t[p++].v; return { t: 'cmp', o, a, b: cat(noGt) }; }
      return a;
    }
    function starts() {
      const k = t[p];
      return k.k === 'num' || k.k === 'str' || k.k === 'ere' || k.k === 'name' || k.k === 'fn'
        || (k.k === 'op' && ['$', '(', '++', '--', '!', '-'].includes(k.v) && !(k.v === '-'));
    }
    function cat() { let a = additive(); while (starts()) a = { t: 'cat', a, b: additive() }; return a; }
    function additive() { let a = mult(); while (op('+') || op('-')) { const o = t[p++].v; a = { t: 'bin', o, a, b: mult() }; } return a; }
    function mult() { let a = unary(); while (op('*') || op('/') || op('%')) { const o = t[p++].v; a = { t: 'bin', o, a, b: unary() }; } return a; }
    function unary() {
      if (op('!')) { p++; return { t: 'not', a: unary() }; }
      if (op('-')) { p++; return { t: 'neg', a: unary() }; }
      if (op('+')) { p++; return { t: 'num1', a: unary() }; }
      return power();
    }
    function power() { const a = post(); if (op('^')) { p++; return { t: 'bin', o: '^', a, b: unary() }; } return a; }
    function post() {
      if (op('++') || op('--')) { const o = t[p++].v; return { t: 'pre', o, l: post() }; }
      const a = primary();
      if ((op('++') || op('--')) && lvalue(a)) { const o = t[p++].v; return { t: 'post', o, l: a }; }
      return a;
    }
    function field() {
      if (is('num')) return { t: 'num', v: t[p++].v };
      if (is('name')) return primary();
      if (op('(')) { p++; const e = expr(); take('op', ')'); return e; }
      if (op('-')) { p++; return { t: 'neg', a: field() }; }
      if (op('++') || op('--')) return post();
      throw new Fail('$ needs a number or a name after it');
    }
    function primary() {
      const k = t[p];
      if (k.k === 'num') { p++; return { t: 'num', v: k.v }; }
      if (k.k === 'str') { p++; return { t: 'str', v: k.v }; }
      if (k.k === 'ere') { p++; return { t: 'ere', v: k.v }; }
      if (op('$')) { p++; return { t: 'field', e: field() }; }
      if (op('(')) {
        p++;
        const e = expr();
        if (op(',')) {
          const list = [e];
          while (op(',')) { p++; list.push(expr()); }
          take('op', ')');
          take('kw', 'in');
          return { t: 'in', k: list, arr: take('name').v };
        }
        take('op', ')');
        return { t: 'group', e };
      }
      if (k.k === 'fn') {
        p++;
        const args = [];
        if (op('(')) {
          p++;
          if (!op(')')) args.push(...exprList(false));
          take('op', ')');
        } else if (k.v !== 'length') throw new Fail(`${k.v} needs its ( )`);
        return { t: 'fn', name: k.v, args };
      }
      if (k.k === 'name') {
        p++;
        if (k.call) throw new Fail(`functions of your own (${k.v}) aren't part of this awk`);
        if (op('[')) { p++; const idx = exprList(false); take('op', ']'); return { t: 'idx', name: k.v, idx }; }
        return { t: 'var', name: k.v };
      }
      throw new Fail(`${show(k)} isn't understood there`);
    }
    const rules = [];
    semis();
    while (!is('end')) {
      const r = { begin: false, end: false, pattern: null, pattern2: null, action: null, on: false };
      if (is('kw', 'BEGIN')) { p++; r.begin = true; }
      else if (is('kw', 'END')) { p++; r.end = true; }
      else if (!op('{')) { r.pattern = expr(); if (op(',')) { p++; nls(); r.pattern2 = expr(); } }
      if (op('{')) r.action = block();
      else if (r.begin || r.end) throw new Fail(`${r.begin ? 'BEGIN' : 'END'} needs { ... }`);
      rules.push(r);
      semis();
    }
    return rules;
  }
  class AwkNext extends Error {}
  class AwkExit extends Error { constructor(code) { super('exit'); this.code = code; } }
  class AwkLoop extends Error { constructor(kind) { super(kind); this.kind = kind; } }
  const NUMLIKE = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/;
  function awkNum(v) {
    if (typeof v === 'number') return v;
    const m = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(String(v === undefined ? '' : v));
    return m ? parseFloat(m[0]) : 0;
  }
  function awkStr(v) {
    if (typeof v === 'number') return Number.isInteger(v) && Math.abs(v) < 1e16 ? String(v) : gfmt(v, 6);
    return v === undefined ? '' : String(v);
  }
  async function awkRun(c, rules, files, pre) {
    const vars = Object.assign({ FS: ' ', OFS: ' ', ORS: '\n', NR: 0, FNR: 0, RSTART: 0, RLENGTH: -1, SUBSEP: '\x1c', FILENAME: '' }, pre);
    const arrays = {};
    const outFiles = new Map();
    let fields = [], record = '';
    const reCache = new Map();
    const re = (src, g) => {
      const key = (g ? 'g' : '') + src;
      if (!reCache.has(key)) reCache.set(key, regex(ere(src), g ? 'g' : '', 'awk\'s pattern'));
      const r = reCache.get(key);
      r.lastIndex = 0;
      return r;
    };
    const split = (s, fs) => {
      if (s === '') return [];
      if (fs === ' ') return s.trim() === '' ? [] : s.trim().split(/[ \t\n]+/);
      if (fs.length === 1 && fs !== '\\') return s.split(fs);
      return s.split(re(fs));
    };
    const setRecord = (s) => { record = s; fields = split(s, awkStr(vars.FS)); };
    const rebuild = () => { record = fields.join(awkStr(vars.OFS)); };
    const arr = (name) => { if (!arrays[name]) arrays[name] = new Map(); return arrays[name]; };
    const getField = (n) => { n = Math.trunc(n); if (n === 0) return record; return n <= fields.length && n > 0 ? fields[n - 1] : ''; };
    const setField = (n, v) => {
      n = Math.trunc(n);
      if (n === 0) { setRecord(awkStr(v)); return; }
      while (fields.length < n) fields.push('');
      fields[n - 1] = awkStr(v);
      rebuild();
    };
    const key = (idx) => idx.map((e) => awkStr(ev(e))).join(awkStr(vars.SUBSEP));
    const get = (e) => {
      if (e.t === 'var') return e.name === 'NF' ? fields.length : vars[e.name] === undefined ? '' : vars[e.name];
      if (e.t === 'field') return getField(awkNum(ev(e.e)));
      const a = arr(e.name), k = key(e.idx);
      if (!a.has(k)) a.set(k, '');
      return a.get(k);
    };
    const set = (e, v) => {
      if (e.t === 'var') {
        if (e.name === 'NF') { const n = Math.max(0, Math.trunc(awkNum(v))); fields.length = n; for (let i = 0; i < n; i++) if (fields[i] === undefined) fields[i] = ''; rebuild(); }
        else vars[e.name] = v;
      } else if (e.t === 'field') setField(awkNum(ev(e.e)), v);
      else arr(e.name).set(key(e.idx), v);
      return v;
    };
    const cmp = (a, b) => {
      const num = (x) => typeof x === 'number' || NUMLIKE.test(String(x));
      if (num(a) && num(b)) { const x = awkNum(a), y = awkNum(b); return x < y ? -1 : x > y ? 1 : 0; }
      const x = awkStr(a), y = awkStr(b);
      return x < y ? -1 : x > y ? 1 : 0;
    };
    const truth = (v) => (typeof v === 'number' ? v !== 0 : v !== '' && !(NUMLIKE.test(v) && Number(v) === 0 && false));
    const reOf = (e) => (e.t === 'ere' ? e.v : awkStr(ev(e)));
    const subst = (e, g) => {
      const target = e.args[2] || { t: 'field', e: { t: 'num', v: 0 } };
      const s = awkStr(get(target));
      const r = re(reOf(e.args[0]), true);
      const rep = awkStr(ev(e.args[1]));
      let n = 0;
      const out = s.replace(r, (m) => {
        if (!g && n) return m;
        n++;
        let t2 = '';
        for (let i = 0; i < rep.length; i++) {
          if (rep[i] === '\\' && rep[i + 1] === '&') { t2 += '&'; i++; } else if (rep[i] === '&') t2 += m; else t2 += rep[i];
        }
        return t2;
      });
      if (n) set(target, out);
      return n;
    };
    function call(e) {
      const a = e.args;
      const s = (k) => awkStr(ev(a[k]));
      const n = (k) => awkNum(ev(a[k]));
      switch (e.name) {
        case 'length': if (!a.length) return Array.from(record).length; if (a[0].t === 'var' && arrays[a[0].name]) return arrays[a[0].name].size; return Array.from(s(0)).length;
        case 'substr': {
          const t2 = Array.from(s(0));
          let m = Math.round(n(1));
          let len = a.length > 2 ? Math.round(n(2)) : Infinity;
          if (m < 1) { len += m - 1; m = 1; }
          return len <= 0 ? '' : t2.slice(m - 1, len === Infinity ? undefined : m - 1 + len).join('');
        }
        case 'index': return s(0).indexOf(s(1)) + 1;
        case 'split': {
          if (!a[1] || a[1].t !== 'var') throw new Fail('split needs an array to put the pieces in');
          const parts = split(s(0), a.length > 2 ? reOf(a[2]) : awkStr(vars.FS));
          const m = new Map();
          parts.forEach((x, k) => m.set(String(k + 1), x));
          arrays[a[1].name] = m;
          return parts.length;
        }
        case 'sub': return subst(e, false);
        case 'gsub': return subst(e, true);
        case 'match': {
          const m = re(reOf(a[1])).exec(s(0));
          vars.RSTART = m ? m.index + 1 : 0;
          vars.RLENGTH = m ? m[0].length : -1;
          return vars.RSTART;
        }
        case 'sprintf': return format(s(0), a.slice(1).map((x) => ev(x)), true).text;
        case 'tolower': return s(0).toLowerCase();
        case 'toupper': return s(0).toUpperCase();
        case 'int': return Math.trunc(n(0));
        case 'sqrt': return Math.sqrt(n(0));
        case 'exp': return Math.exp(n(0));
        case 'log': return Math.log(n(0));
        case 'sin': return Math.sin(n(0));
        case 'cos': return Math.cos(n(0));
        case 'atan2': return Math.atan2(n(0), n(1));
        case 'rand': return Math.random();
        case 'srand': return 0;
        case 'system': throw new Fail("system() isn't part of this awk");
      }
      return '';
    }
    function ev(e) {
      switch (e.t) {
        case 'num': return e.v;
        case 'str': return e.v;
        case 'ere': return re(e.v).test(record) ? 1 : 0;
        case 'group': return ev(e.e);
        case 'var': case 'field': case 'idx': return get(e);
        case 'assign': {
          const r = ev(e.r);
          if (e.o === '=') return set(e.l, r);
          const l = awkNum(get(e.l)), x = awkNum(r);
          const v = e.o === '+=' ? l + x : e.o === '-=' ? l - x : e.o === '*=' ? l * x : e.o === '/=' ? (x ? l / x : (() => { throw new Fail('division by 0'); })()) : e.o === '%=' ? l % x : Math.pow(l, x);
          return set(e.l, v);
        }
        case 'cond': return truth(ev(e.c)) ? ev(e.a) : ev(e.b);
        case 'or': return truth(ev(e.a)) || truth(ev(e.b)) ? 1 : 0;
        case 'and': return truth(ev(e.a)) && truth(ev(e.b)) ? 1 : 0;
        case 'in': return arr(e.arr).has(key(e.k)) ? 1 : 0;
        case 'match': return (re(reOf(e.re)).test(awkStr(ev(e.a))) !== e.neg) ? 1 : 0;
        case 'cmp': {
          const r = cmp(ev(e.a), ev(e.b));
          return ({ '<': r < 0, '<=': r <= 0, '>': r > 0, '>=': r >= 0, '==': r === 0, '!=': r !== 0 }[e.o]) ? 1 : 0;
        }
        case 'cat': return awkStr(ev(e.a)) + awkStr(ev(e.b));
        case 'bin': {
          const x = awkNum(ev(e.a)), y = awkNum(ev(e.b));
          switch (e.o) {
            case '+': return x + y;
            case '-': return x - y;
            case '*': return x * y;
            case '/': if (!y) throw new Fail('division by 0'); return x / y;
            case '%': if (!y) throw new Fail('division by 0'); return x % y;
            case '^': return Math.pow(x, y);
          }
          return 0;
        }
        case 'not': return truth(ev(e.a)) ? 0 : 1;
        case 'neg': return -awkNum(ev(e.a));
        case 'num1': return awkNum(ev(e.a));
        case 'pre': { const v = awkNum(get(e.l)) + (e.o === '++' ? 1 : -1); set(e.l, v); return v; }
        case 'post': { const v = awkNum(get(e.l)); set(e.l, v + (e.o === '++' ? 1 : -1)); return v; }
        case 'fn': return call(e);
      }
      throw new Fail('not something this awk does');
    }
    const write = (text, s) => {
      if (!s.to) { c.say(text); return; }
      const name = awkStr(ev(s.to));
      if (!outFiles.has(name)) outFiles.set(name, { parts: [], append: s.mode === '>>' });
      outFiles.get(name).parts.push(text);
    };
    function exec(s) {
      switch (s.t) {
        case 'block': for (const x of s.list) exec(x); return;
        case 'expr': ev(s.e); return;
        case 'print': {
          const vals = s.args.length ? s.args.map((x) => awkStr(ev(x))) : [record];
          write(vals.join(awkStr(vars.OFS)) + awkStr(vars.ORS), s);
          return;
        }
        case 'printf': {
          if (!s.args.length) throw new Fail('printf needs a format');
          const vals = s.args.map((x) => ev(x));
          write(format(awkStr(vals[0]), vals.slice(1), true).text, s);
          return;
        }
        case 'if': if (truth(ev(s.c))) exec(s.a); else if (s.b) exec(s.b); return;
        case 'while': case 'do': case 'for': {
          if (s.t === 'for' && s.init) exec(s.init);
          let first = s.t === 'do';
          for (let turns = 0; ; turns++) {
            if (turns % 1000 === 0) c.sh.tick();
            if (!first && s.t !== 'for' && !truth(ev(s.c))) break;
            if (s.t === 'for' && s.c && !truth(ev(s.c))) break;
            first = false;
            try { exec(s.body); } catch (x) { if (!(x instanceof AwkLoop)) throw x; if (x.kind === 'break') break; }
            if (s.t === 'for' && s.step) exec(s.step);
          }
          return;
        }
        case 'forin': {
          for (const k of Array.from(arr(s.arr).keys())) {
            vars[s.v] = k;
            try { exec(s.body); } catch (x) { if (!(x instanceof AwkLoop)) throw x; if (x.kind === 'break') break; }
          }
          return;
        }
        case 'next': throw new AwkNext();
        case 'exit': throw new AwkExit(s.e ? Math.trunc(awkNum(ev(s.e))) : 0);
        case 'break': throw new AwkLoop('break');
        case 'continue': throw new AwkLoop('continue');
        case 'delete': if (s.idx) arr(s.name).delete(key(s.idx)); else arrays[s.name] = new Map(); return;
      }
    }
    let code = 0, exited = false;
    const runRules = (list) => { for (const r of list) exec(r.action); };
    try {
      runRules(rules.filter((r) => r.begin));
    } catch (x) { if (x instanceof AwkExit) { exited = true; code = x.code; } else throw x; }
    const main = rules.filter((r) => !r.begin && !r.end);
    if (!exited && (main.length || rules.some((r) => r.end))) {
      try {
        for (const f of files) {
          if (f.assign) { vars[f.assign[0]] = f.assign[1]; continue; }
          vars.FILENAME = f.name === '-' ? '' : f.name;
          vars.FNR = 0;
          for (const line of linesOf(f.bytes)) {
            vars.NR = awkNum(vars.NR) + 1;
            vars.FNR = awkNum(vars.FNR) + 1;
            if (vars.NR % 1000 === 0) c.sh.tick();
            setRecord(line);
            try {
              for (const r of main) {
                let on;
                if (!r.pattern) on = true;
                else if (!r.pattern2) on = truth(ev(r.pattern));
                else if (r.on) { on = true; if (truth(ev(r.pattern2))) r.on = false; }
                else if (truth(ev(r.pattern))) { on = true; r.on = !truth(ev(r.pattern2)); }
                else on = false;
                if (!on) continue;
                if (r.action) exec(r.action); else write(record + awkStr(vars.ORS), {});
              }
            } catch (x) { if (!(x instanceof AwkNext)) throw x; }
          }
        }
      } catch (x) { if (x instanceof AwkExit) code = x.code; else throw x; }
    }
    try { runRules(rules.filter((r) => r.end)); } catch (x) { if (x instanceof AwkExit) code = x.code; else throw x; }
    for (const [name, f] of outFiles) await c.sh.writeFile(c.sh.abs(name), utf8(f.parts.join('')), f.append);
    return code;
  }
  cmd('awk', "awk [-F separator] [-v name=value]... 'program' [files...]: patterns ({...} actions), $0 $1 NF NR, print, printf, if, for, while, arrays, length substr index split sub gsub match sprintf tolower toupper int", async (c) => {
    const a = c.args;
    let i = 0, fs = null, prog = null;
    const pre = {};
    while (i < a.length && a[i].startsWith('-') && a[i] !== '-') {
      const f = a[i++];
      if (f === '--') break;
      if (f === '-F') fs = a[i++];
      else if (f.startsWith('-F')) fs = f.slice(2);
      else if (f === '-v' || f.startsWith('-v')) { const kv = f === '-v' ? a[i++] : f.slice(2); const k = kv.indexOf('='); if (k < 1) throw new Fail('-v takes name=value'); pre[kv.slice(0, k)] = unescape(kv.slice(k + 1)).text; }
      else if (f === '-f') prog = str(await c.sh.readFile(a[i++]));
      else throw new Fail(`${f}: not something this awk knows`);
    }
    if (prog === null) { if (i >= a.length) throw new Fail('a program is needed'); prog = a[i++]; }
    if (fs !== null) pre.FS = fs === 't' ? '\t' : unescape(fs).text;
    const rules = awkParse(prog);
    const names = a.slice(i);
    const files = [];
    const real = names.filter((n) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(n));
    for (const n of names) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/.exec(n);
      if (m) { files.push({ assign: [m[1], unescape(m[2]).text] }); continue; }
      const [f] = await c.inputs([n]);
      if (!f.bytes) return 2;
      files.push(f);
    }
    if (!real.length) files.push({ name: '-', bytes: c.input.rest() });
    return awkRun(c, rules, files, pre);
  });

  // -- data

  cmd('base64', 'base64 [-d] [-w columns] [file]', async (c) => {
    const { o, rest } = opts(c.args, 'w', ['wrap']);
    const [f] = await c.inputs(rest.slice(0, 1));
    if (!f.bytes) return 1;
    if (o.d || o.D || o.decode) { c.say(fromB64(str(f.bytes).replace(/\s+/g, ''))); return 0; }
    const t = toB64(f.bytes);
    const w = o.w !== undefined ? Number(o.w) : o.wrap !== undefined ? Number(o.wrap) : 76;
    c.say(t ? (w > 0 ? t.match(new RegExp(`.{1,${w}}`, 'g')) : [t]).join('\n') + '\n' : '');
  });
  for (const [nm, alg] of [['md5sum', 'MD5'], ['sha1sum', 'SHA-1'], ['sha256sum', 'SHA-256'], ['sha384sum', 'SHA-384'], ['sha512sum', 'SHA-512']]) {
    cmd(nm, `${nm} [files...]: each one's ${alg} check sum`, async (c) => {
      let code = 0;
      for (const f of await c.inputs(c.args.filter((x) => x === '-' || !x.startsWith('-')))) {
        if (!f.bytes) { code = 1; continue; }
        let h;
        if (alg === 'MD5') h = md5(f.bytes);
        else {
          const sub = root.crypto && root.crypto.subtle;
          if (!sub) throw new Fail('this phone\'s browser has no check sums here');
          h = hex(new Uint8Array(await sub.digest(alg, f.bytes)));
        }
        c.say(`${h}  ${f.name}\n`);
      }
      return code;
    });
  }
  /* jq, the parts most used: paths (.a.b, .[0], .[], .["key"]), |, ',', and keys, length, type, map, select, has, to_entries,
     values, add, first, last, sort, unique, reverse, join, split, test, tostring, tonumber, ascii_downcase,
     ascii_upcase, not, empty; comparisons and and/or in select; -r for raw text, -c for one line. */
  function jqParse(src) {
    const toks = [];
    const re = /\s*(\.\.|\.[A-Za-z_][A-Za-z0-9_]*|\.|"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?|==|!=|<=|>=|[A-Za-z_][A-Za-z0-9_]*|[|,()[\]<>:{}?])/y;
    let at = 0;
    while (at < src.length) {
      if (/\s/.test(src[at])) { at++; continue; }
      re.lastIndex = at;
      const m = re.exec(src);
      if (!m) throw new Fail(`jq: ${src.slice(at, at + 10)} isn't understood`);
      toks.push(m[1]);
      at = re.lastIndex;
    }
    let p = 0;
    const take = (v) => { if (toks[p] !== v) throw new Fail(`jq: ${v} was expected`); p++; };
    function pipe() { let a = comma(); while (toks[p] === '|') { p++; a = { t: 'pipe', a, b: comma() }; } return a; }
    function comma() { let a = orE(); while (toks[p] === ',') { p++; a = { t: 'comma', a, b: orE() }; } return a; }
    function orE() { let a = andE(); while (toks[p] === 'or') { p++; a = { t: 'or', a, b: andE() }; } return a; }
    function andE() { let a = cmpE(); while (toks[p] === 'and') { p++; a = { t: 'and', a, b: cmpE() }; } return a; }
    function cmpE() { const a = postfix(); if (['==', '!=', '<', '<=', '>', '>='].includes(toks[p])) { const o = toks[p++]; return { t: 'cmp', o, a, b: postfix() }; } return a; }
    function postfix() {
      let a = term();
      for (;;) {
        const tk = toks[p];
        if (tk && tk.startsWith('.') && tk.length > 1 && tk !== '..') { p++; a = { t: 'pipe', a, b: { t: 'key', k: tk.slice(1) } }; continue; }
        if (tk === '[') { p++; if (toks[p] === ']') { p++; a = { t: 'pipe', a, b: { t: 'each' } }; continue; } const idx = pipe(); take(']'); a = { t: 'pipe', a, b: { t: 'index', idx } }; continue; }
        if (tk === '?') { p++; continue; }
        return a;
      }
    }
    function term() {
      const tk = toks[p++];
      if (tk === undefined) throw new Fail('jq: the filter ends too soon');
      if (tk === '.') {
        if (toks[p] === '[') return { t: 'id' };
        if (toks[p] && toks[p][0] === '"') return { t: 'key', k: JSON.parse(toks[p++]) };
        return { t: 'id' };
      }
      if (tk === '..') return { t: 'recurse' };
      if (tk.startsWith('.')) return { t: 'key', k: tk.slice(1) };
      if (tk[0] === '"') return { t: 'lit', v: JSON.parse(tk) };
      if (/^-?\d/.test(tk)) return { t: 'lit', v: Number(tk) };
      if (tk === '(') { const e = pipe(); take(')'); return e; }
      if (tk === '[') { if (toks[p] === ']') { p++; return { t: 'lit', v: [] }; } const e = pipe(); take(']'); return { t: 'collect', e }; }
      if (tk === 'true' || tk === 'false' || tk === 'null') return { t: 'lit', v: JSON.parse(tk) };
      if (/^[A-Za-z_]/.test(tk)) {
        const args = [];
        if (toks[p] === '(') { p++; args.push(pipe()); while (toks[p] === ';') { p++; args.push(pipe()); } take(')'); }
        return { t: 'fn', name: tk, args };
      }
      throw new Fail(`jq: ${tk} isn't understood there`);
    }
    const e = pipe();
    if (p < toks.length) throw new Fail(`jq: ${toks[p]} isn't understood there`);
    return e;
  }
  function jqRun(e, v) {
    const type = (x) => (x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x);
    const one = (f, x) => { const r = jqRun(f, x); return r[0]; };
    switch (e.t) {
      case 'id': return [v];
      case 'lit': return [e.v];
      case 'key': if (v === null) return [null]; if (type(v) !== 'object') throw new Fail(`jq: can't take .${e.k} of a ${type(v)}`); return [v[e.k] === undefined ? null : v[e.k]];
      case 'index': return jqRun(e.idx, v).map((k) => { if (v === null) return null; if (typeof k === 'number' && Array.isArray(v)) { const r = v[k < 0 ? v.length + k : k]; return r === undefined ? null : r; } const r = v[k]; return r === undefined ? null : r; });
      case 'each': if (Array.isArray(v)) return v.slice(); if (type(v) === 'object') return Object.values(v); throw new Fail(`jq: can't go through a ${type(v)} with []`);
      case 'pipe': { const out = []; for (const x of jqRun(e.a, v)) out.push(...jqRun(e.b, x)); return out; }
      case 'comma': return jqRun(e.a, v).concat(jqRun(e.b, v));
      case 'collect': return [jqRun(e.e, v)];
      case 'recurse': { const out = []; const walk = (x) => { out.push(x); if (Array.isArray(x)) x.forEach(walk); else if (type(x) === 'object') Object.values(x).forEach(walk); }; walk(v); return out; }
      case 'cmp': {
        const a = one(e.a, v), b = one(e.b, v);
        const x = JSON.stringify(a), y = JSON.stringify(b);
        const r = typeof a === typeof b && typeof a !== 'object' ? (a < b ? -1 : a > b ? 1 : 0) : (x < y ? -1 : x > y ? 1 : 0);
        return [{ '==': x === y, '!=': x !== y, '<': r < 0, '<=': r <= 0, '>': r > 0, '>=': r >= 0 }[e.o]];
      }
      case 'and': return [!!one(e.a, v) && !!one(e.b, v)];
      case 'or': return [!!one(e.a, v) || !!one(e.b, v)];
      case 'fn': {
        const arg = (k) => e.args[k];
        switch (e.name) {
          case 'keys': return [Array.isArray(v) ? v.map((_, k) => k) : Object.keys(v || {}).sort()];
          case 'length': return [v === null ? 0 : typeof v === 'string' || Array.isArray(v) ? v.length : type(v) === 'object' ? Object.keys(v).length : Math.abs(v)];
          case 'type': return [type(v)];
          case 'map': if (!Array.isArray(v)) throw new Fail('jq: map needs an array'); return [v.flatMap((x) => jqRun(arg(0), x))];
          case 'select': return jqRun(arg(0), v).some((x) => x !== false && x !== null) ? [v] : [];
          case 'has': return [v !== null && Object.prototype.hasOwnProperty.call(v, one(arg(0), v))];
          case 'to_entries': return [Object.keys(v || {}).map((k) => ({ key: k, value: v[k] }))];
          case 'from_entries': return [Object.fromEntries((v || []).map((x) => [x.key !== undefined ? x.key : x.name, x.value]))];
          case 'values': return v === null ? [] : [v];
          case 'add': return [(v || []).reduce((s, x) => (s === null ? x : typeof s === 'string' || typeof s === 'number' ? s + x : Array.isArray(s) ? s.concat(x) : Object.assign({}, s, x)), null)];
          case 'first': return [Array.isArray(v) ? (v.length ? v[0] : null) : one(arg(0), v)];
          case 'last': return [Array.isArray(v) ? (v.length ? v[v.length - 1] : null) : null];
          case 'sort': return [(v || []).slice().sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))];
          case 'unique': return [Array.from(new Set((v || []).map((x) => JSON.stringify(x)))).sort().map((x) => JSON.parse(x))];
          case 'reverse': return [Array.isArray(v) ? v.slice().reverse() : String(v).split('').reverse().join('')];
          case 'join': return [(v || []).map((x) => (x === null ? '' : String(x))).join(one(arg(0), v))];
          case 'split': return [String(v).split(one(arg(0), v))];
          case 'test': return [regex(String(one(arg(0), v)), '', 'jq\'s pattern').test(String(v))];
          case 'tostring': return [typeof v === 'string' ? v : JSON.stringify(v)];
          case 'tonumber': return [Number(v)];
          case 'ascii_downcase': return [String(v).toLowerCase()];
          case 'ascii_upcase': return [String(v).toUpperCase()];
          case 'not': return [v === false || v === null];
          case 'empty': return [];
          case 'paths': { const out = []; const walk = (x, path) => { if (path.length) out.push(path); if (Array.isArray(x)) x.forEach((y, k) => walk(y, path.concat(k))); else if (type(x) === 'object') Object.keys(x).forEach((k) => walk(x[k], path.concat(k))); }; walk(v, []); return out; }
        }
        throw new Fail(`jq: ${e.name} isn't part of this jq`);
      }
    }
    return [v];
  }
  cmd('jq', 'jq [-r] [-c] filter [files...]: .key, .[0], .[], |, keys, length, map(...), select(...), and more', async (c) => {
    const { o, rest } = opts(c.args, '');
    if (!rest.length) throw new Fail('a filter is needed, like . or .name');
    const f = jqParse(rest[0]);
    let code = 0;
    for (const x of await c.inputs(rest.slice(1))) {
      if (!x.bytes) { code = 2; continue; }
      const text = str(x.bytes).trim();
      const docs = [];
      if (text) {
        try { docs.push(JSON.parse(text)); } catch {
          for (const l of text.split('\n').filter((y) => y.trim())) { try { docs.push(JSON.parse(l)); } catch (e) { throw new Fail(`that isn't JSON: ${e.message}`); } }
        }
      }
      for (const d of docs) for (const r of jqRun(f, d)) c.say((o.r && typeof r === 'string' ? r : JSON.stringify(r, null, o.c ? 0 : 2)) + '\n');
    }
    return code;
  });

  // -- archives

  async function zipEntries(sh, a, total) {
    const tailLen = Math.min(total, 65557);
    const tail = await sh.readRange(a, total - tailLen, tailLen);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6) { e = i; break; }
    if (e < 0) throw new Fail('not a zip archive (no end of its directory)');
    const v = new DataView(tail.buffer, tail.byteOffset);
    let count = v.getUint16(e + 10, true), cdSize = v.getUint32(e + 12, true), cdAt = v.getUint32(e + 16, true);
    if (cdAt === 0xffffffff || count === 0xffff) {
      const loc = e - 20;
      if (loc < 0 || v.getUint32(loc, true) !== 0x07064b50) throw new Fail('a ZIP64 archive whose directory can\'t be found');
      const at64 = Number(v.getBigUint64 ? v.getBigUint64(loc + 8, true) : v.getUint32(loc + 8, true));
      const rec = await sh.readRange(a, at64, 56);
      const r = new DataView(rec.buffer, rec.byteOffset);
      count = Number(r.getBigUint64 ? r.getBigUint64(32, true) : r.getUint32(32, true));
      cdSize = Number(r.getBigUint64 ? r.getBigUint64(40, true) : r.getUint32(40, true));
      cdAt = Number(r.getBigUint64 ? r.getBigUint64(48, true) : r.getUint32(48, true));
    }
    const cd = await sh.readRange(a, cdAt, cdSize);
    const d = new DataView(cd.buffer, cd.byteOffset);
    const out = [];
    for (let p = 0, k = 0; k < count && p + 46 <= cd.length; k++) {
      if (d.getUint32(p, true) !== 0x02014b50) throw new Fail('its directory is damaged');
      const flags = d.getUint16(p + 8, true), method = d.getUint16(p + 10, true);
      const time = d.getUint16(p + 12, true), date = d.getUint16(p + 14, true);
      const crc = d.getUint32(p + 16, true);
      let csize = d.getUint32(p + 20, true), usize = d.getUint32(p + 24, true);
      const nlen = d.getUint16(p + 28, true), xlen = d.getUint16(p + 30, true), clen = d.getUint16(p + 32, true);
      let offset = d.getUint32(p + 42, true);
      const name = str(cd.subarray(p + 46, p + 46 + nlen));
      for (let x = p + 46 + nlen; x + 4 <= p + 46 + nlen + xlen;) {
        const id = d.getUint16(x, true), len = d.getUint16(x + 2, true);
        if (id === 1) {
          let q = x + 4;
          const big = () => { const n2 = d.getUint32(q, true) + d.getUint32(q + 4, true) * 4294967296; q += 8; return n2; };
          if (usize === 0xffffffff) usize = big();
          if (csize === 0xffffffff) csize = big();
          if (offset === 0xffffffff) offset = big();
        }
        x += 4 + len;
      }
      const when = new Date(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);
      out.push({ name, dir: name.endsWith('/'), method, crc, csize, usize, offset, when, locked: !!(flags & 1) });
      p += 46 + nlen + xlen + clen;
    }
    return out;
  }
  async function zipData(sh, a, e) {
    const head = await sh.readRange(a, e.offset, 30);
    const v = new DataView(head.buffer, head.byteOffset);
    if (v.getUint32(0, true) !== 0x04034b50) throw new Fail(`${e.name}: its entry is damaged`);
    const at = e.offset + 30 + v.getUint16(26, true) + v.getUint16(28, true);
    if (e.locked) throw new Fail(`${e.name}: locked with a password`);
    const raw = await sh.readRange(a, at, e.csize);
    let data;
    if (e.method === 0) data = raw;
    else if (e.method === 8) data = inflate(raw, e.usize).bytes;
    else throw new Fail(`${e.name}: compressed in a way this unzip doesn't know (method ${e.method})`);
    if (crc32(data) !== e.crc) throw new Fail(`${e.name}: damaged (its check sum differs)`);
    return data;
  }
  const safeName = (n) => { const parts = n.split('/').filter((s) => s && s !== '.'); return parts.includes('..') || n.startsWith('/') ? null : parts.join('/'); };
  cmd('unzip', 'unzip [-l] [-o] [-q] [-d folder] archive [names...]: also an .ipa or .apk', async (c) => {
    const { o, rest } = opts(c.args, 'd');
    if (!rest.length) throw new Fail('name the archive');
    const name = rest.shift();
    const a = c.sh.abs(name);
    const st = await c.sh.stat(a);
    if (!st || st.dir) throw new Fail(`${name}: no such file${outside(a)}`);
    const entries = await zipEntries(c.sh, a, st.size);
    const want = rest.length ? rest.map((p) => globRegex(p, false)) : null;
    const chosen = entries.filter((e) => !want || want.some((r) => r.test(e.name)));
    if (o.l || o.v) {
      c.say(`Archive:  ${name}\n  Length      Date    Time    Name\n---------  ---------- -----   ----\n`);
      let total = 0;
      for (const e of chosen) {
        total += e.usize;
        c.say(`${String(e.usize).padStart(9)}  ${strftime('%Y-%m-%d %H:%M', e.when)}   ${e.name}\n`);
      }
      c.say(`---------                     -------\n${String(total).padStart(9)}                     ${chosen.length} file${chosen.length === 1 ? '' : 's'}\n`);
      return 0;
    }
    if (o.t) {
      for (const e of chosen) if (!e.dir) await zipData(c.sh, a, e);
      c.say(`No errors detected in ${name} (${chosen.length} entries).\n`);
      return 0;
    }
    if (o.p) { for (const e of chosen) if (!e.dir) c.say(await zipData(c.sh, a, e)); return 0; }
    const dest = o.d ? c.sh.abs(o.d) : c.sh.cwd;
    c.sh.mayWrite(dest);
    if (!o.q) c.say(`Archive:  ${name}\n`);
    const made = new Set();
    let code = 0;
    for (const e of chosen) {
      c.sh.tick();
      const clean = safeName(e.name);
      if (clean === null) { c.warn(`${e.name}: left out (it points outside the folder)`); code = 1; continue; }
      if (!clean) continue;
      const to = join(dest, clean);
      try {
        if (e.dir) { await c.sh.mkdirs(to, made); if (!o.q) c.say(`   creating: ${clean}/\n`); continue; }
        await c.sh.mkdirs(dirName(to), made);
        if (!o.o && (await c.sh.stat(to))) { if (!o.q) c.say(`  skipping: ${clean} (it is there: -o replaces it)\n`); continue; }
        await c.sh.writeFile(to, await zipData(c.sh, a, e));
        if (!o.q) c.say(`  ${e.method === 8 ? 'inflating' : ' extracting'}: ${clean}\n`);
      } catch (x) { if (!(x instanceof Fail)) throw x; c.warn(x.message); code = 1; }
    }
    return code;
  });
  function dosTime(ms) {
    const d = new Date(ms || Date.now());
    return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
  }
  async function gather(c, paths, recursive, flat) {
    const out = [];
    for (const p of paths) {
      const a = c.sh.abs(p);
      const st = await c.sh.stat(a);
      if (!st) { c.warn(`${p}: no such file or folder${outside(a)}`); continue; }
      const base = flat ? baseName(a) : p.replace(/^(\.\/)+/, '').replace(/^\/+/, '').replace(/\/+$/, '') || baseName(a);
      if (!st.dir) { out.push({ name: base, a, dir: false, mtime: st.mtime }); continue; }
      if (!flat) out.push({ name: base + '/', a, dir: true, mtime: st.mtime });
      if (!recursive) continue;
      const walk = async (d, shown) => {
        for (const e of (await c.sh.entries(d)).sort(byName)) {
          c.sh.tick();
          const s = shown ? `${shown}/${e.name}` : e.name;
          if (e.dir) { if (!flat) out.push({ name: s + '/', a: join(d, e.name), dir: true, mtime: e.mtime }); await walk(join(d, e.name), s); }
          else out.push({ name: flat ? e.name : s, a: join(d, e.name), dir: false, mtime: e.mtime });
        }
      };
      await walk(a, flat ? '' : base);
    }
    return out;
  }
  cmd('zip', 'zip [-r] [-q] [-j] archive.zip paths...: kept as they are (no compression)', async (c) => {
    const { o, rest } = opts(c.args, '');
    if (rest.length < 2) throw new Fail('name the archive, then what goes in it');
    const outName = /\.[A-Za-z0-9]+$/.test(rest[0]) ? rest[0] : rest[0] + '.zip';
    const outA = c.sh.abs(outName);
    c.sh.mayWrite(outA);
    const items = (await gather(c, rest.slice(1), !!o.r, !!o.j)).filter((x) => x.a !== outA);
    const local = [], central = [];
    let at = 0, total = 0;
    for (const it of items) {
      const data = it.dir ? EMPTY : await c.sh.readFile(it.a);
      total += data.length;
      if (total > MOST) throw new Fail(`too much for one archive here (${size(MOST, true)} at most)`);
      const name = utf8(it.name);
      const crc = crc32(data);
      const t = dosTime(it.mtime);
      const h = new Uint8Array(30), v = new DataView(h.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x800, true); v.setUint16(8, 0, true);
      v.setUint16(10, t.time, true); v.setUint16(12, t.date, true); v.setUint32(14, crc, true);
      v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, name.length, true);
      local.push(h, name, data);
      const ch = new Uint8Array(46), w = new DataView(ch.buffer);
      w.setUint32(0, 0x02014b50, true); w.setUint16(4, 0x031e, true); w.setUint16(6, 20, true); w.setUint16(8, 0x800, true);
      w.setUint16(12, t.time, true); w.setUint16(14, t.date, true); w.setUint32(16, crc, true);
      w.setUint32(20, data.length, true); w.setUint32(24, data.length, true); w.setUint16(28, name.length, true);
      w.setUint32(38, it.dir ? 0x41ed0010 : 0x81a40000, true); w.setUint32(42, at, true);
      central.push(ch, name);
      at += 30 + name.length + data.length;
      if (!o.q) c.say(`  adding: ${it.name} (stored 0%)\n`);
    }
    const cd = concat(central);
    const end = new Uint8Array(22), ev2 = new DataView(end.buffer);
    ev2.setUint32(0, 0x06054b50, true); ev2.setUint16(8, items.length, true); ev2.setUint16(10, items.length, true);
    ev2.setUint32(12, cd.length, true); ev2.setUint32(16, at, true);
    await c.sh.writeFile(outA, concat([...local, cd, end]));
  });
  function tarRead(b) {
    const out = [];
    let p = 0, longName = null;
    const field = (at, n) => str(b.subarray(at, at + n)).replace(/\0[\s\S]*$/, '');
    while (p + 512 <= b.length) {
      if (b.subarray(p, p + 512).every((x) => x === 0)) break;
      let name = field(p, 100);
      const prefix = field(p + 345, 155);
      if (prefix && field(p + 257, 5) === 'ustar') name = prefix + '/' + name;
      const len = parseInt(field(p + 124, 12).trim() || '0', 8) || 0;
      const type = String.fromCharCode(b[p + 156] || 48);
      const mtime = (parseInt(field(p + 136, 12).trim() || '0', 8) || 0) * 1000;
      const data = b.subarray(p + 512, p + 512 + len);
      p += 512 + Math.ceil(len / 512) * 512;
      if (type === 'L') { longName = str(data).replace(/\0[\s\S]*$/, ''); continue; }
      if (type === 'x' || type === 'g') { const m = /\d+ path=([^\n]*)\n/.exec(str(data)); if (m && type === 'x') longName = m[1]; continue; }
      if (longName) { name = longName; longName = null; }
      out.push({ name, dir: type === '5' || name.endsWith('/'), data, mtime, file: type === '0' || type === '\0' || type === '7' });
    }
    return out;
  }
  function tarHeader(name, len, dir, mtime) {
    const h = new Uint8Array(512);
    const put = (at, s, n) => { const b = utf8(s); h.set(b.subarray(0, n), at); };
    let nm = name, prefix = '';
    if (utf8(nm).length > 100) {
      const k = nm.lastIndexOf('/', 154);
      if (k > 0 && utf8(nm.slice(k + 1)).length <= 100) { prefix = nm.slice(0, k); nm = nm.slice(k + 1); }
      else throw new Fail(`${name}: a name too long for tar here`);
    }
    put(0, nm, 100);
    put(100, dir ? '0000755\0' : '0000644\0', 8);
    put(108, '0000000\0', 8);
    put(116, '0000000\0', 8);
    put(124, len.toString(8).padStart(11, '0') + '\0', 12);
    put(136, Math.floor((mtime || Date.now()) / 1000).toString(8).padStart(11, '0') + '\0', 12);
    put(148, '        ', 8);
    h[156] = dir ? 53 : 48;
    put(257, 'ustar\0', 6);
    put(263, '00', 2);
    put(265, 'mobile', 32);
    put(297, 'mobile', 32);
    put(345, prefix, 155);
    let sum = 0;
    for (const x of h) sum += x;
    put(148, sum.toString(8).padStart(6, '0') + '\0 ', 8);
    return h;
  }
  cmd('tar', 'tar -c|-t|-x [-z] [-v] -f archive [-C folder] [paths...]', async (c) => {
    const args = c.args.slice();
    if (args.length && !args[0].startsWith('-')) args[0] = '-' + args[0];
    const { o, rest } = opts(args, 'fC');
    if (!o.f) throw new Fail('name the archive with -f');
    if (o.c) {
      const items = await gather(c, rest, true, false);
      const parts = [];
      let total = 0;
      for (const it of items) {
        const data = it.dir ? EMPTY : await c.sh.readFile(it.a);
        total += data.length;
        if (total > MOST) throw new Fail(`too much for one archive here (${size(MOST, true)} at most)`);
        parts.push(tarHeader(it.name, data.length, it.dir, it.mtime), data, new Uint8Array((512 - (data.length % 512)) % 512));
        if (o.v) c.err.write(it.name + '\n');
      }
      parts.push(new Uint8Array(1024));
      let all = concat(parts);
      if (o.z || /\.(tgz|gz)$/.test(o.f)) all = gzip(all);
      await c.sh.writeFile(c.sh.abs(o.f), all);
      return 0;
    }
    let b = await c.sh.readFile(o.f);
    if (b[0] === 0x1f && b[1] === 0x8b) b = gunzip(b);
    const entries = tarRead(b);
    if (o.t) { for (const e of entries) c.say(o.v ? `${e.dir ? 'd' : '-'}rw-r--r-- ${String(e.data.length).padStart(9)} ${strftime('%Y-%m-%d %H:%M', new Date(e.mtime))} ${e.name}\n` : `${e.name}\n`); return 0; }
    if (!o.x) throw new Fail('say -c (make), -t (list) or -x (extract)');
    const dest = o.C ? c.sh.abs(o.C) : c.sh.cwd;
    c.sh.mayWrite(dest);
    const made = new Set();
    let code = 0;
    for (const e of entries) {
      c.sh.tick();
      const clean = safeName(e.name);
      if (clean === null) { c.warn(`${e.name}: left out (it points outside the folder)`); code = 1; continue; }
      if (!clean || (!e.dir && !e.file)) continue;
      const to = join(dest, clean);
      if (rest.length && !rest.some((r) => clean === r.replace(/\/+$/, '') || clean.startsWith(r.replace(/\/+$/, '') + '/'))) continue;
      if (e.dir) { await c.sh.mkdirs(to, made); continue; }
      await c.sh.mkdirs(dirName(to), made);
      await c.sh.writeFile(to, e.data);
      if (o.v) c.say(clean + '\n');
    }
    return code;
  });
  cmd('gzip', 'gzip [-c] [-k] files...: file.gz beside each (kept as they are: stored, not squeezed)', async (c) => {
    const { o, rest } = opts(c.args, '');
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) continue;
      const z = gzip(f.bytes);
      if (o.c || f.name === '-') c.say(z); else await c.sh.writeFile(c.sh.abs(f.name + '.gz'), z);
    }
  });
  cmd('gunzip zcat', 'gunzip [-c] files.gz...: each beside it, without .gz (the .gz kept); zcat: out', async (c) => {
    const { o, rest } = opts(c.args, '');
    for (const f of await c.inputs(rest)) {
      if (!f.bytes) continue;
      const b = gunzip(f.bytes);
      if (o.c || c.name === 'zcat' || f.name === '-') c.say(b);
      else await c.sh.writeFile(c.sh.abs(f.name.replace(/\.(gz|tgz)$/, (m) => (m === '.tgz' ? '.tar' : ''))), b);
    }
  });

  // -- the phone: web requests and opening things, as the phone tools do them (and asking as they ask)

  async function fetchFor(c, url, method, headers, body, save, seconds) {
    const sh = c.sh;
    await sh.permit('web', `${method} ${url}${save ? ` (kept as ${save})` : ''}`);
    const r = await sh.io('fetch', { url, method, headers, body: body === null ? '' : body, save: save ? sh.rel(save) : '', max: 8 * 1024 * 1024 }, (seconds || 120) * 1000 + 5000);
    if (!r || !r.ok) throw new Fail((r && r.text) || 'it could not be reached');
    return r;
  }
  cmd('curl', 'curl [-s] [-L] [-I] [-i] [-f] [-X method] [-H "Name: value"]... [-d data | --json data] [-o file | -O] [-w "%{http_code}"] [-m seconds] url', async (c) => {
    const a = c.args;
    let method = null, data = null, outFile = null, remote = false, head = false, include = false, fail = false, write = null, url = null, quiet = false, seconds = 0;
    const headers = {};
    for (let i = 0; i < a.length; i++) {
      const f = a[i];
      const val = () => { if (i + 1 >= a.length) throw new Fail(`${f} needs a value`); return a[++i]; };
      if (f === '-X' || f === '--request') method = val().toUpperCase();
      else if (f === '-H' || f === '--header') { const h = val(); const k = h.indexOf(':'); if (k > 0) headers[h.slice(0, k).trim()] = h.slice(k + 1).trim(); }
      else if (/^(-d|--data|--data-raw|--data-binary|--data-ascii|--data-urlencode|--json)$/.test(f)) {
        const v = val();
        const text = v.startsWith('@') && f !== '--data-raw' ? str(await c.sh.readFile(v.slice(1))) : v;
        data = data === null ? text : data + '&' + text;
        if (f === '--json') { headers['Content-Type'] = 'application/json'; headers.Accept = 'application/json'; }
      } else if (f === '-o' || f === '--output') outFile = val();
      else if (f === '-O' || f === '--remote-name') remote = true;
      else if (f === '-I' || f === '--head') head = true;
      else if (f === '-i' || f === '--include') include = true;
      else if (f === '-f' || f === '--fail') fail = true;
      else if (f === '-w' || f === '--write-out') write = val();
      else if (f === '-A' || f === '--user-agent') headers['User-Agent'] = val();
      else if (f === '-m' || f === '--max-time') seconds = Number(val());
      else if (f === '-u' || f === '--user') { const v = val(); headers.Authorization = 'Basic ' + btoa(v); }
      else if (/^-[sSLkvgf#]+$/.test(f) || ['--silent', '--show-error', '--location', '--compressed', '--insecure', '--globoff', '--progress-bar', '--no-progress-meter'].includes(f)) {
        if (/s/.test(f) || f === '--silent') quiet = true;
        if (/f/.test(f)) fail = true;
      } else if (f.startsWith('-') && f.length > 1) throw new Fail(`${f}: not something this curl knows (help curl)`);
      else url = f;
    }
    if (!url) throw new Fail('a URL is needed');
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = 'http://' + url;
    if (!/^https?:/i.test(url)) throw new Fail(`${url}: only http and https here`);
    method = method || (head ? 'HEAD' : data !== null ? 'POST' : 'GET');
    if (data !== null && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    let save = null;
    if (outFile === '-') outFile = null;
    else if (outFile || remote) {
      let name = outFile;
      if (!name) { try { name = decodeURIComponent(new URL(url).pathname.split('/').pop()) || 'index.html'; } catch { name = 'index.html'; } }
      save = c.sh.abs(name);
      c.sh.mayWrite(save);
    }
    let r;
    try { r = await fetchFor(c, url, method, headers, data, save, seconds); } catch (e) {
      if (!(e instanceof Fail)) throw e;
      c.err.write(`curl: ${e.message}\n`);
      return /said no|is off/.test(e.message) ? 1 : 7;
    }
    const status = Number(r.status) || 0;
    if (include || head) c.say(`HTTP ${status} ${r.statusText || ''}\r\n` + Object.keys(r.headers || {}).map((k) => `${k}: ${r.headers[k]}\r\n`).join('') + '\r\n');
    if (!head && !save) c.say(fromB64(r.data || ''));
    if (save && !quiet) c.err.write(`curl: ${size(Number(r.size) || 0, true)} kept as ${save}\n`);
    if (!save && r.cut) c.err.write(`curl: only the first ${size(fromB64(r.data || '').length, true)} came back here (${size(Number(r.size) || 0, true)} in all): -o <file> keeps all of it\n`);
    if (write) c.say(unescape(write.replace(/%\{http_code\}|%\{response_code\}/g, String(status)).replace(/%\{size_download\}/g, String(r.size || 0)).replace(/%\{url_effective\}/g, r.url || url).replace(/%\{content_type\}/g, ((r.headers || {})['Content-Type'] || (r.headers || {})['content-type'] || ''))).text);
    return fail && status >= 400 ? 22 : 0;
  });
  cmd('wget', 'wget [-O file] [-q] url', async (c) => {
    const { o, rest } = opts(c.args, 'OT', ['output-document']);
    let url = rest[0];
    if (!url) throw new Fail('a URL is needed');
    if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
    const out = o.O || o['output-document'];
    let save = null;
    if (out !== '-') {
      let name = out;
      if (!name) { try { name = decodeURIComponent(new URL(url).pathname.split('/').pop()) || 'index.html'; } catch { name = 'index.html'; } }
      save = c.sh.abs(name);
      c.sh.mayWrite(save);
    }
    const r = await fetchFor(c, url, 'GET', {}, null, save, 0);
    if (Number(r.status) >= 400) { c.err.write(`wget: the server answered ${r.status} ${r.statusText || ''}\n`); return 8; }
    if (!save) c.say(fromB64(r.data || ''));
    else if (!o.q) c.err.write(`wget: ${size(Number(r.size) || 0, true)} kept as ${save}\n`);
  });
  cmd('open', "open file|link: a file shows the phone's share list (the user picks the app to open it in); a link opens in the phone's app for it", async (c) => {
    const what = c.args.filter((x) => !x.startsWith('-'))[0];
    if (!what) throw new Fail('name a file or a link');
    if (/^[a-z][a-z0-9+.-]*:/i.test(what) && !what.startsWith('/')) {
      if (installLink(what)) throw new Fail('to hand over an app, put its .ipa or .apk in /Downloads and open the file: the user picks the app in the share list');
      await c.sh.permit('open', what);
      await c.sh.app('open', { url: what }, 30000);
      c.say(`Opened on the phone: ${what}\n`);
      return 0;
    }
    const a = c.sh.abs(what);
    const st = await c.sh.stat(a);
    if (!st || st.dir) throw new Fail(`${what}: no such file${outside(a)}`);
    await c.sh.permit('open', a);
    await c.sh.app('open', { path: c.sh.rel(a) }, 30000);
    c.say(`The share list is open on the phone for ${a}: the user picks where it goes.\n`);
  });

  root.PGShell = {
    session: (io, o) => new Session(io, o),
    commands: () => Object.keys(COMMANDS).sort(),
    help: (n) => HELP[n],
    installLink,
    inflate: (b) => inflate(b).bytes,
    gunzip,
    gzip,
    crc32,
    md5,
    parse,
  };
})(typeof window !== 'undefined' ? window : globalThis);
