# How PocketGod works

The map. PocketGod is an app for iPhone and Android: the models and agents on your computer, on your phone, anywhere,
over Tailscale. It works with any computer that has Tailscale and shares endpoints on it: a model's server
(OpenAI-compatible) or agents that keep chats and runs.

```
iPhone or Android                         the computer (over Tailscale)
+---------------------------+             +--------------------------------------------------------+
| PocketGod (ios/app.c,     |   HTTPS     | Tailscale Serve: https://<computer>.<tailnet>.ts.net   |
|  android/)                | ----------> |  /pocket-god  -> PocketGod's door (launch/serve.py)    |
|  the page, full screen:   |             |                   key-checked; passes on to:           |
|  chats, the model, the    |             |                   /e/<id>/... an endpoint (its key)    |
|  ring behind (src/), in   |             |                   /e/harness/... its own agent (here)  |
|  the palette picked       |             |                   /e/<agent>/... agents in the fence   |
|  the phone's files, its   | <---------- |                   /phone/... the agents' requests for  |
|  shell, and the phone     |             |                     the phone, as far as you let each  |
|  itself as you let them   |             |                   /models...  the launchers            |
+---------------------------+             |                   /skills, /media, /status             |
        |                                 |  the fence (Windows): every agent's work sandboxed,    |
        +---- an endpoint added on the -->|    writing only its work folder, proven at each start  |
              phone: a path or a URL      +--------------------------------------------------------+
```

| Page | What it explains |
| --- | --- |
| [setup.md](setup.md) | The setup (`setup.cmd`, `setup.sh`): what it asks, finds and installs (only with your yes), answers in a file, agents' recipes, its report |
| [setup-for-agents.md](setup-for-agents.md) | Setting PocketGod up on a computer by hand, step by step, with a check for each step: for any agent, or a person |
| [pc-side.md](pc-side.md) | PocketGod on the computer: the door, its routes, its window, its settings (`pocket-god.json`, every field), what it finds by itself, the phone's logs it keeps |
| [endpoints.md](endpoints.md) | The two kinds of endpoint (a model's server, or agents with chats and runs), what PocketGod asks of each |
| [harness.md](harness.md) | PocketGod's own agent: the loop, the tools, what it may read and write, asking first, its chats |
| [fence.md](fence.md) | The fence: every agent's work at low trust with a write-restricted token, its proof at each start, agents run inside it |
| [phone-files.md](phone-files.md) | Your phone for the agents: its files, what each agent may use (Off, Ask or On), the phone itself (where it is, its sensors, which app talks to which server, a web request, a photo, a recording, a notification, opening), how a request travels, iPhone and Android |
| [phone-shell.md](phone-shell.md) | The terminal built into PocketGod: its folders, its commands, what it may do, its limits, the Terminal screen |
| [apps.md](apps.md) | Apps housed in PocketGod: the format, how each runs in its own view, all an app has (`window.pocketgod`), what it may use, its logs, the agents' tools for apps, the plugins an install puts on the phone by default, the chat in every plugin, its picture while the screens slide |
| [plugin-kit.md](plugin-kit.md) | PocketGod's plugin kit, the base every plugin is made on: how each gets it, its script and its look, the rules for words, a starter plugin |
| [app.md](app.md) | The app: the iPhone shell, the screens, chats with agents and models, what is kept on the phone |
| [android.md](android.md) | The Android app: what it does, installing it, how it is built, its key |
| [building.md](building.md) | Building the page, the iPhone app and the Android app from source |
| [index.md](index.md) | The project's web page, when GitHub Pages serves this folder (`_config.yml`, `_layouts/`) |
