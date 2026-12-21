/*
 * PocketGod's side in an app it houses (0.0.30, docs/apps.md): window.pocketgod, put in by PocketGod's app on the phone
 * before the app's own scripts run (at the top of the page it serves from the app's folder, Apps/<id>/), with
 * window.__PG_APP = {id, name, version} just before it. An app reaches PocketGod only through this, and PocketGod
 * reaches the app only through this: the app's own web view, at its own address, never sees PocketGod's page, its key
 * or another app.
 *
 * An app has all PocketGod has: every tool PocketGod gives agents on the phone, its shell, its web requests, and the
 * other apps. Each asks the user first unless that app
 * is let use it (its page in PocketGod: Apps > the app > May use; at first as for agents). Its own folder is its own.
 *
 *   pocketgod.app                      {id, name, version}
 *   pocketgod.phone(what, args)        a phone tool, by the agents' name with or without phone_: 'location',
 *                                      'sensors', 'network', 'bluetooth' ({seconds}), 'traffic' ({seconds}), 'nfc' ({why}), 'fetch',
 *                                      'shell' ({command}), 'photo' ({why}), 'record' ({seconds, why}), 'notify'
 *                                      ({title, text, after}), 'open' ({url} or {path}), 'crashes' ({name, app}),
 *                                      'haptic' ({kind}); its answer as data (the phone's own fields)
 *   pocketgod.location() .sensors() .network() .bluetooth(seconds) .traffic({seconds}) .nfc(why) .notify(title, text, after)
 *            .open(url or {path}) .haptic(kind) .crashes({name, app})
 *                                      the same, by name; traffic (0.0.36): which app talks to which server,
 *                                      {how: 'connections' (an iPhone: each connection) or 'lookups' (Android: each
 *                                      name an app looks up), since, flows: [{app, id, proto, host, address, port,
 *                                      addresses, state, rx, tx, count, first, last, open, via}]}
 *   pocketgod.fetch(url, {method, headers, body, as, save})
 *                                      a web request made by the phone itself (no browser's rules between):
 *                                      {status, statusText, url, headers, size, text} (base64 for as: 'base64';
 *                                      save: a path, the whole kept there, saved: its path)
 *   pocketgod.shell(command)           PocketGod's shell, a session of its own, first in its own folder:
 *                                      {out, err, code, cwd}
 *   pocketgod.photo(why) .record(seconds, why)
 *                                      PocketGod's camera or recorder sheet, the user taking it; kept in its folder:
 *                                      {path: 'data/photo-....jpg', size, type, width, height}
 *   pocketgod.files.read(path, {as}) .write(path, data, {as}) .append(path, data, {as}) .list(path) .stat(path)
 *            .mkdir(path) .move(from, to) .copy(from, to) .remove(path)
 *                                      a path is in its own folder, or starts with / (/Downloads, /Apps/<id>/...,
 *                                      /PocketGod); as: 'base64' for bytes; remove: to PocketGod's Trash
 *   pocketgod.apps.list() .open(id) .look(id) .do(id, actions) .call(id, name, args) .logs(id, lines) .reload(id)
 *            .unload(id)               the other apps, as agents have them; call: one of its actions, its answer
 *   pocketgod.ask(prompt, {system, messages, model, onText, max_tokens, temperature})
 *                                      the user's own model, on the computer, through PocketGod's connection: its
 *                                      answer's text (onText gets it as it comes). prompt: words, or leave it out and
 *                                      give messages ([{role, content}]).
 *   pocketgod.models()                 the models it can ask: [{id, name, chosen}]
 *   pocketgod.store.get(key) .set(key, value) .remove(key) .all()
 *                                      what it keeps: data/store.json in its folder (agents read it there)
 *   pocketgod.permissions()            what it may use: {files: 'on', location: 'ask', ...}
 *   pocketgod.action(name, about, fn)  something agents and other apps may do in it (phone_app_do {call: name, args};
 *                                      pocketgod.apps.call); fn(args) may return a value (or a promise of one)
 *   pocketgod.on(event, fn)            'show' and 'hide' (its view, as you go to and from it); 'motion' (0.0.34): the
 *                                      phone's motion, live, up to 30 times a second while its view is in sight:
 *                                      fn({gravity: [x, y, z] in g, rotation: [x, y, z] in radians a second, at}), in
 *                                      the phone's own axes (x across its screen, y up it, z out of it), the same on
 *                                      both phones; as Sensors and battery allows (On at first)
 *   pocketgod.off(event, fn)           that one no longer called (the last for 'motion': PocketGod stops reading it)
 *   pocketgod.motion(fn)               on('motion', fn), and a promise: true once it comes, refused if it may not
 *   pocketgod.context(fn)              (0.0.35) what it would tell its chat's agent about what is open now: fn()
 *                                      gives a value (or a promise of one), read each time a message is sent from its
 *                                      chat, at most 2 s; JSON-able, kept short (about 1,500 characters are sent)
 *   pocketgod.log(...)  pocketgod.close()
 *
 * What it says goes to its logs (logs/<yyyy-mm-dd>.log in its folder): console.log, info, warn, error and debug, each
 * error thrown and not caught, each promise refused and not caught, each file it couldn't load. navigator.geolocation
 * is PocketGod's location (asked the same way). alert, confirm and prompt show as PocketGod's own sheets (its app on
 * the phone hands them to PocketGod's page, which shows them over the app and gives back the answer). So do (0.0.31)
 * the pickers of its lists (<select>) and of its date, time, date-and-time, month, week and color fields: a tap on one
 * opens PocketGod's picker, the same on both phones, and what is chosen goes into the field with its input and change
 * events, as the phone's own picker would put it (showPicker() opens it too).
 *
 * For agents on the computer (phone_app_look, phone_app_do), PocketGod asks it through __pg.drive: what is on its
 * screen now, as numbered lines (look); taps, typing, keys, scrolling, waiting, an action, JavaScript (do). For a
 * message sent from its chat (0.0.35), what is in sight of its screen, what it says is open (context) and its actions
 * (situation).
 */
(function () {
  'use strict';
  if (window.pocketgod) return;
  const APP = Object.freeze(Object.assign({ id: '', name: '', version: '' }, window.__PG_APP || {}));

  /* To PocketGod: its app's message handler (an iPhone), its interface (Android); a page holding the app in a frame
     (the checks' stand-in) hears it as a message. */
  function send(m) {
    let s;
    try { s = JSON.stringify(m); } catch (e) { s = JSON.stringify({ op: 'log', args: { level: 'error', text: 'PocketGod: a message that is not JSON' } }); }
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pgapp) window.webkit.messageHandlers.pgapp.postMessage(s);
      else if (window.PocketGodApp && window.PocketGodApp.post) window.PocketGodApp.post(s);
      else if (window.parent && window.parent !== window) window.parent.postMessage({ pgapp: s }, '*');
    } catch (e) { /* PocketGod is gone */ }
  }

  let count = 0;
  const waiting = new Map();
  function ask(op, args, onPart) {
    return new Promise((resolve, reject) => {
      const req = 'q' + (++count);
      waiting.set(req, { resolve, reject, onPart });
      send({ req, op, args: args || {} });
    });
  }

  /* ---- what it says, to its logs: a line at a time, 200 a second at most */
  const shown = (v) => {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return v.stack && v.stack.indexOf(v.message) >= 0 ? v.stack : `${v.name}: ${v.message}${v.stack ? '\n' + v.stack : ''}`;
    if (v === undefined) return 'undefined';
    if (typeof v === 'function') return `function ${v.name || ''}`;
    try {
      const seen = new WeakSet();
      return JSON.stringify(v, (k, x) => {
        if (x && typeof x === 'object') { if (seen.has(x)) return '(seen)'; seen.add(x); }
        if (x instanceof Element) return `<${x.tagName.toLowerCase()}${x.id ? '#' + x.id : ''}>`;
        return x;
      });
    } catch (e) { return String(v); }
  };
  let second = 0, said = 0, left = 0;
  function line(level, text) {
    const now = Math.floor(Date.now() / 1000);
    if (now !== second) {
      if (left) send({ op: 'log', args: { level: 'warn', text: `(${left} lines left out: more than 200 a second)` } });
      second = now; said = 0; left = 0;
    }
    if (++said > 200) { left++; return; }
    send({ op: 'log', args: { level, text: String(text).slice(0, 8000) } });
  }
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    const was = console[level];
    console[level] = function () {
      try { line(level, Array.prototype.map.call(arguments, shown).join(' ')); } catch (e) { /* never in its way */ }
      return was ? was.apply(console, arguments) : undefined;
    };
  }
  window.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t !== window && (t.src || t.href)) { line('error', `Couldn't load ${t.src || t.href} (<${String(t.tagName || '').toLowerCase()}>)`); return; }
    const where = e.filename ? ` (${String(e.filename).replace(/^[a-z]+:\/\/[^/]+\//, '')}:${e.lineno}:${e.colno})` : '';
    line('error', `${e.message || 'An error'}${where}${e.error && e.error.stack ? '\n' + e.error.stack : ''}`);
  }, true);
  window.addEventListener('unhandledrejection', (e) => line('error', 'A promise refused, not caught: ' + shown(e.reason)));

  /* ---- what PocketGod sends it */
  const handlers = {};
  const actions = new Map();
  let contextFn = null;                              // (0.0.35: pocketgod.context)
  let motionAsked = null;
  const asData = (v) => { try { return v === undefined ? null : JSON.parse(JSON.stringify(v)); } catch (e) { return shown(v); } };
  let refs = [];
  window.__pg = Object.freeze({
    /* The answer to one of its requests: {ok, value} or {ok: false, text}; {part} on the way (ask's words). */
    answer(req, a) {
      const w = waiting.get(req);
      if (!w) return;
      a = a || {};
      if (a.part !== undefined) { if (w.onPart) { try { w.onPart(String(a.part)); } catch (e) { line('error', shown(e)); } } return; }
      waiting.delete(req);
      if (a.ok === false) { const e = new Error(a.text || 'PocketGod said no.'); e.code = a.code || 'refused'; w.reject(e); } else w.resolve(a.value);
    },
    event(name, data) { for (const f of handlers[name] || []) { try { f(data); } catch (e) { line('error', shown(e)); } } },
    drive(req, d) {
      d = d || {};
      if (d.situation) {                             // (0.0.35: a message sent from its chat)
        situation().then((v) => send({ op: 'driven', args: { req, ok: true, value: v } }),
          (e) => send({ op: 'driven', args: { req, ok: false, text: e && e.message ? e.message : String(e) } }));
        return;
      }
      if (d.call !== undefined) {                    // (an action, its answer as data: pocketgod.apps.call)
        Promise.resolve().then(() => {
          const x = actions.get(String(d.call));
          if (!x) throw new Error(`It has no action ${d.call}${actions.size ? ': ' + Array.from(actions.keys()).join(', ') : ' (none)'}.`);
          return x.fn(d.args);
        }).then((v) => send({ op: 'driven', args: { req, ok: true, value: asData(v) } }),
          (e) => send({ op: 'driven', args: { req, ok: false, text: e && e.message ? e.message : String(e) } }));
        return;
      }
      drive(d).then((text) => send({ op: 'driven', args: { req, ok: true, text } }),
        (e) => send({ op: 'driven', args: { req, ok: false, text: e && e.message ? e.message : String(e) } }));
    },
  });

  /* ---- for agents: what is on its screen now, as lines they read (look), and what they do in it (do) */
  const TAPPED = 'a[href], button, input, select, textarea, summary, label[for], [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=option], [role=slider], [contenteditable=""], [contenteditable=true], [onclick], [tabindex]:not([tabindex="-1"])';
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE', 'BR', 'WBR']);
  const clean = (s, n) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
  function seen(e) {
    const r = e.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) return null;
    const s = getComputedStyle(e);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.02) return null;
    return r;
  }
  function named(e) {
    const t = e.tagName;
    const label = e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || '';
    if (t === 'INPUT' || t === 'TEXTAREA') return clean(label || e.placeholder || e.name || e.title || '', 80);
    if (t === 'SELECT') return clean(label || e.name || '', 80);
    if (t === 'IMG') return clean(e.alt || e.title || '', 80);
    return clean(label || e.innerText || e.textContent || e.title || e.value || (e.querySelector('img') && e.querySelector('img').alt) || '', 100);
  }
  function kind(e) {
    const role = e.getAttribute('role');
    if (role) return role;
    const t = e.tagName;
    if (t === 'A') return 'link';
    if (t === 'INPUT') { const ty = (e.type || 'text').toLowerCase(); return ty === 'checkbox' || ty === 'radio' || ty === 'range' || ty === 'button' || ty === 'submit' || ty === 'reset' ? ty : `input (${ty})`; }
    if (t === 'TEXTAREA') return 'text box';
    if (t === 'SELECT') return 'list';
    if (t === 'SUMMARY') return 'fold';
    if (t === 'LABEL') return 'label';
    if (e.isContentEditable) return 'text box';
    return t === 'BUTTON' ? 'button' : 'tappable ' + t.toLowerCase();
  }
  function state(e) {
    const out = [];
    const t = e.tagName;
    if (t === 'INPUT' && (e.type === 'checkbox' || e.type === 'radio')) out.push(e.checked ? 'on' : 'off');
    else if (t === 'INPUT' || t === 'TEXTAREA') out.push(`value "${clean(e.value, 120)}"`);
    else if (t === 'SELECT') out.push(`chosen "${clean(e.options[e.selectedIndex] ? e.options[e.selectedIndex].text : '', 60)}" of ${e.options.length}`);
    if (e.disabled) out.push('off (disabled)');
    if (e.getAttribute('aria-checked')) out.push(e.getAttribute('aria-checked') === 'true' ? 'on' : 'off');
    if (e.getAttribute('aria-selected') === 'true') out.push('chosen');
    if (e.getAttribute('aria-expanded')) out.push(e.getAttribute('aria-expanded') === 'true' ? 'open' : 'closed');
    if (document.activeElement === e) out.push('focused');
    return out.join(', ');
  }
  function ownText(e) {
    let t = '';
    for (const n of e.childNodes) if (n.nodeType === 3) t += n.nodeValue;
    return clean(t, 160);
  }
  /* (0.0.35) For a message from its chat: the lines of its screen in sight now (a look's, numbered as one), how many
     more there are above and below, what it says is open (pocketgod.context, at most 2 s), and its actions. */
  async function situation() {
    const all = look().split('\n\n');
    const lines = (all.slice(1).join('\n\n') || '').split('\n');
    const seen = lines.filter((l) => !/ \((?:above|below): scroll (?:up|down)\)$/.test(l));
    const out = { head: all[0].split('\n')[0], seen: seen.join('\n'), above: lines.filter((l) => / \(above: scroll up\)$/.test(l)).length,
      below: lines.filter((l) => / \(below: scroll down\)$/.test(l)).length, context: null,
      actions: Array.from(actions, ([n, a]) => ({ name: n, about: a.about })) };
    if (contextFn) {
      try {
        const v = await Promise.race([Promise.resolve().then(() => contextFn()), new Promise((go) => setTimeout(() => go(undefined), 2000))]);
        out.context = asData(v === undefined ? null : v);
      } catch (e) {
        out.context = { error: e && e.message ? e.message : String(e) };
      }
    }
    return out;
  }
  function look() {
    refs = [];
    const lines = [];
    const vh = window.innerHeight, vw = window.innerWidth;
    const where = (r) => (r.bottom < 0 ? ' (above: scroll up)' : r.top > vh ? ' (below: scroll down)' : '');
    let most = 260, more = 0;
    const add = (s) => { if (lines.length < most) lines.push(s); else more++; };
    const walk = (e, depth) => {
      if (SKIP.has(e.tagName)) return;
      if (e.tagName === 'svg' && !e.getAttribute('aria-label')) return;
      const r = seen(e);
      if (!r) { if (getComputedStyle(e).display === 'none') return; }
      if (r && e.matches(TAPPED) && !(e.tagName === 'INPUT' && e.type === 'hidden')) {
        refs.push(e);
        const s = state(e);
        add(`[${refs.length}] ${kind(e)} "${named(e)}"${s ? ' ' + s : ''}${where(r)}`);
        if (e.tagName !== 'LABEL' && e.tagName !== 'SUMMARY') return;     // (what is inside it is its name)
      } else if (r) {
        const t = e.tagName;
        if (/^H[1-6]$/.test(t)) { add(`${'#'.repeat(Number(t[1]))} ${clean(e.innerText, 160)}${where(r)}`); return; }
        if (t === 'IMG') { add(`picture "${named(e)}" ${Math.round(r.width)}x${Math.round(r.height)}${where(r)}`); return; }
        if (t === 'CANVAS') { add(`canvas ${Math.round(r.width)}x${Math.round(r.height)} (drawn: phone_app_look's picture shows it)${where(r)}`); return; }
        if (t === 'VIDEO' || t === 'AUDIO') { add(`${t.toLowerCase()} ${e.paused ? 'paused' : 'playing'} at ${Math.round(e.currentTime || 0)} s of ${Math.round(e.duration || 0)} s${where(r)}`); return; }
        const own = ownText(e);
        if (own) add(`${own}${where(r)}`);
      }
      for (const k of e.children) walk(k, depth + 1);
      if (e.shadowRoot) for (const k of e.shadowRoot.children) walk(k, depth + 1);
    };
    if (document.body) walk(document.body, 0);
    const head = [`${document.title || APP.name || 'This app'} (${location.pathname.replace(/^\//, '') || 'index.html'}): ${vw}x${vh}, `
      + `scrolled ${Math.round(window.scrollY)} of ${Math.max(0, Math.round(document.documentElement.scrollHeight - vh))}`];
    const focused = document.activeElement && document.activeElement !== document.body ? refs.indexOf(document.activeElement) : -1;
    if (focused >= 0) head.push(`focused: [${focused + 1}]`);
    if (actions.size) head.push('its actions (phone_app_do {call}): ' + Array.from(actions, ([n, a]) => (a.about ? `${n} (${a.about})` : n)).join('; '));
    if (more) lines.push(`(${more} more lines left out)`);
    return head.join('\n') + '\n\n' + (lines.join('\n') || '(nothing on its screen)');
  }
  function target(x) {
    if (typeof x === 'number' || /^\d+$/.test(String(x))) {
      const e = refs[Number(x) - 1];
      if (!e) throw new Error(`There is no [${x}]: look first (phone_app_look), the numbers are those of the last look.`);
      if (!e.isConnected) throw new Error(`[${x}] is no longer on its screen: look again.`);
      return e;
    }
    if (x && typeof x === 'object' && Number.isFinite(Number(x.x)) && Number.isFinite(Number(x.y))) {
      const e = document.elementFromPoint(Number(x.x), Number(x.y));
      if (!e) throw new Error(`Nothing at ${x.x}, ${x.y}.`);
      return e;
    }
    const e = document.querySelector(String(x));
    if (!e) throw new Error(`Nothing matches ${x}.`);
    return e;
  }
  const frame = () => new Promise((go) => requestAnimationFrame(() => setTimeout(go, 30)));
  const wait = (ms) => new Promise((go) => setTimeout(go, ms));
  function tap(e) {
    const r0 = e.getBoundingClientRect();
    if (r0.bottom < 0 || r0.top > window.innerHeight) e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, view: window, button: 0 };
    const P = window.PointerEvent || MouseEvent;
    e.dispatchEvent(new P('pointerdown', Object.assign({ pointerId: 1, isPrimary: true, pointerType: 'touch' }, o)));
    e.dispatchEvent(new MouseEvent('mousedown', o));
    if (typeof e.focus === 'function' && (e.matches('input, select, textarea, button, a, [tabindex], [contenteditable]'))) e.focus();
    e.dispatchEvent(new P('pointerup', Object.assign({ pointerId: 1, isPrimary: true, pointerType: 'touch' }, o)));
    e.dispatchEvent(new MouseEvent('mouseup', o));
    e.click();
  }
  function setValue(e, v) {
    const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : e.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const d = Object.getOwnPropertyDescriptor(proto, 'value');
    if (d && d.set) d.set.call(e, v); else e.value = v;
    e.dispatchEvent(new Event('input', { bubbles: true }));
    e.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function key(name) {
    const e = document.activeElement || document.body;
    const o = { key: name, code: name.length === 1 ? 'Key' + name.toUpperCase() : name, bubbles: true, cancelable: true, composed: true };
    const go = e.dispatchEvent(new KeyboardEvent('keydown', o));
    e.dispatchEvent(new KeyboardEvent('keyup', o));
    if (!go) return;
    if (name === 'Enter' && e.form && e.tagName === 'INPUT') {
      if (e.form.requestSubmit) e.form.requestSubmit(); else e.form.submit();
    } else if (name === 'Tab') {
      const all = Array.from(document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.disabled && seen(x));
      const k = all.indexOf(e);
      if (all.length) all[(k + 1) % all.length].focus();
    }
  }
  async function js(code) {
    let f;
    try { f = new Function(`return (async () => (${code}\n))()`); } catch (e) { f = new Function(`return (async () => {${code}\n})()`); }
    const v = await f.call(window);
    if (v === undefined) return '(nothing came back)';
    const t = shown(v);
    return t.length > 20000 ? t.slice(0, 20000) + `\n(... cut at 20000 of ${t.length} characters)` : t;
  }
  async function act(a) {
    if (a.tap !== undefined) { const e = target(a.tap); tap(e); return `tapped ${kind(e)} "${named(e)}"`; }
    if (a.type !== undefined) {
      const e = a.into !== undefined ? target(a.into) : document.activeElement;
      if (!e || e === document.body) throw new Error('Nothing to type into: give "into", or tap a field first.');
      if (typeof e.focus === 'function') e.focus();
      if (e.isContentEditable) {
        if (!a.add) e.textContent = '';
        document.execCommand('insertText', false, String(a.type));
      } else setValue(e, (a.add ? e.value : '') + String(a.type));
      return `typed into ${kind(e)} "${named(e)}"`;
    }
    if (a.key !== undefined) { key(String(a.key)); return `pressed ${a.key}`; }
    if (a.choose !== undefined) {
      const e = target(a.into !== undefined ? a.into : a.choose);
      if (e.tagName !== 'SELECT') throw new Error('Only a list (select) is chosen in: tap the others.');
      const want = String(a.value !== undefined ? a.value : a.choose);
      const o = Array.from(e.options).find((x) => x.value === want || x.text.trim() === want);
      if (!o) throw new Error(`It has no "${want}": ${Array.from(e.options).map((x) => x.text.trim()).join(', ')}`);
      setValue(e, o.value);
      return `chose "${o.text.trim()}"`;
    }
    if (a.scroll !== undefined) {
      const s = a.scroll;
      if (s === 'down' || s === 'up') window.scrollBy(0, (s === 'down' ? 1 : -1) * Math.round(window.innerHeight * 0.8));
      else if (s === 'top' || s === 'bottom') window.scrollTo(0, s === 'top' ? 0 : document.documentElement.scrollHeight);
      else if (typeof s === 'object' && s && Number.isFinite(Number(s.y))) window.scrollTo(Number(s.x) || 0, Number(s.y));
      else target(s).scrollIntoView({ block: 'center' });
      return `scrolled to ${Math.round(window.scrollY)}`;
    }
    if (a.wait !== undefined) {
      if (Number.isFinite(Number(a.wait))) { await wait(Math.max(0, Math.min(10000, Number(a.wait)))); return `waited ${a.wait} ms`; }
      const end = Date.now() + 10000;
      while (!document.querySelector(String(a.wait))) { if (Date.now() > end) throw new Error(`${a.wait} didn't come within 10 s.`); await wait(100); }
      return `${a.wait} is there`;
    }
    if (a.call !== undefined) {
      const x = actions.get(String(a.call));
      if (!x) throw new Error(`It has no action ${a.call}${actions.size ? ': ' + Array.from(actions.keys()).join(', ') : ' (none)'}.`);
      const v = await x.fn(a.args === undefined ? {} : a.args);
      return `${a.call}: ${v === undefined ? 'done' : shown(v)}`;
    }
    if (a.js !== undefined) return `js: ${await js(String(a.js))}`;
    throw new Error(`Not an action: ${shown(a)} (tap, type, key, choose, scroll, wait, call, js).`);
  }
  async function drive(d) {
    if (d.look) return look();
    const did = [];
    const list = Array.isArray(d.do) ? d.do : [];
    for (let i = 0; i < list.length && i < 40; i++) {
      try {
        did.push(`${i + 1}. ${await act(list[i] || {})}`);
      } catch (e) {
        did.push(`${i + 1}. failed: ${e && e.message ? e.message : e}`);
        did.push(`(the rest not done)`);
        break;
      }
      await frame();
    }
    await frame();
    return `${did.join('\n') || '(nothing to do)'}\n\nNow:\n${look()}`;
  }

  /* ---- its lists and its date, time, date-and-time, month, week and color fields: PocketGod's own pickers (0.0.31),
     the same on both phones. On Android an app may run in a process of its own, drawn into PocketGod's window, where
     Android's own pickers can't open; so a tap on one asks PocketGod (pick), which shows its sheet over the app, and
     what is chosen goes in with input and change, as the phone's picker would put it. Only a person's tap opens one:
     agents choose and type (phone_app_do). */
  const PICKS = { date: 1, time: 1, 'datetime-local': 1, month: 1, week: 1, color: 1 };
  function pickable(e) {
    if (!e || e.disabled) return false;
    if (e.tagName === 'SELECT') return true;
    return e.tagName === 'INPUT' && !e.readOnly && !!PICKS[String(e.getAttribute('type') || '').toLowerCase()];
  }
  function pickFor(t) {
    const c = t && t.closest ? t.closest('select, input, label') : null;
    if (!c) return null;
    const e = c.tagName === 'LABEL' ? c.control : c;
    return pickable(e) ? e : null;
  }
  /* A field's label, without the words of the field itself (a label may hold its list, and so all its options). */
  function labelOf(e) {
    const l = e.labels && e.labels[0];
    if (!l) return '';
    const c = l.cloneNode(true);
    for (const k of c.querySelectorAll('select, input, textarea, button, datalist, output')) k.remove();
    return c.textContent;
  }
  let picking = false;
  function pickPut(e, kind, v) {
    const fire = () => { e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
    if (kind === 'list') {
      const on = new Set((Array.isArray(v) ? v : []).map(Number));
      if (!e.multiple) {
        const i = on.size ? Array.from(on)[0] : -1;
        if (i >= 0 && i < e.options.length && e.selectedIndex !== i) { e.selectedIndex = i; fire(); }
        return;
      }
      let changed = false;
      Array.from(e.options).forEach((o, i) => { if (o.selected !== on.has(i)) { o.selected = on.has(i); changed = true; } });
      if (changed) fire();
      return;
    }
    const s = String(v == null ? '' : v);
    if (s !== e.value) setValue(e, s);
  }
  function openPick(e) {
    if (picking || !pickable(e)) return;
    const kind = e.tagName === 'SELECT' ? 'list' : String(e.getAttribute('type')).toLowerCase();
    const name = e.getAttribute('aria-label') || labelOf(e) || e.title || '';
    const a = { kind, name: clean(name, 60), required: !!e.required };
    if (kind === 'list') {
      a.multiple = !!e.multiple;
      a.options = Array.from(e.options).slice(0, 1000).map((o) => {
        const g = o.parentElement && o.parentElement.tagName === 'OPTGROUP' ? o.parentElement : null;
        return { text: clean(o.label || o.text, 120), on: o.selected, off: o.disabled || !!(g && g.disabled), group: g ? clean(g.label, 80) : '' };
      });
    } else {
      a.value = e.value;
      a.min = e.min || '';
      a.max = e.max || '';
      a.step = e.getAttribute('step') || '';
    }
    picking = true;
    ask('pick', a).then((v) => pickPut(e, kind, v), () => { /* put away: nothing changes */ }).then(() => { picking = false; });
  }
  let touchAt = null;
  document.addEventListener('touchstart', (ev) => {
    const t = ev.touches && ev.touches[0];
    touchAt = t && ev.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
  }, { capture: true, passive: true });
  document.addEventListener('touchend', (ev) => {
    const e = pickFor(ev.target);
    if (!e) return;
    const t = ev.changedTouches && ev.changedTouches[0];
    if (!touchAt || !t || Math.abs(t.clientX - touchAt.x) > 10 || Math.abs(t.clientY - touchAt.y) > 10) return;   // (a scroll that began on it)
    ev.preventDefault();                             // (no click, no focus: the phone's own picker never opens)
    openPick(e);
  }, { capture: true, passive: false });
  document.addEventListener('mousedown', (ev) => { if (pickFor(ev.target)) ev.preventDefault(); }, true);
  document.addEventListener('click', (ev) => {
    const e = pickFor(ev.target);
    if (!e) return;
    ev.preventDefault();
    if (ev.isTrusted) openPick(e);
  }, true);
  document.addEventListener('keydown', (ev) => {
    if (!pickable(ev.target)) return;
    const k = ev.key;
    if (k === 'F4' || (ev.altKey && (k === 'ArrowDown' || k === 'ArrowUp')) || (ev.target.tagName === 'SELECT' && (k === ' ' || k === 'Enter'))) {
      ev.preventDefault();
      openPick(ev.target);
    }
  }, true);
  for (const P of [window.HTMLInputElement, window.HTMLSelectElement]) {
    const was = P && P.prototype && P.prototype.showPicker;
    try {
      Object.defineProperty(P.prototype, 'showPicker', { configurable: true, writable: true,
        value: function showPicker() { if (pickable(this)) return openPick(this); if (was) return was.call(this); return undefined; } });
    } catch (e) { /* kept as it was */ }
  }

  /* ---- navigator.geolocation: PocketGod's own location, asked as the rest is */
  const num = (v) => (v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));
  const where = (a) => ({ coords: { latitude: Number(a.lat != null ? a.lat : a.latitude), longitude: Number(a.lon != null ? a.lon : a.longitude),
    accuracy: num(a.accuracy), altitude: a.altitude == null ? null : Number(a.altitude), altitudeAccuracy: num(a.altitudeAccuracy),
    heading: num(a.course != null ? a.course : a.heading), speed: num(a.speed) }, timestamp: Number(a.at) || Date.now() });
  const geo = {
    getCurrentPosition(ok, no) {
      ask('phone', { what: 'location' }).then((a) => ok && ok(where(a || {})), (e) => no && no({ code: 1, message: e.message, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
    },
    watchPosition(ok, no) {
      const id = setInterval(() => geo.getCurrentPosition(ok, no), 15000);
      geo.getCurrentPosition(ok, no);
      return id;
    },
    clearWatch(id) { clearInterval(id); },
  };
  try { Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true }); } catch (e) { /* kept as it was */ }

  /* ---- the app's own */
  const phone = (what, args) => ask('phone', { what, args: args || {} });
  const str = (v) => String(v == null ? '' : v);
  const put = (op, p, data, o) => (o && o.as === 'base64' ? { op, path: str(p), as: 'base64', data: str(data) } : { op, path: str(p), text: str(data) });
  window.pocketgod = Object.freeze({
    app: APP,
    phone,
    location: () => phone('location'),
    sensors: () => phone('sensors'),
    network: () => phone('network'),
    bluetooth: (seconds) => phone('bluetooth', { seconds }),
    traffic: (o) => phone('traffic', typeof o === 'number' ? { seconds: o } : o || {}),
    nfc: (why) => phone('nfc', { why }),
    notify: (title, text, after) => phone('notify', typeof title === 'object' && title ? title : { title, text, after }),
    open: (what) => phone('open', what && typeof what === 'object' ? what : { url: String(what || '') }),
    haptic: (k) => phone('haptic', { kind: k || 'light' }),
    crashes: (o) => phone('crashes', o || {}),
    fetch: (url, o) => phone('fetch', Object.assign({}, o || {}, { url: String(url || '') })),
    shell: (command) => phone('shell', { command: String(command == null ? '' : command) }),
    photo: (why) => phone('photo', { why: why || '' }),
    record: (seconds, why) => phone('record', { seconds, why: why || '' }),
    ask(prompt, o) {
      o = o || {};
      const args = { prompt: typeof prompt === 'string' ? prompt : '', system: o.system, messages: Array.isArray(prompt) ? prompt : o.messages,
        model: o.model, max_tokens: o.max_tokens, temperature: o.temperature };
      return ask('ask', args, o.onText);
    },
    models: () => ask('models'),
    store: Object.freeze({
      get: (k) => ask('store', { get: String(k) }),
      set: (k, v) => ask('store', { set: String(k), value: v === undefined ? null : v }),
      remove: (k) => ask('store', { remove: String(k) }),
      all: () => ask('store', {}),
    }),
    files: Object.freeze({
      read: (p, o) => ask('files', { op: 'read', path: str(p), as: o && o.as === 'base64' ? 'base64' : 'text' }),
      write: (p, data, o) => ask('files', put('write', p, data, o)),
      append: (p, data, o) => ask('files', put('append', p, data, o)),
      list: (p) => ask('files', { op: 'list', path: str(p) }),
      stat: (p) => ask('files', { op: 'stat', path: str(p) }),
      mkdir: (p) => ask('files', { op: 'mkdir', path: str(p) }),
      move: (from, to) => ask('files', { op: 'move', path: str(from), to: str(to) }),
      copy: (from, to) => ask('files', { op: 'copy', path: str(from), to: str(to) }),
      remove: (p) => ask('files', { op: 'remove', path: str(p) }),
    }),
    apps: Object.freeze({
      list: () => ask('apps', { op: 'list' }),
      open: (id) => ask('apps', { op: 'open', id: str(id) }),
      look: (id) => ask('apps', { op: 'look', id: str(id) }),
      do: (id, actions) => ask('apps', { op: 'do', id: str(id), actions: Array.isArray(actions) ? actions : [actions] }),
      call: (id, name, args) => ask('apps', { op: 'call', id: str(id), name: str(name), args: args === undefined ? null : args }),
      logs: (id, lines) => ask('apps', { op: 'logs', id: str(id), lines }),
      reload: (id) => ask('apps', { op: 'reload', id: str(id) }),
      unload: (id) => ask('apps', { op: 'unload', id: str(id) }),
    }),
    permissions: () => ask('permissions'),
    action(name, about, fn) {
      if (typeof about === 'function') { fn = about; about = ''; }
      if (typeof fn !== 'function') throw new Error('pocketgod.action(name, about, fn): fn does it.');
      actions.set(String(name), { about: clean(about, 160), fn });
      send({ op: 'actions', args: { list: Array.from(actions, ([n, a]) => ({ name: n, about: a.about })) } });
    },
    on(name, fn) {
      if (typeof fn !== 'function') return;
      const first = !(handlers[name] || []).length;
      (handlers[name] = handlers[name] || []).push(fn);
      if (name === 'motion' && first) {
        motionAsked = ask('motion', { on: true });
        motionAsked.catch((e) => line('warn', `PocketGod gives it no motion: ${e.message}`));
      }
    },
    off(name, fn) {
      const was = handlers[name] || [];
      handlers[name] = was.filter((f) => f !== fn);
      if (name === 'motion' && was.length && !handlers[name].length) { motionAsked = null; ask('motion', { on: false }).catch(() => null); }
    },
    motion(fn) {
      window.pocketgod.on('motion', fn);
      return motionAsked || Promise.resolve(true);
    },
    context(fn) { contextFn = typeof fn === 'function' ? fn : null; },
    log: function () { console.log.apply(console, arguments); },
    close: () => ask('close'),
  });
  /* Framed by a page (the checks' stand-in for the phone's app, which hands it eval as a message): its words, run. Never
     when it is a view of its own, as on the phone. */
  if (window.parent && window.parent !== window) {
    window.addEventListener('message', (e) => {
      if (e.source !== window.parent || !e.data || typeof e.data.pgeval !== 'string') return;
      try { (0, eval)(e.data.pgeval); } catch (x) { line('error', shown(x)); }
    });
  }
  send({ op: 'ready', args: { at: location.pathname } });
  window.addEventListener('load', () => send({ op: 'loaded', args: { title: document.title } }));
})();
