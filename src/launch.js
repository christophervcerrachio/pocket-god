'use strict';
/*
 * (0.0.32) The launch picture: index.html's #launch, the first thing in the page's body. The app's ring is put together
 * on the screen in the palette's colours while the page starts: the sky comes up out of the dark, the ring is drawn
 * round by a spark, the heart drops into it, lands and lights. Its parts are drawn and moved by the stylesheet alone
 * (style.css, "The launch picture"), each a layer of its own moved by transform and opacity, so the phone moves them
 * without drawing them again however busy the page is, from the page's first frame, before its code has run. This
 * script says when it goes (docs/design.md, "The launch picture"; docs/app.md, "In 0.0.32").
 *
 * It plays (PLAYED ms from its first frame), then holds still until the first screen is complete: app.js says so
 * (ready()) once the computer has answered and the screen the app opens on is drawn whole (the chat open when the app
 * was left, with its messages, or the chats, or Connect), and, with the 3D world as the background, once the scene has
 * drawn its first frame (need('scene'), met('scene')). It waits at most WAIT_AT_MOST once it has played, the heart's
 * glow breathing meanwhile (a wait shows). Two frames after, it goes: the ring grows to 1.06 as it fades into the sky,
 * then the sky lifts (0.48 s in all; shown again, the ring fades without growing). Until it starts to go it covers the
 * page, so it takes the taps, and it takes the keys meant for the page.
 *
 * Nothing heavy begins while it moves: the 3D scene is made only once it has played (afterPlayed), and drawn under it.
 * It plays on a cold start only (0.0.38): the phone's app says whether this page is the first of its process
 * (window.PG_COLD, set before the page runs). Opened again while the app runs (a pairing code scanned, the page stopped
 * by the phone while the app was away and opened again, a reload; sessionStorage pg.opened, where no app says), the
 * ring shows complete and still until the first screen is ready. With Reduce Motion, as everywhere in the app (its animations take no time:
 * style.css), the ring is whole and still from the first frame, counted played at once, and it goes at once. It shows only while html.launching is set, by this script: should this script
 * fail, there is no picture and the page opens as before. The start notice (guard.js) takes it away at once (away()).
 *
 * window.PG_LAUNCH: {showing, again, still, played, going, gone, why, at, need(name), met(name), ready(), afterPlayed(fn),
 *   onGone(fn), covering(), away(), look()}
 *   at    when (ms since this script ran): played, going, gone
 *   why   why it went: 'ready' (the first screen was), 'waited' (WAIT_AT_MOST passed), 'notice' (guard.js), 'away'
 */
(function () {
  var PLAYED = 2450, WAIT_AT_MOST = 4000, ONCE = 'pg.opened';
  var root = document.documentElement;
  var clock = function () { return window.performance && performance.now ? performance.now() : Date.now(); };
  var t0 = clock();
  var L = { showing: true, again: false, still: false, played: false, going: false, gone: false, why: '', at: {} };
  var needs = { screen: true }, after = [], gone = [], waiting = 0, asked = false;
  window.PG_LAUNCH = L;
  function log(text) { try { if (window.PG_BOOT && window.PG_BOOT.log) window.PG_BOOT.log('launch picture: ' + text); } catch (e) { /* words only */ } }
  function run(list) {
    var fns = list.splice(0, list.length);
    for (var i = 0; i < fns.length; i++) { try { fns[i](); } catch (e) { log('a step after it failed: ' + (e && e.message)); } }
  }

  var cold = window.PG_COLD;                     // (0.0.38: true, false, or not said)
  try { L.again = cold === false || sessionStorage.getItem(ONCE) === '1'; sessionStorage.setItem(ONCE, '1'); } catch (e) { L.again = cold === false; }
  var calm = false;
  try { calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { calm = false; }
  L.still = L.again || calm;                     // (nothing of it moves: counted played at once)
  root.classList.add('launching');
  if (L.again) root.classList.add('launch-again');

  // The keys meant for the page, held while it shows (taps it takes by covering the page).
  var KEYS = ['keydown', 'keypress', 'keyup'];
  function held(e) { if (!L.going) { e.preventDefault(); e.stopImmediatePropagation(); } }
  for (var k = 0; k < KEYS.length; k++) window.addEventListener(KEYS[k], held, true);
  function letGo() { for (var i = 0; i < KEYS.length; i++) window.removeEventListener(KEYS[i], held, true); }

  function end() {
    if (L.gone) return;
    var el = document.getElementById('launch');
    if (el && el.parentNode) el.parentNode.removeChild(el);
    root.classList.remove('launching');
    root.classList.remove('launch-going');
    root.classList.remove('launch-again');
    L.showing = false;
    L.gone = true;
    L.at.gone = Math.round(clock() - t0);
    run(gone);
  }
  function go(why) {
    if (L.going) return;
    L.going = true;
    L.why = why;
    L.at.going = Math.round(clock() - t0);
    clearTimeout(waiting);
    letGo();
    log((why === 'ready' ? 'the first screen is ready' : why === 'waited' ? 'waited ' + WAIT_AT_MOST / 1000 + ' s for the first screen' : why) +
      '; going at ' + (L.at.going / 1000).toFixed(1) + ' s');
    var el = document.getElementById('launch');
    if (!el || why === 'notice' || why === 'away') { end(); return; }
    root.classList.add('launch-going');
    el.addEventListener('animationend', function (e) { if (e.target === el && e.animationName === 'launch-go') end(); });
    setTimeout(end, 900);                         // (should the end of its fade not be heard)
  }
  function check() {
    if (!L.played || L.going || asked) return;
    for (var name in needs) if (needs[name]) return;
    asked = true;
    // Two frames more, so that what was drawn under it is on the screen before it fades.
    var next = window.requestAnimationFrame || function (f) { return setTimeout(f, 16); };
    next(function () { next(function () { go('ready'); }); });
  }
  function played() {
    if (L.played) return;
    L.played = true;
    L.at.played = Math.round(clock() - t0);
    if (!L.still) log('played (' + (L.at.played / 1000).toFixed(1) + ' s)');
    run(after);
    if (!L.going) waiting = setTimeout(function () { go('waited'); }, WAIT_AT_MOST);
    check();
  }
  // Played: its own clock (the end of #launch's launch-played, from its first frame), or at once when nothing of it moves;
  // a timer besides, should that end not be heard.
  if (L.still) played();
  else {
    document.addEventListener('animationend', function (e) { if (e.animationName === 'launch-played') played(); }, true);
    setTimeout(played, PLAYED + 1500);
  }

  L.need = function (name) { if (!L.going) needs[name] = true; };
  L.met = function (name) { if (needs[name]) { needs[name] = false; check(); } };
  L.ready = function () { L.met('screen'); };
  L.afterPlayed = function (fn) { if (L.played) fn(); else after.push(fn); };
  L.onGone = function (fn) { if (L.gone) fn(); else gone.push(fn); };
  L.covering = function () { return L.showing && !L.going; };
  L.away = function (why) { go(why || 'away'); };
  L.look = function () {
    var open = [];
    for (var name in needs) if (needs[name]) open.push(name);
    return { showing: L.showing, again: L.again, still: L.still, played: L.played, going: L.going, gone: L.gone, why: L.why, at: L.at, needs: open,
      PLAYED: PLAYED, WAIT_AT_MOST: WAIT_AT_MOST };
  };
})();
