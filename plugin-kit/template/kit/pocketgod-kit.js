/*
 * PocketGod's plugin kit (0.0.34; 0.0.35: its chat's context; 0.0.36: the rules for words): the base every plugin shares, on top of window.pocketgod (PocketGod's own part,
 * put in each plugin's page first). It does what PocketGod expects of every plugin, the same way in each, so a plugin
 * writes only what is its own (docs/plugin-kit.md):
 *
 *   - its sources (what it reads through PocketGod): the first reads asked about one at a time, in its order, with a
 *     line saying what each is for (PocketGod shows one asking sheet at a time: a second ask would put the first
 *     away unanswered); one turned down remembered and never asked again by itself (Ask again asks); each read again
 *     on its schedule, only while the plugin is seen
 *   - seen or not: PocketGod's show and hide, the page's visibility
 *   - drawing: once a frame at most, each part's HTML put in only when it changed
 *   - its actions for agents (phone_app_do {call}), and the one every plugin has: sources
 *   - (0.0.35) what its chat's agent is told is open: what it read and how each source stands, and what the
 *     plugin adds (kit.context)
 *   - what it keeps: its store, cached; its files in data/ (JSON, and a log a day)
 *   - words for numbers and times, said the same way in every plugin
 *   - (0.0.36) the owner's rules for words, kept in every plugin: a title names what is there in a few words (6 at
 *     most, a question 8), never a sentence; text in small type under something is one or two sentences, 20 words at
 *     most. Each drawing is read against them, and what breaks one goes to the plugin's logs as a warning, once
 *     (kit.wordsNow() gives them); kit.words.brief(text) keeps a text to two short sentences
 *   - a plugin opened outside PocketGod says so, and does nothing else
 *
 * PocketGod puts its current kit in a plugin's kit/ folder each time the plugin is sent from the computer
 * (phone_app_install), so every plugin runs the kit of the PocketGod it runs in. A plugin never changes these files.
 *
 *   <link rel="stylesheet" href="kit/pocketgod-kit.css">
 *   <script src="kit/pocketgod-kit.js"></script>       then the plugin's own script, using window.PGKit
 *
 *   const kit = PGKit;
 *   kit.source('location', {name: 'Location', from: 'the phone', item: 'location', why: 'where you are, for ...',
 *     every: 30000, read: () => kit.pg.location(), took: (v) => {...}});
 *   kit.part('#c-where', () => `...html...`);          a part of the page, drawn from what was read
 *   kit.action('readings', 'Everything it has read, as data', () => ({...}));
 *   kit.context(() => ({...}));                          what is open now, for its chat's agent (short)
 *   kit.start({asks: ['location']});                     reads what needs no asking, then asks, one at a time
 */
(function () {
  'use strict';
  if (window.PGKit) return;
  const pg = window.pocketgod || null;
  const VERSION = '0.0.36';
  const $ = (s) => document.querySelector(s);

  // ---------------------------------------------------------------- words: numbers and times, said one way
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const plural = (n, one, many) => `${Number(n).toLocaleString()} ${n === 1 ? one : many || one + 's'}`;
  function clock(d) {
    if (!d || isNaN(d)) return '';
    return new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP])\.?\s?M\.?/i, (m, x) => ` ${x.toLowerCase()}m`);
  }
  function ago(t) {
    if (!t) return '';
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 3) return 'now';
    if (s < 60) return `${s} s ago`;
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    const d = Math.round(s / 86400);
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }
  function span(ms) {
    const m = Math.round(Math.abs(ms) / 60000);
    if (m < 1) return 'under a minute';
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h} h ${r} min` : `${h} h`;
  }
  function bytes(n, binary) {
    n = num(n);
    if (n == null) return '';
    const k = binary ? 1024 : 1000, u = ['bytes', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (n >= k && i < u.length - 1) { n /= k; i++; }
    return i ? `${n >= 100 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')} ${u[i]}` : `${n} bytes`;
  }
  function metres(m) {
    if (m == null) return '';
    if (m < 1) return 'under a metre';
    if (m < 20) return `about ${Math.round(m)} m`;
    if (m < 1000) return `about ${Math.round(m / 10) * 10} m`;
    const km = m / 1000;
    return `${km < 10 ? km.toFixed(1).replace(/\.0$/, '') : Math.round(km).toLocaleString()} km`;
  }
  const day = (d) => { d = d ? new Date(d) : new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // ---------------------------------------------------------------- (0.0.36) the owner's rules for words
  /* A title names what is there: TITLE words at most (a question, QUESTION), never a sentence (no full stop at its
     end, no colon or semicolon in it). Small text under something (smaller than the page's type, on a line of its
     own): two sentences at most, SMALL words at most. As PocketGod's own check measures them (words_0_0_36.js). */
  const RULES = Object.freeze({ title: 6, question: 8, small: 20, sentences: 2 });
  const wordCount = (t) => String(t).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  function sentenceCount(t) {
    let s = ' ' + String(t).replace(/\s+/g, ' ').trim() + ' ';
    s = s.replace(/\b(e\.g|i\.e|etc|vs|approx|no)\./gi, '$1\u2024').replace(/(\d)\.(?=\d)/g, '$1\u2024');
    return Math.max(s.split(/[.!?\u2026]+["\u201d)\]]?(?=\s)/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length, String(t).trim() ? 1 : 0);
  }
  /* A text kept to the rules for small text: its first two sentences, and 20 words at most (cut with an ellipsis). */
  function brief(text, most) {
    most = most || RULES.small;
    const t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    const two = (t.match(/[^.!?]+(?:[.!?]+["\u201d)]?|$)/g) || [t]).slice(0, RULES.sentences).join('').trim();
    const w = two.split(' ');
    return w.length > most ? w.slice(0, most).join(' ').replace(/[,;:]$/, '') + '\u2026' : two;
  }

  // ---------------------------------------------------------------- what it keeps
  let kept = {};                                     // (its store, as read at the start and kept since)
  const keep = (k, v) => { kept[k] = v; if (pg) pg.store.set(k, v === undefined ? null : v).catch(() => null); return v; };
  const file = {
    read: (path) => pg.files.read(path),
    readJSON: async (path) => { try { return JSON.parse(await pg.files.read(path)); } catch (e) { return null; } },
    write: (path, text) => pg.files.write(path, text),
    writeJSON: (path, v) => pg.files.write(path, JSON.stringify(v)),
    /* One line of JSON at the end of data/<dir>/<yyyy-mm-dd>.jsonl: a log a day. */
    log: (dir, v) => pg.files.append(`data/${dir}/${day()}.jsonl`, JSON.stringify(v) + '\n').catch(() => null),
    remove: (path) => pg.files.remove(path),
    list: (path) => pg.files.list(path),
  };

  // ---------------------------------------------------------------- seen or not
  let seen = document.visibilityState === 'visible';
  const seenFns = [];
  function setSeen(v) {
    if (v === seen) return;
    seen = v;
    for (const f of seenFns) { try { f(v); } catch (e) { console.error(e); } }
    if (v) { tick(); redraw(); }
  }
  document.addEventListener('visibilitychange', () => setSeen(document.visibilityState === 'visible'));

  // ---------------------------------------------------------------- sources: what it reads through PocketGod
  const SRC = {};
  const order = [];
  let levels = {}, asking = '';
  function source(key, o) {
    const s = Object.assign({ key, name: key, from: 'the phone', item: '', why: '', every: 0, read: null, took: null, value: null,
      at: 0, tried: 0, busy: false, ok: null, text: '', refused: null, started: false }, o || {});
    SRC[key] = s;
    order.push(key);
    if (wordCount(s.why) > 12) console.warn(`Words: the why of ${key} has ${wordCount(s.why)} words; PocketGod's asking line keeps 12.`);
    return s;
  }
  function refusal(e) {
    const code = e && e.code;
    return { refused: code === 'off' || code === 'no' || code === 'unanswered' ? code : null, text: (e && e.message) || String(e) };
  }
  /* Reads one now (PocketGod asks you first if it must); true once read. */
  async function read(key) {
    const s = SRC[key];
    if (!s || !pg) return false;
    if (s.busy) return s.busyRead;
    s.busy = true;
    s.tried = Date.now();
    s.busyRead = (async () => {
      try {
        const v = await s.read();
        Object.assign(s, { value: v, at: Date.now(), ok: true, text: '', refused: null });
        const r = kept['kit.refused'] || {};
        if (r[key]) { delete r[key]; keep('kit.refused', r); }
        if (s.took) { try { s.took(v); } catch (e) { console.error(e); } }
      } catch (e) {
        const x = refusal(e);
        Object.assign(s, { ok: false, text: x.text, refused: x.refused });
        if (x.refused === 'no' || x.refused === 'off') keep('kit.refused', Object.assign({}, kept['kit.refused'] || {}, { [key]: x.refused }));
      } finally {
        s.busy = false;
        s.started = true;
        redraw();
      }
      return s.ok;
    })();
    return s.busyRead;
  }
  let asks = Promise.resolve();                       // (one ask at a time)
  const queue = (job) => { asks = asks.then(job, job); return asks; };
  function banner(text) {
    let el = $('#pg-asking');
    if (!el) { el = document.createElement('div'); el.id = 'pg-asking'; el.setAttribute('role', 'status'); el.hidden = true; document.body.append(el); }
    if (text) { el.innerHTML = text; el.hidden = false; } else el.hidden = true;
  }
  /* A name in the middle of a sentence: its first letter small, unless its first word is a name (Wi-Fi, Bluetooth). */
  const midSentence = (n) => (/^([A-Z]{2}|[A-Z][a-z]*[A-Z]|Wi-Fi|Bluetooth|PocketGod|Cloudflare|Shodan|Find My)/.test(String(n)) ? String(n) : String(n).charAt(0).toLowerCase() + String(n).slice(1));
  /* A first read that PocketGod may ask about: the plugin's line about what it is for, while the sheet is up. */
  function askFor(key) {
    const s = SRC[key];
    const shown = levels[s.item] !== 'on' && s.why;
    if (shown) {
      asking = key;
      banner(`PocketGod asks about <b>${esc(midSentence(s.name))}</b> for ${esc(appName())}: ${esc(brief(s.why, 12))}.`);
      redraw();
    }
    return read(key).then(async () => {
      if (asking === key) { asking = ''; banner(null); }
      try { levels = (await pg.permissions()) || levels; } catch (e) { /* as it was */ }
      redraw();
    });
  }
  /* Ask again (a source turned down before): asked now, after any ask under way. */
  function askAgain(key) {
    const s = SRC[key];
    if (!s) return Promise.resolve();
    Object.assign(s, { refused: null, ok: null });
    redraw();
    return queue(() => askFor(key));
  }
  let paused = false;                                // (a plugin's own work holding the schedule: a sweep it runs)
  function due(s, t) {
    if (!s.every || !s.started || s.busy || s.refused || paused) return false;
    if (s.ok === false) return t - s.tried >= Math.max(30000, s.every);
    return t - (s.at || s.tried) >= s.every;
  }
  function tick() {
    if (!seen || !pg) return;
    const t = Date.now();
    for (const k of order) if (due(SRC[k], t)) read(k);
  }
  /* A part's body while its source waits, was turned down, is off, or failed; '' once it has read. */
  function state(key, what) {
    const s = SRC[key];
    if (!s || s.ok) return '';
    what = what || s.name;
    if (s.refused === 'off') return `<p class="sum no">Off for ${esc(appName())}</p><p class="why">${esc(what)} is off for it in PocketGod: Apps \u203a ${esc(appName())} \u203a May use.</p>`;
    if (s.refused) return `<p class="sum no">${s.refused === 'unanswered' ? 'Not answered' : 'Not allowed'}</p><p class="why">${esc(appName())} can\u2019t show ${esc(brief(s.why || what.toLowerCase(), 12))} until PocketGod lets it.</p>`
      + `<div class="acts"><button class="act" data-kit="again" data-key="${esc(key)}">Ask again</button></div>`;
    if (s.ok === false) return `<p class="sum no">The phone couldn\u2019t say</p><p class="why">${esc(brief(s.text))}</p>`;
    return `<p class="sum wait">${asking === key ? 'PocketGod is asking you\u2026' : 'Reading\u2026'}</p>`;
  }
  const when = (key) => (SRC[key] && SRC[key].at ? `<span class="when">${esc(ago(SRC[key].at))}</span>` : '');
  /* Where each reading comes from and when it was last read; rows: more [name, from, when]. */
  function ledger(rows) {
    const out = order.map((k) => {
      const s = SRC[k];
      const st = s.ok ? ago(s.at) : s.refused === 'off' ? 'off' : s.refused ? 'not allowed' : s.ok === false ? 'failed' : s.every ? 'waiting' : 'when needed';
      return `<tr><td>${esc(s.name)}<small>${esc(s.from)}</small></td><td>${esc(st)}</td></tr>`;
    });
    for (const [n, f, w] of rows || []) out.push(`<tr><td>${esc(n)}<small>${esc(f)}</small></td><td>${esc(w)}</td></tr>`);
    return `<table class="ledger">${out.join('')}</table>`;
  }
  const sources = () => Object.fromEntries(order.map((k) => { const s = SRC[k]; return [k, { name: s.name, item: s.item, at: s.at ? new Date(s.at).toISOString() : null, ok: s.ok, refused: s.refused, text: s.text || null }]; }));

  // ---------------------------------------------------------------- drawing: once a frame at most
  const parts = [];
  const last = new Map();
  let frame = 0;
  /* A part of the page: el (a selector or an element) gets html() each time it changes; null hides it. */
  function part(el, html) { parts.push({ el, html }); redraw(); }
  const afterFns = [];
  function redraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      for (const p of parts) {
        const el = typeof p.el === 'string' ? $(p.el) : p.el;
        if (!el) continue;
        let h;
        try { h = p.html(); } catch (e) { h = `<p class="why no">${esc(e.message)}</p>`; console.error(e); }
        if (h == null) { el.hidden = true; continue; }
        el.hidden = false;
        const typing = el.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
        if (!typing && last.get(el) !== h) { last.set(el, h); el.innerHTML = h; }
      }
      for (const f of afterFns) { try { f(); } catch (e) { console.error(e); } }
      wordsCheck();
    });
  }
  /* (0.0.36) What is drawn, read against the rules for words: each title and each line of small text that breaks
     one, said in the plugin's logs once (a warning), and kept for kit.wordsNow(). */
  const TITLE_SEL = 'h1, h2, h3, h4, [role="heading"], .headline .one, .title';
  const SKIP_SEL = 'pre, code, textarea, input, select, option, script, style, svg, canvas, [contenteditable], .mono, .user-words';
  const warned = new Set(), broken = new Map();
  function wordsBreak(kind, text) {
    const n = wordCount(text);
    if (kind === 'title') {
      const most = /\?$/.test(text) ? RULES.question : RULES.title;
      if (n > most) return `a title of ${n} words (${most} at most)`;
      if ((/[.!;]$/.test(text) && !/\u2026$/.test(text)) || /:\s/.test(text) || /;/.test(text)) return 'a title made a sentence';
      return '';
    }
    const s = sentenceCount(text);
    if (s > RULES.sentences) return `small text of ${s} sentences (${RULES.sentences} at most)`;
    if (n > RULES.small) return `small text of ${n} words (${RULES.small} at most)`;
    return '';
  }
  /* A title's own words: without the buttons in it and the time beside it ("See it in 3D", "5 s ago"). */
  function titleText(el) {
    const c = el.cloneNode(true);
    for (const x of c.querySelectorAll('button, [data-act], [data-kit], .when, .see')) x.remove();
    return c.textContent.replace(/\s+/g, ' ').trim();
  }
  function ownText(el) {
    let t = '';
    for (const n of el.childNodes) {
      if (n.nodeType === 3) t += n.nodeValue;
      else if (n.nodeType === 1 && /^(B|STRONG|EM|I|SMALL|SPAN|CODE|SUB|SUP|ABBR|TIME|MARK|Q|BR)$/.test(n.tagName) && !n.matches(TITLE_SEL)) t += n.tagName === 'BR' ? ' ' : n.textContent;
    }
    return t.replace(/\s+/g, ' ').trim();
  }
  let wordsAt = 0;
  function wordsCheck(now) {
    if (!document.body || (!now && performance.now() - wordsAt < 2000)) return;     // (every 2 s at most)
    wordsAt = performance.now();
    const base = parseFloat(getComputedStyle(document.body).fontSize) || 16;
    for (const el of document.querySelectorAll('body *')) {
      if (el.closest(SKIP_SEL) || el.hidden || !el.getClientRects().length) continue;
      let kind = '', text = '';
      if (el.matches(TITLE_SEL)) { kind = 'title'; text = titleText(el); }
      else if (!el.closest(TITLE_SEL)) {
        text = ownText(el);
        if (!text || wordCount(text) < 3) continue;
        const st = getComputedStyle(el);
        if (!(parseFloat(st.fontSize) < base * 0.92) || /^inline/.test(st.display)) continue;
        kind = 'small';
      }
      if (!kind || !text) continue;
      const why = wordsBreak(kind, text);
      const key = kind + '|' + text;
      if (!why) { broken.delete(key); continue; }
      broken.set(key, { kind, text, why });
      if (!warned.has(key)) { warned.add(key); console.warn(`Words: ${why}: \u201c${text.slice(0, 160)}\u201d`); }
    }
  }
  function wordsNow() { wordsCheck(true); return [...broken.values()]; }
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-kit]');
    if (!b) return;
    if (b.dataset.kit === 'again') askAgain(b.dataset.key);
  });

  // ---------------------------------------------------------------- its actions for agents
  const actions = [];
  /* An action agents call (phone_app_do {call: name, args}); fn(args) gives data, or a promise of it. Keep each one
     under 30 seconds (agents' wait): a long job starts in one action and is read in another. */
  function action(name, about, fn) {
    actions.push({ name, about });
    if (pg) pg.action(name, about, async (a) => fn(a == null ? {} : a));
  }
  const appName = () => (pg && pg.app && pg.app.name) || document.title || 'This plugin';

  // ---------------------------------------------------------------- (0.0.35) what its chat's agent is told is open
  /* PocketGod reads it with each message sent from the plugin's chat (pocketgod.context): how each source stands
     (read when, or turned down), what is open in the plugin (fn, kit.context: a short object), and whether it is
     seen. */
  let contextFn = null;
  function context(fn) { contextFn = typeof fn === 'function' ? fn : null; }
  async function contextNow() {
    const now = Object.fromEntries(order.map((k) => { const s = SRC[k]; return [k, s.refused ? `turned down (${s.refused})` : s.at ? `read ${ago(s.at)}` : s.started ? 'not read yet' : 'waiting']; }));
    let own = null;
    if (contextFn) { try { own = await contextFn(); } catch (e) { own = { error: (e && e.message) || String(e) }; } }
    return Object.assign({ sources: now }, own && typeof own === 'object' ? own : own == null ? {} : { open: own });
  }

  // ---------------------------------------------------------------- starting
  async function start(o) {
    o = o || {};
    if (!pg) {
      document.body.classList.add('outside');
      const note = document.createElement('div');
      note.className = 'outside-note';
      note.innerHTML = `<b>${esc(document.title || 'This plugin')} runs in PocketGod.</b><br>Put its folder in PocketGod\u2019s Apps, then open it there.`;
      document.body.prepend(note);
      return;
    }
    pg.on('show', () => setSeen(true));
    pg.on('hide', () => setSeen(false));
    action('sources', 'What it may read now, and when each was last read', () => sources());
    if (pg.context) pg.context(contextNow);        // (0.0.35: PocketGod before 0.0.35 has no chat to tell)
    try { kept = (await pg.store.all()) || {}; } catch (e) { kept = {}; }
    try { levels = (await pg.permissions()) || {}; } catch (e) { levels = {}; }
    if (o.before) await o.before();
    const asked = o.asks || [];
    const refused = kept['kit.refused'] || {};
    for (const k of order) {                         // (what needs no asking, at once)
      const s = SRC[k];
      if (asked.includes(k) || !s.read) continue;
      if (levels[s.item] === 'off') { Object.assign(s, { refused: 'off', started: true }); continue; }
      if (!s.item || levels[s.item] === 'on') read(k); else s.started = true;
    }
    for (const k of asked) {                         // (then each PocketGod asks about, one at a time, in order)
      const s = SRC[k];
      if (!s) continue;
      if (levels[s.item] === 'off') { Object.assign(s, { refused: 'off', started: true }); continue; }
      if (refused[k] && levels[s.item] !== 'on') { Object.assign(s, { refused: 'no', started: true, text: 'Not allowed before.' }); continue; }
      await queue(() => askFor(k));
    }
    if (o.then) await o.then();
    redraw();
  }
  setInterval(tick, 500);
  setInterval(redraw, 1000);                         // (every "ago" moves on)

  window.PGKit = Object.freeze({
    version: VERSION, pg, inPocketGod: !!pg,
    words: Object.freeze({ esc, num, cap, plural, clock, ago, span, bytes, metres, day, brief, count: wordCount, sentences: sentenceCount, rules: RULES }),
    wordsNow,
    source, read, askAgain, state, when, ledger, sources, src: (k) => SRC[k], value: (k) => (SRC[k] ? SRC[k].value : null),
    queue, banner, pause: (v) => { paused = !!v; },
    get seen() { return seen; }, onSeen: (f) => seenFns.push(f),
    part, redraw, after: (f) => afterFns.push(f),
    action, actions: () => actions.slice(), context,
    keep, kept: (k) => kept[k], file,
    start, get asking() { return asking; },
  });
})();
