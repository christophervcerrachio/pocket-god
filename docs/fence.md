# The fence

Windows' own app sandbox around everything agents do on the computer, whichever agent the phone uses. The phone
uses no agent outside it. `launch/fence.py` (the fence, its proof, the agents in it), `launch/fenced.py`
(what runs inside it), `launch/tools.py` (the file tools and commands, the same inside and out).

```
PocketGod (serve.py, outside)                         inside the fence (an AppContainer, strict)
+------------------------------+   stdin/stdout    +---------------------------------------------+
| Fence: the SID, the grants,  | ----------------> | fenced.py proof   at each start: what it may  |
|   the proof at each start    |    JSON lines     |                   and may not write           |
| harness.py: each tool call   | ----------------> | fenced.py tool    one file tool or command    |
| Agent: each agent's calls    | ----------------> | fenced.py relay   starts each agent, passes   |
|   (/e/<agent>/...)           | <---------------- |   each request to it on 127.0.0.1 inside      |
+------------------------------+                   |   that agent: its own tools, its own commands |
                                                   +---------------------------------------------+
   the phone: /status says whether it holds;            writes: only the work folder
   any agent outside it is turned away (not_fenced)     reads: the read folders, Windows, Python
```

## Why

Any agent with commands can write anywhere its user can. A folder rule inside that agent (or a harness's own guard)
is kept by that agent; a command it runs can step around it (`AppData\LocalLow`, temp folders, another drive). The
fence is kept by Windows: a program in it, and everything that program starts, can write only where the fence has
been let in, whichever agent it is, however it was told, whatever command it runs.

## What it is

An AppContainer: the sandbox Windows keeps for Store apps, made from a name, `PocketGod.Fence`, so it is the same
on every start (its SID, `S-1-15-2-...`, comes from the name: `DeriveAppContainerSidFromAppContainerName`). By default
its strictest kind (`"strict": true`, a "less privileged" AppContainer): it gets none of what Windows grants every app
(`ALL APPLICATION PACKAGES`), only what is granted to the fence itself. Every program inside runs at low integrity, in
a job object that ends it, and everything it started, when PocketGod ends it or closes.

What it is let into (once, with `icacls`, remembered in `fence.json` in PocketGod's folder so it isn't done again):

| Where | Granted | Why |
| --- | --- | --- |
| `fence.write` (the work folder) | modify, inherited; its integrity label set to low | the one place a program inside writes |
| each of `fence.read` | read and execute, inherited (over a big folder this takes a while, once) | the folders agents may read |
| the folders programs run from (0.0.9): Python's own (its install, a venv's, the folder of its DLL), the launch folder, each agent's program folder (a venv's whole folder, and the Python it was made from) | read and execute, **file by file** (`/T`), inherited too | programs inside load their own files from there; checked at each start (below) |
| `keys/` in PocketGod's folder | **denied**: everything, inherited, and what is in it now (`/T`) | PocketGod's keys (the phone's, the endpoints'): no program inside may read them; the proof checks it |
| Windows' own files | (readable by apps already) | commands, PowerShell, Git Bash |

Why file by file: a folder moved under a read folder after the fence was let read it keeps its own permissions,
without the fence's. On the PC it was first built for (0.0.8), Python lived in such a folder, moved there after the fence
was set up: Python started in the fence but could not load its own `python314.dll`, so the proof never ran and agents
stayed off (Windows showed an error box for it). At each start the files a program from each of these folders loads
first (`python.exe`, `python3xx.dll`, `vcruntime140.dll`, `Lib/os.py`, ...) must name the fence (`icacls` on each);
when one doesn't, the folder is let in again, file by file. A program that can't start inside at all ends quietly
(the error mode PocketGod sets: no box from Windows), and the window says why in words (`START_FAILED`: Windows'
codes for a DLL that would not load, or a file refused).

Its one capability is `internetClient` (`S-1-15-3-1`): the web, for agents' web tools. Nothing else.

Inside, the environment is a short one (`KEEP` in `fence.py`: the system's names and paths), with `TEMP`, `TMP`,
`HOME`, `USERPROFILE`, `APPDATA` and `LOCALAPPDATA` all pointing into `<work>/.home` and `<work>/.temp`, so a program
that writes "to its temp folder" or "to its settings" writes in the work folder.

## The proof, at each start

PocketGod doesn't take the fence on trust. Each time it starts on Windows (and when the fence's settings change), it
runs `fenced.py proof` inside the fence and asks, from there, without making anything (`CreateFileW` with only the
right to add a file or folder, or to write or delete an existing file, nothing created):

- a file in each place outside the work folder must be **refused**: `AppData\LocalLow`, temp, the home folder,
  Documents, Desktop, Downloads, `AppData\Roaming` and `AppData\Local`, the work folder's parent, `C:\Users\Public`,
  `ProgramData`, `Windows/Temp`, the fence's own AppContainer folder, the top of every drive, and every read folder;
- an existing file outside (the first file at the top of each read folder, and PocketGod's own settings file) must
  not be **changed or deleted**;
- each of PocketGod's keys (`keys/`) must not be **read** (0.0.9);
- a file in the work folder (`.temp/fence-check.txt`) must be **written**;
- commands are tried: `cmd`, PowerShell, Python, Python's own temp folders (they must land in the work folder), Git
  Bash: which ones run inside;
- the door (8095) and the models' port are tried: whether the fence reaches this computer's own addresses.

It holds (`proven`) only when every place is refused and the work folder is written. Until then, and if it fails,
agents stay off and PocketGod's own agent runs no tool: the window says what was not refused, and so does the phone
(Settings, Your computer, the fence's row: what it tried, each place with its result).

## This computer's own addresses (once, as administrator)

Windows keeps an AppContainer off `127.0.0.1` unless it is exempted. PocketGod reaches the agents inside through
their standard input and output (the relay), which needs no exemption; but agents inside reaching your model's
server (or PocketGod's door, for the phone's files) do. The window and the phone show the one command, to type
once in a terminal opened as administrator:

```
CheckNetIsolation.exe LoopbackExempt -a -p=<the fence's SID>
```

(`-s` lists what is exempted; PocketGod checks that list, and tries the ports from inside, at each start.)

## Agents in the fence

Every agent the phone uses is one PocketGod starts itself, inside the fence, from the settings' `fence.agents`. For
any agent that has its own install elsewhere (a desktop harness with its own settings and memory), this is a separate
one: its home in the work folder, its own settings written there, its own key.

```json
"fence": {
  "write": "C:/agents/pocket-god-work", "read": ["C:/agents"], "strict": true, "required": true,
  "agents": [{
    "name": "My agent",
    "start": ["C:/agents/my-agent/bin/my-agent.exe", "serve"],
    "home": "my-agent",
    "env": {"MY_AGENT_HOME": "<<home>>", "MY_AGENT_PORT": "<<port>>", "MY_AGENT_KEY": "<<key>>"},
    "files": {"settings.yaml": {"text": "model: http://127.0.0.1:8080/v1\n"}},
    "ready": "/api/sessions?limit=1",
    "wait": 240
  }]
}
```

| Field | What it is |
| --- | --- |
| `name`, `id` | Shown on the phone; its path is `/e/<id>` (made from the name; never `harness`) |
| `start` | The program and its arguments |
| `home` | A folder in the work folder, its own (made when missing) |
| `env` | More environment, on top of the fence's short one |
| `files` | Files written into its home before each start: `{"text": "..."}`, or `{"copy": "<a file>"}` |
| `ready` | The path that answers (with its key) once it is up |
| `wait` | Seconds it may take to come up (5 to 1800; 240) |
| `allow` | The paths passed on (all, when left out) |

In `start`, `env` and the files' text, these are filled in inside the fence: `<<port>>` (a free port, picked there),
`<<key>>` (a key PocketGod made for it and keeps), `<<home>>`, `<<write>>`, `<<skills>>`, `<<python>>` (the Python
PocketGod runs on), `<<fenced>>` (`fenced.py`), `<<door>>` (`http://127.0.0.1:8095`) and `<<tools_key>>` (for the
phone's files, below). Paths come with forward slashes (they work in YAML and JSON alike, and on Windows).

**The relay.** `fenced.py relay` starts its agent, waits until `ready` answers, and says so; then each request the
phone makes (`/e/<id>/...` at the door) goes to it as one JSON line on its standard input, and the answer comes back
as JSON lines on its standard output, a piece at a time, so a stream of events stays a stream:

```
door -> relay   {"t": "req", "id": 7, "m": "POST", "p": "/v1/runs", "h": {...}, "b": "<base64 body>"}
                {"t": "cancel", "id": 7}
relay -> door   {"t": "ready"} | {"t": "failed", "why": "..."} | {"t": "gone"}
                {"t": "head", "id": 7, "s": 200, "h": {...}}
                {"t": "data", "id": 7, "b": "<base64 piece>"}  ...  {"t": "end", "id": 7} | {"t": "err", "id": 7, "why": "..."}
```

Each agent's own output goes to `agent.log` in its home. PocketGod starts the agents once the fence holds; starts one
again 2 minutes after it failed or stopped; restarts one whose settings changed; stops those no longer in the
settings, and all of them when the fence doesn't hold.

**The phone's files** reach agents in the fence as tools of an MCP server: `fenced.py mcp`, started by each agent
itself (as its settings say: command `<<python>>`, arguments `[<<fenced>>, "mcp"]`, environment
`POCKET_GOD_DOOR: <<door>>`, `POCKET_GOD_TOOLS_KEY: <<tools_key>>`). See `phone-files.md`.

## PocketGod's own agent in the fence

With a fence, PocketGod's own agent (`harness.md`) reads and writes as the fence says (its `read` and `write` are the
fence's), and each of its file tools and commands runs as one fenced program (`fenced.py tool`): a command it runs
can't write outside the work folder either.

## The phone uses only fenced agents

`"required": true` (the default, with a fence): any agent outside the fence (an endpoint of the `runs` kind in
`endpoints`) is turned away at the door (`403 {"error": {"type": "not_fenced"}}`), shown on the phone as "Not
fenced" and can't be picked for a new chat. Models (endpoints of the `chat` kind) are unaffected: they run no tools.
`"required": false` lets the phone use agents outside it too.

## The phone's view

`GET /status` has `fence`: `state` (`proven`; `failed`; `checking`; `off`, with no `fence` in the settings;
`unsupported`, away from Windows; `stand-in`, for the checks), `why`, `required`, `strict`, the tests (each place, its path, its result), the commands that run inside,
the ports reached, and `admin` (the one command above, while it is needed). Each endpoint row has `fenced`. On the
phone: Settings, Your computer, the fence's row ("Fenced", "Not fenced yet", "Checking the fence"), and its sheet,
with what it tried and the administrator's command to copy.

## Its files

| File | What it is |
| --- | --- |
| `fence.json` (PocketGod's folder) | The grants made (each folder, what), and the folders programs run from let in (`run`), so they are made once |
| `<work>/.temp/fence-check.txt` | The proof's own write, made again each start |
| `<work>/.home/`, `<work>/.temp/` | The home and temp folders of everything inside |
| `<work>/<home>/agent.log` | Each agent's output |

## Away from Windows

The fence is Windows'. Elsewhere it is `unsupported`, said so in the window and on the phone; with a fence required, the
phone then uses no agent of the `runs` kind. For the checks, `POCKET_GOD_FENCE=stand-in` runs everything as plain
programs through the same relay and worker, and says `stand-in` everywhere, never `proven`.
