'use strict';
/*
 * The scene behind PocketGod: the app's ring and its heart over a floor, under a sky, ray-traced live on the phone's
 * graphics chip (WebGL 1), as 1990s ray-tracers drew it. Each palette is a world of its own (palettes.js, `world`):
 * which sky, which floor, which ring and which heart, their shapes and their colours. This file makes each world's
 * shader from one template: the world's kinds become #defines, so each shader holds only the code its world draws
 * (small, quick to build on the phone, quick to run). app.js draws with them.
 *
 * What it draws, the same in every world:
 *   - the camera as it always stood (EYE, looking a little down at the ring), a ray (or four: below) for each pixel;
 *   - the ring: an exact torus (its radii the world's), found by solving its quartic (Inigo Quilez's method, from where
 *     the ray meets a sphere a little wider than the ring, then two steps along its distance to the surface for
 *     precision), its normal exact; patterns from where on it a point is (around the ring, u; around the tube, v);
 *   - the heart: a sphere at the centre; the floor: a plane below; the sky: everything else, with the sun (the moon by
 *     night) where the world puts it;
 *   - three bounces: what the ring, the heart and a glossy floor reflect is traced again;
 *   - the floor's soft shadow of the ring and the heart (the heart's exact; the ring's by a short march along its
 *     distance, only where the sun's ray passes near it);
 *   - antialiasing: where the ring or the heart is (or is reflected), four rays a pixel in a rotated grid, averaged;
 *     elsewhere one, with every pattern filtered over the pixel's footprint (how much of the world one pixel covers,
 *     from how far the ray has come), so nothing shimmers far off;
 *   - Reinhard's tone curve and a gamma of 2 (the look the scene has always had), the flare when a model is ready
 *     (uWake), and between two worlds a soft-edged circle growing from the centre (uWipe: the new world drawn over the
 *     old, each discarding what is the other's). Never grey: a world always looks alive;
 *   - what no pixel can show is never worked out: a sky's details below the horizon (the fog on the floor looks there)
 *     or above its highest hill, clouds' light where there is no cloud, the ring's halo far from it. Every world is
 *     drawn at one size and one frame rate (app.js, DRAW), so each must fit in it: check_scene_0_0_15.py measures
 *     them all against a plain one.
 *
 * The world's values come as 16 vec4 uniforms (uT0..uT15, below: THEME), made by theme() from palettes.js. The scene
 * is always by night, in light mode too (the owner's choice: "i like night"); no uniform arrays (iOS 16's WebGL is uneasy with them; the build refuses them).
 *
 * PG_SCENE: KINDS, VERT, source(world), theme(world), noise() (the 256 x 256 random texture the shaders read).
 */
window.PG_SCENE = (() => {
  // The kinds each world picks from (palettes.js names them; the shader gets their numbers).
  const KINDS = {
    sky: { dusk: 0, night: 1, aurora: 2, synth: 3, sea: 4, clouds: 5, ridges: 6, nebula: 7, embers: 8, petals: 9, studio: 10 },
    floor: { checker: 0, grid: 1, water: 2, tiles: 3, dunes: 4, ice: 5, inlay: 6, hex: 7, tatami: 8, seabed: 9, lava: 10 },
    ring: { metal: 0, brushed: 1, gem: 2, glass: 3, jade: 4, glaze: 5, magma: 6, neon: 7, lacquer: 8, obsidian: 9, pearl: 10, stone: 11 },
    heart: { chrome: 0, glow: 1, glass: 2, pearl: 3, moon: 4, dark: 5 },
  };

  const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }';

  // The template. SKY, FLOOR, RING, HEART (numbers from KINDS) and RIBS, FACETS, GRAIN (0 or 1) are #defined first.
  const FRAG = `
precision highp float;
uniform vec2 uRes;            // the drawing buffer, pixels
uniform mat3 uRing;           // the scene's axes into the ring's own
uniform mat3 uRingT;          // and back (its transpose: GLSL ES 1.0 has none)
uniform vec3 uSun;            // towards the sun (the moon by night)
uniform float uHeart;         // the heart's glow: a model starting or working
uniform float uWake;          // the flare when one is ready (1, fading to 0)
uniform vec3 uWakeC;
uniform vec4 uWipe;           // between worlds: radius (of the half diagonal), soft edge, 1 = the new world, 1 = on
uniform float uSamples;       // rays a pixel where the ring or the heart is: 1, 2 or 4
uniform sampler2D uNoise;     // 256 x 256 random values (noise below)
uniform vec4 uT0; uniform vec4 uT1; uniform vec4 uT2; uniform vec4 uT3; uniform vec4 uT4; uniform vec4 uT5;
uniform vec4 uT6; uniform vec4 uT7; uniform vec4 uT8; uniform vec4 uT9; uniform vec4 uT10; uniform vec4 uT11;
uniform vec4 uT12; uniform vec4 uT13; uniform vec4 uT14; uniform vec4 uT15;

// The world (THEME in scene.js says each).
#define SKY_TOP uT0.rgb
#define SKY_P uT0.w
#define SKY_MID uT1.rgb
#define SKY_Q uT1.w           // (by night: how much less haze round the moon, 0 to 1)
#define SKY_HOR uT2.rgb
#define SUN_SHARP uT2.w
#define SUN_COL uT3.rgb
#define STARS uT3.w
#define FLOOR_A uT4.rgb
#define FLOOR_SCALE uT4.w
#define FLOOR_B uT5.rgb
#define FLOOR_GLOSS uT5.w
#define FLOOR_C uT6.rgb
#define FLOOR_P uT6.w
#define RING_A uT7.rgb
#define RING_ROUGH uT7.w
#define RING_B uT8.rgb
#define RING_P uT8.w
#define TOR uT9.xy
#define HEART_R uT9.z
#define FACET_N uT9.w
#define HEART_C uT10.rgb
#define HEART_P uT10.w
#define FOG_C uT11.rgb
#define FOG_D uT11.w
#define LIGHT_TINT uT12.x
#define AMBIENT uT12.y
#define EXPOSURE uT12.z
#define GRAIN_AMT uT12.w
#define GLOW_C uT13.rgb
#define GLOW_AMT uT13.w
#define ACC_A uT14.rgb
#define ACC_AMT uT14.w
#define ACC_B uT15.rgb
#define ACC_P uT15.w

#define TAU 6.2831853
#define FY -1.55
#define EYE vec3(0.0, 0.42, 6.6)
#define AIM vec3(0.0, -0.12, 0.0)
#define FOCAL 2.3

float PA;                      // one pixel's angle (radians), as the camera sees it

// ---- noise

float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 x) {          // smooth value noise from the texture (its own bilinear filter, eased)
  vec2 p = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return texture2D(uNoise, (p + f + 0.5) / 256.0).x;
}
float fbm(vec2 p) { return 0.5 * noise(p) + 0.25 * noise(p * 2.03 + 17.0) + 0.125 * noise(p * 4.07 + 31.0) + 0.0625 * noise(p * 8.11 + 47.0); }
// Three octaves, for the skies: their fourth would be finer than a pixel of the scene's picture there (and is as near
// in sum: 0.875 + 0.0625 of the four's 0.9375 at most).
float fbm3(vec2 p) { return 0.5 * noise(p) + 0.25 * noise(p * 2.03 + 17.0) + 0.125 * noise(p * 4.07 + 31.0) + 0.03125; }
// Two, for what varies only broadly: a nebula's colours. (Clouds keep four: their light is the slope between two
// samples of the same layers, which fewer layers in one would turn to noise.)
float fbm2(vec2 p) { return 0.5 * noise(p) + 0.25 * noise(p * 2.03 + 17.0) + 0.09375; }
// A sky laid out round the horizon reads its noise along a circle (round(d): the azimuth's cosine and sine), so many
// cells to a radian as the circle's radius: one read as before, and the pattern comes back round with no seam where
// the azimuth would wrap, straight behind you. Never seen itself there, but the ring, the heart and a glossy floor
// reflect it: it showed as a line down the ring's front.
vec2 round2(vec3 d) { return vec2(-d.z, d.x) / max(length(d.xz), 1e-4); }
// Distance to the nearest edge between cells of a Voronoi pattern (half the gap between the nearest two sites):
// small on a crack. And which cell (its random value).
vec2 cells(vec2 x) {
  vec2 n = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 r = g + hash22(n + g) * 0.85 + 0.075 - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = hash12(n + g + 7.0); } else if (d < d2) { d2 = d; }
    }
  }
  return vec2(0.5 * (sqrt(d2) - sqrt(d1)), id);
}
// The same three, repeating every per cells (whole numbers): for the ring's patterns, laid out by the angles round it
// (u, v), which would otherwise show a seam where an angle comes back round (at u or v = pi). roundRing() makes a
// pattern's coordinates from the angles: so many cells to a radian (scale), rounded so a whole number fits round.
float pnoise(vec2 x, vec2 per) {
  vec2 p = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(p, per), b = mod(p + 1.0, per);
  return mix(mix(hash12(a), hash12(vec2(b.x, a.y)), f.x), mix(hash12(vec2(a.x, b.y)), hash12(b), f.x), f.y);
}
float pfbm(vec2 x, vec2 per) {
  return 0.5 * pnoise(x, per) + 0.25 * pnoise(x * 2.0 + 17.0, per * 2.0) + 0.125 * pnoise(x * 4.0 + 31.0, per * 4.0)
    + 0.0625 * pnoise(x * 8.0 + 47.0, per * 8.0);
}
vec2 pcells(vec2 x, vec2 per) {
  vec2 n = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 c = mod(n + g, per);
      vec2 r = g + hash22(c) * 0.85 + 0.075 - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = hash12(c + 7.0); } else if (d < d2) { d2 = d; }
    }
  }
  return vec2(0.5 * (sqrt(d2) - sqrt(d1)), id);
}
vec4 roundRing(float u, float v, vec2 scale) { vec2 per = max(floor(scale * 6.2831853 + 0.5), 1.0); return vec4(vec2(u, v) / 6.2831853 * per, per); }
// A line of width wd at 0 in a pattern value x, filtered over a footprint fw: 1 on the line, 0 off it.
float line(float x, float wd, float fw) { return 1.0 - smoothstep(wd - fw, wd + fw, abs(x)); }

// ---- the shapes

float iSphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd), c = dot(ro, ro) - r * r, h = b * b - c;
  if (h < 0.0) return -1.0;
  return -b - sqrt(h);
}
float sdTorus(vec3 p) { return length(vec2(length(p.xy) - TOR.x, p.z)) - TOR.y; }
// The torus about z with radii TOR: the nearest t past tmin, or -1 (Inigo Quilez: its quartic, solved in closed form).
float iTorusQ(vec3 ro, vec3 rd, float tmin) {
  float po = 1.0;
  float Ra2 = TOR.x * TOR.x, ra2 = TOR.y * TOR.y;
  float m = dot(ro, ro), n = dot(ro, rd);
  float k = (m - ra2 - Ra2) / 2.0;
  float k3 = n;
  float k2 = n * n + Ra2 * rd.z * rd.z + k;
  float k1 = k * n + Ra2 * ro.z * rd.z;
  float k0 = k * k + Ra2 * ro.z * ro.z - Ra2 * ra2;
  if (abs(k3 * (k3 * k3 - k2) + k1) < 0.01) {       // (|c1| near zero: solve for 1/t instead)
    po = -1.0;
    float tmp = k1; k1 = k3; k3 = tmp;
    k0 = 1.0 / k0; k1 = k1 * k0; k2 = k2 * k0; k3 = k3 * k0;
  }
  float c2 = 2.0 * k2 - 3.0 * k3 * k3;
  float c1 = k3 * (k3 * k3 - k2) + k1;
  float c0 = k3 * (k3 * (-3.0 * k3 * k3 + 4.0 * k2) - 8.0 * k1) + 4.0 * k0;
  c2 /= 3.0; c1 *= 2.0; c0 /= 3.0;
  float Q = c2 * c2 + c0;
  float R = 3.0 * c0 * c2 - c2 * c2 * c2 - c1 * c1;
  float h = R * R - Q * Q * Q;
  float z;
  if (h < 0.0) { float sQ = sqrt(Q); z = 2.0 * sQ * cos(acos(clamp(R / (sQ * Q), -1.0, 1.0)) / 3.0); }
  else { float sQ = pow(sqrt(h) + abs(R), 1.0 / 3.0); z = sign(R) * abs(sQ + Q / sQ); }
  z = c2 - z;
  float d1 = z - 3.0 * c2;
  float d2 = z * z - 3.0 * c0;
  if (d1 < -1.0e-4 && d1 > -1.0e-4 * (1.0 + abs(z) + 3.0 * abs(c2))) d1 = 0.0;   // (that far under nought: rounding's)
  if (abs(d1) < 1.0e-4) { if (d2 < 0.0) return -1.0; d2 = sqrt(d2); }
  else { if (d1 < 0.0) return -1.0; d1 = sqrt(d1 / 2.0); d2 = c1 / d1; }
  float res = 1e20;
  h = d1 * d1 - z + d2;
  if (h > 0.0) {
    h = sqrt(h);
    float t1 = -d1 - h - k3; t1 = po < 0.0 ? 2.0 / t1 : t1;
    float t2 = -d1 + h - k3; t2 = po < 0.0 ? 2.0 / t2 : t2;
    if (t1 > tmin) res = t1;
    if (t2 > tmin) res = min(res, t2);
  }
  h = d1 * d1 - z - d2;
  if (h > 0.0) {
    h = sqrt(h);
    float t1 = d1 - h - k3; t1 = po < 0.0 ? 2.0 / t1 : t1;
    float t2 = d1 + h - k3; t2 = po < 0.0 ? 2.0 / t2 : t2;
    if (t1 > tmin) res = min(res, t1);
    if (t2 > tmin) res = min(res, t2);
  }
  return res > 1e19 ? -1.0 : res;
}
// The ring along a ray in its own axes: the distance, or -1; near: whether the ray passed through its bounding sphere.
float iRing(vec3 ro, vec3 rd, inout float near) {
  float B = TOR.x + TOR.y;
  float b = dot(ro, rd), c = dot(ro, ro) - B * B, h = b * b - c;
  if (h < 0.0) return -1.0;
  h = sqrt(h);
  if (-b + h < 0.0) return -1.0;
  near = 1.0;
  // The quartic from where the ray meets a sphere 0.1 wider (behind ro when ro is inside it, as a reflection's is): it
  // is far better behaved near the ring, and never on it there. (0.0.17: from the bounding sphere itself, which touches
  // the ring all round its outside, a ray seen edge-on started on the surface and its quartic divided by about nought,
  // a line through the ring; a reflection started on the ring missed it, nearly a fifth of the ring's in itself.)
  float S = B + 0.1;
  float s = -b - sqrt(b * b - dot(ro, ro) + S * S);
  vec3 o = ro + rd * s;
  float t = iTorusQ(o, rd, max(-s, 0.0) + 0.003);    // (the nearest crossing past ro)
  if (t < 0.0) return -1.0;
  t += sdTorus(o + rd * t);                          // (two steps along the distance: the last digits)
  t += sdTorus(o + rd * t);
  return s + t;
}
vec3 nTorus(vec3 p) { return normalize(p * (dot(p, p) - TOR.y * TOR.y - TOR.x * TOR.x * vec3(1.0, 1.0, -1.0))); }

// ---- the sky

vec3 stars(vec3 d, float amount, float fw) {
  if (d.y <= 0.0 || amount <= 0.0) return vec3(0.0);
  vec2 sp = d.xz / (d.y + 0.35) * 70.0;
  vec2 cell = floor(sp), f = fract(sp) - 0.5;
  vec2 h = hash22(cell);
  float on = step(0.72, hash12(cell + 3.1));
  float r = length(f - (h - 0.5) * 0.7);
  float px = fw * 70.0 / (d.y + 0.35);               // one pixel, in cells
  float s2 = 0.0016 + px * px;
  float b = on * exp(-r * r / (2.0 * s2)) * 0.0016 / s2 * (0.35 + 1.6 * h.x * h.x);
  b *= 1.0 - smoothstep(0.36, 0.5, max(abs(f.x), abs(f.y)));     // (its glow ends inside its cell: no star cut at an edge)
  return vec3(b) * mix(vec3(1.0, 0.86, 0.72), vec3(0.72, 0.86, 1.0), h.y) * amount * smoothstep(0.0, 0.12, d.y);
}

vec3 sky(vec3 d, float fw) {
  float y = clamp(d.y, -0.2, 1.0);
  vec3 c = y > 0.12 ? mix(SKY_MID, SKY_TOP, clamp((y - 0.12) / 0.7, 0.0, 1.0)) : mix(SKY_HOR, SKY_MID, clamp(y / 0.12, 0.0, 1.0));
  float s = clamp(dot(d, uSun), 0.0, 1.0);
#if SKY == 0 || SKY == 5 || SKY == 6 || SKY == 8 || SKY == 9
  c += SUN_COL * (pow(s, SUN_SHARP) * 6.0 + pow(s, 12.0) * 0.35);
#endif
#if SKY == 1 || SKY == 2 || SKY == 7
  // The moon by night (the sun by day): a disc, its seas, a halo.
  float mr = 0.028 + SKY_P * 0.05;                  // (its radius, radians)
  float disc = 1.0 - smoothstep(mr - fw, mr + fw, acos(s));
  vec2 mp = (d.xz - uSun.xz) * 12.0 / mr;
  float seas = disc > 0.0 ? 0.78 + 0.22 * noise(mp * 0.5 + 9.0) : 1.0;   // (its seas only where it is)
  c = mix(c, SUN_COL * (1.4 * seas), disc);
  c += SUN_COL * (pow(s, 60.0) * 0.25 + pow(s, 8.0) * 0.06 * (1.0 - SKY_Q));
  c += stars(d, STARS, fw);
#endif
#if SKY != 10
  // Below the horizon (the fog on the floor, a reflection looking down) no world's details show: none is drawn there.
  if (d.y < -0.1) return c;
#endif
#if SKY == 2
  // Aurora: three curtains above the horizon, rays running up them, green at their foot and violet above.
  if (d.y > 0.0) {
    float az = atan(d.x, -d.z);
    vec2 cs = round2(d);
    float a = 0.0, top = 0.0;
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float foot = 0.10 + 0.06 * fi + 0.07 * (noise(cs * 1.7 + vec2(fi * 4.3, fi * 2.1)) - 0.5);
      float up = d.y - foot;
      if (up < -0.012) continue;                       // (below this curtain's foot: none of it)
      float body = smoothstep(-0.012, 0.004, up) * exp(-max(up, 0.0) / (0.10 + 0.05 * fi));
      if (body < 0.001) continue;                      // (far above it: as good as none)
      float rays = 0.45 + 0.55 * noise(cs * (38.0 + 9.0 * fi) + vec2(fi * 13.0, 0.5));
      float swing = 0.5 + 0.5 * sin(az * (2.0 + fi) + fi * 2.0);
      a += body * mix(0.35, 1.0, rays) * mix(0.4, 1.0, swing) * (1.0 - 0.25 * fi);
      top += body * smoothstep(0.0, 0.16, up);
    }
    c += mix(ACC_A, ACC_B, clamp(top / max(a, 1e-3), 0.0, 1.0)) * a * ACC_AMT;
  }
#endif
#if SKY == 3
  // The synthwave sun: a great disc on the horizon behind the ring, banded below, mountains before it, a glow.
  {
    vec3 sd = normalize(vec3(0.0, 0.075, -1.0));
    float ang = acos(clamp(dot(d, sd), -1.0, 1.0));
    float R = 0.15;
    float el = d.y - sd.y;
    float bands = 1.0;
    if (el < 0.0) { float k = -el / R; float g = fract(-el * 60.0 + 0.3); bands = smoothstep(0.0, fw * 60.0 + 0.02, g - k * 0.85); }
    float disc = (1.0 - smoothstep(R - fw, R + fw, ang)) * bands;
    vec3 sunc = mix(ACC_B, ACC_A, smoothstep(-R, R * 0.8, el));
    c = mix(c, sunc * 1.5, disc);
    c += ACC_B * 0.5 * exp(-max(ang - R, 0.0) * 7.0) * ACC_AMT * smoothstep(-0.05, 0.02, d.y);
    vec2 cs = round2(d);
    float ridge = 0.012 + 0.065 * pow(noise(cs * 5.0 + vec2(0.0, 3.0)), 1.6) + 0.02 * noise(cs * 23.0 + vec2(0.0, 7.0));
    float m = 1.0 - smoothstep(ridge - fw, ridge + fw, d.y);
    vec3 hill = mix(SKY_TOP * 0.6, ACC_B * 0.25, 0.5);
    c = mix(c, hill + ACC_B * 1.2 * exp(-abs(d.y - ridge) / max(fw * 1.5, 0.002)) * 0.6, m * step(-0.02, d.y));
    c += stars(d, STARS, fw) * (1.0 - disc);
  }
#endif
#if SKY == 4
  // Under the sea: the surface bright above (Snell's window), light shafts slanting down, deep water all round.
  {
    float win = smoothstep(0.55, 0.95, d.y);
    c += ACC_A * win * 0.9;
    vec2 cs = round2(d);
    float shaft = pow(noise(cs * 9.0 + vec2(0.0, 1.0)), 3.0) * 1.6 + pow(noise(cs * 23.0 + vec2(0.0, 5.0)), 4.0);
    c += ACC_A * shaft * smoothstep(0.0, 0.7, d.y) * (1.0 - win) * 0.35 * ACC_AMT;
    float rip = noise(d.xz / max(d.y, 0.2) * 3.0);
    c += ACC_A * win * (rip - 0.5) * 0.5;
  }
#endif
#if SKY == 5
  // Clouds: a layer above, lit from the sun's side, thinning to the horizon.
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.08) * 0.9 + 4.0;
    float n = fbm(uv * 0.8);
    float cover = smoothstep(0.42 - SKY_P * 0.2, 0.74, n) * smoothstep(0.0, 0.2, d.y);
    if (cover > 0.0) {                                 // (their light only where there are clouds)
      float lit = clamp(0.55 + 0.9 * (fbm(uv * 0.8 + uSun.xz * 0.06) - n) * -6.0, 0.0, 1.0);   // (as n: a slope)
      vec3 cc = mix(ACC_B, ACC_A, lit) + SUN_COL * pow(s, 6.0) * 0.4;
      c = mix(c, cc, cover * ACC_AMT);
    }
  }
#endif
#if SKY == 6
  // Ridges: three ranges of hills in the haze, nearer ones darker, each edge filtered.
  {
    vec2 cs = round2(d);
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      if (d.y > 0.020 + 0.018 * fi + (0.05 + 0.025 * fi) * 0.94 + fw || d.y < -0.05) continue;   // (above its highest)
      float hgt = 0.020 + 0.018 * fi + (0.05 + 0.025 * fi) * fbm(cs * (2.2 + 1.3 * fi) + vec2(fi * 11.0, fi * 5.0));
      float m = 1.0 - smoothstep(hgt - fw, hgt + fw, d.y);
      vec3 hill = mix(SKY_HOR, ACC_A, 0.35 + 0.3 * fi);
      hill = mix(hill, ACC_B, ACC_P * fi * 0.5);
      c = mix(c, hill, m * step(-0.05, d.y));
    }
    c += stars(d, STARS, fw) * step(0.12, d.y);
  }
#endif
#if SKY == 7
  // Nebula: clouds of two colours across the stars.
  if (d.y > -0.05) {
    vec2 uv = d.xz / (d.y + 0.45) * 1.6;
    float n = fbm3(uv + 2.0);
    float neb = smoothstep(0.38, 0.82, n);
    if (neb > 0.0) c += mix(ACC_A, ACC_B, fbm2(uv * 1.7 + 9.0)) * neb * (0.6 + 0.4 * noise(uv * 5.0)) * ACC_AMT;
  }
#endif
#if SKY == 8
  // Smoke: dark drifts over the glow of the fires below the horizon (the sparks are particles, rising).
  if (d.y > -0.05) {
    vec2 cs = round2(d);
    float warp = 0.5 * noise(cs * 1.5 + vec2(0.0, d.y * 3.0)) + 0.25 * noise(cs * 3.03 + vec2(17.0, d.y * 6.06 + 17.0)) + 0.0625;
    float sm = fbm3(cs * 3.0 + vec2(0.0, d.y * 7.0 + warp * 2.0));
    c = mix(c, ACC_B, smoothstep(0.35, 0.75, sm) * 0.75 * smoothstep(0.0, 0.25, d.y + 0.03));
    c += ACC_A * 0.25 * smoothstep(0.55, 0.95, sm) * smoothstep(0.35, 0.0, d.y);
  }
#endif
#if SKY == 9
  // Petals drifting across the sky.
  if (d.y > 0.0) {
    vec2 sp = d.xz / (d.y + 0.3) * 16.0;
    vec2 cell = floor(sp), f = fract(sp) - 0.5;
    vec2 h = hash22(cell);
    float an = h.x * TAU;
    vec2 q = f - (h - 0.5) * 0.6;
    q = vec2(cos(an) * q.x - sin(an) * q.y, sin(an) * q.x + cos(an) * q.y) * vec2(1.0, 1.9);
    float px = fw * 16.0 / (d.y + 0.3);
    float pet = (1.0 - smoothstep(0.10 - px, 0.10 + px, length(q))) * step(0.6, hash12(cell + 5.3));
    c = mix(c, ACC_A * (0.85 + 0.3 * h.y), pet * ACC_AMT * smoothstep(0.0, 0.1, d.y));
  }
#endif
#if SKY == 10
  // The studio: a backdrop lit by one spot above the ring; grain is added at the end.
  {
    vec3 sd = normalize(vec3(0.15, 0.35, -1.0));
    float spot = pow(max(dot(d, sd), 0.0), 18.0);
    c += ACC_A * spot * ACC_AMT;
  }
#endif
  return c;
}

// ---- the floor: its colour where p is, its normal, how glossy it is, and what it gives off

vec3 floorAt(vec2 p, float fw, out vec3 n, out float gloss, out vec3 glow) {
  n = vec3(0.0, 1.0, 0.0);
  gloss = FLOOR_GLOSS;
  glow = vec3(0.0);
  vec2 q = p * FLOOR_SCALE;
  float w = fw * FLOOR_SCALE;                        // the pixel's footprint, in the pattern's own units
#if FLOOR == 0
  // A checkerboard, filtered over the footprint (no shimmer far off).
  vec2 i = 2.0 * (abs(fract((q - 0.5 * w) * 0.5) - 0.5) - abs(fract((q + 0.5 * w) * 0.5) - 0.5)) / w;
  float odd = 0.5 - 0.5 * i.x * i.y;
  return mix(FLOOR_A, FLOOR_B, odd);
#elif FLOOR == 1
  // A neon grid on a dark ground: glowing lines, filtered; their glow fades into the distance.
  vec2 g = abs(fract(q) - 0.5);
  float l = max(line(0.5 - g.x, 0.035, w), line(0.5 - g.y, 0.035, w));
  float far = smoothstep(0.35, 0.05, w);
  glow = FLOOR_C * (l * 1.6 * far + mix(l, 0.18, smoothstep(0.1, 0.5, w)) * 0.4);
  return FLOOR_A;
#elif FLOOR == 2
  // Still water: a mirror rippled a little, the ripples fading where a pixel would cover several.
  float k1 = 1.0 - smoothstep(0.02, 0.12, w), k2 = 1.0 - smoothstep(0.008, 0.05, w);
  vec2 r = (vec2(noise(q * 7.0), noise(q * 7.0 + 37.0)) - 0.5) * k1 + 0.6 * (vec2(noise(q * 17.0 + 3.0), noise(q * 17.0 + 71.0)) - 0.5) * k2;
  n = normalize(vec3(r.x * FLOOR_P, 1.0, r.y * FLOOR_P));
#if SKY == 9
  {
    // Petals floating: small, each its own way round.
    vec2 pc = floor(q * 2.2), pf = fract(q * 2.2) - 0.5;
    vec2 h = hash22(pc + 9.0);
    float an = h.x * TAU;
    vec2 pq = pf - (h - 0.5) * 0.6;
    pq = vec2(cos(an) * pq.x - sin(an) * pq.y, sin(an) * pq.x + cos(an) * pq.y) * vec2(1.0, 1.8);
    float pw = w * 2.2;
    float pet = (1.0 - smoothstep(0.09 - pw, 0.09 + pw, length(pq))) * step(0.55, hash12(pc + 2.0)) * (1.0 - smoothstep(0.1, 0.4, pw));
    gloss *= 1.0 - pet;
    return mix(FLOOR_A, FLOOR_C, pet);
  }
#endif
  return FLOOR_A;
#elif FLOOR == 3
  // Polished stone tiles: grout between them, each a shade of its own, veins running through.
  vec2 t = floor(q), f = fract(q);
  float shade = hash12(t);
  float grout = max(line(f.x, 0.025, w), line(f.y, 0.025, w));
  grout = max(grout, max(line(1.0 - f.x, 0.025, w), line(1.0 - f.y, 0.025, w)));
  float vein = line(sin(p.x * 1.3 + p.y * 0.6 + 4.0 * fbm(p * 0.9)), 0.05, w * 4.0 + 0.01) * FLOOR_P;
  vec3 c = mix(FLOOR_A, FLOOR_B, 0.25 + 0.5 * shade);
  c = mix(c, FLOOR_C, vein * 0.7);
  gloss *= 1.0 - grout;
  return mix(c, FLOOR_C * 0.35, grout);
#elif FLOOR == 4
  // Dunes: long ridges with ripples on them, lit by the low sun through their slopes.
  float ph = q.x * 0.55 + q.y * 0.25 + 1.4 * fbm(q * 0.35);
  float hgt = sin(ph * TAU * 0.5);
  float dh = cos(ph * TAU * 0.5);
  float rip = 1.0 - smoothstep(0.05, 0.3, w);
  float rp = sin((q.x * 2.7 - q.y * 1.1 + 0.8 * noise(q * 1.5)) * TAU * 1.6) * rip;
  n = normalize(vec3(dh * 0.55 + rp * 0.16, 1.0, dh * 0.25 - rp * 0.06));
  return mix(FLOOR_A, FLOOR_B, 0.55 + 0.45 * hgt);
#elif FLOOR == 5
  // Ice: cracks across a frozen lake, blue below, a little gloss.
  vec2 cr = cells(q);
  float crack = line(cr.x, 0.012, w * 0.7) * (1.0 - smoothstep(0.08, 0.3, w));
  vec2 cr2 = cells(q * 3.1 + 11.0);
  crack = max(crack, 0.5 * line(cr2.x, 0.01, w * 2.2) * (1.0 - smoothstep(0.03, 0.12, w)));
  vec3 c = mix(FLOOR_A, FLOOR_B, 0.35 + 0.5 * cr.y);
  gloss *= 1.0 - crack * 0.8;
  return mix(c, FLOOR_C, crack);
#elif FLOOR == 6
  // Inlay: black lacquer, gold lines laid in it in a lattice of diamonds, a dot where they cross.
  float a = q.x + q.y, b = q.x - q.y;
  float da = abs(fract(a) - 0.5), db = abs(fract(b) - 0.5);
  float lines = max(line(0.5 - da, 0.018, w), line(0.5 - db, 0.018, w));
  vec2 c4 = abs(fract(vec2(a, b)) - 0.5);
  float dot4 = 1.0 - smoothstep(0.06 - w, 0.06 + w, length(c4));
  float k = 1.0 - smoothstep(0.08, 0.35, w);
  float gold = max(lines, dot4) * k;
  glow = FLOOR_C * gold * 0.35;
  gloss *= 1.0 - gold * 0.6;
  return mix(mix(FLOOR_A, FLOOR_B, noise(q * 0.4) * 0.5), FLOOR_C * 0.8, gold) + FLOOR_C * 0.04 * (1.0 - k);
#elif FLOOR == 7
  // Hexagons: cells of two shades, their borders glowing.
  vec2 r = vec2(1.0, 1.7320508);
  vec2 a = mod(q, r) - r * 0.5;
  vec2 b = mod(q - r * 0.5, r) - r * 0.5;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  vec2 id = q - gv;
  vec2 ag = abs(gv);
  float edge = 0.5 - max(dot(ag, normalize(r)), ag.x);
  float border = line(edge, 0.03, w);
  vec3 c = mix(FLOOR_A, FLOOR_B, hash12(floor(id * 10.0)) * 0.6);
  glow = FLOOR_C * border * (1.0 - smoothstep(0.1, 0.45, w)) * 0.8;
  gloss *= 1.0 - border;
  return mix(c, FLOOR_C * 0.5, border);
#elif FLOOR == 8
  // Tatami: mats of woven rush, two ways round, their cloth borders.
  vec2 cellq = floor(vec2(q.x * 0.5, q.y));
  float turn = mod(cellq.x + cellq.y, 2.0);
  vec2 f = vec2(fract(q.x * 0.5), fract(q.y));
  float weave = turn > 0.5 ? f.x : f.y;
  float strands = 0.5 + 0.5 * sin(weave * 160.0) * (1.0 - smoothstep(0.004, 0.02, w));
  float border = max(max(line(f.x, 0.035, w), line(1.0 - f.x, 0.035, w)), max(line(f.y, 0.06, w), line(1.0 - f.y, 0.06, w)));
  vec3 c = mix(FLOOR_A, FLOOR_B, 0.4 + 0.25 * strands + 0.2 * noise(q * 2.0));
  return mix(c, FLOOR_C, border);
#elif FLOOR == 9
  // The seabed: sand in soft waves, the caustics the surface throws on it.
  float wav = noise(q * 0.7) * 0.6 + noise(q * 2.3) * 0.4;
  vec2 cq = q * 1.6;
  vec2 c1 = cells(cq);
  vec2 c2 = cells(cq * 1.37 + 5.0);
  float ca = pow(1.0 - smoothstep(0.0, 0.18 + w * 2.0, min(c1.x, c2.x * 1.2)), 2.0) * (1.0 - smoothstep(0.08, 0.4, w));
  glow = FLOOR_C * ca * 0.6;
  return mix(FLOOR_A, FLOOR_B, wav);
#elif FLOOR == 10
  // Cooling lava: dark crust in plates, the molten rock glowing through the cracks between them. Far off, where a
  // pixel covers more than a plate's crack and its own colour, their average (the plates there would only shimmer).
  float near = 1.0 - smoothstep(0.08, 0.4, w);
  if (near <= 0.0) { glow = FLOOR_C * 0.05; return mix(FLOOR_A, FLOOR_B, 0.35); }
  vec2 qw = q + 0.45 * vec2(noise(q * 1.3), noise(q * 1.3 + 7.0));
  vec2 cr = cells(qw);
  float vary = 0.35 + 0.65 * noise(qw * 2.2 + 3.0);
  float hot = (1.0 - smoothstep(0.006, 0.016 + w * 0.5, cr.x)) * near * vary;
  float heat = exp(-cr.x * 16.0) * vary;
  glow = FLOOR_C * (hot * 2.4 * (0.6 + 0.4 * cr.y) + heat * 0.35 * near + (1.0 - near) * 0.05);
  vec3 c = mix(FLOOR_A, FLOOR_B, 0.3 * cr.y + 0.4 * noise(q * 3.0));
  gloss *= 1.0 - hot;
  return c;
#endif
}

// ---- the floor's soft shadow of the ring and the heart, towards the sun

float shadow(vec3 p) {
  vec3 rd = uSun;
  // The heart's, exact (Inigo Quilez's soft sphere shadow).
  float sh = 1.0;
  {
    float b = dot(p, rd), c = dot(p, p) - HEART_R * HEART_R, h = b * b - c;
    float d = sqrt(max(0.0, HEART_R * HEART_R - h)) - HEART_R;
    float t = -b - sqrt(max(h, 0.0));
    sh = t < 0.0 ? 1.0 : smoothstep(0.0, 1.0, 2.5 * 6.0 * d / t);
  }
  // The ring's, by a short march along its distance, only where the sun's ray passes near it.
  vec3 o = uRing * p, d = uRing * rd;
  float B = TOR.x + TOR.y + 0.05;
  float b = dot(o, d), c = dot(o, o) - B * B, h = b * b - c;
  if (h > 0.0 && -b + sqrt(h) > 0.0) {
    h = sqrt(h);
    float t = max(-b - h, 0.02), end = -b + h;
    for (int i = 0; i < 16; i++) {
      float s = sdTorus(o + d * t);
      sh = min(sh, 10.0 * s / t);
      if (s < 0.001 || t > end) break;
      t += clamp(s, 0.03, 0.4);
    }
  }
  return clamp(sh, 0.1, 1.0);
}

// ---- the ring: its normal where q is (its own axes), what it gives off, and what it reflects (F)

vec3 ringAt(vec3 q, vec3 rd, float fw, out vec3 n, out vec3 F) {
  vec3 nl = nTorus(q);
  float u = atan(q.y, q.x);
  float rho = length(q.xy) - TOR.x;
  float v = atan(q.z, rho);
#if FACETS
  {
    float nu = FACET_N, nv = max(floor(FACET_N / 4.0), 5.0);
    float uq = (floor(u / TAU * nu) + 0.5) * TAU / nu;
    float vq = (floor(v / TAU * nv) + 0.5) * TAU / nv;
    nl = vec3(cos(vq) * cos(uq), cos(vq) * sin(uq), sin(vq));
  }
#endif
#if RIBS
  {
    // Ribs twisting round the tube (a rope's strands): a bump on the normal, not on the shape.
    float k = RING_P;                                  // how many twists round the whole ring
    float ph = 3.0 * v + k * u;                        // (three strands)
    float hu = -sin(ph) * k, hv = -sin(ph) * 3.0;
    vec3 tu = vec3(-sin(u), cos(u), 0.0);
    vec3 tv = vec3(-sin(v) * cos(u), -sin(v) * sin(u), cos(v));
    float amp = 0.016 * (1.0 - smoothstep(0.004, 0.03, fw));
    nl = normalize(nl - amp * (hu / (TOR.x + TOR.y * cos(v)) * tu + hv / TOR.y * tv));
  }
#endif
  n = uRingT * nl;
  float nv0 = clamp(dot(n, -rd), 0.0, 1.0);
  vec3 r = reflect(rd, n);
  float dif = max(dot(n, uSun), 0.0);
  float amb = AMBIENT + 0.12 * n.y;
  vec3 light = mix(vec3(1.0), SUN_COL, LIGHT_TINT);
  float spec = pow(clamp(dot(r, uSun), 0.0, 1.0), 90.0 / (1.0 + RING_ROUGH * 40.0)) * 3.0 / (1.0 + RING_ROUGH * 15.0);
  vec3 add;
#if RING == 0 || RING == 1
  // Metal: it reflects its own colour; brushed, its highlight smeared round the ring and its reflection softer.
  float fres = 0.65 + 0.35 * pow(1.0 - nv0, 5.0);
  F = RING_A * fres;
#if RING == 1
  vec4 bq = roundRing(u, v, vec2(260.0, 3.0));
  float brush = 0.9 + 0.1 * pnoise(bq.xy, bq.zw) * (1.0 - smoothstep(0.002, 0.01, fw));
  F *= brush;
  vec3 tu = uRingT * vec3(-sin(u), cos(u), 0.0);
  float th = dot(tu, normalize(uSun - rd));
  spec = pow(sqrt(max(1.0 - th * th, 0.0)), 160.0) * 0.9 * smoothstep(-0.1, 0.3, dot(n, uSun));
  F *= 0.85;
#endif
  add = spec * (0.4 + 0.6 * SUN_COL) + RING_A * (amb * 0.3 + dif * 0.18) * light * (1.0 + uWake * 1.6);
#elif RING == 2 || RING == 3
  // Gem or glass: a dielectric. Some light comes back off its face; the rest goes through, tinted, and shows what is
  // behind it bent (the sky or the floor seen along the refracted ray).
  float fr = 0.04 + 0.96 * pow(1.0 - nv0, 5.0);
  vec3 t = refract(rd, n, 1.0 / 1.55);
  vec3 behind = t.y > 0.0 ? sky(t, fw * 3.0) : mix(FLOOR_A, FLOOR_B, 0.5) * 0.6 + SKY_HOR * 0.15;
#if RING == 2
  float spark = pow(clamp(dot(r, uSun), 0.0, 1.0), 400.0) * 12.0;
  add = (1.0 - fr) * behind * RING_A * 1.25 + RING_B * (0.15 + 0.85 * pow(1.0 - nv0, 2.0)) * 0.6 + spark * SUN_COL;
  F = vec3(fr * 1.6);
#else
  vec4 fq = roundRing(u, v, vec2(40.0, 10.0));
  float frost = pnoise(fq.xy, fq.zw) * RING_P;
  add = (1.0 - fr) * mix(behind, RING_B, 0.35 + frost * 0.4) * RING_A + spec * SUN_COL;
  F = vec3(fr) * (1.0 - frost * 0.5);
#endif
#elif RING == 4
  // Jade: a stone light goes into; brighter and greener at its edges, veined, a clear polish over it.
  float sss = pow(1.0 - nv0, 1.5);
  vec4 jq = roundRing(u, v, vec2(3.0, 1.5));
  float vein = smoothstep(0.55, 0.85, pfbm(jq.xy + 7.0, jq.zw));
  vec3 body = mix(RING_A, RING_B, sss * 0.7 + vein * 0.3);
  float wrap = max(dot(n, uSun) * 0.5 + 0.5, 0.0);
  add = body * (amb + wrap * 0.55) * light + body * sss * 0.25;
  F = vec3(0.04 + 0.5 * pow(1.0 - nv0, 5.0));
  add += spec * 0.5 * SUN_COL;
#elif RING == 5
  // Glaze: a glossy coat over a colour, crazed with fine cracks.
  vec4 gq = roundRing(u, v, vec2(7.0, 2.2) * RING_P);
  vec2 cr = pcells(gq.xy, gq.zw);
  float craze = line(cr.x, 0.012, fw * 6.0 * RING_P + 0.004) * (1.0 - smoothstep(0.004, 0.02, fw));
  vec3 base = mix(RING_A, RING_A * 0.85 + RING_B * 0.15, cr.y);
  base = mix(base, RING_B, craze * 0.8);
  add = base * (amb + dif * 0.85) * light + spec * 0.6 * SUN_COL;
  F = vec3(0.05 + 0.6 * pow(1.0 - nv0, 5.0));
#elif RING == 6
  // Magma: black crust in plates, molten rock glowing in the cracks between them.
  vec4 mq = roundRing(u, v, vec2(3.6, 1.15) * RING_P);
  vec2 cu = mq.xy, per = mq.zw;
  cu += 0.35 * vec2(pnoise(cu * 2.0, per * 2.0), pnoise(cu * 2.0 + 9.0, per * 2.0));
  vec2 cr = pcells(cu, per);
  float hot = (1.0 - smoothstep(0.008, 0.018 + fw * 4.0, cr.x)) * (0.5 + 0.5 * pnoise(cu * 3.0, per * 3.0));
  float heat = exp(-cr.x * 18.0) * 0.7;
  vec3 crust = RING_A * (0.6 + 0.4 * cr.y) * (amb + dif * 0.7) * light;
  add = crust + RING_B * (hot * (1.8 + uHeart) + heat * 0.22) + spec * 0.2 * SUN_COL;
  F = vec3(0.03 + 0.15 * pow(1.0 - nv0, 5.0)) * (1.0 - hot);
#elif RING == 7
  // Neon: a glass tube full of light, brightest where you see through most of it.
  float core = pow(nv0, 0.6);
  add = RING_A * (0.6 + 1.6 * core) * (1.0 + uWake) + RING_B * pow(1.0 - nv0, 3.0) * 0.8;
  F = vec3(0.04 + 0.5 * pow(1.0 - nv0, 5.0));
#elif RING == 8
  // Lacquer: a deep colour under a thick clear coat, flakes of gold leaf in it (irregular, a cell of a pattern each,
  // about one in ten cells), each lying a little askew, so only a few catch the light at a time. Smaller than a
  // pixel, the flakes are drawn as their average.
  vec4 lq = roundRing(u, v, vec2(40.0, 8.5));
  vec2 lc = pcells(lq.xy, lq.zw);
  float cs = 6.2831853 * TOR.y / lq.w;               // (a cell's size round the tube)
  float e = fw / cs + 0.015;
  float flake = step(0.9, lc.y) * smoothstep(0.1 - e, 0.1 + e, lc.x);
  float tiny = smoothstep(0.3, 0.7, fw / cs);
  vec3 tu = uRingT * vec3(-sin(u), cos(u), 0.0);
  vec3 tv = uRingT * vec3(-sin(v) * cos(u), -sin(v) * sin(u), cos(v));
  vec2 tl = vec2(fract(lc.y * 13.7), fract(lc.y * 71.3)) - 0.5;
  vec3 nf = normalize(n + (tl.x * tu + tl.y * tv) * 0.8);
  float glint = pow(clamp(dot(reflect(rd, nf), uSun), 0.0, 1.0), 36.0);
  vec3 base = RING_A * (amb + dif * 0.75) * light;
  vec3 gold = RING_B * (0.3 + 0.5 * max(dot(nf, uSun), 0.0) + 5.0 * glint);
  add = mix(mix(base, gold, flake), base + RING_B * 0.04, tiny) + spec * 1.1 * SUN_COL;
  F = vec3(0.05 + 0.9 * pow(1.0 - nv0, 5.0)) * (1.0 - 0.5 * flake * (1.0 - tiny));
#elif RING == 9
  // Obsidian: black glass, a sharp mirror at the edges.
  float fr = 0.06 + 0.94 * pow(1.0 - nv0, 4.0);
  add = RING_A * (amb * 0.2 + dif * 0.1) + spec * 1.4 * SUN_COL;
  F = vec3(fr) * RING_B;
#elif RING == 10
  // Pearl: a soft sheen that changes colour as it turns from you.
  float sheen = pow(1.0 - nv0, 2.0);
  vec3 iri = 0.5 + 0.5 * cos(TAU * (sheen * 1.2 + vec3(0.0, 0.33, 0.67)));
  vec3 base = mix(RING_A, RING_B * iri, sheen * 0.5);
  float wrap = dot(n, uSun) * 0.5 + 0.5;
  add = base * (0.30 + AMBIENT + 0.55 * wrap) * light + spec * 0.7 * SUN_COL;
  F = vec3(0.06 + 0.5 * pow(1.0 - nv0, 4.0)) * mix(vec3(1.0), iri, 0.5);
#else
  // Stone: rough and matte, grained.
  vec4 sq = roundRing(u, v, vec2(30.0, 8.0)), sb = roundRing(u, v, vec2(3.0, 1.0));
  float grain = 0.75 + 0.25 * pnoise(sq.xy, sq.zw) * (1.0 - smoothstep(0.003, 0.02, fw));
  float band = 0.85 + 0.15 * sin(v * 3.0 + u * 2.0 + 2.0 * pnoise(sb.xy, sb.zw));
  add = RING_A * grain * band * (amb + dif * 0.9) * light + RING_B * pow(1.0 - nv0, 3.0) * 0.12;
  F = vec3(0.02);
#endif
  return add;
}

// ---- the heart

vec3 heartAt(vec3 p, vec3 rd, float fw, out vec3 n, out vec3 F) {
  n = normalize(p);
  float nv0 = clamp(dot(n, -rd), 0.0, 1.0);
  vec3 r = reflect(rd, n);
  float face = nv0 * nv0;
  float spec = pow(clamp(dot(r, uSun), 0.0, 1.0), 200.0) * 4.0;
  vec3 glow = HEART_C * uHeart * (0.25 + 1.1 * face);
  vec3 add;
#if HEART == 0
  add = vec3(spec) + glow;
  F = vec3(0.92 - 0.4 * uHeart) * mix(vec3(1.0), HEART_C, HEART_P);
#elif HEART == 1
  // A glowing core: always lit from within, brighter while a model works.
  add = HEART_C * (0.22 + 1.5 * pow(face, 1.5)) * (1.0 + uHeart * 1.5) + spec * 0.4;
  F = vec3(0.04 + 0.4 * pow(1.0 - nv0, 5.0));
#elif HEART == 2
  // A glass marble: what is behind it through it, a swirl of colour inside.
  float fr = 0.04 + 0.96 * pow(1.0 - nv0, 5.0);
  vec3 t = refract(rd, n, 1.0 / 1.5);
  vec3 behind = t.y > 0.0 ? sky(t, fw * 3.0) : mix(FLOOR_A, FLOOR_B, 0.5) * 0.7;
  add = (1.0 - fr) * mix(behind, HEART_C, 0.3 + 0.45 * (1.0 - nv0)) * mix(vec3(1.0), HEART_C, 0.4) + spec + glow;
  F = vec3(fr);
#elif HEART == 3
  // A pearl: soft and lustrous, its colour shifting at the rim.
  float sheen = pow(1.0 - nv0, 2.0);
  vec3 iri = 0.5 + 0.5 * cos(TAU * (sheen + vec3(0.0, 0.33, 0.67)));
  float wrap = dot(n, uSun) * 0.5 + 0.5;
  add = mix(HEART_C, HEART_C * iri, sheen * 0.4) * (0.30 + AMBIENT + 0.55 * wrap) + spec * 0.5 + glow;
  F = vec3(0.06 + 0.4 * pow(1.0 - nv0, 4.0));
#elif HEART == 4
  // A moon: grey dust, its seas and craters, lit by the sun.
  vec3 an = n * 3.0;
  float seas = noise(an.xy * 1.3 + an.z) * 0.5 + noise(an.yz * 2.7 + 4.0) * 0.3;
  float dif = max(dot(n, uSun), 0.0);
  add = HEART_C * (0.55 + 0.45 * seas) * (AMBIENT * 0.6 + dif) + glow;
  F = vec3(0.02);
#else
  // A dark mirror.
  add = vec3(spec * 0.8) + glow;
  F = vec3(0.12 + 0.6 * pow(1.0 - nv0, 4.0)) * mix(vec3(1.0), HEART_C, HEART_P);
#endif
  return add;
}

// ---- one ray's journey: up to three bounces

vec3 render(vec3 ro, vec3 rd, inout float near) {
  vec3 col = vec3(0.0), thr = vec3(1.0);
  // The ray as a cone (Amanatidis's ray cones, simply): wd, how wide it is where it hits (world units), the footprint
  // every pattern is filtered over; cone, how fast it widens (radians). A curved mirror spreads it: 2 x its width over
  // the curve's radius (the tube's for the ring, the heart's).
  float wd = 0.0, cone = PA;
  float halo = 1e9;
  float hd = length(cross(ro, rd)) - HEART_R;        // (how near the first ray passes the heart: its glow)
  float first = -1.0;                                // (what the first ray met: its glows go round it, not over it)
  for (int b = 0; b < 3; b++) {
    float tr = iRing(uRing * ro, uRing * rd, near);
    float th = iSphere(ro, rd, HEART_R);
    float tf = rd.y < -1e-4 ? (FY - ro.y) / rd.y : -1.0;
    float t = 1e9, m = -1.0;
    if (tf > 0.0 && tf < 80.0) { t = tf; m = 0.0; }
    if (tr > 0.0 && tr < t) { t = tr; m = 1.0; }
    if (th > 0.0 && th < t) { t = th; m = 2.0; }
#if GLOW
    if (b == 0 && length(cross(ro, rd)) < TOR.x + TOR.y + 1.1) {   // (how near the first ray passes the ring: its
      vec3 lo = uRing * ro, ld = uRing * rd;                         //  halo; none shows from further off)
      float tc = max(-dot(lo, ld), 0.0);
      for (int i = 0; i < 4; i++) { float s = (float(i) - 1.5) * 0.35; halo = min(halo, sdTorus(lo + ld * (tc + s))); }
    }
#endif
    if (b == 0) first = m;
    if (m < 0.0) { col += thr * sky(rd, cone); thr = vec3(0.0); break; }
    vec3 p = ro + rd * t;
    wd += t * cone;
    vec3 n, F, add;
    if (m == 0.0) {
      float fw = wd / max(abs(rd.y), 0.08);          // (stretched along the view)
      float gloss; vec3 glow;
      vec3 alb = floorAt(p.xz, fw, n, gloss, glow);
      float sh = shadow(p + vec3(0.0, 0.002, 0.0));
      float dif = max(dot(n, uSun), 0.0) * sh;
      float amb = AMBIENT + 0.12 * n.y;
      vec3 light = mix(vec3(1.0), SUN_COL, LIGHT_TINT);
      float fr = gloss * (0.8 + 0.2 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 5.0));
      float fog = clamp(1.0 - exp(-FOG_D * t * t), 0.0, 1.0);
#if SKY == 4
      vec3 fogc = FOG_C;
#else
      vec3 fogc = sky(rd, fw);
#endif
      add = mix((alb * (amb + dif * 0.95) * light + glow) * 0.82, fogc, fog);
      F = vec3(fr * (1.0 - fog));
    } else if (m == 1.0) {
      add = ringAt(uRing * p, rd, wd, n, F);
      cone += 2.0 * wd / TOR.y + RING_ROUGH;           // (a rough finish spreads it more)
    } else {
      add = heartAt(p, rd, wd, n, F);
      cone += 2.0 * wd / HEART_R;
    }
    col += thr * add;
    thr *= F;
    if (max(thr.r, max(thr.g, thr.b)) < 0.015) break;
    ro = p + n * 0.004; rd = reflect(rd, n);
    if (b == 2) col += thr * sky(rd, cone);
  }
#if GLOW
  if (first != 1.0) col += GLOW_C * GLOW_AMT * exp(-max(halo, 0.0) * 9.0) * (1.0 + uWake + uHeart * 0.5);
#endif
#if HEART == 1
  if (first != 1.0) col += HEART_C * 0.22 * exp(-max(hd, 0.0) * 7.0) * (1.0 + uHeart);
#endif
  return col;
}

void main() {
  vec2 fc = gl_FragCoord.xy;
  float keep = 1.0;
  if (uWipe.w > 0.5) {                                // (between two worlds: is this pixel the new one's or the old's?)
    float d = length(fc - 0.5 * uRes) / (0.5 * length(uRes));
    float k = clamp((uWipe.x - d) / uWipe.y + 0.5, 0.0, 1.0);
    keep = uWipe.z > 0.5 ? k : 1.0 - k;
    if (keep <= 0.0) discard;
  }
  PA = 1.0 / (uRes.x * FOCAL);
  vec3 fw = normalize(AIM - EYE);
  vec3 rt = normalize(vec3(-fw.z, 0.0, fw.x)), up = cross(rt, fw);
  vec3 col = vec3(0.0);
  float near = 0.0;
  // The first ray of the rotated grid; three more where the ring or the heart is, or is reflected.
  vec2 uv = (fc + vec2(-0.125, 0.375) - 0.5 * uRes) / uRes.x;
  col += render(EYE, normalize(rt * uv.x + up * (uv.y + 0.12) + fw * FOCAL), near);
  float n = 1.0;
  if (near > 0.5 && uSamples > 1.5) {
    uv = (fc + vec2(0.125, -0.375) - 0.5 * uRes) / uRes.x;
    col += render(EYE, normalize(rt * uv.x + up * (uv.y + 0.12) + fw * FOCAL), near);
    n += 1.0;
    if (uSamples > 2.5) {
      uv = (fc + vec2(0.375, 0.125) - 0.5 * uRes) / uRes.x;
      col += render(EYE, normalize(rt * uv.x + up * (uv.y + 0.12) + fw * FOCAL), near);
      uv = (fc + vec2(-0.375, -0.125) - 0.5 * uRes) / uRes.x;
      col += render(EYE, normalize(rt * uv.x + up * (uv.y + 0.12) + fw * FOCAL), near);
      n += 2.0;
    }
  }
  col /= n;
  col *= EXPOSURE;
  col = col / (1.0 + col);
  col = pow(col, vec3(0.5)) * 1.18;
  col += uWake * 0.10 * uWakeC;
#if GRAIN
  vec2 vq = (fc - 0.5 * uRes) / uRes;               // (a vignette; the grain is laid on as it is shown)
  col *= 1.0 - 0.35 * dot(vq, vq);
#endif
  gl_FragColor = vec4(col, keep);
}
`;

  // ---- particles: each world's own (embers, petals, snow ...), drawn every frame over the picture the ray tracer
  // made, as points the size of the thing they are, at the screen's full resolution. Their motion is worked out here,
  // on the chip, from the time and four random numbers each (aSeed): nothing to keep or update. The one exception:
  // embers flying off the ring leave it where it was when they left, and as fast as its spin flung them, so the
  // renderer keeps, for each, where and when it left and how fast (aFrom, aVel: show() below). A particle the ring or
  // the heart stands in front of is hidden (its line of sight tested against both, as the ray tracer would). A quick
  // one (an ember) is drawn as the streak it makes in a 45th of a second, as a camera would catch it.
  const PARTS = { none: 0, embers: 1, petals: 2, snow: 3, bubbles: 4, fireflies: 5, motes: 6, sparkles: 7, flakes: 8,
    meteors: 9, sand: 10, neon: 11 };
  const PART_VERT = `
precision highp float;
attribute vec4 aSeed;
attribute vec4 aFrom;         // (embers off the ring: where it left, and when)
attribute vec4 aVel;          // (and how fast, and for how long it burns)
uniform float uTime;          // seconds
uniform vec2 uRes;            // the canvas, pixels
uniform mat3 uRing;
uniform mat3 uRingT;
uniform vec2 uTor;            // the ring's radii
uniform float uHeartR;
uniform vec4 uPA;             // colour, size (world units)
uniform vec4 uPB;             // second colour, speed
uniform float uFade;          // 0..1: how much of this world's particles show (between two worlds)
varying vec4 vCol;            // colour (premultiplied: additive where a is 0), how opaque
varying vec4 vShape;          // the shape's own: turn, streak direction, ...
#define TAU 6.2831853
#define FY -1.55
#define EYE vec3(0.0, 0.42, 6.6)
#define FOCAL 2.3
#define SHUT 0.045
float sdTorus(vec3 p) { return length(vec2(length(p.xy) - uTor.x, p.z)) - uTor.y; }
#if PART == 1
// An ember from the lava field (or, s.z > 0.9, one close by, out of focus): where it is at time t, how far through
// its life (age), and which time round (cyc: each time round it rises somewhere new). The field is laid out across
// what the camera sees, thicker near.
vec3 ember(float t, vec4 s, out float age, out float cyc) {
  float life = 2.2 + 3.0 * s.z;
  float k = t / life + s.w;
  age = fract(k);
  cyc = floor(k);
  vec2 r = fract(s.xy + vec2(0.618, 0.382) * cyc);
  vec3 p;
  if (s.z > 0.9) {
    p = vec3((r.x - 0.5) * 3.0, -1.4 + age * 3.4, 3.0 + r.y * 1.8);
  } else {
    float z = 2.4 - pow(r.y, 1.25) * 10.0;
    p = vec3((r.x - 0.5) * (6.6 - z) * 0.55, FY + age * (2.4 + 2.6 * s.y), z);
  }
  // The updraft: swaying and swirling more the higher it goes.
  float h = age * (1.0 + s.y);
  p.x += sin(t * 1.9 + s.x * 40.0 + h * 2.0) * 0.22 * age + age * 0.3;
  p.z += cos(t * 1.4 + s.y * 31.0 + h * 1.6) * 0.16 * age;
  return p;
}
// An ember off the ring, k seconds after it left: flung out (slowed by the air), then rising, swaying.
vec3 flown(float k, vec4 s) {
  vec3 p = aFrom.xyz + aVel.xyz * (1.0 - exp(-k * 2.2)) / 2.2 + vec3(0.0, k * (0.35 + 0.5 * s.y) + 0.3 * k * k, 0.0);
  p.x += sin(k * 3.1 + s.x * 40.0) * 0.08 * k;
  p.z += cos(k * 2.7 + s.y * 30.0) * 0.06 * k;
  return p;
}
#endif
// Where a point in the scene falls on the canvas (pixels), and how far in front of the camera it is.
vec2 onScreen(vec3 p, out float z) {
  vec3 fw = normalize(vec3(0.0, -0.12, 0.0) - EYE);
  vec3 rt = normalize(vec3(-fw.z, 0.0, fw.x)), up = cross(rt, fw);
  vec3 rel = p - EYE;
  z = dot(rel, fw);
  vec2 uv = vec2(dot(rel, rt), dot(rel, up)) * FOCAL / max(z, 0.01) - vec2(0.0, 0.12);
  return uv * uRes.x + 0.5 * uRes;
}
// Hidden behind the ring or the heart? (Marched along the line of sight inside the ring's bounding sphere: a few
// steps, for a point.)
float seen(vec3 p) {
  vec3 rd = p - EYE;
  float L = length(rd);
  rd /= L;
  float b = dot(EYE, rd), c = dot(EYE, EYE) - uHeartR * uHeartR, h = b * b - c;
  if (h > 0.0) { float t = -b - sqrt(h); if (t > 0.0 && t < L) return 0.0; }
  vec3 o = uRing * EYE, d = uRing * rd;
  float B = uTor.x + uTor.y;
  b = dot(o, d); c = dot(o, o) - B * B; h = b * b - c;
  if (h > 0.0) {
    h = sqrt(h);
    float t = max(-b - h, 0.0), end = min(-b + h, L);
    for (int i = 0; i < 24; i++) {
      if (t >= end) break;
      float sd = sdTorus(o + d * t);
      if (sd < 0.002) return 0.0;
      t += max(sd, 0.01);
    }
  }
  return 1.0;
}
void main() {
  vec4 s = aSeed;
  float t = uTime * uPB.w;
  vec3 pos = vec3(0.0);
  vec3 prev = vec3(-99.0);      // (where it was a moment ago, for a streak: embers only)
  float size = uPA.w;
  float a = 1.0;                // brightness
  float op = 0.0;               // opacity (0: it only adds light)
  vec3 col = uPA.rgb;
  vShape = vec4(0.0);
#if PART == 1
  // Embers: rising from the lava field, and flying off the ring's cracks (flung outward, faster as it spins), swaying
  // in the heat, burning down from white to red as they go. Each is drawn as its streak.
  float age;
  if (s.z < 0.3) {
    float k = t - aFrom.w;
    age = k / max(aVel.w, 0.05);
    pos = flown(max(k, 0.0), s);
    prev = flown(max(k - SHUT, 0.0), s);
    size *= 0.75;
  } else {
    float cyc, age2, cyc2;
    pos = ember(t, s, age, cyc);
    prev = ember(t - SHUT, s, age2, cyc2);
    if (cyc2 != cyc) prev = pos;                       // (it had only just risen: no streak yet)
    if (s.z > 0.9) { size *= 3.0; prev = pos; }
  }
  float flick = 0.7 + 0.3 * sin(t * (17.0 + 13.0 * s.x) + s.y * 50.0);
  a = age >= 0.0 && age <= 1.0 ? pow(1.0 - age, 1.3) * smoothstep(0.0, 0.05, age) * flick : 0.0;
  col = mix(vec3(2.6, 2.2, 1.2), mix(uPA.rgb, uPB.rgb, smoothstep(0.3, 0.9, age)), smoothstep(0.0, 0.35, age));
  if (s.z > 0.9) { col *= 0.35; vShape.w = 3.0; }     // (soft: a disc of light)
  size *= 0.6 + 0.8 * s.x;
#elif PART == 2
  // Petals: falling slowly, swaying, turning over as they fall.
  float life = 9.0 + 6.0 * s.z;
  float age = fract(t / life + s.w);
  float n = floor(t / life + s.w);
  vec2 r = fract(s.xy + vec2(0.618, 0.382) * n);
  pos = vec3((r.x - 0.5) * 11.0, 4.2 - age * 6.0, -r.y * 12.0 + 3.0);
  pos.x += sin(t * 0.6 + s.x * 20.0) * 0.6 + age * 0.8;
  pos.z += cos(t * 0.5 + s.y * 17.0) * 0.3;
  vShape.x = t * (0.8 + 1.4 * s.z) + s.x * TAU;          // its turn
  vShape.y = 0.55 + 0.45 * abs(sin(t * (1.1 + s.y) + s.z * 9.0));   // (seen edge-on as it tumbles)
  a = smoothstep(0.0, 0.05, age) * smoothstep(1.0, 0.9, age);
  op = 0.92;
  col = mix(uPA.rgb, uPB.rgb, s.y);
  size *= 0.7 + 0.6 * s.x;
#elif PART == 3
  // Snow: soft flakes drifting down.
  float life = 7.0 + 6.0 * s.z;
  float age = fract(t / life + s.w);
  float n = floor(t / life + s.w);
  vec2 r = fract(s.xy + vec2(0.618, 0.382) * n);
  pos = vec3((r.x - 0.5) * 11.0, 4.0 - age * 5.8, -r.y * 13.0 + 3.5);
  pos.x += sin(t * 0.9 + s.x * 30.0) * 0.25 - age * 0.4;
  pos.z += cos(t * 0.7 + s.y * 21.0) * 0.2;
  a = smoothstep(0.0, 0.08, age) * smoothstep(1.0, 0.92, age);
  op = 0.85;
  size *= 0.5 + 0.9 * s.x * s.x;
#elif PART == 4
  // Bubbles: rising from the seabed, wobbling, quicker as they grow.
  float life = 4.0 + 4.0 * s.z;
  float age = fract(t / life + s.w);
  float n = floor(t / life + s.w);
  vec2 r = fract(s.xy + vec2(0.618, 0.382) * n);
  pos = vec3((r.x - 0.5) * 9.0, FY + pow(age, 1.3) * 5.5, -r.y * 11.0 + 2.5);
  pos.x += sin(t * 3.0 + s.x * 30.0) * 0.05;
  a = smoothstep(0.0, 0.08, age) * smoothstep(1.0, 0.85, age);
  op = 0.35;
  size *= (0.4 + 0.9 * s.x) * (0.8 + 0.4 * age);
#elif PART == 5
  // Fireflies: wandering slowly through the dark, glowing and going out.
  vec3 c = vec3((s.x - 0.5) * 9.0, -0.6 + s.y * 2.2, -s.z * 10.0 + 2.0);
  pos = c + vec3(sin(t * (0.21 + 0.2 * s.y) + s.w * 9.0), 0.45 * sin(t * (0.33 + 0.2 * s.z) + s.x * 7.0), cos(t * (0.17 + 0.2 * s.x) + s.y * 5.0)) * 0.9;
  a = pow(max(sin(t * (0.6 + 0.7 * s.w) + s.z * 30.0), 0.0), 3.0);
  size *= 0.7 + 0.6 * s.y;
#elif PART == 6
  // Motes: dust in the light, drifting, glinting as it turns.
  vec3 c = vec3((s.x - 0.5) * 6.0, -1.2 + s.y * 3.2, -s.z * 7.0 + 3.5);
  pos = c + vec3(sin(t * 0.13 + s.w * 9.0), sin(t * 0.11 + s.x * 7.0) * 0.6, cos(t * 0.09 + s.y * 5.0)) * 0.6;
  a = 0.25 + 0.75 * pow(max(sin(t * (0.9 + s.w) + s.z * 40.0), 0.0), 6.0);
  size *= 0.5 + 0.8 * s.y;
#elif PART == 7
  // Sparkles: glints that flash for an instant and are gone, near the ring and across the sky.
  float rate = 0.35 + 0.5 * s.z;
  float ph = fract(t * rate + s.w);
  float n = floor(t * rate + s.w);
  vec2 r = fract(s.xy + vec2(0.618, 0.382) * n);
  pos = s.x < 0.5 ? vec3((r.x - 0.5) * 4.5, -1.2 + r.y * 3.4, 0.6 - s.y * 2.0)
                  : vec3((r.x - 0.5) * 30.0, 2.0 + r.y * 9.0, -28.0);
  a = pow(max(1.0 - abs(ph - 0.1) * 9.0, 0.0), 2.0);
  vShape.x = s.z * TAU;
  size *= s.x < 0.5 ? 1.0 : 6.0;
#elif PART == 8
  // Flakes of gold leaf: drifting down, tumbling, flashing when they face the light.
  float life = 10.0 + 7.0 * s.z;
  float age = fract(t / life + s.w);
  float n = floor(t / life + s.w);
  vec2 r = fract(s.xy + vec2(0.618, 0.382) * n);
  pos = vec3((r.x - 0.5) * 9.0, 3.6 - age * 5.4, -r.y * 10.0 + 3.0);
  pos.x += sin(t * 0.5 + s.x * 20.0) * 0.5;
  float tum = t * (1.5 + 2.0 * s.y) + s.x * 30.0;
  vShape.x = tum;
  a = (0.25 + 0.75 * pow(abs(sin(tum)), 8.0)) * smoothstep(0.0, 0.05, age) * smoothstep(1.0, 0.9, age);
  col = mix(uPA.rgb, uPB.rgb, pow(abs(sin(tum)), 8.0));
  size *= 0.7 + 0.6 * s.z;
#elif PART == 9
  // Shooting stars, now and then, high across the sky; and a few stars that twinkle.
  if (s.w < 0.2) {
    float period = 7.0 + 9.0 * s.z;
    float ph = fract(t / period + s.y);
    float n = floor(t / period + s.y);
    vec2 r = fract(s.xz + vec2(0.618, 0.382) * n);
    float go = ph * period;                             // (seconds since it began)
    vec2 dir = normalize(vec2(-0.8 + 1.6 * step(0.5, r.x), -0.45));
    pos = vec3((r.x - 0.5) * 34.0 + dir.x * go * 9.0, 7.0 + r.y * 9.0 + dir.y * go * 9.0, -40.0);
    a = go < 0.8 ? sin(go / 0.8 * 3.14159) : 0.0;
    vShape.yz = vec2(dir.x, -dir.y);                   // (gl_PointCoord's y runs down the screen)
    vShape.w = 1.0;
    size *= 14.0;
  } else {
    pos = vec3((s.x - 0.5) * 36.0, 3.0 + s.y * 14.0, -40.0);
    a = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(t * (1.5 + 3.0 * s.z) + s.w * 40.0), 4.0);
    size *= 3.5;
  }
#elif PART == 10
  // Sand blowing across the dunes, low and quick.
  float life = 1.4 + 1.6 * s.z;
  float age = fract(t / life + s.w);
  float n = floor(t / life + s.w);
  vec2 r = fract(s.xy + vec2(0.618, 0.382) * n);
  pos = vec3(-7.0 + age * 14.0 + r.x * 3.0, FY + 0.02 + pow(r.y, 2.0) * 0.6 + sin(age * 9.0 + s.x * 9.0) * 0.05, -r.y * 9.0 + 3.0 - s.x * 4.0);
  a = smoothstep(0.0, 0.1, age) * smoothstep(1.0, 0.8, age) * 0.6;
  vShape.yz = vec2(1.0, 0.0);
  vShape.w = 1.0;
  size *= 0.6 + 0.8 * s.x;
#elif PART == 11
  // Neon specks rising off the grid, flickering.
  float life = 4.0 + 4.0 * s.z;
  float age = fract(t / life + s.w);
  float n = floor(t / life + s.w);
  vec2 r = fract(s.xy + vec2(0.618, 0.382) * n);
  pos = vec3((r.x - 0.5) * 10.0, FY + age * 4.0, -r.y * 12.0 + 2.5);
  a = (0.6 + 0.4 * step(0.5, fract(t * (3.0 + 5.0 * s.x) + s.y))) * smoothstep(0.0, 0.1, age) * smoothstep(1.0, 0.7, age);
  col = s.y < 0.5 ? uPA.rgb : uPB.rgb;
  vShape.w = 2.0;
#endif
  // Seen from the camera: where on the screen, how big, and whether the ring or the heart is in front of it.
  float z;
  vec2 px = onScreen(pos, z);
  if (z < 0.3 || a <= 0.002) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 0.0; return; }
  float pxs = size * FOCAL / z * uRes.x;
  a *= seen(pos) * uFade;
  // Smaller than a pixel or two: drawn at two pixels, dimmer (so a far particle neither flickers nor vanishes).
  float k = min(pxs / 2.0, 1.0);
  float wd = clamp(pxs, 2.0, 64.0);
  float S = wd + 2.0;
  vec2 at = px;
  if (prev.x > -98.0) {
    // A streak from where it was a moment ago to where it is: the point made big enough to hold it, and its glow.
    float zp;
    vec2 dd = px - onScreen(prev, zp);
    float L = min(length(dd), 94.0 - 3.0 * wd);
    if (zp > 0.3 && L > 0.75) {
      dd = normalize(dd) * L;
      S = L + 3.0 * wd + 2.0;
      at = px - 0.5 * dd;
      vShape = vec4(dd.x / S, -dd.y / S, wd / S, 4.0);  // (its head from the middle, and its width, in the point's own
                                                         // coordinates: 1 is half the point; their y runs down)
    }
  }
  gl_Position = vec4(at / uRes * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = S;
  vCol = vec4(col * a * k * k, op * a * k);
}
`;
  const PART_FRAG = `
precision mediump float;
varying vec4 vCol;
varying vec4 vShape;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float m;
#if PART == 2
  // A petal: an oval with a notch at its tip, turned, seen more or less edge-on.
  float c = cos(vShape.x), s = sin(vShape.x);
  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  q.x /= max(vShape.y, 0.15);
  float body = length(vec2(q.x * 1.7, q.y)) ;
  float notch = length(q - vec2(0.0, 0.95));
  m = (1.0 - smoothstep(0.78, 0.9, body)) * smoothstep(0.12, 0.22, notch);
#elif PART == 4
  // A bubble: a thin bright rim, a glint.
  m = smoothstep(0.62, 0.8, r) * (1.0 - smoothstep(0.85, 0.95, r)) * 0.8 + (1.0 - smoothstep(0.0, 0.18, length(p - vec2(-0.3, -0.35)))) * 0.9;
#elif PART == 7
  // A glint: a bright point with a cross of light through it.
  float c = cos(vShape.x), s = sin(vShape.x);
  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  m = exp(-r * r * 18.0) + exp(-abs(q.x) * 22.0) * exp(-q.y * q.y * 3.0) * 0.6 + exp(-abs(q.y) * 22.0) * exp(-q.x * q.x * 3.0) * 0.6;
#elif PART == 8
  // A flake of leaf: a small square, turning.
  float c = cos(vShape.x * 0.5), s = sin(vShape.x * 0.5);
  vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  m = 1.0 - smoothstep(0.45, 0.6, max(abs(q.x), abs(q.y)));
#else
  if (vShape.w > 3.5) {
    // A streak: from its tail to its head (the head brightest, burning hottest), its glow round it.
    vec2 h = vShape.xy, ab = -2.0 * h;
    float k = clamp(dot(p - h, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
    float d = length(p - h - ab * k) / max(vShape.z, 1e-3);
    m = (exp(-d * d * 16.0) + 0.45 * exp(-d * d * 2.0)) * (1.0 - 0.7 * k);
  } else if (vShape.w > 2.5) {
    m = (1.0 - smoothstep(0.6, 1.0, r)) * 0.7;                      // (out of focus: a soft disc)
  } else if (vShape.w > 1.5) {
    m = 1.0 - smoothstep(0.55, 0.75, max(abs(p.x), abs(p.y)));      // (a square speck)
  } else if (vShape.w > 0.5) {
    // A streak: a line through the point along its way, brightest at its head.
    vec2 d = normalize(vShape.yz);
    float along = dot(p, d), across = dot(p, vec2(-d.y, d.x));
    m = exp(-across * across * 220.0) * smoothstep(-1.0, 0.6, along) * (1.0 - smoothstep(0.6, 0.95, along));
  } else {
    m = exp(-r * r * 5.0) * 0.55 + exp(-r * r * 30.0);               // (a glowing point: its core and its glow)
  }
#endif
  vec3 c3 = vCol.rgb * m;
  gl_FragColor = vec4(c3, vCol.a * m);
}
`;
  function particleSource(kind) {
    const k = PARTS[kind];
    if (k === undefined) throw new Error(`no particles called ${kind}`);
    const d = `#define PART ${k}\n`;
    return { vert: d + PART_VERT, frag: d + PART_FRAG };
  }

  // ---- the picture the ray tracer made, put on the screen (stretched to it, smoothly), with a world's grain.
  const COMP_VERT = 'attribute vec2 p; varying vec2 vUv; void main() { vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
  const COMP_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uPic;
uniform float uGrain;
uniform float uSeed;
uniform float uLines;          // a world drawn as its lines alone (Contour), 0 to 1 (between two worlds, part way)
uniform vec2 uTexel;           // one of the picture's pixels, in its own coordinates
float luma(vec2 at) { return dot(texture2D(uPic, at).rgb, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 c = texture2D(uPic, vUv).rgb;
  if (uLines > 0.0) {
    // Its lines: where the picture's brightness changes, Sobel's way, from four reads between its pixels (each the
    // average of four), white on black.
    vec2 h = 0.5 * uTexel;
    float tl = luma(vUv + vec2(-h.x, h.y)), tr = luma(vUv + h), bl = luma(vUv - h), br = luma(vUv + vec2(h.x, -h.y));
    float gx = (tr + br) - (tl + bl), gy = (tl + tr) - (bl + br);
    float ink = smoothstep(0.03, 0.14, sqrt(gx * gx + gy * gy));
    c = mix(c, vec3(0.92, 0.94, 1.0) * ink, uLines);
  }
  if (uGrain > 0.0) {
    vec2 g = floor(gl_FragCoord.xy / 2.0) + uSeed;
    float n = fract(sin(dot(g, vec2(12.9898, 78.233))) * 43758.5453);
    c += (n - 0.5) * uGrain;
  }
  gl_FragColor = vec4(c, 1.0);
}
`;

  // Which uniform holds which of a world's values, in order (16 vec4: the shader's #defines above).
  const THEME = ['skyTop', 'skyP', 'skyMid', 'skyQ', 'skyHor', 'sunSharp', 'sunCol', 'stars', 'floorA', 'floorScale',
    'floorB', 'floorGloss', 'floorC', 'floorP', 'ringA', 'ringRough', 'ringB', 'ringP', 'shape', 'heartC', 'heartP',
    'fogC', 'fogD', 'look', 'glowC', 'glowAmt', 'accA', 'accAmt', 'accB', 'accP'];

  function source(w) {
    const k = (group, name) => {
      const v = KINDS[group][name];
      if (v === undefined) throw new Error(`no ${group} called ${name}`);
      return v;
    };
    return [`#define SKY ${k('sky', w.sky)}`, `#define FLOOR ${k('floor', w.floor)}`, `#define RING ${k('ring', w.ring)}`,
      `#define HEART ${k('heart', w.heart)}`, `#define FACETS ${w.facets ? 1 : 0}`, `#define RIBS ${w.ribs ? 1 : 0}`,
      `#define GLOW ${w.glow ? 1 : 0}`, `#define GRAIN ${w.grain ? 1 : 0}`].join('\n') + FRAG;
  }

  // A world's values as the shader takes them: 16 x 4 numbers.
  function theme(w) {
    const g = (name, fallback) => (w[name] === undefined ? fallback : w[name]);
    const out = new Float32Array(64);
    const put = (i, rgb, a) => { out.set(rgb, i * 4); out[i * 4 + 3] = a; };
    put(0, g('skyTop'), g('skyP', 0)); put(1, g('skyMid'), g('skyQ', 0)); put(2, g('skyHor'), g('sunSharp', 400));
    put(3, g('sunCol'), g('stars', 0));
    put(4, g('floorA'), g('floorScale', 1.1)); put(5, g('floorB', g('floorA')), g('floorGloss', 0.18)); put(6, g('floorC', [0, 0, 0]), g('floorP', 0));
    put(7, g('ringA'), g('ringRough', 0)); put(8, g('ringB', [0, 0, 0]), g('ringP', 1));
    out.set(g('shape', [1.15, 0.2, 0.42, 0]), 36);
    put(10, g('heartC'), g('heartP', 0)); put(11, g('fogC', [0, 0, 0]), g('fogD', 0.0009));
    out.set(g('look', [0, 0.18, 1, 0]), 48);
    put(13, g('glowC', [0, 0, 0]), g('glowAmt', 0)); put(14, g('accA', [0, 0, 0]), g('accAmt', 0));
    put(15, g('accB', [0, 0, 0]), g('accP', 0));
    return out;
  }

  // The noise the shaders read: 256 x 256 random bytes (red: the value; the rest unused), the same every time.
  function noise() {
    const n = 256, data = new Uint8Array(n * n * 4);
    let s = 0x2545F491;
    for (let i = 0; i < data.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; data[i] = (s >>> 0) & 255; }
    return { size: n, data };
  }

  // ---- the renderer: what app.js (and the checks' lab) draw with.
  //
  // r = renderer(gl): r.world(id, world) gets a world ready (its shaders built once, then kept); r.trace(pic, f)
  // ray-traces the scene into a picture (a texture, named: app.js draws one, 'live', at one size for every world, at
  // all times); r.show(pic, f, time) puts a picture on the screen with the world's particles
  // over it. f: {w, h (the picture's size), ring (its axes, row by row), omega (its spin: radians a second about the
  // scene's axes), heart, wake, samples, from, k (between two worlds: the old one's id and how far the new one
  // has come, 0..1)}.
  const MAXP = 640;
  function renderer(gl) {
    const built = {};
    const shader = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    function program(vs, fs, names) {
      const prog = gl.createProgram();
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, vs));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(prog, 0, 'p');
      gl.bindAttribLocation(prog, 1, 'aSeed');
      gl.bindAttribLocation(prog, 2, 'aFrom');
      gl.bindAttribLocation(prog, 3, 'aVel');
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`a shader wouldn't build on this phone: ${gl.getProgramInfoLog(prog) || 'no reason given'}`);
      const u = {};
      for (const n of names) u[n] = gl.getUniformLocation(prog, n);
      return { prog, u };
    }
    const TRACE_U = ['uRes', 'uRing', 'uRingT', 'uSun', 'uHeart', 'uWake', 'uWakeC', 'uWipe', 'uSamples', 'uNoise']
      .concat(Array.from({ length: 16 }, (_, i) => 'uT' + i));
    const PART_U = ['uTime', 'uRes', 'uRing', 'uRingT', 'uTor', 'uHeartR', 'uPA', 'uPB', 'uFade'];
    // The full-screen triangle; the particles' random numbers (the same every time).
    const tri = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tri);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const seeds = gl.createBuffer();
    const seed = new Float32Array(MAXP * 4);
    {
      let x = 0x9E3779B9;
      for (let i = 0; i < seed.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; seed[i] = ((x >>> 0) % 100000) / 100000; }
      gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
      gl.bufferData(gl.ARRAY_BUFFER, seed, gl.STATIC_DRAW);
    }
    // Embers off the ring (a seed's third number under 0.3): where each left the ring, when, how fast and for how long
    // it burns, kept here (the shader can't know where the ring was when one left: it has turned since). Each world
    // with embers keeps its own.
    let rnd = 0x2F6B1D35;
    const rand = () => { rnd ^= rnd << 13; rnd ^= rnd >>> 17; rnd ^= rnd << 5; return ((rnd >>> 0) % 100000) / 100000; };
    function fly(b, f, t, speed) {
      if (!b.flight) b.flight = { buf: gl.createBuffer(), data: new Float32Array(MAXP * 8), next: new Float64Array(MAXP).fill(-1) };
      const fl = b.flight, d = fl.data, R = b.tor[0], r = b.tor[1], M = f.ring, w = f.omega || [0, 0, 0];
      const n = Math.min(MAXP, b.w.parts.count || 0);
      for (let i = 0; i < n; i++) {
        if (seed[i * 4 + 2] >= 0.3) continue;
        if (fl.next[i] >= 0 && t < fl.next[i] && t > fl.next[i] - 30) continue;
        // (a new one: where it leaves the ring, now; the first time, or after a long gap, part way through its life)
        const life = 0.9 + 1.5 * rand();
        const t0 = fl.next[i] < 0 || t - fl.next[i] > life ? t - rand() * life : t;
        const u = rand() * Math.PI * 2, v = rand() * Math.PI * 2;
        const q = [(R + r * Math.cos(v)) * Math.cos(u), (R + r * Math.cos(v)) * Math.sin(u), r * Math.sin(v)];
        const nq = [Math.cos(v) * Math.cos(u), Math.cos(v) * Math.sin(u), Math.sin(v)];
        const at = [0, 1, 2].map((k) => M[k * 3] * q[0] + M[k * 3 + 1] * q[1] + M[k * 3 + 2] * q[2]);
        const nw = [0, 1, 2].map((k) => M[k * 3] * nq[0] + M[k * 3 + 1] * nq[1] + M[k * 3 + 2] * nq[2]);
        // (thrown off: outward, and along the way the ring's surface was moving there, from its spin)
        const sw = [w[1] * at[2] - w[2] * at[1], w[2] * at[0] - w[0] * at[2], w[0] * at[1] - w[1] * at[0]];
        const out = 0.25 + 0.5 * rand();
        for (let k = 0; k < 3; k++) { d[i * 8 + k] = at[k] + nw[k] * 0.01; d[i * 8 + 4 + k] = (nw[k] * out + sw[k] * 0.35) / speed; }
        d[i * 8 + 3] = t0;
        d[i * 8 + 7] = life;
        fl.next[i] = t0 + life;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, fl.buf);
      gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 16);
    }
    // The noise texture, on unit 1.
    const nz = noise();
    const ntex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, ntex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, nz.size, nz.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, nz.data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.activeTexture(gl.TEXTURE0);
    const comp = program(COMP_VERT, COMP_FRAG, ['uPic', 'uGrain', 'uSeed', 'uLines', 'uTexel']);
    // The pictures: textures the ray tracer draws into.
    const pics = {};
    function pic(name, w, h) {
      let p = pics[name];
      if (p && p.w === w && p.h === h) return p;
      if (!p) { p = pics[name] = { tex: gl.createTexture(), fb: gl.createFramebuffer(), w: 0, h: 0 }; }
      gl.bindTexture(gl.TEXTURE_2D, p.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, p.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the phone would not draw into a picture');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      p.w = w; p.h = h;
      return p;
    }
    const byColumn = (m) => new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
    const tr = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
    function world(id, w) {
      if (built[id]) return built[id];
      const t0 = Date.now();
      const trace = program(VERT, source(w), TRACE_U);
      const pk = (w.parts && w.parts.kind) || 'none';
      let part = null;
      if (pk !== 'none') { const ps = particleSource(pk); part = program(ps.vert, ps.frag, PART_U); }
      const el = w.sunEl !== undefined ? w.sunEl : 0.2566, az = w.sunAz !== undefined ? w.sunAz : -2.295;
      built[id] = { trace, part, theme: theme(w), w, sun: new Float32Array([Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)]),
        tor: (w.shape || [1.15, 0.2, 0.42]).slice(0, 3), grain: ((w.look || [])[3]) || 0, lines: w.lines ? 1 : 0,
        ms: Date.now() - t0 };
      return built[id];
    }
    function drawTrace(b, f, wipe) {
      const { prog, u } = b.trace;
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, tri);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(u.uRes, f.w, f.h);
      gl.uniformMatrix3fv(u.uRing, false, byColumn(tr(f.ring)));
      gl.uniformMatrix3fv(u.uRingT, false, byColumn(f.ring));
      gl.uniform3fv(u.uSun, b.sun);
      gl.uniform1f(u.uHeart, f.heart || 0);
      gl.uniform1f(u.uWake, f.wake || 0);
      const m = b.w.ringA || [1, 0.7, 0.2];
      gl.uniform3f(u.uWakeC, m[0] + (1 - m[0]) * 0.45, m[1] + (1 - m[1]) * 0.45, m[2] + (1 - m[2]) * 0.45);
      gl.uniform4fv(u.uWipe, wipe);
      gl.uniform1f(u.uSamples, f.samples || 1);
      gl.uniform1i(u.uNoise, 1);
      for (let i = 0; i < 16; i++) gl.uniform4fv(u['uT' + i], b.theme.subarray(i * 4, i * 4 + 4));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // Ray-trace into a picture, the whole of it.
    function trace(name, f) {
      const p = pic(name, f.w, f.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, p.fb);
      gl.viewport(0, 0, f.w, f.h);
      const now = built[f.id];
      if (f.from && built[f.from] && f.k < 1) {
        // Between two worlds: the old where the new hasn't reached yet, the new over it with a soft edge.
        const r = f.k * 1.15;
        drawTrace(built[f.from], f, [r, 0.12, 0, 1]);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        drawTrace(now, f, [r, 0.12, 1, 1]);
        gl.disable(gl.BLEND);
      } else {
        drawTrace(now, f, [0, 0.1, 0, 0]);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return p;
    }
    function particles(b, f, time, fade, cw, ch) {
      if (!b || !b.part || fade <= 0) return;
      const { prog, u } = b.part;
      const ps = b.w.parts;
      gl.useProgram(prog);
      gl.disableVertexAttribArray(0);
      gl.bindBuffer(gl.ARRAY_BUFFER, seeds);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
      gl.uniform1f(u.uTime, time);
      gl.uniform2f(u.uRes, cw, ch);
      gl.uniformMatrix3fv(u.uRing, false, byColumn(tr(f.ring)));
      gl.uniformMatrix3fv(u.uRingT, false, byColumn(f.ring));
      gl.uniform2f(u.uTor, b.tor[0], b.tor[1]);
      gl.uniform1f(u.uHeartR, b.tor[2]);
      const a = ps.a || [1, 1, 1], c = ps.b || a;
      gl.uniform4f(u.uPA, a[0], a[1], a[2], ps.size || 0.02);
      gl.uniform4f(u.uPB, c[0], c[1], c[2], ps.speed || 1);
      gl.uniform1f(u.uFade, fade);
      if (ps.kind === 'embers') fly(b, f, time * (ps.speed || 1), ps.speed || 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);          // (premultiplied: light added, petals laid over)
      gl.drawArrays(gl.POINTS, 0, Math.min(MAXP, ps.count || 0));
      gl.disable(gl.BLEND);
      gl.disableVertexAttribArray(1);
      gl.disableVertexAttribArray(2);
      gl.disableVertexAttribArray(3);
    }
    // The picture on the screen (the canvas, cw x ch), the particles over it.
    function show(p, f, time, cw, ch) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(comp.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, tri);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, p.tex);
      gl.uniform1i(comp.u.uPic, 0);
      const now = built[f.id];
      const grain = (now ? now.grain : 0) * (f.from && f.k < 1 ? f.k : 1) + (f.from && f.k < 1 && built[f.from] ? built[f.from].grain * (1 - f.k) : 0);
      gl.uniform1f(comp.u.uGrain, grain);
      gl.uniform1f(comp.u.uSeed, Math.floor(time * 24) % 997);
      const lines = (now ? now.lines : 0) * (f.from && f.k < 1 ? f.k : 1) + (f.from && f.k < 1 && built[f.from] ? built[f.from].lines * (1 - f.k) : 0);
      gl.uniform1f(comp.u.uLines, lines);
      gl.uniform2f(comp.u.uTexel, 1 / p.w, 1 / p.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (f.from && f.k < 1) particles(built[f.from], f, time, 1 - f.k, cw, ch);
      particles(now, f, time, f.from && f.k < 1 ? f.k : 1, cw, ch);
    }
    return { world, trace, show, pics, built, lost: () => gl.isContextLost() };
  }

  return { KINDS, PARTS, VERT, FRAG, THEME, source, theme, noise, particleSource, COMP_VERT, COMP_FRAG, renderer, MAXP };
})();
