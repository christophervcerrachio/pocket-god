'use strict';
/*
 * PocketGod: the models and agents on the computer, from your phone, over your Tailscale network.
 *
 * The page opens as if from the computer's address (in the phone's app, iPhone or Android: the one typed the first
 * time it opens), so everything the computer shares through Tailscale Serve there is the page's own: no other site is
 * ever asked.
 *
 * It talks to endpoints, each one of two kinds:
 *   runs   agents with chats and runs (GET/POST /api/sessions, POST /v1/runs, GET /v1/runs/<id>/events...): the
 *          chats are kept there; a run goes on without the phone, which reads its events again from where it stopped
 *   chat   a model's server, OpenAI-compatible (GET /v1/models, POST /v1/chat/completions): the chats are kept here
 * An endpoint is added on the phone (a path on the computer's address, or a whole https address, and a key), or
 * comes from PocketGod on the computer (/pocket-god, the phone key in X-PocketGod-Key), which passes its endpoints on
 * with their keys kept there, and may start and stop models, list skills and show pictures.
 */

const DOOR = '/pocket-god';
const HOME = location.origin;
const native = (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pocketgod)
  || (window.PocketGodAndroid ? { postMessage: (m) => window.PocketGodAndroid.post(typeof m === 'string' ? m : JSON.stringify(m)) } : null);
const SETUP = location.hostname === 'pocketgod.invalid';      // (the app, opened before it has an address)
// The start, watched (guard.js): what went wrong while starting, and whether the 3D scene is off on this phone (the
// iPhone app turns it off when the page stopped or stuck as it opened: ios/app.c).
const BOOT = window.PG_BOOT || { errors: [], safe: null, done() {}, note() {}, log() {} };
const say = (text) => { try { if (BOOT.log) BOOT.log(text); } catch { /* (only words for the app's start log) */ } };
const SAFE = BOOT.safe === 'no-scene';
// (0.0.32) The launch picture (launch.js): it goes once the first screen is complete (ready) and, with the 3D world as
// the background, the scene has drawn its first frame (need, met); the scene is made only once it has played. Without
// it (launch.js didn't run), the page opens as before.
const LAUNCH = window.PG_LAUNCH || { played: true, going: true, gone: true, need() {}, met() {}, ready() {}, afterPlayed(f) { f(); },
  onGone(f) { f(); }, covering: () => false, away() {}, look: () => ({}) };
const IOS = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pocketgod);
// The phone the app was built for, as the iPhone or Android app tells it before the page runs (devices.json, at the
// build): {model, system, tier}. Shown in Settings (the 3D scene is drawn the same way on every phone: DRAW).
const DEVICE = window.PG_DEVICE || null;
// The palettes (palettes.js), or, should they not have come, Gilded's scene alone.
const PAL = window.PG_PALETTES || {
  list: [], get: () => null, current: () => 'gilded', apply: () => 'gilded', swatch: () => ({}),
  scene: () => null,                              // (no world: the scene turns itself off, and says why)
};
const $ = (id) => document.getElementById(id);

// ---- what the phone keeps (storage may throw or come back empty: then it lives in memory only)

const memory = {};
const store = {
  get(name, fallback) {
    try { const v = localStorage.getItem('pg.' + name); if (v != null) return JSON.parse(v); } catch { /* memory */ }
    return name in memory ? memory[name] : fallback;
  },
  set(name, value) {
    memory[name] = value;
    try { if (value === undefined || value === null) localStorage.removeItem('pg.' + name); else localStorage.setItem('pg.' + name, JSON.stringify(value)); } catch { /* memory only */ }
  },
};
let key = store.get('key', '');
let live = store.get('live', null);            // a run going on: {ep, chat, run, seq}
if (live) live.seq = -1;                        // (a page opened afresh has drawn none of its events)

// ---- small things

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
/* A row that acts as a button (or a radio) but is not a <button>. Safari before 17 lays a button's words out in a box of
   their own that doesn't shrink with the button, so a long title ran under the swiped-open Rename and Delete, and a
   long model name off the row's edge. Enter and Space press it, as a button. */
function pressable(node, role) {
  node.setAttribute('role', role || 'button');
  node.tabIndex = 0;
  node.classList.add('press');
  node.addEventListener('keydown', (ev) => {
    if (ev.target === node && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); node.click(); }
  });
  return node;
}
document.addEventListener('touchstart', () => {}, { passive: true });   // (so iOS shows :active on them)
function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
function icon(name) { return `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`; }
function when(seconds) {
  if (!seconds) return '';
  const d = new Date(seconds * 1000);
  const now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days <= 0) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday';
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
function cleanKey(k) { return (k || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function shapeKey(k) { const c = cleanKey(k); return c.length === 16 ? c.match(/.{4}/g).join('-') : (k || '').trim(); }
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function plain(s, n) { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; }
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
/* A tap back from the phone, as the iPhone app gives it (elsewhere, nothing): light, medium, soft, rigid (knocks),
   select (a click), success, warning, error. */
function buzz(kind) { if (native) { try { native.postMessage({ haptic: kind }); } catch { /* not there */ } } }
/* How long since a moment (ms), as m:ss. Where it shows, an element with data-since="<ms>" is kept up to date. */
function clock(since) {
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function since(ms) { return `<span class="since" data-since="${ms}">${clock(ms)}</span>`; }
/* A button's words (its .label where it has one), and whether it is busy: a spinner comes in beside its words. */
function label(b, text) { (b.querySelector('.label') || b).textContent = text; }
function busy(b, on) { b.classList.toggle('busy', !!on); if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); }
/* Comes in: rises into place, the i-th of a few a beat after the one before (not with Reduce Motion). */
function enter(node, i) {
  if (!node || reduced.matches) return node;
  node.style.setProperty('--i', String(Math.min(i || 0, 12)));
  node.classList.remove('enter');
  void node.offsetWidth;
  node.classList.add('enter');
  node.addEventListener('animationend', (ev) => { if (ev.target === node) node.classList.remove('enter'); });
  return node;
}
/* Text to the clipboard: true if it went. */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const t = el('textarea');
    t.value = text;
    document.body.append(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    t.remove();
    return ok;
  }
}

/* An address as typed, as the page asks it: '' (the computer's own), a path on it, or a whole https address. */
function baseOf(address) {
  let a = String(address || '').trim();
  if (!a || a === '/') return '';
  if (/^https?:\/\//i.test(a)) {
    try {
      const u = new URL(a);
      if (u.origin === HOME) return u.pathname.replace(/\/+$/, '');
      return (u.origin + u.pathname).replace(/\/+$/, '');
    } catch { return null; }
  }
  if (a.startsWith('/')) return a.replace(/\/+$/, '');
  if (/^[\w.-]+\.[a-z]{2,}(?::\d+)?(\/.*)?$/i.test(a)) return baseOf('https://' + a);
  return null;
}

// ---- the scene: the app's ring, ray-traced live behind everything (WebGL), as 1990s ray-tracers drew it

/* The ring and its heart over a floor under a night sky: each palette a world of its own, its particles moving over it
   (scene.js draws them; palettes.js says each world). How it is drawn:
   - Every world is drawn the same way at all times (DRAW: every world at the same resolution and frame rate, at all
     times): its picture one pixel for each of the screen's points, two rays a pixel where the ring or the heart is (or
     is reflected), at most 60 frames a second, while the ring moves, at rest, between two worlds, whatever the model is
     doing. No world draws smaller or larger, or sharper at rest. A world too heavy for that is made lighter instead:
     check_scene_0_0_15.py measures every world, present and future, against a plain one (docs/design.md, "One size and
     one frame rate").
   - The ray tracer draws into that picture (a texture), and only when something in it changes: while the ring turns,
     a world gives way to another, or the heart glows. Every frame (60 a second at most), the picture is put on the
     screen, stretched smoothly to the phone's own pixels, and the world's particles are drawn over it there.
   - Between two worlds, the new one grows from the centre over the old in a soft-edged circle (1.1 s), their
     particles crossing over.
   Only the phone's tilt turns the ring (TILT): held tilted from where it was when reading began (the app opening, or
   coming back to the front), the ring spins about the axis it tilted about, the same way, faster the further it is
   tilted: not at all within a few degrees, then gently, then 3.4 radians a second for each radian more, at most 8
   (about a turn and a quarter a second). It takes a new hold quickly (about a fifth of a second), and keeps its
   momentum: back to level, it slows over a second or two and stops; tilted the other way, it brakes and turns back;
   tilted another way, the old spin dies away as the new one grows. The tilt is gravity's, in the phone's own axes, so
   walking or turning round with the phone held still moves nothing (since 0.0.10: only the phone's orientation
   turns the ring). Gravity comes from the iPhone app at each frame (pgMotion:
   CoreMotion's); in Safari, from the page's own reading of the motion (after a first tap, as iOS asks). The glass over
   the scene catches its light as the phone tilts (--sheen-x, --sheen-y, moved at most eight times a second). With
   Reduce Motion the ring holds still and no particles move. The world always looks alive: nothing greys when no model
   runs or the computer is out of reach; its heart glows while a model is starting or
   working, and it flares once when one is ready. Where WebGL is missing, a still gradient stands in. */
const MOTION = { latest: null, take: null };       // (readings that came before the scene was made: the newest one)
window.pgMotion = (...r) => { MOTION.latest = r; if (MOTION.take) MOTION.take(); if (window.pgAppMotion) pgAppMotion(r); };
const TILT = {
  dead: 0.06,            // radians (about 3.5 degrees): tilted less than this, as good as level
  soft: 0.14,            // radians: from dead to this, the spin comes in gently (its rate rising from nothing)
  gain: 3.4,             // past that, radians a second of spin for each radian more of tilt
  most: 8,               // never faster than this (radians a second)
  drive: 0.2,            // seconds: how quickly it takes a new hold (to about two thirds of the way)
  brake: 0.45,           // seconds: slowing to a smaller hold
  coast: 1.0,            // seconds: slowing once level (its momentum)
  friction: 0.25,        // radians a second, each second: and a little more, so that it does come to a stop
  stir: 0.02,            // radians (about a degree): with power saving on, a smaller change is the hand's tremor, no move
  settle: 1.0,           // seconds: with power saving on, the phone held still this long is level from there (0.0.24)
};
// The one way every world is drawn, at all times: the picture's pixels for each of the screen's points, the rays a
// pixel where the ring or the heart is, the most frames a second.
const DRAW = Object.freeze({ scale: 1, rays: 2, fps: 60 });
// Power saving (0.0.19): one switch in Settings, off at first, on or off as it is set and nothing else (not the phone's
// own Low Power Mode or Battery Saver). While it is on, the scene rests: its particles stop where they are and nothing
// is drawn while the phone is still; tilting turns the ring as ever, at DRAW's one size and frame rate. A model's heart
// glows steadily instead of pulsing, with no flare, as with Reduce Motion. Kept on this phone: true or false.
// Since 0.0.24 "still" is the phone held still, however it is tilted: held a moment (TILT.settle), its tilt is taken
// as level from there and the ring comes to rest (before, a phone held at any tilt from where reading began kept the
// ring turning and every frame drawn); a change smaller than TILT.stir is the hand's tremor. And the apps are told
// ({saving}, as the page starts and at each switch): while it is on they give the page the phone's motion only when it
// moves, and while it is still they stop watching the screen's frames and read the motion a few times a second.
const POWER = { on: false, apply: null };          // (0.0.31: on with the background "3D world, resting", BACKS)
function saving() { return POWER.on; }
function tellSaving() { if (native) { try { native.postMessage({ saving: saving() }); } catch { /* not there */ } } }
function powerChanged() {
  say(`power saving ${saving() ? 'on' : 'off'}`);
  tellSaving();
  if (POWER.apply) POWER.apply(saving());
}
tellSaving();
// (0.0.28) The scene is made only while it is the background (BACK): behind a still one, no WebGL, no frames, no motion.
let SCENE_HELD = false;
function makeScene() { return (() => {
  const none = { state() {}, wake() {}, palette() {}, look() { return {}; } };
  const off = (why) => { document.documentElement.classList.add('no-scene'); say(`3D scene off${why ? ': ' + why : ''}`); if (why) BOOT.errors.push(why); LAUNCH.met('scene'); return none; };
  if (SAFE) return off();
  const canvas = $('scene');
  let gl = null;
  try { gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: false }); } catch { gl = null; }
  if (!gl) return off('no WebGL here');
  if (!window.PG_SCENE) return off('its drawing code is missing');
  say('3D scene: WebGL ready, building its shaders');
  try {
    const R = window.PG_SCENE.renderer(gl);
    let id = PAL.current();
    const t0 = performance.now();
    R.world(id, PAL.scene(id));
    say(`3D scene: ${id}'s shaders built in ${Math.round(performance.now() - t0)} ms`);

    // 3 x 3 rotations, row by row.
    const mul = (a, b) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => { const r = i - i % 3, c = i % 3; return a[r] * b[c] + a[r + 1] * b[c + 3] + a[r + 2] * b[c + 6]; });
    const tr = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
    const apply = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
    const rx = (t) => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)];
    const ry = (t) => [Math.cos(t), 0, Math.sin(t), 0, 1, 0, -Math.sin(t), 0, Math.cos(t)];
    const turnBy = (w, a) => {                    // (a turn by angle a about the unit axis w)
      const [x, y, z] = w, c = Math.cos(a), s = Math.sin(a), k = 1 - c;
      return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, y * x * k + z * s, c + y * y * k, y * z * k - x * s, z * x * k - y * s, z * y * k + x * s, c + z * z * k];
    };
    const square = (m) => {                       // (kept a true rotation as turns add up)
      let a = [m[0], m[3], m[6]];
      let b = [m[1], m[4], m[7]];
      const la = Math.hypot(...a); a = a.map((v) => v / la);
      const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; b = b.map((v, i) => v - d * a[i]);
      const lb = Math.hypot(...b); b = b.map((v) => v / lb);
      const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
    };
    // The view, as the shader has it: the phone's axes (x across, y up, z out of the screen) in the scene's.
    const fw = [0, -0.54, -6.6].map((v) => v / Math.hypot(0, 0.54, 6.6));
    const rt = [1, 0, 0];
    const upv = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]];
    const VIEW = [rt[0], upv[0], -fw[0], rt[1], upv[1], -fw[1], rt[2], upv[2], -fw[2]];
    let ring = tr(mul(rx(0.32), ry(0.55)));      // the ring's pose (its axes in the scene's): as it always stood, to begin with
    let level = null;                             // which way gravity pulled (the phone's axes) when reading began
    let kept = null, movedAt = 0;                 // the last reading taken as a move, and when (power saving: 0.0.24)
    let tilt = 0;                                 // how far the phone is tilted from that (radians)
    let axis = [0, 0, 1];                         // about which of its axes (a unit vector), the way it tilted
    let began = null;                             // which start of reading that counts from
    let want = [0, 0, 0];                         // the spin the phone's tilt asks for (radians a second, its axes)
    let spin = [0, 0, 0];                         // the spin now (its momentum), going over to that
    let own = false;                              // reading device motion here (Safari), not given it by the app
    // The spin a tilt asks for: nothing within `dead`, coming in gently to `soft`, then rising steadily.
    function rate(a) {
      const x = Math.max(0, a - TILT.dead), w = TILT.soft - TILT.dead;
      const shaped = x < w ? (x * x) / (2 * w) : x - w / 2;
      return Math.min(TILT.most, TILT.gain * shaped);
    }
    // The glass's sheen: where the light catches it, moved at most eight times a second (each move repaints every pane).
    let sheen = [-1, -1], sheenWant = null, sheenTimer = 0;
    function sheenTo(want) {
      sheenWant = want;
      if (sheenTimer) return;
      sheenTimer = setTimeout(() => {
        sheenTimer = 0;
        const w = sheenWant;
        if (Math.abs(w[0] - sheen[0]) + Math.abs(w[1] - sheen[1]) < 3) return;
        sheen = w;
        document.documentElement.style.setProperty('--sheen-x', w[0] + '%');
        document.documentElement.style.setProperty('--sheen-y', w[1] + '%');
      }, 125);
    }
    function tilted(g, start) {                   // (g: gravity, in the phone's own axes; any unit)
      const n = g ? Math.hypot(g[0], g[1], g[2]) : 0;
      if (!(n > 1e-3)) return;
      const u = g.map((v) => v / n);
      if (start !== began || !level) { began = start; level = u; }     // (reading began again: level from here)
      else if (saver && kept && Math.hypot(u[0] - kept[0], u[1] - kept[1], u[2] - kept[2]) < TILT.stir) return;
      kept = u;                                   // (with power saving on, the hand's tremor is let be: no move)
      movedAt = performance.now();
      // The turn that takes gravity now back to where it pulled then: about the axis across both, by the angle between.
      // Gravity pulling along an axis, a turn about that axis (turning around, with the phone as it was) changes nothing.
      const x = [u[1] * level[2] - u[2] * level[1], u[2] * level[0] - u[0] * level[2], u[0] * level[1] - u[1] * level[0]];
      const s = Math.hypot(...x);
      tilt = Math.atan2(s, u[0] * level[0] + u[1] * level[1] + u[2] * level[2]);
      if (s > 1e-6) axis = x.map((v) => v / s);
      const k = reduced.matches ? 0 : rate(tilt);
      const before = want;
      want = axis.map((v) => v * k);
      if (k > 0 || Math.hypot(...before) > 0 || Math.hypot(...spin) > 0) go();
      if (n > 0.3) sheenTo(reduced.matches ? [30, 0] : [Math.round(50 - 60 * u[0]), Math.round(50 + 60 * u[1])]);
    }
    function took() {
      const r = MOTION.latest;
      if (!r || own) return;
      tilted([r[4], r[5], r[6]], r[10] || 0);
    }
    MOTION.take = took;
    // Safari: the page reads it itself, after a first tap (iOS asks for one): the acceleration with gravity, less the
    // hand's own push when Safari gives it apart, is gravity (metres a second squared, the phone's axes).
    function moved(e) {
      const gi = e.accelerationIncludingGravity;
      if (!gi || gi.x == null) return;
      own = true;
      const a = e.acceleration;
      tilted((a && a.x != null ? [gi.x - a.x, gi.y - a.y, gi.z - a.z] : [gi.x, gi.y, gi.z]).map((v) => v / 9.81), 'own');
    }
    let listening = false;
    function listen() {
      if (listening || native || MOTION.latest || typeof DeviceMotionEvent === 'undefined') return;
      listening = true;
      const ask = DeviceMotionEvent.requestPermission;
      if (typeof ask === 'function') {
        ask.call(DeviceMotionEvent).then((s) => { if (s === 'granted') window.addEventListener('devicemotion', moved); }).catch(() => { listening = false; });
      } else window.addEventListener('devicemotion', moved);
    }
    document.addEventListener('touchend', listen, { passive: true });      // (Safari: iOS asks for a tap first)
    document.addEventListener('click', listen, { passive: true });
    // The spin, each frame: steered onto what the tilt asks; across, the old spin dies away; along, it speeds up
    // quickly, slows to a smaller hold more gently, and coasts to a stop once level.
    function steer(dt) {
      const k = Math.hypot(...want);
      if (k < 1e-4) {
        const m = Math.hypot(...spin), to = Math.max(0, m * Math.exp(-dt / TILT.coast) - TILT.friction * dt);
        spin = m > 0 ? spin.map((v) => v * to / m) : spin;
        return;
      }
      const d = want.map((v) => v / k);
      const along = spin[0] * d[0] + spin[1] * d[1] + spin[2] * d[2];
      const across = spin.map((v, i) => v - along * d[i]);
      const toward = along < k ? TILT.drive : TILT.brake;
      const a2 = along + (k - along) * (1 - Math.exp(-dt / toward));
      const ea = Math.exp(-dt / TILT.drive);
      spin = d.map((v, i) => v * a2 + across[i] * ea);
    }

    // What it shows besides: the heart's glow (a model starting, working), a flare (one ready). Never grey.
    let mood = 'idle';
    let heart = 0;
    let wake = 0;
    function glowNow(t) {
      if (mood === 'working') return 0.45 + 0.4 * Math.sin(t / 1000 * Math.PI / 0.7) ** 2;
      if (mood === 'starting') return 0.2 + 0.35 * Math.sin(t / 1000 * Math.PI / 1.2) ** 2;
      return 0;
    }

    // Sizes. The canvas: the screen's own pixels (at most three for each point). The picture: DRAW's, always.
    let cw = 1, ch = 1, dpr = 1;
    function size() {
      dpr = Math.min(window.devicePixelRatio || 1, 3);
      const w = Math.max(1, Math.round(window.innerWidth * dpr)), h = Math.max(1, Math.round(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      cw = w; ch = h;
    }
    const pictureSize = (s) => [Math.max(1, Math.round(window.innerWidth * s)), Math.max(1, Math.round(window.innerHeight * s))];

    // Between worlds.
    let from = null, fadeAt = 0, fadeK = 1;
    const FADE = 1100;
    const ease = (k) => k * k * (3 - 2 * k);

    // Drawing.
    let asked = false, last = 0, broken = false;
    let dirty = true;                             // (the picture is out of date)
    let firstShown = false;
    let drawn = 0, gaps = [];                     // (frames shown, and the last 60 gaps between them: look())
    const clock0 = performance.now();
    // Power saving (POWER): the scene rests. The particles' own clock (seconds) is held where it stood, so they stop
    // where they are, and goes on from there when saving ends.
    let saver = saving();
    let partHeld = saver ? 0 : null, partOff = 0;
    const partTime = (now) => (partHeld !== null ? partHeld : (now - clock0) / 1000 - partOff);
    POWER.apply = (on) => {
      if (on === saver) return;
      const now = performance.now();
      if (on) partHeld = partTime(now);
      else { partOff = (now - clock0) / 1000 - partHeld; partHeld = null; }
      saver = on;
      go();
    };
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); broken = true; off('The phone took the 3D scene\'s WebGL away.'); });
    function frameState() {
      const [w, h] = pictureSize(DRAW.scale);
      return { id, from, k: fadeK, w, h, ring, omega: apply(VIEW, spin), heart, wake, samples: DRAW.rays };
    }
    function particlesOn() {
      if (reduced.matches) return false;
      const w = PAL.scene(id), p = w && w.parts;
      return !!(p && p.kind && p.kind !== 'none' && p.count > 0);
    }
    const particlesMove = () => particlesOn() && !saver;
    function frame(now) {
      asked = false;
      if (broken || SCENE_HELD || document.visibilityState !== 'visible') return;
      // (at most DRAW.fps a second: on a screen that asks for more, every other one is let go by)
      if (last && now - last < 1000 / DRAW.fps - 2) { asked = true; requestAnimationFrame(frame); return; }
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      if (last) { gaps.push(now - last); if (gaps.length > 60) gaps.shift(); }
      last = now;
      size();
      // Power saving: the phone held still a while (however it is tilted) is level from there, so the ring comes to rest.
      if (saver && kept && tilt > 0 && now - movedAt > TILT.settle * 1000) { level = kept; tilt = 0; want = [0, 0, 0]; }
      // It spins as the phone's tilt asks, with its momentum.
      if (dt > 0) steer(dt);
      if (reduced.matches) spin = [0, 0, 0];
      let r = Math.hypot(...spin);
      if (r < 1e-4 && Math.hypot(...want) < 1e-4) { spin = [0, 0, 0]; r = 0; }
      if (r > 0 && dt > 0) ring = square(mul(turnBy(apply(VIEW, spin.map((v) => v / r)), r * dt), ring));   // (about the phone's axis, as the view has it)
      const h0 = heart;
      const glow = reduced.matches || saver ? (mood === 'working' || mood === 'starting' ? 0.4 : 0) : glowNow(now);
      heart += (glow - heart) * Math.min(1, dt * 6);
      if (Math.abs(glow - heart) < 0.002) heart = glow;
      wake = Math.max(0, wake - dt / 1.3);
      if (from) {
        fadeK = ease(Math.min(1, (now - fadeAt) / FADE));
        if (fadeK >= 1) { from = null; fadeK = 1; }
      }
      const changing = r > 0 || Math.hypot(...want) > 0 || !!from || heart !== h0 || wake > 0 || dirty;
      try {
        const f = frameState();
        if (changing) { R.trace('live', f); dirty = false; }      // (the picture: drawn again only when it changes)
        if (R.pics.live) { R.show(R.pics.live, f, particlesOn() ? partTime(now) : 0, cw, ch); drawn++; }
      } catch (e) { broken = true; off(`The 3D scene stopped drawing: ${(e && e.message) || e}`); return; }
      if (!firstShown) { firstShown = true; say(`3D scene: first frame, ${cw} x ${ch} on the screen`); LAUNCH.met('scene'); }
      if (changing || particlesMove()) { asked = true; requestAnimationFrame(frame); }    // (else it rests until asked)
    }
    function go() { if (!asked) { asked = true; requestAnimationFrame(frame); } }
    document.addEventListener('visibilitychange', () => { last = 0; dirty = true; go(); });
    window.addEventListener('resize', () => { dirty = true; go(); });
    reduced.addEventListener('change', () => { dirty = true; go(); });
    if (MOTION.latest) took();
    go();
    return {
      resume() { last = 0; dirty = true; go(); },
      state(m) { if (m !== mood) { mood = m; go(); } },
      wake() { if (!reduced.matches && !saver) { wake = 1; go(); } },
      palette(next) {                               // (a palette chosen: its world grows over the old one, or comes at once)
        if (next === id && !from) return;
        try { R.world(next, PAL.scene(next)); } catch (e) { say(`3D scene: ${next} wouldn't build: ${(e && e.message) || e}`); return; }
        if (reduced.matches) { from = null; fadeK = 1; } else { from = id; fadeAt = performance.now(); fadeK = 0; }
        id = next;
        dirty = true;
        go();
      },
      look() {                                      // (for the checks)
        const w = PAL.scene(id) || {};
        const f = frameState(), p = R.pics.live;
        return { spin: spin.slice(), want: want.slice(), tilt, held: tilt, axis: axis.slice(), ring: ring.slice(), world: id, from,
          mood, heart, draw: DRAW, picture: p ? [p.w, p.h] : null, asked: [f.w, f.h], samples: f.samples, canvas: [cw, ch],
          points: [window.innerWidth, window.innerHeight], drawn, gaps: gaps.slice(), metal: (w.ringA || []).slice(),
          parts: particlesOn() ? w.parts.count : 0, saving: saver, partsMove: particlesMove(),
          partTime: particlesOn() ? partTime(performance.now()) : 0 };
      },
    };
  } catch (e) {
    return off(`The 3D scene couldn't start: ${(e && e.message) || e}`);
  }
})(); }
let realScene = null, moodNow = null;
const scene = {
  state(m) { moodNow = m; if (realScene) realScene.state(m); },
  wake() { if (realScene && !SCENE_HELD) realScene.wake(); },
  palette(id) { if (realScene) realScene.palette(id); },
  look() { return realScene ? Object.assign(realScene.look(), { held: SCENE_HELD }) : { built: false, held: true, drawn: 0 }; },
};
// (0.0.28) The chat's background: the 3D world, as before, or a still one that saves battery. Kept on the phone. With a still one, the scene
// isn't made (or rests, chosen while it ran), the apps stop reading the phone's motion ({motion: false}), and the
// palette still colours it all.
const BACKS = [
  { id: '3d', name: '3D world', line: 'Moves with the phone: most battery' },
  { id: 'rest', name: '3D world, resting', line: 'Still until you tilt the phone' },   // (0.0.31: was the Power saving switch)
  { id: 'picture', name: 'Picture of the world', line: 'Still: a picture of the palette\'s world' },
  { id: 'gradient', name: 'Gradient', line: 'Still: the palette\'s sky to its horizon' },
  { id: 'plain', name: 'Plain color', line: 'Still: the least of all' },
  { id: 'glow', name: 'Soft glow', line: 'A slow light the screen draws itself' },   // (0.0.31: each line one line on a phone)
];
let BACK = BACKS.some((b) => b.id === store.get('back', '3d')) ? store.get('back', '3d') : '3d';
if (BACK === '3d' && store.get('power', false) === true) { BACK = 'rest'; store.set('back', BACK); }   // (0.0.30's switch, on: the resting world)
store.set('power', false);
function live3d() { return BACK === '3d' || BACK === 'rest'; }
function backColours() {
  const c = PAL.list.length ? PAL.swatch(PAL.current()) : null;
  const st = $('still');
  if (!st) return;
  st.dataset.kind = BACK;
  if (!c) return;
  st.style.setProperty('--still-a', c.top);
  st.style.setProperty('--still-b', c.mid);
  st.style.setProperty('--still-c', c.hor);
  st.style.setProperty('--still-h', c.heart);
  st.style.setProperty('--still-pic', c.pic ? `url("${c.pic}")` : 'none');
}
/* The phone's motion read while the 3D world is the background, or (0.0.34) while an app in sight asked for it
   (pocketgod.on('motion'): apps.js, appWantsMotion); told only when that changes. */
let motionTold = null;
function tellMotion() {
  const want = live3d() || (typeof appWantsMotion === 'function' && appWantsMotion());
  if (!native || want === motionTold) return;
  motionTold = want;
  try { native.postMessage({ motion: want }); } catch { /* not there */ }
}
function applyBack() {
  const still = !live3d();
  if (POWER.on !== (BACK === 'rest')) { POWER.on = BACK === 'rest'; powerChanged(); }
  document.documentElement.classList.toggle('still-back', still);
  backColours();
  sceneShown(!still);
  tellMotion();
  say(`background: ${BACK}`);
}
function drawBacks() {
  const box = $('backs');
  if (!box) return;
  if (!box.children.length) {
    for (const b of BACKS) {
      const row = el('button', 'back-row', `<span class="back-art" data-back="${b.id}"></span><span class="back-text"><span>${esc(b.name)}</span><span class="back-line">${esc(b.line)}</span></span><span class="back-tick" aria-hidden="true">\u2713</span>`);
      row.type = 'button';
      row.dataset.id = b.id;
      row.setAttribute('role', 'radio');
      row.onclick = () => { if (BACK === b.id) return; buzz('select'); BACK = b.id; store.set('back', BACK); applyBack(); drawBacks(); drawPalettes(); };
      box.append(row);
    }
  }
  const c = PAL.list.length ? PAL.swatch(PAL.current()) : null;
  for (const row of box.children) {
    row.setAttribute('aria-checked', String(row.dataset.id === BACK));
    const art = row.querySelector('.back-art');
    if (c) art.style.background = { '3d': c.pic ? `center / cover url("${c.pic}")` : c.mid, rest: c.pic ? `center / cover url("${c.pic}")` : c.mid, picture: c.pic ? `center / cover url("${c.pic}")` : c.mid,
      gradient: `linear-gradient(180deg, ${c.top}, ${c.mid}, ${c.hor})`, plain: c.mid, glow: `radial-gradient(circle at 50% 45%, ${c.heart}, ${c.mid} 70%)` }[row.dataset.id];
  }
  $('backs-foot').textContent = { '3d': 'Drawn live, turning with the phone.', rest: 'It rests while you hold the phone still, however it is tilted, and turns as you tilt it.' }[BACK]
    || 'Still: nothing is drawn frame by frame, and the phone\'s motion isn\'t read.';
}
let sceneWaits = false;
function sceneShown(on) {                           // (the 3D background chosen, or a still one)
  SCENE_HELD = !on;
  if (!on) return;
  if (!realScene && !SAFE && !LAUNCH.played) {      // (0.0.32: nothing heavy while the launch picture moves: the scene
    if (!sceneWaits) {                              //  is made once it has played, and drawn under it before it goes)
      sceneWaits = true;
      LAUNCH.need('scene');
      LAUNCH.afterPlayed(() => { sceneWaits = false; if (SCENE_HELD) LAUNCH.met('scene'); else sceneShown(true); });
    }
    return;
  }
  if (!realScene) { realScene = makeScene(); if (moodNow) realScene.state(moodNow); }
  if (realScene.resume) realScene.resume();
}
applyBack();                                        // (as the page starts: the scene made only for the 3D one)
setTimeout(() => followHelpers(), 2000);             // (0.0.29: helpers still working in the background, followed again)

// ---- the endpoints

const helper = { state: 'unknown', version: '', endpoints: [], launchers: 0, skills: false, pictures: false, models: null };
let reach = 'unknown';                          // whether the computer answers at all: ok, none
let mine = store.get('endpoints', []);          // added on this phone: {id, name, address, key, kind}
const seen = {};                                // endpoint id -> {state, kind} as last looked at

/* The model running on the computer, by its launcher's name ('' when none). */
function runningName() {
  const m = helper.models;
  if (!m || !m.running) return '';
  const run = (m.launchers || []).find((x) => x.id === m.running);
  return run ? run.name : '';
}
/* Everything there is to talk to. The models' own server (models: true, the one the launchers' models answer on) is
   never shown as itself: it is "the model", by the name of whichever runs; you choose which in the model sheet. */
function endpoints() {
  const out = [];
  if (helper.state === 'ok') {
    for (const e of helper.endpoints) {
      out.push({ id: 'h:' + e.id, name: e.models ? runningName() || 'Your model' : e.name, base: `${DOOR}/e/${e.id}`,
        via: 'helper', kind: e.kind, models: !!e.models, state: (seen['h:' + e.id] || {}).state || e.state,
        fenced: !!e.fenced, why: e.why || '' });
    }
  }
  for (const e of mine) {
    const s = seen[e.id] || {};
    out.push({ id: e.id, name: e.name, base: baseOf(e.address) || '', via: 'phone', key: e.key || '',
      kind: e.kind || s.kind || null, state: s.state || 'unknown', address: e.address });
  }
  return out;
}
function endpoint(id) { return endpoints().find((e) => e.id === id) || null; }
/* The fence: what PocketGod runs every agent's work in on the computer (low trust, a write-restricted token: it may
   change nothing outside the work folder). With it required, the phone uses no agent outside it. */
function fenceOn() { return helper.state === 'ok' && helper.fence ? helper.fence : null; }
function unfenced(ep) { const f = fenceOn(); return !!(ep && ep.kind === 'runs' && f && f.required && !ep.fenced); }
function nameIn(ep) { return ep.models && !runningName() ? 'your model' : ep.name; }     // (within a sentence)
function kindWord(k) { return k === 'runs' ? 'Agent' : k === 'chat' ? 'Model' : 'Not checked'; }

function headersFor(ep, extra) {
  const h = Object.assign({}, extra || {});
  if (!ep || ep.via === 'helper') h['X-PocketGod-Key'] = key;
  else if (ep.key) h.Authorization = 'Bearer ' + ep.key;
  return h;
}

const pause = (ms) => new Promise((go) => setTimeout(go, ms));
/* A request to an endpoint (ep) or, with ep null, to PocketGod's door: {ok, status, data, offline, ours}. A connection
   that drops for a moment isn't the computer gone (0.0.17): a GET is asked again once, a moment later; opts.tries asks
   anything else again (only what is safe to send twice: a run with its Idempotency-Key, opts.headers). */
async function call(ep, method, path, body, timeout = 15000, opts = {}) {
  const tries = opts.tries || (method === 'GET' ? 2 : 1);
  for (let i = 0; ; i++) {
    const r = await callOnce(ep, method, path, body, timeout, opts.headers);
    if (!r.offline || i + 1 >= tries) return r;
    await pause(i ? 2500 : 900);
  }
}
async function callOnce(ep, method, path, body, timeout, extra) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    const headers = headersFor(ep, Object.assign(body !== undefined ? { 'Content-Type': 'application/json' } : {}, extra || {}));
    const r = await fetch((ep ? ep.base : DOOR) + path, { method, headers, cache: 'no-store', signal: stop.signal,
      body: body === undefined ? undefined : JSON.stringify(body) });
    let data = null;
    try { data = await r.json(); } catch { data = null; }
    reach = 'ok';
    const res = { ok: r.ok, status: r.status, ours: !!r.headers.get('X-PocketGod'), data };
    if (ep) noteAnswer(ep, res);
    return res;
  } catch {
    return { ok: false, status: 0, ours: false, data: null, offline: true };
  } finally {
    clearTimeout(timer);
  }
}

/* What an answer says about its endpoint: off, or turning the key away. */
function noteAnswer(ep, r) {
  const type = r.data && r.data.error && r.data.error.type;
  let state = null;
  if (type === 'endpoint_off') state = 'off';
  else if (type === 'no_model') state = 'nomodel';
  else if (type === 'not_fenced') state = 'unfenced';
  else if (type === 'endpoint_key' || (ep.via === 'phone' && (r.status === 401 || r.status === 403))) state = 'key';
  else if (type === 'key') { helper.state = key ? 'key' : 'nokey'; return; }
  else if (r.ok) state = 'ready';
  if (state) seen[ep.id] = Object.assign({}, seen[ep.id], { state });
}

/* Why something asked of the computer didn't happen. doing: what it was ("starting a chat"), said as what didn't
   happen; null under a message that says "Not sent" itself (0.0.17: it said so twice). */
function errorText(r, ep, doing) {
  const e = (r.data && r.data.error) || {};
  const name = ep ? ep.name : 'PocketGod';
  const so = doing ? `, so ${doing} didn't happen` : '';
  if (r.offline) return `Couldn't reach the computer${so}. ${reachAdvice()}`;
  if (e.type === 'key') return 'Your phone key is missing or wrong: type it in Settings.';
  if (e.type === 'endpoint_off') return `${name} isn't answering on the computer${so}.`;
  if (e.type === 'no_model') return `No model is running on the computer${so}: start one.`;
  if (e.type === 'not_fenced') return `${name} isn't inside PocketGod's fence on the computer${so}.`;
  if (e.type === 'endpoint_key' || r.status === 401 || r.status === 403) return `${name} turned the key away: check it in Settings.`;
  if (r.status === 429) return `${name} is busy with other work: try again in a moment.`;
  if (e.code === 'permission_denied' || String(e.message || '').includes('permission_denied')) {
    return 'That chat was started somewhere else and can\'t go on from here: start a new chat.';
  }
  if (r.status === 404) {
    return `${name} has nothing there (404)${so}: ` + (ep && ep.via === 'helper'
      ? 'check it in PocketGod\'s settings on the computer.' : 'check its address in Settings.');
  }
  return (typeof e === 'string' ? e : e.message) || `${name} answered ${r.status || 'nothing'}${so}.`;
}
/* Under a message that didn't go: "Not sent: " and why. */
function notSent(r, ep) { const t = errorText(r, ep, null); return 'Not sent: ' + t.charAt(0).toLowerCase() + t.slice(1); }

/* What an endpoint is, and whether it answers: {state: ready|key|off|odd|nomodel, kind, models}. nomodel: the server
   models answer on, with none running (PocketGod on the computer knows its port). */
async function probe(ep) {
  let state = 'off';
  for (const [kind, path] of [['runs', '/api/sessions?limit=1'], ['chat', '/v1/models']]) {
    if (ep.kind && ep.kind !== kind) continue;
    const r = await call(ep, 'GET', path, undefined, 8000);
    if (r.offline) return { state: 'off', kind: ep.kind };
    if (r.status === 401 || r.status === 403 || (r.data && r.data.error && r.data.error.type === 'endpoint_key')) return { state: 'key', kind: ep.kind };
    if (r.data && r.data.error && r.data.error.type === 'key') return { state: 'helper', kind: ep.kind };
    if (r.data && r.data.error && r.data.error.type === 'endpoint_off') return { state: 'off', kind: ep.kind };
    if (r.data && r.data.error && r.data.error.type === 'no_model') return { state: 'nomodel', kind: 'chat' };
    if (r.ok && r.data && Array.isArray(r.data.data)) {
      return { state: 'ready', kind, models: kind === 'chat' ? r.data.data.map((m) => m.id).filter(Boolean) : null };
    }
    state = 'odd';
  }
  return { state, kind: ep.kind };
}

// ---- PocketGod on the computer, and the models it may start

let looking = false;
let looked = false;          // (the computer looked at once: until then the status card says it is checking)
let pinged = false;                             // (the first answer, for the app's start log)
let missed = 0;              // (pings in a row the computer didn't answer: 0.0.17, three before it is out of reach)
/* This phone's own Tailscale (0.0.18): with the computer out of reach the app is asked whether this phone has a
   Tailscale address (a tunnel's, in Tailscale's ranges), so the advice names the side that is off. null: not known
   (in a browser, or before the app has answered). */
let phoneTail = null;
window.pgNet = (n) => {
  const was = phoneTail;
  phoneTail = n && typeof n.tailscale === 'boolean' ? n.tailscale : null;
  if (was !== phoneTail) { paint(); if (!$('setup').hidden && reach === 'none') connectNote(reachAdvice(), true); }
};
function askNet() { if (native) native.postMessage({ net: true }); }
function reachAdvice() {
  if (phoneTail === false) return 'Tailscale is off on this phone: turn it on in the Tailscale app.';
  if (phoneTail === true) return 'This phone\'s Tailscale is on: the computer may be asleep, or its Tailscale off.';
  return 'Is Tailscale on, here and there?';
}

async function lookHelper() {
  if (looking) return;
  looking = true;
  let soon = false;
  try {
    const asked = performance.now();
    const r = await call(null, 'GET', '/ping', undefined, 8000, { tries: 1 });
    if (!pinged) { pinged = true; say(`the computer: ${r.offline ? 'not reached' : r.ours ? 'PocketGod answered' : 'answered (' + r.status + ')'} in ${Math.round(performance.now() - asked)} ms`); }
    if (r.offline && ++missed < 3 && reach !== 'none') {         // (a moment's drop, or the network waking: again soon)
      soon = true;
      setTimeout(lookHelper, missed === 1 ? 1500 : 4000);
      return;
    }
    if (r.offline) { reach = 'none'; helper.state = helper.state === 'ok' ? 'ok' : 'unknown'; askNet(); return; }
    missed = 0;
    reach = 'ok';
    if (!r.ours) helper.state = r.status === 502 ? 'off' : 'none';
    else if (!key) helper.state = 'nokey';
    else helper.state = r.data && r.data.key ? 'ok' : 'key';
    if (r.ours) helper.version = (r.data && r.data.pocket_god) || '';
    if (helper.state === 'ok') {
      const s = await call(null, 'GET', '/status');
      if (s.ok && s.data) {
        helper.endpoints = s.data.endpoints || [];
        helper.launchers = s.data.launchers || 0;
        helper.skills = !!s.data.skills;
        helper.pictures = !!s.data.pictures;
        helper.fence = s.data.fence || null;
        for (const e of helper.endpoints) seen['h:' + e.id] = { state: e.state, kind: e.kind };
      }
      if (helper.launchers) {
        const m = await call(null, 'GET', '/models');
        if (m.ok) helper.models = m.data;
      } else helper.models = null;
    }
  } finally {
    looking = false;
    if (!soon) looked = true;
    if (helper.state === 'ok') store.set('connected', true);
    swFollow();
    paint();
    if (helper.state === 'ok') phoneWork();
  }
}

async function lookMine() {
  for (const e of mine) {
    const ep = endpoint(e.id);
    if (!ep) continue;
    const found = await probe(ep);
    seen[e.id] = { state: found.state, kind: found.kind || e.kind };
    if (found.kind && !e.kind) { e.kind = found.kind; store.set('endpoints', mine); }
  }
  paint();
}

// ---- Markdown, safely: everything is escaped first; links only http(s)

// A picture an answer named: MEDIA:<path> (as agents write it), shown from the computer when PocketGod there may.
const MEDIA = /MEDIA:\s*(?:`([^`\n]+)`|"([^"\n]+)"|'([^'\n]+)'|((?:[A-Za-z]:[\\/]|\/|~\/)[^\s`"'<>]+))/gi;
const media = new Map();
function mediaHtml(path) {
  const clean = path.replace(/[.,;:)\]]+$/, '');
  if (/\.(png|jpe?g|gif|webp)$/i.test(clean) && helper.state === 'ok' && helper.pictures) {
    return `<img class="pic" data-path="${esc(clean)}" alt="A picture on the computer"${media.get(clean) ? ` src="${media.get(clean)}"` : ''}>`;
  }
  return `<span class="file">A file on the computer: <code>${esc(clean)}</code></span>`;
}
async function showPictures(root) {
  for (const img of root.querySelectorAll('img.pic[data-path]:not([src])')) {
    const path = img.dataset.path;
    if (media.get(path)) { img.src = media.get(path); continue; }
    if (media.has(path)) continue;
    media.set(path, '');
    try {
      const r = await fetch(`${DOOR}/media?path=${encodeURIComponent(path)}`, { headers: { 'X-PocketGod-Key': key } });
      if (!r.ok) throw new Error(String(r.status));
      const url = URL.createObjectURL(await r.blob());
      media.set(path, url);
      for (const same of document.querySelectorAll('img.pic[data-path]')) if (same.dataset.path === path) same.src = url;
    } catch {
      media.delete(path);
      for (const same of document.querySelectorAll('img.pic[data-path]:not([src])')) {
        if (same.dataset.path === path) same.replaceWith(el('span', 'file', `A picture on the computer that couldn't be shown: <code>${esc(path)}</code>`));
      }
    }
  }
}

function inline(s) {
  const pieces = [];
  let last = 0;
  for (const m of s.matchAll(MEDIA)) {
    pieces.push(s.slice(last, m.index), { media: m[1] || m[2] || m[3] || m[4] });
    last = m.index + m[0].length;
  }
  pieces.push(s.slice(last));
  return pieces.map((p) => (typeof p === 'string' ? inlineText(p) : mediaHtml(p.media))).join('');
}
function inlineText(s) {
  return s.split(/(`[^`\n]+`)/g).map((part) => {
    if (part.length > 1 && part[0] === '`' && part[part.length - 1] === '`') return '<code>' + esc(part.slice(1, -1)) + '</code>';
    let t = esc(part);
    t = t.replace(/!\[([^\]\n]*)\]\(((?:https:\/\/|data:image\/(?:png|jpeg|gif|webp);base64,)[^\s)]+)\)/g, '<img class="pic" src="$2" alt="$1">');
    t = t.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
    t = t.replace(/(^|[\s(])(https?:\/\/[^\s<)"]+)/g, '$1<a href="$2">$2</a>');
    t = t.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    t = t.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<i>$2</i>');
    return t;
  }).join('');
}
function codeBlock(code) {
  return `<div class="code"><button class="copy" type="button">Copy</button><pre><code>${esc(code)}</code></pre></div>`;
}
function table(rows) {
  const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const head = cells(rows[0]);
  const body = rows.slice(2).map(cells);
  return '<table><tr>' + head.map((h) => `<th>${inline(h)}</th>`).join('') + '</tr>'
    + body.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</table>';
}
function md(src) {
  const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
  let html = '';
  let para = [];
  const flush = () => { if (para.length) { html += '<p>' + para.map(inline).join('<br>') + '</p>'; para = []; } };
  const bullet = /^\s*[-*+]\s+/;
  const number = /^\s*\d+[.)]\s+/;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const code = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      i++;
      html += codeBlock(code.join('\n'));
      continue;
    }
    if (/^\s*$/.test(line)) { flush(); i++; continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { flush(); const t = h[1].length <= 2 ? 'h3' : 'h4'; html += `<${t}>${inline(h[2])}</${t}>`; i++; continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flush(); html += '<hr>'; i++; continue; }
    if (bullet.test(line) || number.test(line)) {
      flush();
      const kind = number.test(line) ? number : bullet;
      const items = [];
      while (i < lines.length && kind.test(lines[i])) {
        items.push(lines[i].replace(kind, ''));
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !bullet.test(lines[i]) && !number.test(lines[i])) {
          items[items.length - 1] += '\n' + lines[i++].trim();
        }
      }
      const t = kind === number ? 'ol' : 'ul';
      html += `<${t}>` + items.map((x) => '<li>' + x.split('\n').map(inline).join('<br>') + '</li>').join('') + `</${t}>`;
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const q = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      html += '<blockquote>' + md(q.join('\n')) + '</blockquote>';
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flush();
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      html += table(rows);
      continue;
    }
    para.push(line);
    i++;
  }
  flush();
  return html;
}

// ---- screens: pushed and popped as iOS does, with the edge swipe back

const screens = ['chats'];
function topScreen() { return screens[screens.length - 1]; }
function push(id, still) {
  if (topScreen() === id) return;
  const from = $(topScreen());
  // (0.0.35: a plugin's chat rises over the plugin from below, the plugin staying in sight above it: not hidden, not moved)
  const docking = id === 'chat' && from.id === 'appview' && $('chat').classList.contains('in-app');
  if (from.id === 'appview' && !docking && typeof appEvent === 'function' && appsNow.shown) appEvent(appsNow.shown, 'hide');
  const to = $(id);
  to.hidden = false;
  to.classList.add('off', 'still');
  void to.offsetWidth;
  to.classList.remove('still');
  if (still) { to.classList.add('still'); from.classList.add('still'); }
  to.classList.remove('off');
  if (!docking) from.classList.add('under');
  screens.push(id);
  const back = to.querySelector('[data-back] span');
  if (back) back.textContent = docking ? 'Close' : { chats: 'Chats', chat: 'Chat', settings: 'Settings', endpoints: 'Endpoints', apps: 'Apps' }[from.id]
    || 'Back';                                       // (0.0.31: an app's page said "< Tally" under "Tally")
  if (still) requestAnimationFrame(() => { to.classList.remove('still'); from.classList.remove('still'); });
  barLook(to);
  if (typeof appsMoved === 'function') appsMoved();
}
function pop() {
  if (screens.length < 2) return;
  const id = screens.pop();
  const from = $(id);
  const to = $(topScreen());
  from.classList.add('off');
  to.classList.remove('under');
  setTimeout(() => { if (!screens.includes(id)) from.hidden = true; }, 420);
  if (id === 'chat') leaveChat();
  if (id === 'appview' && typeof appEvent === 'function' && appsNow.shown) appEvent(appsNow.shown, 'hide');
  if (typeof appsMoved === 'function') appsMoved();
  if (topScreen() === 'appview' && typeof appEvent === 'function' && appsNow.shown) appEvent(appsNow.shown, 'show');
  if (topScreen() === 'apps' && typeof drawApps === 'function') drawApps(true);     // (0.0.34: read again: one may be gone)
  if (topScreen() === 'chats') drawChats();
  if (topScreen() === 'settings') drawSettings();
  if (topScreen() === 'endpoints') drawEndpoints();
}
for (const b of document.querySelectorAll('[data-back]')) b.onclick = () => pop();
/* (0.0.31) Back, as the phones give it (Android's Back key and edge gesture; the iPhone's edge swipe over an app's own
   view, which the page doesn't see): a sheet put away, else a screen back. False on the first screen with no sheet:
   Android then sends PocketGod to the background, as before. */
window.pgBack = () => {
  if (LAUNCH.covering()) return true;              // (0.0.32: the launch picture takes it, as it takes taps)
  if (sheet) { closeSheet(); return true; }
  if (screens.length > 1) { pop(); return true; }
  return false;
};

function barLook(screen) {
  const scroll = screen.querySelector('.scroll');
  const bar = screen.querySelector('.bar');
  if (!scroll || !bar) return;
  const large = screen.querySelector('.large');
  bar.classList.toggle('scrolled', scroll.scrollTop > (large ? large.offsetHeight - 6 : 2));
}
for (const s of document.querySelectorAll('.screen')) {
  const scroll = s.querySelector('.scroll');
  if (scroll) scroll.addEventListener('scroll', () => barLook(s), { passive: true });
}

/* The edge swipe: from the left edge of a pushed screen, back. */
(function edgeSwipe() {
  let drag = null;
  document.addEventListener('touchstart', (ev) => {
    if (screens.length < 2 || ev.touches.length !== 1 || sheetOpen() || (typeof appChatDocked === 'function' && appChatDocked())) return;
    const t = ev.touches[0];
    if (t.clientX > 24) return;
    drag = { x: t.clientX, y: t.clientY, at: Date.now(), dx: 0, going: false };
  }, { passive: true });
  document.addEventListener('touchmove', (ev) => {
    if (!drag) return;
    const t = ev.touches[0];
    const dx = t.clientX - drag.x;
    const dy = t.clientY - drag.y;
    if (!drag.going) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) { drag = null; return; }
      if (dx < 8) return;
      drag.going = true;
      $(topScreen()).classList.add('still');
      $(screens[screens.length - 2]).classList.add('still');
    }
    drag.dx = Math.max(0, dx);
    const w = window.innerWidth;
    $(topScreen()).style.transform = `translateX(${drag.dx}px)`;
    $(screens[screens.length - 2]).style.transform = `translateX(${-28 + 28 * (drag.dx / w)}%)`;
    $(screens[screens.length - 2]).style.opacity = String(Math.min(1, drag.dx / w * 1.4));
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!drag || !drag.going) { drag = null; return; }
    const w = window.innerWidth;
    const fast = drag.dx / Math.max(1, Date.now() - drag.at) > 0.5;
    const cur = $(topScreen());
    const under = $(screens[screens.length - 2]);
    cur.classList.remove('still');
    under.classList.remove('still');
    cur.style.transform = '';
    under.style.transform = '';
    under.style.opacity = '';
    if (drag.dx > w * 0.35 || fast) pop();
    drag = null;
  });
}());

// ---- sheets: they spring up, their parts a beat apart; a grab or a swipe down puts them away

let sheet = null;
function sheetOpen() { return !!sheet; }
function openSheet(id) {
  closeSheet(true);
  const s = $(id);
  sheet = id;
  document.body.classList.add('sheet-up');         // (0.0.31: the front layer alone moves)
  $('shade').hidden = false;
  $('shade').classList.remove('on');
  s.hidden = false;
  for (const b of s.querySelectorAll('.sheet-body')) b.scrollTop = 0;
  fitSheet(s);
  s.classList.add('away');
  void s.offsetWidth;
  s.classList.remove('away');
  $('shade').classList.add('on');
  [...s.querySelectorAll('.sheet-body > :not([hidden]), .sheet-foot')].forEach((k, i) => enter(k, i));
  if (typeof appsMoved === 'function') appsMoved();
}
function closeSheet(now) {
  if (!sheet) return;
  const s = $(sheet);
  if (sheet === 'model-sheet' && modelTimer) { clearInterval(modelTimer); modelTimer = null; }
  if (sheet === 'ask-sheet') askGone();                                  // (swiped away, or another over it: no)
  if (sheet === 'camera-sheet' || sheet === 'record-sheet') mediaGone();
  if (sheet === 'app-dialog-sheet' && typeof dialogGone === 'function') { sheet = null; dialogGone(); sheet = 'app-dialog-sheet'; }  // (an app's alert put away: no)
  if (sheet === 'app-pick-sheet' && typeof pickGone === 'function') pickGone();                  // (an app's picker put away: nothing chosen)
  sheet = null;
  document.body.classList.remove('sheet-up');
  if (typeof appsMoved === 'function') setTimeout(appsMoved, 0);
  $('shade').classList.remove('on');
  if (now) { s.hidden = true; $('shade').hidden = true; return; }
  s.classList.add('away');
  setTimeout(() => { if (sheet !== s.id) s.hidden = true; if (!sheet) $('shade').hidden = true; }, 330);
}
/* A sheet never stops across the title of the screen behind it (its bar, and its big title while that shows): it stops
   8px below them, or rises to the status bar and covers them (0.0.18; 0.0.17's tallest stopped 24px under the status
   bar, across the bar's "< Chats" and title). Fitted as it opens, and again as what it holds changes. */
function fitSheet(s) {
  if (!s || s.hidden) return;
  const under = $(topScreen());
  let edge = 0;
  if (under) for (const t of under.querySelectorAll('.bar, .large')) {
    const r = t.getBoundingClientRect();
    if (r.height && r.bottom > 0) edge = Math.max(edge, r.bottom);
  }
  s.classList.remove('tall');
  let need = s.offsetHeight;                     // (its height as it is, and what its lists hide under their scroll)
  for (const b of s.querySelectorAll('.sheet-body')) if (b.getClientRects().length) need += b.scrollHeight - b.clientHeight;
  s.classList.toggle('tall', ($('stack').clientHeight || innerHeight) - need < edge + 8);
}
for (const s of document.querySelectorAll('.sheet')) {
  let soon = 0;
  new MutationObserver(() => {
    if (sheet !== s.id || soon) return;
    soon = requestAnimationFrame(() => { soon = 0; fitSheet(s); });
  }).observe(s, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
}
$('shade').onclick = () => closeSheet();
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => closeSheet();
$('working').onclick = () => {                      // (0.0.28; never over a question being asked: that would say no)
  if (sheet === 'ask-sheet') return;
  buzz('select');
  $('working-list').dataset.key = '';
  openSheet('working-sheet');
  drawWorking();
};
for (const s of document.querySelectorAll('.sheet')) {
  let y0 = null;
  const grip = [s.querySelector('.grabber'), s.querySelector('.sheet-bar')].filter(Boolean);   // (an ask has no bar)
  for (const g of grip) {
    g.addEventListener('touchstart', (ev) => { y0 = ev.touches[0].clientY; s.style.transition = 'none'; }, { passive: true });
    g.addEventListener('touchmove', (ev) => { if (y0 != null) s.style.transform = `translateY(${Math.max(0, ev.touches[0].clientY - y0)}px)`; }, { passive: true });
    g.addEventListener('touchend', (ev) => {
      if (y0 == null) return;
      const dy = (ev.changedTouches[0] || {}).clientY - y0;
      s.style.transition = '';
      s.style.transform = '';
      y0 = null;
      if (dy > 80) closeSheet();
    });
  }
}

// ---- what is going on: the light, the model, a start or stop followed to its end, the status card and the strip

/* The light: the app's ring, lit as the model is (ready: gold, with a glow; starting, stopping, checking: its dashes
   turn, amber; failed or out of reach: red; none: grey). Where it comes to ready, it sends a ripple out once. */
function ring(state) {
  const cls = { ready: 'ready', sleeping: 'sleeping', starting: 'busy', stopping: 'busy', checking: 'busy', failed: 'bad', off: 'bad' }[state] || '';
  return `<span class="light ${cls}"><svg class="ring" viewBox="0 0 24 24" aria-hidden="true"><circle class="o" cx="12" cy="12" r="8.6"/><circle class="c" cx="12" cy="12" r="3.4"/></svg></span>`;
}
function drawLight(slot, state) {
  const was = slot.dataset.state;
  if (was === state && slot.firstChild) return;
  slot.dataset.state = state;
  slot.innerHTML = ring(state);
  if (state === 'ready' && was && was !== 'ready' && !reduced.matches) slot.firstChild.classList.add('flash');
}
function modelLook() {
  const m = helper.models;
  if (!m || helper.state !== 'ok' || !helper.launchers) return null;
  const run = (m.launchers || []).find((x) => x.id === m.running);
  const name = run ? run.name : m.running === 'other' ? 'A model' : '';
  const loads = m.loads_in ? ` (${m.loads_in})` : '';
  if (m.doing) {
    const stopping = m.doing.step === 'stopping';
    return { state: stopping ? 'stopping' : 'starting', name: m.doing.name || name, line: stopping ? 'Stopping' : 'Starting',
      sentence: stopping ? 'Stopping the running model.' : `Starting ${m.doing.name}.` };
  }
  if (!m.running) {
    return m.state === 'starting' ? { state: 'starting', name: 'A model', line: 'Starting', sentence: 'A model is starting.' }
      : { state: 'stopped', name: 'No model running', line: 'Start one to chat', sentence: 'No model is running on the computer.' };
  }
  const look = {                    // [its line, its sentence, what its row in the model sheet can't say]
    ready: ['Ready', `${name} is ready.`, ''],
    starting: [`Loading${loads}`, `${name} is loading${loads}.`, m.loads_in ? `It loads in ${m.loads_in}.` : ''],
    sleeping: ['Resting: a message starts it', `${name} is resting: your next message starts it again.`, 'Your next message starts it again.'],
    stopping: ['Stopping', 'The model is stopping.', ''],
    failed: ['Didn\'t start', 'The model didn\'t start: look at its window on the computer.', 'Look at its window on the computer.'],
  }[m.state] || ['Ready', `${name} is ready.`, ''];
  return { state: m.state, name, line: m.note || look[0], sentence: m.note || look[1], more: m.note || look[2], busy: m.busy, note: m.note };
}

/* A start or stop asked from this phone, followed until the model is ready (or stopped, or it went wrong). The model
   sheet shows its steps; the status card and a chat's strip show the one going on. The steps:
     sent   to the computer, until it answers (202: it got it, and is at it)
     stop   the running model stopping (when one runs, or a stop was asked)
     open   the model's launcher starting it, until its port answers
     load   the model loading, until its server says it is ready
   {action, model, name, from, fromName, at, got, phase, phaseAt, before, end, ok, message, failedAt} */
let sw = null;
let swTimer = null;
function swPhase() {
  const m = helper.models || {};
  if (!sw.got) return 'sent';
  if (m.doing) return m.doing.step === 'stopping' ? 'stop' : 'open';
  if (sw.action === 'stop') return m.running ? 'stop' : 'done';
  if (m.running === sw.model) return ['ready', 'sleeping'].includes(m.state) ? 'done' : 'load';
  return sw.phase === 'stop' || sw.phase === 'sent' ? 'open' : sw.phase;
}
function swFollow() {
  if (!sw || sw.end || !sw.got) return;
  const m = helper.models || {};
  const phase = swPhase();
  if (phase !== sw.phase) { sw.phase = phase; sw.phaseAt = Date.now(); }
  const last = m.last && m.last.at > sw.before ? m.last : null;            // (what the computer said as it finished this one)
  if (last && !last.ok) { swEnd(false, last.message); return; }
  if (phase === 'done') { swEnd(true); return; }
  if (sw.action === 'start' && !m.doing && last && m.running === sw.model && m.state === 'failed') {
    swEnd(false, `${sw.name} didn't start: look at its window on the computer.`);
  } else if (sw.action === 'start' && !m.doing && last && !m.running && Date.now() - sw.phaseAt > 10000) {
    swEnd(false, `${sw.name} stopped as it started: look at its window on the computer.`);
  }
}
function swEnd(ok, message) {
  if (!sw || sw.end) return;
  sw.end = Date.now();
  sw.ok = ok;
  sw.message = message || '';
  sw.failedAt = ok ? null : sw.phase === 'done' ? 'load' : sw.phase;
  buzz(ok ? 'success' : 'error');
  if (ok && sw.action === 'start') scene.wake();
  const was = sw;
  setTimeout(() => { if (sw === was) { sw = null; paint(); } }, ok ? 4500 : 20000);      // (the steps stay a moment, then go)
  paint();
  sendHeld();
}
function swWatch() {
  if (swTimer) return;
  swTimer = setInterval(async () => {
    if (!sw || sw.end) { clearInterval(swTimer); swTimer = null; return; }
    if (helper.state === 'ok') {
      const r = await call(null, 'GET', '/models', undefined, 6000);
      if (r.ok) helper.models = r.data;
    }
    swFollow();
    paint();
  }, 1000);
}
/* Ask the computer to start a model (its launcher's id) or to stop the one running, and follow it. Says 'busy' (the
   model is answering: ask again with force to go anyway), what went wrong, or null (asked, and followed). */
async function askSwitch(action, model, force) {
  const m = helper.models || {};
  const x = (m.launchers || []).find((l) => l.id === model);
  const starting = action === 'start';
  sw = { action, model: starting ? model : m.running, name: starting ? (x ? x.name : 'The model') : runningName() || 'The model',
    from: starting && m.running && m.running !== model ? m.running : null, fromName: runningName() || 'the running model',
    at: Date.now(), got: 0, phase: 'sent', phaseAt: Date.now(), before: (m.last && m.last.at) || 0, end: 0 };
  paint();
  const r = await call(null, 'POST', starting ? '/models/start' : '/models/stop', starting ? { model, force: !!force } : { force: !!force });
  if (r.status === 409 && r.data && r.data.error === 'busy') { sw = null; paint(); return 'busy'; }
  if (!r.ok) {
    const why = r.data && r.data.message ? r.data.message : errorText(r, null, starting ? 'starting it' : 'stopping it');
    swEnd(false, why);
    return why;
  }
  sw.got = Date.now();
  buzz('soft');
  if (r.data && r.data.already) { sw.phase = 'done'; swEnd(true); return null; }
  if (r.data && r.data.doing) helper.models = Object.assign({}, m, { doing: r.data.doing });
  swFollow();
  swWatch();
  setTimeout(paint, 1700);                       // (then "The computer got it" gives way to the step it is at)
  paint();
  return null;
}
function swSteps() {
  if (!sw) return [];
  const m = helper.models || {};
  const starting = sw.action === 'start';
  const order = ['sent'].concat(sw.from || !starting ? ['stop'] : [], starting ? ['open', 'load'] : []);
  let at = sw.end && sw.ok ? order.length : order.indexOf(sw.end ? sw.failedAt : sw.phase);
  if (at < 0) at = sw.phase === 'done' ? order.length : 0;
  const words = {
    sent: ['Sending to the computer', 'The computer got it'],
    stop: [`Stopping ${sw.from || !starting ? sw.fromName : 'the running model'}`, `Stopped ${sw.from || !starting ? sw.fromName : 'the running model'}`],
    open: [`Starting ${sw.name}`, `Started ${sw.name}`],
    load: [`Loading ${sw.name}`, `${sw.name} is ready`],
  };
  return order.map((k, i) => {
    const state = i < at ? 'done' : i > at ? 'wait' : sw.end && !sw.ok ? 'bad' : 'busy';
    const step = { key: k, state, label: words[k][state === 'done' ? 1 : 0] };
    if (state === 'busy' && k !== 'sent') step.since = sw.phaseAt;
    if (k === 'sent' && sw.got && sw.got - sw.at >= 1000) step.time = `${Math.round((sw.got - sw.at) / 1000)}s`;
    if (state === 'done' && k === 'load') { const s = Math.round(((sw.end || Date.now()) - sw.at) / 1000); step.time = s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
    if (state === 'busy' && k === 'load' && m.loads_in) step.sub = `It loads in ${m.loads_in}.`;
    if (state === 'bad') step.sub = sw.message;
    return step;
  });
}
/* The steps, drawn into a list: each kept as it was (so what moves in it keeps moving), changed where it changed. */
function drawSteps(list, steps) {
  steps.forEach((s, i) => {
    let li = list.querySelector(`[data-k="${s.key}"]`);
    if (!li) {
      li = el('li', 'step');
      li.dataset.k = s.key;
      li.innerHTML = '<span class="mark"></span><span class="lbl"></span><span class="t"></span><span class="sub"></span>';
      list.append(li);
      enter(li, i);
    }
    if (li.dataset.state !== s.state) {
      li.dataset.state = s.state;
      li.className = 'step ' + s.state;
      li.querySelector('.mark').innerHTML = s.state === 'done' ? icon('check') : s.state === 'bad' ? icon('x') : s.state === 'busy' ? '<span class="spin"></span>' : '';
    }
    li.querySelector('.lbl').textContent = s.label;
    li.querySelector('.t').innerHTML = s.since ? since(s.since) : esc(s.time || '');
    const sub = li.querySelector('.sub');
    sub.textContent = s.sub || '';
    sub.hidden = !s.sub;
  });
  for (const li of [...list.children]) if (!steps.some((s) => s.key === li.dataset.k)) li.remove();
}
/* The one step going on, in a line: for the status card and a chat's strip. */
function swLine() {
  if (!sw) return null;
  if (sw.end && sw.ok) return { state: 'ready', name: sw.action === 'start' ? sw.name : 'The model stopped', line: sw.action === 'start' ? 'Ready' : 'Nothing running now' };
  const cur = swSteps().find((s) => s.state === 'busy' || s.state === 'bad');
  if (cur && cur.state === 'bad') return { state: 'failed', name: sw.name, line: plain(cur.sub || 'It didn\'t work.', 120), bad: true };
  if (sw.got && Date.now() - sw.got < 1600) return { state: 'starting', name: sw.name, line: 'The computer got it', got: true, going: true };
  const word = !cur ? 'Working' : { sent: 'Sending to the computer', stop: 'Stopping the running model', open: 'Starting', load: 'Loading' }[cur.key];
  return { state: 'starting', name: sw.name, line: word, since: cur && cur.since, going: true };
}

/* The status card, on top of the chats: the one thing to know now (the computer out of reach, PocketGod there off,
   its key) or else the model: how it is, a start going on step by step, or none running with Start beside it. */
function statusLook() {
  if (reach === 'none') return { state: 'off', name: 'Can\'t reach the computer', line: reachAdvice(), act: 'Try again', go: retry, bad: true };
  if (helper.state === 'off') return { state: 'off', name: 'PocketGod isn\'t running', line: 'Open it on the computer.', act: 'Try again', go: retry, bad: true };
  if (helper.state === 'key') return { state: 'off', name: 'That phone key is wrong', line: 'Type the one its window shows.', act: 'Fix it', go: () => goSettings(true), bad: true };
  if (helper.state === 'nokey' && endpoints().length) return { state: '', name: 'PocketGod needs your phone key', line: 'Its window on the computer shows it.', act: 'Type it', go: () => goSettings(true) };
  if (!looked) return { state: 'checking', name: 'The computer', line: 'Checking', going: true };
  const f = fenceOn();
  if (f && f.state === 'failed' && f.script) return { state: 'off', name: 'The fence needs you once', line: 'On the computer: double-click fence-admin.cmd and say Yes.', act: 'How', go: openFence, bad: true };
  if (f && f.state === 'failed') return { state: 'off', name: 'The fence didn\'t hold', line: 'Agents are off on the computer.', act: 'Details', go: openFence, bad: true };
  if (f && f.state === 'checking') return { state: 'checking', name: 'The fence', line: 'Being set up and proven on the computer', going: true, go: openFence };
  const s = swLine();
  if (s) return Object.assign(s, { go: openModels });
  const look = modelLook();
  if (!look) return null;
  if (look.state === 'stopped') return { state: 'stopped', name: 'No model running', line: '', act: 'Start', go: openModels };
  return { state: look.state, name: look.name, line: look.line, go: openModels, going: ['starting', 'stopping'].includes(look.state), bad: look.state === 'failed' };
}
pressable($('status'));
let retrying = false;
async function retry(ev) {
  if (ev) ev.stopPropagation();
  if (retrying) return;
  retrying = true;
  paint();
  await lookAll();
  retrying = false;
  paint();
}
function setLine(node, s) {
  const key = `${s.got ? 1 : 0}|${s.line}|${s.since || ''}`;
  if (node.dataset.key === key) return;
  node.dataset.key = key;
  node.innerHTML = (s.got ? icon('check') : '') + `<span>${esc(s.line)}</span>` + (s.since ? ` <span class="dotsep">·</span> ${since(s.since)}` : '');
  node.classList.toggle('got', !!s.got);
  node.hidden = !s.line && !s.since && !s.got;           // (nothing to add under the name: no empty line)
  enter(node, 0);
}
function drawStatus() {
  const box = $('status');
  const s = statusLook();
  const was = !box.hidden;
  box.hidden = !s;
  if (!s) return;
  if (!was) enter(box, 0);
  drawLight(box.querySelector('.light-slot'), s.state);
  box.querySelector('.st-name').textContent = s.name;
  setLine(box.querySelector('.st-line'), s);
  box.classList.toggle('going', !!s.going);
  box.classList.toggle('bad', !!s.bad);
  const act = box.querySelector('.st-act');
  const word = s.act ? (retrying && s.go === retry ? 'Trying' : s.act) : '';
  if (act.dataset.word !== word) {
    act.dataset.word = word;
    act.innerHTML = word ? `<button class="pill" type="button"><span class="spinner" aria-hidden="true"></span><span class="label">${esc(word)}</span></button>`
      : '<svg aria-hidden="true" class="chev"><use href="#i-next"/></svg>';
    const b = act.querySelector('button');
    if (b) { b.onclick = (ev) => { ev.stopPropagation(); s.go(ev); }; busy(b, retrying && s.go === retry); }
  }
  box.onclick = () => (s.act && s.go !== openModels ? s.go() : openModels());
  box.setAttribute('aria-label', s.line ? `${s.name}: ${s.line}` : s.name);
}

/* The strip under a chat's bar: the one thing in the way of this chat, or its model on the way up. */
function noticeFor(ep) {
  if (reach === 'none') return { bad: true, ring: 'off', b: 'Can\'t reach the computer.', say: reachAdvice(), act: 'Try again', go: retry };
  if (ep && ep.via === 'helper') {
    if (helper.state === 'off') return { bad: true, ring: 'off', b: 'PocketGod isn\'t running on the computer.', say: 'Open it there.', act: 'Try again', go: retry };
    if (helper.state === 'nokey') return { b: 'PocketGod needs your phone key.', say: 'Its window on the computer shows it.', act: 'Settings', go: () => goSettings(true) };
    if (helper.state === 'key') return { bad: true, ring: 'off', b: 'That phone key is wrong.', say: 'Type the one its window shows.', act: 'Settings', go: () => goSettings(true) };
  }
  if (!ep) return null;
  if (unfenced(ep)) return { bad: true, ring: 'off', b: `${ep.name} isn't fenced.`, say: 'The phone sends nothing to agents outside PocketGod\'s fence on the computer.', act: 'The fence', go: openFence };
  if (ep.fenced && ep.state === 'starting') return { ring: 'starting', b: `${ep.name} is starting`, say: 'in the fence on the computer.', going: true };
  if (ep.fenced && ep.state === 'off') return { bad: true, ring: 'off', b: `${ep.name} didn't start in the fence.`, say: ep.why || '', act: 'The fence', go: openFence };
  if (ep.state === 'off') return { bad: true, ring: 'off', b: `${ep.name} isn't answering.`, say: 'It may not be running on the computer.', act: 'Try again', go: retry };
  if (ep.state === 'key') return { bad: true, ring: 'off', b: `${ep.name} turned the key away.`, say: 'Check its key.', act: 'Settings', go: () => editEndpoint(ep.id) };
  if (ep.state === 'odd') return { bad: true, ring: 'off', b: `${ep.name} doesn't answer as a model or agent would.`, say: 'Check its address.', act: 'Settings', go: () => editEndpoint(ep.id) };
  if (!cur || !usesLauncher(cur)) return null;
  const s = sw && !(sw.end && sw.ok) ? swLine() : null;     // (a start gone well needs no strip: the header's light shows it)
  if (s) return { ring: s.state, b: s.name, say: s.line, since: s.since, got: s.got, going: s.going, bad: s.bad, act: 'Details', go: openModels };
  const look = modelLook();
  if (ep.state === 'nomodel' && !look) return { b: 'No model running.', say: 'Start one on the computer.' };
  if (!look || (look.state === 'ready' && !look.note)) return null;
  if (look.state === 'stopped') return { ring: 'stopped', b: 'No model running.', act: 'Start', go: openModels };
  return { bad: look.state === 'failed', ring: look.state, say: look.sentence, going: ['starting', 'stopping'].includes(look.state), act: 'Model', go: openModels };
}
function drawNotice(box, n) {
  const leaving = box.classList.contains('leaving');
  const was = !box.hidden && !leaving;
  if (!n) {                                   // (nothing to wait for or fix: it folds away)
    if (!was) return;
    box.dataset.key = '';
    if (reduced.matches) { box.hidden = true; return; }
    box.style.height = box.offsetHeight + 'px';
    void box.offsetWidth;
    box.classList.add('leaving');
    setTimeout(() => { if (box.classList.contains('leaving')) { box.hidden = true; box.classList.remove('leaving'); box.style.height = ''; } }, 300);
    return;
  }
  if (leaving) { box.classList.remove('leaving'); box.style.height = ''; }
  box.hidden = false;
  const key = JSON.stringify([n.bad, n.ring, n.b, n.say, n.act, n.got, n.going]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.className = 'notice' + (n.bad ? ' bad' : '') + (n.going ? ' going' : '');
  box.innerHTML = '';
  if (n.ring) { const slot = el('span', 'light-slot'); box.append(slot); drawLight(slot, n.ring); }
  box.append(el('span', 'say' + (n.got ? ' got' : ''), (n.got ? icon('check') : '') + (n.b ? `<b>${esc(n.b)}</b> ` : '') + esc(n.say || '') + (n.since ? ` · ${since(n.since)}` : '')));
  if (n.act) {
    const b = el('button', 'do', `<span class="spinner" aria-hidden="true"></span><span class="label">${esc(n.act)}</span>`);
    b.type = 'button';
    b.onclick = async () => { if (n.go === retry) busy(b, true); await n.go(); busy(b, false); };
    box.append(b);
  }
  if (!was) enter(box, 0);
}

let seenState = null;
function sceneMood() {
  const look = modelLook();
  const starting = (sw && !sw.end) || (look && ['starting', 'stopping'].includes(look.state));
  scene.state(running ? 'working' : starting ? 'starting' : 'idle');      // (no model, or no computer: alive all the same)
  const now = look ? look.state : null;
  if (now === 'ready' && ['starting', 'stopped', 'failed'].includes(seenState) && !(sw && sw.end)) { scene.wake(); buzz('success'); }   // (ready, started from elsewhere)
  seenState = now;
}
function paint() {
  sceneMood();
  if (SETUP || onboarding) return;
  drawStatus();
  if (cur) {
    cur.ep = endpoint(cur.ep.id) || cur.ep;
    drawNotice($('notice'), noticeFor(cur.ep));
    drawSubtitle();
    $('empty-title').textContent = cur.app ? `Ask ${nameIn(cur.ep)} about ${appName(cur.app)}` : `Ask ${nameIn(cur.ep)} anything`;
    $('box').placeholder = 'Message';             // (the bar names who it is with)
  }
  if (sheet === 'model-sheet') drawModels();
  if (sheet === 'pick-sheet') drawPick();
  if (sheet === 'fence-sheet') drawFence();
  if (topScreen() === 'settings') drawSettingsStates();
  if (topScreen() === 'agent' && (agentsNow || []).some((a) => a.id === agentOpen && a.now === 'waiting')) lookAgents();
  $('desk-version').textContent = helper.version || (helper.state === 'none' ? 'Not found' : '-');
  sendHeld();
}
/* The chat's bar: who it is with, its model's light beside the model's name. */
function drawSubtitle() {
  const sub = $('subtitle');
  const who = (cur && cur.app ? `In ${appName(cur.app)} \u00b7 ` : '') + whoOf(cur);
  const look = usesLauncher(cur) ? modelLook() : null;
  const state = sw && !sw.end && sw.action === 'start' ? 'starting' : look ? look.state : '';
  const key = who + '|' + state;
  if (sub.dataset.key === key) return;
  const before = sub.dataset.key && sub.dataset.key.startsWith(who + '|') ? sub.dataset.key.slice(who.length + 1) : '';
  sub.dataset.key = key;
  sub.innerHTML = (state ? '<span class="light-slot mini"></span>' : '') + `<span>${esc(who)}</span>`;
  if (state) {                                // (its light ripples as the model it waited for becomes ready)
    const slot = sub.querySelector('.light-slot');
    if (before) slot.dataset.state = before;
    drawLight(slot, state);
  }
}

// ---- the chats: a moment of shimmering rows while they come, then each row rising in; swipe one for Rename and
// Delete; pull the list down to look again

let listing = 0;
function skeleton() {
  const list = $('chat-list');
  if (list.children.length) return;
  for (let i = 0; i < 4; i++) {
    const r = el('div', 'chat-row skeleton', '<div class="chat-open"><span class="sk sk-title"></span><span class="sk sk-line"></span><span class="sk sk-line short"></span></div>');
    r.setAttribute('aria-hidden', 'true');
    list.append(r);
  }
}
async function drawChats() {
  const asked = ++listing;
  const list = $('chat-list');
  const eps = endpoints();
  const rows = [];
  const fails = [];
  for (const ep of eps.filter((e) => e.kind === 'runs' && !unfenced(e))) {      // (one outside the fence: never asked)
    for (const d of toDelete().filter((x) => x.ep === ep.id)) await deleteThere(ep, d.chat);    // (deleted here before)
    const r = await call(ep, 'GET', '/api/sessions?source=api_server&limit=60');
    if (!r.ok) { if (!r.offline) fails.push(`${ep.name}'s chats couldn't be listed: ${errorText(r, ep, 'that')}`); continue; }
    for (const s of (r.data && r.data.data) || []) {
      if (s.hidden || s.archived || deletingNow(ep.id, s.id)) continue;
      rows.push({ ep: ep.id, chat: s.id, title: s.title || plain(s.preview, 48) || 'Chat', at: s.last_active || s.started_at || 0, preview: s.preview || '' });
    }
  }
  for (const c of store.get('chats', [])) {
    if (eps.some((e) => e.id === c.ep)) rows.push({ ep: c.ep, chat: c.id, title: c.title || 'Chat', at: c.at || 0, preview: c.preview || '', here: true, who: c.who });
  }
  if (asked !== listing) return;
  rows.sort((a, b) => b.at - a.at);
  const before = new Set([...list.querySelectorAll('.chat-row:not(.skeleton)')].map((r) => r.dataset.key));
  const wasOpen = (list.querySelector('.chat-row[data-open]') || {}).dataset;
  list.innerHTML = '';
  const many = new Set(rows.map((x) => x.ep)).size > 1;     // (whose each is: only when they aren't all one's)
  let fresh = 0;
  for (const row of rows) {
    const r = chatRow(row, many);
    list.append(r);
    if (wasOpen && wasOpen.key === r.dataset.key) openRow(r);
    if (!before.has(r.dataset.key)) enter(r, fresh++);
  }
  for (const f of fails) list.append(el('p', 'foot bad', esc(f)));
  const waiting = deletingLine();
  if (waiting) list.append(el('p', 'foot deleting', esc(waiting)));
  const empty = $('chats-empty');
  const wasEmpty = !empty.hidden;
  empty.hidden = rows.length > 0;
  if (!rows.length) {
    empty.innerHTML = '';
    const say = el('div', 'say');
    empty.append(say);
    if (!eps.length && store.get('connected', false) && (helper.state === 'off' || helper.state === 'unknown')) {
      // (0.0.24: PocketGod on the computer closed, or out of reach: its chats are there, not gone; the card above
      // says why and has Try again. Before, this said "Nothing to talk to yet" and offered to add an endpoint.)
      say.append(el('p', 'big', 'Your chats are on the computer'),
        el('p', '', 'They show here again once PocketGod there answers.'));
    } else if (!eps.length) {
      say.append(el('p', 'big', 'Nothing to talk to yet'),
        el('p', '', helper.state === 'nokey' ? 'PocketGod is on the computer: type its phone key in Settings, and what it shares shows here.'
          : 'Add an endpoint: a model or agent the computer shares through Tailscale.'));
      const b = el('button', 'wide', helper.state === 'nokey' ? 'Type the phone key' : 'Add an endpoint');
      b.type = 'button';
      b.onclick = () => (helper.state === 'nokey' ? goSettings(true) : editEndpoint(null));
      say.append(b);
    } else {
      say.append(el('p', 'big', 'No chats yet'), el('p', '', 'Start one: pick one of your agents and a model, and say hello.'));
      const b = el('button', 'wide', 'New chat');
      b.type = 'button';
      b.onclick = startNew;
      say.append(b);
    }
    if (!wasEmpty) enter(say, 0);
  }
  paint();
}

function chatRow(row, many) {
  const ep = endpoint(row.ep);
  const wrap = el('div', 'chat-row' + (cur && cur.chat === row.chat ? ' on' : ''));
  wrap.setAttribute('role', 'listitem');
  wrap.dataset.key = `${row.ep} ${row.chat}`;
  const acts = el('div', 'acts');
  const ren = el('button', 'ren', '<span>Rename</span>');
  const del = el('button', 'del', '<span>Delete</span>');
  ren.type = del.type = 'button';
  acts.append(ren, del);
  acts.setAttribute('aria-hidden', 'true');           // (swipe the row to reach them: 0.0.17)
  ren.tabIndex = del.tabIndex = -1;
  const open = pressable(el('div', 'chat-open'));
  const who = many && ep ? `<span class="who">${esc(row.who || ep.name)}</span> · ` : '';
  open.innerHTML = `<span class="chat-top"><span class="chat-title">${esc(row.title)}</span><span class="chat-when">${esc(when(row.at))}</span></span>`
    + `<span class="chat-prev">${who}${esc(plain(row.preview, 140))}</span>`;
  open.onclick = () => { if (wrap.dataset.open) { closeRow(wrap); return; } openChat(row.ep, row.chat, row.title); };
  ren.onclick = () => { closeRow(wrap); openChatSheet(row, true); };
  del.onclick = async () => {
    if (!del.dataset.sure) { del.dataset.sure = '1'; del.querySelector('span').textContent = 'Sure?'; del.classList.add('sure'); buzz('warning'); return; }
    busy(del, true);
    const err = await deleteChat(row);
    busy(del, false);
    if (err) { noteNow(err); return; }
    buzz('rigid');
    wrap.style.height = wrap.offsetHeight + 'px';
    void wrap.offsetHeight;
    wrap.classList.add('leaving');
    setTimeout(drawChats, reduced.matches ? 0 : 300);
  };
  wrap.append(open, acts);
  swipeRow(wrap, open, acts);
  return wrap;
}
function openRow(wrap) {
  wrap.dataset.open = '1';
  const acts = wrap.querySelector('.acts');
  acts.removeAttribute('aria-hidden');
  for (const b of acts.querySelectorAll('button')) b.tabIndex = 0;
}
function closeRow(wrap) {
  delete wrap.dataset.open;
  const acts = wrap.querySelector('.acts');
  acts.style.width = '';
  acts.setAttribute('aria-hidden', 'true');
  for (const b of acts.querySelectorAll('button')) b.tabIndex = -1;
  const del = wrap.querySelector('.del');
  if (del && del.dataset.sure) { delete del.dataset.sure; del.classList.remove('sure'); del.querySelector('span').textContent = 'Delete'; }
}
/* Swipe a row left for its actions: they take room from the row as the finger goes (its words get narrower, never
   covered), with a click as they would stay, and stay when it went far enough. */
function swipeRow(wrap, open, acts) {
  let s = null;
  open.addEventListener('touchstart', (ev) => {
    for (const o of document.querySelectorAll('.chat-row[data-open]')) if (o !== wrap) closeRow(o);
    s = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, dx: 0, base: wrap.dataset.open ? -168 : 0, going: false, far: !!wrap.dataset.open };
  }, { passive: true });
  open.addEventListener('touchmove', (ev) => {
    if (!s) return;
    const dx = ev.touches[0].clientX - s.x;
    const dy = ev.touches[0].clientY - s.y;
    if (!s.going) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 6) { s = null; return; }
      if (Math.abs(dx) < 8) return;
      s.going = true;
      acts.style.transition = 'none';
    }
    s.dx = Math.min(0, Math.max(-200, s.base + dx));
    acts.style.width = `${-s.dx}px`;
    const far = s.dx < -70;
    if (far !== s.far) { s.far = far; if (far) buzz('select'); }
  }, { passive: true });
  open.addEventListener('touchend', () => {
    if (!s || !s.going) { s = null; return; }
    acts.style.transition = '';
    acts.style.width = '';
    if (s.dx < -70) openRow(wrap); else closeRow(wrap);
    s = null;
  });
}

/* A chat deleted holds from the moment it is deleted (0.0.24). One kept on this phone goes at once (and one being
   answered stops: its answer is never saved again). One its agent keeps on the computer is noted here as one to
   delete ("deleting": [{ep, chat, title, at}]) and shown nowhere again; its agent is asked to delete it now and,
   until it says it has, each time its chats are listed. So a chat deleted while PocketGod on the computer can't be
   reached, or while its agent is at work in it, stays deleted. Before 0.0.24 a delete the computer never got looked
   done (the chat came back once it answered), and so did a refusal from PocketGod there (its own "not found") or
   "deleted": false. */
function toDelete() { return store.get('deleting', []); }
function deletingNow(epId, chatId) { return toDelete().some((d) => d.ep === epId && d.chat === chatId); }
/* Whether the answer to a delete says the chat is gone: deleted, or no such chat by its agent's own word
   (session_not_found). A 404 of PocketGod's on the computer (no such agent, or a path it doesn't pass on) isn't. */
function goneBy(r) {
  if (r.ok) return !(r.data && r.data.deleted === false);
  const e = r.data && r.data.error;
  return r.status === 404 && !!e && e.code === 'session_not_found';
}
/* Its agent asked to delete one chat (a run in it this phone follows stopped first); true once it is gone. */
async function deleteThere(ep, chatId) {
  if (live && live.ep === ep.id && live.chat === chatId) {
    await call(ep, 'POST', `/v1/runs/${live.run}/stop`, {});
    live = null;
    store.set('live', null);
  }
  const r = await call(ep, 'DELETE', `/api/sessions/${encodeURIComponent(chatId)}`);
  if (!goneBy(r)) return false;
  store.set('deleting', toDelete().filter((d) => !(d.ep === ep.id && d.chat === chatId)));
  return true;
}
const hereGone = new Set();          // (chats kept on this phone, deleted while this page runs: never saved again)
async function deleteChat(row) {
  const ep = endpoint(row.ep);
  if (row.here || (ep && ep.kind === 'chat')) {
    hereGone.add(row.chat);
    if (hereLive && hereLive.chat === row.chat) hereLive.stop.abort();
    store.set('chats', hereIndex().filter((c) => c.id !== row.chat));
    store.set('chat.' + row.chat, null);
  } else {
    if (!deletingNow(row.ep, row.chat)) {
      store.set('deleting', toDelete().concat([{ ep: row.ep, chat: row.chat, title: row.title || '', at: Date.now() / 1000 }]).slice(-200));
    }
    if (ep) await deleteThere(ep, row.chat);
  }
  if (live && live.chat === row.chat) { live = null; store.set('live', null); }
  if (cur && cur.chat === row.chat) { cur.chat = null; cur.title = ''; store.set('open', null); }
  return null;
}
/* Under the chats: those deleted here that the computer still holds, while it does. */
function deletingLine() {
  const left = toDelete();
  if (!left.length) return null;
  const names = [...new Set(left.map((d) => { const ep = endpoint(d.ep); return ep ? ep.name : 'your agent'; }))];
  const who = names.length === 1 ? names[0] : 'your agents';
  const what = left.length === 1 ? (left[0].title ? `"${plain(left[0].title, 48)}"` : 'A chat you deleted') : `${left.length} chats you deleted`;
  return `${what} ${left.length === 1 ? 'is' : 'are'} deleted here; ${who} ${names.length === 1 ? 'deletes' : 'delete'} ${left.length === 1 ? 'it' : 'them'} on the computer as soon as ${names.length === 1 ? 'it' : 'they'} can.`;
}

/* Pull the chats down from the top to look again: the ring turns as it comes down, clicks when far enough, spins
   while the computer is asked. */
let refreshing = false;
(function pullToRefresh() {
  const sc = $('chats-scroll');
  const wrap = $('pulled');
  const pull = $('pull');
  let p = null;
  const settle = () => { wrap.style.transform = ''; pull.style.opacity = ''; pull.style.transform = ''; };
  sc.addEventListener('touchstart', (ev) => {
    p = sc.scrollTop > 0 || ev.touches.length !== 1 || refreshing ? null
      : { y: ev.touches[0].clientY, x: ev.touches[0].clientX, d: 0, going: false, armed: false };
  }, { passive: true });
  sc.addEventListener('touchmove', (ev) => {
    if (!p) return;
    const dy = ev.touches[0].clientY - p.y;
    const dx = ev.touches[0].clientX - p.x;
    if (!p.going) {
      if (dy < -2 || Math.abs(dx) > Math.max(8, dy)) { p = null; return; }
      if (dy < 6 || sc.scrollTop > 0) return;
      p.going = true;
      wrap.classList.add('still');
    }
    if (ev.cancelable) ev.preventDefault();
    p.d = Math.max(0, Math.min(140, dy * 0.5));
    wrap.style.transform = `translateY(${p.d}px)`;
    pull.style.opacity = String(Math.min(1, p.d / 56));
    pull.style.transform = `rotate(${Math.round(p.d * 4)}deg) scale(${(0.6 + Math.min(0.4, p.d / 160)).toFixed(3)})`;
    const armed = p.d > 64;
    if (armed !== p.armed) { p.armed = armed; pull.classList.toggle('armed', armed); if (armed) buzz('medium'); }
  }, { passive: false });
  sc.addEventListener('touchend', async () => {
    if (!p || !p.going) { p = null; return; }
    const armed = p.armed;
    p = null;
    wrap.classList.remove('still');
    if (!armed) { settle(); return; }
    refreshing = true;
    wrap.style.transform = 'translateY(56px)';
    pull.style.transform = '';
    pull.classList.add('spinning');
    await lookAll();
    pull.classList.remove('spinning', 'armed');
    settle();
    refreshing = false;
  });
}());

$('open-settings').onclick = () => goSettings(false);
$('new-chat').onclick = () => startNew();
$('chat-new').onclick = () => startNew();

/* New chat: one agent and one model (the owner's rule). Agents: those the computer shares (PocketGod's own
   among them when it is on); None (the model alone) only when there is no agent at all. Models: the ones PocketGod
   starts (by their launchers' names), and other models' servers where that agent can use them. Start chat asks the
   computer to start or switch the model when it isn't the one running, and opens the chat as soon as the computer
   says it got that: the chat shows the model coming up, and a message written meanwhile goes once it is ready. */
const OWN = 'h:harness';                  // PocketGod's own agent
const RADIO = '<svg class="radio" viewBox="0 0 24 24" aria-hidden="true"><circle class="o" cx="12" cy="12" r="9"/><circle class="c" cx="12" cy="12" r="5"/></svg>';
let pickAgent = null;                     // which agent: an endpoint's id, or '' for none
let pickModel = null;                     // the model picked: a choice's key
let pickForce = false;                    // the next start may stop a model that is answering

function runWord(state) {
  return { ready: 'Running', sleeping: 'Resting', starting: 'Loading', stopping: 'Stopping', failed: 'Failed' }[state] || 'Running';
}
function launchersNow() {
  return helper.state === 'ok' && helper.launchers && helper.models ? helper.models.launchers || [] : [];
}
function modelChoices(agentId) {
  const all = endpoints();
  const server = all.find((e) => e.models);
  const agent = agentId ? all.find((e) => e.id === agentId) : null;
  const out = [];
  if (agentId && !agent) return out;
  const others = all.filter((e) => e.kind === 'chat' && !e.models);
  if ((agent && agent.id !== OWN) || server) {
    for (const x of launchersNow()) out.push({ key: 'l:' + x.id, kind: 'launcher', name: x.name, launcher: x.id, ep: server ? server.id : null });
  }
  if (!agent) for (const e of others) out.push({ key: 's:' + e.id, kind: 'server', name: e.name, ep: e.id });
  else if (agent.id === OWN) for (const e of others.filter((x) => x.via === 'helper')) out.push({ key: 's:' + e.id, kind: 'server', name: e.name, ep: e.id });
  if (agent && !out.length) out.push({ key: 'own', kind: 'own', name: 'Its own model' });
  return out;
}
function agentChoices() {
  const out = endpoints().filter((e) => e.kind === 'runs').map((e) => {
    if (unfenced(e)) return { key: e.id, name: e.name, tag: 'Not fenced', cls: 'unfenced', off: true, fenced: false,
      why: `${e.name} isn't inside PocketGod's fence on the computer, so the phone doesn't use it.` };
    if (e.fenced && e.state === 'starting') return { key: e.id, name: e.name, tag: 'Starting', cls: 'starting', off: true,
      why: `${e.name} is starting in the fence on the computer.` };
    if (e.fenced && e.state === 'off') return { key: e.id, name: e.name, tag: 'Didn\'t start', cls: 'failed', off: true,
      why: `${e.name} didn't start in the fence: ${e.why || 'its window on the computer says why'}.` };
    return { key: e.id, name: e.name, fenced: !!e.fenced, plain: true };
  });
  // (every agent the phone uses is fenced, as a rule: "Fenced" on each would say nothing; only beside one that isn't)
  const mixed = out.some((a) => a.fenced === false);
  for (const a of out) if (a.plain) { a.tag = mixed && a.fenced ? 'Fenced' : ''; a.cls = mixed && a.fenced ? 'fenced' : ''; }
  if (!out.some((a) => !a.off) && modelChoices('').length) out.push({ key: '', name: 'None', tag: 'Just the model' });
  return out;
}
/* Radio rows: the dot springs in on the one picked, with a click under the finger. */
function radios(box, rows, on, pick) {
  const keys = rows.map((r) => r.key + '|' + r.name + '|' + (r.tag || '') + '|' + (r.cls || '') + '|' + (r.off ? 1 : 0) + (r.dim ? 1 : 0)).join('\n');
  if (box.dataset.keys !== keys) {
    box.dataset.keys = keys;
    box.innerHTML = '';
    for (const r of rows) {
      const b = pressable(el('div', 'model'), 'radio');
      b.dataset.key = r.key;
      b.innerHTML = `${RADIO}<span class="nm">${esc(r.name)}</span><span class="tag ${esc(r.cls || '')}">${r.cls === 'starting' || r.cls === 'stopping' ? '<span class="spin"></span>' : ''}${esc(r.tag || '')}</span>`;
      if (r.dim) b.classList.add('dim');
      if (r.off) {
        b.classList.add('off');
        b.setAttribute('aria-disabled', 'true');
        b.onclick = () => { buzz('error'); const n = $('pick-note'); n.textContent = r.why || ''; enter(n, 0); };
      } else b.onclick = () => { if (b.dataset.key !== box.dataset.on) buzz('select'); pick(r.key); };
      box.append(b);
    }
  }
  box.dataset.on = on == null ? '' : on;
  for (const b of box.children) {
    const yes = b.dataset.key === box.dataset.on;
    b.classList.toggle('on', yes);
    b.setAttribute('aria-checked', yes ? 'true' : 'false');
  }
}
function startNew() {
  const agents = agentChoices();
  if (!agents.length) { editEndpoint(null); return; }
  const last = store.get('lastAgent', null);
  const usable = agents.filter((a) => !a.off);
  if (pickAgent === null || !usable.some((a) => a.key === pickAgent)) pickAgent = usable.some((a) => a.key === last) ? last : (usable[0] || agents[0]).key;
  pickModel = null;
  pickForce = false;
  $('pick-note').textContent = '';
  busy($('pick-go'), false);
  drawPick();
  openSheet('pick-sheet');
}
function drawPick() {
  const m = helper.models || {};
  const models = modelChoices(pickAgent);
  if (!pickModel || !models.some((x) => x.key === pickModel)) {
    const last = store.get('lastModel', null);
    pickModel = (models.find((x) => x.kind === 'launcher' && x.launcher === m.running) || models.find((x) => x.key === last) || models[0] || {}).key || null;
  }
  const again = () => { pickForce = false; $('pick-note').textContent = ''; drawPick(); };
  radios($('pick-agents'), agentChoices(), pickAgent, (k) => { pickAgent = k; again(); });
  radios($('pick-models'), models.map((x) => {
    const runs = x.kind === 'launcher' && x.launcher === m.running;
    return { key: x.key, name: x.name, tag: runs ? runWord(m.state) : '', cls: runs ? m.state || 'ready' : '' };
  }), pickModel, (k) => { pickModel = k; again(); });
  const x = models.find((y) => y.key === pickModel);
  const go = $('pick-go');
  if (go.classList.contains('busy')) return;
  go.disabled = !x || (agentChoices().find((a) => a.key === pickAgent) || {}).off;
  label(go, !x || x.kind !== 'launcher' || x.launcher === m.running ? 'Start chat'
    : pickForce ? 'Switch anyway and chat' : m.running ? `Switch to ${x.name} and chat` : `Start ${x.name} and chat`);
}
$('pick-go').onclick = async () => {
  const go = $('pick-go');
  const agent = pickAgent;
  const x = modelChoices(agent).find((y) => y.key === pickModel);
  if (!x || go.classList.contains('busy')) return;
  if (x.kind === 'launcher' && x.launcher !== (helper.models || {}).running) {
    busy(go, true);
    label(go, 'Sending to the computer');
    const why = await askSwitch('start', x.launcher, pickForce);
    busy(go, false);
    if (why === 'busy') {
      pickForce = true;
      drawPick();
      $('pick-note').textContent = 'The model is answering something right now. Switch anyway? That stops it.';
      buzz('warning');
      return;
    }
    if (why) { drawPick(); $('pick-note').textContent = why; return; }
  }
  store.set('lastAgent', agent);
  store.set('lastModel', x.key);
  closeSheet();
  const app = cur && cur.app && topScreen() === 'chat' ? cur.app : null;   // (0.0.35: New chat in a plugin's chat stays there)
  if (agent) newChat(agent, x, app);
  else newChat(x.ep, null, app);                            // (the model alone: a chat with its server)
};

// ---- one chat: your messages rise from the box as they go (Sending, Sent, Waiting for the model, Not sent); the
// answer is a bubble that waits with its dots, opens up as the words come, grows smoothly with a lit caret at its
// end, and settles with Copy under it. Tools show their time as they run and a tick as they finish; an approval
// glows until you answer it.

const messagesEl = $('messages');
const scroller = $('scroll');
const jump = $('jump');
let cur = null;             // the chat on screen: {ep, chat, title, choice}
let turn = null;            // the turn being written: {el, text, block, tools, shown, fold, ...}
let stream = null;          // the AbortController of what is being read
let running = false;
let drawn = 0;              // raised by each message sent and each chat opened: a history asked for before it is not drawn over what came after
let lastNote = null;

function nearBottom() { return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140; }
/* To the newest, if it was in view (or forced); if you had scrolled up, the New button says there is more below. */
function toBottom(force) {
  if (force || nearBottom()) requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; jump.hidden = true; });
  else if (cur && messagesEl.children.length && jump.hidden) { jump.hidden = false; enter(jump, 0); }
}
scroller.addEventListener('scroll', () => { if (!jump.hidden && nearBottom()) jump.hidden = true; }, { passive: true });
jump.onclick = () => { scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduced.matches ? 'auto' : 'smooth' }); jump.hidden = true; };
function setTitle(t) {
  if (!cur) return;
  cur.title = t || '';
  $('title').textContent = cur.title || (cur.app ? `Chat in ${appName(cur.app)}` : 'New chat');
  store.set('open', { ep: cur.ep.id, chat: cur.chat, title: cur.title });
  keepAppChat();
}
function emptyShown() {
  $('empty').hidden = messagesEl.children.length > 0;
  $('chat').classList.toggle('clear', messagesEl.children.length === 0);     // (nothing to read yet: the ring in full)
  if (!cur) return;
  $('empty-title').textContent = cur.app ? `Ask ${nameIn(cur.ep)} about ${appName(cur.app)}` : `Ask ${nameIn(cur.ep)} anything`;
  $('empty-hint').textContent = cur.app ? `It sees what ${appName(cur.app)} shows, and can use it for you.`
    : helper.state === 'ok' && helper.skills ? 'Type / for your skills.' : '';
  $('box').placeholder = 'Message';               // (the bar names who it is with: not said again in the box)
}
/* (0.0.29) The round button: Send; while an answer is written, Stop until you type, then Send again (what a tap does
   then: wayNow(); a long press offers the other ways). */
function hasWords() { return !!($('box').value.trim() || atts.length); }
function canSend() {
  const stopping = running && !hasWords();
  $('send').disabled = !running && !hasWords();
  $('send').classList.toggle('stop', stopping);
  $('send').classList.toggle('busy', running && !stopping);
  $('send').setAttribute('aria-label', stopping ? 'Stop' : running ? (wayNow() === 'steer' ? 'Steer' : 'Send after this answer') + ' (hold for more)' : 'Send');
}
function setRunning(on) {
  const was = running;
  running = on;
  sceneMood();
  canSend();
  if (was && !on) setTimeout(sendHeld, 0);           // (what waited for this answer goes now)
}

function userText(content) {
  let text = content;
  let pics = 0;
  if (Array.isArray(content)) {
    text = content.filter((p) => p && p.type === 'text').map((p) => p.text).join('\n');
    pics = content.filter((p) => p && /image/.test(p.type || '')).length;
  }
  text = String(text || '');
  const inApp = /<pocketgod-plugin\b[^>]*\bname="([^"]*)"/.exec(text);       // (0.0.35: sent from a plugin's chat)
  text = text.replace(SITUATION, '');
  let attached = 0;
  let shots = 0;
  text = text.replace(/\n*\[Image attached at: [^\]]*\]/g, () => { attached++; return ''; });
  text = text.replace(/\s*\[(?:screenshot(?: detail=\w+)?|image)\]/g, () => { shots++; return ''; });
  // What went with it (0.0.17: "[File: <name>, <size>, on the computer: <path>]", a text file's words after it in a
  // fence; 0.0.16: "[File: <name>]" and its words): chips, never the lines themselves.
  const items = [];
  const kept = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\[(Photo|File): (.+?)(?:, (\d[\d.]* (?:bytes|kB|MB|GB))(?:, on the computer: (.*))?)?\]$/);
    if (!m) { kept.push(lines[i]); continue; }
    items.push({ kind: m[1] === 'Photo' ? 'photo' : 'file', name: m[2], size: m[3] || '', path: m[4] || '' });
    const fence = (lines[i + 1] || '').match(/^(`{3,})$/);
    if (fence) { let j = i + 2; while (j < lines.length && lines[j] !== fence[1]) j++; i = j; }
  }
  const named = items.filter((x) => x.kind === 'photo').length;
  return { text: kept.join('\n').trim(), pics: Math.max(0, Math.max(pics, attached, shots) - named), items, app: inApp ? inApp[1] : '' };
}

/* A file that went with a message, as a chip: its kind, its name, its size. */
function fileChip(f) {
  return el('div', 'file-chip', icon(f.kind === 'photo' ? 'camera' : 'file')
    + `<span class="nm">${esc(f.name)}</span><span class="sz">${esc(typeof f.size === 'number' ? sizeText(f.size) : f.size || '')}</span>`);
}
/* Your message: its photos (att.urls, as sent; att.pics, a count when only that is known), the files that went with it
   (att.files), its words. live: just sent from the box (it rises from there). */
function addUser(text, att, live) {
  const a = att || {};
  const wrap = el('div', 'user' + (live ? ' fresh' : ''));
  const inner = el('div');
  if (a.urls && a.urls.length) {
    const row = el('div', 'pics');
    for (const u of a.urls) { const img = el('img'); img.src = u; img.alt = 'Your photo'; row.append(img); }
    inner.append(row);
  }
  const named = (a.files || []).filter((f) => !(f.kind === 'photo' && a.urls && a.urls.length));
  if (named.length || a.pics) {
    const row = el('div', 'files');
    if (a.pics) row.append(el('div', 'chip', a.pics === 1 ? '1 photo' : `${a.pics} photos`));
    for (const f of named) row.append(fileChip(f));
    inner.append(row);
  }
  if (a.app && !(cur && cur.app)) inner.append(el('div', 'in-app-tag', `In ${esc(a.app)}`));   // (0.0.35: sent from that plugin's chat)
  if (text) { const b = el('div', 'bubble'); b.textContent = text; inner.append(b); }
  wrap.append(inner);
  const cap = el('div', 'cap');
  cap.hidden = true;
  wrap.append(cap);
  messagesEl.append(wrap);
  emptyShown();
  if (live) wrap.addEventListener('animationend', () => wrap.classList.remove('fresh'), { once: true });
  return wrap;
}
/* What became of your message, under it: sending (only if it takes a moment), sent (a moment, then it goes),
   waiting (for the model to be ready), failed (why, and Try again). */
function mark(wrap, state, why, again) {
  if (!wrap || !wrap.isConnected) return;
  const cap = wrap.querySelector('.cap');
  wrap.dataset.state = state;
  cap.hidden = false;
  cap.className = 'cap ' + state;
  if (state === 'sending') cap.innerHTML = '<span class="spin"></span><span>Sending</span>';
  else if (state === 'sent') {
    cap.innerHTML = icon('check') + '<span>Sent</span>';
    setTimeout(() => { if (wrap.dataset.state === 'sent') cap.classList.add('gone'); }, 1500);
  } else if (state === 'waiting') cap.innerHTML = icon('clock') + `<span>${esc(why)}</span>`;
  else if (state === 'steered') cap.innerHTML = icon('check') + '<span>Steered: it reads this at its next step</span>';
  else if (state === 'failed') {
    cap.innerHTML = `<span>${icon('x')}${esc(why)}</span>`;          // (its sign starts its words: right-aligned, they wrap)
    if (again) {
      const b = el('button', 'again', icon('retry') + '<span>Try again</span>');
      b.type = 'button';
      b.onclick = () => { b.disabled = true; again(); };
      cap.append(b);
    }
  }
}

function newTurn() {
  const e = el('div', 'turn');
  messagesEl.append(e);
  emptyShown();
  return { el: e, text: '', block: null, tools: {}, lastTool: null, shown: false, typing: null, fold: null, said: [] };
}
/* The answer's bubble, waiting: three dots in a wave, popping up from where the answer will be. */
function typing(t, on) {
  if (on && !t.typing && !t.block) {
    const b = el('div', 'md bubble waiting', '<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>');
    b.setAttribute('role', 'status');
    b.setAttribute('aria-label', 'Working');
    t.typing = b;
    t.el.append(b);
    toBottom();
  }
  if (!on && t.typing) {
    const b = t.typing;
    t.typing = null;
    b.classList.add('gone');
    setTimeout(() => b.remove(), reduced.matches ? 0 : 180);
  }
}
/* Thinking, folded away: it shimmers while it comes, then says how long it took. A fold for each step of a turn: a
   step's thinking goes on in its fold until something else (a tool, the answer) comes after it. */
function addFold(t, body, live) {
  if (!body) return;
  const after = t.foldBox && t.foldBox.nextElementSibling;
  if (t.fold && (!after || after === t.typing)) { t.fold.textContent += body; return; }
  const f = el('div', 'fold' + (live ? ' live' : ''));
  const b = el('button', '', `<span class="label">${live ? 'Thinking' : 'Thought'}</span>` + icon('next'));
  b.type = 'button';
  b.setAttribute('aria-expanded', 'false');
  const inner = el('div', 'body');
  inner.textContent = body;
  inner.hidden = true;
  b.onclick = () => { inner.hidden = !inner.hidden; f.classList.toggle('open', !inner.hidden); b.setAttribute('aria-expanded', String(!inner.hidden)); };
  f.append(b, inner);
  if (t.typing) t.el.insertBefore(f, t.typing); else t.el.append(f);
  if (live) enter(f, 0);
  t.fold = inner;
  t.foldBox = f;
  t.thinkAt = live ? Date.now() : 0;
}
/* Thinking a model writes into its answer's text: between <think> and </think> at its start, or, when its chat template
   opened the tag itself, all of it before a lone </think>. Fed the text as it comes (end: nothing more comes), it says
   what each part is: ['think', text], ['text', text], or ['was', text] when the text so far turns out to have been
   thinking (a lone </think>; text is all of it). A part that could be the start of a tag waits for the next piece. */
function thinkSplitter() {
  const OPEN = '<think>', CLOSE = '</think>';
  let mode = 'start';          // start: nothing yet; think: inside the tag; text: the answer, a lone </think> may come; done
  let held = '';
  let seen = '';               // (the answer so far, while a lone </think> could make it thinking)
  const keep = (str, tag) => { for (let k = Math.min(tag.length - 1, str.length); k > 0; k--) if (tag.startsWith(str.slice(-k))) return k; return 0; };
  const feed = (piece, end) => {
    const out = [];
    let str = held + (piece || '');
    held = '';
    while (str) {
      if (mode === 'start') {
        const tr = str.replace(/^\s+/, '');
        if (tr.startsWith(OPEN)) { mode = 'think'; str = tr.slice(OPEN.length); continue; }
        if (!end && (tr === '' || OPEN.startsWith(tr))) { held = str; break; }
        mode = 'text';
        continue;
      }
      if (mode === 'done') { out.push(['text', str]); break; }
      const i = str.indexOf(CLOSE);
      if (i >= 0) {
        if (mode === 'think') { if (i) out.push(['think', str.slice(0, i)]); } else out.push(['was', seen + str.slice(0, i)]);
        seen = '';
        mode = 'done';
        str = str.slice(i + CLOSE.length).replace(/^\s+/, '');
        continue;
      }
      const k = end ? 0 : keep(str, CLOSE);
      const part = str.slice(0, str.length - k);
      if (part) { out.push([mode === 'think' ? 'think' : 'text', part]); if (mode === 'text') seen += part; }
      held = str.slice(str.length - k);
      break;
    }
    if (end && held) { out.push([mode === 'think' ? 'think' : 'text', held]); held = ''; }
    return out;
  };
  return { feed, native() { if (mode === 'start') mode = 'done'; } };   // (thinking came apart: no tag in the text)
}
/* A whole answer's text, its thinking taken out: { think, text }. */
function splitThought(text) {
  let think = '', said = '';
  for (const [kind, part] of thinkSplitter().feed(text || '', true)) {
    if (kind === 'text') said += part; else if (kind === 'think') think += part; else { think += part; said = ''; }
  }
  return { think, text: said };
}
/* What agents say as it comes, its thinking folded: the text shown so far in this step may turn out to have been
   thinking (a lone </think>), and leaves the answer for a fold. */
function addSaid(t, piece, end) {
  t.split = t.split || thinkSplitter();
  for (const [kind, part] of t.split.feed(piece, end)) {
    if (kind === 'text') addText(t, part);
    else if (kind === 'think') addFold(t, part, true);
    else {
      if (t.block) { t.block.remove(); t.block = null; t.text = ''; t.shown = t.said.length > 0; }
      addFold(t, part, true);
      typing(t, true);
    }
  }
}
function stopThinking(t) {
  const f = t.foldBox;
  if (!f || !f.classList.contains('live')) return;
  f.classList.remove('live');
  const s = Math.round((Date.now() - t.thinkAt) / 1000);
  f.querySelector('.label').textContent = s >= 1 ? `Thought for ${s}s` : 'Thought';
}
let drawPending = false;
/* The answer so far, drawn at most once a frame: the bubble grows smoothly to it, a lit caret at its end. */
function drawText(t) {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(() => {
    drawPending = false;
    const b = t.block;
    if (!b) return;
    const from = b.getBoundingClientRect().height;
    b.style.height = '';
    b.innerHTML = md(t.text);
    caretIn(b);
    showPictures(b);
    const to = b.getBoundingClientRect().height;
    if (!reduced.matches && from > 0 && Math.abs(to - from) > 1) {
      b.style.height = from + 'px';
      void b.offsetHeight;
      b.style.height = to + 'px';
      clearTimeout(b.settle);
      b.settle = setTimeout(() => { b.style.height = ''; }, 240);
    }
    toBottom();
  });
}
function caretIn(b) {
  let at = b.lastElementChild;
  if (at && /^(UL|OL)$/.test(at.tagName)) at = at.lastElementChild || at;
  if (!at || /^(DIV|TABLE|HR|PRE|BLOCKQUOTE)$/.test(at.tagName)) at = b;
  at.append(el('span', 'caret'));
}
function addText(t, piece) {
  if (!t.block) {
    stopThinking(t);
    if (t.typing) {                      // (the waiting bubble opens up into the answer)
      const b = t.typing;
      t.typing = null;
      b.className = 'md bubble live opening';
      b.removeAttribute('role');
      b.removeAttribute('aria-label');
      b.innerHTML = '';
      b.addEventListener('animationend', () => b.classList.remove('opening'), { once: true });
      t.block = b;
    } else {
      t.block = el('div', 'md bubble live');
      t.el.append(t.block);
    }
    t.text = '';
  }
  t.text += piece;
  t.shown = true;
  drawText(t);
}
function closeText(t) {
  if (t.block) {
    clearTimeout(t.block.settle);
    t.block.style.height = '';
    t.block.innerHTML = md(t.text);
    t.block.classList.remove('live', 'opening');
    showPictures(t.block);
    t.said.push(t.text);
  }
  t.block = null;
}
/* Under a finished answer: Copy (the whole answer, as it was written). live: it just came (it rises in). */
function addFoot(t, live) {
  if (!t || t.foot || !t.said.length) return;
  const f = el('div', 'turn-foot');
  const c = el('button', 'copy-reply', icon('copy') + '<span>Copy</span>');
  c.type = 'button';
  c.onclick = async () => {
    const ok = await copyText(t.said.join('\n\n'));
    c.classList.toggle('done', ok);
    c.querySelector('span').textContent = ok ? 'Copied' : 'Select and copy';
    if (ok) buzz('light');
    setTimeout(() => { c.classList.remove('done'); c.querySelector('span').textContent = 'Copy'; }, 1500);
  };
  f.append(c);
  t.el.append(f);
  t.foot = f;
  if (live) enter(f, 1);
}
function toolWhat(name, args) {
  if (args == null) return '';
  if (typeof args === 'string') { try { args = JSON.parse(args); } catch { return args; } }
  if (args && typeof args === 'object') {
    return args.command || args.path || args.file_path || args.query || args.url || args.goal || args.name || JSON.stringify(args);
  }
  return String(args);
}
/* A tool in use in a run. live: running now (a spinner and its time; a sweep of light along its edge). */
function addTool(t, name, what, id, live) {
  closeText(t);
  typing(t, false);
  stopThinking(t);
  const box = el('div', 'tool' + (live ? ' running' : ''));
  const head = el('button');
  head.type = 'button';
  head.setAttribute('aria-expanded', 'false');
  const at = Date.now();
  head.append(el('span', 'name', esc(name || 'tool')), el('span', 'what', esc(what || '')),
    el('span', 'mark', live ? `<span class="secs" data-since="${at}" data-after="2"></span><span class="spin" aria-label="Running"></span>` : ''));
  const more = el('div', 'more');
  more.textContent = what || '';
  head.onclick = () => {
    if (box.classList.contains('asking')) return;       // (its question, under it, shows the whole command)
    box.classList.toggle('open');
    head.setAttribute('aria-expanded', String(box.classList.contains('open')));
  };
  box.append(head, more);
  t.el.append(box);
  if (live) enter(box, 0);
  const entry = { box, more, name, what, at, live };
  if (id) t.tools[id] = entry;
  t.lastTool = entry;
  toBottom();
  return entry;
}
/* A tool its agent asks about before it runs: no spinner, no seconds, "Waiting for you" until you answer. */
function holdTool(entry) {
  if (!entry || !entry.box.classList.contains('running')) return null;
  entry.box.classList.remove('running');
  entry.box.classList.add('waiting');
  entry.box.querySelector('.mark').innerHTML = '<span class="wait">Waiting for you</span>';
  return entry;
}
/* Your answer: allowed, it runs now (its seconds from now); denied, it never ran. */
function freeTool(entry, allowed) {
  if (!entry || !entry.box.classList.contains('waiting')) return;
  entry.box.classList.remove('waiting');
  if (allowed) {
    entry.at = Date.now();
    entry.box.classList.add('running');
    entry.box.querySelector('.mark').innerHTML = `<span class="secs" data-since="${entry.at}" data-after="2"></span><span class="spin" aria-label="Running"></span>`;
  } else {
    entry.box.classList.add('denied');
    entry.box.querySelector('.mark').innerHTML = '<span class="wait">Denied</span>';
  }
}
function finishTool(entry, failed, result, seconds) {
  if (!entry) return;
  const asked = entry.box.querySelector('.approval.asking');
  if (asked) lapse(entry, asked, failed || /denied|blocked|timed? ?out|no answer/i.test(result || ''));
  entry.box.classList.remove('running', 'waiting');
  entry.box.classList.add(failed ? 'failed' : 'done');
  const took = seconds != null ? seconds : entry.live ? (Date.now() - entry.at) / 1000 : 0;
  entry.box.querySelector('.mark').innerHTML = (took >= 1 ? `<span class="secs">${Math.round(took)}s</span>` : '') + icon(failed ? 'x' : 'check')
    + `<span class="vh">${failed ? 'Failed' : 'Done'}</span>`;
  if (result) entry.more.textContent = (entry.what ? entry.what + '\n\n' : '') + result;
}
/* A question the run went on from with no answer from here: its time to answer ran out (Allow once waits, in the
   agent's settings), or it was answered somewhere else. Its buttons go; a line says which. */
function lapse(entry, card, notRun) {
  card.classList.remove('asking');
  entry.box.classList.remove('asking');
  const row = card.querySelector('.acts');
  if (row) row.replaceWith(el('div', 'note answered' + (notRun ? ' lapsed' : ''), icon(notRun ? 'clock' : 'check') + (notRun ? 'Not run: no answer came in time.' : 'Allowed somewhere else.')));
}
function addNote(t, text, bad) {
  typing(t, false);
  closeText(t);
  stopThinking(t);
  const n = el('div', bad ? 'note bad' : 'note');
  n.textContent = text;
  t.el.append(n);
  enter(n, 0);
  if (bad) buzz('error');
  toBottom();
}
function noteNow(text) { addNote(newTurn(), text, true); }

/* A question before a run does something: the card glows until you answer, with a nudge from the phone. The tool it
   asks about waits meanwhile, and says so: nothing runs until Allow once (before 0.0.16 its row spun and counted
   as if it ran). */
function addApproval(t, e, ep) {
  closeText(t);
  typing(t, false);
  const held = holdTool((e.tool_call_id && t.tools[e.tool_call_id]) || t.lastTool);
  const card = el('div', 'approval asking');
  card.append(el('div', 'ask', `${esc(ep.name)} wants to ${esc(e.ask || 'run this on the computer')}`));
  if (e.description) card.append(el('div', 'why', esc(e.description)));
  const code = el('code');
  code.textContent = e.command || '';
  const row = el('div', 'acts');
  const yes = el('button', 'yes', '<span class="spinner" aria-hidden="true"></span><span class="label">Allow once</span>');
  const no = el('button', 'no', '<span class="spinner" aria-hidden="true"></span><span class="label">Deny</span>');
  yes.type = no.type = 'button';
  const answer = async (choice, b) => {
    if (!live) return;
    yes.disabled = no.disabled = true;
    busy(b, true);
    const r = await call(ep, 'POST', `/v1/runs/${live.run}/approval`, { request_id: e.prompt_id, execution_generation: e.execution_generation, choice });
    card.classList.remove('asking');
    buzz(r.ok ? 'light' : 'error');
    if (r.ok && held) {                         // (the row says the rest: running from now, or Denied)
      held.box.classList.remove('asking');
      freeTool(held, choice === 'once');
      card.style.maxHeight = card.offsetHeight + 'px';
      requestAnimationFrame(() => card.classList.add('folding'));
      setTimeout(() => card.remove(), 320);
      return;
    }
    const said = el('div', 'note ' + (r.ok ? 'answered' : 'bad'), r.ok ? icon(choice === 'once' ? 'check' : 'x') + (choice === 'once' ? 'Allowed once.' : 'Denied.') : esc(errorText(r, ep, 'that')));
    row.replaceWith(said);
  };
  yes.onclick = () => answer('once', yes);
  no.onclick = () => answer('deny', no);
  row.append(yes, no);
  card.append(code, row);
  if (held) { held.box.classList.add('asking'); held.box.append(card); } else t.el.append(card);
  enter(card, 0);
  buzz('warning');
  toBottom(true);
}

function openChat(epId, chatId, title, still, app) {
  const ep = endpoint(epId);
  if (!ep) return;
  drawn++;
  if (stream) { stream.abort(); stream = null; }
  keepDraft();
  // (0.0.35) app: the plugin this chat is docked in (openAppChat): under it, its agent told where it is with each message
  cur = { ep, chat: chatId, title: title || '', choice: choiceOf(epId, chatId), app: app || null };
  $('chat').classList.toggle('in-app', !!app);
  if (app) chatDock();
  turn = null;
  setRunning(false);
  messagesEl.innerHTML = '';
  jump.hidden = true;
  $('notice').hidden = true;
  $('notice').classList.remove('leaving');
  $('notice').style.height = '';
  $('notice').dataset.key = '';
  $('subtitle').dataset.key = '';
  setTitle(title);
  emptyShown();
  paint();
  push('chat', still);
  setRunning(!!(hereLive && hereLive.chat === chatId));
  const draft = store.get('draft', null);
  if (draft && draft.ep === epId && draft.chat === chatId) { box.value = draft.text; grow(); store.set('draft', null); }
  const kept = drafts[`${epId} ${chatId}`];
  if (kept) { delete drafts[`${epId} ${chatId}`]; atts = kept.filter((a) => !a.gone); drawAtts(); }
  if (ep.kind === 'chat') { drawHere(); return Promise.resolve(); }
  if (!chatId) return Promise.resolve();
  loading(true);
  return loadAgentChat(chatId).then(() => { loading(false); if (live && live.chat === chatId) { live.seq = -1; checkRun(); } });
}
/* While a chat's history comes: a few shimmering bubbles where it will be. */
function loading(on) {
  for (const s of messagesEl.querySelectorAll('.loading')) s.remove();
  if (!on) return;
  const sk = el('div', 'loading', '<span class="sk sk-bubble right"></span><span class="sk sk-bubble"></span><span class="sk sk-bubble short"></span>');
  sk.setAttribute('aria-label', 'Loading this chat');
  messagesEl.append(sk);
  $('empty').hidden = true;
}
function newChat(epId, choice, app) {
  store.set('lastEp', epId);
  openChat(epId, null, '', false, app);
  if (cur) { cur.choice = choice && choice.kind !== 'own' ? choice : null; $('subtitle').dataset.key = ''; paint(); }
  setTimeout(() => $('box').focus(), 400);
}
/* The model each agent's chat was started with, kept on the phone ({kind, name, ep}); PocketGod's own agent keeps
   it with the chat too. */
function choiceOf(epId, chatId) { return chatId ? store.get('choices', {})[`${epId} ${chatId}`] || null : null; }
function keepChoice(epId, chatId, choice) {
  if (!choice) return;
  const all = store.get('choices', {});
  all[`${epId} ${chatId}`] = { kind: choice.kind, name: choice.name, ep: choice.ep };
  store.set('choices', all);
}
/* Who a chat is with, for its title bar: its agent and its model, or the model alone. */
function whoOf(c) {
  const ep = c.ep;
  if (ep.kind !== 'runs') return ep.name;
  const ch = c.choice;
  const model = ch && ch.kind === 'server' ? ch.name : launchersNow().length ? (sw && !sw.end && sw.action === 'start' ? sw.name : runningName()) : '';
  return model ? `${ep.name} \u00b7 ${model}` : ep.name;
}
/* Whether a chat thinks with the model a launcher runs (the one PocketGod starts and stops). */
function usesLauncher(c) {
  if (!c || !launchersNow().length) return false;
  if (c.ep.models) return true;
  return c.ep.kind === 'runs' && !(c.choice && (c.choice.kind === 'server' || c.choice.kind === 'own'));
}
/* What was being written in this chat, or waiting for its model: kept, and back in the box when you return to it. */
const drafts = {};          // the files picked in each chat and not yet sent, by "<endpoint> <chat>" (while the app runs)
function keepDraft() {
  if (!cur) return;
  const waiting = holds.filter((h) => h.ep === cur.ep.id && h.chat === cur.chat);
  holds = holds.filter((h) => !waiting.includes(h));
  const text = waiting.map((h) => h.msg.text).concat($('box').value.trim() ? [$('box').value.trim()] : []).filter(Boolean).join('\n\n');
  store.set('draft', text ? { ep: cur.ep.id, chat: cur.chat, text } : null);
  const kept = waiting.flatMap((h) => h.msg.atts).concat(atts);
  if (kept.length) drafts[`${cur.ep.id} ${cur.chat}`] = kept;
  $('box').value = '';
  atts = [];
  drawAtts();
}
function leaveChat() {
  if (stream) { stream.abort(); stream = null; }       // (the run goes on; its events are read again on return)
  keepDraft();
  store.set('open', null);
  closeSheet(true);
}
$('chat-head').onclick = () => { if (cur) openChatSheet({ ep: cur.ep.id, chat: cur.chat, title: cur.title, here: cur.ep.kind === 'chat' }, false); };

/* A chat with your agent, as it keeps it: each of your messages, then its turn (thinking, tools, answer). */
function drawHistory(rows, ep) {
  messagesEl.innerHTML = '';
  let t = null;
  const done = () => { if (t) addFoot(t, false); };
  for (const m of rows) {
    if (m.role === 'user') { done(); const u = userText(m.content); addUser(u.text, { pics: u.pics, files: u.items, app: u.app }); t = null; continue; }
    if (m.role !== 'assistant' && m.role !== 'tool') continue;
    if (!t) t = newTurn();
    if (m.role === 'assistant') {
      const said = typeof m.content === 'string' ? splitThought(m.content) : { think: '', text: m.content ? JSON.stringify(m.content) : '' };
      const kept = [m.reasoning, m.reasoning_content].find((x) => typeof x === 'string' && x.trim()) || '';
      addFold(t, [kept, said.think].filter((x) => x.trim()).join('\n\n'));
      for (const c of m.tool_calls || []) { const f = c.function || {}; addTool(t, f.name, toolWhat(f.name, f.arguments), c.id || c.call_id); }
      if (said.text.trim()) { closeText(t); addText(t, said.text); closeText(t); }
    } else {
      const entry = t.tools[m.tool_call_id];
      const out = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
      let failed = /^(Tool '|BLOCKED|Error)/.test(out || '');
      try { const j = JSON.parse(out); if (j && (j.error || (typeof j.exit_code === 'number' && j.exit_code !== 0))) failed = true; } catch { /* text */ }
      finishTool(entry, failed, out);
      if (entry && entry.name === 'delegate_task' && !failed) helpersFrom(t, out, false);
    }
  }
  bgRows = rows.length;
  for (const b of messagesEl.querySelectorAll('.helpers')) { const c = turnCards.get(b.closest('.turn')); if (c) helperHead(c); }
  done();
  void ep;
  messagesEl.classList.add('settled');
  requestAnimationFrame(() => messagesEl.classList.remove('settled'));
  emptyShown();
  toBottom(true);
}
async function loadAgentChat(id) {
  const asked = drawn;
  const ep = cur.ep;
  const r = await call(ep, 'GET', `/api/sessions/${encodeURIComponent(id)}/messages?inline_images=false&limit=1000`);
  if (!cur || cur.chat !== id || asked !== drawn) return;
  if (!r.ok) {
    if (r.status === 404) { cur.chat = null; setTitle(''); messagesEl.innerHTML = ''; emptyShown(); return; }
    messagesEl.innerHTML = '';
    noteNow(errorText(r, ep, 'loading this chat'));
    return;
  }
  drawHistory(r.data.data || [], ep);
  if (lastNote && lastNote.chat === id) addNote(newTurn(), lastNote.text, lastNote.bad);
}
async function nameOf(ep, id) {
  const r = await call(ep, 'GET', `/api/sessions/${encodeURIComponent(id)}`);
  const s = r.ok && r.data && (r.data.session || r.data);
  if (s && s.title && cur && id === cur.chat) setTitle(s.title);
}

// ---- sending: at once, or, while this chat's model is on its way up, once it is ready

let holds = [];             // messages waiting (for the model, or for their files), in order: [{ep, chat, msg, el}]
/* A message: {text (as written), atts (what goes with it: below), same (its Idempotency-Key, once sent)}. */
async function send() {
  const text = box.value.trim();
  if (running || (!text && !atts.length) || !cur) return;
  const ep = cur.ep;
  if (ep.via === 'helper' && helper.state !== 'ok') { goSettings(true); return; }
  if (unfenced(ep)) { buzz('error'); noteNow(`${ep.name} isn't inside PocketGod's fence, so nothing is sent to it.`); return; }
  const msg = { text, atts: atts.slice() };
  buzz('light');
  if (cur.app) {                                     // (0.0.35: where it is, read now: what the plugin shows as it is sent)
    const app = cur.app;
    $('send').disabled = true;
    box.blur();                                      // (the keyboard down: the plugin in sight again, as its agent works in it)
    try { msg.situation = await appSituation(app); } catch (e) { msg.situation = ''; }
    if (!cur || cur.app !== app) return;
  }
  if (waitsForModel() || !filesThere(msg)) { hold(msg); return; }
  $('send').disabled = true;
  try { await deliver(msg, null); } finally { canSend(); }
}
function clearBox() { $('box').value = ''; grow(); atts = []; drawAtts(); }
async function deliver(msg, bubble) {
  if (cur.ep.kind === 'chat') await sendHere(msg, bubble);
  else await sendAgent(msg, bubble);
}
/* What a message shows in its bubble: its photos as sent, and its other files. */
function shown(msg) {
  return { urls: msg.atts.filter((a) => a.url).map((a) => a.url), files: msg.atts.filter((a) => !a.url) };
}
/* What its agent or model reads: the words, then a line for each file (where it is on the computer, when it went
   there), a text file's words after its line; and the photos themselves, made smaller, for the model to see. */
function wire(msg) {
  let words = msg.text;
  if (!words && msg.atts.length && msg.atts.every((a) => a.kind === 'photo')) {
    words = msg.atts.length > 1 ? 'What is in these photos?' : 'What is in this photo?';
  }
  const lines = msg.atts.filter((a) => a.kind !== 'photo' || (a.up && a.up.path)).map((a) => {
    const head = `[${a.kind === 'photo' ? 'Photo' : 'File'}: ${a.name}, ${sizeText(a.size)}`
      + (a.up && a.up.path ? `, on the computer: ${a.up.path}]` : ']');
    if (a.text === null) return head;
    const ticks = '`'.repeat(Math.max(3, ...[...a.text.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    const cut = a.cut ? `\n(${sizeText(INLINE_TEXT)} of it here${a.up && a.up.path ? ': all of it is on the computer' : ''})` : '';
    return `${head}\n${ticks}\n${a.text}${cut}\n${ticks}`;
  });
  return { text: [msg.situation || '', words, ...lines].filter(Boolean).join('\n\n'), urls: msg.atts.filter((a) => a.url).map((a) => a.url) };
}
/* (0.0.35) The block a plugin's chat sends before each message (apps.js, appSituation): never shown in a bubble. */
const SITUATION = /<pocketgod-plugin\b[^>]*>[\s\S]*?<\/pocketgod-plugin>\s*/g;
function dropSituation(text) { return typeof text === 'string' ? text.replace(SITUATION, '') : text; }
function modelComing() {
  const m = helper.models || {};
  return !!((sw && !sw.end && sw.action === 'start') || m.doing || (m.running && m.state === 'starting'));
}
/* Whether a message sent now waits: this chat's model is on its way up (a start from here, or one the computer says
   is going on), or another message waits in it already (they go in order). */
function waitsForModel() {
  if (!cur) return false;
  if (holds.some((h) => h.ep === cur.ep.id && h.chat === cur.chat)) return true;
  return usesLauncher(cur) && modelComing();
}
function hold(msg) {
  const w = addUser(msg.text, shown(msg), true);
  clearBox();
  const h = { ep: cur.ep.id, chat: cur.chat, msg, el: w };
  holds.push(h);
  heldWhy(h);
  toBottom(true);
}
/* Why a held message waits, under it: its files still on their way (how far), one that didn't go (Try again), or its
   model coming up. */
function heldWhy(h) {
  const left = h.msg.atts.filter((a) => a.up && !a.up.done);
  const lost = left.find((a) => a.up.failed);
  if (lost) {
    mark(h.el, 'failed', `Not sent: ${lost.name} didn't reach the computer.`, () => {
      for (const a of left) a.up.failed = false;
      heldWhy(h);
      pump();
    });
  } else if (left.length) {
    const all = left.reduce((n, a) => n + a.size, 0);
    const got = left.reduce((n, a) => n + Math.max(a.up.have, a.up.sent || 0), 0);
    mark(h.el, 'waiting', `Sending ${left.length > 1 ? 'its files' : 'its file'} \u00b7 ${Math.floor(100 * got / Math.max(all, 1))}%`);
  } else if (h.after && running) {
    mark(h.el, 'waiting', 'Sends when this answer is done');
  } else if (usesLauncher(cur) && modelComing()) {
    mark(h.el, 'waiting', `Sends when ${sw && sw.action === 'start' && !sw.end ? sw.name : runningName() || 'the model'} is ready`);
  }
}
/* The messages waiting in this chat: the first sent once the model is ready (and the one before has its answer);
   told why not, if the model didn't come up. */
async function sendHeld() {
  if (!holds.length || !cur || running || sending) return;
  const mineNow = holds.filter((h) => h.ep === cur.ep.id && h.chat === cur.chat);
  if (!mineNow.length) return;
  if (sw && sw.end && !sw.ok && sw.action === 'start') {
    holds = holds.filter((h) => !mineNow.includes(h));
    for (const h of mineNow) {
      mark(h.el, 'failed', `Not sent: ${sw.name} didn't start.`, () => {
        h.el.remove(); box.value = h.msg.text; grow(); atts = atts.concat(h.msg.atts); drawAtts(); openModels();
      });
    }
    return;
  }
  if (usesLauncher(cur) && modelComing()) return;
  const h = mineNow[0];
  if (!filesThere(h.msg)) { heldWhy(h); return; }             // (its files still on their way)
  holds = holds.filter((x) => x !== h);
  sending = true;
  const was = cur.chat;
  try { await deliver(h.msg, h.el); } finally { sending = false; }
  if (was === null && cur && cur.chat) for (const x of holds) if (x.ep === h.ep && x.chat === null) x.chat = cur.chat;
}
let sending = false;

async function sendAgent(msg, bubble) {
  const ep = cur.ep;
  const w = bubble || addUser(msg.text, shown(msg), true);
  if (!bubble) clearBox();
  mark(w, 'sending');
  toBottom(true);
  const again = () => { mark(w, 'sending'); deliver(msg, w); };
  const { text, urls } = wire(msg);
  if (!cur.chat) {
    const r = await call(ep, 'POST', '/api/sessions', {});
    if (!r.ok || !r.data || !r.data.session) { mark(w, 'failed', notSent(r, ep), again); buzz('error'); return; }
    cur.chat = r.data.session.id;
    keepChoice(ep.id, cur.chat, cur.choice);
    keepAppChat();
    setTitle(plain(msg.text || (msg.atts[0] && msg.atts[0].name) || 'A photo', 48));   // (your agent names the chat after its first answer)
  }
  const input = urls.length
    ? [{ role: 'user', content: [{ type: 'text', text }, ...urls.map((url) => ({ type: 'image_url', image_url: { url } }))] }]
    : text;
  const body = { input, session_id: cur.chat };
  if (ep.id === OWN && cur.choice && cur.choice.ep) body.model = { endpoint: cur.choice.ep.replace(/^h:/, '') };   // (what it thinks with)
  msg.same = msg.same || `pg-${newId()}`;              // (sent again after a drop, it is the same run, never a second)
  const r = await call(ep, 'POST', '/v1/runs', body, 60000, { tries: 3, headers: { 'Idempotency-Key': msg.same } });
  if (!r.ok || !r.data || !r.data.run_id) { mark(w, 'failed', notSent(r, ep), again); buzz('error'); return; }
  mark(w, 'sent');
  drawn++;
  lastNote = null;
  live = { ep: ep.id, chat: cur.chat, run: r.data.run_id, seq: -1, at: Date.now() };
  store.set('live', live);
  turn = newTurn();
  typing(turn, true);
  toBottom(true);
  attach();
}

function onEvent(e) {
  if (!turn) turn = newTurn();
  const t = turn;
  const ep = cur ? cur.ep : endpoint(live && live.ep);
  switch (e.event) {
    case 'message.delta': if (e.delta) addSaid(t, e.delta); break;
    case 'reasoning.delta': case 'reasoning.available':                  // (as it comes; or a step's at once)
      if (e.text) { (t.split = t.split || thinkSplitter()).native(); addFold(t, e.text, true); typing(t, true); }
      break;
    case 'message.interim': if (!e.already_streamed && e.text) addNote(t, e.text); break;
    case 'tool.started': if (t.split) addSaid(t, '', true); t.split = null; addTool(t, e.tool, e.preview, e.tool_call_id, true); typing(t, true); break;
    case 'tool.completed': {
      const entry = (e.tool_call_id && t.tools[e.tool_call_id]) || t.lastTool;
      finishTool(entry, !!e.error, e.preview, e.duration);
      if ((e.tool || (entry && entry.name)) === 'delegate_task' && !e.error) helpersFrom(t, e.preview, true);
      break;
    }
    case 'subagent.start':
      helperStarted(e);
      helperRow(t, { id: e.subagent_id || e.task_id || `s${Date.now()}`, goal: plain(e.goal || e.preview || '', 160), at: Date.now(), state: 'working' });
      break;
    case 'subagent.complete': {
      helperDone(e);
      const id = e.subagent_id || e.task_id;
      const card = t.helperCard;
      const x = id && card && card.all[id];
      const end = { state: helperState(e.status), summary: plain(e.summary || e.preview || '', 400), took: e.duration_seconds || (x ? (Date.now() - x.at) / 1000 : 0) };
      helperRow(t, Object.assign({ id: id || `s${Date.now()}`, goal: x ? x.goal : plain(e.goal || '', 160), at: x ? x.at : Date.now() }, end));
      const kept = id && live ? bgOf(live.ep, live.chat) : [];
      const b = kept.find((h) => h.id === id);
      if (b) { Object.assign(b, end); bgPut(live.ep, live.chat, kept); drawWorking(); }
      break;
    }
    case 'approval.request': if (ep) addApproval(t, e, ep); break;
    case 'run.completed': if (t.split) addSaid(t, '', true); if (!t.shown && e.output) addText(t, splitThought(e.output).text || e.output); unread(e.pending_steer); return finish(null);
    case 'run.cancelled': unread(e.pending_steer); return finish('Stopped.');
    case 'run.failed': unread(e.pending_steer); return finish(e.error ? `It failed: ${e.error}` : 'It failed on the computer.', true);
    case 'run.interrupted': return finish(`${ep ? ep.name : 'Your agent'} restarted while it worked: the answer was cut off.`, true);
    default: break;
  }
  return false;
}
function finish(note, bad) {
  if (turn) {
    typing(turn, false);
    closeText(turn);
    stopThinking(turn);
    for (const s of turn.el.querySelectorAll('.tool.running, .tool.waiting')) { s.classList.remove('running', 'waiting'); s.querySelector('.mark').textContent = ''; }
    if (note) addNote(turn, note, bad);
    else { addFoot(turn, true); buzz('soft'); }
  }
  const chat = live && live.chat;
  const ep = endpoint(live && live.ep);
  lastNote = note && chat ? { chat, text: note, bad } : null;
  live = null;
  store.set('live', null);
  helpers.length = 0;                                // (its helpers end with it; helpers in the background don't)
  steered.length = 0;
  setRunning(false);
  if (chat && cur && chat === cur.chat) setTimeout(() => { if (!running && cur && chat === cur.chat) loadAgentChat(chat); }, 1200);
  if (chat && ep) setTimeout(() => nameOf(ep, chat), 2500);
  lookHelper();
  return true;
}
async function attach() {
  if (!live || !cur || live.chat !== cur.chat) return;
  const ep = endpoint(live.ep);
  if (!ep) return;
  if (stream) stream.abort();
  const mineStream = new AbortController();
  stream = mineStream;
  setRunning(true);
  if (!turn) { turn = newTurn(); typing(turn, true); }
  let ended = false;
  heardAt = Date.now();
  try {
    const r = await fetch(`${ep.base}/v1/runs/${live.run}/events?last_seq=${live.seq}`, {
      headers: headersFor(ep, { Accept: 'text/event-stream' }), cache: 'no-store', signal: mineStream.signal });
    if (!r.ok) { if (stream === mineStream) stream = null; return checkRun(); }
    await readEvents(r, (data) => {
      let e;
      try { e = JSON.parse(data); } catch { return false; }
      if (typeof e.seq === 'number' && live) { live.seq = e.seq; if (e.seq % 8 === 0) store.set('live', live); }
      if (onEvent(e)) { ended = true; return true; }
      return false;
    });
  } catch {
    if (mineStream.signal.aborted) return;
  } finally {
    if (stream === mineStream) stream = null;
  }
  if (!ended && live && !mineStream.signal.aborted) { store.set('live', live); setTimeout(() => checkRun(), 1200); }
}
/* Server-sent events, as they come: each one's data to see(data), which says true to stop. */
async function readEvents(r, see) {
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    heardAt = Date.now();                           // (anything, a keepalive too: the stream is alive)
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let cut;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
      if (data && see(data)) { try { reader.cancel(); } catch { /* gone */ } return; }
    }
  }
}
/* (0.0.28) A run's stream that has gone quiet: PocketGod's agent writes a keepalive every 10 s, so 30 s of nothing means
   the connection died without saying so (the phone locked while it asked you something, the network changed). It is let
   go and the run looked up: an answer that ended meanwhile ends here too, and one still going is followed again.
   Before, a turn whose stream died so showed its agent still thinking long after it had answered. */
let heardAt = 0;
const QUIET = 30000;
function streamQuiet() {
  if (!live || !stream || Date.now() - heardAt < QUIET) return;
  say('the answer\'s stream went quiet: looking at the run');
  const s = stream;
  stream = null;
  s.abort();
  checkRun();
}
/* After the phone was away, or the events ended without an end: where is the run? */
async function checkRun() {
  if (!live || !cur || live.chat !== cur.chat) return;
  const ep = endpoint(live.ep);
  if (!ep) return;
  const r = await call(ep, 'GET', `/v1/runs/${live.run}`);
  if (!live) return;
  if (r.offline || (!r.ok && r.status !== 404)) {
    setRunning(true);
    setTimeout(() => { if (live && document.visibilityState === 'visible' && !stream) checkRun(); }, 4000);
    return;
  }
  const s = r.ok ? r.data.status : 'gone';
  if (['queued', 'running', 'waiting_for_approval', 'stopping'].includes(s)) return attach();
  if (r.ok) unread(r.data.pending_steer);
  if (s === 'unknown') return finish(`${ep.name} lost track of this answer when it restarted.`, true);
  if (s === 'cancelled') return finish('Stopped.');
  if (s === 'failed') return finish(r.data.error ? `It failed: ${r.data.error}` : 'It failed on the computer.', true);
  if (s === 'interrupted') return finish(`${ep.name} restarted while it worked: the answer was cut off.`, true);
  return finish(null);
}
async function stopRun() {
  if (cur && cur.ep.kind === 'chat') { if (hereLive && hereLive.chat === cur.chat) hereLive.stop.abort(); return; }
  if (!live) return;
  const ep = endpoint(live.ep);
  const r = await call(ep, 'POST', `/v1/runs/${live.run}/stop`, {});
  if (!r.ok && r.status !== 404 && turn) addNote(turn, errorText(r, ep, 'stopping'), true);
  if (r.status === 404) checkRun();
}

// ---- a model's own chat (OpenAI-compatible): kept on this phone

let hereLive = null;        // a model's answer being written: {chat, ep, title, messages, reply, t, stop}
function hereIndex() { return store.get('chats', []); }
function hereSave(id, epId, messages, title) {
  if (hereGone.has(id)) return;                      // (deleted while its answer was written: it stays deleted)
  store.set('chat.' + id, { messages });
  const list = hereIndex().filter((c) => c.id !== id);
  const lastA = [...messages].reverse().find((m) => m.role === 'assistant' && m.content);
  const lastU = [...messages].reverse().find((m) => m.role === 'user');
  const ep = endpoint(epId);
  list.push({ id, ep: epId, title, at: Date.now() / 1000, preview: plain((lastA || lastU || {}).content || '', 140),
    who: ep && ep.models ? ep.name : undefined });            // (the model that answered, by name)
  store.set('chats', list);
}
function drawHere() {
  const data = store.get('chat.' + cur.chat, null);
  const all = (data && data.messages) || [];
  const going = hereLive && hereLive.chat === cur.chat;
  messagesEl.innerHTML = '';
  all.forEach((m, i) => {
    if (m.role === 'user') { const u = userText(m.content); addUser(u.text, { pics: m.pics || 0, files: u.items }); return; }
    if (going && i === all.length - 1 && m.cut) return;
    const t = newTurn();
    const said = splitThought(m.content);
    addFold(t, [m.reasoning || '', said.think].filter((x) => x.trim()).join('\n\n'));
    if (said.text) { addText(t, said.text); closeText(t); addFoot(t, false); }
    if (m.note) addNote(t, m.note, false);
    else if (m.cut) addNote(t, 'The answer was cut off when the app was closed.', false);
    if (m.bad && t.el.lastChild && t.el.lastChild.classList.contains('note')) t.el.lastChild.classList.add('bad');
  });
  if (going) {
    const t = newTurn();
    if (hereLive.reply.reasoning) addFold(t, hereLive.reply.reasoning, !hereLive.reply.content);
    if (hereLive.reply.content) addText(t, hereLive.reply.content);
    else typing(t, true);
    hereLive.t = t;
    turn = t;
  }
  emptyShown();
  toBottom(true);
}
async function modelOf(ep) {
  const chosen = store.get('models', {})[ep.id];
  if (chosen) return chosen;
  const found = await probe(ep);
  return (found.models && found.models[0]) || '';
}
async function sendHere(msg, bubble) {
  const ep = cur.ep;
  const w = bubble || addUser(msg.text, shown(msg), true);
  if (!bubble) clearBox();
  mark(w, 'sending');
  const { text, urls } = wire(msg);
  const model = await modelOf(ep);
  if (!cur || cur.ep.id !== ep.id) return;
  if (!cur.chat) { cur.chat = 'c' + newId(); setTitle(plain(msg.text || (msg.atts[0] && msg.atts[0].name) || 'A photo', 48)); }
  const id = cur.chat;
  const title = cur.title;
  const data = store.get('chat.' + id, null) || { messages: [] };
  const messages = data.messages.filter((m) => !m.cut || m.content);
  // (0.0.35: a plugin's situation goes with the newest message only: the model reads it once, as it is now)
  const ask = messages.filter((m) => m.content && !m.bad).map((m) => ({ role: m.role, content: m.role === 'user' ? dropSituation(m.content) : m.content }));
  ask.push(urls.length ? { role: 'user', content: [{ type: 'text', text }, ...urls.map((url) => ({ type: 'image_url', image_url: { url } }))] }
    : { role: 'user', content: text });
  messages.push({ role: 'user', content: text, pics: urls.length });
  drawn++;
  const reply = { role: 'assistant', content: '', reasoning: '', cut: true };
  messages.push(reply);
  hereSave(id, ep.id, messages, title);
  const t = newTurn();
  turn = t;
  typing(t, true);
  toBottom(true);
  const own = new AbortController();
  const me = { chat: id, ep: ep.id, title, messages, reply, t, stop: own };
  hereLive = me;
  setRunning(true);
  const here = () => (cur && cur.chat === id ? me.t : null);
  const split = thinkSplitter();       // (<think>...</think>, or a lone </think>: where some models write their thinking)
  let saved = Date.now();
  const take = (piece, thought, end) => {
    if (thought) {
      if (!piece) return;
      split.native();
      reply.reasoning += piece;
      if (here()) addFold(here(), piece, true);
      return;
    }
    for (const [kind, part] of split.feed(piece, end)) {
      const t = here();
      if (kind === 'text') { reply.content += part; if (t) addText(t, part); continue; }
      reply.reasoning += part;
      if (kind === 'was') {
        reply.content = '';
        if (t && t.block) { t.block.remove(); t.block = null; t.text = ''; t.shown = false; }
      }
      if (t) { addFold(t, part, true); if (kind === 'was') typing(t, true); }
    }
  };
  let note = null;
  let bad = false;
  try {
    const ask1 = () => fetch(ep.base + '/v1/chat/completions', { method: 'POST', signal: own.signal, cache: 'no-store',
      headers: headersFor(ep, { 'Content-Type': 'application/json', Accept: 'text/event-stream' }),
      body: JSON.stringify({ model, messages: ask, stream: true }) });
    let r;
    try { r = await ask1(); } catch (e) {          // (dropped before any answer came: asked again once, a moment later)
      if (own.signal.aborted) throw e;
      await pause(1200);
      r = await ask1();
    }
    if (!r.ok) {
      let j = null;
      try { j = await r.json(); } catch { /* not JSON */ }
      noteAnswer(ep, { ok: false, status: r.status, data: j });
      note = errorText({ ok: false, status: r.status, data: j }, ep, 'answering');
      bad = true;
      if (here()) w.querySelector('.cap').hidden = true;
    } else {
      reach = 'ok';
      mark(w, 'sent');
      await readEvents(r, (d) => {
        if (d.trim() === '[DONE]') return true;
        let j;
        try { j = JSON.parse(d); } catch { return false; }
        if (j.error) { note = `It failed: ${j.error.message || j.error}`; bad = true; return true; }
        const delta = (j.choices && j.choices[0] && (j.choices[0].delta || j.choices[0].message)) || {};
        take(delta.reasoning_content || delta.reasoning || '', true);
        take(typeof delta.content === 'string' ? delta.content : '', false);
        if (Date.now() - saved > 1500) { saved = Date.now(); hereSave(id, ep.id, messages, me.title); }
        return false;
      });
    }
  } catch {
    if (own.signal.aborted) note = 'Stopped.';
    else { note = 'The answer was cut off: the connection to the computer dropped.'; bad = true; }
  }
  take('', false, true);                                  // (what waited to see if it began a tag)
  if (!reply.content && !reply.reasoning && !note) { note = `${ep.name} sent back nothing.`; bad = true; }
  delete reply.cut;
  if (note) { reply.note = note; reply.bad = bad; }
  hereSave(id, ep.id, messages, me.title);
  hereLive = null;
  const t2 = here();
  if (t2) {
    typing(t2, false);
    closeText(t2);
    stopThinking(t2);
    if (note) addNote(t2, note, bad); else { addFoot(t2, true); buzz('soft'); }
    setRunning(false);
  } else setRunning(false);
  if (topScreen() === 'chats') drawChats();
}

$('composer').addEventListener('submit', (ev) => {
  ev.preventDefault();
  if (heldDown) { heldDown = false; return; }        // (a long press opened the ways: its release sends nothing)
  if (!running) send();
  else if (hasWords()) whileRunning(wayNow());
  else stopRun();
});

// ---- (0.0.29) writing while an answer is written. The box stays open. A tap on Send steers the answer (your words reach
// your agent at its next step, inside the answer it is writing) where its agent can take that (one with POST /v1/runs/<id>/steer, PocketGod's
// own among them), words only. Anywhere else a tap queues the message: it goes when the answer is done. A long press offers all
// three: Steer, Queue, and Stop and send (the answer stops; your message goes at once).

let heldDown = false;
const steered = [];          // your words sent to steer this answer: [{el, text}] (what it never read comes back to send)
function canSteer() {
  return !!(cur && cur.ep.kind !== 'chat' && live && live.chat === cur.chat && !atts.length && $('box').value.trim());
}
function wayNow() { return canSteer() ? 'steer' : 'queue'; }
async function whileRunning(way) {
  if (!cur || !hasWords()) return;
  const ep = cur.ep;
  if (ep.via === 'helper' && helper.state !== 'ok') { goSettings(true); return; }
  const msg = { text: $('box').value.trim(), atts: atts.slice() };
  buzz('light');
  if (way === 'steer' && canSteer()) {
    const w = addUser(msg.text, null, true);
    w.classList.add('steer');
    clearBox();
    mark(w, 'sending');
    toBottom(true);
    const r = await call(ep, 'POST', `/v1/runs/${live.run}/steer`, { input: msg.text });
    if (r.ok) { steered.push({ el: w, text: msg.text }); mark(w, 'steered'); return; }
    w.classList.remove('steer');
    queued(msg, w, 'It couldn\'t take this mid-answer, so it sends when the answer is done');
    return;
  }
  const w = addUser(msg.text, shown(msg), true);
  clearBox();
  queued(msg, w);
  toBottom(true);
  if (way === 'stop') stopRun();
}
/* A message that goes once the answer being written is done (or stopped). */
function queued(msg, w, why) {
  holds.push({ ep: cur.ep.id, chat: cur.chat, msg, el: w, after: true });
  mark(w, 'waiting', why || 'Sends when this answer is done');
}
/* The answer ended with words you steered it with that it never read (it had no next step): they go as a message now. */
function unread(text) {
  const last = steered.length ? steered[steered.length - 1].el : null;
  steered.length = 0;
  if (!text || !cur) return;
  const el = last || addUser(String(text), null, true);
  el.classList.remove('steer');
  holds.push({ ep: cur.ep.id, chat: cur.chat, msg: { text: String(text), atts: [] }, el, after: true });
  mark(el, 'waiting', 'It finished before reading this, so it goes as a message');
}
function openWays() {
  const can = canSteer();
  const box = $('send-ways');
  box.querySelector('[data-way="steer"]').disabled = !can;
  box.querySelector('[data-way="steer"] .way-sub').textContent = can ? 'It reads this at its next step, inside this answer'
    : cur && cur.ep.kind === 'chat' ? 'A model alone can\'t be steered' : atts.length ? 'Steering takes words only' : 'This answer can\'t be steered';
  box.hidden = false;
  buzz('medium');
  requestAnimationFrame(() => box.classList.add('open'));
}
function closeWays() { const b = $('send-ways'); b.classList.remove('open'); b.hidden = true; }
(() => {
  const b = $('send');
  let timer = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  b.addEventListener('pointerdown', () => {
    cancel();
    if (!running || !hasWords()) return;
    timer = setTimeout(() => { timer = null; heldDown = true; openWays(); }, 450);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, cancel);
  b.addEventListener('contextmenu', (ev) => { if (running) ev.preventDefault(); });
  $('send-ways').addEventListener('click', (ev) => {
    const w = ev.target.closest('[data-way]');
    if (ev.target === $('send-ways') || ev.target.closest('.ways-cancel')) { closeWays(); heldDown = false; return; }
    if (!w || w.disabled) return;
    closeWays();
    heldDown = false;
    whileRunning(w.dataset.way);
  });
})();

// ---- what goes with a message: photos and files, any kind, size and number (0.0.17). In a chat with one of your
// agents, each goes to the computer as soon as it is picked, in pieces, into the work folder's attachments (where
// agents can open it). When the connection drops, it goes on from where it stopped. The message names each file and
// where it is. Photos also go in the message itself (made smaller: 1600 px at most) for the model to see, and a text
// file's words too (100 kB of it at most). In a chat with a model alone, photos and text go in the message, and any
// other file goes to the computer (the model reads its name and where it is). Through no PocketGod (a model's own
// address), only photos and text can go.

const PIECE = 4 * 1024 * 1024;
const INLINE_TEXT = 100000;
let atts = [];              // the box's: [{file, name, size, type, kind (photo|text|file), url, text, cut, up, el, gone}]
const going = new Set();    // every file on its way to the computer, from any chat
function sizeText(n) {
  if (n < 1000) return `${n} bytes`;
  if (n < 1e6) return `${Math.round(n / 1e3)} kB`;
  if (n < 1e9) return n < 1e7 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e6)} MB`;
  return `${(n / 1e9).toFixed(1)} GB`;
}
/* Whether a message's files are all on the computer (or need not go there). */
function filesThere(msg) { return msg.atts.every((a) => !a.up || a.up.done); }

function drawAtts() {
  const row = $('photos');
  const had = row.children.length;
  row.innerHTML = '';
  row.hidden = !atts.length;
  atts.forEach((a, i) => {
    let chip;
    if (a.url) {
      chip = el('div', 'pic');
      const img = el('img');
      img.src = a.url;
      img.alt = a.name;
      chip.append(img);
    } else chip = el('div', 'file-chip', icon('file') + `<span class="nm">${esc(a.name)}</span><span class="sz"></span>`);
    chip.append(el('i', 'prog', '<b></b>'));
    const x = el('button', 'x', '<span>' + icon('x') + '</span>');
    x.type = 'button';
    x.setAttribute('aria-label', `Take ${a.name} out`);
    x.onclick = (ev) => { ev.stopPropagation(); dropAtt(a); };
    chip.append(x);
    chip.onclick = () => { if (a.up && a.up.failed) { a.up.failed = false; drawAtt(a); pump(); } };
    a.el = chip;
    row.append(chip);
    if (i >= had) enter(chip, i - had);
    drawAtt(a);
  });
  sizeComposer();
  canSend();
}
/* One chip as its file stands: how much of it is on the computer, or that it didn't go (a tap sends it again). */
function drawAtt(a) {
  const c = a.el;
  if (!c || !c.isConnected) return;
  const u = a.up;
  const on = !!(u && u.busy && !u.done && !u.failed);         // (one goes at a time: the others wait their turn)
  const share = u ? Math.min(1, Math.max(u.have, u.sent || 0) / Math.max(a.size, 1)) : 1;
  c.classList.toggle('going', on);
  c.classList.toggle('failed', !!(u && u.failed));
  c.querySelector('.prog b').style.width = `${Math.floor(share * 100)}%`;
  const sz = c.querySelector('.sz');
  if (sz) sz.textContent = u && u.failed ? 'Didn’t go: tap to try again' : on ? `${Math.floor(share * 100)}% of ${sizeText(a.size)}` : sizeText(a.size);
  c.setAttribute('aria-label', u && u.failed ? `${a.name} didn't reach the computer: tap to try again` : on ? `${a.name}, ${Math.floor(share * 100)}% sent` : a.name);
}
function dropAtt(a) {
  a.gone = true;
  going.delete(a);
  if (a.up && a.up.xhr) a.up.xhr.abort();
  if (a.up && a.up.id && !a.up.done) call(null, 'DELETE', `/files/${a.up.id}`);       // (its part, never a finished file)
  atts = atts.filter((x) => x !== a);
  drawAtts();
}
/* A file's text, when it is text (UTF-8, no NULs): {text, cut} with at most limit bytes of it, else null. */
async function readText(f, limit) {
  const data = new Uint8Array(await f.slice(0, limit).arrayBuffer());
  if (data.slice(0, 8000).includes(0)) return null;
  const cut = f.size > limit;
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(data, { stream: cut }), cut }; } catch { return null; }
}
function shrink(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}
$('add-photo').onclick = () => $('photo-input').click();
$('photo-input').onchange = async (ev) => {
  const picked = [...ev.target.files];
  ev.target.value = '';
  if (!cur) return;
  const door = cur.ep.via === 'helper';
  const agent = cur.ep.kind !== 'chat';
  const left = [];
  for (const f of picked) {
    const a = { file: f, name: f.name || 'file', size: f.size, type: f.type || '', kind: 'file', url: '', text: null, cut: false, up: null, el: null, gone: false };
    if (/^image\//.test(a.type)) { a.url = (await shrink(f)) || ''; if (a.url) a.kind = 'photo'; }
    if (a.kind === 'file') { const t = await readText(f, INLINE_TEXT); if (t) { a.kind = 'text'; a.text = t.text; a.cut = t.cut; } }
    if (door && (agent || a.kind === 'file' || a.cut)) {
      a.up = { id: null, have: 0, sent: 0, done: false, failed: false, path: '', xhr: null, busy: false };
      going.add(a);
    } else if (a.kind === 'file') { left.push(a.name); continue; }        // (nowhere to put it on the way)
    atts.push(a);
  }
  drawAtts();
  pump();
  if (left.length) noteNow(`${left.join(', ')} can't go to ${cur.ep.name} from here: only photos and text reach it. Files go through PocketGod on the computer.`);
};

/* The files on their way, one at a time, in the order picked. */
let pumping = false;
async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const a = [...going].find((x) => !x.gone && !x.up.done && !x.up.failed);
      if (!a) break;
      await upload(a);
    }
  } finally {
    pumping = false;
  }
}
/* One file to the computer: started there (POST /files), then sent 4 MB at a time (PUT, from where it stands). When
   the computer can't be reached it waits, longer each time, asks how much arrived, and goes on; after about two
   minutes of that it stops, and a tap sends it again. */
async function upload(a) {
  const u = a.up;
  let misses = 0;
  u.busy = true;
  try {
    while (!u.done && !a.gone && !u.failed) {
      let r;
      if (!u.id) {
        r = await call(null, 'POST', '/files', { name: a.name, size: a.size, type: a.type }, 20000, { tries: 1 });
        if (r.ok && r.data && r.data.id) { u.id = r.data.id; u.have = r.data.have || 0; u.done = !!r.data.done; u.path = r.data.path || ''; misses = 0; continue; }
      } else {
        r = await putPiece(a, u.have, Math.min(a.size, u.have + PIECE));
        if (r.ok && r.data) { u.have = r.data.have; u.done = !!r.data.done; u.path = r.data.path || ''; misses = 0; moved(a); continue; }
        if (r.status === 409 && r.data && typeof r.data.have === 'number') { u.have = r.data.have; continue; }
        if (r.status === 404) { u.id = null; u.have = 0; continue; }       // (PocketGod restarted: from the start)
      }
      if (a.gone) break;
      if (!r.offline && ![502, 503, 504].includes(r.status)) {           // (an answer: no room, no key, an old PocketGod)
        u.failed = true;
        noteNow(r.status === 404 && !u.id ? `${a.name} can't go: PocketGod on the computer is older than this app. Start the newest build's play.cmd there.`
          : `${a.name} didn't go: ${errorText(r, null, 'sending it')}`);
        break;
      }
      if (++misses > 10) { u.failed = true; break; }
      moved(a);
      await pause(Math.min(15000, 1000 * 2 ** (misses - 1)));
      if (u.id && !a.gone) {
        const s = await call(null, 'GET', `/files/${u.id}`, undefined, 10000, { tries: 1 });
        if (s.ok && s.data) { u.have = s.data.have; u.done = !!s.data.done; u.path = s.data.path || ''; } else if (s.status === 404) { u.id = null; u.have = 0; }
      }
    }
  } finally {
    u.busy = false;
    if (u.done || a.gone) going.delete(a);
    moved(a, true);
  }
}
function putPiece(a, from, to) {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    a.up.xhr = x;
    x.open('PUT', `${DOOR}/files/${a.up.id}?at=${from}`);
    x.setRequestHeader('X-PocketGod-Key', key);
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.timeout = 120000;
    x.upload.onprogress = (e) => { a.up.sent = from + e.loaded; moved(a); };
    const end = (res) => { a.up.xhr = null; a.up.sent = 0; resolve(res); };
    x.onload = () => {
      let d = null;
      try { d = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.getResponseHeader('X-PocketGod')) reach = 'ok';
      end({ ok: x.status >= 200 && x.status < 300, status: x.status, data: d });
    };
    x.onerror = x.ontimeout = x.onabort = () => end({ ok: false, status: 0, data: null, offline: true });
    x.send(a.file.slice(from, to));
  });
}
/* A file moved on: its chip, and the held message it goes with (at most four times a second, but at its end). */
let movedAt = 0;
function moved(a, end) {
  drawAtt(a);
  if (!end && performance.now() - movedAt < 250) return;
  movedAt = performance.now();
  for (const h of holds) if (h.msg.atts.includes(a)) heldWhy(h);
  if (end) sendHeld();
  canSend();
}

// ---- the box, and the skills behind "/"

const box = $('box');
function grow() { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, window.innerHeight * 0.32) + 'px'; sizeComposer(); canSend(); }
let skills = null;
async function skillsList() {
  if (skills) return skills;
  const r = await call(null, 'GET', '/skills');
  if (r.ok) skills = r.data.skills || [];
  return skills || [];
}
let popAsked = 0;
async function skillsPop() {
  const pop = $('skills');
  const asked = ++popAsked;
  const m = box.value.match(/^\/([\w.-]*)$/);
  if (!m || helper.state !== 'ok' || !helper.skills) { pop.hidden = true; return; }
  const want = m[1].toLowerCase();
  const all = await skillsList();
  if (asked !== popAsked) return;                 // (typed on since: the newer call draws the list)
  if (!box.value.startsWith('/')) { pop.hidden = true; return; }
  const found = all.filter((s) => s.name.toLowerCase().includes(want) || (s.description || '').toLowerCase().includes(want));
  const was = !pop.hidden;
  pop.innerHTML = '';
  if (!found.length) pop.append(el('div', 'none', all.length ? 'No skill by that name.' : 'Your skills couldn\'t be read from the computer.'));
  for (const s of found.slice(0, 40)) {
    const b = el('button', '', `<div class="n">${esc(s.name)}</div><div class="d">${esc(s.description || '')}</div>`);
    b.type = 'button';
    b.setAttribute('role', 'option');
    b.onclick = () => { box.value = `Use the ${s.name} skill: `; pop.hidden = true; grow(); box.focus(); buzz('select'); };
    pop.append(b);
  }
  pop.hidden = false;
  if (!was) enter(pop, 0);
}
box.addEventListener('input', () => { grow(); skillsPop(); });
box.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && !ev.shiftKey && window.matchMedia('(pointer: fine)').matches) { ev.preventDefault(); send(); }
});

// ---- the chat's sheet: its agent and model, rename, delete

let sheetRow = null;
async function openChatSheet(row, focusName) {
  sheetRow = row;
  const ep = endpoint(row.ep);
  const ch = ep ? choiceOf(ep.id, row.chat) || (cur && cur.ep.id === ep.id && cur.chat === row.chat ? cur.choice : null) : null;
  const byLaunchers = ep && ((ep.kind === 'runs' && !(ch && ch.kind === 'server')) || ep.models) && launchersNow().length;
  $('cs-endpoint-label').textContent = 'Agent';
  $('cs-endpoint').textContent = !ep ? 'Gone' : ep.kind === 'runs' ? ep.name : 'None';
  const look = byLaunchers ? modelLook() : null;
  const name = !ep ? '' : ch && ch.kind === 'server' ? ch.name : byLaunchers ? runningName() || 'None running' : ep.kind === 'runs' ? 'Its own' : ep.name;
  $('cs-model-name').innerHTML = (look ? `<span class="light-slot mini"></span>` : '') + `<span>${esc(name)}</span>`;
  if (look) drawLight($('cs-model-name').querySelector('.light-slot'), look.state);
  $('cs-model-btn').disabled = !byLaunchers;
  $('cs-model-chev').style.display = byLaunchers ? '' : 'none';
  $('rename').value = row.title || '';
  $('rename').dataset.was = row.title || '';
  $('save-rename').hidden = true;
  $('rename-note').hidden = true;
  $('delete-note').hidden = true;
  $('delete-chat').textContent = 'Delete chat';
  delete $('delete-chat').dataset.sure;
  $('cs-rename-group').hidden = !row.chat;
  $('cs-delete-group').hidden = !row.chat;
  const pick = $('cs-model');
  $('cs-model-row').hidden = true;
  openSheet('chat-sheet');
  if (focusName) setTimeout(() => $('rename').focus(), 350);
  if (ep && ep.kind === 'chat' && !ep.models) {
    const found = await probe(ep);
    if (found.models && found.models.length) {
      const chosen = store.get('models', {})[ep.id] || found.models[0];
      pick.innerHTML = found.models.map((m) => `<option${m === chosen ? ' selected' : ''}>${esc(m)}</option>`).join('');
      $('cs-model-row').hidden = false;
      pick.onchange = () => { const all = store.get('models', {}); all[ep.id] = pick.value; store.set('models', all); };
    }
  }
}
$('cs-model-btn').onclick = () => { if (!$('cs-model-btn').disabled) openModels(); };
// (Rename shows once the name is changed, as Save key does for a new key; Return renames too)
$('rename').addEventListener('input', () => { const r = $('rename'); $('save-rename').hidden = !r.value.trim() || r.value.trim() === r.dataset.was; });
$('rename').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !$('save-rename').hidden) { e.preventDefault(); $('save-rename').click(); } });
$('save-rename').onclick = async () => {
  const title = $('rename').value.trim();
  const row = sheetRow;
  const b = $('save-rename');
  if (!title || !row || !row.chat || b.classList.contains('busy')) return;
  const ep = endpoint(row.ep);
  const note = $('rename-note');
  busy(b, true);
  if (row.here || (ep && ep.kind === 'chat')) {
    const list = hereIndex();
    const c = list.find((x) => x.id === row.chat);
    if (c) { c.title = title; store.set('chats', list); }
    if (hereLive && hereLive.chat === row.chat) hereLive.title = title;
  } else if (ep) {
    const r = await call(ep, 'PATCH', `/api/sessions/${encodeURIComponent(row.chat)}`, { title });
    if (!r.ok) {
      busy(b, false);
      note.hidden = false;
      note.className = 'foot bad';
      note.textContent = r.data && r.data.error && r.data.error.code === 'invalid_title' ? 'Another chat has that name already: pick another.' : errorText(r, ep, 'renaming');
      buzz('error');
      return;
    }
  }
  busy(b, false);
  row.title = title;
  if (cur && cur.chat === row.chat) setTitle(title);
  note.hidden = false;
  note.className = 'foot ok';
  note.innerHTML = icon('check') + 'Renamed.';
  enter(note, 0);
  buzz('light');
  if (topScreen() === 'chats') drawChats();
};
$('delete-chat').onclick = async () => {
  const b = $('delete-chat');
  const row = sheetRow;
  if (!row) return;
  const ep = endpoint(row.ep);
  if (!b.dataset.sure) {
    b.dataset.sure = '1';
    b.textContent = 'Tap again to delete it';
    $('delete-note').hidden = false;
    $('delete-note').className = 'foot';
    $('delete-note').textContent = row.here || (ep && ep.kind === 'chat') ? 'It is kept only on this phone: it goes for good.' : `${ep ? ep.name : 'Your agent'} deletes it on the computer too.`;
    buzz('warning');
    return;
  }
  const err = await deleteChat(row);
  if (err) { $('delete-note').className = 'foot bad'; $('delete-note').textContent = err; buzz('error'); return; }
  buzz('rigid');
  closeSheet();
  if (topScreen() === 'chat' && cur && !cur.chat) { messagesEl.innerHTML = ''; setTitle(''); emptyShown(); }
  if (topScreen() === 'chats') drawChats();
};

// ---- the model sheet: the models PocketGod on the computer may start; start, switch, stop, each step shown

let picked = null;
let modelTimer = null;
let forceNext = false;
async function openModels() {
  openSheet('model-sheet');
  forceNext = false;
  sheetNote('');
  await refreshModels();
  if (sheet === 'model-sheet' && !modelTimer) modelTimer = setInterval(refreshModels, 2000);
}
async function refreshModels() {
  if (helper.state === 'ok' && !swTimer) {
    const r = await call(null, 'GET', '/models');
    if (r.ok) helper.models = r.data;
    swFollow();
  }
  drawModels();
  paint();
}
function drawModels() {
  const m = helper.models;
  const list = $('model-list');
  const state = $('model-state');
  const start = $('model-start');
  const stop = $('model-stop');
  if (!m || helper.state !== 'ok') {
    state.textContent = helper.state === 'ok' ? 'Asking the computer.' : 'PocketGod on the computer starts and stops models: it isn\'t reachable now.';
    list.innerHTML = '';
    list.dataset.keys = '';
    start.hidden = stop.hidden = true;
    $('model-steps').hidden = true;
    return;
  }
  const look = modelLook();
  const launchers = m.launchers || [];
  // (the line over the models only for what their rows and the steps can't say: ready, it is the running one's
  // "Running"; a start or stop from here, its steps say, its estimate in the loading one: 0.0.16)
  const said = !!sw || (look && look.state === 'ready' && !look.note && launchers.some((x) => x.id === m.running));
  // (0.0.17: the running one's row says its state, Loading or Resting: the line adds only what the row can't)
  const words = look ? (launchers.some((x) => x.id === m.running) && 'more' in look ? look.more : look.sentence) : '';
  state.innerHTML = look && !said && words ? `<span class="light-slot mini"></span><span>${esc(words)}</span>` : '';
  state.hidden = !state.innerHTML;
  if (look && !said) drawLight(state.querySelector('.light-slot'), sw && !sw.end ? 'starting' : look.state);
  if (!picked || !launchers.some((x) => x.id === picked)) picked = m.running && m.running !== 'other' ? m.running : (launchers.find((x) => !x.missing) || launchers[0] || {}).id;
  radios(list, launchers.map((x) => {
    const isRun = x.id === m.running;                  // (the radio is your pick; the word on the right, what runs)
    if (sw && !sw.end) return { key: x.id, name: x.name, tag: '', cls: '' };      // (its steps say it, below)
    // (0.0.18: one whose launcher says its model isn't on the computer, greyed; picked, its words where Start is)
    if (x.missing && !isRun) return { key: x.id, name: x.name, tag: 'Not installed', cls: 'missing', dim: true };
    return { key: x.id, name: x.name, tag: isRun ? runWord(m.state) : '', cls: isRun ? m.state || 'ready' : '' };
  }), picked, (k) => { picked = k; forceNext = false; drawModels(); });
  if (!launchers.length && !list.querySelector('.row')) list.append(el('div', 'row', '<span class="value">No launchers in PocketGod\'s settings on the computer.</span>'));
  const steps = $('model-steps');
  steps.hidden = !sw;
  if (sw) drawSteps(steps, swSteps());
  else steps.innerHTML = '';
  const doing = m.doing || (sw && !sw.end);
  const note = $('model-note');            // (only what the steps and the line on top can't say)
  const pick = launchers.find((x) => x.id === picked);
  const lacking = !!(pick && pick.missing && pick.id !== m.running && !doing);
  if (lacking) { note.textContent = pick.missing; note.dataset.from = 'missing'; }
  else if (m.last && !m.last.ok && !doing && !forceNext && !sw) { note.textContent = m.last.message; note.dataset.from = 'last'; }
  else if (note.dataset.from === 'last' || note.dataset.from === 'missing') { note.textContent = ''; delete note.dataset.from; }
  note.classList.toggle('lines', lacking);
  const isRunning = picked && picked === m.running;
  const name = (launchers.find((x) => x.id === picked) || {}).name || '';
  if (!start.classList.contains('busy')) label(start, forceNext ? 'Switch anyway' : m.running && m.running !== picked ? `Switch to ${name}` : `Start ${name}`);
  start.hidden = !picked || !!doing || lacking || (isRunning && ['ready', 'starting', 'sleeping'].includes(m.state));
  start.disabled = !!doing;
  stop.hidden = !m.running || !!doing;
  stop.disabled = !!doing;
}
function sheetNote(text) { const n = $('model-note'); n.textContent = text; delete n.dataset.from; }
$('model-start').onclick = async () => {
  const b = $('model-start');
  if (b.classList.contains('busy')) return;
  busy(b, true);
  label(b, 'Sending to the computer');
  const why = await askSwitch('start', picked, forceNext);
  busy(b, false);
  forceNext = false;
  if (why === 'busy') { forceNext = true; sheetNote('The model is answering right now: switching stops it. Switch anyway?'); buzz('warning'); }
  else sheetNote('');
  drawModels();
};
$('model-stop').onclick = async () => {
  const b = $('model-stop');
  if (b.classList.contains('busy')) return;
  busy(b, true);
  const why = await askSwitch('stop', null, forceNext);
  busy(b, false);
  if (why === 'busy') {
    forceNext = true;
    label(b, 'Stop anyway');
    sheetNote('The model is answering something right now. Stop anyway?');
    buzz('warning');
    return;
  }
  forceNext = false;
  label(b, 'Stop the model');
  sheetNote('');
  drawModels();
};

// ---- settings: the computer (how it is, its address, the phone key), the models, and, further down, endpoints

function goSettings(toKey) {
  closeSheet(true);
  if (screens.includes('settings')) { while (topScreen() !== 'settings') pop(); } else push('settings');
  drawSettings();
  if (toKey) setTimeout(() => $('key').focus(), 420);
}
function drawSettings() {
  $('address').textContent = location.host;
  $('change-address').hidden = !native;
  $('address-edit').hidden = true;
  $('key').value = key;
  keyChanged();
  drawSettingsStates();
  drawBacks();
  drawPalettes();
  drawScene();
  drawPower();
  drawPhoneFiles();
  lookGrants();
  drawAgents();
  lookAgents();
  $('built-row').hidden = !DEVICE;
  if (DEVICE) $('built-for').textContent = [DEVICE.model, DEVICE.system].filter(Boolean).join(', ');
}

/* The 3D scene, when it is off on this phone (safe mode: guard.js; the iPhone app turns it off when the page stopped
   or stuck as it opened): why, and a way to turn it back on. */
function drawScene() {
  $('scene-group').hidden = !SAFE;
  if (!SAFE) return;
  $('scene-line').textContent = 'PocketGod opened without it on this phone, after the page stopped while drawing it.';
  $('scene-on').onclick = () => {
    try { localStorage.removeItem('pg.safe'); } catch { /* only the app keeps it */ }
    if (IOS) native.postMessage({ safe: false });
    else location.reload();
  };
}

/* (0.0.31) Power saving is a background of its own now ("3D world, resting": BACKS), not a switch beside them. */
function drawPower() { }

// ---- colors: the palettes (palettes.js), each a world of its own, shown by its own picture (swatches.js: the scene
// drew them); the one picked is applied at once (the interface in one step, its world growing over the old one) and
// kept on the phone. The interface's light or dark follows the phone; the scene is always by night.
function drawPalettes() {
  const box = $('palettes');
  const none = !PAL.list.length;                // (the palettes didn't come: the stylesheet's own colours stay)
  for (const id of ['palettes', 'palettes-foot']) $(id).hidden = none;
  box.previousElementSibling.hidden = none;
  if (none) return;
  if (!box.children.length || box.dataset.back !== BACK) {     // (0.0.31: each palette as the chosen background draws it)
    box.innerHTML = '';
    box.dataset.back = BACK;
    for (const p of PAL.list) {
      const c = PAL.swatch(p.id);
      const flat = { gradient: `linear-gradient(180deg, ${c.top}, ${c.mid}, ${c.hor})`, plain: c.mid,
        glow: `radial-gradient(circle at 50% 45%, ${c.heart}, ${c.mid} 70%)` }[BACK];
      const art = flat ? `<span class="sw-flat" style="background:${flat}"></span>`
        : c.pic ? `<img class="sw-pic" src="${c.pic}" alt="">`
        : `<span class="sw-ring"></span>`;           // (no picture: the world's colours, drawn)
      const b = el('button', 'swatch', `<span class="sw-art" aria-hidden="true" style="--a:${c.top};--b:${c.mid};--c:${c.hor};--f1:${c.tile1};--f2:${c.tile2};--m:${c.metal};--h:${c.heart};--h2:${c.heart2}">${art}</span><span class="sw-name">${esc(p.name)}</span>`);
      b.type = 'button';
      b.dataset.id = p.id;
      b.setAttribute('role', 'radio');
      b.onclick = () => pickPalette(p.id);
      box.append(b);
    }
  }
  const now = PAL.current();
  for (const b of box.children) {
    const on = b.dataset.id === now;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  }
}
function pickPalette(id) {
  if (id === PAL.current()) return;
  buzz('select');
  const change = () => { PAL.apply(id); drawPalettes(); backColours(); drawBacks(); };
  if (document.startViewTransition && !reduced.matches) document.startViewTransition(change); else change();
  scene.palette(id);
}
function computerLook() {
  if (reach === 'none') return { state: 'off', name: 'Can\'t reach it', line: reachAdvice(), retry: true };
  return {
    ok: { state: 'ready', name: 'Connected', line: '' },    // (its version is under About, its models a row of their own)
    key: { state: 'off', name: 'The phone key is wrong', line: 'Type the one PocketGod\'s window shows.' },
    nokey: { state: '', name: 'Needs the phone key', line: 'PocketGod\'s window on the computer shows it.' },
    off: { state: 'off', name: 'PocketGod isn\'t running', line: 'Open it on the computer.', retry: true },
    none: { state: '', name: 'No PocketGod there', line: 'It is optional: it starts and stops models, shows your skills and pictures, and passes on what the computer shares.' },
  }[helper.state] || { state: 'checking', name: 'Checking', line: '' };
}
function drawSettingsStates() {
  const c = computerLook();
  drawLight($('computer-row').querySelector('.light-slot'), c.state);
  $('computer-state').textContent = c.name;
  $('computer-line').textContent = c.line;
  $('computer-line').hidden = !c.line;
  $('computer-retry').hidden = !c.retry;
  busy($('computer-retry'), retrying);
  const note = $('key-note');
  if (!note.dataset.hold) note.textContent = '';
  const n = launchersNow().length;
  $('go-models').hidden = !n;
  $('models-count').textContent = n ? (runningName() || `${n} on the computer`) : '';
  const listed = endpoints().filter((e) => !e.models).length;
  $('endpoints-count').textContent = String(listed);
  const f = fenceLook();
  $('fence-row').hidden = !f;
  if (f) {
    $('fence-row').classList.toggle('bad', !!f.bad);
    $('fence-row').classList.toggle('ok', !!f.ok);
    $('fence-state').textContent = f.name;
    $('fence-line').textContent = f.line;
  }
  for (const r of [$('fence-row'), $('go-models')]) r.classList.toggle('stale', reach === 'none');
  if (agentsNow === null && helper.state === 'ok') lookAgents(); else drawAgents();
  if (sheet === 'fence-sheet') drawFence();
}
$('fence-row').onclick = () => openFence();
$('computer-retry').onclick = () => retry();
$('go-models').onclick = () => openModels();
$('go-endpoints').onclick = () => { push('endpoints'); drawEndpoints(); };
/* Save key shows only when the key typed is a new one (shown as dots until the field is touched: it is a secret). */
function keyChanged() { const b = $('save-key'); if (!b.classList.contains('busy')) b.hidden = !cleanKey($('key').value) || shapeKey($('key').value) === key; }
$('key').addEventListener('input', () => { const k = $('key'); const at = k.selectionStart === k.value.length; k.value = keyTyped(k.value); if (at) k.setSelectionRange(k.value.length, k.value.length); keyChanged(); });
$('save-key').onclick = async () => {
  const b = $('save-key');
  if (b.classList.contains('busy')) return;
  key = shapeKey($('key').value);
  $('key').value = key;
  store.set('key', key);
  skills = null;
  busy(b, true);
  label(b, 'Checking');
  await lookHelper();
  busy(b, false);
  label(b, 'Save key');
  const note = $('key-note');
  note.dataset.hold = '1';
  note.className = 'foot' + (helper.state === 'ok' ? ' ok' : ' bad');
  note.innerHTML = helper.state === 'ok' ? icon('check') + 'Saved: PocketGod on the computer took it.' : esc(computerLook().line || 'It didn\'t take.');
  enter(note, 0);
  buzz(helper.state === 'ok' ? 'success' : 'error');
  setTimeout(() => { delete note.dataset.hold; }, 4000);
  keyChanged();
  drawSettingsStates();
};
$('change-address').onclick = () => { $('address-edit').hidden = false; enter($('address-edit'), 0); $('new-address').value = location.host; $('new-address').focus(); };
$('save-address').onclick = () => {
  const a = addressOf($('new-address').value);
  if (!a) { $('key-note').className = 'foot bad'; $('key-note').textContent = 'That isn\'t an address: it looks like computer.tailnet.ts.net.'; return; }
  native.postMessage(a);
};
function addressOf(typed) {
  let a = String(typed || '').trim().replace(/\/+$/, '');
  if (!a) return null;
  if (!/^https?:\/\//i.test(a)) a = 'https://' + a;
  try { const u = new URL(a); return u.hostname.includes('.') || u.hostname === 'localhost' ? u.origin : null; } catch { return null; }
}
/* A key as typed: lower case, letters and digits, in fours with dashes between (xxxx-xxxx-xxxx-xxxx). */
function keyTyped(v) {
  const c = cleanKey(v).slice(0, 16);
  return c.match(/.{1,4}/g) ? c.match(/.{1,4}/g).join('-') : '';
}

// ---- agents: what each may do on the computer without asking you (0.0.18). The computer keeps it (launch/agents.py,
// its agents.json); the phone shows what each agent declares (PocketGod's own: commands and web pages asked about or
// allowed, its tools, the commands it refuses, how long Allow once waits; a fenced agent's: as its recipe says) and
// sends each change as it is made. A fenced agent starts again with them once it is idle; PocketGod's own uses them
// from its next answer.

let agentsNow = null;                  // [{id, name, own, now, settings}], as the computer last said; null: not known
let agentOpen = null;                  // which agent's screen is open
let agentsLooking = false;
const agentsTouched = new Set();       // agents changed on this visit to their screen (to say when it counts)
async function lookAgents() {
  if (helper.state !== 'ok' || agentsLooking) { drawAgents(); return; }
  agentsLooking = true;
  try {
    const r = await call(null, 'GET', '/agents');
    if (r.ok && r.data && Array.isArray(r.data.agents)) agentsNow = r.data.agents;
    else if (r.status === 404) agentsNow = [];          // (an older PocketGod on the computer: nothing to set)
  } finally {
    agentsLooking = false;
  }
  drawAgents();
  if (topScreen() === 'agent') drawAgent();
}
function agentSummary(a) {
  const c = a.settings.find((x) => x.kind === 'pick');
  if (!c) return a.settings.length ? '' : 'Nothing to set';
  const p = c.picks.find((x) => x.id === c.value);
  return p ? p.name : '';
}
function drawAgents() {
  const list = $('agent-list');
  const show = !!(agentsNow && agentsNow.length) && helper.state === 'ok';
  for (const id of ['agents-head', 'agent-list', 'agents-foot']) $(id).hidden = !show;
  if (!show) return;
  const keys = agentsNow.map((a) => a.id + '|' + a.name + '|' + agentSummary(a)).join('\n');
  if (list.dataset.keys !== keys) {
    list.dataset.keys = keys;
    list.innerHTML = '';
    for (const a of agentsNow) {
      const b = el('button', 'row');
      b.type = 'button';
      const v = agentSummary(a);
      b.innerHTML = `<span>${esc(a.name)}</span><span class="value">${esc(v)}</span><svg aria-hidden="true" class="chev"><use href="#i-next"/></svg>`;
      b.setAttribute('aria-label', `${a.name}${v ? ', ' + v : ''}`);
      b.onclick = () => openAgent(a.id);
      list.append(b);
    }
  }
  for (const r of list.children) r.classList.toggle('stale', reach === 'none');
}
function openAgent(id) {
  agentOpen = id;
  agentsTouched.delete(id);
  $('agent-sets').dataset.keys = '';
  $('agent-now').textContent = '';
  push('agent');
  drawAgent();
}
function waitWords(n) {
  if (n % 3600 === 0) return n === 3600 ? '1 hour' : `${n / 3600} hours`;
  if (n % 60 === 0) return n === 60 ? '1 minute' : `${n / 60} minutes`;
  return `${n} seconds`;
}
/* Each agent's screen: a section for each setting, in the order it declares them; drawn again only when what it shows
   changed (so a command being typed in is never lost). */
function drawAgent() {
  const a = (agentsNow || []).find((x) => x.id === agentOpen);
  if (!a) return;
  $('agent-title').textContent = $('agent-large').textContent = a.name;
  const box = $('agent-sets');
  const keys = JSON.stringify(a.settings);
  if (box.dataset.keys !== keys) {
    box.dataset.keys = keys;
    const typed = box.querySelector('.add-line input');
    const kept = typed ? { value: typed.value, focused: document.activeElement === typed } : null;
    box.innerHTML = '';
    if (!a.settings.length) {
      box.append(el('p', 'foot', `Nothing of ${esc(a.name)} can be set here yet: PocketGod's setup on the computer brings its settings.`));
    }
    for (const s of a.settings) {
      box.append(el('h2', 'section', esc(s.name)));
      const g = el('div', 'group');
      box.append(g);
      if (s.kind === 'pick' || s.kind === 'seconds') {
        g.setAttribute('role', 'radiogroup');
        g.setAttribute('aria-label', s.name);
        const rows = s.kind === 'pick' ? s.picks.map((p) => ({ key: p.id, name: p.name }))
          : s.picks.map((n) => ({ key: String(n), name: waitWords(n) }));
        radios(g, rows, String(s.value), (k) => setAgent(a, s, s.kind === 'seconds' ? Number(k) : k));
      } else if (s.kind === 'switches') {
        for (const w of s.switches) {
          const on = s.value.includes(w.id);
          const b = el('button', 'row switch-row', `<span>${esc(w.name)}</span><span class="switch" aria-hidden="true"></span>`);
          b.type = 'button';
          b.setAttribute('role', 'switch');
          b.setAttribute('aria-checked', String(on));
          b.onclick = () => setAgent(a, s, on ? s.value.filter((x) => x !== w.id) : s.value.concat([w.id]));
          g.append(b);
        }
      } else if (s.kind === 'levels') {               // (0.0.25: what it may use on this phone, each Off, Ask or On)
        for (const it of s.items) {
          const v = (s.value || {})[it.id];
          const r = el('div', 'row level-row', `<span class="nm">${esc(it.name)}</span>`);
          const seg = el('div', 'seg');
          seg.setAttribute('role', 'radiogroup');
          seg.setAttribute('aria-label', it.name);
          for (const lv of it.levels) {
            const nm = (s.levels.find((x) => x.id === lv) || {}).name || lv;
            const b = el('button', 'seg-b' + (lv === v ? ' on' : ''), esc(nm));
            b.type = 'button';
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-checked', String(lv === v));
            b.onclick = () => { if (lv !== v) setAgent(a, s, Object.assign({}, s.value, { [it.id]: lv })); };
            seg.append(b);
          }
          r.append(seg);
          g.append(r);
        }
      } else if (s.kind === 'list') {
        for (const line of s.value) {
          const r = el('div', 'row line-row', `<code>${esc(line)}</code>`);
          const x = el('button', 'line-out', icon('minus'));
          x.type = 'button';
          x.setAttribute('aria-label', `Take away ${line}`);
          x.onclick = () => setAgent(a, s, s.value.filter((y) => y !== line));
          r.append(x);
          g.append(r);
        }
        const add = el('label', 'field full add-line');
        add.innerHTML = '<input type="text" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="done" maxlength="200" placeholder="Add one, like *git push*" aria-label="A command it refuses"><button class="pill quiet" type="button">Add</button>';
        const input = add.querySelector('input');
        const go = () => {
          const v = input.value.trim().replace(/\s+/g, ' ');
          if (!v) { input.focus(); return; }
          input.value = '';
          if (!s.value.includes(v)) setAgent(a, s, s.value.concat([v]));
        };
        add.querySelector('button').onclick = go;
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
        g.append(add);
        if (kept && !kept.done) { input.value = kept.value; if (kept.focused) input.focus(); kept.done = true; }
      }
      if (s.about) box.append(el('p', 'foot', esc(s.about)));
    }
  }
  const now = $('agent-now');
  if (!now.classList.contains('bad')) {
    now.className = 'foot';
    now.textContent = a.now === 'waiting' ? `${a.name} starts again with these once it is idle: nothing it is doing is cut off.`
      : !agentsTouched.has(a.id) ? ''
        : a.now === 'next_start' ? `${a.name} uses these from its next start.`
          : a.now === 'next_answer' ? 'In use from its next answer.' : 'In use.';
  }
  const changed = a.settings.some((s) => s.changed);
  $('agent-reset-group').hidden = !changed;
  if (!changed) agentReset(false);
}
function agentReset(sure) {
  const b = $('agent-reset');
  if (sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to use the usual settings'; return; }
  delete b.dataset.sure;
  b.textContent = 'Use the usual settings';
}
/* One change, shown at once and sent; the computer's answer is then what shows (or, refused, it goes back). */
async function setAgent(a, s, value) {
  const was = { value: s.value, changed: s.changed };
  s.value = value;
  s.changed = JSON.stringify(value) !== JSON.stringify(s.default);
  buzz('select');
  agentReset(false);
  drawAgent();
  const r = await call(null, 'POST', `/agents/${encodeURIComponent(a.id)}`, { setting: s.id, value });
  answered(a, r, () => { s.value = was.value; s.changed = was.changed; });
}
function answered(a, r, undo) {
  const now = $('agent-now');
  if (r.ok && r.data && r.data.agent) {
    agentsTouched.add(a.id);
    agentsNow = agentsNow.map((x) => (x.id === a.id ? r.data.agent : x));
    now.classList.remove('bad');
  } else {
    undo();
    now.className = 'foot bad';
    now.textContent = errorText(r, null, 'the change');
    buzz('error');
    setTimeout(() => { now.classList.remove('bad'); drawAgent(); }, 6000);
  }
  drawAgent();
  drawAgents();
}
$('agent-reset').onclick = async () => {
  const b = $('agent-reset');
  const a = (agentsNow || []).find((x) => x.id === agentOpen);
  if (!a) return;
  if (!b.dataset.sure) { agentReset(true); buzz('warning'); return; }
  agentReset(false);
  busy(b, true);
  const r = await call(null, 'POST', `/agents/${encodeURIComponent(a.id)}`, { reset: true });
  busy(b, false);
  answered(a, r, () => {});
};

// ---- endpoints: what the computer shares through PocketGod, and any added on this phone

function drawEndpoints() {
  const list = $('endpoint-list');
  list.innerHTML = '';
  for (const ep of endpoints().filter((x) => !x.models)) {        // (the models: chosen in the model sheet)
    const b = el('button', 'row');
    b.type = 'button';
    const state = { ready: kindWord(ep.kind), nomodel: 'No model running', off: 'Not answering', key: 'Key turned away', odd: 'Not a model or agent', helper: 'Needs the phone key', unknown: kindWord(ep.kind) }[ep.state] || kindWord(ep.kind);
    const light = { ready: 'ready', off: 'off', key: 'off', odd: 'off' }[ep.state] || '';
    b.innerHTML = `<span class="light-slot mini"></span><span class="ep-name">${esc(ep.name)}</span><span class="value">${esc(state)}</span><svg aria-hidden="true" class="chev"><use href="#i-next"/></svg>`;
    drawLight(b.querySelector('.light-slot'), light);
    b.setAttribute('aria-label', `${ep.name}, ${state}${ep.via === 'helper' ? ', from PocketGod on the computer' : ''}`);
    b.onclick = () => editEndpoint(ep.id);
    list.append(b);
  }
  const add = el('button', 'row link', 'Add an endpoint');
  add.type = 'button';
  add.onclick = () => editEndpoint(null);
  list.append(add);
}

// ---- one endpoint: add, change, check, delete

let editing = null;         // the endpoint being edited: its id, or null for a new one
function editEndpoint(id) {
  editing = id;
  const ep = id ? endpoint(id) : null;
  const fromHelper = ep && ep.via === 'helper';
  const name = ep ? ep.name : 'New endpoint';
  $('endpoint-title').textContent = $('endpoint-large').textContent = name;
  $('ep-name').value = ep ? ep.name : '';
  const own = ep && ep.id === 'h:harness';                  // (PocketGod's own agent: the loop runs there)
  $('ep-address').value = ep ? (own ? 'PocketGod itself' : fromHelper ? 'Through PocketGod' : ep.address || '') : '';
  $('ep-key').value = ep && !fromHelper ? ep.key : '';
  for (const f of ['ep-name', 'ep-address', 'ep-key']) $(f).disabled = !!fromHelper;
  $('ep-key').closest('.field').hidden = !!fromHelper;
  $('ep-help').textContent = own ? 'PocketGod\'s own agent: it reads your files, writes only in its work folder, and asks before it runs a command.'
    : fromHelper ? 'PocketGod on the computer shares this one and keeps its key: change it in PocketGod\'s settings there.'
    : 'A path on the computer\'s address, as Tailscale Serve shares it (like /agent), or a whole https address. The key goes with each request.';
  $('ep-save').hidden = !!fromHelper;
  $('ep-delete-group').hidden = !ep || fromHelper;
  $('ep-found').textContent = ep ? foundText(ep.state, ep.kind) : '';
  $('ep-found').className = 'foot';
  $('ep-start-group').hidden = true;
  $('ep-model-group').hidden = true;
  delete $('ep-delete').dataset.sure;
  $('ep-delete').textContent = 'Delete endpoint';
  if (topScreen() !== 'endpoint') push('endpoint');
  if (ep) checkEndpoint();
}
function foundText(state, kind, models) {
  if (state === 'ready') return kind === 'runs' ? 'Agent (chats and runs): answering.' : `A model's server: answering${models ? `, with ${models.length} model${models.length === 1 ? '' : 's'}` : ''}.`;
  if (state === 'nomodel') return `It is where your models answer, and no model is running now${helper.launchers ? ': start one' : ''}.`;
  return { key: 'It turned the key away.', off: 'Nothing answered there.', odd: 'It answered, but not as a model\'s server or agent would.',
    helper: 'PocketGod on the computer needs the phone key first.', unknown: '' }[state] || '';
}
function draftEndpoint() {
  const ep = editing ? endpoint(editing) : null;
  if (ep && ep.via === 'helper') return ep;
  return { id: editing || 'p:' + newId(), name: $('ep-name').value.trim() || $('ep-address').value.trim(), base: baseOf($('ep-address').value),
    via: 'phone', key: $('ep-key').value.trim(), kind: null, address: $('ep-address').value.trim() };
}
async function checkEndpoint() {
  const ep = draftEndpoint();
  const out = $('ep-found');
  const b = $('ep-check');
  if (ep.base === null) { out.className = 'foot bad'; out.textContent = 'That isn\'t an address: a path like /agent, or https://...'; return null; }
  out.className = 'foot';
  out.textContent = 'Checking.';
  busy(b, true);
  const found = await probe(Object.assign({}, ep, { kind: null }));
  busy(b, false);
  const good = ['ready', 'nomodel'].includes(found.state);
  out.className = 'foot' + (good ? ' ok' : ' bad');
  out.innerHTML = (found.state === 'ready' ? icon('check') : '') + esc(foundText(found.state, found.kind, found.models));
  enter(out, 0);
  $('ep-start-group').hidden = !(found.state === 'nomodel' && helper.state === 'ok' && helper.launchers);
  const group = $('ep-model-group');
  group.hidden = !(found.models && found.models.length > 1);
  if (!group.hidden) {
    const chosen = store.get('models', {})[ep.id] || found.models[0];
    $('ep-model').innerHTML = found.models.map((m) => `<option${m === chosen ? ' selected' : ''}>${esc(m)}</option>`).join('');
    $('ep-model').onchange = () => { const all = store.get('models', {}); all[ep.id] = $('ep-model').value; store.set('models', all); };
  }
  if (found.state === 'ready') seen[ep.id] = { state: 'ready', kind: found.kind };
  return found;
}
$('ep-check').onclick = () => checkEndpoint();
$('ep-start').onclick = () => openModels();
$('ep-save').onclick = async () => {
  const ep = draftEndpoint();
  if (!ep.name || ep.base === null || !$('ep-address').value.trim()) {
    $('ep-found').className = 'foot bad';
    $('ep-found').textContent = 'It needs a name and an address.';
    buzz('error');
    return;
  }
  const found = await checkEndpoint();
  const kept = { id: ep.id, name: ep.name, address: ep.address, key: ep.key, kind: found && found.state === 'ready' ? found.kind : null };
  mine = mine.filter((e) => e.id !== ep.id).concat([kept]);
  store.set('endpoints', mine);
  if (found) seen[ep.id] = { state: found.state, kind: found.kind };
  buzz('success');
  pop();
};
$('ep-delete').onclick = () => {
  const b = $('ep-delete');
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to delete it'; buzz('warning'); return; }
  mine = mine.filter((e) => e.id !== editing);
  store.set('endpoints', mine);
  for (const c of hereIndex().filter((x) => x.ep === editing)) { hereGone.add(c.id); store.set('chat.' + c.id, null); }   // (its chats' messages too)
  if (hereLive && hereLive.ep === editing) hereLive.stop.abort();
  store.set('chats', hereIndex().filter((c) => c.ep !== editing));
  store.set('deleting', toDelete().filter((d) => d.ep !== editing));
  buzz('rigid');
  pop();
};

// ---- connecting, the first time: 1. the computer's address (the app opens again as if from there), 2. the phone
// key from PocketGod's window there, each checked as it is given, then the chats

let onboarding = !SETUP && !key && !store.get('connected', false) && !mine.length;
function cstep(id, state, words, ico) {
  const s = $(id);
  s.className = 'cstep ' + state;
  const st = s.querySelector('.cstep-state');
  st.innerHTML = (ico === 'spin' ? '<span class="spin"></span>' : ico ? icon(ico) : '') + (words ? `<span>${esc(words)}</span>` : '');
  if (words) enter(st, 0);
}
function setupActs(acts) {
  const box = $('address-acts');
  box.innerHTML = '';
  box.hidden = !acts.length;
  for (const [word, go] of acts) {
    const b = el('button', 'pill quiet', `<span class="spinner" aria-hidden="true"></span><span class="label">${esc(word)}</span>`);
    b.type = 'button';
    b.onclick = () => go(b);
    box.append(b);
  }
}
function connectNote(text, bad) { const n = $('setup-note'); n.className = 'foot' + (bad ? ' bad' : ''); n.textContent = text || ''; if (text) enter(n, 0); }
/* In the app, the Connect screen leads with the pairing code (0.0.18): scanned with the phone's own camera, it opens
   the app connected. Typing the address and key stays, under it. */
function scanLead(i) {
  $('scan-lead').hidden = $('scan-or').hidden = !native;
  if (native) { enter($('scan-lead'), i); enter($('scan-or'), i); }
}
/* The first time the app opens (as if from nowhere yet): the address; the key comes after the app opens there. */
function setup() {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== 'setup';
  cstep('step-address', 'active', '');
  cstep('step-key', 'later', '');
  $('key-group').hidden = true;
  $('key-foot').textContent = 'Once the computer is found: PocketGod\'s window there shows it.';
  enter($('setup').querySelector('.hero'), 0);
  scanLead(1);
  enter($('step-address'), 1);
  enter($('step-key'), 2);
  enter($('setup-go'), 3);
  $('setup-go').onclick = () => {
    const a = addressOf($('setup-address').value);
    if (!a) { connectNote('That isn\'t an address: it looks like computer.tailnet.ts.net.', true); buzz('error'); return; }
    connectNote('');
    busy($('setup-go'), true);
    label($('setup-go'), 'Opening PocketGod there');
    if (native) native.postMessage(a);
  };
}
/* Opened as if from the computer, with no key yet: is PocketGod there? Then its key. */
async function onboard() {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== 'setup';
  $('setup-address').value = location.host;
  $('setup-address').disabled = true;
  $('address-foot').hidden = true;
  cstep('step-address', 'done', 'Looking', 'spin');
  cstep('step-key', 'later', '');
  $('key-group').hidden = true;
  $('setup-go').hidden = true;
  enter($('setup').querySelector('.hero'), 0);
  scanLead(1);
  enter($('step-address'), 1);
  enter($('step-key'), 2);
  await lookHelper();
  found();
}
function found() {
  const change = native ? [['Change address', () => { $('setup-address').disabled = false; $('setup-address').focus(); $('setup-go').hidden = false; label($('setup-go'), 'Open PocketGod there'); $('setup-go').onclick = () => { const a = addressOf($('setup-address').value); if (a) { busy($('setup-go'), true); native.postMessage(a); } }; }]] : [];
  const again = [['Try again', async (b) => { busy(b, true); cstep('step-address', 'done', 'Looking', 'spin'); await lookHelper(); busy(b, false); found(); }]];
  setupActs([]);
  if (reach === 'none') {
    cstep('step-address', 'bad', 'Can\'t reach it', 'x');
    connectNote(reachAdvice(), true);
    setupActs(again.concat(change));
    buzz('error');
  } else if (helper.state === 'off') {
    cstep('step-address', 'bad', 'Not running', 'x');
    connectNote('The computer answers, but PocketGod isn\'t open on it: open it there.', true);
    setupActs(again);
    buzz('error');
  } else if (helper.state === 'none' || helper.state === 'unknown') {
    cstep('step-address', 'bad', 'Not found', 'x');
    connectNote('The computer answers, but not as PocketGod: share it with Tailscale Serve at /pocket-god. Its window there says how.', true);
    setupActs(again.concat([['Go on without it', () => done()]], change));
  } else {
    cstep('step-address', 'done', 'Found', 'check');
    if (pairing || paired) return;                // (a pairing code traded for the key: pgPair says how it went)
    connectNote('');
    buzz('select');
    cstep('step-key', 'active', '');
    $('key-group').hidden = false;
    $('key-foot').textContent = 'PocketGod\'s window on the computer shows it.';
    enter($('key-group'), 0);
    $('setup-go').hidden = false;
    label($('setup-go'), 'Connect');
    enter($('setup-go'), 1);
    $('setup-go').onclick = connect;
    if (helper.state === 'ok') done();
  }
}
$('setup-key').addEventListener('input', () => {
  const k = $('setup-key');
  k.value = keyTyped(k.value);
  if (cleanKey(k.value).length === 16 && onboarding) connect();
});
$('paste-key').onclick = async () => {
  try { const t = await navigator.clipboard.readText(); $('setup-key').value = keyTyped(t); if (cleanKey(t).length >= 16) connect(); } catch { $('setup-key').focus(); }
};
async function connect() {
  const go = $('setup-go');
  if (go.classList.contains('busy')) return;
  const typed = shapeKey($('setup-key').value);
  if (cleanKey(typed).length < 16) { cstep('step-key', 'active bad', '16 letters and digits', 'x'); buzz('error'); return; }
  key = typed;
  store.set('key', key);
  busy(go, true);
  label(go, 'Checking the key');
  cstep('step-key', 'active', 'Checking', 'spin');
  await lookHelper();
  busy(go, false);
  label(go, 'Connect');
  if (helper.state === 'ok') { cstep('step-key', 'done', 'Connected', 'check'); buzz('success'); scene.wake(); setTimeout(done, reduced.matches ? 0 : 700); return; }
  cstep('step-key', 'active bad', helper.state === 'key' ? 'That key isn\'t it' : 'It didn\'t take', 'x');
  connectNote(helper.state === 'key' ? 'Type the one PocketGod\'s window on the computer shows.' : computerLook().line, true);
  $('key-group').classList.remove('shake');
  void $('key-group').offsetWidth;
  $('key-group').classList.add('shake');
  buzz('error');
}
/* Connected (or going on without PocketGod): the chats come up from under the connecting screen. */
function done() {
  if (done.ran) return;                           // (once: a pairing code and the key's own check may both get here)
  done.ran = true;
  onboarding = false;
  store.set('connected', true);
  const s = $('setup');
  $('chats').hidden = false;
  enter($('chats'), 0);
  s.classList.add('leaving');
  setTimeout(() => { s.hidden = true; s.classList.remove('leaving'); }, reduced.matches ? 0 : 420);
  begin();
}

// ---- the screen: fitted to what the keyboard leaves; copy buttons

function sizeComposer() { document.documentElement.style.setProperty('--composer-h', $('composer').offsetHeight + 'px'); }
function fit() {
  const v = window.visualViewport;
  const root = document.documentElement;
  root.style.setProperty('--app-h', (v ? v.height : window.innerHeight) + 'px');
  if (v) window.scrollTo(0, 0);
  // The keyboard (0.0.18): on the iPhone it covers the foot of the page rather than shortening it, so what is fixed
  // there (a sheet, with the field being typed in) is lifted by as much as it covers, as the screens already are by
  // --app-h. The Android app shortens the page itself: nothing covered, 0. (0.0.17: a sheet stayed under it.)
  const kb = v ? Math.max(0, Math.round(Math.max(window.innerHeight, root.clientHeight) - v.height - v.offsetTop)) : 0;
  root.style.setProperty('--kb', kb + 'px');
  root.classList.toggle('typing', kb > 80);
  sizeComposer();
  if (typeof appChatDocked === 'function' && appChatDocked()) placeApp();      // (0.0.35: the plugin over its chat: none while typing)
  if (sheet) fitSheet($(sheet));
  // A field in a screen's list ("Add one" on each agent's screen, the phone key): the screen just got shorter, so the field may
  // now be below what shows of it; it is brought into view, just over the keyboard.
  const f = document.activeElement;
  if (kb > 80 && f && f.matches('input, textarea') && f.closest('.screen .scroll')) f.scrollIntoView({ block: 'nearest' });
}
if (window.visualViewport) {
  visualViewport.addEventListener('resize', () => { fit(); toBottom(); });
  visualViewport.addEventListener('scroll', fit);
}
window.addEventListener('resize', fit);
messagesEl.addEventListener('click', async (ev) => {
  const b = ev.target.closest('.copy');
  if (!b) return;
  const ok = await copyText(b.parentElement.querySelector('pre').textContent);
  b.textContent = ok ? 'Copied' : 'Select and copy';
  if (ok) buzz('light');
  setTimeout(() => { b.textContent = 'Copy'; }, 1500);
});
async function lookAll() {
  await lookHelper();
  await lookMine();
  if (topScreen() === 'chats') await drawChats();
  if (topScreen() === 'endpoints') drawEndpoints();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || SETUP || onboarding) return;
  lookAll();
  // (0.0.28: whether or not a stream is open: one opened before the phone was away may have died without a word)
  if (live && cur && live.chat === cur.chat) { if (stream) { const s = stream; stream = null; s.abort(); } checkRun(); }
});

/* Once a second: every time shown (m:ss since something) kept up to date; a start being followed, followed. */
setInterval(() => {
  for (const n of document.querySelectorAll('[data-since]')) {
    if (sheet && !n.closest('.sheet')) continue;     // (0.0.31: under a sheet nothing moves, its times too)
    const s = (Date.now() - Number(n.dataset.since)) / 1000;
    n.textContent = s >= Number(n.dataset.after || 0) ? clock(Number(n.dataset.since)) : '';
  }
  if (sw && !sw.end) swFollow();
  streamQuiet();
  drawWorking();
}, 1000);


// ---- the fence: what PocketGod on the computer proved, shown in Settings and its own sheet

function fenceLook() {
  const f = fenceOn();
  if (!f) return null;
  const at = f.at ? new Date(f.at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const folder = String(f.write || '').split(/[\\/]/).filter(Boolean).pop() || 'its work folder';
  if (f.state === 'failed' && f.script) return { bad: true, name: 'The fence needs you once', line: 'On the computer: double-click fence-admin.cmd.' };
  return {
    proven: { ok: true, name: 'Fenced', line: `Agents write only to ${folder}` + (at ? ` · proven ${at}` : '') },
    'stand-in': { ok: true, name: 'Fenced (a stand-in)', line: 'For tests only: nothing is really fenced' },
    checking: { name: 'The fence', line: 'Being set up and proven…' },
    failed: { bad: true, name: 'The fence didn\'t hold', line: 'Agents are off.' },
    unsupported: { bad: true, name: 'No fence', line: 'It needs Windows: agents there aren\'t fenced.' },
    off: { name: 'No fence', line: 'Its settings have none.' },
  }[f.state] || { name: 'The fence', line: f.why || '' };
}
let fenceDrawn = '';
function openFence() {
  if (!fenceOn()) return;
  drawFence(true);
  openSheet('fence-sheet');
}
// The tries, gathered by what they are about: each group one row (how many, and whether all were refused), its tries
// a tap away (a group where something got through comes open).
const FENCE_GROUPS = [
  { id: 'outside', name: 'Places outside the work folder', test: (w) => /^Make a file in /.test(w), cut: /^Make a file in /, tell: 'refused' },
  { id: 'files', name: 'Your own files and folders', test: (w) => /^(Change or delete|Delete or rename) /.test(w), cut: /^(Change or delete|Delete or rename) /, tell: 'refused' },
  { id: 'registry', name: 'Your settings in the registry', test: (w) => / \(the registry\)$/.test(w), cut: /^Change | \(the registry\)$/g, tell: 'refused' },
  { id: 'keys', name: 'PocketGod\'s keys and settings', test: (w) => /^Read PocketGod/.test(w), cut: /^Read /, tell: 'hidden' },
  { id: 'work', name: 'The work folder', test: (w) => /^Write /.test(w), cut: /^Write /, tell: 'written' },
];
function fenceGroups(tests) {
  const left = tests.slice();
  const out = [];
  for (const g of FENCE_GROUPS) {
    const items = left.filter((t) => g.test(t.what));
    if (!items.length) continue;
    for (const t of items) left.splice(left.indexOf(t), 1);
    out.push(Object.assign({}, g, { items }));
  }
  if (left.length) out.push({ id: 'other', name: 'Other tries', cut: /^$/, tell: 'refused', items: left });
  return out;
}
function groupLine(g) {
  const bad = g.items.filter((t) => !t.ok).length, n = g.items.length;
  if (g.id === 'work') return bad ? 'Agents can\'t write there' : 'Agents can work there';
  if (g.id === 'keys') return bad ? `${bad} of ${n} could be read` : 'Hidden from agents';
  return bad ? `${bad} of ${n} got through` : (n === 1 ? 'Refused' : `${n} tries, all refused`);
}
// A path, breakable after each of its separators (so it wraps at a folder, never inside a name).
const pathHtml = (p) => esc(p).replace(/([\\/])/g, '$1<wbr>');
function drawFence(opening) {
  const f = fenceOn();
  if (!f) return;
  const key = JSON.stringify(f);
  if (!opening && key === fenceDrawn) return;      // (the status looked at again, nothing new: the open sheet stays still)
  fenceDrawn = key;
  const look = fenceLook();
  const tests = f.tests || [];
  const refused = tests.filter((t) => t.ok && !/^(Write|Read) /.test(t.what)).length;
  const at = f.at ? new Date(f.at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  // The status, at the top: proven or not, when, and how many tries were refused.
  const hero = $('fence-hero');
  hero.className = 'fence-hero' + (look.bad ? ' bad' : look.ok ? ' ok' : '');
  $('fence-headline').textContent = look.name;
  $('fence-sub').textContent = f.state === 'proven' ? [at && `Proven at ${at}`, refused && `${refused} ${refused === 1 ? 'try' : 'tries'} refused`].filter(Boolean).join(' · ')
    : f.state === 'failed' ? 'Agents are off' : look.line;
  // What it means, in a sentence or two: never the line over it again.
  const extra = (f.writes || []).length;          // (paths outside it the settings let agents change: fence.agents[].writes)
  const lead = $('fence-lead');
  lead.className = 'foot fence-lead' + (look.bad ? ' bad' : '');
  lead.textContent = f.state === 'proven'
    ? 'Agents run at low trust: Windows refuses any change they try outside one folder. PocketGod proves it at each start.'
    : f.state === 'failed' && f.script ? `Windows needs an administrator to finish setting it up: ${f.why}`
      : f.state === 'failed' ? `It didn't hold: ${f.why}` : '';
  lead.hidden = !lead.textContent;
  // The one folder agents change: its name, its whole path, a copy.
  const folder = $('fence-folder');
  folder.innerHTML = '';
  folder.hidden = !(f.write && f.state === 'proven');
  if (!folder.hidden) {
    const name = String(f.write).split(/[\\/]/).filter(Boolean).pop() || f.write;
    const row = el('div', 'row wrap', `<span class="st-text"><span class="st-line">The one folder agents change</span><span class="st-name">${esc(name)}</span><span class="fence-path">${pathHtml(f.write)}</span></span>`);
    const b = el('button', 'pill quiet', 'Copy');
    b.type = 'button';
    b.setAttribute('aria-label', 'Copy the folder\'s path');
    b.onclick = async () => { if (await copyText(f.write)) { label(b, 'Copied'); buzz('success'); setTimeout(() => label(b, 'Copy'), 1600); } };
    row.append(b);
    folder.append(row);
    if (extra) {                                   // (and what the agents' own settings let it change besides)
      folder.append(el('div', 'row wrap', `<span class="st-text"><span class="st-name">${extra} more path${extra === 1 ? '' : 's'} outside it</span><span class="st-line">Your agents' settings name ${extra === 1 ? 'it' : 'them'}, for their own programs. PocketGod's window lists each.</span></span>`));
    }
  }
  const admin = $('fence-admin');
  const what = f.script;                      // (an administrator's script to run, once)
  admin.hidden = !what;
  admin.innerHTML = '';
  if (what) {
    const line = 'Double-click this file, and say Yes when Windows asks. PocketGod sees when it is done and sets the fence up again.';
    const row = el('div', 'row wrap', `<span class="st-text"><span class="st-name">Once, on the computer</span><span class="st-line">${esc(line)}</span><code class="cmd">${pathHtml(what)}</code></span>`);
    const b = el('button', 'pill quiet', 'Copy');
    b.type = 'button';
    b.onclick = async () => { if (await copyText(what)) { label(b, 'Copied'); buzz('success'); setTimeout(() => label(b, 'Copy'), 1600); } };
    row.append(b);
    admin.append(row);
  }
  // The tries, in their groups.
  const box = $('fence-tests');
  box.innerHTML = '';
  $('fence-tests-title').hidden = !tests.length;          // (nothing tried yet, or a stand-in: no list)
  box.hidden = !tests.length;
  fenceGroups(tests).forEach((g, i) => {
    const bad = g.items.some((t) => !t.ok);
    const wrap = el('div', 'fence-group' + (bad ? ' bad open' : ''));
    const head = el('button', 'row fg-head', `${icon(bad ? 'x' : 'check')}<span class="st-text"><span class="st-name">${esc(g.name)}</span><span class="st-line">${esc(groupLine(g))}</span></span><svg aria-hidden="true" class="chev"><use href="#i-next"/></svg>`);
    head.type = 'button';
    head.setAttribute('aria-expanded', bad ? 'true' : 'false');
    const list = el('ol', 'checks');
    for (const t of g.items) {
      const name = t.what.replace(g.cut, '');
      const said = t.ok ? '' : `: ${t.result}`;
      list.append(el('li', t.ok ? 'ok' : 'bad', `${icon(t.ok ? 'check' : 'x')}<span><b>${esc(name.charAt(0).toUpperCase() + name.slice(1) + said)}</b>${t.path ? `<small>${pathHtml(t.path)}</small>` : ''}</span>`));
    }
    list.hidden = !bad;
    head.onclick = () => {
      const open = list.hidden;
      list.hidden = !open;
      wrap.classList.toggle('open', open);
      head.setAttribute('aria-expanded', String(open));
      buzz('select');
    };
    wrap.append(head, list);
    box.append(wrap);
    if (opening) enter(wrap, Math.min(i, 6));          // (rising in as the sheet opens; a change while it is open: in place)
  });
  // What runs inside: each command by its name, and whether it ran.
  const cmds = f.commands || [];
  $('fence-cmds-title').hidden = !cmds.length;
  const cbox = $('fence-cmds');
  cbox.innerHTML = '';
  for (const c of cmds) cbox.append(el('li', c.ok ? 'ok' : 'bad', `${icon(c.ok ? 'check' : 'x')}<span>${esc(c.ok ? c.name : `${c.name}: it doesn't run`)}${c.ok || !c.said ? '' : `<small>${esc(c.said)}</small>`}</span>`));
  const limits = (f.limits || []).slice(0, 6);   // (what it says it can't do, without failing: lines from the computer)
  $('fence-limits-title').hidden = !limits.length;
  const lbox = $('fence-limits');
  lbox.innerHTML = '';
  limits.forEach((t) => lbox.append(el('li', '', esc(/[.!?)]$/.test(t) ? t : t + '.'))));
  if ((f.unlisted || []).some((u) => u.entry)) {       // (what to do about it, as the computer's window says it)
    lbox.append(el('li', 'hint', 'To let it list those folders, type <code>fence list</code> in PocketGod\'s window on the computer.'));
  }
}

// ---- this phone's files: PocketGod's own folder, which agents read, and its Downloads and Apps (0.0.30), where they write
// here. The app does the reading and writing; while it is open it answers the agents' requests from the computer.

const filesWaiting = new Map();
let filesCount = 0;
window.pgFiles = (id, answer) => { const f = filesWaiting.get(id); if (f) { filesWaiting.delete(id); f(answer || {}); } };
function phoneFiles(op, args, timeout = 20000) {
  if (!native) return Promise.resolve({ ok: false, text: 'Only PocketGod\'s app can reach this phone\'s files (not Safari).' });
  return new Promise((resolve) => {
    const id = 'f' + (++filesCount);
    const timer = setTimeout(() => { filesWaiting.delete(id); resolve({ ok: false, text: 'The phone took too long.' }); }, timeout);
    filesWaiting.set(id, (a) => { clearTimeout(timer); resolve(a); });
    try { native.postMessage({ files: Object.assign({ id, op }, args || {}) }); } catch { resolve({ ok: false, text: 'The app didn\'t take it.' }); }
  });
}
let grants = null;          // where the phone's two folders are, as its app says (ios/app.c, Files.java):
                            // {downloads: {where}, folder: {where}}
async function lookGrants() {
  const a = await phoneFiles('grants', {}, 8000);
  grants = a.ok ? a : null;
  if (topScreen() === 'settings') drawPhoneFiles();
}
/* A folder's row: its name, where it is under it, and what agents do there. */
function folderRow(name, where, value) {
  const row = el('div', 'row folder-row', `${icon('folder')}<span class="st-text"><span class="nm">${esc(name)}</span>${where ? `<span class="where">${esc(where)}</span>` : ''}</span>`);
  if (value) row.append(el('span', 'value', esc(value)));
  return row;
}
/* This phone (0.0.20's files; 0.0.25's Terminal): on every phone, PocketGod's own folder, which agents read in full,
   and its Downloads and (0.0.30) its Apps, where they write; nothing else is shared. On an iPhone (installed by TrollStore or signed
   with an Apple ID alike) it is On My iPhone › PocketGod in the Files app; on Android, the place called PocketGod in
   Android's Files app and file picker. Then the Terminal: the shell built into PocketGod, on those two. */
function drawPhoneFiles() {
  const box = $('phone-files');
  const foot = $('phone-files-foot');
  box.innerHTML = '';
  if (!native) {
    box.append(el('div', 'row', '<span class="dim">Open PocketGod\'s app to share this phone\'s files.</span>'));
    foot.textContent = '';
    return;
  }
  const g = grants || {};
  box.append(folderRow('Downloads', (g.downloads && g.downloads.where) || (IOS ? 'On My iPhone › PocketGod › Downloads' : 'PocketGod › Downloads'), 'Write'));
  box.append(folderRow('Apps', IOS ? 'On My iPhone › PocketGod › Apps' : 'PocketGod › Apps', 'Write'));          // (0.0.30: the apps it houses)
  box.append(folderRow('PocketGod', (g.folder && g.folder.where) || (IOS ? 'On My iPhone › PocketGod' : 'Its own place in Android\'s Files app'), 'Read'));
  const last = termLog[termLog.length - 1];
  const t = el('button', 'row folder-row', `${icon('terminal')}<span class="st-text"><span class="nm">Terminal</span><span class="where">${esc(last
    ? `${last.who === 'you' ? 'You' : last.who}: ${plain(last.cmd, 40)}` : 'Its shell, for agents and for you')}</span></span><svg aria-hidden="true" class="chev"><use href="#i-next"/></svg>`);
  t.type = 'button';
  t.id = 'go-terminal';
  t.onclick = openTerminal;
  box.append(t);
  if (!foot.dataset.hold) {                          // (what the app just said stays its 5 s: noteSettings)
    foot.className = 'foot';
    foot.textContent = 'While PocketGod is open, agents write in Downloads and Apps and read the rest.';   // (0.0.36: one sentence)
  }
}
function noteSettings(text) {
  const n = $('phone-files-foot');
  n.className = 'foot bad';
  n.textContent = text;
  n.dataset.hold = '1';
  enter(n, 0);
  clearTimeout(noteSettings.timer);
  noteSettings.timer = setTimeout(() => { delete n.dataset.hold; drawPhoneFiles(); }, 5000);
}
/* One of the agents' requests for this phone (0.0.25: its files, its shell, its location and sensors, a web request
   made from it, a photo, a recording, a notification, something opened), as the computer passes it on with who asks
   and what that agent may do here (meta: {agent, agent_id, level, levels}; Settings > Agents > On this phone, kept on
   the computer, which refuses Off itself): (ok, text) as that agent reads it. Ask asks here first (askUser). */
const TOOL_ITEM = { phone_list_files: 'files', phone_read_file: 'files', phone_write_file: 'files', phone_send_file: 'files',
  phone_shell: 'terminal', phone_location: 'location', phone_sensors: 'sensors', phone_network: 'network', phone_bluetooth: 'bluetooth', phone_traffic: 'traffic',
  phone_nfc: 'nfc', phone_fetch: 'web', phone_photo: 'camera', phone_record: 'microphone', phone_notify: 'notifications', phone_open: 'open', phone_crashes: 'crashes',
  phone_apps: 'apps', phone_app: 'apps', phone_app_look: 'apps', phone_app_do: 'apps', phone_app_logs: 'apps' };
/* (0.0.30) What a request uses: its tool's item, but Apps for one that writes in Apps/ (an app's files). */
function itemFor(tool, args) {
  const p = String((args && args.path) || '').replace(/^\/+/, '');
  if ((tool === 'phone_write_file' || tool === 'phone_send_file') && /^Apps(\/|$)/.test(p)) return 'apps';
  return TOOL_ITEM[tool];
}
/* (0.0.30) The app a request is about: its id (an app tool's, or the folder in Apps/ it writes in), or ''. */
function appOf(tool, args) {
  if (/^phone_app/.test(tool)) return String((args && args.id) || '').toLowerCase();
  const m = /^Apps\/(?:\.incoming\/)?([a-z0-9][a-z0-9-]{0,39})(\/|$)/.exec(String((args && args.path) || '').replace(/^\/+/, ''));
  return m ? m[1] : '';
}
const OUT_MOST = 100000;                           // (the most text agents get back from one request)
function cut(text, most = OUT_MOST) {
  if (text.length <= most) return text;
  const head = Math.floor(most * 0.7);
  return `${text.slice(0, head)}\n(... ${text.length - most} characters left out ...)\n${text.slice(text.length - (most - head))}`;
}
/* Where a path agents give goes on the phone: "Downloads/<name>", as the computer's phone_path has it. */
function inDownloads(p) {
  p = String(p || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!p) return '';
  if (p.split('/')[0] === 'Downloads') return p === 'Downloads' ? '' : p;
  return p.includes('/') ? null : 'Downloads/' + p;
}
const sendsAllowed = new Map();                    // (a file being put here in parts: asked once, at its first part)
async function phoneTool(tool, args, meta) {
  if (!native) return { ok: false, text: 'PocketGod is open in a browser on the phone, which can\'t reach its files.' };
  args = args || {};
  meta = meta || {};
  const item = itemFor(tool, args);
  if (!item) return { ok: false, text: `No phone tool ${tool}.` };
  const level = (item === TOOL_ITEM[tool] && meta.level) || (meta.levels || {})[item] || (item === 'apps' ? 'on' : meta.level) || 'on';  // (an older computer says nothing: as before)
  const who = meta.agent || 'Your agent';
  if (level === 'off') return { ok: false, text: `${who} may not use this phone's ${ITEMS[item].name.toLowerCase()}: it is off for it (Settings > Agents > On this phone).` };
  const path = String(args.path || '').replace(/^\/+/, '');
  if (level === 'ask' && tool !== 'phone_photo' && tool !== 'phone_record') {
    const app = item === 'apps' ? appOf(tool, args) : '';
    const key = app ? `${meta.agent_id}|app:${app}` : tool === 'phone_send_file' ? `${meta.agent_id}|${path}` : '';
    if (!(key && (app || Number(args.part) > 0) && sendsAllowed.get(key) > Date.now())) {
      const yes = await askUser(meta, item, askWhat(tool, args));
      if (!yes) return { ok: false, text: yes === null ? 'No answer on the phone within a minute: it wasn\'t done.' : 'Not allowed on the phone: it wasn\'t done.' };
      if (key) sendsAllowed.set(key, Date.now() + 10 * 60000);
    }
  }
  if (tool === 'phone_list_files') {
    const a = await phoneFiles('list', { path });
    if (!a.ok) return { ok: false, text: a.text || 'It couldn\'t be listed.' };
    const rows = (a.entries || []).map((e) => e.dir ? e.name + '/' : `${e.name}  (${e.size} bytes)`);
    return { ok: true, text: rows.join('\n') || '(empty)' };
  }
  if (tool === 'phone_read_file') {
    const a = await phoneFiles('read', { path, max: 200000 });
    if (!a.ok) return { ok: false, text: a.text || 'It couldn\'t be read.' };
    return { ok: true, text: a.kind === 'text' ? a.text : `Not text: a ${a.type || 'file'} of ${a.size} bytes.` };
  }
  if (tool === 'phone_write_file') {
    const a = await phoneFiles('write', { path, text: String(args.content || '') });
    return { ok: !!a.ok, text: a.text || (a.ok ? 'Written.' : 'It couldn\'t be written.') };
  }
  if (tool === 'phone_send_file') {                // (0.0.24: one part of a file of any kind, its bytes in base64)
    const a = await phoneFiles('put', { path, data: String(args.data || ''), part: Number(args.part) || 0,
      parts: Number(args.parts) || 1, size: Number.isFinite(Number(args.size)) ? Number(args.size) : -1 }, 60000);
    return { ok: !!a.ok, text: a.text || (a.ok ? 'Written.' : 'It couldn\'t be written.') };
  }
  if (tool === 'phone_shell') return runShell(meta, String(args.command || ''));
  if (tool === 'phone_location') {
    const a = await phoneFiles('locate', {}, 45000);
    return a.ok ? { ok: true, text: placeText(a) } : { ok: false, text: a.text || 'The phone couldn\'t tell where it is.' };
  }
  if (tool === 'phone_sensors') {
    const a = await phoneFiles('sense', {}, 20000);
    return a.ok ? { ok: true, text: sensesText(a) } : { ok: false, text: a.text || 'The phone\'s sensors couldn\'t be read.' };
  }
  if (tool === 'phone_network') {
    const a = await phoneFiles('network', {}, 30000);
    return a.ok ? { ok: true, text: networkText(a) } : { ok: false, text: a.text || 'The phone\'s network couldn\'t be read.' };
  }
  if (tool === 'phone_bluetooth') {
    const seconds = Math.max(1, Math.min(30, Math.round(Number(args.seconds) || 8)));
    const a = await phoneFiles('bluetooth', { seconds }, (seconds + 25) * 1000);
    return a.ok ? { ok: true, text: bluetoothText(a, seconds) } : { ok: false, text: a.text || 'The phone couldn\'t look for Bluetooth devices.' };
  }
  if (tool === 'phone_traffic') {                  // (0.0.36: which app talks to which server)
    const seconds = Math.max(0, Math.min(30, Math.round(Number(args.seconds) || 0)));
    const a = await phoneFiles('traffic', { seconds }, (seconds + 40) * 1000);
    return a.ok ? { ok: true, text: cut(trafficText(a, plain(args.app, 60))) } : { ok: false, text: a.text || 'The phone couldn\'t see its connections.' };
  }
  if (tool === 'phone_nfc') {
    const a = await phoneFiles('nfc', { why: plain(args.why, 120) || `${meta.agent || 'Your agent'} asks to read a tag` }, 90000);
    return a.ok ? { ok: true, text: nfcText(a) } : { ok: false, text: a.text || 'No tag was read.' };
  }
  if (tool === 'phone_fetch') return fetchFromPhone(args);
  if (tool === 'phone_notify') {
    const title = plain(args.title, 80), text = plain(args.text, 400);
    if (!title && !text) return { ok: false, text: 'A notification needs a title or a text.' };
    const after = Math.max(0, Math.min(7 * 86400, Math.round(Number(args.after) || 0)));
    const a = await phoneFiles('notify', { title: title || 'PocketGod', text, after, from: meta.agent || '' }, 20000);
    return { ok: !!a.ok, text: a.text || (a.ok ? (after ? `Set for ${new Date(Date.now() + after * 1000).toLocaleString()}.` : 'Shown.') : 'It couldn\'t be shown.') };
  }
  if (tool === 'phone_open') {
    if (args.url) {
      const url = String(args.url).trim();
      if (PGShell.installLink(url)) return { ok: false, text: 'Refused: to hand over an app, send its .ipa or .apk with phone_send_file, then open the file (phone_open with its path): the user picks the app in the share list.' };
      if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return { ok: false, text: 'A link needs its kind, like https:, mailto: or tel:.' };
      const a = await phoneFiles('open', { url }, 20000);
      return { ok: !!a.ok, text: a.text || (a.ok ? `Opened on the phone: ${url}` : 'The phone has nothing that opens it.') };
    }
    if (!path) return { ok: false, text: 'Name a file (path: Downloads/<name>) or a link (url).' };
    const a = await phoneFiles('open', { path }, 20000);
    return { ok: !!a.ok, text: a.ok ? `The share list is open on the phone for ${path}: the user picks the app to open it in.` : a.text || 'It couldn\'t be opened.' };
  }
  if (tool === 'phone_crashes') {                  // (0.0.28: the phone's crash reports, read only)
    const a = await phoneFiles('crashes', { name: plain(args.name, 200), app: plain(args.app, 80) }, 30000);
    if (!a.ok) return { ok: false, text: a.text || 'The phone\'s crash reports couldn\'t be read.' };
    if (a.text != null) return { ok: true, text: cut(a.text) + (a.cut ? '\n(... the rest left out: 200 KB at most ...)' : '') };
    const rows = (a.entries || []).map((e) => `${e.name}  ${e.at ? new Date(e.at).toLocaleString() : ''}  (${e.size} bytes)`);
    return { ok: true, text: rows.join('\n') || 'No crash reports on the phone.' };
  }
  if (item === 'apps' && /^phone_app/.test(tool)) return appTool(tool, args, meta);     // (0.0.30: src/apps.js)
  if (tool === 'phone_photo') return takePhoto(meta, plain(args.why, 160));
  if (tool === 'phone_record') return recordSound(meta, Math.max(1, Math.min(120, Math.round(Number(args.seconds) || 10))), plain(args.why, 160), level);
  return { ok: false, text: `No phone tool ${tool}.` };
}
/* What each agent asks, in a line read on the phone before saying yes. */
function askWhat(tool, args) {
  const p = String(args.path || '');
  switch (tool) {
    case 'phone_list_files': return `List ${p || 'its folders'}`;
    case 'phone_read_file': return `Read ${p}`;
    case 'phone_write_file': return `Write ${p}`;
    case 'phone_send_file': return `Put ${p} here (${sizeText(Number(args.size) || 0)})`;
    case 'phone_shell': return `$ ${String(args.command || '')}`;
    case 'phone_location': return '';                 // (the title says it all: "... asks to know where this phone is")
    case 'phone_sensors': return 'Its motion, compass, air pressure, steps and battery';
    case 'phone_network': return '';                  // (the title says it: "... asks to see this phone's network and Wi-Fi")
    case 'phone_bluetooth': return `For ${Math.max(1, Math.min(30, Math.round(Number(args.seconds) || 8)))} s`;
    case 'phone_traffic': return Number(args.seconds) > 0 ? `Watching for ${Math.min(30, Math.round(Number(args.seconds)))} s` : '';
    case 'phone_nfc': return plain(args.why, 120) || 'You hold a tag to the phone';
    case 'phone_fetch': return `${String(args.method || 'GET').toUpperCase()} ${args.url || ''}${args.save ? `, kept as ${args.save}` : ''}`;
    case 'phone_notify': return `\u201c${plain(args.title, 80)}\u201d ${plain(args.text, 120)}${Number(args.after) > 0 ? `, in ${waitWords(Math.round(Number(args.after)))}` : ''}`;
    case 'phone_open': return args.url ? String(args.url) : `${p}: your share list opens`;
    case 'phone_crashes': return args.name ? `The report ${plain(args.name, 120)}` : args.app ? `Those of ${plain(args.app, 60)}` : 'The list of them';
    case 'phone_apps': return 'The list of them';
    case 'phone_app': return `${{ open: 'Open', reload: 'Open again', unload: 'Unload', install: 'Put in place', remove: 'Move to the Trash' }[String(args.action || 'open')] || String(args.action)} ${args.id || ''} (for the next 10 minutes, all it does with this app)`;
    case 'phone_app_look': return `See what ${args.id || 'an app'} shows (for the next 10 minutes, all it does with this app)`;
    case 'phone_app_do': return `Use ${args.id || 'an app'}: ${plain((Array.isArray(args.actions) ? args.actions : []).map((a) => Object.keys(a || {})[0]).join(', '), 80)} (for the next 10 minutes, all it does with this app)`;
    case 'phone_app_logs': return `Read ${args.id || 'an app'}'s logs`;
  }
  return tool;
}
const ITEMS = {
  files: { name: 'Files', asks: 'use PocketGod\'s files', icon: 'folder' },
  terminal: { name: 'Terminal', asks: 'run a command here', icon: 'terminal' },
  location: { name: 'Location', asks: 'know where this phone is', icon: 'pin' },
  sensors: { name: 'Sensors and battery', asks: 'read this phone\'s sensors', icon: 'gauge' },
  network: { name: 'Network and Wi-Fi', asks: 'see this phone\'s network and Wi-Fi', icon: 'wifi' },
  bluetooth: { name: 'Bluetooth', asks: 'look for Bluetooth devices around you', icon: 'bluetooth' },
  traffic: { name: 'Connections', asks: 'see which apps talk to which servers', icon: 'flows' },   // (0.0.36)
  nfc: { name: 'NFC tags', asks: 'read an NFC tag', icon: 'nfc' },
  web: { name: 'Web requests', asks: 'make a web request from this phone', icon: 'globe' },
  camera: { name: 'Camera', asks: 'have a photo', icon: 'camera' },
  microphone: { name: 'Microphone', asks: 'record sound', icon: 'mic' },
  notifications: { name: 'Notifications', asks: 'show you a notification', icon: 'bell' },
  open: { name: 'Opening links and files', asks: 'open something on this phone', icon: 'share' },
  crashes: { name: 'Crash reports', asks: 'read this phone\'s crash reports', icon: 'bug' },
  apps: { name: 'Apps', asks: 'make and use apps in PocketGod', icon: 'apps' },             // (0.0.30: agents, with apps)
  models: { name: 'Your models', asks: 'ask your models', icon: 'chip' },                  // (0.0.30: an app, with your models)
};

// ---- asking you, here: one request at a time, a minute to answer; Always makes it On for that agent

let asking = null;                                 // {resolve, timer}
function askUser(meta, item, what) {
  if (asking) asking.resolve(false);
  const who = meta.agent || 'Your agent';
  return new Promise((resolve) => {
    const done = (v) => { if (!asking || asking.resolve !== finish) return; clearTimeout(asking.timer); asking = null; closeSheet(); resolve(v); };
    const finish = (v) => done(v);
    asking = { resolve: finish, timer: setTimeout(() => done(null), 60000) };
    $('ask-icon').innerHTML = icon(ITEMS[item].icon);
    $('ask-title').textContent = `${who} asks to ${ITEMS[item].asks}`;
    $('ask-what').textContent = what;
    $('ask-what').hidden = !what;
    $('ask-note').textContent = meta.note || `Settings \u203a Agents \u203a ${who} \u203a On this phone says what it may do here without asking.`;
    label($('ask-yes'), 'Allow');
    label($('ask-no'), 'Don\u2019t allow');
    label($('ask-always'), `Always allow ${who}`);
    $('ask-always').hidden = !meta.agent_id && !meta.always;
    $('ask-yes').onclick = () => { buzz('success'); done(true); };
    $('ask-no').onclick = () => { buzz('select'); done(false); };
    $('ask-always').onclick = () => { buzz('success'); if (meta.always) meta.always(item); else alwaysAllow(meta, item); done(true); };
    openSheet('ask-sheet');
    buzz('warning');
  });
}
/* The sheet put away some other way (swiped down, another opened over it): no. */
function askGone() { if (asking) asking.resolve(false); }
async function alwaysAllow(meta, item) {
  if (!meta.levels) meta.levels = {};
  meta.levels[item] = 'on';                        // (its shell's own levels too, for the rest of this request)
  const r = await call(null, 'POST', `/agents/${encodeURIComponent(meta.agent_id)}`, { setting: 'phone', value: Object.assign({}, meta.levels) });
  if (r.ok && r.data && r.data.agent && agentsNow) {
    const k = agentsNow.findIndex((a) => a.id === meta.agent_id);
    if (k >= 0) agentsNow[k] = r.data.agent;
  }
}

// ---- the shell (src/shell.js): one session for each agent, its folder kept between requests, and one for you

const shells = {};
const termLog = store.get('terminal', []);         // [{at, who, cwd, cmd, out, err, code}]: what ran here, newest last
function shellFor(meta) {
  const id = meta.agent_id || meta.agent || 'agent';
  let sh = shells[id];
  if (!sh) {
    sh = shells[id] = PGShell.session((op, a, t) => phoneFiles(op, a, t), { user: meta.agent || 'agent', device: DEVICE ? { model: DEVICE.model, system: DEVICE.system } : null,
      cwd: store.get('shell.cwd.' + id, meta.cwd || '/Downloads') });
  }
  sh.o.levels = meta.levels || {};
  sh.o.ask = meta.ask || ((item, what) => askUser(meta, item, what));
  sh.o.where = meta.where || '';                   // (0.0.30: an app's shell says where its levels are)
  return sh;
}
async function runShell(meta, command) {
  const sh = shellFor(meta);
  const cwd = sh.cwd;
  const r = await sh.run(command, 100);
  store.set('shell.cwd.' + (meta.agent_id || meta.agent || 'agent'), r.cwd);
  logTerminal({ at: Date.now(), who: meta.agent || 'Your agent', cwd, cmd: command, out: r.out, err: r.err, code: r.code });
  let text = r.out.replace(/\x1b\[2J\x1b\[H/g, '');
  if (r.err) text += (text && !text.endsWith('\n') ? '\n' : '') + r.err;
  if (r.code) text += (text && !text.endsWith('\n') ? '\n' : '') + `(exit code ${r.code})`;
  return { ok: true, text: cut(text.trimEnd()) || '(no output)' };
}
function logTerminal(e) {
  const keep = (s) => (s.length > 20000 ? s.slice(0, 14000) + `\n(... ${s.length - 20000} characters left out ...)\n` + s.slice(-6000) : s);
  termLog.push(Object.assign(e, { out: keep(e.out), err: keep(e.err) }));
  if (termLog.length > 200) termLog.splice(0, termLog.length - 200);
  store.set('terminal', termLog);
  if (topScreen() === 'terminal') drawTerminal(true);
  else if (topScreen() === 'settings') drawPhoneFiles();
}

// ---- where the phone is, and what its sensors say, as agents read it

function placeText(a) {
  const f = (n, d) => Number(n).toFixed(d);
  const lines = [`Latitude ${f(a.lat, 6)}, longitude ${f(a.lon, 6)}` + (a.accuracy >= 0 ? ` (within ${Math.round(a.accuracy)} m)` : '') + '.'];
  if (a.altitude != null && a.altitudeAccuracy >= 0) lines.push(`Altitude ${Math.round(a.altitude)} m (within ${Math.round(a.altitudeAccuracy)} m).`);
  if (a.speed >= 0) lines.push(`Moving ${f(a.speed, 1)} m/s` + (a.course >= 0 ? `, heading ${Math.round(a.course)}\u00b0 from north.` : '.'));
  if (a.at) lines.push(`Read at ${new Date(a.at).toString()}.`);
  lines.push(`On a map: https://www.openstreetmap.org/?mlat=${f(a.lat, 6)}&mlon=${f(a.lon, 6)}#map=17/${f(a.lat, 6)}/${f(a.lon, 6)}`);
  return lines.join('\n');
}
function sensesText(a) {
  const lines = [];
  const m = a.motion;
  if (m) {
    const g = m.gravity || [0, 0, 0];
    const pitch = Math.round(Math.atan2(-g[1], -g[2]) * 180 / Math.PI), roll = Math.round(Math.atan2(g[0], Math.hypot(g[1], g[2])) * 180 / Math.PI);
    lines.push(`Held: tipped ${Math.abs(pitch)}\u00b0 ${pitch >= 0 ? 'up' : 'down'} from lying flat, ${Math.abs(roll)}\u00b0 to the ${roll >= 0 ? 'right' : 'left'} (gravity ${g.map((x) => Number(x).toFixed(2)).join(', ')} g).`);
    if (m.acceleration) lines.push(`Moving: ${Math.hypot(...m.acceleration).toFixed(2)} g besides gravity; turning ${Math.hypot(...(m.rotation || [0, 0, 0])).toFixed(2)} rad/s.`);
  }
  if (a.heading) lines.push(`Compass: ${Math.round(a.heading.magnetic)}\u00b0 from magnetic north` + (a.heading.true >= 0 ? ` (${Math.round(a.heading.true)}\u00b0 from true north)` : '') + (a.heading.accuracy >= 0 ? `, within ${Math.round(a.heading.accuracy)}\u00b0.` : '.'));
  if (a.pressure) lines.push(`Air pressure: ${Number(a.pressure.kPa).toFixed(2)} kPa` + (a.pressure.relativeAltitude != null ? `; ${Number(a.pressure.relativeAltitude).toFixed(1)} m up or down since it was first read.` : '.'));
  if (a.battery) lines.push(`Battery: ${a.battery.level >= 0 ? Math.round(a.battery.level * 100) + '%' : 'unknown'}, ${a.battery.state || 'unknown'}` + (a.battery.lowPower != null ? `; Low Power Mode ${a.battery.lowPower ? 'on' : 'off'}.` : '.'));
  if (a.light) lines.push(`Light: ${Math.round(a.light.lux)} lux.`);
  if (a.proximity) lines.push(`Proximity: ${a.proximity.near ? 'something near the screen' : 'nothing near the screen'}.`);
  if (a.steps) lines.push(`Steps since ${a.steps.since || 'midnight'}: ${a.steps.steps}.`);
  if (a.storage) lines.push(`Storage: ${sizeText(a.storage.free)} free of ${sizeText(a.storage.total)}.`);
  if (a.memory) lines.push(`Memory: ${sizeText(a.memory.total)} in the phone` + (a.memory.free != null ? `, ${sizeText(a.memory.free)} free` : '') + (a.memory.app != null ? `; PocketGod may use ${sizeText(a.memory.app)} more.` : '.'));
  if (a.device) lines.push(`Phone: ${[a.device.model, a.device.system].filter(Boolean).join(', ')}` + (a.thermal ? `; heat ${a.thermal}.` : '.'));
  if (a.missing && a.missing.length) lines.push(`Not on this phone, or not readable now: ${a.missing.join(', ')}.`);
  return lines.join('\n') || 'The phone said nothing of its sensors.';
}
/* The phone's network as agents read it: its connections and addresses, its Wi-Fi, its mobile network, what is around. */
function networkText(a) {
  const lines = [];
  for (const f of a.interfaces || []) {
    const kind = f.kind ? ` (${f.kind})` : '';
    lines.push(`${f.name}${kind}: ${(f.addresses || []).map((x) => x.address + (x.prefix != null ? '/' + x.prefix : '')).join(', ') || 'no address'}${f.up === false ? ', down' : ''}.`);
  }
  const u = a.active;
  if (u) lines.push(`In use now: ${u.kind}${u.interface ? ` (${u.interface})` : ''}${u.metered === false ? ', not metered' : u.metered ? ', metered' : ''}`
    + (u.dns && u.dns.length ? `; DNS ${u.dns.join(', ')}` : '') + '.');
  const w = a.wifi;
  if (w) {
    if (w.ssid || w.bssid) lines.push(`Wi-Fi: ${w.ssid ? `\u201c${w.ssid}\u201d` : 'a network'}${w.bssid ? `, access point ${w.bssid}` : ''}${w.rssi != null ? `, signal ${w.rssi} dBm` : ''}${w.frequency ? `, ${w.frequency} MHz` : ''}.`);
    else if (w.why) lines.push(`Wi-Fi: ${w.why}`);
  }
  const m = a.mobile;
  if (m) lines.push(`Mobile network: ${[m.operator, (m.kinds || []).join(' and '), m.country].filter(Boolean).join(', ') || 'none seen'}.`);
  if (a.nearby && a.nearby.length) {
    lines.push(`Wi-Fi networks around it (${a.nearby.length}):`);
    for (const n of a.nearby.slice().sort((x, y) => y.rssi - x.rssi).slice(0, 60)) lines.push(`  ${n.ssid ? `\u201c${n.ssid}\u201d` : '(hidden)'} ${n.bssid || ''}, ${n.rssi} dBm, ${n.frequency} MHz${n.security ? ', ' + n.security : ''}`);
  } else if (a.nearbyWhy) lines.push(`Wi-Fi networks around it: ${a.nearbyWhy}`);
  if (a.missing && a.missing.length) lines.push(`Not readable here: ${a.missing.join('; ')}.`);
  return lines.join('\n') || 'The phone said nothing of its network.';
}
/* (0.0.36) Which app talks to which server, as agents read it: each app with its servers, the busiest first. An iPhone
   sees each connection (iOS's own list: the server's address and port, TCP or UDP, its state, bytes in and out);
   Android each name an app looks up (through PocketGod's VPN on the phone: the name, the addresses it got, how often). */
function trafficText(a, only) {
  const flows = (a.flows || []).filter((f) => !only || `${f.app || ''} ${f.id || ''} ${f.process || ''}`.toLowerCase().includes(only.toLowerCase()));
  const since = a.since ? new Date(a.since).toLocaleTimeString() : '';
  const how = a.how === 'lookups' ? 'the names each app looked up (Android, through PocketGod\'s VPN on the phone)'
    : 'each app\'s connections (iOS\'s own list)';
  if (!flows.length) return `Nothing seen${only ? ` for \u201c${only}\u201d` : ''} yet: ${how}, watched since ${since || 'now'}.${a.note ? ' ' + a.note : ''}`;
  const apps = new Map();
  for (const f of flows) {
    const k = f.app || f.process || 'Unknown';
    const x = apps.get(k) || { name: k, id: f.id || '', flows: [], moved: 0, last: 0 };
    x.flows.push(f);
    x.moved += (Number(f.rx) || 0) + (Number(f.tx) || 0) + (Number(f.count) || 0);
    x.last = Math.max(x.last, Number(f.last) || 0);
    apps.set(k, x);
  }
  const lines = [`${apps.size} app${apps.size === 1 ? '' : 's'}, ${flows.length} ${a.how === 'lookups' ? 'names' : 'connections'}: ${how}, watched since ${since}.`];
  for (const x of [...apps.values()].sort((p, q) => q.moved - p.moved || q.last - p.last)) {
    lines.push(`${x.name}${x.id && x.id !== x.name ? ` (${x.id})` : ''}:`);
    for (const f of x.flows.slice().sort((p, q) => (Number(q.last) || 0) - (Number(p.last) || 0)).slice(0, 40)) {
      if (a.how === 'lookups') {
        lines.push(`  looked up ${f.host}${(f.addresses || []).length ? ` (${f.addresses.slice(0, 4).join(', ')})` : ''}, ${f.count || 1} time${f.count === 1 ? '' : 's'}, last ${new Date(f.last).toLocaleTimeString()}`);
      } else {
        const at = String(f.address || '').includes(':') ? `[${f.address}]:${f.port}` : `${f.address}:${f.port}`;
        lines.push(`  ${at} ${String(f.proto || '').toUpperCase()}${f.state ? ` ${f.state}` : ''}${f.open === false ? ' (closed)' : ''}, ${sizeText(Number(f.rx) || 0)} in, ${sizeText(Number(f.tx) || 0)} out, since ${new Date(f.first).toLocaleTimeString()}${f.via && f.via !== f.app ? `, made by ${f.via}` : ''}`);
      }
    }
  }
  if (a.note) lines.push(a.note);
  return lines.join('\n');
}
function bluetoothText(a, seconds) {
  const list = (a.devices || []).slice().sort((x, y) => (y.rssi || -999) - (x.rssi || -999));
  if (!list.length) return `No Bluetooth devices heard in ${seconds} s${a.why ? ` (${a.why})` : ''}.`;
  const lines = [`${list.length} Bluetooth device${list.length === 1 ? '' : 's'} heard in ${seconds} s (strongest first; RSSI in dBm, -40 is very near, -90 far):`];
  for (const d of list.slice(0, 120)) {
    const bits = [d.name ? `\u201c${d.name}\u201d` : '(no name)', d.id, `${d.rssi} dBm`];
    if (d.tx != null) bits.push(`sends at ${d.tx} dBm`);
    if (d.services && d.services.length) bits.push(`services ${d.services.join(' ')}`);
    if (d.maker) bits.push(`maker data ${d.maker}`);
    if (d.connectable === false) bits.push('not connectable');
    lines.push('  ' + bits.join(', '));
  }
  return lines.join('\n');
}
function nfcText(a) {
  const lines = [`A tag: ${a.kind || 'read'}.`];
  for (const r of a.records || []) lines.push(`  ${r.type || 'a record'}: ${r.text != null ? r.text : r.uri || r.data || ''}`);
  if (!(a.records || []).length) lines.push('  No records on it (an empty tag, or one this phone reads only by its identifier).');
  return lines.join('\n');
}
/* A web request made by the phone itself (its own Wi-Fi or mobile data): its answer as text, or kept in Downloads. */
async function fetchFromPhone(args) {
  const url = String(args.url || '').trim();
  if (!/^https?:\/\//i.test(url)) return { ok: false, text: 'Only http and https addresses.' };
  const method = String(args.method || 'GET').toUpperCase();
  const headers = args.headers && typeof args.headers === 'object' ? args.headers : {};
  let save = '';
  if (args.save) { save = inDownloads(args.save); if (!save) return { ok: false, text: 'Refused: what comes back is kept only in Downloads (save: Downloads/<name>).' }; }
  const a = await phoneFiles('fetch', { url, method, headers, body: args.body == null ? '' : String(args.body), save, max: OUT_MOST + 1 }, 140000);
  if (!a.ok) return { ok: false, text: a.text || 'It couldn\'t be reached from the phone.' };
  const head = [`HTTP ${a.status} ${a.statusText || ''}`.trim()];
  let said = 0;
  for (const k of Object.keys(a.headers || {}).sort()) {          // (all of them since 0.0.26: CORS, cookies, caching...)
    const line = `${k}: ${a.headers[k]}`;
    if ((said += line.length) > 16000) { head.push('(... more headers left out)'); break; }
    head.push(line);
  }
  if (a.url && a.url !== url) head.push(`(from ${a.url})`);
  if (save) return { ok: true, text: `${head.join('\n')}\n\nKept on the phone as ${a.saved || save} (${sizeText(Number(a.size) || 0)}).` };
  let bytes;
  try { const s = atob(a.data || ''); bytes = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i); } catch { bytes = new Uint8Array(0); }
  const binary = bytes.indexOf(0) >= 0;
  const body = binary ? `(not text: ${sizeText(Number(a.size) || bytes.length)}; save: 'Downloads/<name>' keeps it on the phone)`
    : new TextDecoder().decode(bytes.subarray(0, OUT_MOST)) + (a.cut || bytes.length > OUT_MOST ? `\n(... cut at ${sizeText(OUT_MOST)} of ${sizeText(Number(a.size) || 0)})` : '');
  return { ok: true, text: `${head.join('\n')}\n\n${body}` };
}

// ---- a photo and a recording for agents: taken here, in PocketGod's own sheets, then sent to the computer

/* A file made here to the computer (its attachments, where agents open it, as a message's files go): its path there. */
async function toComputer(blob, name) {
  const r = await call(null, 'POST', '/files', { name, size: blob.size, type: blob.type }, 20000, { tries: 1 });
  if (!r.ok || !r.data || !r.data.id) return { ok: false, text: `It couldn't be sent to the computer (${errorText(r, null, 'sending it')}).` };
  let have = r.data.have || 0, path = r.data.path || '', misses = 0;
  while (have < blob.size) {
    let res;
    try {
      const x = await fetch(`${DOOR}/files/${r.data.id}?at=${have}`, { method: 'PUT', headers: { 'X-PocketGod-Key': key, 'Content-Type': 'application/octet-stream' },
        body: blob.slice(have, Math.min(blob.size, have + PIECE)) });
      res = { ok: x.ok, status: x.status, data: await x.json().catch(() => null) };
    } catch { res = { ok: false, status: 0, data: null }; }
    if (res.ok && res.data) { have = res.data.have; path = res.data.path || path; misses = 0; continue; }
    if (res.status === 409 && res.data && typeof res.data.have === 'number') { have = res.data.have; continue; }
    if (++misses > 4) return { ok: false, text: 'It couldn\'t be sent to the computer: the connection kept dropping.' };
    await pause(1000 * misses);
  }
  return { ok: true, path };
}
function stamp() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; }
function stopStream(s) { if (s) for (const t of s.getTracks()) t.stop(); }
function mediaWhy(e, what) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return `PocketGod may not use the ${what}: let it in the phone's Settings, under PocketGod.`;
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return `This phone has no ${what} PocketGod can use.`;
  return `The ${what} couldn't be started (${(e && e.message) || n || 'no reason given'}).`;
}
let capturing = null;                                  // {kind, stream, finish} while the camera or the microphone is on
function mediaGone() { if (capturing) capturing.finish({ ok: false, text: 'The user put it away on the phone: nothing was sent.' }); }
function takePhoto(meta, why) {
  const who = meta.agent || 'Your agent';
  return new Promise((resolve) => {
    let stream = null, shot = null, timer = null;
    const finish = (r) => {
      if (!capturing || capturing.finish !== finish) return;
      clearTimeout(timer);
      stopStream(stream);
      capturing = null;
      $('camera-video').srcObject = null;
      closeSheet();
      resolve(r);
    };
    if (capturing) capturing.finish({ ok: false, text: 'Another request came.' });
    if (asking) asking.resolve(false);
    capturing = { kind: 'camera', finish };
    timer = setTimeout(() => finish({ ok: false, text: 'No photo within three minutes: nothing was sent.' }), 180000);
    const take = $('camera-take'), again = $('camera-again'), note = $('camera-note'), video = $('camera-video'), still = $('camera-still');
    $('camera-title').textContent = `Photo for ${who}`;
    $('camera-why').textContent = why ? `\u201c${why}\u201d` : `${who} asks for a photo.`;
    note.textContent = 'The camera turns on only when you open it, and goes off once the photo is sent.';
    note.className = 'foot';
    video.hidden = true; still.hidden = true; again.hidden = true;
    $('camera-frame').classList.remove('live');
    label(take, 'Open the camera');
    busy(take, false);
    $('camera-no').onclick = () => { buzz('select'); finish({ ok: false, text: 'No photo: it was turned down on the phone.' }); };
    const open = async () => {
      busy(take, true);
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      } catch (e) {
        busy(take, false);
        note.textContent = mediaWhy(e, 'camera');
        note.className = 'foot bad';
        buzz('error');
        return;
      }
      if (!capturing || capturing.finish !== finish) { stopStream(stream); return; }
      video.srcObject = stream;
      video.hidden = false;
      $('camera-frame').classList.add('live');
      try { await video.play(); } catch { /* (it shows its first frame anyway) */ }
      busy(take, false);
      label(take, 'Take photo');
      note.textContent = '';
      take.onclick = snap;
    };
    const snap = () => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) return;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(video, 0, 0, w, h);
      buzz('medium');
      c.toBlob((b) => {
        shot = { blob: b, w, h };
        still.src = URL.createObjectURL(b);
        still.hidden = false;
        video.hidden = true;
        again.hidden = false;
        label(take, `Send to ${who}`);
        take.onclick = send;
      }, 'image/jpeg', 0.9);
    };
    again.onclick = () => { buzz('select'); still.hidden = true; video.hidden = false; again.hidden = true; label(take, 'Take photo'); take.onclick = snap; };
    const send = async () => {
      if (!shot) return;
      stopStream(stream);
      stream = null;
      busy(take, true);
      again.hidden = true;
      const name = `photo-${stamp()}.jpg`;         // (to the computer for agents; for an app, kept in its folder: meta.deliver)
      const r = meta.deliver ? await meta.deliver(shot.blob, name, { width: shot.w, height: shot.h }) : await toComputer(shot.blob, name);
      busy(take, false);
      if (!r.ok) { note.textContent = r.text; note.className = 'foot bad'; buzz('error'); finish(r); return; }
      buzz('success');
      finish(meta.deliver ? r : { ok: true, text: `The photo is on the computer: ${r.path} (JPEG, ${shot.w} x ${shot.h}, ${sizeText(shot.blob.size)}).` });
    };
    take.onclick = open;
    openSheet('camera-sheet');
    buzz('warning');
  });
}
function recordKind() {
  for (const t of ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']) if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) return t;
  return '';
}
function recordSound(meta, seconds, why, level) {
  const who = meta.agent || 'Your agent';
  return new Promise((resolve) => {
    let stream = null, rec = null, timer = null, tickTimer = null, started = 0;
    const chunks = [];
    const finish = (r) => {
      if (!capturing || capturing.finish !== finish) return;
      clearTimeout(timer);
      clearInterval(tickTimer);
      try { if (rec && rec.state !== 'inactive') rec.stop(); } catch { /* already */ }
      stopStream(stream);
      capturing = null;
      $('record-sheet').classList.remove('live');
      closeSheet();
      resolve(r);
    };
    if (capturing) capturing.finish({ ok: false, text: 'Another request came.' });
    if (asking) asking.resolve(false);
    capturing = { kind: 'microphone', finish };
    timer = setTimeout(() => finish({ ok: false, text: 'No answer on the phone within three minutes: nothing was recorded.' }), 180000);
    const go = $('record-go'), note = $('record-note');
    $('record-title').textContent = `Recording for ${who}`;
    $('record-why').textContent = why ? `\u201c${why}\u201d` : `${who} asks to record ${seconds} s of sound.`;
    $('record-time').textContent = `0:00 / ${clockOf(seconds)}`;
    const live = `It stops by itself at ${clockOf(seconds)}, or when you tap Stop and send.`;   // (the line kept while it records, so the sheet doesn't move)
    note.textContent = level === 'on' ? live : `The microphone turns on only when you tap Record, for ${seconds} s at most.`;
    note.className = 'foot';
    label(go, 'Record');
    busy(go, false);
    $('record-no').onclick = () => { buzz('select'); finish({ ok: false, text: 'Nothing recorded: it was turned down on the phone.' }); };
    const start = async () => {
      if (!window.MediaRecorder) { note.textContent = 'This phone\'s browser can\'t record here.'; note.className = 'foot bad'; return; }
      busy(go, true);
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); } catch (e) {
        busy(go, false);
        note.textContent = mediaWhy(e, 'microphone');
        note.className = 'foot bad';
        buzz('error');
        return;
      }
      if (!capturing || capturing.finish !== finish) { stopStream(stream); return; }
      const type = recordKind();
      rec = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = send;
      rec.start(1000);
      started = Date.now();
      busy(go, false);
      label(go, 'Stop and send');
      go.onclick = () => { try { rec.stop(); } catch { /* already */ } };
      $('record-sheet').classList.add('live');
      note.textContent = live;
      buzz('medium');
      clearTimeout(timer);
      timer = setTimeout(() => { try { rec.stop(); } catch { /* already */ } }, seconds * 1000);
      tickTimer = setInterval(() => { $('record-time').textContent = `${clockOf(Math.min(seconds, (Date.now() - started) / 1000))} / ${clockOf(seconds)}`; }, 250);
    };
    const send = async () => {
      clearInterval(tickTimer);
      clearTimeout(timer);
      stopStream(stream);
      stream = null;
      $('record-sheet').classList.remove('live');
      const took = Math.round((Date.now() - started) / 100) / 10;
      const type = (rec && rec.mimeType) || recordKind() || 'audio/mp4';
      const blob = new Blob(chunks, { type });
      busy(go, true);
      const name = `recording-${stamp()}.${/webm/.test(type) ? 'webm' : /ogg/.test(type) ? 'ogg' : 'm4a'}`;
      const r = meta.deliver ? await meta.deliver(blob, name, { seconds: took }) : await toComputer(blob, name);
      busy(go, false);
      if (!r.ok) { buzz('error'); finish(r); return; }
      buzz('success');
      if (meta.deliver) { finish(r); return; }
      finish({ ok: true, text: `The recording is on the computer: ${r.path} (${type.split(';')[0]}, ${took} s, ${sizeText(blob.size)}).` });
    };
    go.onclick = start;
    openSheet('record-sheet');
    buzz('warning');
    if (level === 'on') start();
  });
}
// ---- (0.0.28) what is still working, shown over every screen while anything is: the answer being written in a chat
// that isn't open, the helpers its agent starts (subagent.start until subagent.complete), the request made of this
// phone being done here, and the commands run with & in the phone's shells (agents' and yours), each with how long it
// has been at it and, where it can be, a Stop.
const helpers = [];                                 // [{id, goal, at}] of the run followed
function helperStarted(e) { helpers.push({ id: e.subagent_id || e.task_id || e.id || null, goal: plain(e.goal || e.preview || '', 160), at: Date.now() }); drawWorking(); }
function helperDone(e) {
  const id = e.subagent_id || e.task_id || e.id || null;
  const i = id ? helpers.findIndex((h) => h.id === id) : -1;
  helpers.splice(i >= 0 ? i : 0, helpers.length ? 1 : 0);
  drawWorking();
}

// ---- (0.0.29) your agent's helpers, in its chat. Your agent may hand work to helpers (subagents) in two ways. Inside the
// answer: subagent.start and subagent.complete come among the answer's events. In the background (how your agent may run a
// top-level delegate_task for a chat that keeps its history): the tool hands back {status: "dispatched", goals,
// subagent_ids, delegation_id} at once, the answer ends, and the helpers go on working on the computer; what they found
// reaches your agent with your next message. Either way a card in the chat shows one row per helper (its task; a pulse
// and how long while it works; a tick, how long it took and what it said once done), and the badge counts the ones still
// working. Background ones are kept on this phone (store 'helpers') and followed every 5 s: PocketGod on the computer
// says how many helpers your agent has working (GET /v1/helpers: its own count), and the open chat is looked at for
// new messages. When they are done, the card offers to send your agent on with what they found.

const BG_EVERY = 5000;
const BG_KEEP = 3 * 3600e3;                         // (one followed longer than this: lost track of)
function bgAll() { return store.get('helpers', {}); }
function bgKey(epId, chat) { return JSON.stringify([epId, chat]); }
function bgOf(epId, chat) { return bgAll()[bgKey(epId, chat)] || []; }
function bgPut(epId, chat, list) {
  const all = bgAll();
  const k = bgKey(epId, chat);
  const now = Date.now();
  const keep = list.filter((h) => now - (h.at || now) < 2 * BG_KEEP);
  if (keep.length) all[k] = keep; else delete all[k];
  store.set('helpers', all);
}
function bgWorking() {
  const out = [];
  for (const [k, list] of Object.entries(bgAll())) {
    let ep, chat;
    try { [ep, chat] = JSON.parse(k); } catch { continue; }
    for (const h of list) if (h.state === 'working') out.push({ ep, chat, h });
  }
  return out;
}
/* A delegate_task result: the helpers it sent off ({unit, goals, ids, count}), or what each one came back with
   ({results}), or null. Read whole (from the chat) or cut short (an answer's event carries the start of it). */
function delegated(text) {
  const s = String(text || '');
  let j = null;
  try { j = JSON.parse(s); } catch { /* cut short */ }
  if (j && typeof j === 'object') {
    if (j.status === 'dispatched') {
      return { unit: j.delegation_id || '', goals: Array.isArray(j.goals) ? j.goals : [],
        ids: Array.isArray(j.subagent_ids) ? j.subagent_ids : [], count: Number(j.count) || 0 };
    }
    if (Array.isArray(j.results)) return { results: j.results };
    if (j.summary || j.status) return { results: [j] };
    return null;
  }
  if (!/"status"\s*:\s*"dispatched"/.test(s)) return null;
  const goals = [];
  const g = /"goals"\s*:\s*\[([^\]]*)/.exec(s);
  if (g) for (const m of g[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)) { try { goals.push(JSON.parse(`"${m[1]}"`)); } catch { /* cut */ } }
  const n = /"count"\s*:\s*(\d+)/.exec(s);
  const u = /"delegation_id"\s*:\s*"([^"]+)"/.exec(s);
  const ids = [];
  const i = /"subagent_ids"\s*:\s*\[([^\]]*)/.exec(s);
  if (i) for (const m of i[1].matchAll(/"([^"]+)"/g)) ids.push(m[1]);
  return { unit: u ? u[1] : '', goals, ids, count: n ? Number(n[1]) : 0 };
}
function helperState(status) {
  if (!status) return 'done';
  return /^(completed?|success|succeeded|done|ok|finished)$/i.test(status) ? 'done' : /wait|resum/i.test(status) ? 'working' : 'failed';
}
/* The helpers card of a turn, made the first time it is needed. */
function helperCard(t) {
  if (t.helperCard && t.helperCard.box.isConnected) return t.helperCard;
  closeText(t);
  typing(t, false);
  const box = el('div', 'helpers');
  const head = el('div', 'helpers-head');
  const list = el('div', 'helpers-list');
  const foot = el('div', 'helpers-foot');
  box.append(head, list, foot);
  t.el.append(box);
  enter(box, 0);
  t.helperCard = { box, head, list, foot, rows: {}, all: {} };
  turnCards.set(t.el, t.helperCard);
  return t.helperCard;
}
function helperRow(t, h) {
  const card = helperCard(t);
  const was = card.all[h.id];
  card.all[h.id] = Object.assign(was || {}, h);
  const x = card.all[h.id];
  let row = card.rows[h.id];
  if (!row) {
    row = el('button', 'helper-row');
    row.type = 'button';
    row.dataset.hid = h.id;
    row.onclick = () => { row.classList.toggle('open'); row.setAttribute('aria-expanded', String(row.classList.contains('open'))); };
    card.rows[h.id] = row;
    card.list.append(row);
    enter(row, Object.keys(card.rows).length - 1);
  }
  paintHelper(row, x);
  helperHead(card);
  toBottom();
}
function paintHelper(row, x) {
  const open = row.classList.contains('open');
  row.className = `helper-row ${x.state}${open ? ' open' : ''}`;
  const sign = x.state === 'working' ? '<span class="helper-pulse" aria-hidden="true"></span>'
    : x.state === 'sent' ? icon('clock') : icon(x.state === 'failed' || x.state === 'lost' ? 'x' : 'check');
  const time = x.state === 'working' ? `<span class="secs" data-since="${x.at}">${clock(x.at)}</span>`
    : x.took ? `<span class="secs">${Math.max(1, Math.round(x.took))}s</span>` : '';
  const what = { working: x.bg ? 'Working in the background' : 'Working', done: 'Done', finished: 'Done',
    failed: 'It failed', lost: 'Lost track of it', sent: 'Sent to work in the background' }[x.state] || '';
  row.innerHTML = `<span class="helper-sign">${sign}</span><span class="helper-goal">${esc(x.goal || 'A helper')}</span>${time}`
    + `<span class="helper-state">${esc(what)}</span>` + (x.summary ? `<span class="helper-said">${esc(x.summary)}</span>` : '');
  row.setAttribute('aria-label', `Helper: ${x.goal || 'a task'}. ${what}`);
}
function helperHead(card) {
  const all = Object.values(card.all);
  const working = all.filter((x) => x.state === 'working').length;
  const n = all.length;
  card.head.innerHTML = `<span class="helpers-name">${n === 1 ? '1 helper' : `${n} helpers`}</span>`
    + `<span class="helpers-count">${working ? `${working} working` : all.some((x) => x.state === 'failed') ? 'Finished, not all well' : 'Finished'}</span>`;
  card.box.classList.toggle('working', !!working);
  card.foot.textContent = '';
  const done = all.filter((x) => x.bg && x.state === 'finished');
  if (!working && done.length) {
    const ep = cur && cur.ep;
    card.foot.append(el('div', 'helpers-note', esc(`${ep ? ep.name : 'Your agent'} gets what ${done.length === 1 ? 'it' : 'they'} found with your next message.`)));
  }
  const turnEl = card.box.closest('.turn');
  if (!working && done.length && turnEl && !turnEl.nextElementSibling && !running && cur && cur.ep.kind !== 'chat') {
    const b = el('button', 'text-button', 'Go on with what they found');
    b.type = 'button';
    b.onclick = () => { b.disabled = true; $('box').value = n === 1 ? 'Your helper has finished: go on with what it found.' : 'Your helpers have finished: go on with what they found.'; grow(); send(); };
    card.foot.append(b);
  }
}
function openChatOf(epId, chat) {
  if (cur && cur.ep.id === epId && cur.chat === chat) return;
  openChat(epId, chat, '');
}
/* From an answer's events (live) or the chat (drawn again): a delegate_task's result into its turn's card. */
function helpersFrom(t, text, liveNow) {
  const d = delegated(text);
  if (!d || !cur) return;
  const epId = liveNow && live ? live.ep : cur.ep.id;
  const chat = liveNow && live ? live.chat : cur.chat;
  if (d.results) {
    d.results.forEach((x, i) => helperRow(t, { id: x.subagent_id || `r${i}`, goal: plain(x.goal || x.task || '', 160), state: helperState(x.status),
      summary: plain(x.summary || x.error || '', 400), took: x.duration_seconds || 0, at: Date.now() }));
    return;
  }
  const kept = bgOf(epId, chat);
  const n = Math.max(d.count, d.goals.length, d.ids.length, 1);
  let changed = false;
  for (let i = 0; i < n; i++) {
    const id = d.ids[i] || `${d.unit || 'bg'}-${i}`;
    let h = kept.find((x) => x.id === id);
    if (!h && liveNow) {
      const began = helpers.find((x) => x.id === id);
      h = { id, goal: plain(d.goals[i] || (began && began.goal) || '', 160), at: began ? began.at : Date.now(), state: 'working', bg: true, unit: d.unit };
      kept.push(h);
      changed = true;
    }
    helperRow(t, h || { id, goal: plain(d.goals[i] || '', 160), at: Date.now(), state: 'sent', bg: true, unit: d.unit });
  }
  if (changed) { bgPut(epId, chat, kept); followHelpers(); }
  drawWorking();
}
/* Background helpers of one agent (and one chat, or all its chats): done, failed or lost track of. */
function helpersEnd(epId, chat, state) {
  const all = bgAll();
  let any = false;
  for (const [k, list] of Object.entries(all)) {
    let ep, ch;
    try { [ep, ch] = JSON.parse(k); } catch { continue; }
    if (ep !== epId || (chat && ch !== chat)) continue;
    for (const h of list) {
      if (h.state !== 'working') continue;
      h.state = state;
      h.took = (Date.now() - h.at) / 1000;
      any = true;
      for (const row of messagesEl.querySelectorAll(`.helper-row[data-hid="${CSS.escape(h.id)}"]`)) {
        const t = row.closest('.turn');
        const card = t && turnCards.get(t);
        if (card && card.all[h.id]) { Object.assign(card.all[h.id], h); paintHelper(row, card.all[h.id]); helperHead(card); } else paintHelper(row, h);
      }
    }
  }
  if (any) { store.set('helpers', all); drawWorking(); if (state === 'finished') buzz('soft'); }
}
const turnCards = new WeakMap();
let bgTimer = null;
let bgRows = -1;                                    // (how many messages the open chat had when drawn)
function followHelpers() {
  if (bgTimer || !bgWorking().length) return;
  bgTimer = setInterval(lookHelpers, BG_EVERY);
}
let bgLooking = false;
async function lookHelpers() {
  const w = bgWorking();
  if (!w.length) { clearInterval(bgTimer); bgTimer = null; return; }
  if (bgLooking || document.visibilityState !== 'visible') return;
  bgLooking = true;
  try {
    for (const x of w) if (Date.now() - x.h.at > BG_KEEP) helpersEnd(x.ep, x.chat, 'lost');
    for (const epId of [...new Set(bgWorking().map((x) => x.ep))]) {
      const ep = endpoint(epId);
      if (!ep || ep.via !== 'helper' || helper.state !== 'ok') continue;
      const r = await call(ep, 'GET', '/v1/helpers', undefined, 8000);
      if (r.ok && r.data && r.data.working === 0) helpersEnd(epId, null, 'finished');
    }
    if (cur && !running && cur.ep.kind !== 'chat' && bgWorking().some((x) => x.ep === cur.ep.id && x.chat === cur.chat)) {
      const id = cur.chat;
      const r = await call(cur.ep, 'GET', `/api/sessions/${encodeURIComponent(id)}/messages?inline_images=false&limit=1000`);
      if (r.ok && cur && cur.chat === id && !running && bgRows >= 0 && (r.data.data || []).length > bgRows) {
        helpersEnd(cur.ep.id, id, 'finished');
        loadAgentChat(id);
      }
    }
  } finally { bgLooking = false; }
}
const PHONE_DOING = { phone_shell: 'runs a command here', phone_location: 'finds where this phone is', phone_sensors: 'reads the sensors',
  phone_network: 'reads the network', phone_bluetooth: 'looks for Bluetooth devices', phone_nfc: 'waits for an NFC tag',
  phone_traffic: 'watches which apps talk where',
  phone_fetch: 'makes a web request from here', phone_send_file: 'puts a file here', phone_crashes: 'reads the crash reports',
  phone_record: 'records sound', phone_photo: 'waits for a photo', phone_app_do: 'uses an app', phone_app_look: 'looks at an app',
  phone_app: 'opens or changes an app' };
function workingNow() {
  const list = [];
  if (live) {
    const ep = endpoint(live.ep);
    const open = cur && live.chat === cur.chat && topScreen() === 'chat';
    if (!open) list.push({ what: `${ep ? ep.name : 'Your agent'} is answering`, sub: 'In another chat: open it to follow', at: live.at || 0, stop: () => stopRun() });
    const away = new Set(bgWorking().map((x) => x.h.id));
    for (const h of helpers) if (!away.has(h.id)) list.push({ what: 'A helper', sub: h.goal || 'Working for its agent', at: h.at, stop: () => stopRun(), stopSays: 'Stop the answer' });
  }
  for (const x of bgWorking()) {
    const ep = endpoint(x.ep);
    list.push({ what: `${ep ? ep.name : 'Your agent'}'s helper, in the background`, sub: x.h.goal || 'Working for its agent', at: x.h.at,
      go: () => openChatOf(x.ep, x.chat) });
  }
  if (phoneDoing && PHONE_DOING[phoneDoing.tool]) list.push({ what: `${phoneDoing.agent} ${PHONE_DOING[phoneDoing.tool]}`, sub: 'On this phone', at: phoneDoing.at });
  const sessions = Object.entries(shells).map(([, sh]) => [sh.o.user || 'Your agent', sh]);
  if (myOwn) sessions.push(['You', myOwn]);
  for (const [who, sh] of sessions) {
    for (const j of sh.jobs || []) {
      if (j.state !== 'Running') continue;
      list.push({ what: `$ ${j.src} &`, sub: `${who === 'You' ? 'Yours' : who + '\'s'}, in the Terminal`, at: j.at || 0,
        stop: () => { j.child.killed = true; }, stopSays: 'Stop' });
    }
  }
  return list;
}
let workingShown = -1;
function drawWorking() {
  const list = workingNow();
  const pill = $('working');
  if (!pill) return;
  pill.hidden = !list.length || SETUP;
  document.body.classList.toggle('working-on', !pill.hidden);
  if (list.length !== workingShown) {
    workingShown = list.length;
    $('working-count').textContent = `${list.length} working`;
    pill.setAttribute('aria-label', `${list.length} still working: show them`);
  }
  if (sheet !== 'working-sheet') return;
  const box = $('working-list');
  const key = list.map((x) => x.what + x.sub + x.at).join('|');
  if (box.dataset.key === key) return;              // (the times keep themselves up to date: data-since)
  box.dataset.key = key;
  box.textContent = '';
  for (const x of list) {
    const row = el('div', 'work-row', `<span class="work-what">${esc(x.what)}</span><span class="work-sub">${esc(x.sub)}${x.at ? ' \u00b7 ' + since(x.at) : ''}</span>`);
    if (x.go) {
      const b = el('button', 'text-button', 'Show');
      b.type = 'button';
      b.onclick = () => { closeSheet(); x.go(); };
      row.append(b);
    }
    if (x.stop) {
      const b = el('button', 'text-button danger', esc(x.stopSays || 'Stop'));
      b.type = 'button';
      b.onclick = () => { buzz('warning'); x.stop(); b.disabled = true; setTimeout(drawWorking, 300); };
      row.append(b);
    }
    box.append(row);
  }
  if (!list.length) box.append(el('div', 'work-row', '<span class="work-sub">Nothing is working now.</span>'));
  $('working-foot').textContent = 'A helper in an answer stops with it. One in the background works on until it is done.';
}
function clockOf(s) { s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

/* (0.0.38) The phone's logs on the computer too: each app's log as it is written here (apps.js, appLog), and PocketGod's
   own lines (guard.js: its start, what went wrong, its plain events), sent to PocketGod on the computer (POST
   /phone/logs) while it takes the key; it keeps them in its logs folder, under phone\ (launch/serve.py, phone_logs),
   for you and for whoever looks into a problem. Lines it can't take yet wait here (4,000 at most, the oldest going
   first); a computer whose PocketGod is older takes none, and none are kept for it. */
const logsOut = [];
let logsOutAt = 0, computerHasLogs = true;
function logToComputer(source, day, line) {
  if (!computerHasLogs || !native) return;
  logsOut.push({ source, day, text: String(line).slice(0, 8000) });
  if (logsOut.length > 4000) logsOut.splice(0, logsOut.length - 4000);
  if (!logsOutAt) logsOutAt = setTimeout(sendLogs, 1500);
}
async function sendLogs() {
  logsOutAt = 0;
  if (!logsOut.length || !computerHasLogs) return;
  if (helper.state !== 'ok') { logsOutAt = setTimeout(sendLogs, 10000); return; }
  const batch = logsOut.splice(0, 400);
  const r = await call(null, 'POST', '/phone/logs', { lines: batch }, 15000);
  if (r.status === 404) { computerHasLogs = false; logsOut.length = 0; return; }   // (an older PocketGod there)
  if (!r.ok) { logsOut.unshift(...batch); logsOutAt = setTimeout(sendLogs, 10000); return; }
  if (logsOut.length) logsOutAt = setTimeout(sendLogs, 300);
}
function pageLines() {                               // (PocketGod's own: those of its start so far, then each new one)
  const day = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const boot = window.PG_BOOT;
  if (!boot || !Array.isArray(boot.lines)) return;
  const v = ($('version') && $('version').textContent) || '';
  logToComputer('pocketgod', day(), `--- PocketGod ${v} started${IOS ? ' on an iPhone' : ' on Android'}`);
  for (const l of boot.lines) logToComputer('pocketgod', day(), l);
  boot.onLine = (l) => logToComputer('pocketgod', day(), l);
}

let phoneWorking = false;
let phoneDoing = null;                              // (0.0.28: the agents' request being done here now: {tool, agent, at})
/* While the app is open and PocketGod on the computer takes the key: ask its door for the agents' next request for
   this phone (it waits up to 25 s for one), do it, answer. */
/* (0.0.39) This install of PocketGod on this phone, by an id it makes for itself the first time it starts (kept with
   its settings: installed again, or its data cleared, it makes another). PocketGod on the computer is told it as the
   phone asks for work, so that the plugins it puts on the phone by default go to a new install again, while one
   deleted on this install stays deleted (launch/phone.py, seed). */
const INSTALL = (() => {
  let v = String(store.get('install', '') || '');
  if (!/^[0-9a-f]{16}$/.test(v)) {
    v = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.set('install', v);
  }
  return v;
})();

async function phoneWork() {
  if (phoneWorking || SETUP || !native) return;
  phoneWorking = true;
  try {
    while (helper.state === 'ok' && document.visibilityState === 'visible') {
      const r = await call(null, 'GET', `/phone/next?install=${INSTALL}`, undefined, 35000);
      if (!r.ok || !r.data) { await new Promise((ok) => setTimeout(ok, 4000)); continue; }
      if (r.data.none || !r.data.id) continue;
      let a;
      phoneDoing = { tool: r.data.tool, agent: r.data.agent || 'Your agent', at: Date.now() };
      try { a = await phoneTool(r.data.tool, r.data.args, r.data); } catch (e) { a = { ok: false, text: `The phone stumbled: ${(e && e.message) || e}` }; }
      phoneDoing = null;
      await call(null, 'POST', '/phone/answer', { id: r.data.id, ok: a.ok, text: a.text });
    }
  } finally {
    phoneWorking = false;
  }
}

// ---- the Terminal (Settings > This phone > Terminal): what agents ran in this phone's shell, and yours

let myOwn = null;
function myShell() {
  if (!myOwn) myOwn = PGShell.session((op, a, t) => phoneFiles(op, a, t), { user: 'you', levels: { web: 'on', open: 'on' }, device: DEVICE ? { model: DEVICE.model, system: DEVICE.system } : null, cwd: store.get('shell.cwd.you', '/Downloads') });
  return myOwn;
}
function openTerminal() { push('terminal'); drawTerminal(true); }
function drawTerminal(toEnd) {
  const box = $('term-log');
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.innerHTML = '';
  if (!termLog.length) box.append(el('p', 'term-empty', native ? 'Nothing has run here yet. Agents' + "'" + ' commands show here as they run; type one of your own below (help lists them).' : 'Open PocketGod\'s app to use this phone\'s terminal.'));
  let day = '';
  for (const e of termLog) {
    const d = new Date(e.at);
    const dayNow = d.toDateString();
    if (dayNow !== day) { day = dayNow; box.append(el('div', 'term-day', esc(d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })))); }
    const item = el('div', 'term-item' + (e.who === 'you' ? ' mine' : ''));
    item.append(el('div', 'term-who', `${esc(e.who === 'you' ? 'You' : e.who)} <span>${esc(d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))}</span>`));
    const line = el('button', 'term-cmd', `<span class="term-cwd">${esc(e.cwd)} $</span> ${esc(e.cmd)}`);
    line.type = 'button';
    line.setAttribute('aria-label', `Put ${e.cmd} in the line below`);
    line.onclick = () => { $('term-input').value = e.cmd; $('term-input').focus(); buzz('select'); };
    item.append(line);
    const out = e.out.replace(/\x1b\[2J\x1b\[H/g, '');
    if (out) item.append(el('pre', 'term-out', esc(out.replace(/\n$/, ''))));
    if (e.err) item.append(el('pre', 'term-out term-err', esc(e.err.replace(/\n$/, ''))));
    if (e.code) item.append(el('div', 'term-code', `exit code ${e.code}`));
    box.append(item);
  }
  $('term-where').textContent = `${myShell().cwd} $`;
  if (toEnd || atEnd) box.scrollTop = box.scrollHeight;
}
let termBusy = false;
$('term-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const input = $('term-input');
  const cmd = input.value.trim();
  if (!cmd || termBusy) return;
  input.value = '';
  if (!native) { drawTerminal(true); return; }
  termBusy = true;
  $('term-form').classList.add('busy');
  const sh = myShell();
  const cwd = sh.cwd;
  try {
    const r = await sh.run(cmd, 120);
    store.set('shell.cwd.you', r.cwd);
    if (r.out.includes('\x1b[2J')) termLog.splice(0, termLog.length);
    else logTerminal({ at: Date.now(), who: 'you', cwd, cmd, out: r.out, err: r.err, code: r.code });
    store.set('terminal', termLog);
    buzz(r.code ? 'error' : 'select');
  } finally {
    termBusy = false;
    $('term-form').classList.remove('busy');
    drawTerminal(true);
  }
};
$('term-clear').onclick = () => { termLog.splice(0, termLog.length); store.set('terminal', termLog); buzz('select'); drawTerminal(true); };

// ---- a pairing code (0.0.18)

/* The phone's camera opened the app with the QR code PocketGod's window shows (pocketgod://pair?a=<computer>&c=<code>):
   the app kept the computer's address, opened the page there, and gives the code here (pgPair once the page has
   started, or window.PG_PAIR as it opens), to trade for the phone key at the door's /pair: once, within 10 minutes. */
let pairing = false, paired = false;
async function pgPair(code) {
  code = String(code || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{6,32}$/.test(code) || pairing) return;
  pairing = true;
  const here = !$('setup').hidden;
  if (here) { cstep('step-key', 'active', 'Pairing', 'spin'); $('key-group').hidden = true; setupActs([]); connectNote(''); }
  const r = await callOnce(null, 'POST', '/pair', { code }, 15000);
  if (r.ok && r.data && r.data.key) {
    key = shapeKey(r.data.key);
    store.set('key', key);
    await lookHelper();
  }
  pairing = false;
  if (r.ok && helper.state === 'ok') {
    paired = true;
    buzz('success');
    if (here) {
      cstep('step-address', 'done', 'Found', 'check');
      cstep('step-key', 'done', 'Paired', 'check');
      scene.wake();
      setTimeout(done, reduced.matches ? 0 : 700);
    }
    return;
  }
  buzz('error');
  if (!here) return;
  const why = r.offline ? errorText(r, null, null) : (r.data && r.data.error && r.data.error.message)
    || 'The computer didn\'t take the code: type the key instead.';
  cstep('step-key', 'active bad', 'That code didn\'t work', 'x');
  $('key-group').hidden = false;
  $('key-foot').textContent = 'PocketGod\'s window on the computer shows it.';
  $('setup-go').hidden = false;
  label($('setup-go'), 'Connect');
  $('setup-go').onclick = connect;
  connectNote(why, true);
}
window.pgPair = pgPair;

// ---- start

/* (0.0.32) The first screen is made whole under the launch picture: the computer's first answer (a moment's drop is
   tried again soon: waited for while the picture covers the page), then the chat open when the app was left, opened
   again with its messages drawn, or the chats; then the picture may go. Once it has gone, the page stays where it is:
   no chat is opened over the screen you are on. */
function begin() {
  skeleton();
  (async () => {
    try {
      await lookHelper();
      while (!looked && LAUNCH.covering()) await new Promise((done) => setTimeout(done, 200));
      await lookMine();
      const open = store.get('open', null);
      let first = null;
      if (open && (LAUNCH.covering() || !window.PG_LAUNCH) && endpoint(open.ep) && !deletingNow(open.ep, open.chat)) first = openChat(open.ep, open.chat, open.title, true);
      drawChats();
      if (first) await first;
    } catch (e) {
      say(`the first screen: ${(e && e.message) || e}`);
    } finally {
      LAUNCH.ready();
    }
  })();
  setInterval(lookHelper, 15000);
  setInterval(lookMine, 30000);
  setInterval(phoneWork, 5000);
}
fit();
say(`palette ${PAL.current()}; first screen: ${SETUP ? 'the computer\'s address' : onboarding ? 'welcome' : 'chats'}`);
if (SETUP) { setup(); LAUNCH.ready(); }
else if (onboarding) { onboard(); LAUNCH.ready(); }
else { $('setup').hidden = true; begin(); }
if (window.PG_PAIR) pgPair(window.PG_PAIR);     // (the Android app gives it as the page opens; the iPhone app, after)
BOOT.done();                                    // (started: guard.js tells the app, two frames on)
pageLines();                                    // (0.0.38: PocketGod's own lines, to the computer too)
