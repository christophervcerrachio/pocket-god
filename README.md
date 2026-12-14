<div align="center">

<img src="docs/assets/icon.png" width="112" alt="PocketGod's icon: a glowing gold ring">

# PocketGod

**The models and agents on your computer, in your pocket. Private, over your own Tailscale network.**

[Quick start](#-quick-start) · [Set it up with an agent](#-set-it-up-with-an-agent) · [Download](#-download) · [Docs](docs/README.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-2b7a4b)](LICENSE)
![iPhone: iOS 16.4+](https://img.shields.io/badge/iPhone-iOS_16.4%2B-111111?logo=apple)
![Android 10+](https://img.shields.io/badge/Android-10%2B-3ddc84?logo=android&logoColor=white)
![Your computer: Python 3.10+](https://img.shields.io/badge/your_computer-Python_3.10%2B-3776ab?logo=python&logoColor=white)
![Tailscale](https://img.shields.io/badge/link-Tailscale-242424?logo=tailscale&logoColor=white)
![100% local](https://img.shields.io/badge/100%25-local-8a3d04)
![No account](https://img.shields.io/badge/no-account-555555)

<img src="docs/assets/hero-ring.webp" width="300" alt="The app's ring, spinning the way the phone was turned">&nbsp;&nbsp;
<img src="docs/assets/hero-colors.webp" width="300" alt="Settings, Colors: palettes changing the whole app">

</div>

PocketGod is a phone app for the models and agents running on **your own computer**. Chat with them from anywhere,
start and stop models, and let your agents work on your computer, all over your private
[Tailscale](https://tailscale.com) network. No cloud, no account, and nothing on the open internet. Behind every
screen, a ray-traced ring spins the way you turn your phone.

It works with any model server that speaks OpenAI's API (most local model servers do) and with any agent that keeps
chats and runs. Nothing in it is tied to one model or one agent.

> [!NOTE]
> PocketGod is young (version 0.0.6): built for one person's own computer and phones first, then shared. Expect rough
> edges, and say what you find in an issue.

<p align="center"><img src="docs/assets/screens.jpg" width="820" alt="A chat with an agent, New chat, and Settings' Colors"></p>

## ✨ What it does

- 💬 **Chats with your agents and models.** Answers stream as they're written, thinking is folded away, each tool
  your agent uses shows as one line, and risky commands wait for your **Allow once**. Lock the phone and the work
  carries on at home; the answer is there when you come back.
- 🔌 **Starts and stops your models** from the phone, step by step, by their launchers' names.
- 🛡️ **The fence** (Windows): every agent the phone uses runs inside Windows' own app sandbox. It and every command
  it runs can write **only** to one work folder, and PocketGod proves that at each start. [More](docs/fence.md)
- 📂 **Your phone's files**: agents can list and read the folders you pick, and write only in your Downloads.
  [More](docs/phone-files.md)
- 📎 **Photos and text files** go with a message.
- 🎨 **Sixteen palettes**, each recoloring everything (the sky, the ring, the glass, the buttons), in light and dark.
- 🤖 **Its own agent**, for whoever has none: your model, your files, your skills, the web and commands, each asked
  first. [More](docs/harness.md)
- 📱 **iPhone and Android**, from the same page.

## 📦 Download

| Where | File | How |
| --- | --- | --- |
| iPhone, iOS 16.4 or newer | [`dist/PocketGod-0.0.6.ipa`](dist/PocketGod-0.0.6.ipa) | Unsigned: [sideload it](#iphone) |
| Android 10 or newer | [`dist/PocketGod-0.0.6.apk`](dist/PocketGod-0.0.6.apk) | Open it on the phone: [install it](#android) |
| Your computer (Windows, macOS, Linux) | this repository ([zip](https://github.com/christophervcerrachio/pocket-god/archive/refs/heads/main.zip), or `git clone`) | Python 3.10 or newer, nothing to install |

## 🚀 Quick start

> [!TIP]
> In a hurry? Give an agent on your computer the [prompt below](#-set-it-up-with-an-agent): it does steps 2 to 4
> and checks each one.

1. **Tailscale on both.** Install [Tailscale](https://tailscale.com/download) on your computer and on your phone, and
   sign in to the same account on both. In Tailscale's admin console, under **DNS**, turn on **MagicDNS** and **HTTPS
   Certificates**.

2. **A model server on your computer.** Start any server that answers OpenAI's API on your computer, then check it:

   ```sh
   curl http://127.0.0.1:8080/v1/models     # use your server's port
   ```

3. **PocketGod on your computer.** Download this repository and open it.
   - **Windows:** double-click `play.cmd`.
   - **macOS or Linux:** run `python3 launch/serve.py`.

   A window opens and stays open while you use PocketGod. The first time, it:
   - finds the model servers already running and adds them to its settings;
   - shows your **phone key**, once. Note it: you'll type it on the phone;
   - shows your computer's address on your tailnet (like `my-pc.tail1234.ts.net`) and whether Tailscale is sharing
     PocketGod yet.

4. **Share it on your tailnet.** Once, in a terminal opened **as administrator** (macOS and Linux: with `sudo`):

   ```sh
   tailscale serve --bg --set-path=/pocket-god 8095
   ```

   This shares PocketGod with your own devices only, never the internet. PocketGod's window prints this line
   whenever it's missing.

5. **The app on your phone.** [iPhone](#iphone) or [Android](#android).

6. **Connect.** Open the app, type your computer's address (`my-pc.tail1234.ts.net`), then the phone key. Settings
   says **Connected**, and **New chat** lists your models and agents.

## 🤖 Set it up with an agent

PocketGod comes with a guide written for agents: [`docs/setup-for-agents.md`](docs/setup-for-agents.md). Give an
agent with a shell on your computer this prompt:

```text
Read docs/setup-for-agents.md in this repository and set PocketGod up on this computer.
Check each step as the guide says, and ask me before anything that needs an administrator.
```

## 📱 Installing the app

### iPhone

The `.ipa` is unsigned, for sideloading (iOS 16.4 or newer). Either:

- install it with a tool that signs it as it installs it with your own Apple ID (Sideloadly, AltStore and the like),
  or
- open it on an iPhone that installs unsigned apps.

### Android

1. Copy `PocketGod-0.0.6.apk` to the phone (a cable, a cloud drive, or the phone's browser).
2. Open it. Android asks once to let that app (Files, the browser) install apps: allow it.
3. Install, and open **PocketGod**.

A new version installs over the old one and keeps your settings.

## 🔗 Connecting the app

- The first time, the app asks for your computer's address, then looks for PocketGod there, then asks for the
  phone key (checked as you type its last character).
- **Settings** shows your computer's state, the fence, the phone key, Colors, your phone's files, and the endpoints.
  **Change address** is there too.
- Lost the key? Type `new key` in PocketGod's window on your computer: the old key stops working.
- Tailscale must be on, on the phone, whenever you use PocketGod away from home.

## 🧠 Your models and agents

PocketGod's settings are one file, `pocket-god.json`, in its own folder (`~/.pocket-god`; the window shows where).
Everything in it is optional; [`docs/pc-side.md`](docs/pc-side.md) has every field.

| You have | What PocketGod does with it |
| --- | --- |
| A model server (OpenAI's API) | Found by itself on the usual ports, or listed under `endpoints`. Type `find` in the window to look again |
| Scripts that start your models | `models.find`: the phone starts, switches and stops models by their names |
| A folder of skills | `skills`: type `/` in a message to pick one |
| An agent with chats and runs | Run inside the fence (Windows), started by PocketGod itself: `fence.agents` ([docs/fence.md](docs/fence.md)) |
| No agent at all | `harness`: PocketGod's own agent ([docs/harness.md](docs/harness.md)) |

## 🛡️ The fence (Windows)

A guardrail that doesn't depend on which agent you use. Each agent the phone uses runs inside an AppContainer, the
sandbox Windows keeps for apps, in its strictest kind. It and everything it starts can write only to the work folder
you name: not `AppData\LocalLow`, not temp, not your documents, not another drive. Reading stays as wide as you allow.

- **Proven at each start.** From inside the fence, PocketGod tries every one of those places, without making
  anything there: each must refuse, and the work folder must accept a file. Until then, agents stay off, and the
  window and the phone say what wasn't refused.
- **The phone uses only fenced agents.** An agent outside the fence shows as **Not fenced** and can't be picked.

```json
"fence": {
  "write": "C:/agents/pocket-god-work",
  "read": ["C:/agents"],
  "agents": [{
    "name": "My agent",
    "start": ["C:/path/to/agent.exe", "serve"],
    "home": "my-agent",
    "env": {"AGENT_PORT": "<<port>>", "AGENT_KEY": "<<key>>"},
    "ready": "/api/sessions?limit=1"
  }]
}
```

Once, as administrator, so that agents in the fence can reach your model server (the window prints the exact line):
`CheckNetIsolation.exe LoopbackExempt -a -p=<the fence's SID>`. Details: [docs/fence.md](docs/fence.md).

## 📂 Your phone's files

In the app's **Settings**, under **This phone's files**:

1. Tap **Let agents read a folder** and pick a folder.
2. Choose where they may write. On an iPhone, pick your **Downloads** folder. On Android, it's always
   `Download/PocketGod`.

Your agents then get three tools: list, read, and write (only in Downloads). They work while PocketGod is open on
the phone. [More](docs/phone-files.md)

## 🎨 Colors

<p align="center"><img src="docs/assets/palettes-night.jpg" width="820" alt="The sixteen palettes' scenes, by night"></p>

Gilded, Ember, Glacier, Jade, Amethyst, Sakura, Abyss, Saffron, Noir, Synthwave, Dune, Aurora, Patina, Rose Gold,
Midnight and Matcha. Each one recolors everything, in light and dark mode, and keeps every word readable.

## 🔄 Updating

- **Your computer:** get the new version of this repository (`git pull`, or a new zip), then close PocketGod's
  window and open it again. Your settings and keys stay in its own folder.
- **iPhone:** install the new `.ipa` over the old one.
- **Android:** install the new `.apk` over the old one.

## 🛠️ Building from source

| Command | Makes | Needs |
| --- | --- | --- |
| `npm run build` | `dist/index.html`: the page, one file | Node.js 22 or newer |
| `npm run ipa` | `dist/PocketGod-<version>.ipa` | LLVM 15 or newer (`clang`, `ld64.lld`): no Mac, no Xcode |
| `npm run apk` | `dist/PocketGod-<version>.apk` | The Android SDK's build tools and a JDK: no Android Studio needed |

See [docs/building.md](docs/building.md).

## 🧩 How it works

```mermaid
flowchart LR
  phone["📱 PocketGod app<br/>iPhone or Android"] -- "HTTPS over your tailnet" --> serve["Tailscale Serve<br/>/pocket-god"]
  serve --> door["PocketGod on your computer<br/>launch/serve.py<br/>the phone key, checked"]
  door --> models["Model servers<br/>OpenAI's API"]
  door --> launchers["Model launchers"]
  door --> own["PocketGod's own agent"]
  door --> fence["🛡️ The fence (Windows)<br/>agents, sandboxed"]
  fence -. "the phone's files" .-> phone
```

- **The app** is one page (`src/`), built into one file and carried by a tiny native app (`ios/app.c`, in C, built
  without Xcode; `android/`, built without Android Studio). It opens the page as if from your computer's address,
  so everything it asks for goes there, over Tailscale.
- **PocketGod on your computer** (`launch/`, Python's standard library only) is the door: every request carries the
  phone's key (kept only as a salted hash), and only what its settings name is passed on.

[The docs](docs/README.md) explain each part.

## ❓ Troubleshooting

| What you see | What to do |
| --- | --- |
| "Can't reach your computer" | Tailscale is off on the phone or the computer, or step 4 wasn't run |
| "PocketGod isn't running" | Open `play.cmd` (or `python3 launch/serve.py`) again and leave its window open |
| "The phone key is wrong" | Type the key the window showed; `new key` in the window makes another |
| No models in New chat | Start your model server, then type `find` in PocketGod's window |
| The window: "The fence is NOT ready" | It names what wasn't refused; agents stay off until the fence holds ([docs/fence.md](docs/fence.md)) |
| An agent shows "Not fenced" | Start it inside the fence (`fence.agents`), or set `"required": false` |

More: [docs/setup-for-agents.md](docs/setup-for-agents.md#when-something-is-off).

## 📜 License

[MIT](LICENSE).
