/**
 * The page's floor: what it may use, for the phones it is built for (devices.json, devices.mjs). Each feature below is
 * one a page could reach for that an older phone's browser lacks, with the Safari (iOS) and Chrome (Android System
 * WebView) versions that brought it. build.mjs looks for each in the page's own files (comments left out) and stops
 * the build when one is newer than a phone's browser, naming it and where it is.
 *
 * A newer feature may still be used behind a check that it is there (document.startViewTransition is): such uses are
 * not listed here. The shader's rule holds for every phone: no uniform arrays (iOS 16's WebGL, on Metal, is uneasy
 * with them), each colour its own uniform.
 */

/** [what, where it is looked for ('js', 'css' or 'any'), the pattern, Safari as major*100+minor, Chrome]. */
export const FEATURES = [
  ['Object.groupBy, Map.groupBy', 'js', /\b(Object|Map)\.groupBy\b/, 1704, 117],
  ['Promise.withResolvers', 'js', /\bPromise\.withResolvers\b/, 1704, 119],
  ['AbortSignal.any', 'js', /\bAbortSignal\.any\b/, 1704, 116],
  ['AbortSignal.timeout', 'js', /\bAbortSignal\.timeout\b/, 1600, 103],
  ['URL.canParse, URL.parse', 'js', /\bURL\.(canParse|parse)\b/, 1700, 120],
  ['structuredClone', 'js', /\bstructuredClone\(/, 1504, 98],
  ['Array.prototype.at', 'js', /\.at\(\s*-?\d/, 1504, 92],
  ['findLast, findLastIndex', 'js', /\.findLast(Index)?\(/, 1504, 97],
  ['toSorted, toReversed, toSpliced', 'js', /\.(toSorted|toReversed|toSpliced)\(/, 1600, 110],
  ['Object.hasOwn', 'js', /\bObject\.hasOwn\(/, 1504, 93],
  ['Set union, intersection and the like', 'js', /\.(union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/, 1700, 122],
  ['iterator helpers', 'js', /\bIterator\.from\b|\.(keys|values|entries)\(\)\.(map|filter|take|drop|flatMap|reduce|toArray|forEach|some|every|find)\(/, 1804, 122],
  ['Array.fromAsync', 'js', /\bArray\.fromAsync\b/, 1604, 121],
  ['isWellFormed, toWellFormed', 'js', /\.(isWellFormed|toWellFormed)\(/, 1604, 111],
  ['a regular expression that looks behind', 'js', /\(\?<[=!]/, 1604, 62],
  ['a class static block', 'js', /\bstatic\s*\{/, 1604, 94],
  ['requestIdleCallback', 'js', /\brequestIdleCallback\b/, 9999, 47],
  ['navigator.vibrate', 'js', /\bnavigator\.vibrate\b/, 9999, 32],
  ['the scrollend event', 'js', /['"]scrollend['"]/, 9999, 114],
  ['checkVisibility', 'js', /\.checkVisibility\(/, 1704, 105],
  ['popovers', 'any', /\.(showPopover|hidePopover|togglePopover)\(|\bpopover=/, 1700, 114],
  ['setHTMLUnsafe', 'js', /\.setHTMLUnsafe\(|parseHTMLUnsafe/, 1704, 124],
  ['crypto.randomUUID', 'js', /\bcrypto\.randomUUID\b/, 1504, 92],
  ['navigator.wakeLock', 'js', /\bnavigator\.wakeLock\b/, 1604, 84],
  ['CompressionStream', 'js', /\b(De)?CompressionStream\b/, 1604, 80],
  ['OffscreenCanvas', 'js', /\bOffscreenCanvas\b/, 1604, 69],
  ['constructed style sheets', 'js', /\.replaceSync\(|adoptedStyleSheets/, 1604, 73],
  ['a modal dialog', 'js', /\.showModal\(/, 1504, 37],
  ['inert', 'any', /\binert\b(?!ia)/, 1505, 102],
  ['color-mix()', 'any', /color-mix\(/, 1602, 111],
  ['light-dark()', 'any', /light-dark\(/, 1705, 123],
  ['relative colours (from)', 'any', /(rgb|hsl|oklch|oklab|lab|lch|color)\(\s*from\b/, 1800, 119],
  ['oklch(), oklab(), lab(), lch()', 'css', /\b(oklch|oklab|lab|lch)\(/, 1504, 111],
  [':has()', 'css', /:has\(/, 1504, 105],
  ['@container', 'css', /@container\b/, 1600, 105],
  ['@layer', 'css', /@layer\b/, 1504, 99],
  ['@scope', 'css', /@scope\b/, 1704, 118],
  ['@starting-style', 'css', /@starting-style\b/, 1705, 117],
  ['@property', 'css', /@property\b/, 1604, 85],
  ['dvh, svh, lvh', 'css', /\d(dvh|svh|lvh|dvw|svw|lvw)\b/, 1504, 108],
  ['aspect-ratio', 'css', /\baspect-ratio\s*:/, 1500, 88],
  ['nested CSS rules (&)', 'css', /(^|[\s{;])&[\s.:#[>+~]/m, 1605, 112],
];

/** A file's text without its comments (JavaScript's, or CSS's). */
function bare(text, kind) {
  let t = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  if (kind === 'js') t = t.replace(/(^|[^:\\'"`])\/\/[^\n]*/g, '$1');
  return t;
}

/**
 * The features a page's files use that a phone's browser lacks: [{what, file, line, needs}].
 * files: [{name, text, kind: 'js' | 'css' | 'html'}]; safari: major*100+minor (iOS); chrome: Chrome's version.
 */
export function beyond(files, safari, chrome) {
  const found = [];
  for (const f of files) {
    const text = bare(f.text, f.kind === 'html' ? 'css' : f.kind);
    for (const [what, where, pattern, s, c] of FEATURES) {
      if (where !== 'any' && where !== f.kind && !(f.kind === 'html' && where === 'css')) continue;
      const m = pattern.exec(text);
      if (!m) continue;
      const needs = [];
      if (s > safari) needs.push(s >= 9999 ? 'no iOS has it' : `iOS ${Math.floor(s / 100)}.${s % 100}`);
      if (c > chrome) needs.push(`Chrome ${c}`);
      if (needs.length) found.push({ what, file: f.name, line: text.slice(0, m.index).split('\n').length, needs: needs.join(', ') });
    }
  }
  return found;
}

/** The shader's rule, for every phone: no uniform arrays. [{file, line}] where one is declared. */
export function uniformArrays(files) {
  const found = [];
  for (const f of files) {
    if (f.kind !== 'js') continue;
    const re = /\buniform\s+\w+\s+\w+\s*\[/g;
    for (let m; (m = re.exec(f.text));) found.push({ file: f.name, line: f.text.slice(0, m.index).split('\n').length });
  }
  return found;
}
