/**
 * The app for an iPhone, as an .ipa to sideload: dist/PocketGod-<version>.ipa, beside the page it carries.
 *
 *   npm run build && npm run ipa
 *
 * The .ipa is unsigned (the linker's own ad hoc signature, with no entitlements), for an iPhone that installs unsigned
 * .ipa files (iOS 16.4 or newer), TrollStore among them, or for a tool that signs as it installs (Sideloadly, AltStore
 * and the like) with the Apple ID it's given. The same .ipa for each: the app runs in its sandbox, as an app from the
 * App Store does. (From 0.0.18 to 0.0.20 an iPhone with TrollStore had its app signed by rcodesign with TrollStore's
 * unsandboxing entitlements; without its sandbox the app read its settings from outside its container, and its page
 * stopped once it had loaded: 0.0.21 signs none in.) In it is a small iPhone app that
 * shows the page full screen (ios/app.c), the page itself, and the app's icon at the two sizes an iPhone shows it
 * (ios/AppIcon60x60 at 2x and 3x).
 *
 * The app is built by an open-source compiler and linker, LLVM's clang and ld64.lld (version 15 or newer: on the PATH,
 * or named by CLANG and LD64), against the few parts of iOS it uses, declared by hand (ios/system.h and the stubs in
 * ios/sdk). Apple's SDK is never needed, so it builds on Windows and Linux as well as on a Mac.
 *
 * Where LLVM isn't installed (a computer without it: the build there runs this step too), the .ipa made elsewhere is
 * kept, but only if it was made from these same files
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
    'scripts/build-ipa.mjs', 'scripts/ipa-files.mjs', 'scripts/devices.mjs',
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

/** The tools it is made with: LLVM's compiler and linker. */
const CLANG = process.env.CLANG ?? 'clang';
const LD64 = process.env.LD64 ?? 'ld64.lld';
const LLVM_HELP = 'Install LLVM 15 or newer (llvm.org), or say where it is with CLANG and LD64.';
/** What isn't here: [what, how to get it]. */
const missing = [!(here(CLANG) && here(LD64)) && ['LLVM\'s clang and ld64.lld', LLVM_HELP]].filter(Boolean);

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

/** Run one of the tools, saying which to install if it isn't there. */
function run(tool, args, help) {
  try {
    execFileSync(tool, args, { stdio: 'inherit' });
  } catch (error) {
    if (error.code === 'ENOENT') {
      console.error(`${tool} isn't installed, or isn't on the PATH. ${help}`);
      process.exit(1);
    }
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
  const stubs = ['libSystem', 'libobjc', 'UIKit', 'WebKit', 'CoreMotion', 'CoreLocation', 'UserNotifications'].map((name) => join(root, 'ios', 'sdk', `${name}.tbd`));
  // Signed for no one, and asking nothing (no entitlements): the phone's sideloading tool signs it again, or the phone
  // takes it as it is.
  run(LD64, ['-arch', 'arm64', '-platform_version', 'ios', OLDEST, OLDEST, '-dead_strip', '-adhoc_codesign', '-o', executable, object, ...stubs], LLVM_HELP);
  program = readFileSync(executable);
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
  // Its own folder in the Files app (On My iPhone > PocketGod: its Documents), which agents read, and its Downloads,
  // where they write (ios/app.c, ownFolder and ownDownloads).
  UIFileSharingEnabled: true,
  LSSupportsOpeningDocumentsInPlace: true,
  // It encrypts nothing of its own: it talks to your computer over HTTPS, as iOS does it.
  ITSAppUsesNonExemptEncryption: false,
  // A photo to send: taken, or picked from the library, only when you choose to.
  NSCameraUsageDescription: 'PocketGod uses the camera only when you take a photo: one to send to your computer, or one your agents ask you for.',
  NSPhotoLibraryUsageDescription: 'PocketGod opens your photos only when you pick one to send to your computer.',
  // What your agents may use on the phone once you let them (0.0.25: ios/app.c, "The phone itself"; Settings > Agents in the
  // app says which agent may use what): iOS asks you again, once, for each of these the first time one is used.
  NSMicrophoneUsageDescription: 'PocketGod uses the microphone only when you record something your agents ask you for.',
  NSLocationWhenInUseUsageDescription: 'PocketGod tells your agents where this phone is only when you let them, while PocketGod is open.',
  NSMotionUsageDescription: "PocketGod reads the phone's motion for its scene, and its air pressure for your agents when you let them.",
  NSLocalNetworkUsageDescription: 'PocketGod reaches devices on your network only for a web request one of your agents makes, when you let it.',
  // A web request your agents make from the phone may be to a plain http address (a device on your network, say).
  NSAppTransportSecurity: { NSAllowsArbitraryLoads: true },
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
  + 'unsigned, for sideloading or TrollStore');
