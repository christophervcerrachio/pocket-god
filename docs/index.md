---
title: "PocketGod: your computer's AI models and agents, on your phone"
description: >-
  A free, open-source iPhone and Android app for the local LLMs and AI agents on your own computer: chat with them
  from anywhere, start and stop models, and keep agents in a sandbox. Self-hosted and private, over Tailscale.
---

<p align="center"><img src="assets/hero.webp" width="820" alt="PocketGod on an iPhone 18 Pro and on a Galaxy S26 Ultra: your agent asks before running a command and writes its answer as you watch; a model is started from the phone, every step shown"></p>

**PocketGod** is a free, open-source phone app for the **local LLMs and AI agents you run on your own computer**. Chat
with them from anywhere, start and stop your models, and let your agents work on your computer inside a sandbox, all
over your private [Tailscale](https://tailscale.com) network. No cloud, no account, no port open to the internet.

- **Any model server that speaks OpenAI's API**, as most local model servers do, and any agent that keeps chats and
  runs. Nothing in it is tied to one model or one agent.
- **iPhone (iOS 16 and newer) and Android (10 and newer)**: each app built from the source for your phone's model and
  its iOS or Android version, the iPhone's without Xcode (installed with TrollStore), the Android's without Android Studio.
- **Your computer: Windows, macOS or Linux**, with Python 3.10 or newer and nothing to install.
- **The fence** (Windows): every agent the phone uses runs at low trust with a write-restricted token, changing
  nothing outside one work folder, proven at each start.
- **Your phone, for your agents, as far as you let them**: a terminal built into the app on its own folder, where the
  phone is, its sensors, its network, the Bluetooth devices and NFC tags around it, a web request, a photo you take, a
  recording, a notification: Off, Ask or On for each agent.
- **Apps inside PocketGod**: web apps your agents make on the fly, each run in its own view inside the app, with all
  PocketGod has (the phone's tools, the terminal, web requests, files, the other apps, your own models), as far as
  you let each one; your agents read them, use them and read their logs.
- **Seventeen worlds**: each palette is a 3D scene of its own behind the app (its sky, floor, ring and particles),
  ray-traced live on the phone.
- **MIT licensed.**

[Get PocketGod on GitHub](https://github.com/christophervcerrachio/pocket-god) ·
[Get started](https://github.com/christophervcerrachio/pocket-god#-get-started) ·
[Apps inside PocketGod](https://github.com/christophervcerrachio/pocket-god#-apps-inside-pocketgod) ·
[How it works](README.md)

<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  "name": "PocketGod",
  "description": "A phone app for the local LLMs and AI agents on your own computer, private over Tailscale.",
  "applicationCategory": "UtilitiesApplication",
  "operatingSystem": "iOS 16, Android 10",
  "softwareVersion": "0.0.31",
  "license": "https://opensource.org/licenses/MIT",
  "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
  "codeRepository": "https://github.com/christophervcerrachio/pocket-god",
  "downloadUrl": "https://github.com/christophervcerrachio/pocket-god#-get-started"
}
</script>
