# The app

One page (`src/index.html`, `style.css`, `palettes.js`, `launch.js`, `swatches.js`, `scene.js`, `app.js`; plain
JavaScript, no libraries), built into
one file (`dist/index.html`) that the iPhone app and the Android app (`android.md`) carry and open as if from
the computer's address. Everything it asks for goes to that address: PocketGod's door at `/pocket-god`
(`pc-side.md`), or an endpoint added on the phone. The look: `design.md`.

## The iPhone app (the shell)

`ios/app.c`, in C against the Objective-C runtime: a full-screen WebKit view of the page.

- First open: no address yet, so the page opens as `https://pocketgod.invalid/index.html` and asks for one (step 1,
  the computer's Tailscale address, like `computer.tailnet.ts.net`). It hands the address to the app
  (`window.webkit.messageHandlers.pocketgod`), which keeps it (the phone's settings for the app, `address`) and
  opens the page again as if from there. There, with no phone key yet, the page looks for PocketGod (step 1 ticked
  "Found PocketGod", or what is wrong: out of reach, not running, not shared at `/pocket-god`, with Try again and
  Change address) and asks for its phone key (step 2, checked as soon as its 16th letter is typed, or pasted; a wrong
  one shakes). Connected, the chats come up. Settings changes the address the same way. Above the two steps (0.0.18),
  "Scan the code on the computer": the QR code PocketGod's window shows does both at once (Pairing links, below).
- Motion: the app reads the phone's motion itself (CoreMotion: its attitude, gravity, and the gyroscope's rate) from
  the moment it shows, and gives it to the page at every frame the screen draws (CADisplayLink), as
  `pgMotion(x, y, z, w, gx, gy, gz, rx, ry, rz, start)`: the attitude as a quaternion, gravity in the phone's axes,
  the rate of turn about its axes (radians a second), and how many times reading has begun. Nothing is asked of you
  (iOS asks nothing for this), and the ring answers your first turn. Not read while the app is away. With Power
  saving on (the page tells the app its switch: `postMessage({saving: true | false})`, as it starts and at each
  change; 0.0.24), a reading goes to the page only once gravity has moved by 0.01 (about half a degree) from the last
  one it got, and once none has gone for a second the app rests: the display link paused, CoreMotion read ten times a
  second by a timer, until the phone moves (or it goes away, or motion is turned off in the start log).
- Taps back (haptics): the page asks with `postMessage({haptic: "<kind>"})`: light, medium, heavy, soft, rigid,
  select, success, warning, error (`UIImpactFeedbackGenerator`, `UISelectionFeedbackGenerator`,
  `UINotificationFeedbackGenerator`).
- The page goes only to that address: a link elsewhere opens in Safari.
- Motion read by the page itself (Safari's way) is granted to the page from that address only; the camera and photos
  are asked for by iOS when a photo is first added.
- Every address has its own storage: after a change of address, the phone key and the chats kept on the phone
  are asked for or started afresh.
- This phone's files (0.0.6): the page asks `postMessage({files: {id, op, ...}})` and the app answers
  `pgFiles(id, answer)`: since 0.0.20, PocketGod's own folder (its Documents, On My iPhone › PocketGod), read in
  full, and its Downloads, the one place agents write (`phone-files.md`). Since 0.0.25 the same way: the shell's
  operations on them (`stat`, `get`, `mkdir`, `move`, `copy`, `trash`, `append`: `phone-shell.md`), and the phone
  itself (`locate`, `sense`, `fetch`, `notify`, `open`; since 0.0.26 `network`, `bluetooth`, `nfc`, and steps and
  memory in `sense`: `phone-files.md`, "The phone itself"). CoreBluetooth, CoreNFC, CoreTelephony and
  SystemConfiguration are loaded the first time they are asked for (`dlopen`), never linked, so the app starts as
  before and on a phone without one of them.
- The camera and the microphone (0.0.25): granted to the page from that address only (`webView:requestMediaCapture
  PermissionForOrigin:...`), after iOS's own question the first time (Info.plist's words, `build.md`); the camera's
  picture plays in the page (`allowsInlineMediaPlayback`).
- In its sandbox, however it is installed (0.0.21): the app asks for no entitlements (`build.md`), so its settings
  (`address`, `safe`) and its folder are its own on every iPhone. Since 0.0.26 there are two .ipa files: that one,
  and `PocketGod-<version>-TrollStore.ipa`, the same app signed with three entitlements only TrollStore can give it,
  and still in its sandbox (TrollStore's build, below).
- What it was built for (0.0.7): before the page runs, the app gives it `window.PG_DEVICE` = {model, system, tier},
  from its `Info.plist` (`PGModel`, `PGSystem`, `PGTier`: `devices.json`, at the build; `build.md`).
- The start, watched (0.0.7). The page posts `{started: true}` once it has started (`guard.js`: app.js done, then two
  frames drawn), or `{failed: true}` when it shows its own notice. Opened, and in front, the app waits 10 seconds for
  either; with neither, or when the page's web process stops before it started, it opens the page again in a fresh
  web view (a new process) without its 3D scene (`window.PG_SAFE = "no-scene"`), kept so for this version of the app
  (the phone's settings for the app, `safe`: the version). Should even that not start, the app's own notice says so;
  a tap tries again. Stopped after it had started (as the phone may stop it while the app is away): opened again at
  once; stopped again within a minute, without its 3D scene. The page asks `{safe: false}` to turn the scene back on
  (Settings) and `{safe: true}` to turn it off (its notice).
- Pairing links (0.0.18): `pocketgod://pair?a=<computer>&c=<code>`, the QR code PocketGod's window and its setup show,
  opened by the phone's own camera (the app's `CFBundleURLTypes`). The scene's `openURLContexts` while the app runs,
  or the `URLContexts` it was opened with: the address kept (as if typed), the page opened there and, once it has
  started, given the code (`pgPair(code)`), which it trades at the door's `/pair` for the phone key (What goes on at
  first, below). A code is 6 to 32 of a-z, 0-9 and `-`; anything else is let be.
- This phone's Tailscale (0.0.18): asked `postMessage({net: true})` when the computer can't be reached, the app looks
  for a tunnel (`utun`, up) with one of Tailscale's addresses (IPv4 100.64.0.0/10, IPv6 fd7a:115c:a1e0::/48) with
  `getifaddrs`, and answers `pgNet({tailscale: true | false})`. A cellular network's shared 100.64 addresses are on
  its own interface, never a tunnel.

## In 0.0.14

- **The scene** (`design.md`, "The scene"): every palette is a world of its own (its sky, floor, ring, heart and
  particles), ray-traced by `scene.js` into a picture of its own, only when something in it changes, then put on the
  screen with its particles over it at the screen's own pixels. The ring is found exactly (no longer stepped toward),
  with four rays a pixel at its edges when it rests and on a phone that keeps up while it moves. Crimson takes
  Patina's place (a phone that kept Patina gets Crimson).
- **The tilt** has weight: a few degrees do nothing, a larger tilt starts the ring gently, it takes a new hold in about
  a fifth of a second, and level again it coasts to a stop (`TILT` in app.js).
- **Always night, always dark**: the page's dark colours in either phone mode (`color-scheme: dark`); the iPhone app
  holds its window dark (`overrideUserInterfaceStyle`, dark, on its window: the status bar's words stay light), and
  the Android app's theme is dark (`android.md`).
- **The fence's sheet**, reworked (`fence.md`, "The phone's view"): its status first, then the one folder agents can
  change, by name, with its full path to copy (and how many more paths outside it the agents' settings let them
  change); the tries in five groups, each a row that opens on a tap (a group with a try that got through comes open);
  what runs inside, as a row of names; what it can't do, as sentences.
- **Settings**: the phone key shows as dots until the field is touched; Save key appears only once a new key is typed.
  During setup each step's status is a word or two (Looking, Found, Not running, Not found, 16 letters and digits), so
  it fits beside the step's name; what to do is said under it.
- **Colors**: each palette by its world's own picture (drawn by the scene itself: `swatches.js`).
- The glass's sheen moves at most eight times a second, and only by 3% or more: each move repaints every pane.
- A shader that doesn't build is named so in the start log ("a shader wouldn't build on this phone: ...").
- Agents on the computer that have nothing where the phone asks (404) are to be checked in PocketGod's settings on the
  computer: they have no address in the phone's Settings, which only endpoints added on the phone have.
- Agents that bring their own Python start inside the fence (`fence.md`, "What agents need beyond the work folder").

## In 0.0.13

- **The fence's sheet** says what the fence is now: every agent's work at low trust, reading as you do, every change
  outside the work folder refused (making, writing, deleting, renaming). Under "What it can't do", the limits the
  computer says without failing (folders it can't list or read, that it could end a program of yours), and when
  another app's sandbox entry is why it can't list, what to type in PocketGod's window (`fence list`). While an
  administrator is needed, the reason and `fence-admin.cmd` to copy; the loopback command is gone (`fence.md`).
- The iPhone app and the Android app are unchanged but for the version.

## In 0.0.12

The page and the apps are unchanged but for the version: 0.0.12 is PocketGod's on the computer (`fence.md`: the keys'
own permissions, Python's private folders inside).

## In 0.0.11

The page and the apps are unchanged but for the version: 0.0.11 is PocketGod's on the computer (`fence.md`, How its
programs are started).

## In 0.0.10

- **The ring** follows the phone's tilt alone: gravity's direction in the phone's axes (the app's `pgMotion` gravity;
  Safari's acceleration with gravity, less the hand's own), against its direction when reading began. Turning
  around with the phone held as it was moves nothing (`design.md`, "The scene").
- **The fence's card and sheet** say when the fence needs an administrator once ("The fence needs you once"), with the
  path of `fence-admin.cmd` to copy (`fence.md`).
- The iPhone app and the Android app are unchanged: they hand the page gravity as before.

## In 0.0.9

0.0.8 opened on an iPhone (iOS 16.6.1). Of its changes, the one that bears on a first start is the phone's
motion waiting for the page: from 0.0.5 to 0.0.7 the app gave the page the gyroscope's reading at every frame
(`evaluateJavaScript`, 60 a second) from the moment the web view was made, before the page had loaded, and the web view
never drew (not proven: the log was put out of sight before it was read; `tasks/2026-12-26-asks-to-0.0.40.md`).

- **The start log out of sight** (`ios/app.c`, `reveal`): kept from the start, as in 0.0.8, but shown only when the
  start goes wrong: no word from the page in 10 seconds, its web process stopped before it started, its own notice or
  the app's. It then stays, with its keys, as in 0.0.8.
- **The ring** answers the phone alone: its spin set by how far, and about which axis, the phone is held turned from
  where it was when reading began (`design.md`, "The scene").
- The Android app is unchanged.

## In 0.0.8

0.0.7 still opened to a black screen on an iPhone 12 (iOS 16.6.1): for 30 seconds, without even the app's
own notice, and with no crash or memory report on the phone. Nothing the page uses is missing from iOS 16.6's Safari
(every feature checked against MDN's compatibility data: `tasks/2026-12-26-asks-to-0.0.40.md`). So 0.0.8 shows what happens.

- **The start log** (`ios/app.c`, "The start log"): a dark box across the foot of the screen, from the moment the
  window shows. Each line is a step with the seconds since the app started: the app's (launched, the page's size in
  the app, the screen and iOS, the window, opening the page and as which host, each navigation let through or
  opened afresh, loading, under way, loaded or not and why, the web process stopping, the 10-second watch, safe mode,
  a fresh web view, the app's own notice, memory warnings, in front or away, motion) and the page's ({log: text}:
  `guard.js` running and the window's size, the document read, every error at any time, the 3D scene's WebGL, its
  shader built in how many ms, its first frame, the palette and first screen, the computer's first answer and how
  long it took, the start run, two frames drawn). Its first line, redrawn each half second, says how long it has
  been and how long since the page last said it was alive ({beat: 1}, each second from `guard.js`): if the time stops
  moving, the app itself is stuck; if the page's beat grows old, the page is. A tap on that line folds the box to
  it, or opens it. Three keys: **Open again** (a fresh web view, a new web process), **3D: on/off** (safe mode, kept
  for this version, as before), **Motion: on/off** (the gyroscope's readings to the page). The log's text can be
  selected and copied (at most its last 150 lines).
- **Motion after the start.** The app reads the gyroscope and gives the page each frame's reading only once the page
  has said it started (`{started: true}`), not from the moment it opens.
- **A holder for the web view.** The window's view is a plain view holding the web view; a fresh web view (safe
  mode, Open again, the notice tapped) is put in the old one's place in it. (0.0.7 set it as the view controller's
  view, which can leave it out of the window.) The app's notice goes under the start log.
- Android takes the page's `{log}` and `{beat}` and does nothing with them.

## In 0.0.7

- **Never a blank screen.** `src/guard.js` runs before anything else: it keeps what goes wrong while the page starts
  (`window.PG_BOOT.errors`), and when the page hasn't started 8 seconds after it was read, or an error it doesn't get
  past within 2 seconds, it shows a notice, in the app's own look and needing nothing else of the page's to have run
  (the scene's sky and floor drawn on a plain canvas, the ring a picture from `src/ring.js`, a glass card:
  `design.md`, "The start notice"): "PocketGod couldn't start", Try again, Open without the 3D scene (`pg.safe` on
  the phone, or the iPhone app's `{safe: true}`), and what went wrong under "What stopped it". The palettes and the
  3D scene can each fail alone: the stylesheet's own colours stay, or the still sky shows (`html.no-scene`), the
  reason kept in `PG_BOOT.errors`.
- **Settings**: "The 3D scene is off", with Turn on, when it is (safe mode); About, "Built for": the phone and its
  system, as the app was built (`window.PG_DEVICE`).
- **The scene**: its colours each a vec3 uniform of their own (no uniform arrays: iOS 16's WebGL handles them badly,
  the likeliest reason 0.0.6 came up blank there); a frame that fails, or WebGL taken away, leaves the still sky; it
  starts at the size the chip suits (`build.md`, "The phones").

## In 0.0.6

- **Colors** (Settings): seventeen palettes (Contour since 0.0.16), each a little scene of its own (its sky, its floor, its ring and heart);
  the one picked colours everything at once (the interface in one step; the scene eases to it over 0.9 s) and is kept
  on the phone (`pg.palette`, read in the page's head before anything is drawn). Light or dark follows the phone.
  `design.md`, "The palettes".
- **The fence**: Settings, Computer has the fence's row ("Fenced", "The fence didn't hold", "Checking the
  fence", "The fence needs you once"); its sheet says what the fence tried from inside, each place and its result,
  what runs inside, what it can't do, and the administrator's script (Copy) while it is needed (`fence.md`). New chat
  marks each agent "Fenced" or "Not fenced"; one outside the fence can't be picked (a note says why) and its chats
  aren't asked for.
- **This phone's files** (Settings, 0.0.20): PocketGod's own folder, which agents read, and its Downloads, where they
  write; nothing to choose. While the app is open and connected, the page takes the agents' requests from the computer
  and answers them through the app (`phone-files.md`).
- **The paperclip** (0.0.6): a photo (4 at most) or a text file (6 at most, 300 kB each, UTF-8) with a message; a
  file went in the message as `[File: <name>]` and its text in a fenced block. 0.0.17: any kind, size and number
  (below, "What goes with a message").

## In 0.0.41

PocketGod on the computer, four faults found in a read of `launch/` (no change to either phone's app):

- **The door** (`pc-side.md`): an answer given before a request's body was read (a missing key, a message over 64 MB,
  a pairing code after five wrong ones) closes its connection, so what was left of the body is never read as a request
  of its own; a request whose length is no whole number, names two, or comes with chunked pieces too gets 400 at once.
  A length of -1 had kept `/pair`, asked without a key, waiting for ever.
- **A day's phone log at 20 MB** (`pc-side.md`): the line that says so is written once, and nothing after it; it had
  come again with every batch.
- **Its own agent's `fetch_url`** (`harness.md`): the internet alone. It runs outside the fence, and it had read pages
  served on this computer's own addresses and the tailnet's; those, its network's and link-local ones are refused now,
  before anything is sent, after each redirect too.

**A plugin is played on the computer first** (`apps.md`, "Played on the computer first"): `phone_app_play` opens it in a
real browser at a phone's size, plays it by touch and gives back pictures and the faults measured in them;
`phone_app_install` waits for a play with none.

And: **agents' drive letters** (`fence.md`, "Programs that stop as they start") are taken off as
PocketGod closes; they had stayed until sign-out.
- Checked: `check_0_0_41.py` (`build.md`), on the working copy; on 0.0.40 five of its six fail.

## In 0.0.40

0.0.39 on an iPhone said why a plugin never opened there: the address PocketGod gave its view read
`pgapp%3A//<id>/index.html`, and PocketGod's own check sent it away as not the plugin's own.

- **A plugin's page opens on an iPhone** (`apps.md`, Its address on the iPhone): `appLoadWay` percent-encodes the
  entry alone. From 0.0.30 it encoded the whole address, its colon too, so the address had no scheme, `appDecide` took
  it for one that wasn't the plugin's own and cancelled it, and nothing loaded, with nothing failing: no plugin's page
  had ever loaded on an iPhone. Both phones' apps now check the address they make before the view is told to open it,
  and the iPhone's fails a start at once, saying so, when its own page is turned away before the start is under way.
- **WebKit's lines read on a thread of their own** (`appEngineLines`, `appEngineSaid`): on the iPhone, reading the
  phone's log for them held PocketGod's screen for 13 s, so the page gave up on the start before its next way could
  begin. They come into the plugin's log a moment later now, without those about PocketGod's own page's process (its
  own calls into the page, many a second, had filled all 60).
- What it showed on an iPhone 12 (iOS 16.6.1): the plugin's page opened at once, the first way, in a process of its
  own; PocketGod's script ran in it 63 ms after its tap, and it loaded in 214 ms. The first plugin to open on an
  iPhone. Android's part of 0.0.38 to 0.0.40 has not run on a phone yet.

## In 0.0.39

0.0.38 on an iPhone: a plugin's start said its view was made, in a process of its own, and nothing more until
the 15 seconds ran out: no other step, no failure, no crash. And a plugin the computer puts on the phone by default was
gone after PocketGod was installed again on the phone, and the computer didn't put it back.

- **A start that stalls is tried again, and says what the phone saw** (`apps.md`, A start that stalls): 4 s after a
  plugin's view is made, a start whose page is neither served nor begun is tried another way, three in all, the same
  on both phones (`ios/app.c`: `appStall`, `appLoadWay`, `appProbe`; `Apps.java`: `watch`, `stall`, each
  `Housed`'s `again`). Before each, its logs get what its view was doing and the phone's web engine's own lines of
  those seconds (an iPhone's from `OSLogStore`, Android's from `logcat`); its screen says "Opening it
  another way...". The iPhone says two finer steps (`allowed`, `asking`), so a start that never ends names the very
  place it stopped. A link out of a plugin still goes to the phone's own app for it, and now says so in its logs.
- **The plugins put by default come back to a new install** (`apps.md`, Plugins an install puts on the phone by
  default; `pc-side.md`): PocketGod's page makes an id for its install the first time it starts and asks for work
  with it; the computer keeps the installs each plugin was put on (`launch/phone.py`: `seed`), puts a plugin on an
  install it was never on, and looks at once for an install it hasn't seen (`launch/serve.py`: `seed_plugins`). One
  deleted on an install stays deleted there.
- What 0.0.38 showed on a phone: the steps and the logs on the computer work on an iPhone (its first page's log, and
  the plugin's, reached the computer), and the launch picture's cold start; Android's part has not run on a phone yet.
- What 0.0.39 showed on an iPhone: the plugin put again by default on PocketGod installed again; the watch caught the
  stall and probed its view; the probe's address line found the cause (In 0.0.40).

## In 0.0.38

Why: a plugin showed Opening... on an iPhone and went back to the Apps list with nothing to say why. So the phone's
logs reach the computer now, and the launch picture plays on a cold start only, not again after a pairing code is
scanned or the app is opened again from the app switcher.

- **A plugin's start that never ends says why, and stays** (`apps.md`, Its start): its screen says how far the start
  got, with Try again and Its logs, and the reason goes into its logs. Both phones' apps tell the page each step of a
  start (`ios/app.c`: `appStep`; `Apps.java`: `step`; `AppHost`'s `EVENT` step), in the same words. On an iPhone,
  PocketGod's part is also put at the start of each of the plugin's pages by WebKit (a user script), in case it
  can't be put in the page served.
- **The phone's logs on the computer** (`apps.md`, A copy on the computer; `pc-side.md`, The phone's logs): each
  plugin's log and PocketGod's own lines, kept in PocketGod's logs folder on the computer, under `phone/`
  (`runtime/logs/pocket-god/phone/` in a workspace that keeps its tools' state in `runtime/state`).
- **The launch picture plays on a cold start only**: before the page runs, the phone's app tells it whether this is
  the first page since the app started (`window.PG_COLD`, read by `src/launch.js`). Opened again while the app runs (a
  pairing code scanned, the page's process ended while the app was away), it shows still. So does an app the phone
  ended in the background and opened again from the app switcher: an iPhone keeps its scene there
  (`stateRestorationActivityForScene`, `NSUserActivityTypes` in its Info.plist), and Android gives the activity back
  its state (`onCreate`'s saved state). Closed in the app switcher first, or opened for the first time, it plays. A
  page told nothing (an older app) does as before: once a session.
- **Reload keeps a plugin's screen** (found while making 0.0.38): its Reload key, and a new version put in while it
  ran, went back to the Apps list (since 0.0.30), "Opening again..." left in its place. Its screen stays now, and it
  starts again there. And "Opening..." stays until the plugin's view is over its place: its place was empty for up to
  0.43 s between them, while the screens settled.
- Neither phone's part has run on a phone yet.

## In 0.0.37

Why: an app's place went dark while PocketGod's screens slid, found in 0.0.33's newcomer's pass and not yet fixed.

- **An app's place no longer goes dark while the screens slide** (`apps.md`, "While PocketGod's screens slide"): the
  page shows the app's picture in its place, sliding with its screen, until its view is back. While its chat rises or
  goes down, the app stays whole under the page, seen through the chat. The picture is the
  phone's own: WKWebView's snapshot on an iPhone (`ios/app.c`: `slideTake`), the view drawn into a picture on Android
  (`Apps.java`: `snapped`; in an app's own process through `AppHost`'s `SNAP` and `SNAPPED`). Neither yet run on a
  phone.

## In 0.0.36

Why: the phone's own traffic, which app talks to which server, as native work on both phones; and titles that name
things, with small text of one or two sentences, across PocketGod and every plugin.

- **Which app talks to which server** (`phone-files.md`: the `traffic` op; `phone_traffic` for agents,
  `pocketgod.traffic` for plugins, `traffic` in the shell; the item Connections, Ask at first): an iPhone reads iOS's
  own list of every connection (`ios/app.c`: NetworkStatistics, `traffic`, `trafficDone`, `trafficIdle`; the
  entitlement `com.apple.private.network.statistics` in `ios/trollstore-build.entitlements`), each app with its
  servers, ports, states and bytes; Android watches the names each app looks up through a VPN that stays on the phone
  (`android/java/app/pocketgod/Lookups.java`, `Phone.traffic`; Android asks once, and it waits while another VPN is
  on). Watched from the first ask to 10 minutes after the last. Neither yet run on a phone.
- **The rules for words** (`design.md`, Words; `plugin-kit.md`, The rules for words): every title names what is there
  in a few words, never a sentence; no small text past two sentences or 20 words. Seven of PocketGod's broke them
  (`src/index.html`, `src/app.js`, `src/apps.js`: "Ask anything.", "Tally: logs", the Apps, May use, Endpoints and
  This phone footers, the fence's lead...), and are rewritten. The kit says in a plugin's logs what breaks a rule
  (`kit.wordsNow()`), keeps texts from elsewhere short (`kit.words.brief`), and asks in one sentence; its headline is a
  title and a short line. A row's name over lines of its own is a title too (class `title`: a plugin's findings, say).

## In 0.0.35

Why: a chat built into every plugin, its agent told where it is. `apps.md`, A chat in every plugin, says all of it.

- **A chat in every plugin** (`src/apps.js`: `openAppChat`, `appSituation`, `appChatDocked`, `chatDock`, `dockedRect`;
  `src/app.js`: `openChat`'s `app`, `push`, `send`, `wire`, `userText`; `src/index.html`: the chat button, `#i-chat`,
  `.dock-grab`; `src/style.css`: `#chat.in-app`): a chat button in every plugin's bar opens PocketGod's own chat as a
  sheet docked under the plugin, the plugin in sight above it and not told it is hidden; up to the plugin's bar while
  typing; the keyboard down once a message goes; Close puts it down. Kept for each plugin (`appChats`), with whichever
  agent and model was last chosen for a new chat the first time.
- **Its agent told where it is** (`appSituation`; `src/app-bridge.js`: `situation`, `pocketgod.context`): before the
  words of each message, a `<pocketgod-plugin>` block with the plugin, what is in sight of its screen, what it says is
  open, its actions and how to run them, and its last lines of logs; never shown (`userText`), "In" and the plugin's name over
  each such message read outside the plugin. A model on its own and PocketGod's own agent read it with the newest message
  only (`dropSituation`; `launch/harness.py`, `history`).
- **The kit** (`plugin-kit/pocketgod-kit.js`, 0.0.35): `kit.context(fn)`, and how each source stands, told to the
  plugin's chat; the starter plugin shows it; a short view gets a one-line headline (`pocketgod-kit.css`).

## In 0.0.34

Why: an app made into a plugin, saved as PocketGod saves plugins; a plugin deleted disappearing from PocketGod;
every plugin on one base, PocketGod's, and the making of plugins written down; a plugin kept on one install alone,
never in the public repository; and what a plugin that reads the phone's radios and motion needs of PocketGod.

- **A plugin deleted disappears** (`src/apps.js`: `appsRead` lets go of any loaded or shown app whose folder is gone,
  `appGone`; `appsLook` reads the list again when PocketGod comes back in front; `flushLogs` looks before it writes):
  delete a plugin's folder in the phone's Files app and, back in PocketGod, its screen closes to the Apps list, it is
  unloaded and unlisted, and its logs say why. Before, it stayed open, running and listed, and writing its logs made
  its folder again.
- **Live motion for plugins** (`src/app-bridge.js`: `pocketgod.on('motion')`, `off`, `motion`; `src/apps.js`:
  `appMotion`, `pgAppMotion`; `src/app.js`: `tellMotion`): the phone's gravity and rotation handed on about 30 times a
  second while the plugin is in sight, as Sensors and battery allows; the phone reads its motion while a plugin wants
  it, even with a still background. Both phones the same (gravity in g, rotation in radians a second, the phone's own
  axes). A plugin finding which way a radio is, as you turn with the phone, uses it.
- **PocketGod's plugin kit** (`plugin-kit/`, `plugin-kit.md`): the base every plugin is made on (its sources asked
  about one at a time with a line saying what for, refusals remembered with Ask again, reading only while seen,
  drawing once a frame, its actions for agents and the `sources` every plugin has, its store and files, the words for
  numbers and times, the look), and a starter plugin. `phone_app_install` sends this PocketGod's own kit with any plugin
  made on it (`launch/phone.py`, `kit_files`), so every plugin runs the kit of the PocketGod it runs in.
- **Plugins an install puts on the phone by default** (`launch/phone.py`, `seed`; `launch/serve.py`, `seed_plugins`;
  `apps.md`, Plugins an install puts on the phone by default): a list in PocketGod's own folder on the computer,
  `plugins.json`, names plugins of that install, each a folder there; the computer puts each on the phone when the
  phone asks for work, as `phone_app_install` would, and keeps what it put in `plugins-put.json`, so one deleted on
  the phone stays deleted and another version in its folder replaces the one still there. PocketGod itself names
  none: as built, it puts nothing on the phone.

## In 0.0.33

What 0.0.32 left for next: an app kept in sight behind PocketGod's sheets, the faces of an app's fields, and the front
page's film taken again.

- **An app under a sheet** (`src/apps.js`, `appUnder`; `style.css`, `html.app-under`; `apps.md`, "How it runs"):
  while one of PocketGod's sheets is up over an app (its picker, its alert, a question asked for it), the app stays in
  sight behind the sheet, live, dimmed by the shade with the rest of the screen. Before, its place went dark from the tap
  that opened the sheet until half a second after the sheet had gone (the view was hidden: it can't be under a sheet
  the page draws while it is over the page). Now the phone's app puts the view under the page (`under {id, rect}`) and
  the page leaves a hole where it is: for that time the page's own background is drawn by `body::before`, and it, the
  3D scene, the still background and the app's screen's veil (`#appview::before`, its own layer since 0.0.33) each
  leave the hole (`clip-path`, the slot's rect in `--hx`, `--hy`, `--hw`, `--hh`); everything else is drawn exactly as
  before. The order keeps the app in sight throughout: the hole first, and two frames later (the page drawn with it)
  the view under the page; once the sheet has gone (0.43 s), the view over the page again, and the hole closed 0.15 s
  after. On the iPhone the page's web view is clear behind its page while the app is under it (its backdrop again when
  the app is shown or hidden); on Android an app in PocketGod's process sits between the page and the other apps' views,
  and one in its own process has its surface put behind PocketGod's window (`android.md`). A screen pushed over the
  app's own still hides it at once, as before.
- **The faces of an app's fields**: a field's face, before it is tapped, is drawn by each phone's own browser engine
  (a list of several with two chosen: "2 Items" on the iPhone, "2 selected" on Android); what a tap opens is
  PocketGod's own picker, the same on both. PocketGod leaves the faces to the engines: restyling or replacing an app's
  own fields would change how every app looks and could break its layout. `apps.md` ("The faces of an app's fields")
  and the agents' words for apps (`phone_apps`) say how an app reads the same on both: it writes what is chosen in its
  own words, or uses checkboxes for several.
- **The front page's film** (`hero.webp`) taken again on 0.0.33, as a page opened again in the same session, so the
  films show the app in use and not its launch picture; with a whole frame at least once a second (the old one's only
  whole frame was its first, and between whole frames WebP keeps a block that changes a little at a time as it was, so
  a label that had faded out stayed as a faint patch).

## In 0.0.32

The start: why a blank screen with a back button showed before the first screen, and a launch picture in its place.

- **Why there was a blank screen with a back button.** The page opened on the chats, shimmering while it asked the
  computer for them; once the computer answered (a second or more over Tailscale), it opened the chat that was open
  when the app was left (`pg.open`), with no slide, and asked for that chat's messages. Until they came the chat showed
  "< Chats" at its top left, its title, the box, and faint shimmering bubbles: on the phone, a blank screen with a back
  button. Before the page, the phones showed their own plain screens: the iPhone's white with the phone in light mode,
  then the window's black; Android 12 and newer the app's icon on theirs.
- **The launch picture** (`#launch`, the body's first element; `src/launch.js` in the head; `style.css`, "The launch
  picture"; `design.md`): the app's ring put together in the palette's colours from the page's first frame, before its
  code has run: the sky comes up, a spark draws the ring round, the heart drops into it, lands and lights (2.45 s). It
  holds until the first screen is complete (`PG_LAUNCH.ready()`, below) and, with the 3D world as the background, until
  the scene has drawn its first frame; at most 4 s once it has played, the heart's glow breathing meanwhile. Then the
  ring grows to 1.06 as it fades into the sky, and the sky lifts (0.48 s). While it shows it takes the taps (it covers
  the page), Back (`pgBack` answers yes and does nothing) and the keys.
- **The first screen, whole, under it** (`begin()`): the computer's first answer is waited for (a moment's drop is tried
  again soon, `lookHelper`), then the chat open when the app was left is opened again with its messages drawn
  (`openChat` gives a promise of them), or the chats are drawn; only then may the picture go. Once it has gone, the page
  stays where it is: a chat is never opened over the screen you are on. Connect and the welcome are ready at once.
- **Nothing heavy while it moves:** the 3D scene is made (its shaders built, its frames drawn) only once the picture has
  played (`LAUNCH.afterPlayed`, `sceneShown`), under it; a still background needs nothing.
- **Once a session** (`sessionStorage` `pg.opened`): opened again in the same session (a reload, Try again), the ring
  shows whole and still until the first screen is ready, then fades without growing. (0.0.38: on a cold start only,
  as the phone's app tells it, `window.PG_COLD`: In 0.0.38.) With Reduce Motion, as everywhere
  in the app, nothing of it moves: whole from the first frame, gone at once.
- **It never stays:** the start notice (`guard.js`) takes it away at once (`PG_LAUNCH.away('notice')`); should
  `launch.js` not run, `html.launching` is never set and the page opens without it, as before.
- **The phones' own launch screens are black**, as the picture starts: the iPhone's dark always (`UIUserInterfaceStyle`
  `Dark` in its Info.plist: `build.md`), Android's window black and its own launch screen on Android 12 and newer black
  with no icon (`android.md`).
- **The start log** (the iPhone's): "launch picture: played (2.5 s)", then "launch picture: the first screen is ready;
  going at 2.7 s" (or "waited 4 s for the first screen", or "notice").
- `window.PG_LAUNCH` (`launch.js`): `{showing, again, still, played, going, gone, why, at, need(name), met(name),
  ready(), afterPlayed(fn), onGone(fn), covering(), away(), look()}`.

## In 0.0.31

A newcomer's pass over every screen (each finding, the ways weighed, the one chosen and the check that holds it are in
the project's notes), and the two phones made to do the same.
- **One moving sign at a time.** While a model loads, the strip's light alone turns: the chat's subtitle light and a
  waiting message's clock are still (`#subtitle .light`, `.cap.waiting`), and a strip with its light turning has no
  sweep under it. While a sheet is open nothing under it moves (`body.sheet-up`: every animation of the screens
  paused); the sheet's own steps go on.
- **The resting world is a background** (Settings > Background, `BACKS`: "3D world, resting"), not a switch: Power
  saving's switch is gone. The resting world is the old switch on: still until you tilt the phone, its particles held,
  nothing drawn while the phone is still. A phone that had the switch on with the 3D world gets the resting world, once
  (`pg.power` is set to false then). Each background's line fits one line on a phone.
- **The palettes look like the background chosen** (Settings > Colors, `drawPalettes`): with Gradient, Plain color or
  Soft glow, each palette is drawn as that background would draw it; with the 3D worlds or the picture, its world.
- **Words.** Every section label in sentence case (no capitals: the fence's sheet, the connecting screen's "Or type
  them"); the camera's and the recorder's sheets say Cancel; a screen whose back label would repeat its title says
  Back (an app's page said "< Tally" under "Tally"); long titles of asking sheets balanced over their lines; This
  phone's note in three short sentences.
- **Settings**: Endpoints sits with the computer's rows, after Models; the Advanced section (one row) is gone.
- **Back, as the phones give it** (`pgBack`): a sheet put away, else a screen back; on the first screen with no sheet,
  no. Android's Back key and gesture ask it first and send PocketGod to the background only on no (before, Back left
  PocketGod from every screen); the iPhone's edge swipe over an app's view asks it too (`apps.md`).
- **An app's view** reaches the screen's foot on the iPhone (it stopped short by the home bar's room, the world showing
  below it) and ends at the top of Android's navigation keys (it ran under them): `.app-slot`.
- **PocketGod's own pickers for an app's fields** (`#app-pick-sheet`, `src/apps.js` "pickers"): its lists, dates,
  times, dates and times, months, weeks and colors, the same on both phones (`apps.md`).

## In 0.0.30

One change: apps housed in PocketGod (`apps.md`, `src/apps.js`, `src/app-bridge.js`).
- **Apps** (the grid button beside the gear on the chats screen): the apps in PocketGod's `Apps` folder, each a web app
  in a folder of its own (`app.json`, its pages, `data/`, `logs/`). A tap opens one in its own view (`#appview`): the
  phone's app makes a web view for it at its own address and shows it in `#app-slot`, below the bar; back leaves it
  running, its page (`#app-info`) unloads it, reloads it, picks the model it asks, sets what it may use, and removes it
  (to the Trash). Its logs (`#app-logs-sheet`) and its alerts, confirms and prompts (`#app-dialog-sheet`) are sheets of
  PocketGod's own.
- **All PocketGod has, for each app** (`window.pocketgod`): every phone tool agents have (`appPhone`), PocketGod's
  shell (`appShell`), web requests made by the phone (`appFetch`), files anywhere PocketGod has them (`appFiles`,
  `appPath`), the other apps (`appApps`), and your models (`appAskModel`). What it may use is set per app, as for
  agents (`APP_ITEMS`, `APP_FIRST`, `appMay`): Ask asks here, Allow holding while it runs.
- **For agents**: `phone_apps`, `phone_app`, `phone_app_install`, `phone_app_look`, `phone_app_do`, `phone_app_logs`
  (`appTool`), under each agent's Apps item; they also write apps' files in `Apps/`.

## In 0.0.29

Two changes from testing 0.0.28 on a phone, built as one version.
- **Your agent's helpers, in its chat** (`helperCard`, `helperRow`, `helpersFrom`). The model server showed your agent's
  subagents working while the chat showed one answer, long over. Your agent runs a top-level `delegate_task` in the
  background for a chat that keeps its history: the tool comes back at once with `{"status": "dispatched", "goals",
  "subagent_ids", "delegation_id", "count"}`, the answer ends, and the helpers go on; what they find reaches your agent
  with the next message. Inside an answer (a helper's own helpers, or a full background pool) the answer's events carry
  `subagent.start` and `subagent.complete` (`subagent_id`, `goal`, `status`, `summary`, `duration_seconds`) and the
  tool's result holds `{"results": [...]}`. Either way the turn gets a card, one row per helper: its task; a pulse and
  its time while it works; a tick or a cross, how long it took and what it said once done (a tap shows all of it). The
  chat drawn again from the computer shows the card again from `delegate_task`'s result. Background helpers are kept
  on the phone (`helpers`, by agent and chat, three hours at most: then "Lost track of it") and followed every 5 s
  (`lookHelpers`): `GET /v1/helpers` on your agent through PocketGod (`{"working": n}`, its own count) and, for the
  open chat, its messages: none working, or new messages, and the rows say Done. The badge counts them on every screen,
  with Show to open their chat; the card, once they are done, says your agent gets what they found with the next message
  and offers Go on with what they found (a message saying so).
- **Write while it answers** (`whileRunning`, `canSteer`, `#send-ways`). The box stays open while an answer is written.
  The round button is Stop while the box is empty and Send as soon as there are words or files in it. A tap then
  steers, where your agent can take it (one that takes it, PocketGod's own among them; words only: `POST /v1/runs/\<id>/steer
  {"input"}`): the words go into the answer at its next step and the bubble, outlined, says Steered. Anywhere else (a
  model alone, files with the words), a tap queues. A long press (450 ms) offers the three: Steer, Queue (the message
  waits, `after` in `holds`, and goes as soon as the answer ends: `setRunning(false)` calls `sendHeld`), Stop and send
  (queued, then Stop). A steer your agent refuses (409) is queued instead. Words it never read before it finished come
  back in the run's last event or status as `pending_steer` (`unread`) and go as a message.

## In 0.0.28

Four changes from testing 0.0.27 on a phone, built as one version.
- **An answer's stream that dies quietly**. A terminal Ask that timed out left the phone showing its agent thinking while the
  model had long finished. The page followed the run's events over one long request; when that connection died without a
  word (the phone locked during the minute an Ask waits, the network changed), nothing noticed, and coming back to the
  app didn't look either while the dead request still stood. Now every byte read (PocketGod's agent writes a keepalive
  each 10 s) marks the stream alive; 30 s of nothing (`QUIET`) lets it go and looks the run up (`checkRun`): one that
  ended is shown ended, one still going is followed again. Coming back to the app always looks.
- **What is still working**: a badge over every screen while anything is (`#working`, `drawWorking`, once a second): an answer being
  written in a chat that isn't open, its agent's helpers (`subagent.start` until `subagent.complete`, by
  `subagent_id` where one is given), a request made of this phone being done here, and each command
  run with `&` in the phone's shells, agents' and yours. A tap lists them (Still working), each with how long it has
  run and a Stop where one can be: the answer's for a helper, `kill`'s for a command.
- **Backgrounds that save battery**: Settings > Background (`BACKS`, kept as `back`): the 3D world, or a still
  one in the palette's colours (`#still`): the world's picture (its swatch, swatches.js), a gradient of its sky, a
  plain colour, a soft glow (a CSS opacity animation, which the screen's compositor runs, eight seconds a breath; none
  with Reduce Motion). With a still one the scene isn't made at all (`makeScene`, called only for the 3D one; chosen
  while it ran, it rests: `SCENE_HELD`), Power saving isn't shown (it is the scene's), and the apps are told
  `{motion: false}`: neither reads the phone's motion nor watches the screen's frames until the 3D one is chosen again.
  Measured (`check_0_0_28.py`): the page's work over 6 s, 3D 6.0 s, plain 0.01 s, glow 0.02 s (a software renderer:
  a phone's graphics chip does the 3D one far faster, but the still ones are next to nothing anywhere).
- **Crash reports**, for an app that won't open: `phone_crashes`, its own row in On this phone (Crash reports, Ask), and `crashes` in the terminal. An
  iPhone (`crashes` in `ios/app.c`): `/private/var/mobile/Library/Logs/CrashReporter/`, every `.ips`, `.crash` and
  `.txt` under it, newest first, through `com.apple.security.exception.files.absolute-path.read-only` for that folder
  alone (TrollStore keeps it; the sandbox is otherwise whole, never 0.0.20's). Android (`crashes` in `Phone.java`):
  `logcat -d -b crash`, split at each crash, named `crash-<n>-<process>.txt`, once READ_LOGS is granted from a
  computer (`adb shell pm grant app.pocketgod android.permission.READ_LOGS`: the repo page's steps); without it, the
  answer says how. The one thing the two apps do differently, said so on the repo page with Android's steps.

## In 0.0.27

- **The same phone on an iPhone and on Android**: the most capable set of readings both phones can give, the same on
  each. Each reading has the same fields on both (`phone-files.md`, the tools' table). Added on an iPhone
  (`ios/app.c`): the Wi-Fi networks around it (MobileWiFi's `WiFiDeviceClientScanAsync`, the private framework loaded
  when first asked for; its entitlement `com.apple.wifi.manager-access`), the Wi-Fi's signal and frequency (its
  channel), the connection in use (Network.framework's path monitor: its kind, interface, whether it costs) and its DNS
  servers (libresolv's `res_9_getservers`), light (IOKit's HID event system, the ambient light sensor: two
  `com.apple.private.hid.client` entitlements), proximity (UIDevice, on while the senses are read: the screen may go
  dark for that second if something is near) and the phone's free memory (`host_statistics64`: free and inactive
  pages). Added on Android (`Phone.java`): steps since midnight (the step counter counts from the phone's start, so
  `StepsAtMidnight`, an alarm just after midnight, keeps its reading; a phone started today counts from 0; without a
  reading kept, the first count of the day is kept and the answer says "since PocketGod first counted them today"),
  what PocketGod may still use of memory, and a large heap (`android:largeHeap`). Left out on both, being one phone's
  alone: distance, floors and what it is doing (an iPhone's; Android has no way without Google's services), a link's
  speed and bandwidth, a scan's age, a tag's identifier and kinds (Android's).
- **One iPhone app, for TrollStore** (a free Apple ID can't give NFC, and no Apple ID gives private entitlements, so
  Sideloadly and the like are no longer served):
  `PocketGod-<version>.ipa`, signed by rcodesign with `ios/trollstore-build.entitlements`: the three of 0.0.26, the
  Wi-Fi scan's and the light sensor's two. Never 0.0.20's: the app keeps its sandbox and its container, so it installs
  over 0.0.26's either .ipa with settings and chats kept. Not yet run on an iPhone when built: a fault there is fixed
  in the next version.

## In 0.0.26

- **The terminal, whole** (`phone-shell.md`): bash's language (functions, arrays and tables, `local`, `case`,
  `[[ ]]`, `for ((...))`, `select`, here-strings, `$'...'`, `<(...)`, jobs, traps, `set -euo pipefail`, every
  `${...}` form, arithmetic), and 152 commands: `bc`, `factor`, `shuf`, `fold`, `fmt`, `comm`, `join`, `split`,
  `cal`, `mktemp`, `dd`, `dig` and the rest, and the phone's own (`location`, `sensors`, `battery`, `network`,
  `ifconfig`, `ip a`, `wifi`, `bluetooth`, `nfc`, `notify`).
- **Every sensor**, for agents and in the terminal: the phone's network (`phone_network`), the Bluetooth devices
  around it (`phone_bluetooth`), an NFC tag held to it (`phone_nfc`), and in `phone_sensors` steps, what it is doing
  and memory (`phone-files.md`). Each agent's On this phone has three more rows: **Network and Wi-Fi**,
  **Bluetooth**, **NFC tags**, Ask at first; the ask sheet: "\<agent> asks to see this phone's network and Wi-Fi",
  "to look for Bluetooth devices around you" ("For 8 s"), "to read an NFC tag" (its why).
- **TrollStore's build.** `PocketGod-<version>-TrollStore.ipa` is the plain app signed again (`build.md`) with three
  entitlements, which TrollStore keeps and an Apple ID's signing can't give: `com.apple.developer.networking.wifi-info`
  (iOS tells it the Wi-Fi's name and access point, with Location allowed for PocketGod),
  `com.apple.developer.nfc.readersession.formats` (`NDEF`: reading tags), and
  `com.apple.developer.kernel.increased-memory-limit` (more memory for the app itself: large files read and kept;
  the page's own memory is WebKit's process, which it doesn't change). Never 0.0.20's (`no-sandbox`,
  `platform-application`, `AppDataContainers`): with them the app lost its settings and its page stopped. So both
  apps keep the same container, and either can replace the other with nothing lost; the plain one is the way back.
  Installed over the plain one by TrollStore, the app's settings, chats and folder stay.
- **iOS asks once**, in PocketGod's words, the first time it looks for Bluetooth devices
  (`NSBluetoothAlwaysUsageDescription`) and counts steps (Motion & Fitness, `NSMotionUsageDescription`); a tag needs no
  question: its sheet shows why (`NFCReaderUsageDescription`).

## In 0.0.25

- **A terminal on the phone** (Settings > This phone > Terminal; agents: `phone_shell`): the shell built into
  PocketGod (`src/shell.js`), the same on both phones, on the two folders agents share: `/Downloads`, the one place
  it writes, and `/PocketGod`, read only; nearly a hundred commands (ls, cat, grep, sed, awk, find, unzip, curl and
  the rest), pipes and redirections. Every line run on the phone is shown there, agents' and your own, newest last,
  with the field to type yours at the foot. `phone-shell.md`.
- **The phone, for agents, as far as you let each one**: where it is, its sensors and battery, a web request made
  from the phone, a photo you take, a recording, a notification, a link or a file opened (`phone-files.md`). Each
  agent's screen has **On this phone**: a row for each, Off, Ask or On (the camera Off or Ask: a photo is always
  yours to take). Usual: files, terminal, sensors and notifications On; the rest Ask.
- **The ask sheet**: for a request whose level is Ask, a sheet rises over whatever is open, with its icon:
  "\<agent> asks to know where this phone is" (or to use PocketGod's files, run a command here, read this phone's
  sensors, make a web request from this phone, record sound, show you a notification, open something on this phone),
  what it asks in a line (the command, the address, the path; none for where the phone is), where to say what it may
  do without asking (Settings ›
  Agents › \<agent> › On this phone), and Allow, Always allow \<agent>, Don't allow. Put away, or a minute with no
  answer, is a no; a new request puts the last one away.
- **The camera sheet** ("Photo for \<agent>"), up to the status bar as a camera is: why it asks (its words, quoted),
  the viewfinder, Open the camera (the camera turns on only then), Take photo, then Send to \<agent> or Take another;
  Don't at the top. Neither the sheet nor its viewfinder moves from step to step. The photo goes to the computer as a
  message's photos do, and its path there to its agent. **The recording sheet** ("Recording for \<agent>"): why, the
  time recorded against the time asked (0:04 / 0:10), Record (at once when its level is On), then Stop and send, its
  line saying it stops by itself at the time asked; Don't at the top.
- **This phone** (Settings; "This phone's files" before): Downloads, PocketGod, then the Terminal's row (the last
  line run, who ran it: "\<agent>: unzip -l App.ipa", or "Its shell, for agents and for you" before any), and under them
  that what else each agent may use here is in its settings, under Agents.
- **An app handed over as a file**: to install an app, agents send its .ipa or .apk to Downloads and open it; the
  share list (Android: its list of apps) comes up for you to pick TrollStore, or the package installer. An install
  link is refused, and says to do that instead.

## In 0.0.24

- **A chat deleted stays deleted.** A chat kept by its agent on the computer is deleted there by that agent; before, a
  delete made while PocketGod on the computer didn't answer (its window closed, or a moment out of reach) found no
  agent to ask and did nothing, yet the row went as if deleted, and the chat came back once the computer answered (as
  after an update). So did one PocketGod there couldn't pass on (its own "not found"), and one its agent answered
  `"deleted": false`. Now the chat is shown nowhere from the moment it is deleted, and noted on the phone as one to
  delete (`deleting`) until its agent says it has (deleted, or no such chat: its own `session_not_found`): asked at
  once and then each time the chats are listed, a run of it this phone follows stopped first. While one waits, a line
  under the chats says so ('"Weekend hike plan" is deleted here; \<its agent> deletes it on the computer as soon as
  it can.'). A chat kept on the phone (a model's) deleted while its answer is still being written stops it, and that
  answer never saves it again. PocketGod's own agent answers a chat it doesn't have with `session_not_found` too.
- **Power saving that saves.** "Still" is now the phone held still, however it is tilted: held a moment (a second,
  `TILT.settle`), its tilt is taken as level from there and the ring comes to rest; a change smaller than about a
  degree (`TILT.stir`) is the hand's tremor and moves nothing. Before, a phone held at any tilt from where reading
  began kept the ring turning and every frame drawn, and both apps gave the page the phone's motion sixty times a
  second whatever the switch said. Now each app is told the switch and, while it is on, gives the page the motion
  only as the phone moves, and rests while it is still (above; `android.md`). The line under the switch: "Saves
  battery: the world's particles stop, and nothing is drawn while you hold the phone still, however it is tilted.
  Tilting it turns the ring."
- **A file of any kind to this phone**: agents send one from the computer into PocketGod's Downloads
  (`phone_send_file`: an app's .ipa, a picture, a zip, up to 100 MB, in parts; `phone-files.md`).

## In 0.0.21

- **The iPhone app starts when TrollStore installs it.** From 0.0.18 to 0.0.20, the app for an iPhone with TrollStore
  was signed with TrollStore's unsandboxing entitlements. On an iPhone 12 with iOS 16.6.1, 0.0.20 so signed ran
  its page's start ("the page has run its start; drawing", the 3D scene's first frame) and then heard nothing more
  from it once it had loaded, without its 3D scene too, so the app's own notice came up (the start, watched: above);
  and it found none of its settings (the computer's address), read out of its sandbox from the phone's own
  preferences. 0.0.21's app is 0.0.20's, byte for byte, as the linker signs it, with no entitlements: the same .ipa
  for TrollStore and Sideloadly, the app in its sandbox on both (`build.md`).

## In 0.0.20

- **This phone's files: PocketGod's own folder.** Settings, "This phone's files": Downloads ("Write"), then PocketGod
  ("Read"), each with where the phone shows it (On My iPhone › PocketGod and its Downloads; on Android, PocketGod ›
  Downloads and "Its own place in Android's Files app"), and under them what agents may do there and how to give them a file
  on this phone. Nothing to choose, add or change: the same on an iPhone, installed by TrollStore or signed with an
  Apple ID, and on Android (`phone-files.md`). 0.0.18's pickers, its field for a typed path and Downloads' Change are
  gone, with what each app kept for them.

## In 0.0.19

- **Power saving** (Settings, after Colors): one switch, off at first, the agents' kind of switch. A line under it
  says what it does: "Saves battery: the world's particles stop, and nothing is drawn while the phone is still. Tilt
  it and the ring turns as ever." While it is on, the scene rests (`design.md`, One size and one frame rate): the
  particles stop where they are, a model's heart glows steadily, and no frame is drawn until the phone tilts. Only the
  switch decides: the phone's own Low Power Mode or Battery Saver doesn't turn it on, and the apps aren't asked (a
  first version followed them, with three choices; one switch, on or off, says it plainer). Not shown when the 3D
  scene is off. Kept on the phone (`power`).
- **Chats kept through an update** (as they were): `check_chats_kept_0_0_18.py` saves a chat with a model and the key
  with the last version's page, then opens the new page at the same address with the same storage: it is connected,
  the chat listed and opened with its messages; and PocketGod's own agent's chats, and a fenced agent's home, are kept
  where they were (`pc-side.md`).
- **A chat going on after its model changes** (as it did): `check_model_switch_0_0_18.py` switches a stand-in model in
  the middle of a chat: the next message names the model now running and carries the whole conversation, from the
  phone and from PocketGod's own agent.

## In 0.0.18

- **Pairing by a code.** In the app the Connect screen leads with a card, "Scan the code on the computer" ("Point your
  phone's camera at the code in PocketGod's window there: PocketGod opens, connected."), then "Or type them" over the
  two steps, which stay. The QR code PocketGod's window and its setup show (`pc-side.md`) is a pocketgod://pair link:
  the app keeps its address and opens the page there, which trades its code at the door's `/pair` for the phone key
  (`pgPair`, or `window.PG_PAIR` as the Android app opens it). Step 2 says "Pairing", then "Paired", and the chats
  come up; a used or old code: "That code didn't work", the door's words under it, and the key's field to type it.
  Scanned while connected (a new key, another computer), the key is changed and the app goes on.
- **Over the keyboard.** On the iPhone the keyboard covers the foot of the page (the visual viewport shrinks, the page
  doesn't): a sheet is lifted by as much as it covers (`--kb`, `fit`), and its room for the home bar dropped
  (`.typing`), so a field in it is in view. 0.0.17's stayed under the keyboard, so a chat couldn't be renamed. The Android app ends the page at the keyboard's top itself.
- **Sheets and the title behind them.** A sheet stops 8px below the title of the screen behind it (its bar, and its
  big title while that shows), or, when what it holds is taller, rises to the status bar and covers it (`.tall`):
  never across it. `fitSheet` says which as the sheet opens, and again as what it holds changes and the screen's
  height does. 0.0.17's tallest stopped 24px under the status bar, across the bar's "< Chats" and title.
- **Android's three buttons.** With the bottom bar holding Back, Home and Recents (`--keys`, from the Android app),
  each screen has a frosted strip that high at its foot (`.screen::after`: the top bar's glass, in the world's tint),
  so no line of a list sits under the buttons. None with gestures (0), on the iPhone, or in a chat, whose box is that
  strip.
- **Which side's Tailscale is off.** When the computer is out of reach, the app is asked whether this phone has a
  Tailscale address (`{net: true}`, answered `pgNet`), and the status card, Settings' computer row, a chat's strip, an
  error and the Connect screen say "Tailscale is off on this phone: turn it on in the Tailscale app." or "This
  phone's Tailscale is on: the computer may be asleep, or its Tailscale off."; until it answers, and in a browser,
  "Is Tailscale on, here and there?" (`reachAdvice`).
- **Models not installed.** A launcher that says its model isn't on the computer (`pc-side.md`, Starting and stopping
  models) is greyed in the model list, "Not installed"; picked, what it said (which setup installs it) stands where
  Start was, line by line.
- **Its own agent's commands** run with the fence's token as well as low trust (`harness.md`).
- **What each agent may do.** Settings has Agents, under the phone key: a row for each agent the computer has,
  its Commands as set ("Ask about risky ones"), and under them "What each may do on the computer without asking you."
  A tap opens that agent's screen (Each agent's screen, below). Each change shows at once and goes to the computer
  (`POST /agents/<id>`, `pc-side.md`), whose answer is then what shows; refused (out of reach, say), it goes back and
  the foot says why for 6 s. With a PocketGod before 0.0.18 on the computer there is no Agents section.
- **A question with no answer.** When the tool a question was about ends with no answer from the phone (its Allow
  once waited as long as that agent's settings say), its buttons give way to "Not run: no answer came in time." (a
  clock), or "Allowed somewhere else." when the tool ran (`lapse`). 0.0.17's kept its buttons, and a late tap said
  the question was over.
- **This phone's folders, by their paths.** Settings, "This phone's files": each
  folder agents read, with where it is under its name; a field for a folder's path where one opens (an app installed
  by TrollStore, built for it: `build.md`); "Choose a folder in Files" with its one step under it ("Go into the
  folder, then tap Open."), on iOS 14's picker; and apart, Downloads, PocketGod's own folder in the Files app until
  another is chosen, with Change (`phone-files.md`). What the app refuses stays under them 5 s. (Gone in 0.0.20: "In
  0.0.20".)
- **A field in a screen, over the keyboard.** The screens are as tall as what the keyboard leaves (`--app-h`); a field
  being typed in that the shorter screen left below its foot ("Add one" on each agent's screen) is brought into view over the
  keyboard (`fit`).

## In 0.0.17

- **What goes with a message: any kind, any size, any number** (`What goes with a message`, below). 0.0.16 refused a
  video ("Not added: ... Photos (4 at most) and text files (300 kB at most) go with a message").
- **A connection that drops for a moment.** `lookHelper()` says the computer is out of reach only after three looks in
  a row go unanswered: after the first it looks again in 1.5 s, after the second in 4 s (`missed`). Until it is sure,
  it stays as it was (the card keeps saying what it said, or "Checking" at the start). `call()` asks a GET again
  once, 0.9 s later, when its connection drops; `opts.tries` does the same for anything safe to send twice. A run is
  sent with an `Idempotency-Key` (`msg.same`, one for each message, kept through Try again) and sent again by itself
  up to twice when its answer is lost (0.9 s, then 2.5 s later). The door passes the key on to agents' and models'
  servers and to agents in the fence (`serve.py`, `pass_on` and `pass_agent`), and PocketGod's own agent gives back
  the run it already started for a key it has seen (`harness.py`). A model's answer whose connection drops before any
  of it came is asked for once more, 1.2 s later. 0.0.16 said "Can't reach the computer" at one lost look, and "Not
  sent" at one lost answer.
- **The awkwardness check of every state** (three rounds, 57 states and 10 moments between them pictured: `Checks`,
  below), for what was said twice, how the app moves from state to state, how things are laid out, and its words:
  - A command its agent asks about: the question (who asks, why, the whole command, Allow once and Deny) sits in the
    tool's own row, whose one-line preview hides meanwhile; answered, it folds away and the row goes on, running from
    then or Denied. The chat then looks as its history will (the history has no question in it). 0.0.16 showed the
    command twice, in the row and in a card under it, and kept the card after the answer.
  - A message that didn't go: "Not sent: couldn't reach the computer. Is Tailscale on, here and there?" (`notSent()`;
    `errorText()` adds ", so ... didn't happen" only where nothing else says it), its sign on the line of its words,
    Try again under them. A message waiting: its sign beside "Sends when \<model> is ready" (0.0.16's sign sat on a line
    of its own, in the type of a readout).
  - The model sheet: while a start or stop asked from here shows its steps, no row says Running or Starting (its
    steps say it), and "The computer got it" shows its time only when it took a second or more (0.0.16: "0.1s"
    beside the steps' "0:00"). A model loading that wasn't started from here: its row says Loading; the line over
    the models says only "It loads in about a minute." (`modelLook().more`; 0.0.16: "\<model> is loading (about a
    minute).").
  - The status card when something is wrong: its name on a line of its own, what to do under it, its button under
    both. Settings' computer row: its name and Try again on one line, its line under them. While the computer can't
    be reached, Settings dims the fence's and the models' rows (what the computer said before).
  - The strip, the card and every error give the same advice the same way: "Is Tailscale on, here and there?".
  - A sheet opens at its top, however far it was scrolled when it closed (the fence's sheet opened at its foot).
  - A chat row's Rename and Delete are hidden from VoiceOver and out of the tab order until the row is swiped open
    (`openRow()`, `closeRow()`).
  - Words: the fence's lead ("Everything agents run on the computer runs at low trust: it can read what you can, and
    Windows refuses any change it tries outside one folder ..."); "16 more paths outside it" (it said "Also 16 more");
    an endpoint PocketGod shares: "PocketGod on the computer shares this one and keeps its key: change it in
    PocketGod's settings there."; Endpoints: "Add one only if it isn't".

## In 0.0.16

- **The computer.** Every line says "the computer" where it said "your computer" ("My agent wants to run a command
  on your computer" read oddly); the setup's first step and the
  settings' group are headed "Computer". The one-line pitch on the first screen keeps "Your computer's models and
  agents, on your phone.". PocketGod's own messages to the phone say the same.
- **Allow once, seen to hold.** When agents ask before running a tool (`approval.request`), the tool's row (the one
  the question names by `tool_call_id`, else the last) stops spinning and counting: "Waiting for you", in amber, until
  you answer. Allow once: it runs from then, its time counted from the answer. Deny: "Denied", and it never ran (its
  agent then says it ended). A run that ends while one waits leaves it plain.
- **Thinking, folded, for agents too, as it comes**, each step's in a fold of its own in the chat:
  - A fold for each step of a turn, where that step's thinking came: thinking goes on in the step's fold until a tool
    or the answer comes after it, then the next step's opens a fold of its own.
  - Thinking agents send as it comes (`reasoning.delta`: PocketGod's own agent, from its model's
    `reasoning_content` or `<think>`) shimmers ("Thinking") as it comes, then says how long it took; a step's thinking
    sent at once (`reasoning.available`) is folded the same way.
  - A model whose chat template opens `<think>` itself starts its answer mid-thought and ends the thought with a lone
    `</think>`: the text shown so far leaves the answer for a fold when the tag comes, and no tag is shown. So is
    `<think>...</think>` at the start of agents' answers (0.0.15 folded it only in a chat with a model).
  - A chat from its history: each step's thinking in its fold before its tools, from `reasoning`, or
    `reasoning_content`, or the tags in its text; no tag left in an answer. A chat kept on the phone, the same.
  - `thinkSplitter()` in `app.js` reads the tags as the text comes (a piece that could be the start of a tag waits
    for the next one); `splitThought()` does a whole text.

- **Contour**, a seventeenth palette: a world drawn as its lines alone, white on black (`design.md`, the palettes);
  its interface grey, as Noir's.
- **No seam in what a ring reflects**, in any world (`design.md`, the scene).

## In 0.0.15: what was said twice

An awkwardness check of every screen and every state they show (the chats, a chat, New chat, the sheets, Settings,
the endpoints, the setup, the start notice; the model loading, none running, the fence failed, the computer out of
reach, no chats yet), focused on what is said twice. Each screen was pictured and its
words listed (the screen on top only), and each decision is kept by a check that fails on 0.0.14's page. One fact in
one place, one way to each action:

- Settings: "Connected" with no line under it (PocketGod's version is under About, its models a row of their own);
  the models' row in the computer's group, naming the one running; the palette's name no longer over the swatch
  marked; what endpoints are, said once, on their screen; one way to add one (the + in the bar is gone).
- New chat: "Fenced" only where some agents aren't (every agent the phone uses is fenced, as a rule).
- A chat: the box says "Message" (the bar names who it is with). Its sheet: the model one row to tap, Rename only
  once the name is changed.
- The model sheet: no line saying what the running model's row says.
- The chats: whose each chat is, only when they aren't all one endpoint's, and as "\<name> ·", not "\<name>:" (which
  read as if that agent had said the line after it).
- No line saying to tap what is a button or a row already ("Tap for what it found"), nor what a button says ("Start
  one to chat" beside Start). The fence's sheet never says its state twice (its lead under the headline's line).
- The scene: never greyed (`design.md`).

## Screens

- **Chats** (the first screen): Settings and New chat at the top; the status card (below: the one thing to know
  now, or the model, with Start when none runs; a tap opens the model sheet); every chat, newest first, from every
  endpoint, each with its name, when, and how it began, after "\<endpoint> ·" only when the chats are more than one
  endpoint's (shimmering rows while they come). Pull the list
  down to look again. Swipe a row left for Rename and Delete (Delete asks once more, "Sure?", then the row folds
  away); the row's words get narrower rather than covered. A chat deleted stays deleted (0.0.24: In 0.0.24, above),
  with a line under the chats while its agent on the computer is still to delete it.
- **A chat**: back (or swipe from the left edge), the chat's name and who it is with ("\<agent> · \<model>", the
  model's light beside it; a tap opens the chat's sheet), New chat. Under the bar, the strip (below) when something
  is in the way or the chat's model is coming up. Your messages on the right in blue, each saying what became of it
  (Sending, Sent, Sends when ... is ready, Not sent with Try again); the other side's turns: each step's thinking
  folded into one line ("Thinking" while it comes, then how long it took; 0.0.16: a fold for each step, before its
  tools, below), each tool as one line (what it ran, its time and a spinner, then a tick or a cross) that opens to
  what came back, the answer in a bubble, in Markdown (code with Copy, links to Safari, pictures shown), waiting with
  three dots, growing as it is written, Copy under it when done; when your agent asks before a risky command, its
  question inside the tool's row ("\<name> wants to run this on the computer", why, the whole command, Allow once,
  Deny; the row glows until answered), the row saying "Waiting for you" where its spinner and time would be (0.0.16:
  it spun and counted before, as if it already ran); Allow once starts it, its time from then; Deny marks it Denied;
  either way the question folds away (0.0.17); a note when a run stops or fails. New, at the foot, when more came below where you
  scrolled to. The box: the paperclip (photos and files, any number: `What goes with a message`, below), the message,
  Send, which is Stop while an answer comes. `/` at
  the start lists the skills; typing narrows them; a tap writes one in. What you were writing (or waiting) is kept
  when you leave the chat, and back in the box when you return. The box says "Message" (0.0.15: the bar names who
  it is with, so the box doesn't again).
- **New chat**: one agent and one model, as radios in two sections. Agent: the agents
  your computer shares or you added (PocketGod's own among them when it is on); "None" (the model alone) only when
  there is no agent at all. Model: the models PocketGod starts, by their launchers' names, the one running saying so;
  for PocketGod's own agent also the other models' servers PocketGod shares; for None, any model's server. The button
  says what happens: "Start chat", or "Start \<model> and chat" / "Switch to \<model> and chat" when the model picked
  isn't running (then it asks "Switch anyway?" while the running one is busy). Then the chat opens at once, as soon
  as the computer says it got it: the strip shows the model coming up, and a message written meanwhile waits for it.
  The last picks are picked again.
- **The chat's sheet**: its agent ("None" for the model alone) and its model, one row that opens the model sheet when
  the model is one PocketGod starts (0.0.15: no "Choose the model" row under it); for a model's server with several
  models, which one; its name, with Rename once it is changed (Return renames too); delete (a second tap; a chat
  with your agent is deleted there too).
- **The model sheet**: the launchers PocketGod on the computer may start (by their window titles), each a row with a
  radio: the radio is your pick, and the one running says so on the right ("Running", "Loading", "Resting",
  "Stopping", "Failed"). Start or Switch to your pick (Switch anyway while it is busy); Stop the model, shown only while
  one runs; both at the sheet's foot. A line over the models says only what their rows can't (loading, stopping,
  failed, resting, a note): not "is ready" when the running one's row says Running (0.0.15). A start or stop asked
  from here shows its steps, each ticked off as the computer says it is done (`A start, step by step`, below). It is looked at every 2 s while open, every second
  while a start goes on.
- **Settings**: Computer: how it is ("Connected" alone; or what is wrong, with Try again), its address
  (Change), the fence's row, Models (the model sheet; the one running by name, else how many) and Endpoints (0.0.31:
  here, no longer alone under Advanced); the phone key (Save key once a new one is typed; it checks it and says so);
  Background (six, the resting world among them: 0.0.31, Power saving's switch before); Colors (the swatch picked is
  marked: its name isn't over them again; drawn as the background chosen draws it); This phone (0.0.20: PocketGod's
  folder and its Downloads, each with where the Files app shows it, nothing to choose: `phone-files.md`; 0.0.25: the
  Terminal); the app's version and PocketGod's on the computer. Agents (0.0.18), under the phone key: a row for each, what its
  commands do (`In 0.0.18`).
  0.0.15 took out what Settings said twice: the version and the models' count under Connected, the palette's name, a
  second explanation of endpoints.
- **Each agent's screen** (0.0.18; Settings > Agents): a section for each of its settings, in the order it declares them, each
  with a line under it from its declaration. A pick or a wait: radios (Commands: "Ask about risky ones" or "Ask about
  each one", and "Allow all"; Allow once waits: 1 minute, 5 minutes, 15 minutes, 1 hour). Its tools: a switch each.
  Commands it refuses: each in a row with a red button to take it away, then a field, "Add one, like *git push*",
  with Add (Return adds too; the field empties, for another). Under them, when the changes count: "\<agent> starts
  again with these once it isn't working on anything: nothing it is doing is cut off." while a fenced agent waits for
  that, then nothing; "\<agent> uses these from its next start." for one not running; "In use from its next answer."
  for PocketGod's own. "Use the usual settings", shown once anything differs from them, asks "Tap again to use the
  usual settings", then takes the changes away. One with nothing declared says running PocketGod's setup on the
  computer brings them from its recipe. Every agent's ends with **On this phone** (0.0.25): a row for each thing of
  the phone's it may use, its name, and Off, Ask, On side by side (the camera Off and Ask); a tap sends it,
  and it holds from that agent's next request, with no new start (`phone-files.md`).
- **The Terminal** (0.0.25; Settings > This phone > Terminal): what ran in the phone's shell, by day, each line with
  who ran it and when, its folder and the command (a tap puts it back in the field), what it wrote, what it said
  wrong in red, its exit code when it failed; Clear at the top; the field at the foot after its folder, "help" in it
  while empty (`phone-shell.md`).
- **The ask sheet, the camera sheet, the recording sheet** (0.0.25): over whatever is open when one of the agents asks (`In
  0.0.25`, above). Each has no grip and no Done: its keys answer it.
- **Endpoints**: those PocketGod on the computer shares (its own agent among them) and those added here, each lit as
  it answers: a tap opens one; Add an endpoint, at the end of the list, adds one (0.0.15: the one way; the + in the
  bar is gone). Under them, what an endpoint is, said once. The models' own server is not among them: you choose
  the model, in the model sheet (`endpoints.md`).
- **An endpoint** (added on the phone): a name, an address (a path the computer's Serve shares, like `/agent`, or a
  whole `https://` address), a key if it asks for one (sent as `Authorization: Bearer`), Check (what it is: an
  agent, a model's server with its models), the model to use for a model's server, Delete.

No browser dialogs anywhere: every question is asked in the page.

## The status card and the strip: the first that applies

The status card (on top of the chats) and a chat's strip (under its bar) say the first of these that applies; with
nothing to say, the card shows the model (its light, its name, how it is), and the strip folds away. The strip is
only for a wait or a problem: the chat's bar already names the model with its light, so a ready model is never said
twice. When a start from this phone goes well, the card says Ready for 4.5 s; the strip folds away at once, the bar's
light ripples, and the phone taps.

| When | It says | Its button |
| --- | --- | --- |
| nothing at the address answers, three looks in a row (0.0.17) | Can't reach the computer; Is Tailscale on, here and there? | Try again |
| the door answers 502 (Serve, with PocketGod not running) | PocketGod isn't running on the computer | |
| no phone key / a wrong one | PocketGod on the computer needs your phone key / That phone key is wrong | Settings |
| in a chat: its endpoint not answering, turning its key away, or not a model or agent | in those words | Try again / Settings |
| in a chat with the model on the computer, none running (with no launchers to start one) | No model is running on the computer | |
| a start or stop asked from this phone, going on (the card: and Ready for 4.5 s when it went well) | the step it is at, with its time | Details (the model sheet) |
| the model on the computer: none running, starting, stopping, failed, a job holding the GPU | in plain words, from its launcher and status | Start / Model |

PocketGod on the computer is looked at every 15 s, the endpoints added on the phone every 30 s, and both when the
app comes back to the screen or the chats are pulled down.

## A start, step by step

Asked from the model sheet or New chat (`POST /pocket-god/models/start`, `pc-side.md`), then followed through
`GET /pocket-god/models` every second until it ends:

1. Sending to the computer, until it answers; 202 is "The computer got it" (a tick, the time it took).
2. Stopping the running one, while `doing.step` is `stopping` (only when one ran).
3. Starting the new one, while `doing.step` is `starting` (its launcher's window opening, until its port answers).
4. Loading it, while it runs and its status says `starting` ("It loads in ...", from the settings).
5. Ready: the steps tick off, a ripple goes out from its light, the ring flares, the phone taps back; the steps go a
   few seconds later. If the computer says it went wrong (`last.ok` false, newer than the start), the step it was at
   turns red with what it said.

A stop goes the same way (sending, stopping).

## Chats with agents

With `<base>` the endpoint's address (`/pocket-god/e/<id>` through PocketGod; the path or address added on the
phone otherwise). The routes are in `endpoints.md`.

1. A new chat: `POST <base>/api/sessions {}`. Your agent names it after its first answer.
2. A message: `POST <base>/v1/runs {"input", "session_id"}`; with photos, `input` is one message whose content is a
   text part and an `image_url` part per photo. Your message is drawn at once (Sending), Sent once your agent takes
   it, Not sent (why, and Try again) if it doesn't. While the chat's model is still coming up, it waits ("Sends when
   ... is ready") and goes once it is; several wait in order, each after the one before has its answer.
3. Its events as they come: `GET <base>/v1/runs/<run>/events?last_seq=<n>` (text, thinking, tools, approvals, the
   end), then the chat is read again (`/api/sessions/<chat>/messages`) and drawn from it.
4. Stop: `POST <base>/v1/runs/<run>/stop`. Allow once or Deny: `POST <base>/v1/runs/<run>/approval`.

Coming back: the run going on is kept (`live`). When its events stop without an end (the phone locked, the signal
lost), or the app comes back or opens afresh, it asks `GET <base>/v1/runs/<run>`: still going, it reads the events
again (from where it was; from the start after the app opened afresh, since a chat's history holds a run's answer
only once it ends); ended, it reads the chat again.

## The model a chat thinks with

Agents on your computer think with the model that runs there: picking a model in New chat starts or switches it
first. PocketGod's own agent can also think with another model's server PocketGod shares: the phone sends it with
each message (`"model": {"endpoint": "<id>"}` in `POST /v1/runs`), and its chat keeps it (`harness.md`). What a chat
was started with is kept on the phone too (`choices`), for its title and sheet.

## A model's chat (None: the model alone)

Only when there is no agent to choose. With the model on the computer (the models' own server, through PocketGod),
the chat is with whichever model runs: it is named after it, and listed by the model that answered it (kept with the
chat, `who`).

1. The models: `GET <base>/v1/models` (kept on the phone, `models`); the chat uses the one chosen.
2. A message: `POST <base>/v1/chat/completions {"model", "messages", "stream": true}` with the whole chat so far;
   photos as `image_url` parts.
3. The answer as it comes; thinking (`reasoning_content`, or `<think>...</think>` at the start) folded.
4. Stop ends the request; what came stays. Leaving the chat does not stop it. Each answer, whole or cut, is kept.

These chats live on the phone (`chats`, and `chat.<id>` for each), not on the computer.

## What goes with a message

The paperclip picks photos and files, any kind, any size, any number (0.0.17). Each picked file becomes a chip over the
box: a photo its picture, any other file its name and size. The chip's × takes it out. A photo is drawn at 1600 px at
most and goes in the message as JPEG (quality 0.85), for the model to see. A text file (UTF-8, no NUL in its first
8000 bytes) goes in it too, its first 100 kB at most, in a fence longer than any run of backticks in it.

In a chat with one of your agents, every file also goes to the computer, as soon as it is picked. PocketGod's door keeps it in
the work folder's `attachments/<yyyy-mm-dd>/` (`launch/uploads.py`), where agents in the fence can open it. In a chat
with a model alone, photos and text go in the message alone, and any other file (or a text file longer than 100 kB)
goes to the computer. A model reached without PocketGod (an address added on the phone) takes photos and text alone,
and a note says so for any other file.

Files go one at a time, in the order picked, 4 MB a request:

| Request | What it does |
| --- | --- |
| `POST /files` `{name, size, type}` | 201 `{id, have: 0}`; 507 `no_room` when the disk would keep less than 256 MB free |
| `PUT /files/<id>?at=<n>` | its bytes from `n`, written where they go; 200 `{have, done, path, name}`; 409 `{have}` when it has another count |
| `GET /files/<id>` | how much arrived: `{have, size, done, path, name}` |
| `DELETE /files/<id>` | a file taken out before it was whole: its part thrown away (a finished file is never deleted) |

Until it is whole, a file is `<name>.<id>.part` in that folder; whole, it takes its name (`<name> (2)` when that is
taken). A name loses any folder and the characters Windows refuses (`<>:"//|?*`), and a device's name gets a `_`
(`CON.txt` is `_CON.txt`). A piece may stall 60 s. Parts left more than two days are thrown away when the door
starts. When the computer can't be reached, a file waits, 1, 2, 4, 8, then 15 s at a time, asks how much arrived,
and goes on from there. After about two minutes it stops: its chip says "Didn't go: tap to try again". The door
restarted: it starts again from nothing. A file waiting its turn shows its size; the one going shows how far
("33% of 9.0 MB") and a bar along its foot.

A message sent before its files are there waits under its bubble, "Sending its files · 42%", and goes once they are
all there. One that didn't go: "Not sent: \<name> didn't reach the computer." with Try again. Its agent reads the
words, then a line for each file:

```
[File: clip.mov, 9.0 MB, on the computer: C:\...\_pocket-god-attachments\2026-12-16\clip.mov]
[Photo: IMG_0042.jpg, 2.4 MB, on the computer: C:\...\attachments\2026-12-16\IMG_0042.jpg]
[File: notes.txt, 680 bytes, on the computer: C:\...\attachments\2026-12-16\notes.txt]
```

then its text in a fence, with "(100 kB of it here: all of it is on the computer)" when it was cut. With photos alone
and no words, it asks "What is in this photo?" ("these photos"). The bubble, and the chat drawn again from its
history, show the photos and a chip for each file (its kind, its name, its size), never the lines (`userText()`, which
reads 0.0.16's `[File: <name>]` too). Files picked and not sent stay with the chat's draft while the app runs.

## Photos and pictures

- Photos: drawn at 1600 px at most and sent as JPEG (quality 0.85), any number (0.0.17; 4 a message before).
- Pictures in an answer: `MEDIA:<path>` (a file your agent made) is fetched from `/pocket-god/media` with the phone
  key and shown, when PocketGod on the computer shows pictures; Markdown pictures (`![...](https://...)`,
  `data:image/...`) as they are.

## Kept on the phone

Its storage for the computer's address (`pg.` before each name): `key` (the phone key), `palette` (the colours
picked), `endpoints` (those added here), `chats` and `chat.<id>` (models' chats), `models`, `open` (the chat open last), `live` (a run going
on), `lastEp`, `lastAgent` and `lastModel` (New chat's last picks), `choices` (the model each agent's chat was
started with), `connected` (connected once: no connecting screen again), `draft` (what was being written in a chat,
or waiting, when you left it), `back` (the background: `3d`, `rest`, `picture`, `gradient`, `plain`, `glow`),
`power` (0.0.19 to 0.0.30, Power saving's switch: carried into `back` once in 0.0.31, `rest` when it was on with the
3D world, and `false` from then), `deleting` (0.0.24: chats deleted here that
their agent on the computer is still to delete, `[{ep, chat, title, at}]`, 200 at most). Storage that fails keeps them in memory
only. For the page's session only (`sessionStorage`, 0.0.32): `pg.opened`, the launch picture has played. A new version installed over the old one keeps all of it (the app's own data); a new computer address starts
afresh, as another address's storage.
