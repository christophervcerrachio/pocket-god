'use strict';
/*
 * PocketGod's palettes. Each colours the whole app: the scene (its sky, the floor, the ring's metal and its heart's
 * glow, the sun) and the interface over it (the glass and the panes, the words, the tint for what can be tapped, your
 * messages' bubbles), in light mode and in dark, as the phone is set. One is chosen in Settings, Colors, and kept on
 * the phone (pg.palette).
 *
 * This runs in the page's head, before anything is drawn, so the app never shows other colours first: the chosen one's
 * CSS (its own <style id="pg-palette">, after the stylesheet's) is made from the stylesheet itself. Should that fail on
 * a phone, the stylesheet's own colours stay (Gilded's), the reason goes to the start's record (guard.js), and
 * window.PG_PALETTES is there all the same. The stylesheet is read with plain counted loops (iOS 16's Safari is the
 * oldest it must run on).
 *
 * A palette names the scene's colours outright, in the shader's own light (linear; past 1 for a glow), and the
 * interface's by hue (OKLCH): the stylesheet's own colours, Gilded's, are turned to the palette's hues, each keeping its
 * lightness, so the words keep the contrast measured for Gilded (docs/design.md). The tint is then made as dark (light
 * mode) or as light (dark mode) as it needs to be for 4.6:1 on the glass, over the palette's own scene; the words on it
 * are white or near black, whichever reads better (4.5:1 at least); and the words themselves are made as light (or dark)
 * as they need to be on that glass (WORDS). Gilded is the stylesheet's own, with only that.
 *
 *   n: [hue, chroma ×]      the neutrals: panes, glass, bars, words, lines (Gilded's are blue-grey, hue 266)
 *   t: [hue light, hue dark, chroma ×]   the tint (Gilded's: 48.5 and 71.6, a deep amber and a gold)
 *   u: [hue, chroma ×]      your messages' bubbles (Gilded's: 265, blue)
 *   sky: {n: [top, middle, horizon], d: [...]}   night (dark mode) and day (light mode)
 *   floor: {n: [dark tile, light tile], d: [...]}
 *   metal, heart, sun
 *
 * window.PG_PALETTES: list, get(id), current(), apply(id), css(id), scene(id), swatch(id, day).
 */
(() => {
  const P = [
    { id: 'gilded', name: 'Gilded', n: [266, 1], t: [48.5, 71.6, 1], u: [265, 1],
      sky: { n: [[0.012, 0.02, 0.07], [0.10, 0.07, 0.26], [1.10, 0.42, 0.12]], d: [[0.22, 0.42, 0.80], [0.55, 0.68, 0.90], [1.00, 0.70, 0.40]] },
      floor: { n: [[0.03, 0.04, 0.10], [0.80, 0.74, 0.64]], d: [[0.12, 0.16, 0.30], [0.95, 0.92, 0.84]] },
      metal: [1.0, 0.70, 0.22], heart: [1.0, 0.58, 0.20], sun: [1.0, 0.75, 0.45] },
    { id: 'ember', name: 'Ember', n: [35, 0.9], t: [32, 45, 1.1], u: [25, 0.9],
      sky: { n: [[0.02, 0.006, 0.006], [0.20, 0.035, 0.025], [1.35, 0.28, 0.06]], d: [[0.50, 0.30, 0.26], [0.86, 0.62, 0.50], [1.05, 0.55, 0.30]] },
      floor: { n: [[0.05, 0.02, 0.02], [0.60, 0.34, 0.24]], d: [[0.32, 0.13, 0.09], [0.93, 0.80, 0.70]] },
      metal: [1.0, 0.36, 0.16], heart: [1.0, 0.30, 0.06], sun: [1.0, 0.55, 0.30] },
    { id: 'glacier', name: 'Glacier', n: [235, 1], t: [245, 230, 1], u: [235, 1],
      sky: { n: [[0.004, 0.016, 0.035], [0.04, 0.11, 0.21], [0.35, 0.66, 0.98]], d: [[0.32, 0.58, 0.92], [0.74, 0.87, 0.98], [0.95, 0.98, 1.0]] },
      floor: { n: [[0.02, 0.035, 0.06], [0.55, 0.66, 0.78]], d: [[0.24, 0.37, 0.52], [0.92, 0.96, 1.0]] },
      metal: [0.74, 0.86, 1.0], heart: [0.45, 0.82, 1.0], sun: [0.85, 0.93, 1.0] },
    { id: 'jade', name: 'Jade', n: [165, 0.9], t: [160, 155, 1], u: [165, 1],
      sky: { n: [[0.004, 0.03, 0.024], [0.03, 0.13, 0.10], [0.62, 0.92, 0.48]], d: [[0.30, 0.56, 0.55], [0.66, 0.83, 0.76], [0.96, 0.93, 0.70]] },
      floor: { n: [[0.02, 0.05, 0.04], [0.50, 0.64, 0.54]], d: [[0.14, 0.30, 0.25], [0.90, 0.95, 0.87]] },
      metal: [0.30, 0.92, 0.60], heart: [0.62, 1.0, 0.66], sun: [0.92, 1.0, 0.80] },
    { id: 'amethyst', name: 'Amethyst', n: [300, 1], t: [305, 300, 1], u: [300, 1],
      sky: { n: [[0.02, 0.005, 0.05], [0.15, 0.04, 0.30], [1.0, 0.36, 0.80]], d: [[0.46, 0.36, 0.82], [0.80, 0.71, 0.96], [1.0, 0.76, 0.86]] },
      floor: { n: [[0.04, 0.02, 0.08], [0.64, 0.54, 0.76]], d: [[0.25, 0.16, 0.42], [0.95, 0.91, 0.99]] },
      metal: [0.76, 0.46, 1.0], heart: [0.96, 0.52, 1.0], sun: [1.0, 0.82, 0.96] },
    { id: 'sakura', name: 'Sakura', n: [355, 0.6], t: [0, 355, 1], u: [350, 0.8],
      sky: { n: [[0.03, 0.012, 0.03], [0.21, 0.07, 0.15], [1.15, 0.48, 0.55]], d: [[0.56, 0.62, 0.90], [0.96, 0.80, 0.88], [1.0, 0.86, 0.82]] },
      floor: { n: [[0.05, 0.025, 0.04], [0.80, 0.62, 0.68]], d: [[0.46, 0.26, 0.34], [0.99, 0.94, 0.95]] },
      metal: [1.0, 0.62, 0.74], heart: [1.0, 0.78, 0.86], sun: [1.0, 0.86, 0.86] },
    { id: 'abyss', name: 'Abyss', n: [215, 1.1], t: [200, 190, 1], u: [210, 1],
      sky: { n: [[0.0, 0.008, 0.018], [0.0, 0.06, 0.10], [0.0, 0.78, 0.74]], d: [[0.05, 0.36, 0.46], [0.36, 0.71, 0.76], [0.82, 0.96, 0.92]] },
      floor: { n: [[0.0, 0.03, 0.05], [0.10, 0.46, 0.52]], d: [[0.05, 0.22, 0.28], [0.80, 0.94, 0.94]] },
      metal: [0.22, 1.0, 0.90], heart: [0.32, 1.0, 0.96], sun: [0.70, 1.0, 0.95] },
    { id: 'saffron', name: 'Saffron', n: [80, 0.7], t: [70, 85, 1], u: [75, 0.8],
      sky: { n: [[0.03, 0.02, 0.01], [0.21, 0.11, 0.03], [1.35, 0.74, 0.10]], d: [[0.30, 0.55, 0.95], [0.72, 0.83, 0.98], [1.0, 0.91, 0.56]] },
      floor: { n: [[0.06, 0.04, 0.02], [0.86, 0.72, 0.42]], d: [[0.56, 0.36, 0.10], [0.99, 0.95, 0.80]] },
      metal: [1.0, 0.84, 0.14], heart: [1.0, 0.93, 0.42], sun: [1.0, 0.95, 0.70] },
    { id: 'noir', name: 'Noir', n: [266, 0], t: [266, 266, 0], u: [266, 0],
      sky: { n: [[0.005, 0.005, 0.006], [0.05, 0.05, 0.055], [0.62, 0.62, 0.64]], d: [[0.44, 0.46, 0.49], [0.78, 0.79, 0.80], [0.98, 0.98, 0.98]] },
      floor: { n: [[0.02, 0.02, 0.02], [0.56, 0.56, 0.56]], d: [[0.18, 0.18, 0.19], [0.95, 0.95, 0.95]] },
      metal: [0.86, 0.87, 0.89], heart: [1.0, 1.0, 1.0], sun: [1.0, 1.0, 1.0] },
    { id: 'synthwave', name: 'Synthwave', n: [300, 1.1], t: [340, 330, 1.2], u: [320, 1],
      sky: { n: [[0.02, 0.0, 0.05], [0.26, 0.02, 0.36], [1.25, 0.20, 0.66]], d: [[0.36, 0.20, 0.66], [0.86, 0.46, 0.86], [1.0, 0.70, 0.56]] },
      floor: { n: [[0.03, 0.0, 0.07], [0.20, 0.62, 0.95]], d: [[0.30, 0.10, 0.46], [0.95, 0.85, 0.98]] },
      metal: [1.0, 0.34, 0.86], heart: [0.30, 1.0, 1.0], sun: [1.0, 0.56, 0.76] },
    { id: 'dune', name: 'Dune', n: [60, 0.8], t: [42, 55, 1], u: [55, 0.8],
      sky: { n: [[0.02, 0.012, 0.01], [0.13, 0.075, 0.06], [1.15, 0.56, 0.25]], d: [[0.46, 0.60, 0.80], [0.88, 0.80, 0.68], [1.0, 0.82, 0.55]] },
      floor: { n: [[0.05, 0.03, 0.02], [0.74, 0.57, 0.40]], d: [[0.56, 0.34, 0.20], [0.98, 0.90, 0.76]] },
      metal: [0.96, 0.54, 0.30], heart: [1.0, 0.80, 0.55], sun: [1.0, 0.85, 0.60] },
    { id: 'aurora', name: 'Aurora', n: [190, 1], t: [150, 165, 1], u: [290, 0.8],
      sky: { n: [[0.0, 0.02, 0.03], [0.04, 0.26, 0.20], [0.56, 0.24, 0.90]], d: [[0.24, 0.45, 0.70], [0.56, 0.86, 0.76], [0.86, 0.76, 1.0]] },
      floor: { n: [[0.01, 0.03, 0.04], [0.40, 0.60, 0.66]], d: [[0.15, 0.25, 0.35], [0.90, 0.96, 0.98]] },
      metal: [0.58, 0.96, 0.84], heart: [0.78, 0.52, 1.0], sun: [0.85, 1.0, 0.95] },
    { id: 'patina', name: 'Patina', n: [180, 0.9], t: [178, 170, 1], u: [180, 0.9],
      sky: { n: [[0.01, 0.02, 0.02], [0.05, 0.12, 0.11], [0.88, 0.46, 0.25]], d: [[0.34, 0.55, 0.60], [0.70, 0.82, 0.80], [0.98, 0.80, 0.62]] },
      floor: { n: [[0.02, 0.04, 0.04], [0.45, 0.60, 0.56]], d: [[0.20, 0.35, 0.33], [0.90, 0.95, 0.92]] },
      metal: [0.96, 0.55, 0.34], heart: [0.40, 0.96, 0.80], sun: [1.0, 0.85, 0.70] },
    { id: 'rose-gold', name: 'Rose Gold', n: [15, 0.6], t: [22, 35, 1], u: [12, 0.7],
      sky: { n: [[0.02, 0.01, 0.015], [0.16, 0.07, 0.10], [1.05, 0.56, 0.46]], d: [[0.60, 0.55, 0.76], [0.95, 0.85, 0.86], [1.0, 0.88, 0.78]] },
      floor: { n: [[0.04, 0.02, 0.03], [0.76, 0.62, 0.60]], d: [[0.40, 0.25, 0.27], [0.98, 0.93, 0.92]] },
      metal: [1.0, 0.66, 0.54], heart: [1.0, 0.82, 0.72], sun: [1.0, 0.86, 0.78] },
    { id: 'midnight', name: 'Midnight', n: [268, 1.3], t: [275, 270, 1], u: [268, 1.1],
      sky: { n: [[0.0, 0.0, 0.02], [0.02, 0.03, 0.13], [0.22, 0.32, 0.80]], d: [[0.10, 0.24, 0.64], [0.45, 0.60, 0.90], [0.86, 0.88, 1.0]] },
      floor: { n: [[0.01, 0.01, 0.04], [0.36, 0.41, 0.62]], d: [[0.08, 0.12, 0.30], [0.88, 0.90, 0.98]] },
      metal: [0.82, 0.84, 0.96], heart: [0.56, 0.66, 1.0], sun: [0.85, 0.88, 1.0] },
    { id: 'matcha', name: 'Matcha', n: [120, 0.7], t: [130, 120, 1], u: [115, 0.8],
      sky: { n: [[0.01, 0.015, 0.008], [0.07, 0.10, 0.05], [0.82, 0.88, 0.42]], d: [[0.55, 0.70, 0.65], [0.85, 0.90, 0.78], [1.0, 0.97, 0.85]] },
      floor: { n: [[0.03, 0.04, 0.02], [0.62, 0.68, 0.50]], d: [[0.35, 0.45, 0.25], [0.97, 0.97, 0.90]] },
      metal: [0.66, 0.82, 0.34], heart: [0.96, 1.0, 0.76], sun: [1.0, 1.0, 0.85] },
  ];
  const BASE = { n: 266, tl: 48.5, td: 71.6, u: 265 };
  const GROUPS = {
    n: ['--veil-list', '--veil-chat', '--veil-clear', '--veil-grouped', '--scrim', '--bg', '--bg2', '--cell', '--raised',
      '--panel', '--sheet', '--label', '--label2', '--label3', '--sep', '--fill', '--fill2', '--bar', '--shade', '--bevel',
      '--glass', '--glass-line', '--glass-low', '--glass-shadow', '--sheen', '--code', '--act-gray'],
    t: ['--tint', '--tint-soft', '--tint-glow', '--on-tint'],
    u: ['--bubble', '--bubble-edge'],
  };
  /* Words, and the contrast each needs on the glass (with the palette's own scene behind it at its worst): made lighter
     (dark mode) or darker (light mode), their hue kept, until they have it. */
  const WORDS = { '--label': 7, '--label2': 4.5, '--label3': 3, '--cyan': 4.5, '--red': 4.5, '--amber': 4.5, '--ok': 4.5 };

  // ---- colour: sRGB (0..255) to OKLCH and back (Björn Ottosson's OKLab), and WCAG's contrast

  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055);
  function toLch(rgb) {
    const [R, G, B] = rgb.map((v) => lin(v / 255));
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
  }
  function raw([L, C, h]) {
    const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gam);
  }
  /* (back to sRGB, the chroma lessened until it fits: the hue and the lightness kept) */
  function toRgb([L, C, h]) {
    const lo = Math.min(1, Math.max(0, L));
    let c = C, v = raw([lo, c, h]);
    while (c > 0 && v.some((x) => x < -0.0005 || x > 1.0005)) { c = Math.max(0, c - 0.004); v = raw([lo, c, h]); }
    return v.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255));
  }
  const lum = (rgb) => { const [r, g, b] = rgb.map((v) => lin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const mixRgb = (a, b, k) => a.map((v, i) => Math.round(v * (1 - k) + b[i] * k));
  /* The scene's colour as the shader shows it (its tone curve), in sRGB 0..255. */
  const shown = (c) => c.map((v) => Math.round(Math.min(1, Math.sqrt(v / (1 + v)) * 1.18) * 255));
  const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');

  // ---- the stylesheet's own colours, and the palette's made from them

  const COLOR = /#([0-9a-f]{6})\b|rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)/gi;
  function recolor(value, turn) {
    return value.replace(COLOR, (all, h6, r, g, b, a) => {
      const rgb = h6 ? [0, 2, 4].map((i) => parseInt(h6.slice(i, i + 2), 16)) : [r, g, b].map(Number);
      const out = turn(rgb);
      return a !== undefined || (!h6 && all.startsWith('rgba')) ? `rgba(${out.join(', ')}, ${a ?? 1})` : hex(out);
    });
  }
  let base = null;                      // {light: {--name: value}, dark: {...}}: the stylesheet's
  function readBase() {
    if (base) return base;
    base = { light: {}, dark: {} };
    const take = (style, into) => { for (const name of [...GROUPS.n, ...GROUPS.t, ...GROUPS.u, ...Object.keys(WORDS)]) { const v = style.getPropertyValue(name).trim(); if (v) into[name] = v; } };
    const sheets = document.styleSheets;
    for (let s = 0; s < sheets.length; s++) {
      let rules;
      try { rules = sheets[s].cssRules; } catch { continue; }
      if (!rules) continue;
      for (let r = 0; r < rules.length; r++) {
        const rule = rules[r];
        if (rule.selectorText === ':root' && rule.style && rule.style.getPropertyValue('--tint')) take(rule.style, base.light);
        if (rule.media && rule.cssRules && /dark/.test(rule.media.mediaText || rule.conditionText || '')) {
          for (let i = 0; i < rule.cssRules.length; i++) {
            const inner = rule.cssRules[i];
            if (inner.selectorText === ':root' && inner.style) take(inner.style, base.dark);
          }
        }
      }
      if (base.light['--tint']) break;
    }
    return base;
  }
  const turnHue = (h, by) => (h + by + 360) % 360;
  /* The colours of one mode, as the palette has them. */
  function vars(p, mode) {
    const b = readBase()[mode], out = {};
    const day = mode === 'light';
    const [nh, nk] = p.n, [tl, td, tk] = p.t, [uh, uk] = p.u;
    const neutral = (rgb) => { const [L, C, h] = toLch(rgb); return toRgb([L, C * nk, turnHue(h, nh - BASE.n)]); };
    for (const name of GROUPS.n) if (b[name]) out[name] = recolor(b[name], neutral);
    const bubble = (rgb) => { const [L, C, h] = toLch(rgb); return toRgb([L, C * uk, turnHue(h, uh - BASE.u)]); };
    for (const name of GROUPS.u) if (b[name]) out[name] = recolor(b[name], bubble);
    // The tint: its hue, then as dark (or light) as reading it on the glass, over this palette's scene, needs.
    const first = (v) => { let rgb = null; recolor(v, (c) => { rgb = rgb || c; return c; }); return rgb; };
    const glassOver = (scene) => (day ? mixRgb(scene, [255, 255, 255], 0.8) : mixRgb(scene, neutral(first(b['--glass']) || [42, 58, 104]), 0.84));
    const behind = day ? shown(p.floor.d[0]) : shown(p.sky.n[2]);       // (the worst place behind a pane)
    const glass = glassOver(behind);
    const hue = day ? tl : td;
    const by = hue - (day ? BASE.tl : BASE.td);
    const [L0, C0] = toLch(first(b['--tint']));
    const darkOn = toRgb([0.18, 0.04 * tk, turnHue(BASE.td, by)]);
    let dL = 0, tint = toRgb([L0, C0 * tk, hue]);
    const readsOn = (t) => Math.max(contrast(t, [255, 255, 255]), contrast(t, darkOn));
    for (let i = 0; i < 60 && (contrast(tint, glass) < 4.6 || readsOn(tint) < 4.5); i++) {
      dL += day ? -0.01 : 0.01;
      tint = toRgb([L0 + dL, C0 * tk, hue]);
    }
    const on = contrast(tint, [255, 255, 255]) >= contrast(tint, darkOn) ? [255, 255, 255] : darkOn;
    const tinted = (rgb) => { const [L, C, h] = toLch(rgb); return toRgb([L + dL, C * tk, turnHue(h, by)]); };
    for (const name of ['--tint', '--tint-soft', '--tint-glow']) if (b[name]) out[name] = recolor(b[name], tinted);
    out['--on-tint'] = hex(on);
    for (const [name, need] of Object.entries(WORDS)) {
      const was = out[name] || b[name] || (mode === 'dark' && base.light[name]);
      if (!was) continue;
      let [L, C, h] = toLch(first(was)), rgb = first(was);
      for (let i = 0; i < 50 && contrast(rgb, glass) < need; i++) { L += day ? -0.01 : 0.01; rgb = toRgb([L, C, h]); }
      out[name] = hex(rgb);
    }
    // Where the scene can't be drawn: its sky, as a gradient.
    const s = day ? p.sky.d : p.sky.n, f = day ? p.floor.d : p.floor.n;
    out['--sky'] = `linear-gradient(180deg, ${hex(shown(s[0]))}, ${hex(shown(s[1]))} 45%, ${hex(shown(s[2]))} 72%, ${hex(shown(f[0].map((v, i) => (v + f[1][i]) / 2)))})`;
    return out;
  }
  const block = (o) => Object.entries(o).map(([k, v]) => `  ${k}: ${v};`).join('\n');
  function css(id) {
    const p = get(id);
    if (!p) return '';
    return `:root {\n${block(vars(p, 'light'))}\n}\n@media (prefers-color-scheme: dark) {\n:root {\n${block(vars(p, 'dark'))}\n}\n}\n`;
  }

  // ---- the chosen one

  const get = (id) => P.find((p) => p.id === id) || null;
  function stored() { try { return JSON.parse(localStorage.getItem('pg.palette')); } catch { return null; } }
  let now = get(stored()) ? stored() : 'gilded';
  const made = {};
  function apply(id) {
    if (!get(id)) id = 'gilded';
    let text = '';
    try { text = made[id] || (made[id] = css(id)); } catch (e) {
      if (window.PG_BOOT) window.PG_BOOT.errors.push(`The colors of ${id} couldn't be made: ${e && e.message}`);
      return now;
    }
    now = id;
    let el = document.getElementById('pg-palette');
    if (!el) { el = document.createElement('style'); el.id = 'pg-palette'; (document.head || document.documentElement).appendChild(el); }
    el.textContent = text;
    document.documentElement.setAttribute('data-palette', id);
    try { localStorage.setItem('pg.palette', JSON.stringify(id)); } catch { /* kept for now only */ }
    return id;
  }
  /* The scene's colours, for the shader. */
  function scene(id) {
    const p = get(id) || P[0];
    const wake = p.metal.map((v) => v + (1 - v) * 0.45);
    return { skyN: p.sky.n.flat(), skyD: p.sky.d.flat(), floorN: p.floor.n.flat(), floorD: p.floor.d.flat(),
      metal: p.metal, heart: p.heart, sun: p.sun, wake };
  }
  /* A swatch's colours (CSS), as the scene shows them by day or by night. */
  function swatch(id, day) {
    const p = get(id) || P[0];
    const s = day ? p.sky.d : p.sky.n, f = day ? p.floor.d : p.floor.n;
    return { top: hex(shown(s[0])), mid: hex(shown(s[1])), hor: hex(shown(s[2])), tile1: hex(shown(f[0])),
      tile2: hex(shown(f[1])), metal: hex(shown(p.metal)), heart: hex(shown(p.heart)),
      heart2: `rgba(${shown(p.heart).join(', ')}, 0.45)` };      // (the heart's glow, faded: no color-mix, for iOS 16.0)
  }
  try { apply(now); } catch (e) { if (window.PG_BOOT) window.PG_BOOT.errors.push(`The colors couldn't be put in: ${e && e.message}`); }
  window.PG_PALETTES = { list: P, get, current: () => now, apply, css, scene, swatch, contrast, toLch, toRgb, vars };
})();
