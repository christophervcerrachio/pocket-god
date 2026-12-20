'use strict';
/*
 * PocketGod's palettes. Each is a world of its own and colours the whole app: the scene (`world`: its sky, its floor,
 * its ring and the ring's heart, their shapes, materials and colours, and its particles: scene.js says each kind) and
 * the interface over it (the glass and the panes, the words, the tint for what can be tapped, your messages' bubbles),
 * in light mode and in dark, as the phone is set. The scene is always by night (the owner's choice: "i like night").
 * One is chosen in Settings, Colors, and kept on the phone (pg.palette).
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
 *   world: {sky, floor, ring, heart: the kinds; skyTop, skyMid, skyHor, floorA, floorB, ringA, heartC ...: colours;
 *           shape: [the ring's radius, its tube's, the heart's, facets]; parts: {kind, count, a, b, size, speed};
 *           lines: drawn as its lines alone (Contour); shows: {skyTop, skyMid, skyHor, floorA, floorB} how it looks on
 *           screen when that isn't its colours, for its glass and the sky drawn where the scene can't be}
 *           (scene.js: THEME and theme() say each value)
 *
 * window.PG_PALETTES: list, get(id), current(), apply(id), css(id), scene(id) (the world), swatch(id) (its picture).
 */
(() => {
  const P = [
    { id: 'gilded', name: 'Gilded', n: [266, 1], t: [48.5, 71.6, 1], u: [265, 1],
      world: { sky: 'dusk', floor: 'checker', ring: 'metal', heart: 'chrome',
        skyTop: [0.012, 0.02, 0.07], skyMid: [0.10, 0.07, 0.26],
        skyHor: [1.10, 0.42, 0.12], sunCol: [1.0, 0.75, 0.45], sunSharp: 400,
        floorA: [0.03, 0.04, 0.10], floorB: [0.80, 0.74, 0.64],
        floorScale: 1.1, floorGloss: 0.18, ringA: [1.0, 0.70, 0.22], heartC: [1.0, 0.58, 0.20], shape: [1.15, 0.2, 0.42, 0],
        parts: { kind: 'motes', count: 180, a: [1.6, 1.25, 0.65], size: 0.014, speed: 1 } } },
    { id: 'ember', name: 'Ember', n: [35, 0.9], t: [32, 45, 1.1], u: [25, 0.9],
      world: { sky: 'embers', floor: 'lava', ring: 'magma', heart: 'glow', glow: true,
        skyTop: [0.012, 0.003, 0.003], skyMid: [0.07, 0.014, 0.009], skyHor: [0.62, 0.12, 0.025], sunCol: [1.0, 0.5, 0.25], sunSharp: 300,
        accA: [1.0, 0.30, 0.05], accAmt: 1, accB: [0.02, 0.008, 0.007],
        floorA: [0.012, 0.008, 0.007], floorB: [0.035, 0.018, 0.013], floorC: [1.4, 0.40, 0.06], floorScale: 0.9, floorGloss: 0.04,
        ringA: [0.03, 0.018, 0.015], ringB: [1.5, 0.45, 0.07], ringP: 1.0, heartC: [1.0, 0.32, 0.05],
        glowC: [1.0, 0.25, 0.04], glowAmt: 0.25, shape: [1.12, 0.24, 0.42, 0], look: [0.6, 0.12, 1, 0], fogD: 0.0008,
        parts: { kind: 'embers', count: 640, a: [3.0, 1.1, 0.18], b: [1.8, 0.22, 0.04], size: 0.03, speed: 1 } } },
    { id: 'glacier', name: 'Glacier', n: [235, 1], t: [245, 230, 1], u: [235, 1],
      world: { sky: 'clouds', floor: 'ice', ring: 'glass', heart: 'glass',
        skyTop: [0.004, 0.016, 0.035], skyMid: [0.04, 0.11, 0.21],
        skyHor: [0.35, 0.66, 0.98], sunCol: [0.85, 0.93, 1.0], sunSharp: 500, skyP: 0.3,
        accA: [0.30, 0.42, 0.62], accB: [0.03, 0.06, 0.12], accAmt: 0.85,
        floorA: [0.03, 0.06, 0.10], floorB: [0.08, 0.19, 0.32],
        floorC: [0.45, 0.65, 0.85], floorScale: 0.7, floorGloss: 0.28,
        ringA: [0.80, 0.93, 1.0], ringB: [0.70, 0.86, 1.0], ringP: 0.35, heartC: [0.45, 0.82, 1.0],
        shape: [1.15, 0.19, 0.42, 0], look: [0.3, 0.18, 1, 0],
        parts: { kind: 'snow', count: 420, a: [0.95, 0.98, 1.0], size: 0.03, speed: 1 } } },
    { id: 'jade', name: 'Jade', n: [165, 0.9], t: [160, 155, 1], u: [165, 1],
      world: { sky: 'ridges', floor: 'tiles', ring: 'jade', heart: 'pearl',
        skyTop: [0.004, 0.03, 0.024], skyMid: [0.03, 0.12, 0.09],
        skyHor: [0.45, 0.72, 0.42], sunCol: [0.92, 1.0, 0.80], sunSharp: 400,
        accA: [0.02, 0.08, 0.06], accB: [0.01, 0.04, 0.03], accP: 0.6,
        floorA: [0.03, 0.09, 0.06], floorB: [0.06, 0.15, 0.10],
        floorC: [0.45, 0.70, 0.55], floorScale: 0.55, floorGloss: 0.22, floorP: 0.8,
        ringA: [0.05, 0.34, 0.18], ringB: [0.40, 0.95, 0.58], heartC: [0.95, 0.98, 0.92], shape: [1.12, 0.22, 0.42, 0],
        look: [0.4, 0.2, 1, 0],
        parts: { kind: 'fireflies', count: 70, a: [0.85, 1.0, 0.45], size: 0.020, speed: 1 } } },
    { id: 'amethyst', name: 'Amethyst', n: [300, 1], t: [305, 300, 1], u: [300, 1],
      world: { sky: 'nebula', floor: 'hex', ring: 'gem', heart: 'glow', facets: true,
        skyTop: [0.008, 0.003, 0.025], skyMid: [0.09, 0.03, 0.20],
        skyHor: [0.70, 0.26, 0.62], sunCol: [1.0, 0.82, 0.96], stars: 1,
        accA: [0.45, 0.15, 0.85], accB: [0.95, 0.25, 0.55], accAmt: 0.55,
        floorA: [0.025, 0.01, 0.05], floorB: [0.06, 0.025, 0.11],
        floorC: [0.70, 0.32, 1.0], floorScale: 1.0, floorGloss: 0.2,
        ringA: [0.70, 0.36, 1.0], ringB: [0.42, 0.12, 0.85], heartC: [0.96, 0.52, 1.0], shape: [1.15, 0.21, 0.40, 28],
        look: [0.3, 0.18, 1, 0],
        parts: { kind: 'sparkles', count: 120, a: [1.0, 0.85, 1.0], size: 0.05, speed: 1 } } },
    { id: 'sakura', name: 'Sakura', n: [355, 0.6], t: [0, 355, 1], u: [350, 0.8],
      world: { sky: 'petals', floor: 'water', ring: 'pearl', heart: 'pearl',
        skyTop: [0.03, 0.012, 0.03], skyMid: [0.21, 0.07, 0.15],
        skyHor: [1.15, 0.48, 0.55], sunCol: [1.0, 0.86, 0.86], sunSharp: 400,
        accA: [1.0, 0.70, 0.80], accAmt: 0.9,
        floorA: [0.03, 0.012, 0.025], floorC: [1.0, 0.70, 0.80], floorP: 0.007,
        floorScale: 0.9, floorGloss: 0.55, ringA: [1.0, 0.70, 0.80], ringB: [1.0, 0.92, 1.0], heartC: [1.0, 0.95, 0.96],
        shape: [1.15, 0.21, 0.42, 0], look: [0.4, 0.2, 1, 0],
        parts: { kind: 'petals', count: 170, a: [1.0, 0.72, 0.82], b: [1.0, 0.88, 0.92], size: 0.055, speed: 1 } } },
    { id: 'abyss', name: 'Abyss', n: [215, 1.1], t: [200, 190, 1], u: [210, 1],
      world: { sky: 'sea', floor: 'seabed', ring: 'neon', heart: 'glow', glow: true, sunEl: 1.25, sunAz: -2.6,
        skyTop: [0.0, 0.07, 0.11], skyMid: [0.0, 0.04, 0.075],
        skyHor: [0.0, 0.05, 0.08], sunCol: [0.55, 0.95, 0.95],
        accA: [0.10, 0.55, 0.55], accAmt: 1,
        floorA: [0.02, 0.05, 0.06], floorB: [0.05, 0.10, 0.10],
        floorC: [0.12, 0.55, 0.50], floorScale: 0.8, floorGloss: 0.0,
        fogC: [0.0, 0.05, 0.08], fogD: 0.010,
        ringA: [0.22, 1.0, 0.90], ringB: [0.40, 1.0, 1.0], heartC: [0.32, 1.0, 0.96],
        glowC: [0.08, 0.85, 0.75], glowAmt: 0.4, shape: [1.15, 0.17, 0.40, 0], look: [0.5, 0.16, 1, 0],
        parts: { kind: 'bubbles', count: 170, a: [0.55, 1.0, 0.95], size: 0.03, speed: 1 } } },
    { id: 'saffron', name: 'Saffron', n: [80, 0.7], t: [70, 85, 1], u: [75, 0.8],
      world: { sky: 'dusk', floor: 'tiles', ring: 'brushed', heart: 'chrome', ribs: true,
        skyTop: [0.03, 0.02, 0.01], skyMid: [0.21, 0.11, 0.03],
        skyHor: [1.35, 0.74, 0.10], sunCol: [1.0, 0.92, 0.6], sunSharp: 120, sunEl: 0.16,
        floorA: [0.12, 0.04, 0.02], floorB: [0.20, 0.08, 0.03],
        floorC: [0.45, 0.38, 0.26], floorScale: 1.3, floorGloss: 0.1, floorP: 0,
        ringA: [1.0, 0.80, 0.22], ringP: 36, ringRough: 0.04, heartC: [1.0, 0.93, 0.42], heartP: 0.3, shape: [1.15, 0.22, 0.42, 0],
        parts: { kind: 'motes', count: 200, a: [1.0, 0.86, 0.45], size: 0.010, speed: 1 } } },
    { id: 'noir', name: 'Noir', n: [266, 0], t: [266, 266, 0], u: [266, 0],
      world: { sky: 'studio', floor: 'checker', ring: 'metal', heart: 'dark', grain: true,
        skyTop: [0.004, 0.004, 0.005], skyMid: [0.035, 0.035, 0.04],
        skyHor: [0.16, 0.16, 0.17], sunCol: [1.0, 1.0, 1.0], accA: [0.9, 0.9, 0.92], accAmt: 0.6,
        floorA: [0.008, 0.008, 0.009], floorB: [0.50, 0.50, 0.51],
        floorScale: 1.1, floorGloss: 0.45, ringA: [0.88, 0.89, 0.91], heartC: [0.3, 0.3, 0.32],
        shape: [1.15, 0.2, 0.42, 0], look: [0, 0.16, 1, 0.05],
        parts: { kind: 'motes', count: 160, a: [0.9, 0.9, 0.92], size: 0.009, speed: 0.8 } } },
    { id: 'synthwave', name: 'Synthwave', n: [300, 1.1], t: [340, 330, 1.2], u: [320, 1],
      world: { sky: 'synth', floor: 'grid', ring: 'neon', heart: 'chrome', glow: true,
        skyTop: [0.02, 0.0, 0.05], skyMid: [0.22, 0.02, 0.32],
        skyHor: [1.1, 0.18, 0.60], sunCol: [1.0, 0.56, 0.76], stars: 1,
        accA: [1.5, 1.05, 0.25], accB: [1.3, 0.12, 0.55], accAmt: 0.6,
        floorA: [0.02, 0.0, 0.05], floorC: [1.0, 0.18, 0.85], floorScale: 1.0, floorGloss: 0.25,
        ringA: [1.0, 0.22, 0.85], ringB: [0.35, 0.9, 1.0], heartC: [0.3, 1.0, 1.0],
        glowC: [1.0, 0.18, 0.75], glowAmt: 0.45, shape: [1.15, 0.13, 0.42, 0], look: [0.5, 0.16, 1, 0],
        parts: { kind: 'neon', count: 150, a: [1.0, 0.25, 0.85], b: [0.35, 0.95, 1.0], size: 0.016, speed: 1 } } },
    { id: 'dune', name: 'Dune', n: [60, 0.8], t: [42, 55, 1], u: [55, 0.8],
      world: { sky: 'ridges', floor: 'dunes', ring: 'stone', heart: 'moon', sunEl: 0.12, sunAz: -2.1, stars: 0.7,
        skyTop: [0.02, 0.012, 0.01], skyMid: [0.13, 0.075, 0.06],
        skyHor: [1.15, 0.56, 0.25], sunCol: [1.0, 0.85, 0.60], sunSharp: 220,
        accA: [0.16, 0.07, 0.03], accB: [0.32, 0.14, 0.06], accP: 0.4,
        floorA: [0.10, 0.05, 0.03], floorB: [0.36, 0.22, 0.12],
        floorScale: 0.35, floorGloss: 0.0, ringA: [0.85, 0.55, 0.36], ringB: [0.95, 0.72, 0.50],
        heartC: [0.92, 0.82, 0.66], shape: [1.18, 0.25, 0.42, 0], look: [0.5, 0.2, 1, 0],
        parts: { kind: 'sand', count: 500, a: [1.4, 1.05, 0.65], size: 0.012, speed: 1 } } },
    { id: 'aurora', name: 'Aurora', n: [190, 1], t: [150, 165, 1], u: [290, 0.8],
      world: { sky: 'aurora', floor: 'water', ring: 'obsidian', heart: 'glow',
        skyTop: [0.0, 0.008, 0.025], skyMid: [0.006, 0.04, 0.07],
        skyHor: [0.05, 0.11, 0.18], sunCol: [0.85, 1.0, 0.95], stars: 1,
        accA: [0.15, 1.2, 0.55], accB: [0.65, 0.25, 1.15], accAmt: 1.2,
        floorA: [0.004, 0.008, 0.012], floorP: 0.015, floorScale: 0.9, floorGloss: 0.6,
        ringA: [0.02, 0.02, 0.03], ringB: [0.9, 1.0, 1.0], heartC: [0.78, 0.52, 1.0], shape: [1.15, 0.2, 0.42, 0],
        look: [0.3, 0.16, 1, 0],
        parts: { kind: 'meteors', count: 40, a: [0.85, 1.0, 0.95], size: 0.02, speed: 1 } } },
    { id: 'crimson', name: 'Crimson', n: [18, 1.1], t: [62, 75, 1.05], u: [22, 1.0],
      world: { sky: 'night', floor: 'inlay', ring: 'lacquer', heart: 'chrome', sunEl: 0.30, sunAz: 3.02, skyP: 0.45,
        skyTop: [0.003, 0.001, 0.002], skyMid: [0.012, 0.0015, 0.003], skyQ: 0.8, skyHor: [0.06, 0.007, 0.01], sunCol: [0.78, 0.035, 0.02], stars: 0.5,
        floorA: [0.012, 0.006, 0.006], floorB: [0.035, 0.012, 0.012], floorC: [1.0, 0.66, 0.28], floorScale: 0.7, floorGloss: 0.45,
        ringA: [0.50, 0.035, 0.03], ringB: [1.0, 0.56, 0.12], heartC: [1.0, 0.72, 0.30], heartP: 0.7,
        shape: [1.15, 0.21, 0.42, 0], look: [0.3, 0.16, 1, 0],
        parts: { kind: 'flakes', count: 150, a: [0.6, 0.42, 0.16], b: [1.6, 1.15, 0.5], size: 0.022, speed: 1 } } },
    { id: 'rose-gold', name: 'Rose Gold', n: [15, 0.6], t: [22, 35, 1], u: [12, 0.7],
      world: { sky: 'clouds', floor: 'tiles', ring: 'brushed', heart: 'pearl', skyP: 0.1,
        skyTop: [0.02, 0.01, 0.015], skyMid: [0.16, 0.07, 0.10],
        skyHor: [1.05, 0.56, 0.46], sunCol: [1.0, 0.86, 0.78], sunSharp: 400,
        accA: [0.45, 0.28, 0.28], accB: [0.08, 0.04, 0.06], accAmt: 0.6,
        floorA: [0.12, 0.10, 0.10], floorB: [0.17, 0.14, 0.14],
        floorC: [1.0, 0.70, 0.48], floorScale: 0.5, floorGloss: 0.25, floorP: 1,
        ringA: [1.0, 0.66, 0.54], ringRough: 0.05, heartC: [1.0, 0.90, 0.86], shape: [1.15, 0.2, 0.42, 0], look: [0.3, 0.18, 1, 0],
        parts: { kind: 'sparkles', count: 90, a: [1.0, 0.85, 0.78], size: 0.045, speed: 1 } } },
    { id: 'midnight', name: 'Midnight', n: [268, 1.3], t: [275, 270, 1], u: [268, 1.1],
      world: { sky: 'night', floor: 'water', ring: 'metal', heart: 'glass', sunEl: 0.30, sunAz: 2.97, skyP: 0.15,
        skyTop: [0.0, 0.0, 0.02], skyMid: [0.02, 0.03, 0.13],
        skyHor: [0.16, 0.24, 0.62], sunCol: [0.85, 0.88, 1.0], stars: 1,
        floorA: [0.004, 0.006, 0.016], floorP: 0.004, floorScale: 0.9, floorGloss: 0.7,
        ringA: [0.62, 0.68, 0.95], heartC: [0.56, 0.66, 1.0], shape: [1.15, 0.2, 0.42, 0], look: [0.4, 0.16, 1, 0],
        parts: { kind: 'meteors', count: 40, a: [0.85, 0.9, 1.0], size: 0.02, speed: 1 } } },
    { id: 'matcha', name: 'Matcha', n: [120, 0.7], t: [130, 120, 1], u: [115, 0.8],
      world: { sky: 'ridges', floor: 'tatami', ring: 'glaze', heart: 'pearl',
        skyTop: [0.01, 0.015, 0.008], skyMid: [0.07, 0.10, 0.05],
        skyHor: [0.70, 0.76, 0.36], sunCol: [1.0, 1.0, 0.85], sunSharp: 400,
        accA: [0.04, 0.07, 0.03], accB: [0.02, 0.035, 0.015], accP: 0.5,
        floorA: [0.12, 0.13, 0.06], floorB: [0.20, 0.22, 0.10],
        floorC: [0.04, 0.07, 0.035], floorScale: 0.55, floorGloss: 0.03,
        ringA: [0.40, 0.55, 0.22], ringB: [0.10, 0.14, 0.06], ringP: 1, heartC: [0.96, 1.0, 0.82],
        shape: [1.13, 0.22, 0.42, 0], look: [0.3, 0.2, 1, 0],
        parts: { kind: 'fireflies', count: 60, a: [0.95, 1.0, 0.55], size: 0.018, speed: 1 } } },
    // Contour: a world drawn as its lines alone, white on black (lines: where the traced picture's brightness changes,
    // scene.js's COMP_FRAG). Made from the check's picture of where two rays a pixel differ from one. Under the lines,
    // Synthwave's kinds, whose sun, hills, grid, neon ring and chrome heart give the most lines; its floor a matte one
    // (a mirror's sun and ring, drawn as lines, cut a hole in the grid); shows: how it looks on screen (black), for its
    // glass and its fallback.
    { id: 'contour', name: 'Contour', n: [250, 0], t: [250, 250, 0], u: [250, 0],
      world: { sky: 'synth', floor: 'grid', ring: 'neon', heart: 'chrome', lines: true,
        shows: { skyTop: [0.0, 0.0, 0.0], skyMid: [0.004, 0.004, 0.005], skyHor: [0.03, 0.03, 0.034],
          floorA: [0.0, 0.0, 0.0], floorB: [0.01, 0.01, 0.012] },
        skyTop: [0.02, 0.0, 0.05], skyMid: [0.22, 0.02, 0.32],
        skyHor: [1.1, 0.18, 0.60], sunCol: [1.0, 0.56, 0.76], stars: 0.35,
        accA: [1.5, 1.05, 0.25], accB: [1.3, 0.12, 0.55], accAmt: 0.6,
        floorA: [0.02, 0.0, 0.05], floorC: [1.0, 0.18, 0.85], floorScale: 1.0, floorGloss: 0,
        ringA: [1.0, 0.22, 0.85], ringB: [0.35, 0.9, 1.0], heartC: [0.3, 1.0, 1.0],
        shape: [1.15, 0.13, 0.42, 0], look: [0.5, 0.16, 1, 0],
        parts: { kind: 'motes', count: 90, a: [0.85, 0.9, 1.0], size: 0.008, speed: 0.6 } } },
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
    const wo = Object.assign({}, p.world, p.world.shows || {});       // (how it looks on screen, when not its colours)
    const behind = day ? shown(wo.floorA) : shown(wo.skyHor);          // (the worst place behind a pane, by night)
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
    const fb = wo.floorB || wo.floorA;
    out['--sky'] = `linear-gradient(180deg, ${hex(shown(wo.skyTop))}, ${hex(shown(wo.skyMid))} 45%, ${hex(shown(wo.skyHor))} 72%, ${hex(shown(wo.floorA.map((v, i) => (v + fb[i]) / 2)))})`;
    // (0.0.32) The launch picture's sky: the world's, top to horizon, as the Gradient background draws it (swatch()).
    out['--l-top'] = hex(shown(p.world.skyTop));
    out['--l-mid'] = hex(shown(p.world.skyMid));
    out['--l-hor'] = hex(shown(p.world.skyHor));
    return out;
  }
  const block = (o) => Object.entries(o).map(([k, v]) => `  ${k}: ${v};`).join('\n');
  function css(id) {
    const p = get(id);
    if (!p) return '';
    return `:root {\n${block(vars(p, 'dark'))}\n}\n`;                    // (dark in either mode: the scene is by night)
  }

  // ---- the chosen one

  const get = (id) => P.find((p) => p.id === id) || null;
  function stored() { try { return JSON.parse(localStorage.getItem('pg.palette')); } catch { return null; } }
  const RENAMED = { patina: 'crimson' };                // (0.0.14: Patina's place is Crimson's)
  let now = get(RENAMED[stored()] || stored()) ? (RENAMED[stored()] || stored()) : 'gilded';
  const made = {};
  function apply(id) {
    id = RENAMED[id] || id;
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
  /* The world, for the scene (scene.js). */
  function scene(id) { return (get(id) || P[0]).world; }
  /* A swatch: the world's own picture (swatches.js, drawn by the scene itself), and its colours for the CSS one
     shown should the picture be missing. */
  function swatch(id) {
    const p = get(id) || P[0], w = p.world;
    const pic = window.PG_SWATCHES && window.PG_SWATCHES[p.id];
    return { pic: pic || '', top: hex(shown(w.skyTop)), mid: hex(shown(w.skyMid)), hor: hex(shown(w.skyHor)),
      tile1: hex(shown(w.floorA)), tile2: hex(shown(w.floorB || w.floorA)), metal: hex(shown(w.ringA)),
      heart: hex(shown(w.heartC)), heart2: `rgba(${shown(w.heartC).join(', ')}, 0.45)` };      // (no color-mix, for iOS 16.0)
  }
  try { apply(now); } catch (e) { if (window.PG_BOOT) window.PG_BOOT.errors.push(`The colors couldn't be put in: ${e && e.message}`); }
  window.PG_PALETTES = { list: P, get, current: () => now, apply, css, scene, swatch, contrast, toLch, toRgb, vars };
})();
