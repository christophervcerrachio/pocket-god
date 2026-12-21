'use strict';
/*
 * The page's start, watched: the first thing in the page, before anything else runs (iOS 16's Safari is older than
 * the browsers the page is tried in here, so a part it can't run must never leave a blank screen).
 *
 * window.PG_BOOT: {errors, ok, safe, done(), failed, log(text)}
 *   errors  what went wrong while the page started (each a line)
 *   ok      the page has started: app.js called done() and the screen then drew twice
 *   safe    'no-scene' when the 3D scene is off (the iPhone app turned it off: window.PG_SAFE, set before the page
 *           runs; or it was turned off here: pg.safe), else null
 *   done()  app.js, at the end of its start: two frames later the page counts as started, and the app is told
 *           ({started: true}); a notice shown meanwhile goes
 *   log()   a line for the app's start log (0.0.8: the iPhone app shows it; {log: text}): the page's own steps, what
 *           went wrong (at any time), its 3D scene, its first screen. And each second, {beat: 1}: the page is alive
 *           (a page whose work is stuck stops saying so)
 *   lines   (0.0.38) the same lines, kept here with the time (400 at most), and onLine(line) told each new one: app.js
 *           sends them to PocketGod on the computer, which keeps them (logs\phone\pocketgod)
 *
 * Not started 8 seconds after the page was read, or an error before it started that it doesn't get past within 2
 * seconds: a notice says so, and offers to try again or to open without the 3D scene, with what went wrong a tap away;
 * the app is told ({failed: true}), so it doesn't step in itself, and the launch picture (launch.js, 0.0.32), should it
 * still show, goes at once. The notice has the app's own look, and needs
 * nothing else of the page's to have run: the scene's sky and checkered floor, drawn here as the scene draws them
 * (without WebGL, which may be what failed), the ring as the scene draws it at rest (ring.js: pictures), and a glass
 * card; the stylesheet's colours where it came, else the same colours written here.
 * The iPhone app steps in only when the page says nothing at all (a stopped or stuck web process): ios/app.c.
 */
(function () {
  var boot = { errors: [], ok: false, safe: null, failed: false, lines: [], onLine: null };
  window.PG_BOOT = boot;
  try { boot.safe = window.PG_SAFE || JSON.parse(localStorage.getItem('pg.safe') || 'null'); } catch (e) { boot.safe = window.PG_SAFE || null; }

  function tell(message) {
    try {
      var w = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pocketgod;
      if (w) w.postMessage(message);
      else if (window.PocketGodAndroid) window.PocketGodAndroid.post(JSON.stringify(message));
    } catch (e) { /* no app around the page */ }
  }
  function stamp(level, text) {
    var d = new Date(), p = function (n, k) { n = String(n); while (n.length < (k || 2)) n = '0' + n; return n; };
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + '.' + p(d.getMilliseconds(), 3) + ' ' + level + ' ' + text;
  }
  function keep(level, text) {
    var line = stamp(level, String(text).slice(0, 2000));
    boot.lines.push(line);
    if (boot.lines.length > 400) boot.lines.shift();
    try { if (boot.onLine) boot.onLine(line); } catch (e) { /* (its own lines only) */ }
  }
  function log(text) { tell({ log: String(text).slice(0, 220) }); keep(/^(error|refused)/.test(String(text)) ? 'ERROR' : 'INFO ', text); }
  boot.log = log;
  try {
    log('guard running: ' + window.innerWidth + ' x ' + window.innerHeight + ' @' + (window.devicePixelRatio || 1) + 'x' +
      (boot.safe ? ', 3D scene off' : '') + ', ' + (String(navigator.userAgent).match(/OS [\d_]+/) || [''])[0].replace(/_/g, '.'));
  } catch (e) { /* (only words for the log) */ }
  setInterval(function () { tell({ beat: 1 }); }, 1000);
  document.addEventListener('visibilitychange', function () { log('page ' + document.visibilityState); });

  var notice = null;
  function hide() { if (notice && notice.parentNode) notice.parentNode.removeChild(notice); notice = null; }
  /* The notice's look (above), drawn only when it shows. Night, and day in light mode, as the app is. */
  function look() {
    var ring = window.PG_RING || {};
    return '.pgb{position:fixed;inset:0;z-index:2147483647;overflow:auto;-webkit-overflow-scrolling:touch;display:flex;' +
      'box-sizing:border-box;padding:max(28px,calc(env(safe-area-inset-top) + 20px)) 20px max(28px,calc(env(safe-area-inset-bottom) + 20px));' +
      'background:var(--sky,linear-gradient(180deg,#03050f,#1a1240 45%,#e0702a 72%,#241d33));color:var(--label,#f5f7fc);' +
      'font:17px/1.35 -apple-system,system-ui,sans-serif;-webkit-font-smoothing:antialiased;animation:pgb-show .35s ease both}' +
      '.pgb-ground{position:fixed;top:0;left:0;width:100%;height:100%;z-index:-1;pointer-events:none}' +
      // the ring, standing still, floating a little
      (ring.night ? '.pgb-ring{flex:none;width:' + ring.size[0] + 'px;height:' + ring.size[1] + 'px;background:url(' + ring.night + ') center/contain no-repeat;' +
        'filter:drop-shadow(0 16px 24px rgba(0,0,0,.4));animation:pgb-ring .8s cubic-bezier(.2,.9,.25,1) both,pgb-float 6s .8s ease-in-out infinite}' : '') +
      '.pgb-stack{margin:auto 0;width:100%;max-width:420px;display:flex;flex-direction:column;align-items:center;gap:26px}' +
      '.pgb-card{width:100%;box-sizing:border-box;padding:22px 20px 20px;border-radius:22px;' +
      'background:var(--glass,linear-gradient(180deg,rgba(42,58,104,.84),rgba(14,22,48,.86)));border:1px solid var(--glass-line,rgba(190,210,255,.3));' +
      'box-shadow:var(--glass-shadow,0 8px 22px rgba(0,0,0,.45));-webkit-backdrop-filter:blur(14px) saturate(160%);backdrop-filter:blur(14px) saturate(160%);' +
      'animation:pgb-in .55s .1s cubic-bezier(.2,.9,.25,1) both}' +
      '.pgb h1{margin:0 0 8px;font-size:1.32rem;line-height:1.2;font-weight:700;letter-spacing:-.01em}' +
      '.pgb p{margin:0;font-size:.94rem;line-height:1.42;color:var(--label2,#d3d9ea)}' +
      '.pgb details{margin:14px 0 0;border-radius:12px;background:var(--fill2,rgba(160,180,230,.1))}' +
      '.pgb summary{list-style:none;cursor:pointer;padding:11px 14px;font-size:.84rem;font-weight:600;color:var(--label2,#d3d9ea)}' +
      '.pgb summary::-webkit-details-marker{display:none}' +
      '.pgb summary::after{content:"";float:right;width:7px;height:7px;margin-top:5px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg);transition:transform .2s}' +
      '.pgb details[open] summary::after{transform:rotate(-135deg);margin-top:8px}' +
      '.pgb pre{margin:0;padding:0 14px 13px;white-space:pre-wrap;word-break:break-word;font:.74rem/1.45 ui-monospace,"SF Mono",Menlo,monospace;color:var(--cyan,#8fe6ee)}' +
      '.pgb-acts{display:flex;flex-direction:column;gap:10px;margin-top:18px}' +
      '.pgb button{appearance:none;-webkit-appearance:none;border:0;margin:0;min-height:50px;border-radius:25px;font:600 1rem/1.2 -apple-system,system-ui,sans-serif;' +
      'text-align:center;cursor:pointer;transition:transform .18s cubic-bezier(.3,1.45,.45,1),opacity .18s}' +
      '.pgb button:active{transform:scale(.97);opacity:.85}' +
      '.pgb .pgb-go{background:var(--tint,#f7b867);color:var(--on-tint,#1d0f00);box-shadow:var(--bevel,0 1px 3px rgba(0,0,0,.45))}' +
      '.pgb .pgb-quiet{background:var(--fill2,rgba(160,180,230,.1));color:var(--tint,#f7b867)}' +
      '@keyframes pgb-show{from{opacity:0}}' +
      '@keyframes pgb-in{from{opacity:0;transform:translateY(14px)}}' +
      '@keyframes pgb-ring{from{opacity:0;transform:translateY(12px) scale(.94)}}' +
      '@keyframes pgb-float{50%{transform:translateY(-7px)}}' +
      '.pgb{--pgb-day:0}' +
      '@media (prefers-reduced-motion:reduce){.pgb,.pgb-ring,.pgb-card{animation:none}.pgb button{transition:none}}';
  }
  /* The ground the ring stands over, as the scene draws it (app.js: its camera, sky, checkered floor, light and fog,
     Gilded's colours), a row of pixels at a time on a plain canvas. */
  var GROUND = {
    night: { top: [0.012, 0.02, 0.07], mid: [0.10, 0.07, 0.26], hor: [1.10, 0.42, 0.12], tiles: [[0.03, 0.04, 0.10], [0.80, 0.74, 0.64]] },
    day: { top: [0.22, 0.42, 0.80], mid: [0.55, 0.68, 0.90], hor: [1.00, 0.70, 0.40], tiles: [[0.12, 0.16, 0.30], [0.95, 0.92, 0.84]] }
  };
  function ground(canvas, day) {
    var s = GROUND[day ? 'day' : 'night'];
    var k = Math.min(window.devicePixelRatio || 1, 2);
    var W = Math.max(1, Math.round(window.innerWidth * k)), H = Math.max(1, Math.round(window.innerHeight * k));
    var g = canvas.getContext && canvas.getContext('2d');
    if (!g) return;
    canvas.width = W; canvas.height = H;
    function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
    function sky(y) {                         // (its sun is off to the side, out of view)
      y = Math.max(-0.2, Math.min(1, y));
      return y > 0.12 ? mix(s.mid, s.top, Math.min(1, (y - 0.12) / 0.7)) : mix(s.hor, s.mid, Math.max(0, y / 0.12));
    }
    function shown(c) {                       // (the scene's tone: c / (1 + c), then its curve)
      var o = [];
      for (var i = 0; i < 3; i++) o.push(Math.round(255 * Math.min(1, Math.sqrt(c[i] / (1 + c[i])) * 1.18)));
      return 'rgb(' + o.join(',') + ')';
    }
    function fr(x) { return x - Math.floor(x); }
    function across(p, w) {                   // (the checks across a row, softened over w as the scene softens them)
      return 2 * (Math.abs(fr((p - 0.5 * w) * 0.5) - 0.5) - Math.abs(fr((p + 0.5 * w) * 0.5) - 0.5)) / w;
    }
    // The camera: from (0, 0.42, 6.6) toward (0, -0.12, 0), 2.3 deep; a pixel's ray by its place over the width.
    var L = Math.sqrt(0.54 * 0.54 + 6.6 * 6.6), FY = -0.54 / L, FZ = -6.6 / L, UY = -FZ, UZ = FY;
    var res = window.innerWidth * 0.8;        // (the scene's own width in pixels, as it softens far checks for)
    for (var row = 0; row < H; row++) {
      var v = (H / 2 - row - 0.5) / W + 0.12;
      var dy = UY * v + FY * 2.3, dz = UZ * v + FZ * 2.3, len = Math.sqrt(dy * dy + dz * dz);
      var y = dy / len, t = y < -1e-4 ? -1.97 / y : -1;
      if (t < 0 || t >= 45) { g.fillStyle = shown(sky(y)); g.fillRect(0, row, W, 1); continue; }
      var fog = Math.min(1, Math.max(0, 1 - Math.exp(-0.0009 * t * t)));
      var cz = across((6.6 + dz / len * t) * 1.1, Math.max(0.02, t * 2.4 / res));
      var lit = [];
      for (var j = 0; j < 2; j++) {
        var base = mix(s.tiles[0], s.tiles[1], 0.5 - 0.5 * (j ? -cz : cz));
        var c = mix([base[0] * 0.5438, base[1] * 0.5438, base[2] * 0.5438], sky(y), fog), r = sky(-y);
        lit.push(shown([c[0] * 0.82 + 0.18 * (1 - fog) * r[0], c[1] * 0.82 + 0.18 * (1 - fog) * r[1], c[2] * 0.82 + 0.18 * (1 - fog) * r[2]]));
      }
      g.fillStyle = lit[0];
      g.fillRect(0, row, W, 1);
      if (Math.abs(cz) < 0.02) continue;
      g.fillStyle = lit[1];
      var wide = t / len, n0 = Math.floor(-0.5 * wide * 1.1), n1 = Math.ceil(0.5 * wide * 1.1);
      for (var n = n0; n <= n1; n++) {        // (odd tiles across the row: the other colour)
        if (!(n & 1)) continue;
        var x0 = W * (n / (1.1 * wide) + 0.5), x1 = W * ((n + 1) / (1.1 * wide) + 0.5);
        if (x1 > 0 && x0 < W) g.fillRect(Math.max(0, x0), row, Math.min(W, x1) - Math.max(0, x0), 1);
      }
    }
    g.fillStyle = day ? 'rgba(240,244,251,.22)' : 'rgba(5,9,22,.22)';   // (veiled a little, as the app's lists veil it)
    g.fillRect(0, 0, W, H);
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function show() {
    if (boot.ok || notice || !document.body) return;
    boot.failed = true;
    tell({ failed: true });
    try { if (window.PG_LAUNCH) window.PG_LAUNCH.away('notice'); } catch (e) { /* (0.0.32: the launch picture, gone at once) */ }
    var safe = boot.safe === 'no-scene';
    notice = el('div', 'pgb');
    notice.setAttribute('role', 'alert');
    var style = el('style');
    style.textContent = look();
    notice.appendChild(style);
    var land = el('canvas', 'pgb-ground');
    notice.appendChild(land);
    var stack = el('div', 'pgb-stack');
    if (window.PG_RING && window.PG_RING.night) stack.appendChild(el('div', 'pgb-ring'));
    var card = el('div', 'pgb-card');
    card.appendChild(el('h1', '', 'PocketGod couldn’t start'));
    card.appendChild(el('p', '', safe ? 'Even with its 3D scene off, it didn’t come up on this\u00a0phone. Try\u00a0again.'
      : boot.errors.length ? 'Something went wrong while it opened. Try again, or open it without the\u00a03D\u00a0scene.'
        : 'It didn’t come up in time. Try again, or open it without the\u00a03D\u00a0scene.'));
    if (boot.errors.length) {
      var more = el('details');
      more.appendChild(el('summary', '', 'What stopped it'));
      more.appendChild(el('pre', '', boot.errors.slice(0, 6).join('\n')));
      card.appendChild(more);
    }
    var acts = el('div', 'pgb-acts');
    var again = el('button', 'pgb-go', 'Try again');
    again.type = 'button';
    again.onclick = function () { location.reload(); };
    acts.appendChild(again);
    if (!safe) {
      var plain = el('button', 'pgb-quiet', 'Open without the 3D scene');
      plain.type = 'button';
      plain.onclick = function () {
        try { localStorage.setItem('pg.safe', JSON.stringify('no-scene')); } catch (e) { /* the app keeps it */ }
        if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pocketgod) tell({ safe: true });
        else location.reload();
      };
      acts.appendChild(plain);
    }
    card.appendChild(acts);
    stack.appendChild(card);
    notice.appendChild(stack);
    document.body.appendChild(notice);
    var mine = notice;
    function draw() {
      if (notice !== mine) return;
      try { ground(land, getComputedStyle(mine).getPropertyValue('--pgb-day').trim() === '1'); } catch (e) { /* the sky alone */ }
    }
    draw();
    window.addEventListener('resize', draw);
  }

  function note(text) {
    if (boot.ok) return;
    if (boot.errors.length < 20) boot.errors.push(String(text).slice(0, 300));
    setTimeout(show, 2000);
  }
  window.addEventListener('error', function (e) {
    if (!e || !e.message) return;                       // (a picture that didn't load, not the page's code)
    log('error: ' + e.message + (e.lineno ? ' (line ' + e.lineno + ')' : ''));
    note(e.message + (e.lineno ? ' (line ' + e.lineno + ')' : ''));
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    log('refused: ' + ((r && (r.message || r)) || 'a promise was refused'));
    note((r && (r.message || r)) || 'a promise was refused');
  });
  boot.note = note;

  boot.done = function () {
    log('the page has run its start; drawing');
    var raf = window.requestAnimationFrame || function (f) { return setTimeout(f, 16); };
    raf(function () {
      raf(function () {
        if (boot.ok) return;
        boot.ok = true;
        hide();
        log('two frames drawn: started');
        tell({ started: true });
      });
    });
  };
  document.addEventListener('DOMContentLoaded', function () { log('document read'); setTimeout(show, 8000); });
  window.addEventListener('load', function () { log('everything loaded'); });
})();
