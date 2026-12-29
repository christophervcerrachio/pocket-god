<div align="center">

<img src="docs/assets/icon.png" width="104" alt="PocketGod's app icon">

# PocketGod

**Your own computer's AI models and agents, on your iPhone or Android phone.**<br>
Self-hosted and private: everything stays between your phone and your computer, over your own Tailscale network.

[Get started](#-get-started) · [What it does](#-what-it-does) · [Apps](#-apps-inside-pocketgod) · [Docs](docs/README.md) · [Changes](CHANGELOG.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-2b7a4b)](LICENSE)
![iPhone: iOS 16+](https://img.shields.io/badge/iPhone-iOS_16%2B-111111?logo=apple)
![Android 10+](https://img.shields.io/badge/Android-10%2B-3ddc84?logo=android&logoColor=white)
![Your computer: Windows, macOS, Linux](https://img.shields.io/badge/your_computer-Windows_%C2%B7_macOS_%C2%B7_Linux-3776ab?logo=python&logoColor=white)
![Tailscale](https://img.shields.io/badge/link-Tailscale-242424?logo=tailscale&logoColor=white)
[![Support cerrach on Ko-fi](https://img.shields.io/badge/Ko--fi-Support_cerrach-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/cerrach)

<img src="docs/assets/hero.webp" width="820" alt="PocketGod on an iPhone 18 Pro and on a Galaxy S26 Ultra, each drawn as its maker shows it. On the iPhone, your agent asks before running a command, you tap Allow once, and its answer is written as you watch. On the Galaxy, a model is started from the phone, every step shown as the computer takes it">

</div>

PocketGod is a free, open-source phone app for the **local LLMs and AI agents you run on your own computer**. Chat with
them from anywhere, start and stop your models, and let your agents use your phone and build little apps on it, all
over your private [Tailscale](https://tailscale.com) network. No cloud, no account, no port open to the internet.

It has two parts: **the app** on your phone, and **PocketGod on your computer**, one small Python program that is your
phone's only way in. It works with any model server that speaks OpenAI's API, as most local ones do, and with any agent
that keeps chats and runs.

> [!NOTE]
> PocketGod is young (version 0.0.41): built first for one person's computer and phones, then shared. Expect rough
> edges, and say what you find in an issue.

## ✨ What it does

- 💬 **Chat with your agents and models.** Answers appear as they're written, each tool your agent uses shows as one
  line, and a risky command waits for your **Allow once**. Lock the phone and the work carries on at home.
- 🔌 **Start, switch and stop your models** from the phone, every step shown as your computer takes it.
- 🪄 **Apps inside PocketGod.** Your agent builds small web apps right inside the app, and you open them in a view of
  their own. [More](#-apps-inside-pocketgod)
- 📟 **Your phone, for your agents, as far as you let them**: its files and a terminal, where it is, its sensors, the
  networks, Bluetooth devices and NFC tags around it, which app talks to which server, a photo you take, a recording, a
  notification. Off, Ask or On, for each agent. [More](docs/phone-files.md)
- 🧱 **The fence** (Windows): every agent the phone uses runs sandboxed, able to change one work folder and nothing
  else, proven each time PocketGod starts. [More](docs/fence.md)
- 🤖 **Its own agent**, for whoever has none. [More](docs/harness.md)
- 🌌 **Seventeen worlds** behind the app, each a 3D scene of its own, ray-traced live on your phone.

<p align="center"><img src="docs/assets/screens.jpg" width="820" alt="Four screens, each on its own phone: Chats and New chat on an iPhone 18 Pro; the fence's proof, and This phone (Downloads, Apps, PocketGod, Terminal) in Settings, on a Galaxy S26 Ultra"></p>

### 🆕 New in 0.0.41

- **Agents see the plugin they make**: it is played on your computer at a phone's size, and installed once every play
  is clean. [More](docs/apps.md)
- **A tighter way in**: a request turned away can't leave a second one behind, and PocketGod's own web tool stays off
  your home network. [More](docs/pc-side.md)
- **Drive letters go when PocketGod closes**: before, they stayed until you signed out. [More](docs/fence.md)

Every version's changes: [CHANGELOG.md](CHANGELOG.md).

## 🚀 Get started

1. **Tailscale on both.** Install [Tailscale](https://tailscale.com/download) on your computer and your phone, signed in
   to the same account, with MagicDNS and HTTPS Certificates turned on in its admin console.
2. **PocketGod on your computer.** Download this repository
   ([zip](https://github.com/christophervcerrachio/pocket-god/archive/refs/heads/main.zip)) and run its setup:
   double-click `setup.cmd` on Windows, or run `sh setup.sh` on macOS or Linux. It asks only what you alone can answer
   and installs what's missing only when you say yes. Then open PocketGod (`play.cmd`, or `sh play.sh`): its window
   shows your phone key and a QR code. [The setup, in full](docs/setup.md)
3. **The app on your phone.** Build it for your phone from this repository, with no Xcode and no Android Studio:
   iPhone (iOS 16 or newer) with [TrollStore](https://github.com/opa334/TrollStore), Android (10 or newer) as
   an `.apk` you open. [How to build and install it](docs/building.md)
4. **Connect.** Scan the QR code in PocketGod's window with your phone's camera: PocketGod opens, connected. Or type
   your computer's address and the phone key.

Rather have your agent do it? Give any agent with a shell on your computer this:

```text
Read docs/setup-for-agents.md in this repository and set PocketGod up on this computer.
Run its setup (setup.cmd --check first), check each step as the guide says,
and ask me before anything that needs an administrator or installs something.
```

## 🪄 Apps inside PocketGod

Ask your agent for an app ("a timer for deep work", "a grocery list you keep for me") and it builds one right inside
PocketGod: a small web app in its Apps folder, which you open from the grid button beside the gear. Each runs in a view
of its own, with everything PocketGod has as far as you let it, and your agent can open it, use it and read its logs.
Nothing to move around by hand. PocketGod comes with no apps of its own: every one is made by your agent.
[How apps work](docs/apps.md)

<p align="center"><img src="docs/assets/apps.jpg" width="820" alt="Apps inside PocketGod, examples made for this picture: on an iPhone 18 Pro, Focus, a timer, open in its own view; on a Galaxy S26 Ultra, the Apps list: Focus running, Groceries, Plants and Weather"></p>
<p align="center"><sub>Examples, made for this picture: PocketGod comes with none.</sub></p>

## 🎨 Make it yours

<p align="center"><img src="docs/assets/palettes.jpg" width="820" alt="The seventeen worlds, as Settings, Colors names them: Gilded, a gold ring over a checkered floor at dusk; Ember, a ring of cooling lava over a lava field; Glacier, an ice ring over a frozen lake; Jade; Amethyst, a cut gem under a nebula; Sakura, a pearl ring over a pond; Abyss, on the seabed; Saffron, a rope of gold; Noir; Synthwave, a neon ring on the grid; Dune; Aurora, obsidian under the northern lights; Crimson, red lacquer and gold leaf under a blood moon; Rose Gold; Midnight; Matcha; Contour, the grid, its sun and its ring drawn as their lines alone, white on black"></p>

Seventeen worlds in **Settings › Colors**, each changing the scene behind every screen, with the app's colors to match.
To save battery, **Settings › Background** has a resting 3D world, still until you tilt the phone, and still
backgrounds in the palette's colors.

## 📚 Learn more

| To read about | Go to |
| --- | --- |
| The setup, by hand or by your agent | [setup.md](docs/setup.md), [setup-for-agents.md](docs/setup-for-agents.md) |
| Building and installing the apps | [building.md](docs/building.md), [android.md](docs/android.md) |
| Your phone for your agents, and its terminal | [phone-files.md](docs/phone-files.md), [phone-shell.md](docs/phone-shell.md) |
| Apps inside PocketGod | [apps.md](docs/apps.md) |
| The fence | [fence.md](docs/fence.md) |
| PocketGod on your computer, its settings, your models | [pc-side.md](docs/pc-side.md), [endpoints.md](docs/endpoints.md) |
| Everything else | [The docs](docs/README.md) |

Crash reports are the one thing the two phones do differently: the iPhone app reads them with nothing to set up, and an
Android phone needs one step from a computer, once (`adb shell pm grant app.pocketgod android.permission.READ_LOGS`).
[The steps](docs/android.md#crash-reports-a-computers-step-once) Apps inside PocketGod run in processes of their own on the
iPhone and on Android 13 and newer; on Android 10 to 12 they share PocketGod's, so one that crashes restarts its page.

## ❓ Questions

**Can I use my computer's local LLMs from my phone?** Yes, that's what it's for: any model server on your computer
that speaks OpenAI's API, as most local ones do, from an iPhone on iOS 16 or newer or an Android phone on Android
10 or newer.

**Does anything go through the cloud?** No. PocketGod has no server and no account: your phone talks to your computer
over Tailscale's encrypted network of your own devices.

**Do I have to open a port on my router?** No. PocketGod on your computer listens on 127.0.0.1 alone; your phone
reaches it through Tailscale, at a private HTTPS address on your own devices' network, and your phone key is checked
on every request. Nothing faces the internet.

**What does my computer need?** Windows, macOS or Linux, with Python 3.10 or newer, Tailscale and a model server.
To build the apps as well: Node.js 22 or newer and the tools [building.md](docs/building.md) names.

**Do I need a Mac, Xcode or an Apple developer account?** No. The iPhone app is built with LLVM alone and installed with
TrollStore.

**Can my agents damage my computer?** On Windows, every agent the phone uses runs in the fence and can write only to its
work folder. Elsewhere the fence isn't there yet, and PocketGod says so.

**How do I update?** Get the new version of this repository and open PocketGod again; build the apps again and install
them over the old ones. Your settings and chats stay.

**Is this the Pocket God game?** No. That's Bolt Creative's island game from 2009, with no tie to this one:
PocketGod, one word, is a phone app for the models and agents on your own computer.

## 📜 License

[MIT](LICENSE).

<sub>[Changes](CHANGELOG.md) · [Docs](docs/README.md) · [Almanac](docs/almanac/README.md)</sub>
