<div align="center">

<img src="docs/assets/icon.png" width="104" alt="PocketGod's app icon">

# PocketGod

**Your own computer's AI models and agents, on your iPhone or Android phone.**<br>
Self-hosted and private: everything stays between your phone and your computer, over your own Tailscale network.

[Quick start](#-quick-start) · [Get the app](#-get-the-app) · [Set it up with your agent](#-set-it-up-with-your-agent) · [How it works](#-how-it-works) · [Docs](docs/README.md) · [Changes](CHANGELOG.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-2b7a4b)](LICENSE)
![iPhone: iOS 16+](https://img.shields.io/badge/iPhone-iOS_16%2B-111111?logo=apple)
![Android 10+](https://img.shields.io/badge/Android-10%2B-3ddc84?logo=android&logoColor=white)
![Your computer: Windows, macOS, Linux](https://img.shields.io/badge/your_computer-Windows_%C2%B7_macOS_%C2%B7_Linux-3776ab?logo=python&logoColor=white)
![Tailscale](https://img.shields.io/badge/link-Tailscale-242424?logo=tailscale&logoColor=white)
[![Support cerrach on Ko-fi](https://img.shields.io/badge/Ko--fi-Support_cerrach-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/cerrach)

<img src="docs/assets/hero.webp" width="820" alt="PocketGod on an iPhone 18 Pro and on a Galaxy S26 Ultra, each drawn as its maker shows it. On the iPhone, your agent asks before running a command, you tap Allow once, and its answer is written as you watch. On the Galaxy, a model is started from the phone, every step shown as the computer takes it">

</div>

PocketGod is a free, open-source phone app for the **local LLMs and AI agents you run on your own computer**. Chat with
them from anywhere, start and stop your models, and let your agents work on your computer inside a sandbox, all over
your private [Tailscale](https://tailscale.com) network. No cloud, no account, no port open to the internet.

It has two parts: **the app** on your phone, and **PocketGod on your computer**, one small Python program (nothing to
install) that is your phone's only way in. It works with any model server that speaks OpenAI's API, as most local model
servers do, and with any agent that keeps chats and runs. Nothing in it is tied to one model or one agent.

> [!NOTE]
> PocketGod is young (version 0.0.30): built first for one person's computer and phones, then shared. Expect rough
> edges, and say what you find in an issue.

### 🆕 New in 0.0.30

- **Apps inside PocketGod**: your agent makes web apps right inside PocketGod (or sends a folder from your computer),
  and you open them from the new Apps button, each in its own view, and put them away when you like.
  [How](#-apps-inside-pocketgod)
- **Everything PocketGod has, in each app**: the phone's tools, the terminal, web requests, files, the other apps, and
  your own models on your computer, each as you allow it, app by app.
- **Your agent drives them**: it reads what an app shows, taps, types and runs code in it, and reads its logs, which
  stay with the app inside PocketGod: nothing to move by hand.

New in 0.0.29: your agent's helpers in the chat, and writing while it answers.

<details><summary>0.0.29 in full</summary>

- **See your agent's helpers**: when your agent hands work to helpers (subagents), the chat shows a card with a row for
  each: its task, how long it has worked, then what it found. Helpers that work on in the background after the answer
  are followed too, counted by the badge over every screen, and the card says when they are done.
- **Write while it answers**: the box stays open. Empty, the button is Stop; once you type, it is Send, and a tap
  steers the answer with your words (your agent reads them at its next step, if it takes steering). Hold it for Queue (send when the answer
  is done) and Stop and send.

</details>

New in 0.0.28: crash reports for your agents, what's still working at a glance, battery-saving backgrounds.

<details><summary>0.0.28 in full</summary>

- **Crash reports for your agents**: when an app won't open (one your agent made, say), your agent reads why, with
  `phone_crashes` or `crashes` in the terminal. The one thing the two phones do differently: Android needs a computer's
  one-time step first. [How](#-crash-reports)
- **What's still working, at a glance**: a small badge over every screen while anything works in the background (a
  helper your agent started, a command run with `&`, a request on the phone); tap it for the list, how long each has
  run, and Stop.
- **Backgrounds that save battery**: beside the 3D world, a picture of it, a gradient, a plain color and a soft glow,
  none drawn frame by frame and none reading the phone's motion. [How](#-make-it-yours)
- **No more endless "thinking"**: an answer whose connection died quietly (the phone locked while it asked you
  something) is looked up after 30 s and shown.

</details>

New in 0.0.27: the same phone on an iPhone and on Android; one iPhone app, for TrollStore.

<details><summary>0.0.27 in full</summary>

- **The same phone on an iPhone and on Android**: your agents and the terminal get the same readings from both, field
  for field. The iPhone now gives the Wi-Fi networks around it, the connection in use with its DNS, light, proximity
  and free memory; Android counts steps from midnight. What only one phone could give is left out on both.
  [How](docs/phone-files.md#what-each-agent-may-use-0025)
- **One iPhone app, for TrollStore**, signed with the entitlements that give it all this, still in its sandbox.
  Sideloading with an Apple ID can't give them, so it is no longer served. [How](#iphone)

</details>

New in 0.0.26: the phone's terminal is a whole shell (bash's language, 152 commands); every sensor of the phone for
your agents (its network, the Bluetooth devices around it, NFC tags, steps, memory); a web request gives every header.

<details><summary>0.0.26 in full</summary>

- **The phone's terminal is a whole shell**, still inside PocketGod's own folder: functions, arrays, `case`, `[[ ]]`,
  `for ((...))`, jobs, traps, `set -euo pipefail`, every `${...}` form, and 152 commands, `bc`, `dig`, `join`, `split`
  and `cal` among the new ones. 187 of 189 test scripts print what bash prints. [How](docs/phone-shell.md)
- **Every sensor of the phone**, for your agents and in the terminal, each with its own Off, Ask or On: its network
  (connections and addresses, the Wi-Fi it is on; on Android the Wi-Fi around it), the Bluetooth devices around it,
  an NFC tag you hold to it, its steps and memory. [How](docs/phone-files.md#what-each-agent-may-use-0025)
- **Two iPhone apps**: the one you know, and one for TrollStore with three entitlements only TrollStore can give
  (the Wi-Fi's name, NFC tags, more memory), still in its sandbox.

</details>

New in 0.0.25: a terminal on your phone; your phone for your agents, as far as you let each one (where it is, its
sensors, a web request from it, a photo you take, a recording, a notification, opening a link or a file); an app to
install goes to the phone as a file. New in 0.0.24: any file to your phone (an app's .ipa or .apk, a picture, a zip,
up to 100 MB); a chat you delete stays deleted; power saving that saves.

Seventeen worlds behind the app, each its own sky, floor, ring and particles. [See them](#-make-it-yours)

All changes: [CHANGELOG.md](CHANGELOG.md).

## ✨ What it does

- 💬 **Chat with your agents and models.** Answers stream as they're written, thinking is folded away, each tool your
  agent uses shows as one line, and a risky command waits for your **Allow once**. Lock the phone and the work carries
  on at home; the answer is there when you come back.
- 🔌 **Start, switch and stop your models** from the phone, by their launchers' names, every step shown as your
  computer takes it.
- 🧱 **The fence** (Windows): every agent the phone uses runs at low trust with a write-restricted token. It reads as
  you do and changes **nothing** outside one work folder: no writing, deleting or renaming anywhere else. PocketGod
  proves it at each start, from inside. [More](docs/fence.md)
- 📂 **Your phone's files**: agents read PocketGod's own folder on your phone and write only in its Downloads.
  [More](docs/phone-files.md)
- 📟 **Your phone, as far as you let them**: a terminal on the phone's files, where it is, its sensors, its network,
  the Bluetooth devices and NFC tags around it, a web request, a photo you take, a recording, a notification: Off,
  Ask or On for each agent. [More](docs/phone-shell.md)
- 📎 **Send anything with a message**: photos, videos, documents, any size, any number. Each goes to your computer as
  you pick it, picking up where it stopped if the connection drops, for your agents to open there.
- 🤖 **Its own agent**, for whoever has none: your model, your files, your skills, the web and commands (those two ask
  you first). [More](docs/harness.md)
- 🌌 **Make it yours**: seventeen worlds, each its own scene behind the app (sky, floor, the ring and what drifts
  through it), with the app's colors to match. [See them](#-make-it-yours)
- 📱 **iPhone and Android**, the same app on both, each built for the phones you name.

<p align="center"><img src="docs/assets/screens.jpg" width="820" alt="Four screens, each on its own phone: Chats and New chat on an iPhone 18 Pro; the fence's proof, and Power saving and This phone (Downloads, PocketGod, Terminal) in Settings, on a Galaxy S26 Ultra"></p>

## 📦 Get the app

The apps aren't handed out ready-made: you build each one from this repository for the phone you name, so it is made
for your phone's model and its iOS or Android version.

| For | What you make | How |
| --- | --- | --- |
| iPhone, iOS 16 or newer | `dist/PocketGod-0.0.30.ipa`, for your iPhone and its iOS | [Name it in `devices.json`](#-built-for-your-phone), then `npm run build` and `npm run ipa` (LLVM 15 or newer; no Mac, no Xcode). Then [sideload it](#iphone) |
| Android 10 or newer | `dist/PocketGod-0.0.30.apk`, for your phone and its Android | Name it in `devices.json`, then `npm run build` and `npm run apk` (the Android SDK's build tools and a JDK; no Android Studio). Then [install it](#android) |
| Your computer: Windows, macOS or Linux | This repository ([zip](https://github.com/christophervcerrachio/pocket-god/archive/refs/heads/main.zip), or `git clone`) | Python 3.10 or newer; nothing to install |

How, step by step: [Building from source](#-building-from-source) and [docs/building.md](docs/building.md).

## 🚀 Quick start

> [!TIP]
> **The quick way: run the setup.** Download this repository and open its folder. On Windows, double-click
> `setup.cmd`; on macOS or Linux, run `sh setup.sh`. It asks only what you alone can answer: which folder agents may
> read, what they must never read, and the one folder they may write in. It finds the rest, and installs what's missing
> only when you say yes: Python, a model and the engine that runs it, Tailscale and its Serve. Then it shows your phone
> key and writes a report of what it found and did. Run it again any time. Details:
> [docs/setup.md](docs/setup.md). Or give any agent on your computer the [prompt below](#-set-it-up-with-your-agent).

By hand:

1. **Tailscale on both.** Install [Tailscale](https://tailscale.com/download) on your computer and on your phone, and
   sign in to the same account on both. In Tailscale's admin console, under **DNS**, turn on **MagicDNS** and **HTTPS
   Certificates**.

2. **A model server on your computer.** Start any server that answers OpenAI's API, then check that it does:

   ```sh
   curl http://127.0.0.1:8080/v1/models     # your server's port
   ```

3. **PocketGod on your computer.** Download this repository and open its folder.
   - **Windows:** double-click `play.cmd`. Coming from PocketGod 0.0.12 or before, its window may say the fence needs
     an administrator: double-click the `fence-admin.cmd` it names, once; Windows asks for permission, and your agents
     start a few seconds later.
   - **macOS or Linux:** run `sh play.sh` (or `python3 launch/serve.py`).

   Its window stays open while you use PocketGod; it is your phone's way in, and only that (no page, no browser tab).
   At every start it shows:
   - your **phone key**: you'll type it in the app once;
   - your computer's address on your tailnet (like `my-pc.tail1234.ts.net`), and whether Tailscale shares PocketGod
     yet;
   - a **QR code** to pair your phone instead: scan it with the phone's camera and PocketGod opens, connected (it works
     once, within 10 minutes; type `pair` for another).

   The first time, it also finds the model servers already running and adds them to its settings.

4. **Share it on your tailnet.** Once, in a terminal opened **as administrator** (macOS and Linux: with `sudo`):

   ```sh
   tailscale serve --bg --set-path=/pocket-god 8095
   ```

   This shares PocketGod with your own devices only, never the internet. PocketGod's window prints this line whenever
   it's missing.

5. **The app on your phone.** Build it for your phone ([how](#-get-the-app)), then install it: [iPhone](#iphone) or
   [Android](#android).

6. **Connect.** Open the app, type your computer's address (`my-pc.tail1234.ts.net`), then the phone key. Settings says
   **Connected**, and **New chat** lists your agents and models.

## 🤖 Set it up with your agent

PocketGod comes with a guide written for agents: [`docs/setup-for-agents.md`](docs/setup-for-agents.md). Give any agent
with a shell on your computer this prompt:

```text
Read docs/setup-for-agents.md in this repository and set PocketGod up on this computer.
Run its setup (setup.cmd --check first), check each step as the guide says,
and ask me before anything that needs an administrator or installs something.
```

## 📱 Install the app

### iPhone

The `.ipa` you built (`dist/`) installs on the iOS your [`devices.json`](#-built-for-your-phone) names and newer,
with [TrollStore](https://github.com/opa334/TrollStore): open it there. It is signed with entitlements only TrollStore
keeps (the Wi-Fi's name and the networks around it, NFC tags, the light sensor, more memory), so your iPhone gives your
agents what an Android phone does. It runs in its sandbox, like an app from the App Store, so a new version installs
over the old one with your settings and chats kept. A tool that signs with an Apple ID (Sideloadly, AltStore) can't
give those entitlements, so PocketGod no longer serves one.

### Android

1. Copy the `.apk` you built (`dist/PocketGod-0.0.30.apk`) to the phone (a cable, a cloud drive, or the phone's
   browser).
2. Open it. Android asks once to let that app (Files, or the browser) install apps: allow it.
3. Install, and open **PocketGod**.

A new version, built with the same key (kept beside this repository's folder: [docs/building.md](docs/building.md)),
installs over the old one and keeps your settings.

## 🔗 Connect the app

- The first time, scan the QR code in PocketGod's window with your phone's camera: PocketGod opens, connected. The
  code works once, within 10 minutes (`pair` in the window makes another), and the app trades it for the phone key
  over Tailscale.
- Or type them: the app asks for your computer's address, looks for PocketGod there, then asks for the phone key
  (checked as you type its last character).
- **Settings** shows your computer's state, the fence, the phone key, your agents (what each may do without asking
  you), Colors, your phone's files and the endpoints. **Change address** is there too.
- Need the key again? Type `key` in PocketGod's window. `new key` makes another; the old one stops working.
- Away from home, keep Tailscale on, on the phone. When the app can't reach your computer, it says whether this phone's
  Tailscale is the one that's off.

## 🧠 Your models and agents

PocketGod's settings are one file, `pocket-god.json`, in its own folder (`~/.pocket-god`; the window shows where), with
its keys in `keys/` beside it. Everything in it is optional; [`docs/pc-side.md`](docs/pc-side.md) has every field.

| You have | What PocketGod does with it |
| --- | --- |
| A model server (OpenAI's API) | Found by itself on the usual ports, or listed under `endpoints`. Type `find` in the window to look again |
| Scripts that start your models | `models.find`: the phone starts, switches and stops models by their names |
| A folder of skills | `skills`: type `/` in a message to pick one |
| Agents with chats and runs | Run inside the fence (Windows), started by PocketGod itself: `fence.agents` ([docs/fence.md](docs/fence.md)) |
| No agent at all | `harness`: PocketGod's own agent ([docs/harness.md](docs/harness.md)) |

What each agent may do without asking you is set on the phone, in **Settings, Agents**: its commands (asked about, or
all allowed), its tools, the commands it always refuses, and how long Allow once waits. PocketGod keeps your choices
in `agents.json` beside its settings; each agent in the fence starts again with them once it isn't working on anything
([docs/pc-side.md](docs/pc-side.md#what-each-agent-may-do-0018)).

## 🧱 The fence (Windows)

A guardrail that doesn't depend on which agent you use. Each agent the phone uses, and everything it starts, runs
with two locks Windows itself keeps: **low trust** (the level browsers' sandboxes use) and a **write-restricted
token** whose one way to write leads to the work folder you name. It reads as you do, and it can change nothing else:
not `AppData\LocalLow`, not temp, not your documents, not another drive, not the registry, not PocketGod's own
settings, and it can't delete or rename your files (only the few files each agent's own settings name: below). It can't
read PocketGod's keys.

- **Proven at each start.** From inside the fence, PocketGod tries every one of those places, making and deleting
  nothing there: each must refuse, and the work folder must take a file. Until then agents stay off, and the window
  and the phone say what wasn't refused, and what the fence can't do.
- **The phone uses only fenced agents.** Any agent outside the fence shows as **Not fenced** and can't be picked.
- **What each agent needs beyond it, named.** One whose own programs must read the folders they run from (a
  Python of its own that its installer made private), find their packages beside its data, take a lock in its
  install, or be started from a drive letter (LLVM's compilers, which stop as they start in the fence when started
  by their long path) says so in its settings (`links`, `reads`, `writes`, `drives`). PocketGod does exactly that
  before it starts, the window lists every path the fence may then change outside the work folder, and the phone's
  fence sheet says how many. ([More](docs/fence.md))
- **On the phone**, the fence's sheet puts its status first, then the one folder agents can change, then every try
  from inside, in groups.
- **What agents never read.** Paths you name (keys, signing files, recovery codes) are labelled so nothing at low
  trust can read them. PocketGod itself never opens, lists or copies them, and leaves them out of everything agents are
  told. Agents are told the names at the top of the folder they may read at each start, so they need not list it.

```json
"fence": {
  "write": "C:/agents/pocket-god-work",
  "read": ["C:/agents"],
  "off_limits": ["C:/agents/keys"],
  "agents": [{
    "name": "My agent",
    "start": ["C:/path/to/agent.exe", "serve"],
    "home": "my-agent",
    "env": {"AGENT_PORT": "<<port>>", "AGENT_KEY": "<<key>>"},
    "ready": "/api/sessions?limit=1"
  }]
}
```

Nothing to set up as administrator. Coming from PocketGod 0.0.12 or before, the first start takes the old fence's
permission entry off what it was let into, and may ask you once to double-click the `fence-admin.cmd` it names (where
an administrator owns the files). If another app's sandbox entry keeps the fence from listing a folder you let it
read, the window says so; typing `fence list` there lets it. Details: [docs/fence.md](docs/fence.md).

## 📂 Your phone's files

In the app's **Settings**, under **This phone**:

- **Downloads**, inside PocketGod's own folder: where your agents write files for you.
- **Apps**, inside it too: the apps PocketGod houses, a folder each, which your agents write as well.
  [More](#-apps-inside-pocketgod)
- **PocketGod**, its own folder, which your agents read: On My iPhone › PocketGod in an iPhone's Files app; on
  Android, a place called PocketGod in its Files app and in any app's file picker. Put a file there to hand it to
  them.
- **Terminal**: the shell built into PocketGod on those folders. What your agents run in it shows here as it
  runs, and you can type your own (`help` lists the commands). [More](docs/phone-shell.md)

Nothing to set up, and nothing else on the phone is shared unless you let your agents use it. Your agents get tools to
list, read and write (in Downloads and Apps), send a file of any kind from the computer into Downloads (an app to install,
a picture: up to 100 MB), and run commands in the terminal. They work while PocketGod is open on the phone.
[More](docs/phone-files.md)

### 📟 What else each agent may use

In **Settings › Agents › \<your agent> › On this phone**, each of these is **Off**, **Ask** or **On** for that agent:

| | What it gives your agent | Usual |
| --- | --- | --- |
| Files | The tools above | On |
| Terminal | Commands in the phone's shell | On |
| Location | Where the phone is, once | Ask |
| Sensors and battery | How it is held, its compass, air pressure, steps, battery, storage, memory | On |
| Network and Wi-Fi | Its connections and addresses, the Wi-Fi it is on, its mobile network (Android: the Wi-Fi around it too) | Ask |
| Bluetooth | The Bluetooth devices around it | Ask |
| NFC tags | A tag you hold to the phone (an iPhone: the TrollStore app) | Ask |
| Web requests | A request made from the phone (your home network, a site that sees the phone) | Ask |
| Camera | A photo you take (Off or Ask: you always take it) | Ask |
| Microphone | A recording, up to 2 minutes | Ask |
| Notifications | A notification now, or later | On |
| Opening links and files | A link opened, or a file in the share list (an app to install: pick TrollStore, or Android's installer) | Ask |
| Crash reports | The phone's crash reports, read only (Android: after the step below) | Ask |
| Apps | Making apps inside PocketGod and using them: opening one, reading its screen, tapping and typing in it, its logs | On |

On **Ask**, the phone shows who asks and what, with **Allow**, **Always allow** and **Don't allow**. iOS and Android
also ask once themselves, the first time the app uses the camera, the microphone, where the phone is, Bluetooth or
your steps.
[More](docs/phone-files.md#what-each-agent-may-use-0025)

### 🧯 Crash reports

When an app on your phone won't open, your agent can read why: `phone_crashes` lists the phone's crash reports,
newest first, and reads one (`crashes` in the terminal does the same). Nothing there can be changed.

- **iPhone**: nothing to do. The TrollStore app reads iOS's crash folder through a read-only exception for that
  folder alone; the rest of its sandbox is as it was.
- **Android**: Android lets an app read other apps' crashes only once a computer has allowed it. This is the one thing
  the two phones do differently. Once, with the phone plugged into a computer by USB:
  1. On the phone: **Settings › About phone**, tap **Build number** seven times, then **Settings › System › Developer
     options › USB debugging** on.
  2. On the computer, [Android's platform tools](https://developer.android.com/tools/releases/platform-tools)
     (`adb`), then:
     ```
     adb devices
     adb shell pm grant app.pocketgod android.permission.READ_LOGS
     ```
     The phone asks once to allow the computer: allow it. Then open PocketGod again.
  3. USB debugging can go off again; the permission stays until PocketGod is uninstalled.

## 🪄 Apps inside PocketGod

PocketGod houses apps of its own: web apps (HTML, CSS, JavaScript) in its **Apps** folder, made by your agent or by
you. Tap the grid button beside the gear to see them, and one to open it in its own view. Back keeps it running; its
page (the "more" button) reloads it, unloads it, shows its logs, picks the model it asks, sets what it may use, and
removes it (to PocketGod's Trash).

- **Making one**: ask your agent for an app. It writes the files into `Apps/<name>/` on the phone, or sends a folder
  from your computer (`phone_app_install`). An app is an `app.json` (its name, version, icon) and its pages.
- **What an app can do**: everything PocketGod can, through `window.pocketgod`: the phone's tools, the terminal, web
  requests made by the phone, files, the other apps, and your models on your computer (`pocketgod.ask`). Each app has
  its own **May use** list, Off, Ask or On, set at first as for your agents; its own folder is always its own.
- **Your agent uses them**: it lists them, opens one, reads its screen, taps and types in it, runs code in it, and reads
  its logs (`phone_apps`, `phone_app`, `phone_app_look`, `phone_app_do`, `phone_app_logs`). An app's logs stay in its
  folder (`logs/`): its console, its errors, anything that failed to load.
- **Each in its own view**: an app runs at its own address, so it never sees PocketGod's page or key, and one that
  crashes takes nothing else with it.

[More](docs/apps.md)

## 🎨 Make it yours

<p align="center"><img src="docs/assets/palettes.jpg" width="820" alt="The seventeen worlds, as Settings, Colors names them: Gilded, a gold ring over a checkered floor at dusk; Ember, a ring of cooling lava over a lava field; Glacier, an ice ring over a frozen lake; Jade; Amethyst, a cut gem under a nebula; Sakura, a pearl ring over a pond; Abyss, on the seabed; Saffron, a rope of gold; Noir; Synthwave, a neon ring on the grid; Dune; Aurora, obsidian under the northern lights; Crimson, red lacquer and gold leaf under a blood moon; Rose Gold; Midnight; Matcha; Contour, the grid, its sun and its ring drawn as their lines alone, white on black"></p>

Seventeen worlds in **Settings, Colors**. Each palette changes the scene behind every screen: its sky (dusk, clouds,
hills, a nebula, the northern lights, the sea from below), its floor (a checkerboard, a lava field, a frozen lake, a
pond, the seabed, dunes, tatami), the ring's material (gold, lava, ice, jade, a cut gem, glass, neon, obsidian, pearl,
red lacquer with gold leaf) and what moves through it (embers flung off the spinning ring, snow, petals, bubbles,
fireflies, shooting stars); one, Contour, is drawn as its lines alone. The scene is ray-traced live on your phone's graphics chip, and the app's colors follow
the world, every word kept readable. Always night, always dark.

To save battery, **Settings › Background** has, beside the 3D world, four still ones in the palette's colors: a
picture of the world, a gradient, a plain color and a soft glow (a slow light the screen draws by itself). None is
drawn frame by frame, and the phone's motion isn't read.

## 🔄 Updating

- **Your computer:** get the new version of this repository (`git pull`, or a new zip), then close PocketGod's window
  and open it again. Your settings and keys stay in its own folder.
- **iPhone:** build the new `.ipa` (your `devices.json` kept) and install it over the old one.
- **Android:** build the new `.apk` and install it over the old one.

## 📲 Built for your phone

Name your phones, their models and their iOS or Android versions, in [`devices.json`](devices.json), beside
`package.json`, then [build](#-building-from-source):

```json
{
  "iphone": { "model": "iPhone 12", "ios": "16.6.1" },
  "android": { "model": "Pixel 6", "android": "13", "webview": "" }
}
```

- **The iPhone app** installs on that iOS and newer, and its code is built for it. **The Android app** installs on that
  Android version and newer.
- **The page** uses only what those phones' browsers have: the build stops, naming the file and line, when it reaches
  for more. `webview` is your Android System WebView's Chrome version, if you know it.
- **Settings, About** says what the app was built for; on an older iPhone the 3D scene starts smaller.
- The oldest: iOS 16.0 and Android 10. Leave a phone out and its app is built for the oldest.

If the app ever can't start on a phone, it says why instead of showing a blank screen, and offers to open without its
3D scene; the iPhone app does that by itself when the page stays silent.

## 🔨 Building from source

| Command | Makes | Needs |
| --- | --- | --- |
| `npm run build` | `dist/index.html`: the page, one file | Node.js 22 or newer |
| `npm run ipa` | `dist/PocketGod-<version>.ipa`, and the TrollStore one where rcodesign is | LLVM 15 or newer (`clang`, `ld64.lld`), rcodesign for the TrollStore one: no Mac, no Xcode |
| `npm run apk` | `dist/PocketGod-<version>.apk` | The Android SDK's build tools and a JDK: no Android Studio |

See [docs/building.md](docs/building.md).

## 🧩 How it works

```mermaid
flowchart LR
  phone["📱 PocketGod app<br/>iPhone or Android"] -- "HTTPS over your tailnet" --> serve["Tailscale Serve<br/>/pocket-god"]
  serve --> door["PocketGod on your computer<br/>launch/serve.py<br/>the phone key, checked"]
  door --> models["Model servers<br/>OpenAI's API"]
  door --> launchers["Model launchers"]
  door --> own["PocketGod's own agent"]
  door --> fence["🧱 The fence (Windows)<br/>agents, sandboxed"]
  fence -. "the phone's files" .-> phone
```

- **The app** is one page (`src/`), built into one file and carried by a tiny native app (`ios/app.c`, in C, built
  without Xcode; `android/`, built without Android Studio). It opens the page as if from your computer's address, so
  everything it asks for goes there, over Tailscale.
- **PocketGod on your computer** (`launch/`, Python's standard library only) is the door: every request carries the
  phone's key, and only what its settings name is passed on.

[The docs](docs/README.md) explain each part.

## ❓ Troubleshooting

| What you see | What to do |
| --- | --- |
| "Can't reach your computer" | Tailscale is off on the phone or the computer, or step 4 wasn't run |
| "PocketGod isn't running" | Open `play.cmd` (or `sh play.sh`) again, and leave its window open |
| "The phone key is wrong" | Type the key the window shows (`key` shows it again); `new key` makes another |
| No models in New chat | Start your model server, then type `find` in PocketGod's window |
| The window: the fence needs an administrator | Double-click the `fence-admin.cmd` it names, once, and say yes when Windows asks |
| The window: "The fence is NOT ready" | It names what wasn't refused; agents stay off until the fence holds ([docs/fence.md](docs/fence.md)) |
| The window: "It can't list ..." (another app's sandbox entry) | Type `fence list` in the window to let the fence list those folders; `fence unlist` takes it back |
| Your agent shows "Not fenced" | Start it inside the fence (`fence.agents`), or set `"required": false` |

More: [docs/setup-for-agents.md](docs/setup-for-agents.md#when-something-is-off).

## 💬 Questions

**Does anything go through the cloud?** No. PocketGod has no server and no account. Your phone talks to your computer
over Tailscale's encrypted network of your own devices, and PocketGod on your computer passes requests only to the
endpoints its settings name.

**Which model servers work?** Any that answers OpenAI's API (`/v1/models` and `/v1/chat/completions`), as most local
model servers do. PocketGod finds the ones running on the usual ports by itself.

**Do I need a Mac, Xcode or an Apple developer account?** No. The iPhone app is built without Xcode, with LLVM alone,
and signed by rcodesign for TrollStore, which installs it on your iPhone.

**Does it work away from home?** Yes: wherever your phone and your computer are both on your tailnet, and your computer
is awake with PocketGod's window open.

**Can my agents damage my computer?** On Windows, every agent the phone uses runs in the fence: it can write only to its
work folder, and PocketGod proves that at each start. Elsewhere the fence isn't there yet, and PocketGod says so. Its
own agent asks you before each command and each web page it opens, unless you tell it not to.

**Does it need an administrator?** Once: for `tailscale serve` (step 4). On a Windows computer that ran PocketGod
0.0.12 or before, its window may ask once for `fence-admin.cmd`, which takes the old fence's entry off a folder an
administrator owns (often Python's). Everything else runs as you.

**Is it free?** Yes, under the MIT license.

## 📜 License

[MIT](LICENSE).

<sub>[Changes](CHANGELOG.md) · [Docs](docs/README.md) · [Almanac](docs/almanac/README.md)</sub>
