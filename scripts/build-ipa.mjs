/**
 * The app for an iPhone, as an .ipa to sideload: dist/PocketGod-<version>.ipa, beside the page it carries.
 *
 *   npm run build && npm run ipa
 *
 * The .ipa is unsigned, for an iPhone that installs unsigned .ipa files (iOS 16.4 or newer), or for a tool that signs
 * as it installs (Sideloadly, AltStore and the like) with the Apple ID it's given. For an iPhone that installs it with
 * TrollStore (devices.json's "trollstore", 0.0.18), its app is signed ad hoc with TrollStore's unsandboxing
 * entitlements (ios/trollstore.entitlements) by rcodesign (0.0.19: `rcodesign sign --entitlements-xml-file`, on the PATH
 * or named by RCODESIGN), which TrollStore keeps (kept for now: since 0.0.20 the app opens only its own folder, so
 * nothing needs them). In it is a small iPhone app that
 * shows the page full screen (ios/app.c), the page itself, and the app's icon at the two sizes an iPhone shows it
 * (ios/AppIcon60x60 at 2x and 3x).
 *
 * The app is built by an open-source compiler and linker, LLVM's clang and ld64.lld (version 15 or newer: on the PATH,
 * or named by CLANG and LD64), against the few parts of iOS it uses, declared by hand (ios/system.h and the stubs in
 * ios/sdk). Apple's SDK is never needed, so it builds on Windows and Linux as well as on a Mac.
 *
 * Where LLVM isn't installed, or rcodesign for TrollStore's .ipa (a computer without them: the build there runs this step
 * too), the .ipa made elsewhere is kept, but only if it was made from these same files
 * (dist/PocketGod-<version>.ipa.inputs, written beside it, holds their fingerprint) and carries this very page;
 * otherwise it stops and says what differs.
 *
 * Made as the author's earlier iPhone app is made, less what was that app's own and the Xcode route for App Store
 * Connect, which this app never goes to.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices } from './devices.mjs';
import { plist, unzipEntry, zip } from './ipa-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const NAME = 'PocketGod';
const BUNDLE = 'app.pocketgod.PocketGod';
/** What the app asks TrollStore for (TrollStore's README, "Unsandboxing"): unsandboxed, as a platform app, keeping its
 *  own data container (for 0.0.18's typed folder paths; kept for now, though since 0.0.20 nothing needs them). */
const ENTITLEMENTS = join(root, 'ios', 'trollstore.entitlements');
/** The iPhone it is built for (devices.json): it installs on that iOS and newer, and its code is built for it. */
let phone;
try {
  phone = devices(root).iphone;
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const OLDEST = phone.min;

let page;
try {
  page = readFileSync(join(root, 'dist', 'index.html'));
} catch {
  console.error('No dist/index.html to package: run npm run build first.');
  process.exit(1);
}

const out = join(root, 'dist', `${NAME}-${version}.ipa`);
const inputsFile = `${out}.inputs`;

/** The app's icon, at the two sizes an iPhone shows it. */
const ICONS = [2, 3].map((x) => `AppIcon60x60@${x}x.png`);

/** The fingerprint of what the app is made from (text files with their line ends made LF first), its version, and the
 *  iPhone it is built for. */
function fingerprint() {
  const hash = createHash('sha256').update(`version ${version}\n`).update(`iphone ${JSON.stringify(phone)}\n`);
  const files = ['ios/app.c', 'ios/system.h', ...ICONS.map((name) => `ios/${name}`),
    'scripts/build-ipa.mjs', 'scripts/ipa-files.mjs', 'scripts/devices.mjs', 'ios/trollstore.entitlements',
    ...readdirSync(join(root, 'ios', 'sdk')).sort().map((name) => `ios/sdk/${name}`)];
  for (const name of files) {
    let data = readFileSync(join(root, name));
    if (!name.endsWith('.png')) data = Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');
    hash.update(`${name}\n`).update(data);
  }
  return hash.digest('hex');
}

/** Whether a tool answers here. */
function here(tool) {
  try {
    execFileSync(tool, ['--version'], { stdio: 'ignore' });
    return true;
  } catch (error) {
    return error.code !== 'ENOENT';
  }
}

/** The tools it is made with: LLVM's compiler and linker, and for TrollStore's .ipa rcodesign, which signs it. */
const CLANG = process.env.CLANG ?? 'clang';
const LD64 = process.env.LD64 ?? 'ld64.lld';
const RCODESIGN = process.env.RCODESIGN ?? 'rcodesign';
const LLVM_HELP = 'Install LLVM 15 or newer (llvm.org), or say where it is with CLANG and LD64.';
const RCODESIGN_HELP = 'Install rcodesign (apple-codesign: github.com/indygreg/apple-platform-rs), or say where it is with RCODESIGN.';
/** What isn't here: [what, how to get it]. */
const missing = [!(here(CLANG) && here(LD64)) && ['LLVM\'s clang and ld64.lld', LLVM_HELP],
  phone.trollstore && !here(RCODESIGN) && ['rcodesign', RCODESIGN_HELP]].filter(Boolean);

if (missing.length) {
  const names = missing.map(([name]) => name);
  const what = `${names.join(' and ')} ${names.length > 1 || names[0].includes(' and ') ? 'aren\'t' : 'isn\'t'} on this computer`;
  const made = existsSync(out) ? readFileSync(out) : null;
  const carried = made && unzipEntry(made, `Payload/${NAME}.app/index.html`);
  const said = existsSync(inputsFile) ? readFileSync(inputsFile, 'utf8').split('\n')[0].trim() : '';
  if (made && carried && carried.equals(page) && said === fingerprint()) {
    console.log(`${what}: dist/${NAME}-${version}.ipa, made elsewhere from these same files and carrying this page, is kept.`);
    process.exit(0);
  }
  console.error(`${what}, and dist/${NAME}-${version}.ipa can't be kept: `
    + (!made ? 'there is none.' : !carried || !carried.equals(page) ? 'it carries another page than dist/index.html.'
      : 'it was made from other files than these, or for another iPhone (devices.json).')
    + ` ${missing.map(([, help]) => help).join(' ')}`);
  process.exit(1);
}

/** Run one of the tools, saying which to install if it isn't there. A quiet one (rcodesign, which tells each step)
 *  shows what it said only when it fails. */
function run(tool, args, help, quiet = false) {
  try {
    execFileSync(tool, args, { stdio: quiet ? 'pipe' : 'inherit' });
  } catch (error) {
    if (error.code === 'ENOENT') {
      console.error(`${tool} isn't installed, or isn't on the PATH. ${help}`);
      process.exit(1);
    }
    if (quiet) process.stderr.write(Buffer.concat([error.stdout ?? Buffer.alloc(0), error.stderr ?? Buffer.alloc(0)]));
    throw error;
  }
}

// -- The app --------------------------------------------------------------------------------------------------------

const work = mkdtempSync(join(tmpdir(), 'pocket-god-ipa-'));
const object = join(work, 'app.o');
const executable = join(work, NAME);
let program;
try {
  run(CLANG, ['-target', `arm64-apple-ios${OLDEST}`, '-O2', '-ffreestanding', '-nostdlibinc', '-fno-stack-protector', '-Wall', '-Wextra', '-Werror', '-c', join(root, 'ios', 'app.c'), '-o', object], LLVM_HELP);
  const stubs = ['libSystem', 'libobjc', 'UIKit', 'WebKit', 'CoreMotion'].map((name) => join(root, 'ios', 'sdk', `${name}.tbd`));
  // Signed for no one: the phone's sideloading tool signs it again, or the phone takes it unsigned.
  run(LD64, ['-arch', 'arm64', '-platform_version', 'ios', OLDEST, OLDEST, '-dead_strip', '-adhoc_codesign', '-o', executable, object, ...stubs], LLVM_HELP);
  // For TrollStore (devices.json): signed again, ad hoc, with its entitlements (as an XML plist and as DER, as iOS 15
  // and newer read them), unsandboxed (kept for now: since 0.0.20 the app opens only its own folder).
  const signed = join(work, `${NAME}.signed`);
  if (phone.trollstore) run(RCODESIGN, ['sign', '--binary-identifier', BUNDLE, '--entitlements-xml-file', ENTITLEMENTS, executable, signed], RCODESIGN_HELP, true);
  program = readFileSync(phone.trollstore ? signed : executable);
} finally {
  rmSync(work, { recursive: true, force: true });
}

// -- What the phone is told of it -----------------------------------------------------------------------------------

const info = plist({
  CFBundleDevelopmentRegion: 'en',
  CFBundleDisplayName: 'PocketGod',
  CFBundleExecutable: NAME,
  CFBundleIdentifier: BUNDLE,
  CFBundleInfoDictionaryVersion: '6.0',
  CFBundleName: NAME,
  CFBundlePackageType: 'APPL',
  CFBundleShortVersionString: version,
  CFBundleVersion: version,
  CFBundleSupportedPlatforms: ['iPhoneOS'],
  CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconFiles: ['AppIcon60x60'] } },
  DTPlatformName: 'iphoneos',
  LSRequiresIPhoneOS: true,
  MinimumOSVersion: OLDEST,
  // An iPhone (an iPad runs it as one).
  UIDeviceFamily: [1],
  // What it was built for (devices.json), told to the page before it runs (ios/app.c): the iPhone, its iOS, and how
  // hard its chip is (the 3D scene starts smaller on an older one).
  PGModel: phone.model,
  PGSystem: `iOS ${phone.ios}`,
  PGTier: phone.tier,
  UIRequiredDeviceCapabilities: ['arm64'],
  UISupportedInterfaceOrientations: ['UIInterfaceOrientationPortrait'],
  // A launch screen of the system's own, light or dark as the phone is: without one, the app would be shown at an old
  // phone's size. The status bar follows the phone too.
  UILaunchScreen: {},
  UIStatusBarStyle: 'UIStatusBarStyleDefault',
  UIViewControllerBasedStatusBarAppearance: false,
  UIApplicationSceneManifest: {
    UIApplicationSupportsMultipleScenes: false,
    UISceneConfigurations: { UIWindowSceneSessionRoleApplication: [{ UISceneConfigurationName: 'Default', UISceneDelegateClassName: 'PGSceneDelegate' }] },
  },
  // Its pairing links (pocketgod://pair?a=<computer>&c=<code>): the code PocketGod's window on the computer shows,
  // scanned with the phone's own camera, opens the app with it (ios/app.c, takeLink).
  CFBundleURLTypes: [{ CFBundleURLName: `${BUNDLE}.pair`, CFBundleURLSchemes: ['pocketgod'] }],
  // Its own folder in the Files app (On My iPhone > PocketGod: its Documents), where agents write when no other
  // Downloads was chosen (ios/app.c, ownDownloads).
  UIFileSharingEnabled: true,
  LSSupportsOpeningDocumentsInPlace: true,
  // It encrypts nothing of its own: it talks to your computer over HTTPS, as iOS does it.
  ITSAppUsesNonExemptEncryption: false,
  // A photo to send: taken, or picked from the library, only when you choose to.
  NSCameraUsageDescription: 'PocketGod uses the camera only when you take a photo to send to your computer.',
  NSPhotoLibraryUsageDescription: 'PocketGod opens your photos only when you pick one to send to your computer.',
});

/** What it does that Apple asks the reason for (nothing), and what leaves the phone: your messages, to your own computer only. */
const privacy = plist({
  NSPrivacyTracking: false,
  NSPrivacyTrackingDomains: [],
  NSPrivacyCollectedDataTypes: [],
  NSPrivacyAccessedAPITypes: [],
});

// -- The .ipa: a zip, the app in its Payload folder -----------------------------------------------------------------

const app = `Payload/${NAME}.app/`;
const files = [
  { name: `${app}${NAME}`, data: program, mode: 0o100755 },
  { name: `${app}Info.plist`, data: Buffer.from(info, 'utf8'), mode: 0o100644 },
  { name: `${app}index.html`, data: page, mode: 0o100644 },
  { name: `${app}PrivacyInfo.xcprivacy`, data: Buffer.from(privacy, 'utf8'), mode: 0o100644 },
  ...ICONS.map((name) => ({ name: `${app}${name}`, data: readFileSync(join(root, 'ios', name)), mode: 0o100644 })),
];
writeFileSync(out, zip([{ name: 'Payload/' }, { name: app }, ...files]));
writeFileSync(inputsFile, `${fingerprint()}\nThe fingerprint of the files ${NAME} ${version}'s app was made from (scripts/build-ipa.mjs).\n`);
console.log(`dist/${NAME}-${version}.ipa  ${(statSync(out).size / 1024).toFixed(0)} kB: for ${phone.model}, iOS ${OLDEST} or newer, `
  + (phone.trollstore ? 'for TrollStore (signed with its entitlements)' : 'unsigned, for sideloading'));
