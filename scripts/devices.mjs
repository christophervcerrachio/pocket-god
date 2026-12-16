/**
 * The phones PocketGod's apps are built for: devices.json, beside package.json. Read by build.mjs (the page's feature
 * floor), build-ipa.mjs and build-apk.mjs (what each app asks of its phone, and what it tells the page).
 *
 *   {
 *     "iphone": { "model": "iPhone 12", "ios": "16.6.1", "trollstore": false },
 *     "android": { "model": "", "android": "10", "webview": "" }
 *   }
 *
 * iphone.ios      the iOS the iPhone runs: the app installs on that version and newer (its MinimumOSVersion, and what
 *                 its code is built for), and the page may use only what that version's Safari has.
 * iphone.model    the iPhone, as Settings, General, About names it: shown in the app, and how hard the 3D scene starts
 *                 (older chips start it smaller; it adjusts to the phone either way).
 * iphone.trollstore  true when TrollStore installs the app (0.0.18): the .ipa is then signed with TrollStore's
 *                 unsandboxing entitlements (ios/trollstore.entitlements, by rcodesign), so a folder's path typed in Settings
 *                 (/var/mobile/Downloads) opens. false or left out: the plain .ipa, for Sideloadly, AltStore and the
 *                 like, which sign it with an Apple ID: iOS then opens only folders chosen in the Files app's picker.
 * android.android the Android version: the app installs on that version and newer (minSdkVersion).
 * android.model   the phone, shown in the app.
 * android.webview the Chrome version of its Android System WebView (Settings, Apps, Android System WebView), if known:
 *                 the page may use only what that has. Left empty: a WebView kept up to date by the Play Store.
 * Either phone may be left out: its app is then built for the oldest version PocketGod supports.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The oldest each app supports: iOS 16.0 (the page's own floor, scripts/floor.mjs, holds there); Android 10 (it
 *  writes to Downloads with no permission asked: MediaStore's Downloads). */
export const OLDEST = { ios: '16.0', android: '10' };
/** An up-to-date Android System WebView, when its version isn't given (Chrome's version, February 2023 or later). */
export const WEBVIEW = 111;
/** Android's versions and their API levels. */
const API = { 10: 29, 11: 30, 12: 31, '12L': 32, 13: 33, 14: 34, 15: 35, 16: 36 };

const fail = (text) => { throw new Error(`devices.json: ${text}`); };
const plain = (text, what) => {
  const t = String(text ?? '').trim();
  if (t.length > 40 || !/^[A-Za-z0-9 ()+.,'-]*$/.test(t)) fail(`${what} may hold letters, digits, spaces and ( ) + . , ' - only, at most 40 of them.`);
  return t;
};
/** [major, minor, patch] of "16.6.1". */
function parts(text, what) {
  const t = String(text ?? '').trim();
  if (!/^\d{1,2}(\.\d{1,2}){0,2}$/.test(t)) fail(`${what} is a version such as 16.6.1, not "${t}".`);
  const [a, b = 0, c = 0] = t.split('.').map(Number);
  return [a, b, c];
}
const older = (x, y) => x[0] !== y[0] ? x[0] < y[0] : x[1] !== y[1] ? x[1] < y[1] : x[2] < y[2];

/** How hard an iPhone's chip is, by its name: A11 (8, X) low; A12 and A13 (XR, XS, 11, SE 2nd) middle; A14 and newer high. */
export function tier(model) {
  const m = model.toLowerCase();
  if (!m.includes('iphone')) return 'middle';
  if (/\b(8|x)\b/.test(m.replace('iphone', '')) && !/\bx[rs]\b/.test(m)) return 'low';
  if (/\b(xr|xs|11)\b/.test(m) || /se.*(2nd|2020)/.test(m)) return 'middle';
  if (/\b(1[2-9]|2\d)\b/.test(m) || /se.*(3rd|2022)/.test(m)) return 'high';
  return 'middle';
}

/** The phones, read and checked; for each, what its app is built with. */
export function devices(root) {
  const file = join(root, 'devices.json');
  let given = {};
  if (existsSync(file)) {
    try { given = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { fail(`it isn't JSON (${e.message}).`); }
  }
  const out = {};
  const ip = given.iphone || {};
  const ios = parts(ip.ios || OLDEST.ios, 'iphone.ios');
  if (older(ios, parts(OLDEST.ios, 'oldest'))) fail(`PocketGod's iPhone app needs iOS ${OLDEST.ios} or newer, not ${ip.ios}.`);
  const model = plain(ip.model, 'iphone.model');
  if (ip.trollstore !== undefined && typeof ip.trollstore !== 'boolean') fail('iphone.trollstore is true or false.');
  out.iphone = {
    model: model || 'iPhone', ios: ios.join('.').replace(/\.0$/, ''), min: `${ios[0]}.${ios[1]}`,
    safari: ios[0] * 100 + ios[1], tier: tier(model || 'iPhone'), trollstore: ip.trollstore === true,
  };
  const an = given.android || {};
  const version = String(an.android || OLDEST.android).trim();
  if (!(version in API)) fail(`android.android is one of ${Object.keys(API).join(', ')}, not "${version}".`);
  const webview = String(an.webview ?? '').trim();
  if (webview && !/^\d{2,3}$/.test(webview)) fail(`android.webview is Chrome's version, such as 120, not "${webview}".`);
  out.android = {
    model: plain(an.model, 'android.model') || 'Android phone', android: version, sdk: API[version],
    chrome: webview ? Number(webview) : WEBVIEW,
  };
  return out;
}

/** One line for each, as the builds say it. */
export function said(d) {
  return `iPhone: ${d.iphone.model}, iOS ${d.iphone.ios} or newer · Android: ${d.android.model}, Android ${d.android.android} or newer`;
}
