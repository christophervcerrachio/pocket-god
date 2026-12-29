# The Android app

PocketGod on an Android phone (Android 10 or newer), as the iPhone app is on an iPhone: the same page, full screen, in
a web view. Every build has one beside the iPhone's: `dist/PocketGod-<version>.apk`, to sideload. Its code is
`android/` (Java, no libraries but Android's own); it is built by `scripts/build-apk.mjs`
(`npm run apk`).

## What it does

| | The iPhone app (`ios/app.c`) | The Android app (`android/java/app/pocketgod/`) |
| --- | --- | --- |
| The page | Opened from inside the app as if from `https://<computer>/index.html` | The same: `https://<computer>/index.html` is answered from the app (`shouldInterceptRequest`), everything else goes to the computer |
| Before an address is known | `https://pocketgod.invalid/index.html`, where the page asks for one | The same |
| The page's messages | `window.webkit.messageHandlers.pocketgod.postMessage(m)` | `window.PocketGodAndroid.post(text)`: an address as it is, anything else as JSON; taken only from the page itself |
| The phone's motion | CoreMotion, at each frame: `pgMotion(...)`; with the resting world (`{saving}`, 0.0.24; Power saving's switch until 0.0.31), only as the phone moves, and at rest while it is still (the display link paused, CoreMotion read ten times a second by a timer) | The gyroscope and gravity sensors, at each frame (`Choreographer`): the same `pgMotion(...)`, gravity's sign turned to the iPhone's, no attitude (0, 0, 0, 1); with Power saving on, the same rest (`PocketGod.Still`: no frame callback, the sensors read ten times a second, a reading that moved waking it) |
| Taps back | UIKit's feedback generators | `performHapticFeedback`: Android's nearest to each (a tick for light and select, confirm and reject on Android 11 and newer) |
| The screen's edges | `env(safe-area-inset-*)` | The page is laid out under the bars, and told the room they take (`--safe-t`, `--safe-b`, `--safe-l`, `--safe-r` on its root, set before it is first drawn and whenever they change); while the keyboard is up, the page ends at its top. `--keys` (0.0.18): the bottom bar's height when it holds buttons (Back, Home, Recents: Android 10's tappable insets, `getTappableElementInsets`, asked by name; 0 with gestures and while typing), over which the page draws a frosted strip |
| The keyboard | It covers the page's foot (the visual viewport shrinks, the page doesn't): the page lifts its sheets by as much (`--kb`, 0.0.18) | The page ends at its top (above), so nothing is under it |
| Pairing links (0.0.18) | `pocketgod://pair?a=<computer>&c=<code>` (`CFBundleURLTypes`): the scene's `openURLContexts`, or the `URLContexts` it was opened with. The address kept, the page opened there and, once it has started, given the code: `pgPair(code)` | The same link (an intent filter for `pocketgod://pair`, the activity one task: `singleTask`, `onNewIntent`): the address kept, the page opened there with `window.PG_PAIR` set before it runs |
| This phone's Tailscale (0.0.18) | `{net: true}`: whether a tunnel (`utun`) has one of Tailscale's addresses (100.64.0.0/10, fd7a:115c:a1e0::/48), from `getifaddrs`; answered `pgNet({tailscale})` | The same, a `tun` interface's addresses (`NetworkInterface`): no permission asked |
| Light and dark | Dark always (0.0.14): its window held dark; since 0.0.32 the whole app (`UIUserInterfaceStyle` `Dark`), so its own launch screen is black in light mode too | Dark always (0.0.14): the app's theme is dark (`values/styles.xml`), its bars' words light; the page is dark in either mode |
| Before the page (0.0.32) | The system's launch screen, black, then the window's black: the page's launch picture starts from black (`app.md`) | The window's background black (`android:windowBackground`); on Android 12 and newer the phone's own launch screen black, with no icon on it (`values-v31`, `values-night-v31`: `windowSplashScreenBackground`, `windowSplashScreenAnimatedIcon`) |
| Files for a message (the paperclip) | iOS's own menu | Android's picker (`ACTION_GET_CONTENT`), one file or several |
| This phone's files | `phone-files.md`: On My iPhone › PocketGod (its Documents) | `phone-files.md`: PocketGod's own folder (`files/PocketGod`), a place called PocketGod in Android's Files app and file picker (`Folder.java`, a `DocumentsProvider` in the manifest, `MANAGE_DOCUMENTS`); agents write only in its Downloads, text or (0.0.24) a file of any kind sent in parts (`put`, `Files.putPart`) |
| The phone itself (0.0.25) | `phone-files.md`, "On an iPhone": CoreLocation, CoreMotion's altimeter, UIDevice, NSURLSession, UserNotifications, the share list (`UIActivityViewController`) | `Phone.java`: `LocationManager`, `SensorManager`, `BatteryManager`, `HttpURLConnection` (plain http allowed: `usesCleartextTraffic`), notifications in a channel of its own and by an alarm for later (`Phone.Reminder`, a receiver), `ACTION_VIEW` (a file from PocketGod's place, through Android's list of apps) |
| Its network, Bluetooth, NFC, steps (0.0.26) | `getifaddrs`, SystemConfiguration's `CNCopyCurrentNetworkInfo`, CoreTelephony, CoreBluetooth, CoreNFC, CMPedometer and CMMotionActivityManager, each framework loaded when first asked for | `NetworkInterface`, `ConnectivityManager` (the connection in use, its DNS), `WifiManager` (the Wi-Fi it is on, and a look around: the networks near it, which an iPhone never lists), `TelephonyManager`, `BluetoothLeScanner`, `NfcAdapter.enableReaderMode` (a note on the screen says to hold the tag), the step counter (`Sensor.TYPE_STEP_COUNTER`: since the phone started), `ActivityManager.MemoryInfo` (`phone-files.md`, "On Android") |
| Which app talks to which server (0.0.36) | NetworkStatistics, iOS's own list of every connection, opened by TrollStore's entitlement `com.apple.private.network.statistics`: each app's connections (`phone-files.md`, "On an iPhone") | A VPN that stays on the phone (`Lookups.java`, a `VpnService` in the manifest, bound with `BIND_VPN_SERVICE`) routing its own DNS address alone, so each app's name lookups pass through PocketGod (to the network's own DNS server, as they were) with the app that made them (`getConnectionOwnerUid`, asked by name: Android 10's own); Android asks once (`VpnService.prepare`), and while another VPN (Tailscale) is on it waits, saying so. `QUERY_ALL_PACKAGES` names the apps (`phone-files.md`, "On Android") |
| The camera and the microphone (0.0.25) | The page's own (`getUserMedia`), granted to its own address alone (`requestMediaCapturePermissionFor...`); played in place | The same: `WebChromeClient.onPermissionRequest` grants them to the page's own address alone, after Android's question (`requestPermissions`, `onRequestPermissionsResult`); anything else, or another address, refused |
| Android's questions (0.0.25) | Info.plist's words, asked by iOS the first time (`build.md`) | The manifest's permissions (fine and coarse location, camera, microphone and `MODIFY_AUDIO_SETTINGS`, `POST_NOTIFICATIONS`, `REQUEST_INSTALL_PACKAGES` for an .apk opened from it; camera, microphone and GPS not required of the phone), each asked the first time it is used: a no answers its agent that it was turned down on the phone. Since 0.0.26 also `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE` and `NFC` (nothing asked), `BLUETOOTH` and `BLUETOOTH_ADMIN` up to Android 11 (`maxSdkVersion` 30), `BLUETOOTH_SCAN` (Android 12 and newer: "Nearby devices", asked with Location) and `ACTIVITY_RECOGNITION` ("Physical activity", asked for steps); Wi-Fi, Bluetooth LE, NFC and the step counter not required of the phone. `BLUETOOTH_SCAN` has no `neverForLocation`: Android 6's resource table, which the cloud's build links against, can't read that attribute, so a scan asks for Location as Android 10 and 11 always did, and hears every device (with it, Android leaves some beacons out). Since 0.0.27 `largeHeap` and the `StepsAtMidnight` receiver; since 0.0.28 `READ_LOGS` for the phone's crash reports, which Android grants only from a computer (`adb shell pm grant app.pocketgod android.permission.READ_LOGS`: "Crash reports: a computer's step, once", below) |
| Links in answers | Safari | The phone's browser |
| Back | The edge swipe: a screen back; over an app's view too (0.0.31: an edge-swipe recognizer on it asks the page's `pgBack`) | (0.0.31) The page's own first (`pgBack`: a sheet put away, else a screen back); on the first screen with no sheet, the app goes to the background, still open. Before, it went to the background from every screen. While an app's view in its own process has the keys, its Back comes the same way (`AppHost.Keys`) |
| The apps PocketGod houses (0.0.30) | Each in a web view with a process of its own (`WKProcessPool`), at `pgapp://<id>/` | (0.0.31) On Android 13 and newer each in a process of its own too (`AppHost.java`, `:app0` .. `:app11`), drawn into PocketGod's window (`SurfaceControlViewHost`, `SurfaceView`); below 13 in PocketGod's process, where a crash of one takes the page with it (`apps.md`, "Its own process") |
| An app's pickers (0.0.31) | PocketGod's own (`apps.md`) | The same: PocketGod's own, as Android's can't open for a view in a process of its own |
| An app under PocketGod's sheets (0.0.33) | Its view put under the page's web view, the web view clear behind the page, which leaves a hole where the app is: the app in sight behind the sheet, dimmed by its shade (`apps.md`, `under`) | The same: an app in PocketGod's process between the page and the other apps' views (`setZ(0.5f)`); one in its own process has its surface put behind PocketGod's window (`setZOrderOnTop(false)`, kept visible), seen through the page's hole as a video is, and back on top when shown (`setZOrderOnTop(true)`: Android 11 and newer move it while it is shown, for an app that targets them, as this one does); the page keeps the touches and the keys |
| An app while PocketGod's screens slide (0.0.37) | Its picture in its place, sliding with its screen: WKWebView's snapshot (`takeSnapshotWithConfiguration:`), a JPEG at two-thirds of its sharpness (`apps.md`) | The same: the view drawn into a picture (`Apps.snapped`); in its own process by `AppHost` (`SNAP`, answered `SNAPPED` with the picture's bytes) |
| An app's start, step by step (0.0.38) | `pgAppEvent` `step` as its view is made (`appLoad`), its page served (`appTask`: with PocketGod's script in it or without), begun (`didCommitNavigation`) and loaded (`didFinishNavigation`); PocketGod's part also a user script at each of its pages' start (`apps.md`, Its start) | The same steps in the same words: in PocketGod's process from `Apps.Local` (its `Client`: `served` through `Told`, `onPageStarted`, `onPageFinished`); in its own process from `AppHost` (`EVENT` with kind `step`), made once it is `SHOWN` |
| A cold start (0.0.38) | The page told `window.PG_COLD` before it runs: true for the first page since the app started, unless iOS kept its scene in the app switcher (`stateRestorationActivityForScene`, `NSUserActivityTypes`); false for a page opened again (a pairing code, its process ended) | The same: true for the first page an activity serves when Android made it new (`onCreate` with no saved state); false when Android gave it back its state (the app ended in the background, opened from the recents screen), and for a page opened again (`PocketGod.coldPage`) |
| A start that stalls (0.0.39) | Watched 4 s after each way (`appStall`): a start whose page is neither served nor begun (`appTask`, `didCommitNavigation`) has its view's state (`isLoading`, `estimatedProgress`, its URL, `_webProcessIdentifier`) and WebKit's own lines of the last 6 s (`OSLogStore`, scope current process) put in its log, and is tried again: in the pool of PocketGod's page, then with its page given directly (`loadData:...baseURL:` `pgapp://<id>/<entry>`); `allowed` and `asking` steps from `decidePolicyForNavigationAction` and `didStartProvisionalNavigation` (`apps.md`) | The same watch (`Apps.watch`, `stall`): its state and process, and the WebView's own lines of that process (`logcat -d --pid`, on a thread of its own), then the next way: from its own process to PocketGod's for that start alone (`Remote.again`: `instead(why, false)`), then its page given directly (`Local.again`: `loadDataWithBaseURL`); Android 12 and older start in PocketGod's process, so they have two ways |
| An install's id (0.0.39) | Made by the page the first time it starts and kept in its storage (`pg.install`), sent with each ask for work (`/phone/next?install=`): the computer puts its default plugins on a new install (`apps.md`) | The same: the page is the same |
| An app's address (0.0.40) | `pgapp://<id>/` and its entry, the entry alone percent-encoded (0.0.30 to 0.0.39 encoded the whole address, its colon too, and the page never loaded); its scheme and host checked before its view opens it, a wrong one failing the start at once; its own page turned away before its start is under way fails it too (`appDecide`) | `https://<id>.app.pocketgod.invalid/` and its entry, the path alone encoded (`Apps.address`, as since 0.0.30); its scheme and host checked the same way before its view is made (`Apps.load`) |
| Away | Nothing read; the page waits | The same: sensors off, the page's timers paused |
| Its page stopped by the phone | Opened again | A new web view, the page opened again |

The page itself is the one the iPhone app carries (`assets/index.html` in the .apk), so everything in `app.md` holds.

## Installing it (sideloading)

1. Copy `PocketGod-<version>.apk` from the build's `dist` folder to the phone (a cable, a cloud drive, or the phone's
   own browser from a page on your tailnet).
2. Open it on the phone. Android asks once to let the app that opened it (Files, the browser) install apps: allow it.
3. Install. The app is PocketGod, with the ring for its icon (it follows the phone's themed icons on Android 13 and
   newer).
4. Open it: type your computer's address (`your-computer.your-tailnet.ts.net`), then the phone key (`README.md`,
   "Connect your phone"). Tailscale must be on, on the phone.

A new version installs over the last one (its settings and chats kept) because every build is signed with the same
key. One signed with another key won't install over it: Android says it conflicts; the old one must be uninstalled
first (its settings go with it).

## Crash reports: a computer's step, once

Android lets an app read other apps' crash reports only once a computer has allowed it (`READ_LOGS`). This is the one
thing the two phones do differently: the iPhone app reads iOS's crash folder with nothing to set up. Once, with the
phone plugged into a computer by USB:

1. On the phone: **Settings > About phone**, tap **Build number** seven times, then turn on **Settings > System >
   Developer options > USB debugging**.
2. On the computer, install [Android's platform tools](https://developer.android.com/tools/releases/platform-tools)
   (`adb`), then run:

   ```
   adb devices
   adb shell pm grant app.pocketgod android.permission.READ_LOGS
   ```

   The phone asks once to allow the computer: allow it. Then open PocketGod again.
3. USB debugging can go off again; the permission stays until PocketGod is uninstalled.

Until then, `phone_crashes` and `crashes` in the terminal say this step is missing.

## How it is built

`npm run apk` (after `npm run build`), with the Android SDK's own tools, nothing else:

1. `aapt2` (or `aapt`): the manifest, the theme and the icons (`android/AndroidManifest.xml`, `android/res/`), and the
   page as `assets/index.html`, into an .apk; `resources.arsc` stored uncompressed, as Android 11 and newer need.
   (0.0.32) The theme for Android 12 and newer names two of Android 12's attributes (its launch screen's background and
   icon). Linked against an older platform's `android.jar`, which hasn't them (the cloud's stand-in has Android 6's:
   Debian's `aapt2` can't read Android 16's table), `aapt2` is given them in a table of their own, made by `aapt2` at the
   build as the platform's (package `android`) and public, with the numbers `android.R.attr` gives them since Android
   12 (`0x0101062c`, `0x0101062d`): `launchShim` in `scripts/build-apk.mjs`. The .apk's resources come out as linked
   against Android 12's. With a platform that has them (android-36 on this PC), nothing is added; `aapt` alone can't
   be given them, and stops with an older platform.
2. `javac` (a JDK): `android/java/` against an `android.jar` (Android 6 or newer: the app asks nothing newer of it at
   build time; what newer phones add, it reaches by its number or by name), as Java 8 classes. `android/stubs/`
   holds classes only to build against (`RenderProcessGoneDetail`), never put in the app.
3. `d8` (or `dx`): the classes, in one archive (`classes.jar`: a name each is too long a line for Windows), into
   `classes.dex`, added to the .apk.
4. `zipalign`, then `apksigner`: signed (v1 and v3) with the project's key, and verified.

The version: `versionName` from `package.json`, `versionCode` from it as `a*10000 + b*100 + c` (0.0.7 is 7), so each
build is higher than the last. The phone: `devices.json` (`build.md`, "The phones"): `minSdkVersion` is the API level
of the Android version it names (10, 29, at the oldest: writing to Downloads needs no permission from there); it is
made for Android 14 (`targetSdkVersion` 34, or the named version's if newer). The manifest is written for the build
with those numbers and three `<meta-data>`: `pg.model`, `pg.system` and `pg.tier`; the app reads them and gives the
page `window.PG_DEVICE` in a script put just after `<meta charset>`, before the page's own (`told()`, `pageNow()`).

**The key**: `../deps/android/pocket-god.keystore`, beside the repository's folder, its password in `key.json` next
to it (outside the repository, so never committed; `POCKETGOD_ANDROID_KEY` names another place). Made by the first
build that finds none (RSA 3072, 100 years). Keep it: builds signed with another key won't install over the app.

**Where the tools are found**: where `ANDROID_JAR`, `AAPT2`, `AAPT`, `D8`, `DX`, `ZIPALIGN`, `APKSIGNER`, `JAVAC`
or `KEYTOOL` say; else in the Android SDK (`ANDROID_HOME`, `ANDROID_SDK_ROOT`, or where Android Studio puts it:
`%LOCALAPPDATA%\Android\Sdk` on Windows), its newest build-tools and platform; else on the PATH (`JAVA_HOME` for the
JDK's).

**Without them** (a computer with no Android SDK): `npm run apk` keeps the .apk made elsewhere when it was made
from these same files (`dist/PocketGod-<version>.apk.inputs` holds their fingerprint: `android/`, the two scripts,
the version) and carries this very `dist/index.html`; otherwise it stops and says what differs. So a change to the
page needs the .apk made again where the tools are.
