# PocketGod on the computer

Optional, and what makes the most of the app: a small server, `launch/serve.py` (Python's standard library
only), that a build's `play.cmd` runs in a window that stays open while the phone needs it. It is the phone's way to
this computer over Tailscale, and only that (0.0.9: no page on this computer, no browser tab; the app carries the
page). Closing the window stops it. Its parts: `serve.py` (the door and the window), `settings.py` (its settings),
`keys.py` (the keys), `models.py` (the launchers), `harness.py` (its own agent: `harness.md`), `discover.py` (what it
finds on the computer, and Tailscale), `fence.py`, `fenced.py`, `tools.py` and `limits.py` (the fence, and what agents
never read: `fence.md`), `phone.py` (the phone's files: `phone-files.md`), `setup.py` (the setup, `setup.cmd`:
`setup.md`) and `gate.py` (its own model gate, for a computer with none: `setup.md`). Setting it up on a computer: run
`setup.cmd` (`setup.md`); by hand, step by step: `setup-for-agents.md`.

## What it does

1. **The phone's way in**: `http://127.0.0.1:8095`, which Tailscale Serve hands to your devices as
   `https://<computer>.<tailnet>.ts.net/pocket-god`. Serve takes `/pocket-god` off before
   passing a request on; PocketGod answers with or without it.
2. **Behind the door**, every request with the phone key (`X-PocketGod-Key`); a missing or wrong one gets
   `401 {"error": {"type": "key"}}`. (0.0.41) A request whose length is no whole number (`-1`, `abc`), that names two
   lengths, or a length and chunked pieces both, gets `400 bad_length` at once, before anything reads it, and its
   connection closes. An answer given before a request's body was read (a missing key, a message over 64 MB, a pairing
   code after five wrong ones, a file's piece turned away) says `Connection: close` and closes it too, so what is left
   of the body is never read as a request of its own; a request read whole keeps its connection (`Handler.body_left`):

| Route | What it does |
| --- | --- |
| `GET /ping` (no key needed) | `{"pocket_god": "<version>", "key": true or false}`: whether the key sent is right |
| `POST /pair {"code"}` (0.0.18; no key needed: the code stands in for it) | The phone key, for a pairing code from the QR code the window shows (`{"pocket_god", "key"}`): once, within its 10 minutes. A used or old one: `403 pair`, saying to type `pair` for a new one; after 5 wrong codes in 10 minutes, `429 pair` until they are past |
| `GET /status` | Its version; each endpoint (`id`, `name`, `kind`, `state`: ready, off, key, odd, nomodel; `models: true` for the models' own server, below); its own agent (`id` `harness`, kind `runs`) when it is on; how many launchers; whether skills and pictures are set |
| `GET /e/<id>/v1/helpers` | (0.0.29) For agents with chats and runs: how many helpers it has working in the background, `{"working": n}`, read from its `GET /health/detailed` (`active_delegations`) with its key; nothing else of that answer goes to the phone; 404 when it doesn't say (`Desk.helpers_working`) |
| `/e/<id>/<path>` (any method) | Passed on to the endpoint `<id>` with its key added, only when the path starts with one it allows (else 404); the answer comes back as it comes (a stream stays a stream). Not answering: `502 endpoint_off`, or `503 no_model` when it is the models' own server; turning its key away: `502 endpoint_key` |
| `/e/harness/<path>` | Its own agent, answered here (`harness.md`) |
| `GET /models` | The launchers (`id`, `name`; `missing`, what one says isn't installed, 0.0.18: below), which runs, its state, `busy`, a `note`, what is being done, the last start or stop, how long a model takes to load |
| `POST /models/start {"model", "force"}` | Start one, or switch to it: `202` and it starts; `200 {"already": true}`; `409 busy` while the model answers (unless `force`); `409 switching`; `409 not_installed` (0.0.18: its launcher says its model isn't on this computer; the message is what it said); `404 no_model` |
| `POST /models/stop {"force"}` | Stop the one running, the same answers |
| `GET /skills` | `{"skills": [{"name", "description"}]}` from each `<name>/SKILL.md` in the skills folder |
| `GET /media?path=<path>` | A picture an answer named: only a picture (png, jpg, gif, webp), only from inside the pictures folders, never from a place agents never read (`fence.off_limits`, checked by its words first), else 404 |
| `/e/<agent>/<path>` | Any agent PocketGod started in the fence, through its relay (`fence.md`) |
| `GET /agents` (0.0.18) | What the phone may change of each agent (below, What each agent may do): `{"agents": [{"id", "name", "own", "now", "settings": [{"id", "kind", "name", "about", "value", "default", "changed", and "picks" or "switches"}]}]}`, its own agent first (`id` `harness`). `now`: `in_use`; `waiting`, a fenced agent the phone changed, until it is idle; `next_start`, one not running; `next_answer`, its own agent |
| `POST /agents/<id> {"setting", "value"}`, or `{"reset": true}` (0.0.18) | One change, kept in `agents.json` (below), or all of that agent's taken away: `{"agent": ...}` as `GET /agents` lists it. A value it can't take: `400 bad_value`, nothing kept; no such agent or setting: `404`. The window says each change |
| `POST /phone/logs {"lines": [{"source", "day", "text"}]}` (0.0.38) | The phone's logs, kept in its logs folder (below, The phone's logs): each line put at the end of `phone/<source>/<day>.log`. `source` is `pocketgod` (PocketGod's own lines) or `app-<id>` (a plugin's log); `day` is `yyyy-mm-dd`; a line with any other is kept nowhere. 400 lines a time at most (more: `400 bad_logs`); answered `{"kept": n}`. A PocketGod older than 0.0.38 answers 404, and the phone sends it no more |
| `GET /phone/next`, `POST /phone/answer {"id", "ok", "text"}` | The phone takes the agents' requests for it, one at a time (held 25 s when there is none), and answers (`phone-files.md`); since 0.0.25 each carries who asks (`agent`, `agent_id`) and its levels there (`level`, `levels`); since 0.0.39 the phone asks as `/phone/next?install=<16 hex digits>`, its install of PocketGod, and the plugins this install puts on the phone by default are looked at once for an install not seen in this run (`apps.md`) |
| `POST /phone-tools/call {"tool", "args"}` | (a tools key, `X-PocketGod-Tools-Key`, not the phone's: since 0.0.25 one for each agent in the fence, so the key says which agent asks) agents in the fence ask for the phone's files, its shell and the phone itself, as far as each may (`phone-files.md`): the phone's answer comes back; one it may not use is refused here (`403`, its words saying where to change it) |

`/status` also has `fence` (whether it holds, what its proof found, the paths outside the work folder the agents'
settings let it change: `fence.md`), each endpoint's `fenced`, and
`phone_files`. With a fence that is required, any agent outside it (`runs`) is turned away: `403 not_fenced`.

It listens on `127.0.0.1` only: the phone reaches it through Serve, nothing else does.

The models' own server is the endpoint whose URL's port is `models.port`, when there are launchers: the server the
launchers' models answer on (often a small server in front of the model's, which each launcher starts first). The phone never shows it as itself: it
shows the model that runs there (`endpoints.md`). With nothing on that port, its state is `nomodel` and the window
says "no model is running", not "isn't answering".

## Its folder

`POCKET_GOD_STATE` when set; else `runtime/state/pocket-god` in the nearest folder above it that has a
`runtime/state` folder (a workspace that keeps its tools' state there); else `~/.pocket-god`. In it:

- `pocket-god.json`, its settings (below). Made with nothing in it when missing; read again whenever it changes.
- `keys/keys.json`: the phone key (`phone`: `key`, to show it at each start; `salt` and `hash`, to check one sent;
  `made`) and the keys it made for endpoints (`made`: `{"<id>": "<48 hex>"}`). The `keys` folder is kept from the
  fence, so no agent's program can read them (`fence.md`). Before 0.0.9 the file was `keys.json` beside the settings
  and the phone key only its hash: it is moved at the first start, and the phone key made again, to be shown.
- `keys/pair.json` (0.0.18): the pairing codes, each a salted hash with when it stops working and whether it was used
  (`{"codes": [{"salt", "hash", "until", "used"}]}`). Read again at each use, so a code the setup made works with
  the window's PocketGod; those past their time are dropped as new ones are made.
- `harness/lock.json` (0.0.18): the SID its own agent's lock lets into the write folder (`harness.md`).
- `agents.json` (0.0.18): what the phone changed of each agent, `{"about", "agents": {"<id>": {"<setting>": <value>}}}`
  (below, What each agent may do): read at each use, written whole. A value no longer one its setting can take is
  passed over for the default.
- `harness/`: its own agent's chats, one file each, and `lock-check-outside.txt`, the file its lock for commands must
  fail to write at each start (`harness.md`).
- `fence.json`: the fence's grants, made once (`fence.md`).
- `fence-admin.cmd`, `fence-admin.done` (0.0.10): what only an administrator may do for the fence, written when
  Windows refused PocketGod, and the mark it leaves when run (`fence.md`).
- `plugins.json` (0.0.34, only if you make it): the plugins this install puts on the phone by default, each a folder
  on this computer; `plugins-put.json`, beside it, what was put, so one deleted on the phone stays deleted, and
  (0.0.39) on which installs of PocketGod on the phone, so that one installed again gets them again (`apps.md`,
  Plugins an install puts on the phone by default). PocketGod makes neither list itself.

None of it is in a build, so a new one, its setup and its `play.cmd` take it as it is: the chats of PocketGod's own
agent go on from one version to the next. A fenced agent keeps its own chats in its home in the work folder, which
its recipe names, and which the fence fills with its files at each start and never empties.
`check_chats_kept_0_0_18.py` holds each release to it (`app.md`, In 0.0.19).

## The phone's logs (0.0.38)

What the phone sends to `POST /phone/logs` is kept in PocketGod's logs folder: `POCKET_GOD_LOGS` when set; else, when
its own folder is `runtime/state/pocket-god` (a workspace that keeps its tools' state there), `runtime/logs/pocket-god`
beside it; else `logs` in its own folder (`serve.py`: `logs_folder`). Under `phone/`:

- `phone/pocketgod/<yyyy-mm-dd>.log`: PocketGod's own lines. Each start of its page begins with
  `--- PocketGod 0.0.38 started on an iPhone` (or `on Android`), then what `guard.js` logs as it starts and later
  (`09:41:07.512 INFO  guard running: ...`, `ERROR` for what went wrong).
- `phone/app-<id>/<yyyy-mm-dd>.log`: each plugin's log as the phone writes it in its folder (`apps.md`, Its logs),
  with how far each of its starts got: `09:41:12.220 INFO  (PocketGod) its page served: index.html, 41570 bytes,
  PocketGod's script in it`.

The day is the phone's. Lines are only ever added: nothing here takes any out, and a file of one day stops at 20 MB,
with a line to say so (the rest is on the phone), written once: nothing goes in after it (0.0.41; before, it came
again with every batch). Old days stay until you move them.

## The window

- Each start shows the phone key (four groups of four letters and digits, nothing easy to misread), made at the first
  start; you type it once in the app's Settings, which keeps it. It shows where its settings are, what they hold, and
  a line for each endpoint as it answers or stops answering, with what to do (the key to give it, from its
  `key_note`).
- Once it knows this computer's name on the tailnet (below), a QR code to pair a phone (0.0.18, `qr.py`): a
  `pocketgod://pair?a=<name>&c=<code>` link, which the phone's own camera opens in PocketGod's app, connected; its
  code works once, within 10 minutes (`keys/pair.json`). Drawn in the window's text, two rows of modules a line, its
  light parts drawn as a window's text is; a window that can't draw those characters says to type the key instead.
- Typed in the window: `pair` (a new QR code to pair a phone, 0.0.18), `key` (the phone key again), `new key` (a new
  phone key; the old one stops working), `keys`
  (the keys made for endpoints, with their notes, again), `find` (look for model servers on this computer, below),
  `reload` (read the settings again), `fence` (set the fence up again: after an administrator did by hand what
  `fence-admin.cmd` does, say), `fence list` (let the fence list the folders it found another app's sandbox entry on)
  and `fence unlist` (take that back).
- At each start it says this computer's name on the tailnet (`https://<name>`, what the phone's app asks for) and
  whether Tailscale Serve hands `/pocket-god` to it; when it doesn't, the one command that makes it so (as
  administrator). With no `tailscale` command found (on the PATH, `C:\Program Files\Tailscale`, `C:\Tailscale`),
  it says to install Tailscale.
- With a fence, what its proof found ("The fence holds ..." or "The fence is NOT ready ...", `fence.md`). When it
  holds, the line says how its programs start ("low trust, write-restricted, a hidden console"), then a line for each
  thing it can't do (folders it can't list or read, that a program inside could end one of yours), `fence list` when
  another app's sandbox entry is why, and a line for each way it tried first and passed over. While the old fence's
  entry is still on a folder only an administrator may change (0.0.13, once): "The fence needs an administrator,
  once ...", and the `fence-admin.cmd` to double-click.
- Before each agent first starts in the fence after each setup (0.0.14): the folders it runs from that were given your
  read and run rights ("\<name>: you were given read and run rights on N of the folders it runs from ..."), the paths
  outside the work folder its settings let the fence change ("\<name>: your settings let the fence change N paths
  outside the work folder too ..."), and anything refused ("\<name>: not done: ..."). One whose links can't be
  made: "\<name> (in the fence) would not start: ...".

## What it finds by itself (`discover.py`)

At the first start (when it makes its settings), and whenever `find` is typed in the window, it looks on this
computer's usual ports for model servers (8080, 8000, 1234, 11434, 1337, 5000, 5001, 8081, 8082, 8888, 3000; whatever
answers `GET /v1/models` with a list) and adds each one not already in the settings as an endpoint (`"kind": "chat"`,
named by the first model it serves and its port); and on 8642 to 8644 for agents' servers (whatever answers
`/api/sessions`, or asks for a key there), which it only names: the phone uses agents inside the fence, which
PocketGod starts itself. Its own ports, and those the settings already name, are left out. The window says what it
found and what it added; the settings stay yours to change.

## The settings: `pocket-god.json`

```json
{
  "endpoints": [
    {"name": "My agent", "url": "http://127.0.0.1:8642", "key": "make",
     "key_note": "Give your agent this key: {key}", "allow": ["/api/sessions", "/v1/runs"]},
    {"name": "My model", "url": "http://127.0.0.1:8080", "kind": "chat"}
  ],
  "models": {
    "find": "C:/models/start/model_*.bat", "title_prefix": "", "port": 8080,
    "launchers": [{"name": "Another model", "start": "C:/models/other.bat"}],
    "status": "http://127.0.0.1:8080/status",
    "state": {"field": "model", "up": "ready", "starting": "starting"},
    "busy": ["answering", "waiting"], "notes": {"lease": "A job has the GPU: messages wait for it."},
    "server_port": {"field": "port", "from": "C:/models/engines"}, "loads_in": "1 to 3 minutes"
  },
  "skills": "C:/agents/skills",
  "pictures": ["C:/agents/pictures"],
  "harness": {
    "name": "PocketGod", "model": "my-model", "read": ["C:/agents"], "write": "C:/agents/pocket-god-work",
    "tools": ["files", "write", "skills", "web", "commands"], "ask": ["commands", "web"], "steps": 40,
    "rules": ["C:/agents/rules.md"]
  },
  "fence": {
    "write": "C:/agents/pocket-god-work", "read": ["C:/agents"], "see": ["notes", "projects"],
    "off_limits": ["C:/agents/projects/signing", "C:/agents/recovery-codes.txt"], "required": true, "agents": []
  },
  "setup": {"home": "D:/pocket-god-files", "engine": "D:/pocket-god-files/engines/llama.cpp/b9999-vulkan/llama-server.exe",
            "recipes": ["C:/agents/my-recipes"]}
}
```

Most of it the setup writes (`setup.cmd`: `setup.md`): it asks what only you can answer and finds the rest.

Made fresh, it holds the model servers found on this computer (above), no launchers, and
`"harness": {"read": ["~"], "write": "~/pocket-god-work"}`: its own agent, thinking with the first model's server
among the endpoints.

Every part may be left out; a part it can't use is named in the window and skipped.

| Field | What it is |
| --- | --- |
| `endpoints[].name`, `id` | Shown on the phone; the id (made from the name when left out) is its path, `/e/<id>` |
| `endpoints[].url` | Where it answers on this computer |
| `endpoints[].kind` | `runs` or `chat`, when asking should not decide (`endpoints.md`) |
| `endpoints[].key` | The key added to what is passed on (`Authorization: Bearer`): the key itself; `"make"`, one PocketGod makes, keeps and shows with `key_note` (`{key}` in it is the key); or `key_file`, a file holding it |
| `endpoints[].allow` | The paths passed on: each, and everything below it (`/v1/runs` lets `/v1/runs/<id>/events` through); all when left out |
| `models.find`, `title_prefix` | The launchers: files matching the pattern, named by their window's `title` line less the prefix |
| `models.launchers[]` | More: `name`, `start` (a file or a command), `stop` (a command; else its window is closed) |
| `models.port` | Where the model answers once started; what runs is found from what holds this port |
| `models.status`, `state`, `busy`, `notes` | A JSON page the model's server keeps: `state.field` and what its values mean (ready, starting, sleeping, stopping, failed); busy while the `busy` fields count anything; a `notes` field that is set shows its words. Without a status: ready while the port answers |
| `models.server_port` | A second port, read from the status (`field`), held by a server the model's launcher started apart: ended too when it stays open after a stop, if it runs from the `from` folder |
| `models.loads_in`, `settle`, `start_wait` | Words for how long a start takes; seconds to wait after a stop (3); seconds a start may take to answer (60) |
| `skills` | A folder of skills, `<name>/SKILL.md` each |
| `pictures` | The folders whose pictures the phone may be shown |
| `harness` | Its own agent (`harness.md`): `model` (an endpoint's id; when left out, the first model's server), `read`, `write`, `tools`, `ask`, `steps`, `rules`, `refuses`, `wait` |
| `fence` | The fence (`fence.md`): `write`, `read` (its first: the top folder), `see` (which of its folders agents see; all when left out), `off_limits` (paths agents never read: labelled, never opened), `required`, `agents` (each with what its own programs need beyond the work folder: `links`, `reads`, `writes`, `drives` (0.0.22); its `files`, each `text` or `copy`, with `append` after; its `settings`, what the phone may change of it, 0.0.18: below; a `strict` from 0.0.11 is passed over) |
| `setup` | What the setup keeps for its next run (`setup.md`): `home` (where it puts what it fetches), `engine` (the model server it found or installed), `recipes` (more folders of agents' recipes) |

## What each agent may do (0.0.18)

Settings > Agents on the phone (`app.md`): for each agent, whether its commands wait for Allow once, which of its
tools it has, the commands it refuses, and how long Allow once waits. What each has to set is declared (`agents.py`
says how, with an example): its own agent's there (Commands and Web pages, "Ask about each one" or "Allow all"; Its
tools; Commands it refuses; Allow once waits: 1, 5 or 15 minutes, or an hour), their defaults its settings'
(`harness.md`); a fenced agent's by its recipe, carried by the setup into its entry (`fence.agents[].settings`,
`setup.md`). A setting is one of five kinds: `pick` (one of its picks), `switches` (which are on), `list` (lines of
words, at most 100 of 200 characters), `seconds` (one of its picks), and (0.0.25) `levels` (each of its items Off, Ask
or On, `{"files": "on", "location": "ask", ...}`).

**On this phone** (0.0.25): every agent has one more, whatever its recipe declares: `phone`, a setting of the kind
`levels` (`agents.PHONE`, added by `with_phone`), what it may use of the phone: Files, Terminal, Location, Sensors and
battery, Network and Wi-Fi, Bluetooth, NFC tags (these three since 0.0.26), Web requests, Camera (Off or Ask only),
Microphone, Notifications, Opening links and files
(`phone-files.md`, What each agent may use). It is read at each request (`Desk.phone_call`), so a change never starts
one again; its own agent holds its tools to it too. Always allow on the phone sends the same change.

What the phone changes is kept in `agents.json` (above), never in `pocket-god.json`, and wins over the defaults;
"Use the usual settings" on the phone takes that agent's changes away. Its own agent takes them at its next run. A
fenced agent gets them in its files: each `<<setting:ID>>` in its `start`, `env` and files' text is filled in at its
start with its recipe's words (a pick's `gives`, written as it is: `'off'` keeps its quotes for YAML; the switches
off, with those `always_off`, as a JSON list, which YAML reads as a list too; the lines as a JSON list; the
seconds). So a change means a new start, and PocketGod waits until that agent is idle: no request of the phone's on
its way through, and no run the phone started or follows still going, as it says when asked
(`GET /v1/runs/<id>`: `started`, `queued`, `running`, `waiting_for_approval` and `stopping` are going; no answer, and
it waits). Then it starts it again, and the window says so:

```
12:40 My agent: Commands: Allow all (the phone). It starts again with this once it is idle.
12:41 My agent (in the fence) starts again, with what the phone changed in its settings.
12:41 My agent (in the fence): answering.
```

Only the phone's key changes them: the agents' tools keys are turned away, and no agent in the fence can read this
folder.

## Starting and stopping models

As a double-click on a launcher and closing its window do (`models.py`): a start runs the launcher in a window of
its own and waits for `models.port` to answer; a stop uses the launcher's `stop` command, or ends its window and
everything it started, then waits for the port to close. Either waits while the model is busy, unless told to go
anyway. One at a time. Which one runs is found from the process holding `models.port` and its parent windows (6
at most), matched to a launcher's file or command. On Windows with `netstat`, PowerShell's `Get-CimInstance` and
`taskkill`; elsewhere from `/proc`.

Whether each one's model is installed (0.0.18, `models.missing`), asked as a model gate asks the start files it is
handed: the launcher itself when it answers `check` (its text compares its first word with "check": `=="check"`, and
asked so it starts nothing), else the start file it hands a model gate (`--launcher "<file>"`; `%~dp0` is the
launcher's folder, a `%VARIABLE%` this computer has is read from it, and one only the launcher sets is read as the
folder, the launcher's or one of the six above it, that the rest of the path is in) when that one answers `check`.
Run with `cmd /c <file> check` (`sh` elsewhere), no window, in the file's folder, 3 seconds at most. Exit 0:
installed; anything else: what it printed is what is missing (which setup installs it). One that answers neither is
never run, and one that doesn't answer in time counts as installed until it is asked again. Asked when `GET /models`
is read, each in a thread of its own, the answers kept a minute (the list comes back at once, and with what was found
the next time the phone reads it); asked again before a start, which a missing one is refused.

## For a test

`POCKET_GOD_STATE` (its folder), `POCKET_GOD_PHONE_PORT` (the door's port), `POCKET_GOD_LOGS` (its logs folder, 0.0.38),
`POCKET_GOD_TEST_COMMANDS=1` (away from Windows: its own agent's commands run unlocked, for its checks),
`POCKET_GOD_FENCE=stand-in` (away from Windows: the fence's stand-in, `fence.md`).
