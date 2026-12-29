/**
 * The app for an Android phone, as an .apk to sideload: dist/PocketGod-<version>.apk, beside the page it carries.
 *
 *   npm run build && npm run apk
 *
 * In it is a small Android app that shows the page full screen (android/java/app/pocketgod/PocketGod.java, this
 * phone's files in Files.java), the page itself (assets/index.html), and the app's icon (android/res). Built for the
 * Android phone devices.json names: it installs on that Android version and newer (minSdkVersion; Android 10 at the
 * oldest), and tells the page what it was built for (the manifest's pg.model, pg.system and pg.tier: PG_DEVICE).
 *
 * It is built with the Android SDK's own tools: aapt2 (or aapt) for the manifest and resources, javac (a JDK) for the
 * classes, d8 (or dx) to make them Android's, then zipalign and apksigner; against an android.jar of Android 6 (API 23)
 * or newer (an older one than Android 12's is given the two attributes of Android 12's own launch screen: launchShim).
 * Each is found where ANDROID_JAR, AAPT, D8, ZIPALIGN, APKSIGNER, JAVAC or KEYTOOL says, else in the Android
 * SDK (ANDROID_HOME or ANDROID_SDK_ROOT, or where Android Studio puts it: its newest build-tools and platform), else on
 * the PATH (JAVA_HOME for the JDK's).
 *
 * Signed with one key, so that each new build installs over the last (Android refuses an update signed with another
 * key): ../deps/android/pocket-god.keystore beside the project's work folder, or where POCKETGOD_ANDROID_KEY says, its
 * password in key.json beside it. Made (with keytool) the first time, if there is none. Never in the repository: whoever
 * has it can make updates that the phone takes as PocketGod's.
 *
 * Where the tools aren't there (a PC without the Android SDK: the build there runs this step too), the .apk made
 * elsewhere is kept, but only if it was made from these same files (dist/PocketGod-<version>.apk.inputs, written beside
 * it, holds their fingerprint) and carries this very page; otherwise it stops and says what differs.
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { devices } from './devices.mjs';
import { unzipEntry } from './ipa-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const NAME = 'PocketGod';
/** The Android phone it is built for (devices.json): its API level is the oldest the app installs on (Android 10, 29,
 *  at the oldest: it writes to Downloads with no permission asked, MediaStore's Downloads). */
let phone;
try {
  phone = devices(root).android;
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const OLDEST = phone.sdk;
const WINDOWS = process.platform === 'win32';

let page;
try {
  page = readFileSync(join(root, 'dist', 'index.html'));
} catch {
  console.error('No dist/index.html to package: run npm run build first.');
  process.exit(1);
}

const out = join(root, 'dist', `${NAME}-${version}.apk`);
const inputsFile = `${out}.inputs`;
const android = join(root, 'android');

/** Every file under a folder, as paths from the project's root, sorted. */
function under(folder) {
  const found = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) found.push(...under(path));
    else found.push(relative(root, path).split('\\').join('/'));
  }
  return found.sort();
}

/** The fingerprint of what the app is made from (text files with their line ends made LF first), and its version. */
function fingerprint() {
  const hash = createHash('sha256').update(`version ${version}\n`).update(`android ${JSON.stringify(phone)}\n`);
  for (const name of [...under(android), 'scripts/build-apk.mjs', 'scripts/ipa-files.mjs', 'scripts/devices.mjs']) {
    let data = readFileSync(join(root, name));
    if (!name.endsWith('.png')) data = Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    hash.update(`${name}\n`).update(data);
  }
  return hash.digest('hex');
}

/** The version as Android numbers it, each build's higher than the last: a.b.c as a*10000 + b*100 + c. */
function versionCode() {
  const [a, b, c] = version.split('.').map((n) => Number.parseInt(n, 10) || 0);
  return a * 10000 + b * 100 + c;
}

// -- The tools ------------------------------------------------------------------------------------------------------

/** A tool's run, as Windows needs a .bat run (through cmd, each argument quoted). */
function call(tool, args, options = {}) {
  if (WINDOWS && /\.(bat|cmd)$/i.test(tool)) {
    const quote = (a) => (/[\s&|<>^()"]/.test(a) ? `"${a}"` : a);
    return execFileSync('cmd.exe', ['/d', '/s', '/c', `"${[tool, ...args].map(quote).join(' ')}"`], { windowsVerbatimArguments: true, ...options });
  }
  return execFileSync(tool, args, options);
}

/** Whether a tool answers here (by its path, or its name on the PATH). */
function here(tool) {
  if (!tool) return false;
  if (/[\\/]/.test(tool)) return existsSync(tool);
  try {
    execFileSync(tool, ['--version'], { stdio: 'ignore' });
    return true;
  } catch (error) {
    return error.code !== 'ENOENT';
  }
}

/** The newest of a folder's versioned folders (34.0.0 after 33.0.2; a name that isn't a version before them all). */
function newest(folder, test = () => true) {
  if (!existsSync(folder)) return null;
  const rank = (name) => (name.match(/\d+/g) || []).map(Number);
  const names = readdirSync(folder).filter((name) => test(join(folder, name))).sort((a, b) => {
    const x = rank(a), y = rank(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
    return 0;
  });
  return names.length ? join(folder, names.at(-1)) : null;
}

const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
  WINDOWS ? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk') : null,
  process.platform === 'darwin' ? join(homedir(), 'Library', 'Android', 'sdk') : join(homedir(), 'Android', 'Sdk'),
  '/usr/lib/android-sdk'].find((folder) => folder && existsSync(folder)) ?? null;
const buildTools = sdk ? newest(join(sdk, 'build-tools')) : null;
const jdk = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin') : null;

/** A tool: where its variable says, else in the build-tools (or the JDK), else by name on the PATH. */
function tool(variable, names, folder = buildTools) {
  if (process.env[variable]) return process.env[variable];
  for (const name of names) {
    for (const ending of WINDOWS ? ['.exe', '.bat', ''] : ['']) {
      const path = folder ? join(folder, name + ending) : null;
      if (path && existsSync(path)) return path;
    }
  }
  return names.find((name) => here(name)) ?? null;
}

const jar = process.env.ANDROID_JAR
  ?? (sdk ? newest(join(sdk, 'platforms'), (p) => existsSync(join(p, 'android.jar'))) : null)?.concat(`${WINDOWS ? '\\' : '/'}android.jar`)
  ?? null;
const tools = {
  aapt2: tool('AAPT2', ['aapt2']),
  aapt: tool('AAPT', ['aapt']),
  javac: tool('JAVAC', ['javac'], jdk),
  dex: tool('D8', ['d8']) ?? tool('DX', ['dx', 'dalvik-exchange']),
  zipalign: tool('ZIPALIGN', ['zipalign']),
  apksigner: tool('APKSIGNER', ['apksigner']),
  keytool: tool('KEYTOOL', ['keytool'], jdk),
};
const missing = [
  !(jar && existsSync(jar)) && 'an android.jar (the Android SDK: a platform, API 23 or newer)',
  !(tools.aapt2 || tools.aapt) && 'aapt2 or aapt',
  !tools.javac && 'javac (a JDK)',
  !tools.dex && 'd8 or dx',
  !tools.zipalign && 'zipalign',
  !tools.apksigner && 'apksigner',
].filter(Boolean);

if (missing.length) {
  const made = existsSync(out) ? readFileSync(out) : null;
  const carried = made && unzipEntry(made, 'assets/index.html');
  const said = existsSync(inputsFile) ? readFileSync(inputsFile, 'utf8').split('\n')[0].trim() : '';
  if (made && carried && carried.equals(page) && said === fingerprint()) {
    console.log(`The Android SDK isn't on this computer: dist/${NAME}-${version}.apk, made elsewhere from these same files and carrying this page, is kept.`);
    process.exit(0);
  }
  console.error(`The Android SDK's tools aren't all on this computer (missing: ${missing.join(', ')}), and dist/${NAME}-${version}.apk can't be kept: `
    + (!made ? 'there is none.' : !carried || !carried.equals(page) ? 'it carries another page than dist/index.html.'
      : 'it was made from other files than these.')
    + ' Install Android Studio (or the SDK\'s command-line tools) and a JDK, or say where they are (ANDROID_HOME, JAVA_HOME).');
  process.exit(1);
}

/** Run one of the tools, its output shown; a failure stops the build. */
function run(path, args, options = {}) {
  try {
    call(path, args, { stdio: 'inherit', ...options });
  } catch (error) {
    console.error(`${path} ${args.slice(0, 2).join(' ')} ... didn't work${error.status != null ? ` (exit code ${error.status})` : ''}.`);
    process.exit(1);
  }
}

// -- The key it is signed with ---------------------------------------------------------------------------------------

const keyFile = process.env.POCKETGOD_ANDROID_KEY ?? join(root, '..', 'deps', 'android', 'pocket-god.keystore');
const keyInfo = join(dirname(keyFile), 'key.json');
if (!existsSync(keyFile)) {
  if (!tools.keytool) {
    console.error(`There is no key to sign the app with (${keyFile}), and no keytool (a JDK's) to make one.`);
    process.exit(1);
  }
  mkdirSync(dirname(keyFile), { recursive: true });
  const pass = randomBytes(18).toString('base64url');
  run(tools.keytool, ['-genkeypair', '-keystore', keyFile, '-storetype', 'PKCS12', '-alias', 'pocketgod', '-keyalg', 'RSA',
    '-keysize', '3072', '-validity', '36500', '-dname', 'CN=PocketGod', '-storepass:env', 'POCKETGOD_KEY_PASSWORD',
    '-keypass:env', 'POCKETGOD_KEY_PASSWORD'], { env: { ...process.env, POCKETGOD_KEY_PASSWORD: pass }, stdio: 'ignore' });
  writeFileSync(keyInfo, `${JSON.stringify({ alias: 'pocketgod', password: pass, made: new Date().toISOString().slice(0, 10), note: 'The key every PocketGod .apk is signed with: an update installs over the app only if it is signed with this same key. Keep it, and keep it out of the repository.' }, null, 2)}\n`);
  console.log(`A new key to sign the app with: ${keyFile} (keep it: builds signed with another key won't install over this one).`);
}
let key;
try {
  key = JSON.parse(readFileSync(keyInfo, 'utf8'));
} catch {
  console.error(`The key's password isn't in ${keyInfo}.`);
  process.exit(1);
}

// -- The app ---------------------------------------------------------------------------------------------------------

/** The date the files in an .apk carry (as aapt2 dates them): 1 January 1981. */
const DAY = (1 << 9) | (1 << 5) | 1;

/** A zip with one more file at its end (deflated), the files already in it left exactly as they are. */
function withFile(archive, name, data) {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = archive.readUInt16LE(end + 10);
  const directoryAt = archive.readUInt32LE(end + 16);
  const directory = archive.subarray(directoryAt, end);
  const packed = deflateRawSync(data, { level: 9 });
  const nameBytes = Buffer.from(name, 'utf8');
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(DAY, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt16LE(DAY, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt32LE(directoryAt, 42);
  const files = archive.subarray(0, directoryAt);
  const newDirectory = Buffer.concat([directory, central, nameBytes]);
  const record = Buffer.alloc(22);
  record.writeUInt32LE(0x06054b50, 0);
  record.writeUInt16LE(count + 1, 8);
  record.writeUInt16LE(count + 1, 10);
  record.writeUInt32LE(newDirectory.length, 12);
  record.writeUInt32LE(directoryAt + local.length + nameBytes.length + packed.length, 16);
  return Buffer.concat([files, local, nameBytes, packed, newDirectory, record]);
}

/**
 * (0.0.32) Android 12 and newer show a launch screen of their own before the app has drawn anything: res/values-v31 makes
 * it plain black, with no icon on it, as the iPhone's own is, by two attributes Android 12 (API 31) added. An older
 * platform's android.jar (Debian's SDK has Android 6's, which its aapt2 reads; Android 16's table is newer than that
 * aapt2 can read) hasn't them, so aapt2 is given them in a table of their own: the platform's (package android, 0x01),
 * public, with the numbers android.R.attr gives them since Android 12. The .apk's resources then come out as linked
 * against Android 12's. With a platform that has them (android.R.attr names them), nothing is added.
 */
const SPLASH = [['windowSplashScreenBackground', 'color', '0x0101062c'], ['windowSplashScreenAnimatedIcon', 'reference', '0x0101062d']];
function launchShim(folder) {
  let named = null;
  try { named = unzipEntry(readFileSync(jar), 'android/R$attr.class'); } catch { named = null; }
  if (named && named.includes(Buffer.from(SPLASH[0][0]))) return [];
  if (!tools.aapt2) { console.error(`${jar} is older than Android 12's, and only aapt2 can be given Android 12's launch screen beside it.`); process.exit(1); }
  const res = join(folder, 'res', 'values');
  mkdirSync(res, { recursive: true });
  writeFileSync(join(res, 'attrs.xml'), `<resources>\n${SPLASH.map(([name, format]) => `  <attr name="${name}" format="${format}" />`).join('\n')}\n</resources>\n`);
  writeFileSync(join(res, 'public.xml'), `<resources>\n${SPLASH.map(([name, , id]) => `  <public type="attr" name="${name}" id="${id}" />`).join('\n')}\n</resources>\n`);
  writeFileSync(join(folder, 'AndroidManifest.xml'), '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="android" />\n');
  const compiled = join(folder, 'res.zip');
  const table = join(folder, 'android-12-launch.apk');
  run(tools.aapt2, ['compile', '--dir', join(folder, 'res'), '-o', compiled]);
  run(tools.aapt2, ['link', '-o', table, '--manifest', join(folder, 'AndroidManifest.xml'), compiled]);
  return ['-I', table];
}

const work = mkdtempSync(join(tmpdir(), 'pocket-god-apk-'));
try {
  const assets = join(work, 'assets');
  mkdirSync(assets);
  writeFileSync(join(assets, 'index.html'), page);
  const base = join(work, 'base.apk');
  // The manifest, for the phone devices.json names: its API level, and what the page is told it was built for.
  const manifest = join(work, 'AndroidManifest.xml');
  const xml = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const told = [['pg.model', phone.model], ['pg.system', `Android ${phone.android}`], ['pg.tier', 'middle']]
    .map(([k, v]) => `    <meta-data android:name="${k}" android:value="${xml(v)}" />`).join('\n');
  let text = readFileSync(join(android, 'AndroidManifest.xml'), 'utf8');
  for (const [from, to] of [[/android:minSdkVersion="\d+"/, `android:minSdkVersion="${OLDEST}"`],
    [/android:targetSdkVersion="\d+"/, `android:targetSdkVersion="${Math.max(34, OLDEST)}"`],
    [/(<application\b[^>]*>)/, `$1\n${told}`]]) {
    if (!from.test(text)) { console.error(`android/AndroidManifest.xml has no ${from} to change.`); process.exit(1); }
    text = text.replace(from, to);
  }
  writeFileSync(manifest, text);
  const res = join(android, 'res');
  const numbers = ['--version-code', String(versionCode()), '--version-name', version];
  if (tools.aapt2) {
    // (aapt2 keeps resources.arsc uncompressed, as Android 11 and newer want it)
    const compiled = join(work, 'res.zip');
    run(tools.aapt2, ['compile', '--dir', res, '-o', compiled]);
    const shim = launchShim(join(work, 'android-12'));
    run(tools.aapt2, ['link', '-o', base, '-I', jar, ...shim, '--manifest', manifest, '-A', assets, ...numbers, compiled]);
  } else {
    launchShim(join(work, 'android-12'));          // (stops, with an older platform: aapt can't be given them)
    run(tools.aapt, ['package', '-f', '-M', manifest, '-S', res, '-A', assets, '-I', jar, '-F', base, '-0', 'arsc', ...numbers]);
  }

  // The classes, as Java 8's (what d8 and dx take), against Android's; the stubs only to build against.
  const stubs = join(work, 'stubs');
  const classes = join(work, 'classes');
  mkdirSync(stubs);
  mkdirSync(classes);
  const java = (folder) => under(folder).filter((name) => name.endsWith('.java')).map((name) => join(root, name));
  const javac = ['-source', '8', '-target', '8', '-encoding', 'UTF-8', '-Xlint:-options', '-bootclasspath', jar];
  run(tools.javac, [...javac, '-d', stubs, ...java(join(android, 'stubs'))]);
  run(tools.javac, [...javac, '-classpath', stubs, '-d', classes, ...java(join(android, 'java'))]);
  const dexed = join(work, 'dex');
  mkdirSync(dexed);
  // In one archive, not a name each: d8.bat is run through cmd, whose line holds 8,191 characters, and the app's
  // classes (each with its whole path) are more than that.
  const jarred = join(work, 'classes.jar');
  let packed = Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(18)]);          // (an empty zip)
  for (const name of under(classes)) {
    const path = join(root, name);
    packed = withFile(packed, relative(classes, path).split('\\').join('/'), readFileSync(path));
  }
  writeFileSync(jarred, packed);
  if (/d8(\.bat)?$/i.test(tools.dex)) run(tools.dex, ['--release', '--min-api', String(OLDEST), '--lib', jar, '--output', dexed, jarred]);
  else run(tools.dex, ['--dex', `--min-sdk-version=${Math.min(OLDEST, 26)}`, `--output=${join(dexed, 'classes.dex')}`, jarred]);

  const unaligned = join(work, 'unaligned.apk');
  writeFileSync(unaligned, withFile(readFileSync(base), 'classes.dex', readFileSync(join(dexed, 'classes.dex'))));
  const aligned = join(work, 'aligned.apk');
  run(tools.zipalign, ['-f', '-p', '4', unaligned, aligned]);
  const signed = join(work, 'signed.apk');
  run(tools.apksigner, ['sign', '--ks', keyFile, '--ks-key-alias', key.alias, '--ks-pass', 'env:POCKETGOD_KEY_PASSWORD',
    '--key-pass', 'env:POCKETGOD_KEY_PASSWORD', '--min-sdk-version', String(OLDEST), '--out', signed, aligned],
  { env: { ...process.env, POCKETGOD_KEY_PASSWORD: key.password } });
  run(tools.apksigner, ['verify', '--min-sdk-version', String(OLDEST), signed]);
  copyFileSync(signed, out);
} finally {
  rmSync(work, { recursive: true, force: true });
}
writeFileSync(inputsFile, `${fingerprint()}\nThe fingerprint of the files ${NAME} ${version}'s Android app was made from (scripts/build-apk.mjs).\n`);
console.log(`dist/${NAME}-${version}.apk  ${(statSync(out).size / 1024).toFixed(0)} kB: for ${phone.model}, Android ${phone.android} or newer, signed with the project's own key, for sideloading`);
