/*
 * play_phone.js: the phone, stood in for, when a plugin is played on the computer (play.py, 0.0.41). It goes in each
 * page before PocketGod's own part of a plugin (src/app-bridge.js, the very script a phone puts in), and answers what
 * that asks: its files and store kept in the page's session, its motion as the play turns the phone, the readings the
 * play was given (answers), a refusal for everything else, as a phone that says no would. window.__play is for play.py
 * alone: find (where a thing is), layout (what is cut off or lies over something), turn, call.
 */
(function () {
  'use strict';
  const P = window.__PLAY; delete window.__PLAY;
  window.__PG_APP = P.app;
  let kept = {};
  try { kept = JSON.parse(sessionStorage.getItem('__play') || '{}'); } catch (e) { kept = {}; }
  const keep = () => { try { sessionStorage.setItem('__play', JSON.stringify(kept)); } catch (e) { /* over 5 MB: this page only */ } };
  const files = kept.files = kept.files || {}, store = kept.store = kept.store || {};
  let motionOn = false, gravity = kept.gravity || [0, -1, 0];      // (a page opened again is held the way it was)
  const at = (p) => { const s = String(p || ''); const out = []; for (const x of ((s[0] === '/' ? '' : `Apps/${P.app.id}/`) + s).split('/')) { if (x === '..') out.pop(); else if (x && x !== '.') out.push(x); } return out.join('/'); };
  const yes = (value) => ({ ok: true, value }), no = (text, code) => ({ ok: false, text, code });
  const b64 = (s) => btoa(unescape(encodeURIComponent(s))), un64 = (s) => { try { return decodeURIComponent(escape(atob(s))); } catch (e) { return atob(s); } };

  function answer(op, a) {
    if (op === 'permissions') { const r = {}; for (const k of ['files', 'terminal', 'location', 'sensors', 'network', 'bluetooth', 'traffic', 'nfc', 'web', 'camera', 'microphone', 'notifications', 'open', 'crashes', 'apps']) r[k] = 'on'; return yes(r); }
    if (op === 'motion') { motionOn = !!a.on; return yes(motionOn); }
    if (op === 'store') {
      if (a.get !== undefined) return yes(a.get in store ? store[a.get] : null);
      if (a.set !== undefined) { store[a.set] = a.value; keep(); return yes(true); }
      if (a.remove !== undefined) { delete store[a.remove]; keep(); return yes(true); }
      return yes(Object.assign({}, store));
    }
    if (op === 'files') {
      const p = at(a.path), under = Object.keys(files).filter((k) => k.startsWith(p + '/'));
      if (a.op === 'read') return p in files ? yes(a.as === 'base64' ? files[p] : un64(files[p])) : no('No such file.');
      if (a.op === 'write' || a.op === 'append') {
        const now = a.as === 'base64' ? atob(a.data) : unescape(encodeURIComponent(a.text));
        files[p] = btoa((a.op === 'append' && p in files ? atob(files[p]) : '') + now); keep(); return yes(true);
      }
      if (a.op === 'list') { const seen = {}; for (const k of under) { const r = k.slice(p.length + 1), n = r.split('/')[0]; seen[n] = { name: n, dir: r.includes('/'), size: r.includes('/') ? 0 : atob(files[k]).length, mtime: 0 }; } return yes(Object.values(seen)); }
      if (a.op === 'stat') return p in files ? yes({ dir: false, size: atob(files[p]).length, mtime: 0 }) : under.length ? yes({ dir: true, size: 0, mtime: 0 }) : no('No such file or folder.');
      if (a.op === 'mkdir') return yes(true);
      if (a.op === 'move' || a.op === 'copy') { const t = at(a.to); if (!(p in files)) return no('No such file.'); files[t] = files[p]; if (a.op === 'move') delete files[p]; keep(); return yes(true); }
      if (a.op === 'remove') { delete files[p]; for (const k of under) delete files[k]; keep(); return yes(true); }
    }
    if (op === 'phone') {
      const what = String(a.what || '').replace(/^phone_/, '');
      if (what in P.answers) return yes(P.answers[what]);
      if (what === 'haptic' || what === 'notify') return yes(true);
      return no(`The phone says no to ${what} (played on the computer: give it in answers to have it).`, 'no');
    }
    if (op === 'ask' && 'ask' in P.answers) return yes(P.answers.ask);
    if (op === 'models' || (op === 'apps' && a.op === 'list')) return yes([]);
    if (op === 'close') return yes(true);
    return no(`Not here: ${op} (played on the computer).`, 'no');
  }
  /* what listens for a touch can be touched: a game's own pads are rarely buttons */
  const touched = new WeakSet(), add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type) {
    if (this instanceof Element && /^(click|pointerdown|touchstart|mousedown)$/.test(type)) touched.add(this);
    return add.apply(this, arguments);
  };
  const driven = {};
  window.PocketGodApp = Object.freeze({ post(s) {
    const m = JSON.parse(s);
    if (m.op === 'driven') { const f = driven[m.args.req]; delete driven[m.args.req]; if (f) f(m.args); return; }
    if (m.req) setTimeout(() => window.__pg && window.__pg.answer(m.req, answer(m.op, m.args || {})), 15);
  } });
  setInterval(() => { if (motionOn && window.__pg) window.__pg.event('motion', { gravity: gravity.slice(), rotation: [0, 0, 0], at: Date.now() }); }, 33);
  window.addEventListener('load', () => setTimeout(() => window.__pg && window.__pg.event('show'), 50));

  /* ---- for play.py */
  const TAP = 'a[href],button,input,select,textarea,summary,[role=button],[role=tab],[role=switch],[role=checkbox],[onclick]';
  const mine = (e) => e.matches(TAP) || (touched.has(e) && area(e.getBoundingClientRect()) < innerWidth * innerHeight * 0.25);
  const tapping = (e) => { for (let x = e; x; x = x.parentElement) if (mine(x)) return x; return null; };
  const name = (e) => {
    const t = (e.getAttribute('aria-label') || e.innerText || e.value || e.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const c = typeof e.className === 'string' ? e.className.trim().split(/\s+/)[0] : '';
    return (e.id ? '#' + e.id : c ? '.' + c : e.tagName.toLowerCase()) + (t ? ` "${t}"` : '');
  };
  function clear(e) {                                             // (its box, when it can be seen)
    const r = e.getBoundingClientRect();
    if (r.width < 3 || r.height < 3) return null;
    for (let x = e; x && x.nodeType === 1; x = x.parentElement) {
      const s = getComputedStyle(x);
      if (s.display === 'none' || (x === e && s.visibility === 'hidden') || Number(s.opacity) < 0.05) return null;
    }
    return r;
  }
  /* the part of its box that shows: what a list has scrolled out of sight lies over nothing */
  function shown(e, r) {
    let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
    for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(x).overflow)) {
      const b = x.getBoundingClientRect();
      left = Math.max(left, b.left); top = Math.max(top, b.top); right = Math.min(right, b.right); bottom = Math.min(bottom, b.bottom);
    }
    return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  }
  /* The class names both the kit's sheet and the plugin's own style: such a thing gets both looks at once. */
  function clashes() {
    const kit = new Set(), own = new Set();
    for (const s of document.styleSheets) {
      let rules = []; try { rules = s.cssRules; } catch (e) { continue; }
      const into = /(^|\/)kit\//.test((s.href || '').replace(location.origin, '')) ? kit : own;
      const read = (list) => { for (const r of list) { if (r.cssRules && r.cssRules.length && !r.selectorText) read(r.cssRules); if (r.selectorText) for (const one of r.selectorText.split(',')) { const m = /^\.([\w-]+)$/.exec(one.trim().split(/[\s>+~]+/).pop().replace(/::?[\w-]+(\([^)]*\))?/g, '')); if (m) into.add(m[1]); } } };
      read(rules);
    }
    return Array.from(own).filter((c) => kit.has(c) && document.getElementsByClassName(c).length);
  }
  const area = (r) => r.width * r.height, W = () => P.size[0], H = () => P.size[1];      // (a page too wide zooms out: the phone's own width counts)
  /* a thing over the middle of the page's box that hides what is under it */
  function hidden(e, r) {
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x >= W() || y >= H()) return '';
    for (const o of document.elementsFromPoint(x, y)) {
      if (o === e || e.contains(o)) return '';
      if (o.contains(e)) return '';
      const s = getComputedStyle(o), a = /rgba\(.*, ?([\d.]+)\)/.exec(s.backgroundColor);
      if (s.backgroundImage !== 'none' || (s.backgroundColor !== 'transparent' && (!a || Number(a[1]) > 0.6)) || /^(CANVAS|IMG|VIDEO)$/.test(o.tagName)) return o;
    }
    return '';
  }
  /* whether it can be scrolled into sight: across, only in something that scrolls across; up and down, by the page too */
  function scrolls(e, way) {
    for (let x = e.parentElement; x && x !== document.documentElement; x = x.parentElement) if (/auto|scroll/.test(getComputedStyle(x)['overflow' + way])) return true;
    return way === 'Y' && !/hidden|clip/.test(getComputedStyle(document.body).overflowY + getComputedStyle(document.documentElement).overflowY) && document.documentElement.scrollHeight > document.documentElement.clientHeight + 2;
  }
  function things() {
    const out = [];
    for (const e of document.querySelectorAll('body *')) {
      const own = Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.nodeValue.trim());
      const drawn = /^(IMG|CANVAS|VIDEO|svg)$/.test(e.tagName);
      const s = getComputedStyle(e), leaf = !e.children.length && (s.backgroundImage !== 'none' || s.clipPath !== 'none' || s.maskImage && s.maskImage !== 'none' || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent'));
      const tap = mine(e);
      if (!own && !drawn && !tap && !leaf) continue;
      if (tapping(e.parentElement)) continue;     // (a part of a button: the button counts)
      const r = clear(e);
      if (!r || area(r) > W() * H() * 0.5 || hidden(e, r)) continue;
      const v = shown(e, r);
      if (v.width < 1 || v.height < 1) continue;
      out.push({ e, r, v, tap, group: tap ? e : e.parentElement });
    }
    return out;
  }
  window.__play = {
    find(t) {
      let e = null;
      const all = Array.from(document.querySelectorAll('body *')).filter((x) => mine(x) && clear(x));
      if (typeof t === 'number') e = this.last[t - 1];
      else {
        try { e = Array.from(document.querySelectorAll(t)).find((x) => clear(x)) || null; } catch (x) { e = null; }
        const w = String(t).toLowerCase(), says = (x) => (x.getAttribute('aria-label') || x.innerText || x.value || '').trim().toLowerCase();
        if (!e) e = all.find((x) => says(x) === w) || all.find((x) => says(x).includes(w));
      }
      if (!e || !clear(e)) return null;
      let r = e.getBoundingClientRect();
      const v = shown(e, r);                                      // (out of sight in its list: brought into it, as a finger would)
      if (r.bottom < 0 || r.top > H() || area(v) < area(r) * 0.5) { e.scrollIntoView({ block: 'center' }); r = e.getBoundingClientRect(); }
      const x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
      return { x, y, under: top && top !== e && !e.contains(top) && !top.contains(e) ? name(top) : '' };
    },
    last: [],
    layout() {
      const all = things(), faults = [], told = new Set();
      const say = (k, s) => { if (!told.has(k)) { told.add(k); faults.push(s); } };
      for (const { e, r, group } of all) {
        const across = Math.max(-r.left, r.right - W()), down = Math.max(-r.top, r.bottom - H());
        const cut = Math.max(scrolls(e, 'X') ? 0 : across, scrolls(e, 'Y') ? 0 : down);
        const gone = r.right <= 0 || r.bottom <= 0 || r.left >= W() || r.top >= H();
        if (cut > 3) say('cut' + name(group), `${name(e)} is ${gone ? 'wholly off the screen' : `cut off by the edge, ${Math.round(cut)} points of it`}.`);
      }
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        if (a.group === b.group || a.e.contains(b.e) || b.e.contains(a.e)) continue;
        const w = Math.min(a.v.right, b.v.right) - Math.max(a.v.left, b.v.left), h = Math.min(a.v.bottom, b.v.bottom) - Math.max(a.v.top, b.v.top);
        if (w < 3 || h < 3 || w * h < 0.12 * Math.min(area(a.v), area(b.v))) continue;
        const na = a.tap ? name(a.e) : `a part of ${name(a.group)}`, nb = b.tap ? name(b.e) : `a part of ${name(b.group)}`;
        say('over' + name(a.group) + name(b.group), `${na} and ${nb} lie over one another.`);
      }
      this.last = all.filter((x) => x.tap).map((x) => x.e);
      // a control that shows only once its box is scrolled: a list may be so; a panel's own buttons should not
      const below = all.length ? Array.from(document.querySelectorAll('button,[role=button]')).filter((e) => {
        const r = clear(e); if (!r) return false; const v = shown(e, r);
        return area(v) < area(r) * 0.6 && scrolls(e, 'Y');
      }).slice(0, 3).map(name) : [];
      return { faults, below, clash: clashes(), tap: this.last.map((e, i) => `[${i + 1}] ${name(e)}`) };
    },
    turn(side) { gravity = kept.gravity = side ? [side, 0, 0] : [0, -1, 0]; keep(); },
    call(what, args) {
      return new Promise((go, bad) => {
        const req = 'p' + Math.random();
        driven[req] = (a) => (a.ok ? go(a.value) : bad(new Error(a.text)));
        window.__pg.drive(req, { call: what, args });
        setTimeout(() => bad(new Error('no answer in 25 s')), 25000);
      });
    },
  };
})();
