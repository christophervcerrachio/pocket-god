# Setting PocketGod up on a computer: a guide for agents (or a person)

What PocketGod expects of a computer, and how to set it up there, step by step, with what to run to check each step.
Written so that any agent with a shell on the computer can do it, or a person can follow it. Everything named here is
generic: any model server or agent that speaks the APIs below works.

The quick way, on any computer: run `setup.cmd` (Windows; `setup.sh` elsewhere). It asks only what you alone can
answer, finds the rest, installs what is missing on your yes, and writes a report (`setup.md`). Agents can run it
with the answers in a file (`setup.cmd --answers my.json`: no questions, and nothing installed that the file's `"yes"`
doesn't name), or `setup.cmd --check` to find and report only. The steps below are what it does, by hand.

## The shape of it

```
the phone (PocketGod's app, iPhone or Android)
    |  HTTPS, over the tailnet (Tailscale on both)
    v
https://<computer>.<tailnet>.ts.net/pocket-god      Tailscale Serve, on the computer
    |  http://127.0.0.1:8095
    v
PocketGod on the computer (launch/serve.py)          the door: the phone key checked on every request
    |-- model servers (OpenAI's API)                 endpoints, kind "chat"
    |-- launchers that start and stop models         "models"
    |-- PocketGod's own agent                        "harness"
    |-- agents started inside the fence (Windows)    "fence.agents"
    '-- the phone's files, for the agents            (phone-files.md)
```

PocketGod on the computer is Python's standard library only, and listens on 127.0.0.1 only: the phone reaches it
through Tailscale Serve, nothing else does.

## What it needs

| Thing | Needed for | Check |
| --- | --- | --- |
| Python 3.10 or newer | PocketGod on the computer | `python --version` (Windows: `py --version`) |
| Tailscale, signed in, on the computer and the phone | the link | `tailscale status` lists both |
| HTTPS certificates for the tailnet (Tailscale's admin console, DNS: MagicDNS and HTTPS on) | Serve's `https://` address | `tailscale serve status` doesn't complain |
| A model server that speaks OpenAI's API, on this computer | something to talk to | `curl http://127.0.0.1:<port>/v1/models` lists a model |
| Node.js 22 or newer | only to build the page and the apps from the repository | `node --version` |
| Windows | only for the fence (agents with commands, sandboxed) | |

## 1. A model server

Any server that answers OpenAI's API on this computer: `GET /v1/models` (a `data` list) and
`POST /v1/chat/completions` with `stream: true` (server-sent events). Most local model servers do, on their own port.
Start yours, and check it:

```
curl http://127.0.0.1:8080/v1/models
```

## 2. PocketGod on the computer

From a build's folder (Windows: double-click `play.cmd`), or from the repository:

```
python launch/serve.py
```

The first start:

- makes its folder and its settings, `pocket-god.json` (where: the window's second line; `POCKET_GOD_STATE` names
  another folder);
- **finds the model servers already running** on the ports they usually take (8080, 8000, 1234, 11434, 1337, 5000,
  5001, 8081, 8082, 8888, 3000: whatever answers `GET /v1/models`) and adds each to the settings as an endpoint
  ("Found a model server: ... (added to the settings)"); one started later is found by typing `find` in the window;
- makes the phone key and shows it once, in the window (four groups of four: type it on the phone; `new key` makes
  another);
- says this computer's name on the tailnet, and whether Tailscale Serve hands `/pocket-god` to it (step 3).

Check: `curl http://127.0.0.1:8095/ping` answers `{"pocket_god": "<version>", "key": false}`.

## 3. Tailscale Serve

Once, in a terminal opened as administrator (Windows) or with `sudo` (elsewhere):

```
tailscale serve --bg --set-path=/pocket-god 8095
```

Check, from the computer: `tailscale serve status` shows `/pocket-god` proxying to `http://127.0.0.1:8095`. From
another device on the tailnet (the phone's browser will do): `https://<computer>.<tailnet>.ts.net/pocket-god/ping`.
PocketGod's window says so at each start ("Tailscale Serve hands https://.../pocket-god to PocketGod").

## 4. The phone

Ask which phones, and write them into `devices.json` (beside `package.json`): the iPhone's model and iOS version
(Settings, General, About), the Android phone's model and Android version. The apps are built for them (`build.md`,
"The phones"; iOS 16.0 and Android 10 at the oldest). Then build (`npm run build`, `npm run ipa`, `npm run apk`, where
their tools are). Check: `npm run build` prints the phones it built for.

- iPhone (the iOS named, or newer): sideload `dist/PocketGod-<version>.ipa` (unsigned: with a tool that signs as it
  installs, or on a phone that takes unsigned apps).
- Android (the version named, or newer): install `dist/PocketGod-<version>.apk` (`android.md`).

Open it, type the computer's name (`<computer>.<tailnet>.ts.net`), then the phone key. Settings shows "Connected".

## 5. More, as the computer has it (all optional)

All in `pocket-god.json`, read again whenever it changes (`pc-side.md` has every field).

**Launchers: start and stop models from the phone.** When models are started by scripts (one per model), name them:

```json
"models": {"find": "C:/models/start/model_*.bat", "title_prefix": "", "port": 8080, "loads_in": "about a minute"}
```

Each file matching `find` is a launcher, named by its `title` line (a `.bat` or `.cmd` file's window title) less
`title_prefix`; `port` is where a started model answers. PocketGod runs the launcher in a window of its own to start
one, and closes that window (and what it started) to stop it. With a small server in front of the model server (one
that starts first, holds requests while a model loads, and reports what it is doing), give its status page:

```json
"status": "http://127.0.0.1:8080/status",
"state": {"field": "model", "up": "ready", "starting": "starting"},
"busy": ["answering", "waiting"], "notes": {"lease": "A job has the GPU: messages wait for it."}
```

`state.field` is the status's field whose value says the model's state (the values meaning ready, starting, and
sleeping, stopping, failed, as `state` maps them); `busy`, fields that count what is being answered (a stop waits for
them); `notes`, a field that, when set, shows its words on the phone.

**Skills and pictures.** `"skills": "<folder>"` (each `<name>/SKILL.md`, listed on the phone; PocketGod's own agent
reads them); `"pictures": ["<folder>"]` (an answer's `MEDIA:<path>` in one of them is shown as a picture).

**PocketGod's own agent** (`harness.md`): one with no install of its own, run inside PocketGod: the model, the
files it may read, one folder to write, skills, the web, commands (each asked for on the phone first):

```json
"harness": {"read": ["~/projects"], "write": "~/pocket-god-work", "tools": ["files", "write", "skills", "web", "commands", "phone"], "ask": ["commands", "web"]}
```

**The fence (Windows): agents with commands, kept to one folder by Windows** (`fence.md`). Every agent's work runs at
low trust with a write-restricted token: it reads as you do and changes nothing outside one folder, proven at each
start; the phone then uses no agent outside it:

```json
"fence": {"write": "C:/agents/pocket-god-work", "read": ["C:/agents"],
          "agents": [{"name": "My agent", "start": ["C:/path/to/agent.exe", "serve"], "home": "my-agent",
                      "env": {"AGENT_PORT": "<<port>>", "AGENT_KEY": "<<key>>", "AGENT_HOME": "<<home>>"},
                      "files": {"settings.yaml": {"text": "model: http://127.0.0.1:8080/v1\n"}},
                      "ready": "/api/sessions?limit=1"}]}
```

Each agent there must serve the chats-and-runs API (`endpoints.md`, "Agents with chats and runs") on the port it is
given, asking for the key it is given. One whose own programs need more than the work folder (to read a Python of its
own that its installer made private, to find its packages beside its data, to take a lock in its install, to start
programs that stop as they start in the fence from a drive letter) says so in its `links`, `reads`, `writes` and
`drives` (`fence.md`, "What agents need beyond the work folder"). Agents inside reach this
computer's own addresses (the model server, PocketGod's door) as any program does; nothing is needed as
administrator. Where a computer ran PocketGod 0.0.12 or before, the first start takes the old fence's entry off what
it was let into, and may ask once for `fence-admin.cmd` to be double-clicked (the window says so). A folder in `read`
that another app's sandbox entry keeps the fence from listing is named in the window; `fence list`, typed there, lets
the fence list it.

**Any agent outside the fence** (not on Windows, or with `"required": false`): add it as an endpoint, its key made by
PocketGod and shown in the window:

```json
{"name": "My agent", "url": "http://127.0.0.1:8642", "key": "make", "key_note": "Give your agent this key: {key}"}
```

## A checklist, for any agent doing this

1. `python --version` is 3.10 or newer; `tailscale status` shows this computer and the phone.
2. A model server answers `GET http://127.0.0.1:<port>/v1/models`.
3. `python launch/serve.py` (or `play.cmd`) is running in a window the user leaves open; its window shows "Found a
   model server" (or the settings name one) and "\<name> answering".
4. `curl http://127.0.0.1:8095/ping` answers with PocketGod's version.
5. `tailscale serve status` shows `/pocket-god` to `127.0.0.1:8095` (the user runs that one command as administrator:
   ask them to; don't work around it).
6. The phone key is shown in the window at each start: the user types it once on the phone. Never write it anywhere
   else (PocketGod keeps it in `keys/`, a folder the fence can't read).
7. On the phone: Settings says Connected; New chat lists the model.

## When something is off

| What is seen | Why, and what to do |
| --- | --- |
| The phone: "Can't reach your computer" | Tailscale is off on one of them, or Serve doesn't hand `/pocket-god` on (step 3) |
| The phone: "PocketGod isn't running" | The window was closed: open it again |
| The phone: "The phone key is wrong" | Type the one the window showed; `new key` in the window makes another |
| The window: "\<name> isn't answering" | That model server isn't running on that port |
| The window: "Nothing new answers on the usual ports here" | Start the model server, then type `find`; or add it to the settings by hand |
| The window: "Tailscale Serve doesn't hand /pocket-god to PocketGod yet" | Run the command it shows, as administrator |
| The window: "The fence is NOT ready" | It says what a program inside could write; agents stay off until it holds (`fence.md`) |
| The window: "The fence needs an administrator, once" | Windows wouldn't let PocketGod open a folder to the fence. Ask the user to double-click the `fence-admin.cmd` it names and say Yes when Windows asks (only they can); PocketGod goes on by itself |
| The phone shows "Not fenced" | It runs outside the fence: start it inside (`fence.agents`), or set `"required": false` |
| The window: "\<name> (in the fence) didn't start", its last lines saying a file or folder was refused (`[WinError 5]`, `Access is denied`, a module not found) | Its own programs need something outside the work folder: the folders it runs from (`reads`), its packages where it looks for them (`links`), a lock or lease in its install (`writes`). Add what its lines name to its settings (`fence.md`, "What agents need beyond the work folder"); the window lists what was done |
| The window: "\<name> (in the fence) would not start: ... is there, and is not a link to ..." | Something else is at the place one of its `links` names: move it away, or name another place |
| A program run inside stops at once with `<its path>: permission denied`, exit code 1 (clang, ld64.lld: LLVM's tools), though it starts outside | It asks Windows for its own path's long form, which the fence can't give below a folder it may not list. Give its folder a drive letter in that agent's `drives` (0.0.22, from its recipe) and start it from the letter (`L:\bin\clang.exe`): `fence.md`, "Programs that stop as they start" |
| The window: "\<name>: L: not made: ..." | That letter is already something else on this computer (left as it is), or its folder isn't there: name another letter, or free it (`subst L: /d` for one made with `subst`) |
