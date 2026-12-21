/*
 * (0.0.30) Apps PocketGod houses (docs/apps.md): web apps, each a folder in PocketGod's Apps on the phone (On My
 * iPhone > PocketGod > Apps; Android's PocketGod > Apps), each run by PocketGod's app in a web view of its own, at its
 * own address, so it never sees PocketGod's page, its key, its chats or another app. This page draws them (Apps, an
 * app's own view under PocketGod's bar, its page: what it may use and which model it thinks with, its logs), tells the
 * phone's app where to put an app's view (show, hide), carries what an app asks of PocketGod (pgApp: the phone, your
 * models, what it keeps, its files, its logs) and what agents on the computer do with apps (phone_apps, phone_app,
 * phone_app_look, phone_app_do, phone_app_logs).
 *
 *   Apps/<id>/            its folder: id, a-z, 0-9 and -, 40 at most
 *     app.json            {name, version, icon (an emoji or two letters), color, entry ("index.html"), about}
 *     index.html ...      what it is made of: HTML, CSS, JavaScript, pictures, sounds...
 *     data/               what it keeps: store.json (pocketgod.store), files it writes (pocketgod.files)
 *     logs/<day>.log      what it said: its console, its errors, what it couldn't load (yyyy-mm-dd, by the phone's day)
 *
 * The phone's app (ios/app.c, PocketGod.java), as {apps: {op, ...}}: load {id, entry, script} (its view made, its
 * folder served at pgapp://<id>/ on an iPhone and https://<id>.app.pocketgod.invalid/ on Android, script put at the
 * top of each page of it), show {id, rect} (over the page, in rect, CSS pixels), hide, unload {id}, reload {id},
 * eval {id, js}, dialog {dialog, yes, text} (the answer to its alert, confirm or prompt), reset (none loaded). It
 * gives back pgApp(id, message) (what the app said, a JSON string) and pgAppEvent({id, kind, ...}): missing {path,
 * main} (asked for a file its folder doesn't have), failed {text}, gone (its web view stopped), dialog {dialog, type,
 * text, value}, note {text} (0.0.31, Android: a line for its logs), look {src} (0.0.37: its picture, a JPEG data URL,
 * asked for by look {id} once it has settled in sight, and by hide {look: id} as it goes out of sight), step {step,
 * text} (0.0.38: how far its start has got: made, served, begun, loaded; its logs say each). A picture of it for
 * agents is a files op: applook {app, path}.
 */

const APP_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const APP_BRIDGE = ($('app-bridge') && $('app-bridge').textContent) || '';
/* What an app may use: all PocketGod lets agents use here (an app carries PocketGod's full capabilities), and your
   models. Each Off, Ask or On for it, at first as for
   agents (Settings › Agents › On this phone; launch/phone.py ITEMS); the camera never On (you take the photo).
   Its own folder needs none of them: an app reads and writes its own Apps/<id>/ as it likes. */
const APP_ITEMS = ['files', 'terminal', 'location', 'sensors', 'network', 'bluetooth', 'traffic', 'nfc', 'web', 'camera', 'microphone',
  'notifications', 'open', 'crashes', 'apps', 'models'];
const APP_FIRST = { files: 'on', terminal: 'on', location: 'ask', sensors: 'on', network: 'ask', bluetooth: 'ask', traffic: 'ask', nfc: 'ask',
  web: 'ask', camera: 'ask', microphone: 'ask', notifications: 'on', open: 'ask', crashes: 'ask', apps: 'on', models: 'ask' };
/* pocketgod.phone(what): what each of the phone's tools uses (agents' TOOL_ITEM, by the tool's name without phone_). */
const APP_TOOL = { location: 'location', sensors: 'sensors', network: 'network', bluetooth: 'bluetooth', traffic: 'traffic', nfc: 'nfc', fetch: 'web',
  shell: 'terminal', photo: 'camera', record: 'microphone', notify: 'notifications', open: 'open', crashes: 'crashes' };
const appsNow = {
  list: null,                 // [{id, name, version, icon, color, entry, about, problem}] as last read
  loaded: new Map(),          // id -> {app, ready, failed, waiters}: those with a view on the phone
  shown: null,                // the one in its view, or null
  actions: {},                // id -> [{name, about}]: what agents may do in it (pocketgod.action)
  logs: {},                   // id -> its last lines (400)
  last: {},                   // id -> {at, text}: its last error
  asking: {},                 // id -> AbortController: its questions to a model under way
  held: {},                   // id -> Set of items: allowed once (Allow) while it runs
};

function appSet(id) { return store.get('app.' + id, null) || {}; }
function appSave(id, s) { store.set('app.' + id, s); }
function appLevel(id, item) {
  const v = (appSet(id).levels || {})[item];
  if (item === 'camera' && v === 'on') return 'ask';
  return v === 'off' || v === 'ask' || v === 'on' ? v : APP_FIRST[item] || 'ask';
}
function setAppLevel(id, item, v) {
  if (item === 'camera' && v === 'on') v = 'ask';
  const s = appSet(id);
  s.levels = Object.assign({}, s.levels, { [item]: v });
  appSave(id, s);
}
function appLevels(id) { const o = {}; for (const k of APP_ITEMS) o[k] = appLevel(id, k); return o; }
function appName(id) { const w = appsNow.loaded.get(id); return (w && w.app.name) || ((appsNow.list || []).find((a) => a.id === id) || {}).name || id; }

/* To the phone's app: {apps: {op, ...}}. */
function toApps(op, args) {
  if (!native) return false;
  try { native.postMessage({ apps: Object.assign({ op }, args || {}) }); return true; } catch { return false; }
}
function inApp(id, js) { return toApps('eval', { id, js }); }
function appAnswer(id, req, a) { inApp(id, `window.__pg&&__pg.answer(${JSON.stringify(req)},${JSON.stringify(a)})`); }
function appEvent(id, name) { inApp(id, `window.__pg&&__pg.event(${JSON.stringify(name)})`); }

// ---- the apps there, as their folders and app.json say

function entryOf(e) {
  const p = String(e || 'index.html').replace(/\\/g, '/').replace(/^\/+/, '');
  return /^[\w.\-/ ]+$/.test(p) && !p.split('/').some((x) => x === '..' || x === '.') ? p : 'index.html';
}
async function appRead(id, folder) {
  const r = await phoneFiles('read', { path: `${folder || `Apps/${id}`}/app.json`, max: 64000 });
  let j = {}, problem = '';
  if (!r.ok) problem = 'It has no app.json (name, version, icon, entry): its folder\'s name stands for it.';
  else if (r.kind && r.kind !== 'text') problem = 'Its app.json isn\'t text.';
  else { try { j = JSON.parse(r.text || '{}') || {}; } catch (e) { problem = `Its app.json isn't JSON: ${e.message}`; } }
  if (typeof j !== 'object' || Array.isArray(j)) j = {};
  return { id, name: plain(j.name || id, 40), version: plain(j.version || '', 20), icon: plain(j.icon || '', 4),
    color: /^#[0-9a-f]{3,8}$/i.test(String(j.color || '')) ? j.color : '', entry: entryOf(j.entry), about: plain(j.about || j.description || '', 200), problem };
}
async function appsRead() {
  const a = await phoneFiles('list', { path: 'Apps' });
  if (!a.ok) return { ok: false, text: a.text || 'PocketGod\'s Apps couldn\'t be listed.' };
  const out = [];
  for (const e of (a.entries || []).slice(0, 200)) if (e.dir && APP_ID.test(e.name)) out.push(await appRead(e.name));
  out.sort((x, y) => x.name.localeCompare(y.name));
  appsNow.list = out;
  const there = new Set(out.map((x) => x.id));
  for (const id of [...appsNow.loaded.keys()].concat(appsNow.shown ? [appsNow.shown] : [])) if (!there.has(id)) appGone(id);
  return { ok: true, apps: out };
}
/* (0.0.34) Its folder is gone (deleted in the phone's Files app, or by anything else): PocketGod lets it go, as it
   would on Unload, and closes what it shows of it (its view, its page, its logs); the list no longer has it. What
   PocketGod kept for it (what it may use) stays, as on Remove: an app put back under the same name finds it again. */
/* (0.0.34) The phone's motion, live, for an app that asks for it (pocketgod.on('motion', fn)): how gravity pulls in the
   phone's own axes (in g) and how fast it turns about them (radians a second), the same on both phones, up to 30 times
   a second, while its view is in sight (over the page, or under a sheet) and PocketGod is in front; as Sensors and
   battery allows it (On at first). PocketGod reads the phone's motion only while one wants it (or the 3D world is the
   background), and hands each new reading on (app.js, pgMotion). */
const appsMotion = new Set();
let appMotionAt = 0;
async function appMotion(app, on) {
  if (!on) { appsMotion.delete(app.id); tellMotion(); return { ok: true, value: false }; }
  const may = await appMay(app, 'sensors', 'How the phone is held and turning, live, while you look at it');
  if (!may.ok) return may;
  appsMotion.add(app.id);
  tellMotion();
  return { ok: true, value: true };
}
function appWantsMotion() {
  return !!(placed && appsMotion.has(placed.id) && appsNow.shown === placed.id && document.visibilityState === 'visible');
}
window.pgAppMotion = (r) => {
  if (!appWantsMotion()) return;
  const t = performance.now();
  if (t - appMotionAt < 31) return;
  appMotionAt = t;
  const n = (v) => Math.round((Number(v) || 0) * 10000) / 10000;
  const m = { gravity: [n(r[4]), n(r[5]), n(r[6])], rotation: [n(r[7]), n(r[8]), n(r[9])], at: Math.round(t) };
  inApp(placed.id, `window.__pg&&__pg.event("motion",${JSON.stringify(m)})`);
};
const appsGoing = new Set();
function appGone(id) {
  if (appsGoing.has(id)) return;
  appsGoing.add(id);
  try {
    if (appsNow.loaded.has(id) || appsNow.shown === id) appLog(id, 'info', `(PocketGod) its folder is gone (Apps/${id}/): let go`);
    if (sheet === 'app-logs-sheet' && logsOf === id) closeSheet(true);
    while (screens.length > 1 && ((topScreen() === 'app-info' && appInfoOf === id) || (topScreen() === 'appview' && appsNow.shown === id))) pop();
    if (appsNow.loaded.has(id)) appUnload(id, true);
    if (appsNow.shown === id) appsNow.shown = null;
    delete appsNow.actions[id];
    delete appsNow.last[id];
  } finally {
    appsGoing.delete(id);
  }
}
/* (0.0.34) Whether the apps' folders are still there: as PocketGod comes back to the front (their folders may have
   been changed in the Files app meanwhile), read again if any app runs or the list or an app's page shows. */
async function appsLook() {
  if (!native || document.visibilityState !== 'visible') return;
  if (!appsNow.loaded.size && !appsNow.shown && topScreen() !== 'apps' && topScreen() !== 'app-info') return;
  const r = await appsRead();
  if (r.ok && topScreen() === 'apps') drawApps(false);
}
document.addEventListener('visibilitychange', () => { appsLook(); });
function appStateWord(id) { return appsNow.shown === id && topScreen() === 'appview' ? 'Open' : appsNow.loaded.has(id) ? 'Running' : ''; }

// ---- its view: made (load), shown over the page in its place, hidden, made again, let go

async function appLoad(id) {
  const had = appsNow.loaded.get(id);
  if (had) {
    if (had.ready) return { ok: true, app: had.app };
    return new Promise((resolve) => had.waiters.push((ok) => resolve(ok ? { ok: true, app: had.app } : { ok: false, text: had.failed || `${had.app.name} didn't start.` })));
  }
  const app = await appRead(id);
  const there = await phoneFiles('stat', { path: `Apps/${id}/${app.entry}` });
  if (!there.ok) return { ok: false, text: `${app.name} has no ${app.entry} in its folder (Apps/${id}/): there is nothing to open.` };
  const w = { app, ready: false, failed: '', waiters: [], steps: [], served: null, at: Date.now() };
  appsNow.loaded.set(id, w);
  appsNow.actions[id] = [];
  const script = `window.__PG_APP=${JSON.stringify({ id, name: app.name, version: app.version }).replace(/</g, '\\u003c')};\n${APP_BRIDGE}`;
  if (!toApps('load', { id, entry: app.entry, script })) {
    appsNow.loaded.delete(id);
    return { ok: false, text: 'Apps run in PocketGod\'s app on the phone, not in a browser.' };
  }
  appLog(id, 'info', `(PocketGod) started: ${app.name} ${app.version}`.trim());
  const ok = await new Promise((resolve) => { w.waiters.push(resolve); w.late = () => resolve(false); w.timer = setTimeout(w.late, 15000); });
  clearTimeout(w.timer);
  if (!ok) {
    const secs = Math.round((Date.now() - w.at) / 1000);          // (0.0.39: 15, or more if it was tried again)
    const text = w.failed || `${app.name} didn't start in ${secs} seconds: ${stuckAt(w)}.`;
    appLog(id, 'error', `(PocketGod) didn't start: ${text}`);                     // (0.0.38: said in its logs too)
    appUnload(id, true, true);                                    // (0.0.38: its screen stays, saying why)
    return { ok: false, text, again: true };
  }
  appStep(id, 'ran', 'PocketGod\'s script ran in its page');
  drawAppsIfShown();
  return { ok: true, app };
}
/* (0.0.38) How far an app's start has got, as its view says (pgAppEvent step: made, served, begun, loaded; 0.0.39, an
   iPhone's too: allowed, its page let through, and asking, its page asked for) and as its page does (ran): each in its
   logs, and the furthest named if it never starts. */
const STEP_ORDER = ['made', 'allowed', 'asking', 'served', 'begun', 'loaded', 'ran'];
function appStep(id, step, text) {
  const w = appsNow.loaded.get(id);
  if (!STEP_ORDER.includes(step)) return;
  if (w) {
    w.steps.push(step);
    if (step === 'served') w.served = !/without/.test(String(text || ''));
  }
  appLog(id, 'info', `(PocketGod) ${plain(text || step, 200)}`);
}
function stuckAt(w) {
  const has = (s) => w.steps.includes(s);
  if (has('served') && w.served === false) return 'its page was served without PocketGod\'s script in it';
  if (has('loaded')) return 'its page loaded, but PocketGod\'s script never ran in it';
  if (has('begun')) return 'its page began loading, but never finished';
  if (has('served')) return 'its page was served, but never began loading';
  if (has('asking')) return 'its view asked for its page, but it was never served';
  if (has('allowed')) return 'its page was let through, but its view never asked for it';
  if (has('made')) return 'its view never asked for its page';
  return 'its page never ran PocketGod\'s script';
}
function appReady(id, ok, why) {
  const w = appsNow.loaded.get(id);
  if (!w) return;
  if (ok) w.ready = true; else if (why) w.failed = why;
  for (const f of w.waiters.splice(0)) f(ok);
}
function appUnload(id, quiet, stay) {
  const w = appsNow.loaded.get(id);
  appsNow.loaded.delete(id);
  if (appsMotion.delete(id)) tellMotion();
  if (appsNow.asking[id]) { appsNow.asking[id].abort(); delete appsNow.asking[id]; }
  delete appsNow.held[id];
  appLooks.delete(id);                               // (0.0.37: its picture goes with it)
  if (appsNow.shown === id) lookIn(null);
  if (placed && placed.id === id) appHide();         // (0.0.33: its view out of sight, and the page whole, before it goes)
  toApps('unload', { id });
  if (w) for (const f of w.waiters.splice(0)) f(false);
  if (!quiet && w) appLog(id, 'info', '(PocketGod) unloaded');
  if (typeof cur !== 'undefined' && cur && cur.app === id && topScreen() === 'chat' && screens[screens.length - 2] === 'appview') pop();   // (0.0.35: its chat goes with it)
  if (!stay && appsNow.shown === id && topScreen() === 'appview') pop();   // (0.0.38: not when its start failed: it says why)
  if (!stay && appsNow.shown === id) appsNow.shown = null;
  drawAppsIfShown();
}
async function appReload(id) {
  const w = appsNow.loaded.get(id);
  if (!w) return appLoad(id);
  appUnload(id, true, true);                           // (0.0.38: its screen stays: it starts again in it)
  return appLoad(id);
}

/* Its view, where the page shows it: under the bar of its screen, while that screen is on top. While one of
   PocketGod's sheets is up over it (a picker, a question, an alert, its own page's menu), it stays in sight behind the
   sheet (0.0.33; before, it went dark): the phone's app puts it under the page ('under'), and the page leaves a hole
   where it is (html.app-under, style.css), so the sheet and its shade go over it as they go over the rest. Out of
   sight ('hide') only when a screen is pushed over its own, its own is popped, or PocketGod is away. */
let placing = null, placed = null, underSoon = 0, unholing = null;
/* (0.0.37) Its picture in its slot, under its view: the phone's app takes it once the view has settled in sight (look
   {id}, 1.2 s after it is shown) and as the view goes out of sight (hide {look: id}), and gives it back as
   pgAppEvent({id, kind: 'look', src}). While a screen is pushed over its own, its own popped, or it comes back, the view
   can't slide with the page's screens: the picture does, so its place is never dark; the view, back over it once they
   have settled, covers it. Kept for each running app; another app's never shows (lookIn(null)). */
const appLooks = new Map();          // id -> src: a JPEG (or PNG) data URL
let lookSoon = 0;
function lookIn(id) {
  const img = $('app-look');
  const src = id ? appLooks.get(id) : '';
  if (!src) { img.hidden = true; img.removeAttribute('src'); return; }
  if (img.getAttribute('src') !== src) img.src = src;
  img.hidden = false;
}
function appLooked(id, src) {
  const s = String(src || '');
  if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(s) || s.length > 6e6 || !appsNow.loaded.has(id)) return;
  appLooks.set(id, s);
  if (appsNow.shown === id && $('app-slot-note').hidden) lookIn(id);
}
function slotRect() {
  const r = $('app-slot').getBoundingClientRect();
  return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
}
/* (0.0.35) Its chat open over it (the chat's screen on top, docked in it): it stays in sight above the chat, the part
   of its place the chat leaves (none while the keyboard is up: the chat takes the screen to its bar). */
function appChatDocked() {
  return topScreen() === 'chat' && !!(cur && cur.app) && cur.app === appsNow.shown && screens[screens.length - 2] === 'appview';
}
/* Where the chat's top is, docked: under the plugin's bar, leaving the plugin about two fifths of what is under it
   (at least 170 px); set on the chat as --dock-top (and --dock-full: right under the bar, while typing). */
function chatDock() {
  const bar = $('appview').querySelector('.bar').getBoundingClientRect();
  const h = $('stack').clientHeight;
  const top = Math.round(bar.bottom + Math.max(170, (h - bar.bottom) * 0.42));
  $('chat').style.setProperty('--dock-top', top + 'px');
  $('chat').style.setProperty('--dock-full', Math.round(bar.bottom) + 'px');
  return top;
}
function dockedRect() {
  const r = slotRect();
  if (document.documentElement.classList.contains('typing')) return Object.assign(r, { h: 0 });
  return Object.assign(r, { h: Math.max(0, Math.min(r.h, chatDock() - r.y)) });
}
function placeApp() {
  const id = appsNow.shown;
  const w = id && appsNow.loaded.get(id);
  const docked = appChatDocked();
  if (!w || !w.ready || !(topScreen() === 'appview' || docked) || document.visibilityState !== 'visible') { appHide(); return; }
  const rect = docked ? dockedRect() : slotRect();
  if (rect.w < 1 || rect.h < 1) { appHide(); return; }
  if (sheetOpen()) { appUnder(id, rect); return; }
  cancelAnimationFrame(underSoon);
  toApps('show', { id, rect });
  if (!$('app-slot-note').hidden) slotNote('', false);   // (0.0.38: "Opening..." until now, never a dark gap before it)
  placed = { id, rect, whole: !docked };
  document.documentElement.classList.toggle('app-docked', docked);   // (0.0.37: its picture not seen through the chat)
  tellMotion();
  clearTimeout(unholing);
  unholing = setTimeout(appUnhole, 150);              // (the hole goes once its view is over the page again)
  clearTimeout(lookSoon);
  // (0.0.37: its picture once settled, of its whole place: none while docked over its chat, smaller than its place, so
  // the whole one fills what the chat leaves as it goes down)
  if (!docked) lookSoon = setTimeout(() => { if (placed && placed.id === id && placed.whole && !sheetOpen()) toApps('look', { id }); }, 1200);
}
/* Its view out of sight; look (0.0.37): a screen moves over or away from it, so its picture is taken as it goes. */
function appHide(look) {
  cancelAnimationFrame(underSoon);
  clearTimeout(lookSoon);
  const was = placed && placed.whole && placed.id;   // (its whole place in sight: not while docked over its chat)
  toApps('hide', look && was ? { look: was } : undefined);
  placed = null;
  document.documentElement.classList.remove('app-docked');
  tellMotion();
  appUnhole();
}
/* Under the page, seen through the hole: the hole first, then, two frames on (the page drawn with it), its view. */
function appUnder(id, rect, chat) {
  clearTimeout(unholing);
  const s = document.documentElement.style;
  s.setProperty('--hx', rect.x + 'px');
  s.setProperty('--hy', rect.y + 'px');
  s.setProperty('--hw', rect.w + 'px');
  s.setProperty('--hh', rect.h + 'px');
  document.documentElement.classList.add('app-under');
  placed = { id, rect };
  tellMotion();
  cancelAnimationFrame(underSoon);
  underSoon = requestAnimationFrame(() => { underSoon = requestAnimationFrame(() => {
    underSoon = 0;
    if (placed && placed.id === id && (sheetOpen() || chat) && document.documentElement.classList.contains('app-under')) toApps('under', { id, rect });
  }); });
}
function appUnhole() {
  clearTimeout(unholing);
  document.documentElement.classList.remove('app-under');
}
/* The screens or the sheets moved (push, pop, openSheet, closeSheet): a screen over its own hides it at once; a sheet
   over it puts it under the page where it is (if it was over it: else it waits); it comes back over the page once they
   have settled. */
function appsMoved() {
  if (!appsNow.shown) return;
  clearTimeout(placing);
  const docked = appChatDocked(), was = placed && placed.id === appsNow.shown && !sheetOpen() ? placed.whole : null;
  // (0.0.37) Its chat rising over it, or going down: it keeps (or takes back at once) its whole place, under the page and
  // seen through the hole while the chat moves over it, never a dark gap; above the chat (docked) or whole once it has
  // settled.
  if ((docked && was === true) || (!docked && topScreen() === 'appview' && was === false)) {
    appUnder(appsNow.shown, slotRect(), true);
    placing = setTimeout(placeApp, 430);
    return;
  }
  if (docked) { if (!sheetOpen()) placeApp(); placing = setTimeout(placeApp, 430); return; }   // (0.0.35: a sheet gone while docked: at once)
  if (topScreen() !== 'appview') appHide(true);
  else if (sheetOpen()) { if (placed && placed.id === appsNow.shown) appUnder(placed.id, placed.rect); else appHide(); }
  placing = setTimeout(placeApp, 430);
}
window.addEventListener('resize', () => { if (appsNow.shown) { clearTimeout(placing); placing = setTimeout(placeApp, 150); } });
document.addEventListener('visibilitychange', () => { if (appsNow.shown) placeApp(); });

async function openApp(id) {
  const known = (appsNow.list || []).find((a) => a.id === id);
  appsNow.shown = id;
  $('appview-title').textContent = known ? known.name : id;
  const running = appsNow.loaded.get(id);
  if (running && running.ready && appLooks.has(id)) { slotNote('', false); lookIn(id); }   // (0.0.37: its picture slides in with it)
  else { lookIn(null); slotNote('Opening\u2026', false); }
  if (topScreen() !== 'appview') push('appview');
  const r = await appLoad(id);
  if (appsNow.shown !== id) return r;
  if (!r.ok) { slotNote(r.text, true, r.again ? id : null); return r; }
  $('appview-title').textContent = r.app.name;
  appEvent(id, 'show');                              // (0.0.38: "Opening..." kept until its view is over it: placeApp)
  appsMoved();
  return r;
}
function slotNote(text, bad, again) {
  const n = $('app-slot-note');
  n.innerHTML = '';
  n.hidden = !text;
  if (!text) return;
  lookIn(null);                                      // (0.0.37: what it says, not how it looked)
  n.append(el('p', bad ? 'bad' : '', esc(text)));
  if (bad && appsNow.shown) {
    const keys = el('div', 'note-keys');
    if (again) {                                     // (0.0.38: a start that failed, tried again here)
      const t = el('button', 'pill', 'Try again');
      t.type = 'button';
      t.onclick = () => { buzz('light'); openApp(again); };
      keys.append(t);
    }
    const b = el('button', 'pill quiet', 'Its logs');
    b.type = 'button';
    b.onclick = () => openAppLogs(appsNow.shown);
    keys.append(b);
    n.append(keys);
  }
}

// ---- Apps: the list

$('open-apps').onclick = () => { push('apps'); drawApps(true); };
function drawAppsIfShown() {
  if (topScreen() === 'apps') drawApps(false);
  if (topScreen() === 'app-info' && appInfoOf) drawAppInfo(appInfoOf);
}
async function drawApps(read) {
  const box = $('app-list');
  const empty = $('apps-empty');
  const foot = $('apps-foot');
  if (!native) {
    box.hidden = true;
    empty.hidden = false;
    empty.innerHTML = '<p>Apps run in PocketGod\u2019s app on the phone, not in a browser.</p>';
    foot.textContent = '';
    return;
  }
  if (read || !appsNow.list) {
    const r = await appsRead();
    if (!r.ok) { box.hidden = true; empty.hidden = false; empty.innerHTML = `<p>${esc(r.text)}</p>`; return; }
  }
  const list = appsNow.list || [];
  box.innerHTML = '';
  box.hidden = !list.length;
  empty.hidden = !!list.length;
  if (!list.length) {                             // (as the chats' own empty card)
    empty.innerHTML = '';
    const say = el('div', 'say');
    say.append(el('p', 'big', 'No apps yet'), el('p', '', 'Ask your agent to make one. It shows here, ready to open.'));
    empty.append(say);
  }
  list.forEach((a, i) => {
    const state = appStateWord(a.id);
    const line = [state, a.problem ? 'Something is wrong with it' : a.about || a.version].filter(Boolean).join(' \u00b7 ');
    const b = el('button', 'row app-row', `${appIcon(a)}<span class="st-text"><span class="st-name">${esc(a.name)}</span><span class="st-line">${esc(line)}</span></span>`
      + (state ? '<span class="app-on" aria-hidden="true"></span>' : '') + '<svg aria-hidden="true" class="chev"><use href="#i-next"/></svg>');
    b.type = 'button';
    b.setAttribute('aria-label', `${a.name}${a.version ? ', ' + a.version : ''}${state ? ', ' + state.toLowerCase() : ''}`);
    b.onclick = () => { buzz('light'); openApp(a.id); };
    box.append(b);
    enter(b, i);
  });
  const where = IOS ? 'On My iPhone \u203a PocketGod \u203a Apps' : 'PocketGod \u203a Apps, in the Files app';
  foot.textContent = `Each keeps running until you unload it. They are in ${where}.`;
}
function appIcon(a) {
  const glyph = a.icon || (a.name || a.id).slice(0, 1).toUpperCase();
  return `<span class="app-icon"${a.color ? ` style="background:${esc(a.color)}"` : ''} aria-hidden="true">${esc(glyph)}</span>`;
}

// ---- an app's own page: what it is, what it may use, the model it thinks with, its logs; unload, reload, remove

let appInfoOf = null;
$('app-more').onclick = () => { if (appsNow.shown) { appInfoOf = appsNow.shown; push('app-info'); drawAppInfo(appInfoOf); } };
/* Open again from its files, in its view if that is where it is. */
async function reloadApp(id) {
  const there = appsNow.shown === id && topScreen() === 'appview';
  if (there) { appHide(); slotNote('Opening again\u2026', false); }
  const r = await appReload(id);
  if (appsNow.shown !== id || topScreen() !== 'appview') return r;
  if (!r.ok) { slotNote(r.text, true, r.again ? id : null); return r; }
  appEvent(id, 'show');
  appsMoved();
  return r;
}
$('app-reload').onclick = () => { if (appsNow.shown) { buzz('light'); reloadApp(appsNow.shown); } };
$('app-chat').onclick = () => { if (appsNow.shown) { buzz('light'); openAppChat(appsNow.shown); } };

// ---- (0.0.35) a chat in every plugin: PocketGod's own chat, docked under the plugin, its agent told where it is

/* The plugin's chat: the one it had (kept on the phone: appChats, {<id>: {ep, chat, title}}), else a new one with
   whichever agent (and model) was last chosen for a new chat, as the New chat sheet would start it. */
function openAppChat(id) {
  const kept = store.get('appChats', {})[id];
  if (kept && endpoint(kept.ep) && !unfenced(endpoint(kept.ep))) { openChat(kept.ep, kept.chat || null, kept.title || '', false, id); return; }
  const agents = agentChoices().filter((a) => !a.off);
  const last = store.get('lastAgent', null);
  const agent = agents.some((a) => a.key === last) ? last : agents.length ? agents[0].key : '';
  const models = modelChoices(agent);
  const x = models.find((y) => y.key === store.get('lastModel', null)) || models[0] || null;
  if (agent) newChat(agent, x, id);
  else if (x) newChat(x.ep, null, id);
  else editEndpoint(null);                          // (nothing to chat with yet: adding one, as New chat does)
}
/* Kept as the plugin's chat, once it has an id (its first message) and as it is named. */
function keepAppChat() {
  if (!cur || !cur.app || !cur.chat) return;
  const all = store.get('appChats', {});
  all[cur.app] = { ep: cur.ep.id, chat: cur.chat, title: cur.title || '' };
  store.set('appChats', all);
}
/* What a plugin's chat tells its agent with each message, before the message: where it is (the plugin, and
   what it is), what is in sight of its screen now, what the plugin says is open (pocketgod.context), what it can do
   for them there (its actions), and its last lines of logs; in a <pocketgod-plugin> block the chat never shows
   (userText takes it out). */
async function appSituation(id) {
  const name = appName(id);
  const a = (appsNow.list || []).find((x) => x.id === id) || {};
  const d = appsNow.loaded.has(id) ? await appDrive(id, { situation: true }, 4000) : { ok: false, text: 'it isn\u2019t running' };
  const s = d.ok && d.value && typeof d.value === 'object' ? d.value : null;
  const cut = (t, n) => { t = String(t == null ? '' : t); return t.length > n ? `${t.slice(0, n)}\n(\u2026 cut here)` : t; };
  const at = new Date();
  const when = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const q = (t) => String(t).replace(/["<>]/g, '');
  const out = [`<pocketgod-plugin id="${q(id)}" name="${q(name)}" at="${when}">`,
    `This message comes from the chat of ${name}, a plugin housed in PocketGod on the user's phone${a.about ? ` (${a.about})` : ''}. `
    + `${name} is open above the chat: they see it as you read this.`];
  if (s) {
    const away = [s.above ? `${s.above} ${s.above === 1 ? 'line' : 'lines'} above` : '', s.below ? `${s.below} ${s.below === 1 ? 'line' : 'lines'} below` : ''].filter(Boolean).join(', ');
    out.push(`In sight on its screen${away ? ` (${away}, out of sight: phone_app_look reads them)` : ''}:`, cut(s.seen, 1800));
    if (s.context != null) out.push(`What ${name} says is open:`, cut(JSON.stringify(s.context), 1500));
    if (Array.isArray(s.actions) && s.actions.length) {
      out.push(`What it can do for them, as you run it (phone_app_do {"id": "${q(id)}", "actions": [{"call": "<name>", "args": {...}}]}):`,
        cut(s.actions.map((x) => `- ${x.name}${x.about ? ': ' + x.about : ''}`).join('\n'), 1200));
    }
  } else out.push(`${name} didn't say what it shows (${d.text || 'no answer'}): phone_app_look reads its screen.`);
  const logs = (appsNow.logs[id] || []).slice(-6);
  if (logs.length) out.push('Its last lines in its logs:', cut(logs.join('\n'), 600));
  out.push(`Answer about what they see in ${name}; when they ask for something there, do it in ${name} with those tools.`, '</pocketgod-plugin>');
  return out.join('\n');
}
async function drawAppInfo(id) {
  const a = (appsNow.loaded.get(id) || {}).app || (appsNow.list || []).find((x) => x.id === id) || await appRead(id);
  $('app-info-title').textContent = a.name;
  $('app-info-large').textContent = a.name;
  const top = $('app-info-top');
  top.innerHTML = '';
  const head = el('div', 'row app-row app-head', `${appIcon(a)}<span class="st-text"><span class="st-name">${esc([a.version, appStateWord(id) || 'Not running'].filter(Boolean).join(' \u00b7 '))}</span><span class="st-line">${esc(a.about || `Apps/${id}/`)}</span></span>`);
  top.append(head);
  if (a.problem) top.append(el('div', 'row', `<span class="bad">${esc(a.problem)}</span>`));
  const err = appsNow.last[id];
  const logs = el('button', 'row app-row app-logs-row', `${icon('file')}<span class="st-text"><span class="st-name">Logs</span><span class="st-line">${esc(err ? `Last error, ${new Date(err.at).toLocaleTimeString()}: ${err.text}` : 'What it said: its console, its errors')}</span></span><svg aria-hidden="true" class="chev"><use href="#i-next"/></svg>`);
  logs.type = 'button';
  logs.onclick = () => openAppLogs(id);
  top.append(logs);
  const run = $('app-info-run');
  run.innerHTML = '';
  const loaded = appsNow.loaded.has(id);
  const again = el('button', 'row link', loaded ? 'Reload' : 'Open');
  again.type = 'button';
  again.onclick = () => { pop(); if (loaded) reloadApp(id); };
  run.append(again);
  if (loaded) {
    const un = el('button', 'row link', 'Unload');
    un.type = 'button';
    un.onclick = () => { buzz('light'); appUnload(id); while (screens.length > 1 && topScreen() !== 'apps') pop(); drawAppsIfShown(); };
    run.append(un);
  }
  // the model it thinks with (pocketgod.ask)
  const models = endpoints().filter((e) => e.kind === 'chat');
  const mbox = $('app-info-model');
  const chosen = appSet(id).model || '';
  $('app-info-model-head').hidden = mbox.hidden = !models.length;
  if (models.length) {
    const rows = [{ key: '', name: `PocketGod chooses (${models[0].name})` }].concat(models.map((m) => ({ key: m.id, name: m.name })));
    radios(mbox, rows, models.some((m) => m.id === chosen) ? chosen : '', (k) => { const s = appSet(id); s.model = k; appSave(id, s); drawAppInfo(id); });
  }
  // what it may use
  const g = $('app-info-levels');
  g.innerHTML = '';
  for (const item of APP_ITEMS) {
    const v = appLevel(id, item);
    const r = el('div', 'row level-row', `<span class="nm">${esc(ITEMS[item].name)}</span>`);
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', ITEMS[item].name);
    for (const [lv, nm] of item === 'camera' ? [['off', 'Off'], ['ask', 'Ask']] : [['off', 'Off'], ['ask', 'Ask'], ['on', 'On']]) {
      const b = el('button', 'seg-b' + (lv === v ? ' on' : ''), nm);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(lv === v));
      b.onclick = () => { if (lv !== v) { buzz('select'); setAppLevel(id, item, lv); drawAppInfo(id); } };
      seg.append(b);
    }
    r.append(seg);
    g.append(r);
  }
  $('app-remove').onclick = async () => {
    const yes = await confirmSheet(`Remove ${a.name}?`, 'It goes to PocketGod\u2019s Trash, with what it kept and its logs: nothing is deleted.', 'Remove', 'Keep it');
    if (!yes) return;
    const r = await appRemove(id);
    if (!r.ok) { $('app-info-note').textContent = r.text; return; }
    while (screens.length > 1 && topScreen() !== 'apps') pop();
    if (topScreen() !== 'apps') push('apps');
    drawApps(true);
  };
  $('app-info-note').textContent = '';
}
async function appRemove(id) {
  const name = appName(id);
  appUnload(id, true);
  const r = await phoneFiles('trash', { path: `Apps/${id}` }, 30000);
  if (r.ok) { delete appsNow.actions[id]; delete appsNow.last[id]; if (appsNow.list) appsNow.list = appsNow.list.filter((a) => a.id !== id); }
  return { ok: !!r.ok, text: r.ok ? `${name} is in PocketGod's Trash now (with what it kept and its logs).` : (r.text || 'It couldn\'t be moved to the Trash.') };
}
/* A yes or a no, in the asking sheet: whether to do something that can't be taken back here. */
function confirmSheet(title, what, yesWord, noWord) {
  return new Promise((resolve) => {
    if (asking) asking.resolve(false);
    let done = false;
    const finish = (v) => { if (done) return; done = true; if (asking && asking.resolve === finish) { clearTimeout(asking.timer); asking = null; } closeSheet(); resolve(v); };
    asking = { resolve: finish, timer: setTimeout(() => finish(false), 60000) };
    $('ask-icon').innerHTML = icon('x');
    $('ask-title').textContent = title;
    $('ask-what').textContent = what;
    $('ask-what').hidden = !what;
    $('ask-note').textContent = '';
    label($('ask-yes'), yesWord);
    label($('ask-no'), noWord);
    $('ask-always').hidden = true;
    $('ask-yes').onclick = () => { buzz('success'); finish(true); };
    $('ask-no').onclick = () => { buzz('select'); finish(false); };
    openSheet('ask-sheet');
  });
}

// ---- its logs: kept in its folder (logs/<day>.log) and the last 400 lines here

const logQueue = {};
const logsMade = new Set();
let logTimer = null;
function dayOf(d) { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }
function appLog(id, level, text) {
  const d = new Date();
  const p = (n, k) => String(n).padStart(k || 2, '0');
  const lv = (['log', 'info', 'warn', 'error', 'debug'].includes(level) ? level : 'log').toUpperCase();
  const line = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)} ${lv.padEnd(5)} ${String(text).replace(/\r?\n/g, '\n      ')}`;
  const kept = appsNow.logs[id] = appsNow.logs[id] || [];
  kept.push(line);
  if (kept.length > 400) kept.splice(0, kept.length - 400);
  if (lv === 'ERROR') appsNow.last[id] = { at: Date.now(), text: plain(text, 300) };
  (logQueue[id] = logQueue[id] || []).push(line);
  if (!logTimer) logTimer = setTimeout(flushLogs, 400);
  logToComputer(`app-${id}`, dayOf(d), line);           // (0.0.38: kept on the computer too)
  if (logsOf === id && sheet === 'app-logs-sheet') drawAppLogs();
}
async function flushLogs() {
  logTimer = null;
  const day = dayOf(new Date());
  for (const id of Object.keys(logQueue)) {
    const lines = logQueue[id];
    delete logQueue[id];
    if (!lines || !lines.length) continue;
    const there = await phoneFiles('stat', { path: `Apps/${id}` });   // (0.0.34: a folder deleted isn't made again by its logs)
    if (!there.ok || !there.dir) { logsMade.delete(id); continue; }
    if (!logsMade.has(id)) { await phoneFiles('mkdir', { path: `Apps/${id}/logs` }); logsMade.add(id); }
    await phoneFiles('write', { path: `Apps/${id}/logs/${day}.log`, text: lines.join('\n') + '\n', append: true });
  }
}
/* Its log's last lines (today's file, else its newest), for agents and for you. */
async function appLogTail(id, most) {
  await flushLogs();
  const l = await phoneFiles('list', { path: `Apps/${id}/logs` });
  const files = ((l.ok && l.entries) || []).filter((e) => !e.dir && /^\d{4}-\d\d-\d\d\.log$/.test(e.name)).map((e) => e.name).sort();
  if (!files.length) return { ok: true, text: '', file: '' };
  const name = files[files.length - 1];
  const r = await phoneFiles('read', { path: `Apps/${id}/logs/${name}`, max: 400000 });
  if (!r.ok) return { ok: false, text: r.text || 'Its log couldn\'t be read.' };
  const lines = String(r.text || '').replace(/\n$/, '').split('\n');
  return { ok: true, text: lines.slice(-most).join('\n'), file: `Apps/${id}/logs/${name}`, cut: lines.length > most };
}
let logsOf = null;
async function openAppLogs(id) {
  logsOf = id;
  $('app-logs-title').textContent = `${appName(id)}\u2019s logs`;
  if (!(appsNow.logs[id] || []).length) {
    const t = await appLogTail(id, 300);
    if (t.ok && t.text) appsNow.logs[id] = t.text.split('\n');
  }
  drawAppLogs();
  openSheet('app-logs-sheet');
}
function drawAppLogs() {
  const lines = appsNow.logs[logsOf] || [];
  const pre = $('app-logs-text');
  pre.textContent = lines.length ? lines.join('\n') : 'Nothing yet: what it writes to its console, and its errors, show here.';
  pre.classList.toggle('none', !lines.length);
  $('app-logs-where').textContent = `In its folder: Apps/${logsOf}/logs/, a file a day.${native && computerHasLogs
    ? ` Your computer keeps a copy: PocketGod's logs, phone/app-${logsOf}.` : ''}`;                  // (0.0.38)
  requestAnimationFrame(() => { const b = pre.closest('.sheet-body'); if (b) b.scrollTop = b.scrollHeight; });
}
$('app-logs-copy').onclick = async () => {
  const text = (appsNow.logs[logsOf] || []).join('\n');
  try { await navigator.clipboard.writeText(text); label($('app-logs-copy'), 'Copied'); buzz('success'); } catch { label($('app-logs-copy'), 'Couldn\u2019t copy'); }
  setTimeout(() => label($('app-logs-copy'), 'Copy'), 1500);
};
$('app-logs-done').onclick = () => closeSheet();

// ---- its alert, confirm and prompt, in PocketGod's sheet (its view hidden meanwhile)

let dialogNow = null;
function appDialog(e) {
  if (dialogNow) toApps('dialog', { dialog: dialogNow.dialog, yes: false, text: '' });
  dialogNow = { dialog: e.dialog, type: e.type };
  $('app-dialog-title').textContent = appName(e.id);
  $('app-dialog-text').textContent = String(e.text || '');
  const input = $('app-dialog-input');
  $('app-dialog-field').hidden = e.type !== 'prompt';
  input.value = e.type === 'prompt' ? String(e.value || '') : '';
  $('app-dialog-no').hidden = e.type === 'alert';
  label($('app-dialog-yes'), 'OK');
  $('app-dialog-yes').onclick = () => answerDialog(true);
  $('app-dialog-no').onclick = () => answerDialog(false);
  openSheet('app-dialog-sheet');
  if (e.type === 'prompt') setTimeout(() => input.focus(), 350);
}
function answerDialog(yes) {
  const d = dialogNow;
  dialogNow = null;
  if (d) toApps('dialog', { dialog: d.dialog, yes: !!yes, text: d.type === 'prompt' && yes ? $('app-dialog-input').value : '' });
  closeSheet();
}
/* (put away another way: no) */
function dialogGone() { if (dialogNow) answerDialog(false); }

// ---- its lists, dates, times and colors: PocketGod's own pickers (0.0.31), the same on both phones

/* A tap on one of its lists (<select>) or its date, time, date-and-time, month, week or color fields comes here
   (src/app-bridge.js: pick {kind, name, required, value, min, max, step} or {kind: 'list', multiple, options: [{text,
   on, off, group}]}): on Android an app may run in a process of its own, where Android's own pickers can't open, so
   both phones show PocketGod's. Its answer is what goes in the field (the options' numbers, for a list), or no: put
   away, nothing changes. A list of one choice, a date, a month and a week are chosen with one tap; the rest with Done. */
const PICK_KINDS = ['list', 'date', 'time', 'datetime-local', 'month', 'week', 'color'];
const PICK_TITLE = { date: 'Date', time: 'Time', 'datetime-local': 'Date and time', month: 'Month', week: 'Week', color: 'Color' };
const PICK_BOX = '<svg class="radio box" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="m7.6 12.4 3 3 5.8-6.4"/></svg>';
let pickNow = null;
const pad2 = (n) => String(n).padStart(2, '0');
const yearOf = (y) => String(y).padStart(4, '0');
function ymdOf(d) { return `${yearOf(d.getFullYear())}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
/* A day, in the year it names (setFullYear: so a day past a month's end, or the year 0099, falls where it should). */
function dateAt(y, m, d) { const x = new Date(2000, 0, 1); x.setFullYear(y, m, d); return x; }
function dateOf(s) {
  const m = /^(\d{4,6})-(\d{2})-(\d{2})/.exec(String(s || ''));
  if (!m) return null;
  const d = dateAt(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : null;
}
/* The week's first day where the phone is set (Intl's week, else Sunday where most calendars start it). */
function firstWeekday() {
  try {
    const l = new Intl.Locale(navigator.language || 'en-US');
    const w = l.weekInfo || (typeof l.getWeekInfo === 'function' ? l.getWeekInfo() : null);
    if (w && w.firstDay) return w.firstDay % 7;
  } catch { /* an older browser */ }
  const region = ((navigator.language || 'en-US').split('-')[1] || 'US').toUpperCase();
  return ['US', 'CA', 'MX', 'BR', 'JP', 'KR', 'TW', 'HK', 'IL', 'PH', 'IN', 'ZA'].includes(region) ? 0 : 1;
}
function uses12h() {
  try { const o = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions(); return o.hour12 === true || o.hourCycle === 'h12' || o.hourCycle === 'h11'; } catch { return false; }
}
function dayPeriod(h) {
  try { const p = new Intl.DateTimeFormat(undefined, { hour: 'numeric', hour12: true }).formatToParts(new Date(2026, 0, 1, h)).find((x) => x.type === 'dayPeriod'); if (p) return p.value; } catch { /* below */ }
  return h < 12 ? 'AM' : 'PM';
}
/* ISO weeks: Monday to Sunday, week 1 the one with 4 January. */
function isoWeekOf(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const y = t.getUTCFullYear();
  return [y, Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7)];
}
function isoWeekStart(y, w) { const j = dateAt(y, 0, 4); return dateAt(y, 0, 4 - ((j.getDay() || 7) - 1) + (w - 1) * 7); }
function isoWeeks(y) { return isoWeekOf(dateAt(y, 11, 28))[1]; }
const weekValue = (y, w) => `${yearOf(y)}-W${pad2(w)}`;
/* Within the field's min and max (as the field writes them: its own kind of value, which compare as words). */
function pickInside(p, v, cut) {
  const lo = cut ? p.min.slice(0, cut) : p.min, hi = cut ? p.max.slice(0, cut) : p.max;
  return (!lo || v >= lo) && (!hi || v <= hi);
}
function pickTimeNow(p) {
  const d = new Date();
  const step = p.minuteStep || 1;
  return `${pad2(d.getHours())}:${pad2(Math.floor(d.getMinutes() / step) * step)}${p.seconds ? ':' + pad2(d.getSeconds()) : ''}`;
}
function pickTime(p) { const t = p.parts; return `${pad2(t.h)}:${pad2(t.m)}${p.seconds ? ':' + pad2(t.s) : ''}`; }
function shownDate(s, o) { const d = dateOf(s); return d ? d.toLocaleDateString(undefined, o || { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : ''; }
function shownTime(t) { const [h, m, s] = t.split(':').map(Number); const d = new Date(2026, 0, 1, h, m, s || 0); return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: t.length > 5 ? '2-digit' : undefined }); }

function appPick(app, a) {
  const kind = String(a.kind || '');
  if (!PICK_KINDS.includes(kind)) return Promise.resolve({ ok: false, text: `PocketGod has no picker for ${plain(kind, 40) || 'that'}.` });
  if (appsNow.shown !== app.id || topScreen() !== 'appview') return Promise.resolve({ ok: false, text: 'Its view isn\u2019t showing.', code: 'hidden' });
  if (pickNow) pickGone();
  return new Promise((resolve) => {
    pickNow = pickState(kind, a, resolve);
    drawAppPick();
    openSheet('app-pick-sheet');
    const on = $('app-pick-body').querySelector('.pick-row.on') || $('app-pick-body').querySelector('.pick-row.now');
    if (on) requestAnimationFrame(() => { const b = $('app-pick-body'); b.scrollTop = Math.max(0, on.offsetTop - b.clientHeight / 2); });
  });
}
function pickState(kind, a, resolve) {
  const p = { kind, resolve, name: plain(a.name, 40), required: !!a.required, mode: '', note: '' };
  if (kind === 'list') {
    p.multiple = !!a.multiple;
    p.options = (Array.isArray(a.options) ? a.options : []).slice(0, 1000).map((o, i) => ({ i, text: plain(o && o.text, 120), on: !!(o && o.on), off: !!(o && o.off), group: plain(o && o.group, 80) }));
    return p;
  }
  if (kind === 'color') {
    p.value = /^#[0-9a-f]{6}$/i.test(String(a.value || '')) ? String(a.value).toLowerCase() : '#000000';
    p.was = p.value;
    return p;
  }
  p.min = String(a.min || '');
  p.max = String(a.max || '');
  const step = Number(a.step);
  p.seconds = (kind === 'time' || kind === 'datetime-local') && step > 0 && step % 60 !== 0;
  p.minuteStep = step >= 60 && step % 60 === 0 ? Math.min(60, step / 60) : 1;
  const v = String(a.value || '');
  if (kind === 'date') p.day = dateOf(v) && /^\d{4,6}-\d{2}-\d{2}$/.test(v) ? v : '';
  if (kind === 'datetime-local') {
    const m = /^(\d{4,6}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)/.exec(v);
    p.day = m && dateOf(m[1]) ? m[1] : '';
    p.time = m ? m[2] : '';
  }
  if (kind === 'time') p.time = /^\d{2}:\d{2}(:\d{2})?/.test(v) ? v.slice(0, p.seconds ? 8 : 5) : '';
  if (kind === 'month') p.monthValue = /^\d{4,6}-\d{2}$/.test(v) ? v : '';
  if (kind === 'week') p.weekValue = /^\d{4,6}-W\d{2}$/.test(v) ? v : '';
  const [h, mi, s] = (p.time || pickTimeNow(p)).split(':').map(Number);
  p.parts = { h, m: mi - (mi % p.minuteStep), s: s || 0 };
  const from = dateOf(p.day) || (p.monthValue && dateOf(p.monthValue + '-01'))
    || (p.weekValue && isoWeekStart(Number(p.weekValue.slice(0, -4)), Number(p.weekValue.slice(-2)))) || dateOf(p.min) || new Date();
  const now = new Date();
  const base = !p.day && !p.monthValue && !p.weekValue && pickInside(p, ymdOf(now), 10) ? now : from;
  p.y = base.getFullYear();
  p.m = base.getMonth();
  return p;
}
function pickDone(value) {
  const p = pickNow;
  pickNow = null;
  if (p) p.resolve({ ok: true, value });
  closeSheet();
}
function pickGone() {
  const p = pickNow;
  pickNow = null;
  if (p) p.resolve({ ok: false, text: 'Put away: nothing chosen.', code: 'cancelled' });
}
function pickNote(text) {
  const n = $('app-pick-body').querySelector('.pick-note');
  if (n) { n.textContent = text; n.classList.toggle('bad', !!text); }
  if (text) buzz('error');
}
/* The sheet, for what is being picked; drawn again whole as the month or year shown changes. */
function drawAppPick() {
  const p = pickNow;
  if (!p) return;
  const body = $('app-pick-body');
  const top = body.scrollTop;
  body.innerHTML = '';
  $('app-pick-title').textContent = p.name || (p.kind === 'list' ? (p.multiple ? 'Choose any' : 'Choose one') : PICK_TITLE[p.kind]);
  $('app-pick-done').hidden = (p.kind === 'list' && !p.multiple) || p.kind === 'date' || p.kind === 'month' || p.kind === 'week';
  if (p.kind === 'list') return drawPickList(body, p);
  if (p.kind === 'color') return drawPickColor(body, p);
  const now = el('p', 'pick-now');
  now.setAttribute('role', 'status');
  body.append(now);
  if (p.kind === 'date' || p.kind === 'datetime-local') body.append(pickCalendar(p));
  if (p.kind === 'month') body.append(pickMonths(p, (v) => { p.monthValue = v; drawAppPick(); buzz('select'); setTimeout(() => pickDone(v), 160); }));
  if (p.kind === 'week') body.append(pickWeeks(p));
  if (p.kind === 'time' || p.kind === 'datetime-local') body.append(pickWheels(p));
  const tools = el('div', 'pick-tools');
  const today = el('button', 'pill quiet', p.kind === 'month' ? 'This month' : p.kind === 'week' ? 'This week' : p.kind === 'date' ? 'Today' : 'Now');
  today.type = 'button';
  today.onclick = () => pickToday(p);
  tools.append(today);
  if (!p.required) {
    const clear = el('button', 'pill quiet', 'Clear');
    clear.type = 'button';
    clear.onclick = () => pickDone('');
    tools.append(clear);
  }
  body.append(tools, el('p', 'foot pick-note'));
  pickSaid(p);
  body.scrollTop = top;
}
/* What is chosen so far, in words, above the picker. */
function pickSaid(p) {
  const n = $('app-pick-body').querySelector('.pick-now');
  if (!n) return;
  let t = '';
  if (p.kind === 'date') t = p.day ? shownDate(p.day) : 'No date chosen';
  if (p.kind === 'time') t = shownTime(pickTime(p));
  if (p.kind === 'datetime-local') t = (p.day ? shownDate(p.day, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'Choose a day') + ', ' + shownTime(pickTime(p));
  if (p.kind === 'month') t = p.monthValue ? dateOf(p.monthValue + '-01').toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'No month chosen';
  if (p.kind === 'week') t = p.weekValue ? `Week ${Number(p.weekValue.slice(-2))}, ${Number(p.weekValue.slice(0, -4))}` : 'No week chosen';
  n.textContent = t;
}
function pickToday(p) {
  const d = new Date();
  if (p.kind === 'date') { const v = ymdOf(d); if (!pickInside(p, v)) return pickNote(pickRange(p)); p.day = v; p.y = d.getFullYear(); p.m = d.getMonth(); drawAppPick(); return setTimeout(() => pickDone(v), 160); }
  if (p.kind === 'month') { const v = ymdOf(d).slice(0, 7); if (!pickInside(p, v)) return pickNote(pickRange(p)); return pickDone(v); }
  if (p.kind === 'week') { const [y, w] = isoWeekOf(d); const v = weekValue(y, w); if (!pickInside(p, v)) return pickNote(pickRange(p)); return pickDone(v); }
  const [h, m, s] = pickTimeNow(p).split(':').map(Number);
  p.parts = { h, m, s: s || 0 };
  if (p.kind === 'datetime-local') { p.day = ymdOf(d); p.y = d.getFullYear(); p.m = d.getMonth(); }
  drawAppPick();
}
function pickRange(p) {
  const say = (v) => (p.kind === 'date' ? shownDate(v, { month: 'short', day: 'numeric', year: 'numeric' }) : p.kind === 'time' ? shownTime(v.slice(0, 8)) : v.replace('T', ' '));
  if (p.min && p.max) return `It takes ${say(p.min)} to ${say(p.max)}.`;
  return p.min ? `It takes ${say(p.min)} or later.` : `It takes ${say(p.max)} or earlier.`;
}
$('app-pick-no').onclick = () => closeSheet();
$('app-pick-done').onclick = () => {
  const p = pickNow;
  if (!p) return;
  if (p.kind === 'list') return pickDone(p.options.filter((o) => o.on).map((o) => o.i));
  if (p.kind === 'color') return pickDone(p.value);
  if (p.kind === 'time') { const t = pickTime(p); return pickInside(p, t) ? pickDone(t) : pickNote(pickRange(p)); }
  if (p.kind === 'datetime-local') {
    if (!p.day) return pickNote('Choose a day first.');
    const v = `${p.day}T${pickTime(p)}`;
    return pickInside(p, v) ? pickDone(v) : pickNote(pickRange(p));
  }
  return undefined;
};
function pickArrow(dir, what, go) {
  const b = el('button', 'pick-arrow', `<svg aria-hidden="true"><use href="#i-${dir}"/></svg>`);
  b.type = 'button';
  b.setAttribute('aria-label', what);
  b.onclick = () => { buzz('select'); go(); };
  return b;
}
function drawPickList(body, p) {
  let group = null, title = null;
  for (const o of p.options) {
    if (!group || o.group !== title) {
      title = o.group;
      if (title) body.append(el('p', 'sheet-section', esc(title)));
      group = el('div', 'group');
      group.setAttribute('role', p.multiple ? 'group' : 'radiogroup');
      body.append(group);
    }
    const b = pressable(el('div', 'model pick-row' + (o.on ? ' on' : '') + (o.off ? ' off' : '')), p.multiple ? 'checkbox' : 'radio');
    b.setAttribute('aria-checked', String(o.on));
    b.innerHTML = `${p.multiple ? PICK_BOX : RADIO}<span class="nm">${esc(o.text || '\u00a0')}</span>`;
    if (o.off) b.setAttribute('aria-disabled', 'true');
    else b.onclick = () => {
      buzz('select');
      if (p.multiple) { o.on = !o.on; b.classList.toggle('on', o.on); b.setAttribute('aria-checked', String(o.on)); return; }
      for (const x of p.options) x.on = x === o;
      for (const k of body.querySelectorAll('.pick-row')) { k.classList.toggle('on', k === b); k.setAttribute('aria-checked', String(k === b)); }
      setTimeout(() => { if (pickNow === p) pickDone([o.i]); }, 160);
    };
    group.append(b);
  }
  if (!p.options.length) body.append(el('p', 'foot', 'It has nothing to choose from.'));
}
function pickCalendar(p) {
  const box = el('div', 'cal');
  const head = el('div', 'cal-head');
  const name = dateAt(p.y, p.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const title = el('button', 'cal-title', `${esc(name)}<svg aria-hidden="true" class="chev"><use href="#i-next"/></svg>`);
  title.type = 'button';
  title.setAttribute('aria-expanded', String(p.mode === 'months'));
  title.onclick = () => { buzz('select'); p.mode = p.mode === 'months' ? '' : 'months'; drawAppPick(); };
  const nav = el('span', 'cal-nav');
  const step = (k) => { p.m += k; if (p.m < 0) { p.m = 11; p.y--; } if (p.m > 11) { p.m = 0; p.y++; } drawAppPick(); };
  if (p.mode !== 'months') nav.append(pickArrow('back', 'The month before', () => step(-1)), pickArrow('next', 'The month after', () => step(1)));
  head.append(title, nav);
  box.append(head);
  if (p.mode === 'months') {
    box.append(pickMonths(p, (v, m) => { p.m = m; p.mode = ''; drawAppPick(); }));
    return box;
  }
  const first = firstWeekday();
  const week = el('div', 'cal-week');
  week.setAttribute('aria-hidden', 'true');
  for (let k = 0; k < 7; k++) week.append(el('span', '', esc(dateAt(2026, 0, 4 + ((first + k) % 7)).toLocaleDateString(undefined, { weekday: 'narrow' }))));
  const grid = el('div', 'cal-grid');
  const lead = (dateAt(p.y, p.m, 1).getDay() - first + 7) % 7;
  const days = dateAt(p.y, p.m + 1, 0).getDate();
  const today = ymdOf(new Date());
  for (let k = 0; k < lead; k++) grid.append(el('span', 'cal-pad'));
  for (let d = 1; d <= days; d++) {
    const v = `${yearOf(p.y)}-${pad2(p.m + 1)}-${pad2(d)}`;
    const b = el('button', 'cal-day' + (v === p.day ? ' on' : '') + (v === today ? ' today' : ''), String(d));
    b.type = 'button';
    b.setAttribute('aria-label', shownDate(v));
    b.setAttribute('aria-pressed', String(v === p.day));
    if (!pickInside(p, v, 10)) b.disabled = true;
    else b.onclick = () => {
      buzz('select');
      p.day = v;
      for (const k of grid.querySelectorAll('.cal-day')) { k.classList.toggle('on', k === b); k.setAttribute('aria-pressed', String(k === b)); }
      pickSaid(p);
      pickNote('');
      if (p.kind === 'date') setTimeout(() => { if (pickNow === p) pickDone(v); }, 160);
    };
    grid.append(b);
  }
  box.append(week, grid);
  return box;
}
/* A year (with the years either side, or one typed) and its twelve months. */
function pickYear(p) {
  const row = el('div', 'cal-year');
  const input = el('input');
  input.type = 'number';
  input.inputMode = 'numeric';
  input.min = '1';
  input.max = '275760';
  input.value = String(p.y);
  input.setAttribute('aria-label', 'Year');
  input.onchange = () => { const y = Math.round(Number(input.value)); if (y >= 1 && y <= 275760) { p.y = y; drawAppPick(); } else input.value = String(p.y); };
  row.append(pickArrow('back', 'The year before', () => { p.y--; drawAppPick(); }), input, pickArrow('next', 'The year after', () => { p.y++; drawAppPick(); }));
  return row;
}
function pickMonths(p, chosen) {
  const box = el('div', p.kind === 'month' ? 'cal' : 'cal-months');
  box.append(pickYear(p));
  const grid = el('div', 'cal-month-grid');
  for (let m = 0; m < 12; m++) {
    const v = `${yearOf(p.y)}-${pad2(m + 1)}`;
    const on = p.kind === 'month' ? v === p.monthValue : (p.day ? p.day.startsWith(v) : m === p.m);
    const b = el('button', 'cal-month' + (on ? ' on' : ''), esc(dateAt(2026, m, 1).toLocaleDateString(undefined, { month: 'short' })));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on));
    if (!pickInside(p, v, 7)) b.disabled = true;
    else b.onclick = () => { buzz('select'); chosen(v, m); };
    grid.append(b);
  }
  box.append(grid);
  return box;
}
function pickWeeks(p) {
  const box = el('div', 'cal-weeks');
  box.append(pickYear(p));
  const group = el('div', 'group');
  group.setAttribute('role', 'radiogroup');
  const short = { month: 'short', day: 'numeric' };
  const thisWeek = weekValue(...isoWeekOf(new Date()));
  for (let w = 1; w <= isoWeeks(p.y); w++) {
    const v = weekValue(p.y, w);
    const mon = isoWeekStart(p.y, w);
    const sun = dateAt(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    const b = pressable(el('div', 'model pick-row' + (v === p.weekValue ? ' on' : '') + (v === thisWeek ? ' now' : '')), 'radio');
    b.setAttribute('aria-checked', String(v === p.weekValue));
    b.innerHTML = `${RADIO}<span class="nm">Week ${w}</span><span class="tag">${esc(mon.toLocaleDateString(undefined, short))} \u2013 ${esc(sun.toLocaleDateString(undefined, short))}</span>`;
    if (!pickInside(p, v)) { b.classList.add('off'); b.setAttribute('aria-disabled', 'true'); }
    else b.onclick = () => {
      buzz('select');
      p.weekValue = v;
      for (const k of group.children) { k.classList.toggle('on', k === b); k.setAttribute('aria-checked', String(k === b)); }
      pickSaid(p);
      setTimeout(() => { if (pickNow === p) pickDone(v); }, 160);
    };
    group.append(b);
  }
  box.append(group);
  return box;
}
/* Hours, minutes (by the field's step), seconds where its step has them, and the part of the day where the phone
   tells the time in twelve hours: each a column to scroll and tap. */
function pickWheels(p) {
  const box = el('div', 'wheels');
  const twelve = uses12h();
  const t = p.parts;
  const column = (what, items, isOn, set) => {
    const c = el('div', 'wheel');
    c.setAttribute('role', 'listbox');
    c.setAttribute('aria-label', what);
    for (const [label, v] of items) {
      const b = el('button', 'wheel-item' + (isOn(v) ? ' on' : ''), esc(label));
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(isOn(v)));
      b.onclick = () => {
        buzz('select');
        set(v);
        for (const k of c.children) { const yes = k === b; k.classList.toggle('on', yes); k.setAttribute('aria-selected', String(yes)); }
        pickSaid(p);
        pickNote('');
      };
      c.append(b);
    }
    box.append(c);
  };
  const hours = [];
  for (let h = 0; h < 24; h++) if (!twelve || h < 12) hours.push([twelve ? String(h === 0 ? 12 : h) : pad2(h), h]);
  column('Hour', hours, (h) => (twelve ? t.h % 12 === h : t.h === h), (h) => { t.h = twelve ? (t.h >= 12 ? h + 12 : h) : h; });
  const minutes = [];
  for (let m = 0; m < 60; m += p.minuteStep) minutes.push([pad2(m), m]);
  column('Minute', minutes, (m) => t.m === m, (m) => { t.m = m; });
  if (p.seconds) {
    const seconds = [];
    for (let s = 0; s < 60; s++) seconds.push([pad2(s), s]);
    column('Second', seconds, (s) => t.s === s, (s) => { t.s = s; });
  }
  if (twelve) column('Part of the day', [[dayPeriod(9), 0], [dayPeriod(21), 12]], (x) => (t.h >= 12 ? 12 : 0) === x, (x) => { t.h = (t.h % 12) + x; });
  requestAnimationFrame(() => {
    for (const c of box.children) { const on = c.querySelector('.on'); if (on) c.scrollTop = on.offsetTop - c.offsetTop - c.clientHeight / 2 + on.offsetHeight / 2; }
  });
  return box;
}
/* Colors: a field of them, the hue, the saturation and the lightness to move, and its code to type. */
const PICK_HUES = [0, 25, 45, 60, 90, 140, 175, 200, 220, 255, 285, 325];
function hexHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = (max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}
function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
function drawPickColor(body, p) {
  const now = el('div', 'pick-color-now');
  const sw = el('span', 'pick-swatch-big', '<span class="was"></span><span class="is"></span>');
  sw.setAttribute('aria-hidden', 'true');
  sw.querySelector('.was').style.background = p.was;
  const hex = el('input', 'pick-hex');
  hex.type = 'text';
  hex.maxLength = 7;
  hex.spellcheck = false;
  hex.setAttribute('autocapitalize', 'off');
  hex.setAttribute('autocorrect', 'off');
  hex.setAttribute('aria-label', 'Its code');
  now.append(sw, hex);
  const field = el('div', 'pick-swatches');
  field.setAttribute('role', 'radiogroup');
  field.setAttribute('aria-label', 'Colors');
  const all = [];
  for (let k = 0; k < 12; k++) { const v = Math.round(255 * (1 - k / 11)).toString(16).padStart(2, '0'); all.push('#' + v + v + v); }
  for (const l of [78, 58, 40]) for (const h of PICK_HUES) all.push(hslHex(h, 82, l));
  const sliders = el('div', 'pick-sliders');
  const range = (what, max) => {
    const row = el('label', '', `<span>${what}</span>`);
    const r = el('input');
    r.type = 'range';
    r.min = '0';
    r.max = String(max);
    row.append(r);
    sliders.append(row);
    return r;
  };
  const hue = range('Hue', 359), sat = range('Saturation', 100), light = range('Lightness', 100);
  const set = (v, from) => {
    p.value = v;
    sw.querySelector('.is').style.background = v;
    if (from !== 'hex') hex.value = v;
    if (from !== 'slider') { const [h, s, l] = hexHsl(v); hue.value = String(h); sat.value = String(s); light.value = String(l); }
    for (const b of field.children) { const yes = b.dataset.v === v; b.classList.toggle('on', yes); b.setAttribute('aria-checked', String(yes)); }
  };
  for (const v of all) {
    const b = el('button', 'pick-swatch');
    b.type = 'button';
    b.dataset.v = v;
    b.style.background = v;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', v);
    b.onclick = () => { buzz('select'); set(v); };
    field.append(b);
  }
  for (const r of [hue, sat, light]) r.oninput = () => set(hslHex(Number(hue.value), Number(sat.value), Number(light.value)), 'slider');
  hex.oninput = () => { const m = /^#?([0-9a-f]{6})$/i.exec(hex.value.trim()); if (m) set('#' + m[1].toLowerCase(), 'hex'); };
  hex.onchange = () => { hex.value = p.value; };
  body.append(now, field, sliders);
  set(p.value);
}

// ---- what an app says to PocketGod (its app hands it here: pgApp), and what happens to its view (pgAppEvent)

const driving = new Map();
let drives = 0;
window.pgApp = (id, said) => {
  let m;
  try { m = typeof said === 'string' ? JSON.parse(said) : said; } catch { return; }
  if (!m || typeof m !== 'object' || !APP_ID.test(String(id))) return;
  const a = m.args && typeof m.args === 'object' ? m.args : {};
  const req = typeof m.req === 'string' ? m.req.slice(0, 40) : '';
  switch (m.op) {
    case 'ready': appsNow.actions[id] = []; appReady(id, true); return;
    case 'loaded': return;
    case 'log': appLog(id, String(a.level || 'log'), String(a.text || '').slice(0, 8000)); return;
    case 'actions': appsNow.actions[id] = (Array.isArray(a.list) ? a.list : []).slice(0, 60).map((x) => ({ name: plain(x && x.name, 60), about: plain(x && x.about, 160) })); return;
    case 'driven': { const f = driving.get(String(a.req)); if (f) { driving.delete(String(a.req)); f({ ok: a.ok !== false, text: String(a.text || ''), value: a.value }); } return; }
    case 'close': if (appsNow.shown === id && topScreen() === 'appview') pop(); if (req) appAnswer(id, req, { ok: true }); return;
  }
  if (!req) return;
  appAsked(id, String(m.op || ''), a, req).then((x) => appAnswer(id, req, x), (e) => appAnswer(id, req, { ok: false, text: (e && e.message) || String(e) }));
};
window.pgAppEvent = (e) => {
  if (!e || typeof e !== 'object' || !APP_ID.test(String(e.id || ''))) return;
  const id = e.id;
  if (e.kind === 'missing') {
    appLog(id, 'error', `Not in its folder: ${String(e.path || '').slice(0, 300)} (asked for, not there)`);
    const w = appsNow.loaded.get(id);
    if (w && !w.ready && e.main) appReady(id, false, `${w.app.name} has no ${String(e.path || w.app.entry).replace(/^\/+/, '')} in its folder.`);
  } else if (e.kind === 'failed') {
    appLog(id, 'error', `It couldn't open: ${String(e.text || '').slice(0, 500)}`);
    const w = appsNow.loaded.get(id);
    if (w && !w.ready) appReady(id, false, `${w.app.name} couldn't open: ${plain(e.text, 200)}`);
  } else if (e.kind === 'gone') {
    appLog(id, 'error', 'Its view stopped (the phone took back its memory, or it crashed): opened again, it starts afresh.');
    appsNow.loaded.delete(id);
    appLooks.delete(id);
    if (appsNow.shown === id && topScreen() === 'appview') { appHide(); slotNote('It stopped. Reload starts it again.', true); }
  } else if (e.kind === 'look') {                     // (0.0.37: its picture, for its slot)
    appLooked(id, e.src);
  } else if (e.kind === 'line') {                     // (0.0.39: a line for its log alone: its view's state, the engine's own)
    appLog(id, ['info', 'warn', 'error'].includes(e.level) ? e.level : 'info', String(e.text || '').slice(0, 2000));
  } else if (e.kind === 'step') {                     // (0.0.38: how far its start has got)
    appStep(id, String(e.step || ''), String(e.text || ''));
  } else if (e.kind === 'dialog') {
    appDialog(e);
  } else if (e.kind === 'note') {                     // (0.0.31: Android, its own process didn't work: it runs in PocketGod's; 0.0.39: either phone, its start tried again another way)
    appLog(id, 'warn', String(e.text || '').slice(0, 500));
    const w = appsNow.loaded.get(id);
    if (w && !w.ready && w.late) {
      clearTimeout(w.timer); w.timer = setTimeout(w.late, 15000);                    // (started again: its full time again)
      if (appsNow.shown === id && !$('app-slot-note').hidden) slotNote('Opening it another way\u2026', false);
    }
  }
};
toApps('reset');                                     // (a page opened afresh: no view of an app left from before it)

async function appAsked(id, op, a, req) {
  const w = appsNow.loaded.get(id);
  const app = (w && w.app) || { id, name: appName(id), version: '' };
  if (op === 'phone') return appPhone(app, String(a.what || ''), a.args && typeof a.args === 'object' ? a.args : {});
  if (op === 'apps') return appApps(app, a);
  if (op === 'permissions') return { ok: true, value: appLevels(id) };
  if (op === 'motion') return appMotion(app, !!a.on);
  if (op === 'ask') return appAskModel(app, a, req);
  if (op === 'models') {
    const chosen = appSet(id).model || '';
    const list = endpoints().filter((e) => e.kind === 'chat');
    const on = list.find((e) => e.id === chosen) || list[0];
    return { ok: true, value: list.map((e) => ({ id: e.id, name: e.name, chosen: e === on })) };
  }
  if (op === 'store') return appQueued(id, () => appStore(app, a));
  if (op === 'pick') return appPick(app, a);
  if (op === 'files') return appFiles(app, a);
  return { ok: false, text: `PocketGod has no ${op} for apps.` };
}
const appQueues = {};
function appQueued(id, job) {
  const next = (appQueues[id] || Promise.resolve()).then(job, job);
  appQueues[id] = next.catch(() => null);
  return next;
}
/* How an app stands where agents stand (PocketGod's asking sheet, its shell, the Terminal's list): by its own name. */
function appMeta(app) {
  return {
    agent: app.name, agent_id: `app:${app.id}`, app: app.id, levels: appLevels(app.id),
    always: (item) => setAppLevel(app.id, item, 'on'),
    note: `Allow lasts while ${app.name} runs. Apps \u203a ${app.name} says what it may use without asking.`,
    where: `Apps > ${app.name} > May use`,
  };
}
/* What it may do, as you let it: Off refused, On done, Ask asked here first. Allow holds while it runs (until it is
   unloaded); Always allow makes it On for that app. */
async function appMay(app, item, what) {
  const level = appLevel(app.id, item);
  if (level === 'off') return { ok: false, code: 'off', text: `${app.name} may not use ${ITEMS[item].name.toLowerCase()}: it is off for it (Apps \u203a ${app.name} \u203a May use).` };
  if (level === 'on') return { ok: true };
  const held = appsNow.held[app.id];
  if (held && held.has(item) && appsNow.loaded.has(app.id)) return { ok: true };
  const yes = await askUser(appMeta(app), item, what);
  if (!yes) return { ok: false, code: yes === null ? 'unanswered' : 'no', text: yes === null ? 'No answer on the phone within a minute.' : 'Not allowed on the phone.' };
  if (appsNow.loaded.has(app.id)) (appsNow.held[app.id] = appsNow.held[app.id] || new Set()).add(item);
  return { ok: true };
}
/* pocketgod.phone(what, args): each of the phone's tools agents have, by its name (with or without phone_), its answer
   as data: the phone's own fields. Files and the other apps have their own (pocketgod.files, pocketgod.apps); the
   agents' names for those work here too. */
async function appPhone(app, what, args) {
  what = String(what || '').replace(/^phone_/, '');
  if (what === 'haptic') { buzz(String(args.kind || 'light')); return { ok: true, value: true }; }
  const files = { list_files: 'list', read_file: 'read', write_file: 'write' }[what];
  if (files) return appFiles(app, Object.assign({}, args, { op: files, text: args.content != null ? args.content : args.text }));
  if (what === 'send_file') return appFiles(app, { op: Number(args.part) > 0 ? 'append' : 'write', path: args.path, as: 'base64', data: args.data });
  const others = { apps: 'list', app: String(args.action || 'open'), app_look: 'look', app_do: 'do', app_logs: 'logs' }[what];
  if (others) return appApps(app, Object.assign({}, args, { op: others }));
  const item = APP_TOOL[what];
  if (!item) return { ok: false, text: `The phone has no ${what} for apps: ${Object.keys(APP_TOOL).concat('haptic').join(', ')} (and pocketgod.files, pocketgod.apps).` };
  if (what === 'photo' || what === 'record') {      // (their own sheets ask: you take the photo, you start the recording)
    const level = appLevel(app.id, item);
    if (level === 'off') return appMay(app, item, '');
    const meta = appMeta(app);
    meta.deliver = (blob, name, info) => appKeep(app, blob, name, info);
    if (what === 'photo') return takePhoto(meta, plain(args.why, 160));
    return recordSound(meta, Math.max(1, Math.min(120, Math.round(Number(args.seconds) || 10))), plain(args.why, 160), level);
  }
  let op = what, ask = {}, wait = 30000;
  if (what === 'open') {
    if (args.url) {
      const url = String(args.url).trim();
      if (PGShell.installLink(url)) return { ok: false, text: 'An app to install opens from its file: save the .ipa or .apk, then open({path}).' };
      if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return { ok: false, text: 'A link needs its kind, like https:, mailto: or tel:.' };
      ask = { url };
    } else {
      const at = appPath(app, args.path);
      if (!at || at.parts.length < 2) return { ok: false, text: 'Name a file (path) or a link (url).' };
      const m = await appMayPath(app, at, 'Open');
      if (!m.ok) return m;
      ask = { path: at.path };
    }
  }
  const may = await appMay(app, item, askWhat(`phone_${what}`, args));
  if (!may.ok) return may;
  if (what === 'shell') return appShell(app, String(args.command == null ? '' : args.command));
  if (what === 'fetch') return appFetch(app, args);
  if (what === 'location') { op = 'locate'; wait = 45000; }
  if (what === 'sensors') { op = 'sense'; wait = 20000; }
  if (what === 'bluetooth') { const s = Math.max(1, Math.min(30, Math.round(Number(args.seconds) || 8))); ask = { seconds: s }; wait = (s + 25) * 1000; }
  if (what === 'nfc') { ask = { why: plain(args.why, 120) || `${app.name} asks to read a tag` }; wait = 90000; }
  if (what === 'traffic') { const s = Math.max(0, Math.min(30, Math.round(Number(args.seconds) || 0))); ask = { seconds: s }; wait = (s + 40) * 1000; }
  if (what === 'notify') {
    const title = plain(args.title, 80), text = plain(args.text, 400);
    if (!title && !text) return { ok: false, text: 'A notification needs a title or a text.' };
    ask = { title: title || app.name, text, after: Math.max(0, Math.min(7 * 86400, Math.round(Number(args.after) || 0))), from: app.name };
    wait = 20000;
  }
  if (what === 'crashes') ask = { name: plain(args.name, 200), app: plain(args.app, 80) };
  const r = await phoneFiles(op, ask, wait);
  if (!r.ok) return { ok: false, text: r.text || 'The phone couldn\'t.' };
  const value = Object.assign({}, r);
  delete value.ok;
  return { ok: true, value };
}
/* A photo or a recording made here for an app: kept in its folder (data/<name>), where it reads it or shows it (its
   folder being its own address: <img src="data/photo-....jpg">). */
async function appKeep(app, blob, name, info) {
  const rel = `data/${name}`;
  await phoneFiles('mkdir', { path: `Apps/${app.id}/data` });
  const parts = Math.max(1, Math.ceil(blob.size / APP_PART));
  for (let i = 0; i < parts; i++) {
    const data = await b64Of(blob.slice(i * APP_PART, Math.min(blob.size, (i + 1) * APP_PART)));
    const r = await phoneFiles('put', { path: `Apps/${app.id}/${rel}`, data, part: i, parts }, 60000);
    if (!r.ok) return { ok: false, text: r.text || 'It couldn\'t be kept in its folder.' };
  }
  return { ok: true, value: Object.assign({ path: rel, size: blob.size, type: blob.type.split(';')[0] }, info || {}) };
}
function b64Of(blob) {
  return new Promise((resolve) => {
    const f = new FileReader();
    f.onload = () => resolve(String(f.result).replace(/^data:[^,]*,/, ''));
    f.onerror = () => resolve('');
    f.readAsDataURL(blob);
  });
}
/* pocketgod.fetch: a web request made by the phone itself, as agents' phone_fetch (any address: no browser's rules
   between), its answer as data: {status, statusText, url, headers, size, text}; base64 in place of text with
   {as: 'base64'}; with {save: path} the whole kept in that file, and saved its path. */
async function appFetch(app, args) {
  const url = String(args.url || '').trim();
  if (!/^https?:\/\//i.test(url)) return { ok: false, text: 'Only http and https addresses.' };
  let save = '', at = null;
  if (args.save) {
    at = appPath(app, args.save);
    if (!at || !at.write) return { ok: false, text: 'save: a file in its own folder, in another app\'s, or in /Downloads.' };
    const m = await appMayPath(app, at, 'Write');
    if (!m.ok) return m;
    if (at.parts.length > 2) await phoneFiles('mkdir', { path: at.parts.slice(0, -1).join('/') });
    save = at.path;
  }
  const headers = args.headers && typeof args.headers === 'object' ? args.headers : {};
  const body = args.body == null ? '' : typeof args.body === 'string' ? args.body : JSON.stringify(args.body);
  const a = await phoneFiles('fetch', { url, method: String(args.method || 'GET').toUpperCase(), headers, body, save, max: APP_FETCH_MOST }, 140000);
  if (!a.ok) return { ok: false, text: a.text || 'It couldn\'t be reached from the phone.' };
  const v = { status: Number(a.status) || 0, statusText: a.statusText || '', url: a.url || url, headers: a.headers || {}, size: Number(a.size) || 0 };
  if (save) { v.saved = shownPath(app, at); return { ok: true, value: v }; }
  if (args.as === 'base64') v.base64 = a.data || '';
  else {
    let bytes;
    try { const s = atob(a.data || ''); bytes = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i); } catch { bytes = new Uint8Array(0); }
    v.text = new TextDecoder().decode(bytes);
  }
  if (a.cut) v.cut = true;
  return { ok: true, value: v };
}
/* pocketgod.shell: PocketGod's own shell (the one agents have, docs/phone-shell.md), a session of its own, at first in
   its own folder; what ran is in the Terminal's list under its name. */
async function appShell(app, command) {
  const meta = appMeta(app);
  meta.cwd = `/Apps/${app.id}`;
  meta.ask = async (item, what) => (await appMay(app, item, what)).ok;
  const sh = shellFor(meta);
  const cwd = sh.cwd;
  const r = await sh.run(command, 100);
  store.set('shell.cwd.' + meta.agent_id, r.cwd);
  logTerminal({ at: Date.now(), who: app.name, cwd, cmd: command, out: r.out, err: r.err, code: r.code });
  return { ok: true, value: { out: r.out.replace(/\x1b\[2J\x1b\[H/g, ''), err: r.err || '', code: r.code || 0, cwd: r.cwd } };
}
/* pocketgod.apps: the other apps PocketGod houses, as agents have them (Apps: asked first unless let; itself, free):
   list, open (on the screen, in place of itself), look, do, call (one of its actions, its answer as data), logs,
   reload, unload. One that isn't running is started out of sight for look, do and call. */
async function appApps(app, a) {
  const op = String(a.op || 'list').toLowerCase();
  const id = String(a.id || '').trim().toLowerCase();
  if (op !== 'list' && !APP_ID.test(id)) return { ok: false, text: 'Name the app: its id (pocketgod.apps.list() has them).' };
  if (op === 'list' || id !== app.id) {
    const n = appName(id);
    const words = { list: 'The list of them', open: `Open ${n}`, look: `See what ${n} shows`, do: `Use ${n}`, call: `Use ${n}: ${plain(a.name, 60)}`,
      logs: `Read ${n}'s logs`, reload: `Open ${n} again`, unload: `Unload ${n}` };
    const may = await appMay(app, 'apps', words[op] || op);
    if (!may.ok) return may;
  }
  if (op === 'list') {
    const r = await appsRead();
    if (!r.ok) return r;
    return { ok: true, value: r.apps.map((x) => ({ id: x.id, name: x.name, version: x.version || '', about: x.about || '', icon: x.icon || '',
      color: x.color || '', running: appsNow.loaded.has(x.id), open: appsNow.shown === x.id && topScreen() === 'appview',
      actions: (appsNow.actions[x.id] || []).map((y) => ({ name: y.name, about: y.about || '' })), problem: x.problem || '' })) };
  }
  if (op === 'open') { const r = await openApp(id); return r.ok ? { ok: true, value: true } : r; }
  if (op === 'reload') { const r = await reloadApp(id); return r.ok ? { ok: true, value: true } : { ok: false, text: r.text || `${appName(id)} didn't start again.` }; }
  if (op === 'unload') {
    if (id === app.id) return { ok: false, text: 'pocketgod.close() puts itself away.' };
    appUnload(id);
    return { ok: true, value: true };
  }
  if (op === 'logs') {
    const r = await appLogTail(id, Math.max(1, Math.min(400, Math.round(Number(a.lines) || 80))));
    return r.ok ? { ok: true, value: r.text || '' } : r;
  }
  if (!['look', 'do', 'call'].includes(op)) return { ok: false, text: 'pocketgod.apps: list, open, look, do, call, logs, reload or unload.' };
  const r = await appLoad(id);
  if (!r.ok) return r;
  if (op === 'look') { const d = await appDrive(id, { look: true }); return d.ok ? { ok: true, value: d.text } : d; }
  if (op === 'do') {
    const list = Array.isArray(a.actions) ? a.actions.slice(0, 40) : [];
    if (!list.length) return { ok: false, text: 'actions: a list, as phone_app_do takes ({tap}, {type, into}, {call, args}, {js}...).' };
    const d = await appDrive(id, { do: list }, 60000);
    return d.ok ? { ok: true, value: d.text } : d;
  }
  const d = await appDrive(id, { call: String(a.name || ''), args: a.args === undefined ? null : a.args }, 60000);
  return d.ok ? { ok: true, value: d.value === undefined ? null : d.value } : d;
}
/* pocketgod.ask: your model, through PocketGod's connection; its words as they come (onText: all so far). */
async function appAskModel(app, a, req) {
  const list = endpoints().filter((e) => e.kind === 'chat');
  if (!list.length) return { ok: false, text: 'PocketGod reaches no model on the computer right now (Settings \u203a Endpoints).' };
  const want = String(a.model || appSet(app.id).model || '');
  const ep = list.find((e) => e.id === want || e.name === want) || list[0];
  const messages = [];
  if (a.system) messages.push({ role: 'system', content: String(a.system).slice(0, 40000) });
  if (Array.isArray(a.messages)) {
    for (const m of a.messages.slice(-80)) {
      if (m && ['system', 'user', 'assistant'].includes(m.role)) messages.push({ role: m.role, content: typeof m.content === 'string' ? m.content.slice(0, 200000) : JSON.stringify(m.content).slice(0, 200000) });
    }
  }
  if (a.prompt) messages.push({ role: 'user', content: String(a.prompt).slice(0, 200000) });
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  if (!lastUser) return { ok: false, text: 'Nothing to ask: give it words, or messages.' };
  const may = await appMay(app, 'models', `${ep.name}: \u201c${plain(lastUser.content, 140)}\u201d`);
  if (!may.ok) return may;
  const model = await modelOf(ep);
  const body = { model, messages, stream: true };
  if (Number.isFinite(Number(a.max_tokens)) && Number(a.max_tokens) > 0) body.max_tokens = Math.min(65536, Math.round(Number(a.max_tokens)));
  if (Number.isFinite(Number(a.temperature))) body.temperature = Math.max(0, Math.min(2, Number(a.temperature)));
  const own = new AbortController();
  if (appsNow.asking[app.id]) appsNow.asking[app.id].abort();
  appsNow.asking[app.id] = own;
  const split = thinkSplitter();
  let text = '', sent = 0, bad = '';
  const take = (piece, end) => {
    for (const [kind, part] of split.feed(piece, end)) {
      if (kind === 'text') text += part;
      else if (kind === 'was') text = '';
    }
    if (Date.now() - sent > 120 || end) { sent = Date.now(); appAnswer(app.id, req, { part: text }); }
  };
  try {
    const r = await fetch(ep.base + '/v1/chat/completions', { method: 'POST', signal: own.signal, cache: 'no-store',
      headers: headersFor(ep, { 'Content-Type': 'application/json', Accept: 'text/event-stream' }), body: JSON.stringify(body) });
    if (!r.ok) {
      let j = null;
      try { j = await r.json(); } catch { /* not JSON */ }
      return { ok: false, text: errorText({ ok: false, status: r.status, data: j }, ep, 'answering') };
    }
    await readEvents(r, (d) => {
      if (d.trim() === '[DONE]') return true;
      let j;
      try { j = JSON.parse(d); } catch { return false; }
      if (j.error) { bad = `It failed: ${j.error.message || j.error}`; return true; }
      const delta = (j.choices && j.choices[0] && (j.choices[0].delta || j.choices[0].message)) || {};
      if (typeof delta.content === 'string' && delta.content) take(delta.content, false);
      return false;
    });
    take('', true);
  } catch {
    return { ok: false, text: own.signal.aborted ? 'Stopped: the app was unloaded, or asked again.' : 'The connection to the computer dropped.' };
  } finally {
    if (appsNow.asking[app.id] === own) delete appsNow.asking[app.id];
  }
  if (bad) return { ok: false, text: bad };
  return { ok: true, value: text };
}
const storeCache = {};
async function appStore(app, a) {
  let s = storeCache[app.id];
  if (!s) {
    const r = await phoneFiles('read', { path: `Apps/${app.id}/data/store.json`, max: 1100000 });
    s = {};
    if (r.ok && r.kind !== 'binary') { try { s = JSON.parse(r.text || '{}') || {}; } catch { s = {}; } }
    if (typeof s !== 'object' || Array.isArray(s)) s = {};
    storeCache[app.id] = s;
  }
  if (a.get !== undefined) return { ok: true, value: Object.prototype.hasOwnProperty.call(s, String(a.get)) ? s[String(a.get)] : null };
  if (a.set !== undefined || a.remove !== undefined) {
    const next = Object.assign({}, s);
    if (a.set !== undefined) next[String(a.set)] = a.value === undefined ? null : a.value; else delete next[String(a.remove)];
    const text = JSON.stringify(next, null, 1);
    if (text.length > 1000000) return { ok: false, text: 'Its store would pass 1 MB: keep big things in files (pocketgod.files).' };
    await phoneFiles('mkdir', { path: `Apps/${app.id}/data` });
    const w = await phoneFiles('write', { path: `Apps/${app.id}/data/store.json`, text });
    if (!w.ok) return { ok: false, text: w.text || 'It couldn\'t be kept.' };
    storeCache[app.id] = next;
    return { ok: true, value: true };
  }
  return { ok: true, value: Object.assign({}, s) };
}
/* Where a path an app gives is: in its own folder, Apps/<id>/, unless it starts with / (PocketGod's folders, as its
   shell has them: /Downloads, /Apps, /PocketGod); .. goes up, as in a shell. What it uses there: nothing in its own
   folder, Apps in another app's, Files elsewhere. It writes in its own folder, another app's and Downloads (PocketGod's
   own folder is read only, as it is for agents). */
function appPath(app, p) {
  const s = String(p == null ? '' : p).replace(/\\/g, '/');
  const parts = s.startsWith('/') ? [] : ['Apps', app.id];
  for (const x of s.split('/')) {
    if (!x || x === '.') continue;
    if (x === '..') { if (!parts.length) return null; parts.pop(); continue; }
    parts.push(x);
  }
  if (parts.length && !['Downloads', 'Apps', 'PocketGod'].includes(parts[0])) return null;
  const own = parts[0] === 'Apps' && parts[1] === app.id;
  return { parts, path: parts.join('/'), own, rel: own ? parts.slice(2).join('/') : '', item: own ? '' : parts[0] === 'Apps' ? 'apps' : 'files',
    write: (parts[0] === 'Downloads' || parts[0] === 'Apps') && parts.length >= 2 };
}
function shownPath(app, at) { return at.own ? at.rel || '.' : '/' + at.path; }
async function appMayPath(app, at, verb) {
  if (at.own) return { ok: true };
  return appMay(app, at.item, `${verb} ${shownPath(app, at)}`);
}
const APP_FETCH_MOST = 8 * 1024 * 1024;           // (a web request's answer, in full; more is kept in a file: save)
const APP_READ_MOST = 24 * 1024 * 1024;           // (a file read whole)
const APP_PART = 3 * 1024 * 1024;                 // (a file read or written in parts this big: a multiple of 3, so their base64 joins)
/* pocketgod.files: read, write, append, list, stat, mkdir, move, copy, remove (to PocketGod's Trash: never deleted). */
async function appFiles(app, a) {
  const op = String(a.op || '');
  const at = appPath(app, a.path);
  const where = (x) => `Not one of PocketGod's folders: ${x} (a path in its own folder, or in /Downloads, /Apps or /PocketGod).`;
  if (!at) return { ok: false, text: where(a.path) };
  const changes = { write: 1, append: 1, mkdir: 1, remove: 1, move: 1 }[op];
  if (changes && !at.write) return { ok: false, text: `${shownPath(app, at)} can't be changed: an app changes its own folder, another app's, and /Downloads.` };
  if ((op === 'write' || op === 'append') && at.parts[0] === 'Apps' && at.parts.length < 3) return { ok: false, text: 'A file in Apps goes in an app\'s folder: /Apps/<id>/<name>.' };
  if (op === 'move' || op === 'copy') {
    const to = appPath(app, a.to);
    if (!to) return { ok: false, text: where(a.to) };
    if (!to.write) return { ok: false, text: `${shownPath(app, to)} can't be written: its own folder, another app's, or /Downloads.` };
    for (const [x, verb] of [[at, op === 'move' ? 'Move' : 'Copy'], [to, 'Write']]) { const m = await appMayPath(app, x, verb); if (!m.ok) return m; }
    if (to.parts.length > 2) await phoneFiles('mkdir', { path: to.parts.slice(0, -1).join('/') });
    const r = await phoneFiles(op, { from: at.path, to: to.path }, 60000);
    return r.ok ? { ok: true, value: true } : { ok: false, text: r.text || `It couldn't be ${op === 'move' ? 'moved' : 'copied'}.` };
  }
  const verb = { list: 'List', stat: 'Look at', read: 'Read', write: 'Write', append: 'Write', mkdir: 'Make', remove: 'Move to the Trash' }[op];
  if (!verb) return { ok: false, text: 'pocketgod.files: read, write, append, list, stat, mkdir, move, copy or remove.' };
  if (op === 'remove' && at.own && !at.rel) return { ok: false, text: 'Its own folder stays (Apps \u203a its page \u203a Remove takes the whole app away).' };
  const m = await appMayPath(app, at, verb);
  if (!m.ok) return m;
  if (op === 'list') {
    const r = await phoneFiles('list', { path: at.path });
    return r.ok ? { ok: true, value: (r.entries || []).map((e) => ({ name: e.name, dir: !!e.dir, size: Number(e.size) || 0, mtime: Number(e.mtime) || 0 })) }
      : { ok: false, text: r.text || 'It couldn\'t be listed.' };
  }
  if (op === 'stat') {
    const r = await phoneFiles('stat', { path: at.path });
    return r.ok ? { ok: true, value: { dir: !!r.dir, size: Number(r.size) || 0, mtime: Number(r.mtime) || 0 } } : { ok: false, text: r.text || 'No such file or folder.' };
  }
  if (op === 'mkdir') {
    const r = await phoneFiles('mkdir', { path: at.path });
    return r.ok ? { ok: true, value: true } : { ok: false, text: r.text || 'It couldn\'t be made.' };
  }
  if (op === 'remove') {
    if (at.parts[0] === 'Apps' && at.parts.length === 2 && APP_ID.test(at.parts[1])) {   // (another app, whole: as its page's Remove)
      const x = await appRemove(at.parts[1]);
      return x.ok ? { ok: true, value: true } : x;
    }
    const r = await phoneFiles('trash', { path: at.path }, 60000);
    return r.ok ? { ok: true, value: true } : { ok: false, text: r.text || 'It couldn\'t be moved to the Trash.' };
  }
  if (op === 'read') {
    if (a.as === 'base64') {
      let data = '', from = 0, size = 0;
      for (;;) {
        const r = await phoneFiles('get', { path: at.path, at: from, max: APP_PART }, 60000);
        if (!r.ok) return { ok: false, text: r.text || 'It couldn\'t be read.' };
        size = Number(r.size) || 0;
        if (size > APP_READ_MOST) return { ok: false, text: `Too big to read whole here (${sizeText(size)}; ${sizeText(APP_READ_MOST)} at most).` };
        data += r.data || '';
        from += Number(r.count) || 0;
        if (!Number(r.count) || from >= size) break;
      }
      return { ok: true, value: data };
    }
    const r = await phoneFiles('read', { path: at.path, max: APP_READ_MOST });
    if (!r.ok) return { ok: false, text: r.text || 'It couldn\'t be read.' };
    if (r.kind && r.kind !== 'text') return { ok: false, text: `Not text: a ${r.type || 'file'} of ${sizeText(Number(r.size) || 0)} (read it with {as: 'base64'}).` };
    return { ok: true, value: r.text || '' };
  }
  if (at.parts.length > 2) await phoneFiles('mkdir', { path: at.parts.slice(0, -1).join('/') });
  if (a.as === 'base64') {
    const data = String(a.data || '');
    const chars = APP_PART / 3 * 4;
    const parts = Math.max(1, Math.ceil(data.length / chars));
    for (let i = 0; i < parts; i++) {
      const r = await phoneFiles('put', { path: at.path, data: data.slice(i * chars, (i + 1) * chars), part: i, parts, append: op === 'append' }, 60000);
      if (!r.ok) return { ok: false, text: r.text || 'It couldn\'t be written.' };
    }
    return { ok: true, value: true };
  }
  const r = await phoneFiles('write', { path: at.path, text: String(a.text == null ? '' : a.text), append: op === 'append' });
  return r.ok ? { ok: true, value: true } : { ok: false, text: r.text || 'It couldn\'t be written.' };
}

// ---- agents on the computer, with apps (phone_apps, phone_app, phone_app_look, phone_app_do, phone_app_logs)

function appDrive(id, d, timeout) {
  return new Promise((resolve) => {
    const req = 'd' + (++drives);
    const timer = setTimeout(() => { driving.delete(req); resolve({ ok: false, text: `It didn't answer within ${Math.round((timeout || 30000) / 1000)} s (busy, or stuck: phone_app_logs may say).` }); }, timeout || 30000);
    driving.set(req, (a) => { clearTimeout(timer); resolve(a); });
    inApp(id, `window.__pg&&__pg.drive(${JSON.stringify(req)},${JSON.stringify(d)})`);
  });
}
/* Its picture, as it looks now: taken by the phone's app (applook, a PNG in its logs folder), then sent to the
   computer, where agents open it. */
async function appPicture(id) {
  const shot = `Apps/${id}/logs/look.png`;
  const a = await phoneFiles('applook', { app: id, path: shot }, 20000);
  if (!a.ok) return { ok: false, text: a.text || 'Its picture couldn\'t be taken.' };
  const parts = [];
  let at = 0;
  for (let i = 0; i < 20; i++) {
    const g = await phoneFiles('get', { path: shot, at, max: 4 * 1024 * 1024 }, 30000);
    if (!g.ok) return { ok: false, text: g.text || 'Its picture couldn\'t be read.' };
    const s = atob(g.data || '');
    const b = new Uint8Array(s.length);
    for (let k = 0; k < s.length; k++) b[k] = s.charCodeAt(k);
    parts.push(b);
    at += b.length;
    if (!b.length || at >= (Number(g.size) || 0)) break;
  }
  const up = await toComputer(new Blob(parts, { type: 'image/png' }), `${id}-${stamp()}.png`);
  if (!up.ok) return up;
  return { ok: true, text: `Its picture (${a.width || '?'}x${a.height || '?'}, as on the phone's screen): ${up.path}` };
}
async function appTool(tool, args) {
  if (tool === 'phone_apps') {
    const r = await appsRead();
    if (!r.ok) return r;
    if (!r.apps.length) return { ok: true, text: 'No apps in PocketGod yet. An app is a folder in Apps/ on the phone: Apps/<id>/app.json and its web files (phone_write_file, or phone_app_install from a folder on the computer).' };
    const lines = r.apps.map((a) => {
      const st = appStateWord(a.id) || 'not running';
      const acts = (appsNow.actions[a.id] || []).map((x) => x.name);
      const err = appsNow.last[a.id];
      return `${a.id}: ${a.name}${a.version ? ' ' + a.version : ''} (${st})${a.about ? ' - ' + a.about : ''}`
        + (a.problem ? `\n  problem: ${a.problem}` : '') + (acts.length ? `\n  its actions: ${acts.join(', ')}` : '')
        + (err ? `\n  last error (${new Date(err.at).toLocaleTimeString()}): ${err.text}` : '');
    });
    return { ok: true, text: lines.join('\n') + '\n\n(Each is in Apps/<id>/ on the phone: its files, data/ for what it keeps, logs/ for what it said.)' };
  }
  const id = String(args.id || '').trim().toLowerCase();
  if (!APP_ID.test(id)) return { ok: false, text: 'Name the app: id, its folder\'s name in Apps (a-z, 0-9 and -; phone_apps lists them).' };
  if (tool === 'phone_app') {
    const what = String(args.action || 'open').toLowerCase();
    if (what === 'open') { const r = await openApp(id); return r.ok ? { ok: true, text: `${r.app.name} is open on the phone's screen.` } : r; }
    if (what === 'reload') {
      const r = await reloadApp(id);
      return r.ok ? { ok: true, text: `${appName(id)} started again from its files.` } : { ok: false, text: r.text || `${appName(id)} didn't start again: phone_app_logs may say why.` };
    }
    if (what === 'unload') { const had = appsNow.loaded.has(id); appUnload(id); return { ok: true, text: had ? `${appName(id)} is unloaded (its view gone; its files, data and logs kept).` : `${appName(id)} wasn't running.` }; }
    if (what === 'install') return appInstall(id);
    if (what === 'begin') {                        // (phone_app_install, before it sends its files)
      const there = await phoneFiles('list', { path: `Apps/.incoming/${id}` });   // (a send cut short before: to the Trash)
      if (there.ok && (there.entries || []).length) await phoneFiles('trash', { path: `Apps/.incoming/${id}` }, 30000);
      const m = await phoneFiles('mkdir', { path: `Apps/.incoming/${id}` });
      return m.ok ? { ok: true, text: 'Ready for its files.' } : { ok: false, text: m.text || 'Apps couldn\'t be written on the phone.' };
    }
    if (what === 'remove') return appRemove(id);
    return { ok: false, text: 'action: open, reload, unload, install or remove.' };
  }
  if (tool === 'phone_app_logs') {
    const most = Math.max(1, Math.min(400, Math.round(Number(args.lines) || 80)));
    const r = await appLogTail(id, most);
    if (!r.ok) return r;
    return { ok: true, text: r.text ? `${r.file}${r.cut ? ` (its last ${most} lines)` : ''}:\n${r.text}` : `${appName(id)} has said nothing yet (Apps/${id}/logs/ is empty).` };
  }
  const started = !appsNow.loaded.has(id);
  const r = await appLoad(id);
  if (!r.ok) return r;
  const note = started ? `(${r.app.name} wasn't running: it was started, out of sight, for this.)\n` : '';
  if (tool === 'phone_app_look') {
    const look = await appDrive(id, { look: true });
    if (!look.ok) return look;
    let text = note + look.text;
    if (args.picture) { const p = await appPicture(id); text += `\n\n${p.text}`; }
    return { ok: true, text };
  }
  if (tool === 'phone_app_do') {
    const list = Array.isArray(args.actions) ? args.actions : args.action && typeof args.action === 'object' ? [args.action] : [];
    if (!list.length) return { ok: false, text: 'actions: a list, each one of {tap}, {type, into}, {key}, {choose, into}, {scroll}, {wait}, {call, args}, {js}.' };
    const before = (appsNow.logs[id] || []).length;
    const d = await appDrive(id, { do: list.slice(0, 40) }, 60000);
    const said = (appsNow.logs[id] || []).slice(before).slice(-30);
    return { ok: d.ok, text: note + d.text + (said.length ? `\n\nIt said meanwhile (its logs):\n${said.join('\n')}` : '') };
  }
  return { ok: false, text: `No phone tool ${tool}.` };
}
/* (phone_app_install, done on the computer: its files sent to Apps/.incoming/<id>/ first) Put in place in one move.
   What it was made of before goes to PocketGod's Trash as one folder ("Tally 0.1.0, before 0.2.0"); what it kept
   (data/) and what it said (logs/) stay with it. */
async function appInstall(id) {
  const from = `Apps/.incoming/${id}`;
  const got = await phoneFiles('list', { path: from });
  const sent = (got.ok && got.entries) || [];
  if (!sent.length) return { ok: false, text: `Nothing to put in place: send its files to ${from}/ first (phone_app_install does).` };
  const next = await appRead(id, from);
  const was = appsNow.loaded.has(id);
  const seen = was && appsNow.shown === id && topScreen() === 'appview';
  if (was) appUnload(id, true, true);                  // (0.0.38: its screen stays, and it starts again there)
  if (seen) slotNote('Opening again\u2026', false);
  let aside = '', label = '', old = 0;
  if ((await phoneFiles('stat', { path: `Apps/${id}` })).ok) {
    const prev = await appRead(id);
    label = `${prev.name}${prev.version ? ' ' + prev.version : ''}, before ${next.version || 'its new files'}`.replace(/[/\\:*?"<>|]/g, '-').replace(/^\.+/, '');
    if ((await phoneFiles('stat', { path: `Apps/.incoming/${label}` })).ok) label += ` (${stamp()})`;
    aside = `Apps/.incoming/${label}`;
    const m = await phoneFiles('move', { from: `Apps/${id}`, to: aside }, 30000);
    if (!m.ok) return { ok: false, text: `Its old files couldn't be put aside: ${m.text || 'no reason given'}` };
    for (const keep of ['data', 'logs']) {          // (sent with it: what it kept on the phone wins)
      if (sent.some((x) => x.name === keep)) await phoneFiles('move', { from: `${from}/${keep}`, to: `${aside}/${keep} (sent with ${next.version || 'it'})` }, 30000);
    }
  }
  const m = await phoneFiles('move', { from, to: `Apps/${id}` }, 30000);
  if (!m.ok) {
    if (aside) await phoneFiles('move', { from: aside, to: `Apps/${id}` }, 30000);
    return { ok: false, text: `It couldn't be put in place: ${m.text || 'no reason given'}` };
  }
  if (aside) {
    const left = ((await phoneFiles('list', { path: aside })).entries) || [];
    for (const keep of ['data', 'logs']) if (left.some((x) => x.name === keep)) await phoneFiles('move', { from: `${aside}/${keep}`, to: `Apps/${id}/${keep}` }, 30000);
    old = left.filter((x) => x.name !== 'data' && x.name !== 'logs').length;
    await phoneFiles('trash', { path: aside }, 30000);
  }
  const moved = aside ? sent.filter((x) => x.name !== 'data' && x.name !== 'logs').length : sent.length;
  delete storeCache[id];
  const app = await appRead(id);
  if (appsNow.list) appsNow.list = appsNow.list.filter((a) => a.id !== id).concat([app]).sort((x, y) => x.name.localeCompare(y.name));
  appLog(id, 'info', `(PocketGod) installed: ${app.name} ${app.version}`.trim());
  drawAppsIfShown();
  let text = `${app.name}${app.version ? ' ' + app.version : ''} is in place: Apps/${id}/ (${moved} things put in${old ? `; what it was made of before, ${old} things, in PocketGod's Trash as \u201c${label}\u201d` : ''}; its data/ and logs/ kept).`;
  if (app.problem) text += `\nBut: ${app.problem}`;
  if (was) {
    const r = await appLoad(id);
    text += r.ok ? '\nIt was running, and runs again from its new files.' : `\nIt was running, but didn't start again: ${r.text}`;
    if (appsNow.shown === id && topScreen() === 'appview') {
      if (r.ok) { appEvent(id, 'show'); appsMoved(); } else slotNote(r.text, true, r.again ? id : null);
    }
  }
  return { ok: true, text };
}
