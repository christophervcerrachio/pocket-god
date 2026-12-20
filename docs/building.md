# Building from source

The apps are built here, for your own phones: the repository carries none ready-made. Name your phones in
`devices.json` (below), then build. Everything is built from this repository with Node.js 22 or newer (`npm` runs the
scripts; there is nothing to install with it). The results go to `dist/` (never committed: `.gitignore`).

| Command | What it makes | What it needs |
| --- | --- | --- |
| `npm run build` | `dist/index.html`: `src/index.html` with `src/guard.js`, `src/ring.js`, `src/style.css`, `src/palettes.js`, `src/launch.js`, `src/swatches.js`, `src/scene.js`, `src/app.js`, `src/apps.js` and `src/app-bridge.js` put inside it, and the version from `package.json`. One file, with nothing else to fetch: the page both apps carry, and the one PocketGod opens on the computer. First it checks the page against the phones in `devices.json` (`scripts/floor.mjs`) | Node.js |
| `npm run ipa` | `dist/PocketGod-<version>.ipa`: `ios/app.c` compiled and linked for the iOS in `devices.json` and newer, signed ad hoc with the entitlements TrollStore keeps (`ios/trollstore-build.entitlements`: the Wi-Fi's name and the networks around it, reading NFC tags, the light sensor, more memory), with the page and the icons, for TrollStore; still in its sandbox | LLVM 15 or newer: `clang` and `ld64.lld` on the PATH, or named by `CLANG` and `LD64`; and rcodesign (on the PATH, or named by `RCODESIGN`). No Mac, no Xcode, no Apple SDK: the app is built against declarations written by hand (`ios/system.h`, `ios/sdk/`) |
| `npm run apk` | `dist/PocketGod-<version>.apk`: the Android app (`android/`), for the Android version in `devices.json` and newer, signed | The Android SDK's build tools (aapt2 or aapt, d8 or dx, zipalign, apksigner), an `android.jar` (API 23 or newer) and a JDK, found as [android.md](android.md) says. No Android Studio, no Gradle |

Run `npm run build` first: the apps carry the page it makes.

## Your phones: devices.json

The iPhone's model and iOS version, the Android phone's model and Android version (and its WebView's Chrome version,
if known): each app installs on that version and newer, the iPhone app's code is built for its iOS, and the page may
use only what those browsers have (the build names anything newer, with its file and line). The oldest: iOS 16.0,
Android 10. Each app's fingerprint includes its phone, so a change makes the apps again where their tools are. Leave a
phone out and its app is built for the oldest. `devices.json`, beside `package.json`:

```json
{
  "iphone": { "model": "iPhone 12", "ios": "16.6.1" },
  "android": { "model": "Pixel 6", "android": "13", "webview": "" }
}
```

Settings › About in the app says what it was built for. If the app ever can't start on a phone, it says why instead
of showing a blank screen, and offers to open without its 3D scene.

## Installing them

- **iPhone**: open the `.ipa` in [TrollStore](https://github.com/opa334/TrollStore). It is signed with entitlements
  only TrollStore keeps (the Wi-Fi's name and the networks around it, NFC tags, the light sensor, more memory) and
  still runs in its sandbox, so a new version installs over the old one with your settings and chats kept.
- **Android**: copy the `.apk` to the phone and open it; Android asks once to let that app (Files, or the browser)
  install apps. A new version built with the same key (below) installs over the old one.

## Line ends and fingerprints

The page is built with LF line ends whatever the computer's git does, so it is the same file everywhere. Beside each
app, `<app>.inputs` holds the SHA-256 of what it was made from. Where the app's tools are missing, `npm run ipa` and
`npm run apk` keep an app made elsewhere (on another of your computers, say), but only when that fingerprint matches
and the app carries this very `dist/index.html`; otherwise they stop and say what differs.

## The Android app's key

Every `.apk` is signed with one key, so each new one installs over the last. The first build that finds none makes
one in `../deps/android/` (beside this repository's folder, never inside it), with its password in `key.json`. Keep
it: a new version built with another key installs only after the old one is uninstalled. `POCKETGOD_ANDROID_KEY`
names another.

## Running PocketGod on the computer

`python3 launch/serve.py` (Windows: `play.cmd`). Python's standard library only. For a test:
`POCKET_GOD_STATE` (its own folder), `POCKET_GOD_PHONE_PORT` (the door's port), and,
away from Windows, `POCKET_GOD_FENCE=stand-in` (the fence's stand-in: see [fence.md](fence.md)).
