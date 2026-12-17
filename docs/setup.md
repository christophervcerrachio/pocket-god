# The setup: `setup.cmd` (`launch/setup.py`)

One setup for every computer. It asks only what you alone can answer, finds what is already there,
installs what is missing only when you say yes, and keeps your answers in PocketGod's settings (`pocket-god.json`). It
writes what it found and did to `setup-report.md` beside them, and never a key. Run it again any time: what is there
is found again, and kept.

```
setup.cmd                          Python 3.10 or newer found (or installed with winget, on your yes), then:
  launch\setup.py                  asks, step by step; Enter keeps what is in [brackets]
  launch\setup.py --check          finds and reports only: changes nothing but its report
  launch\setup.py --answers a.json the answers from a file: asks nothing, installs only what its "yes" names
```

Python's standard library only. On Windows it labels and proves with PocketGod's own fence code (`launch/fence.py`).
Elsewhere, everything but the fence (labels and the low-trust token are Windows').

## The steps

| # | What | Asked | Found | Installed, on your yes |
| --- | --- | --- | --- | --- |
| 1 | The folder agents read (the top folder), and which of its folders they see | the folder; the names (Enter: all) | the settings' `fence.read` | |
| 2 | What agents never read (off limits) | paths, one a line | the settings' `fence.off_limits` | each labelled (no install) |
| 3 | The work folder: the one folder agents change | the folder | the settings' `fence.write` | made when missing |
| 4 | Models | keep, or files by number, a `.gguf` path, a Hugging Face link | your launchers (`models.find`); `.gguf` files in the usual places | a link fetched (`"model"`) |
| 5 | The engine that runs them | | your launchers' own; llama.cpp's `llama-server` (PATH, winget, PocketGod's folder) | llama.cpp's release for this computer (`"engine"`) |
| 6 | The model gate: models start only through it | | yours (launchers with a status page) | PocketGod's own (`launch/gate.py`), a launcher per model |
| 7 | Python | | the one running it | by `setup.cmd` (`"python"` is its own yes) |
| 7 | Agents, by recipe | | each recipe's places | each recipe's installer (its id) |
| 7 | Tailscale, and its Serve | | `tailscale`, signed in, Serve's `/pocket-god` | Tailscale with winget (`"tailscale"`), its sign-in (`"tailscale-up"`), Serve (`"serve"`) |
| 7 | Pairing the phone | | the address on the tailnet, the phone key | (the key shown on screen only) |
| 7 | The fence, and its proof | | proven by PocketGod if it is open, else here | the old fence's admin script (`"fence-admin"`) |

The steps that need the folders (1 to 3) come first; when they can't be settled, it stops there and says why.

### 1 and 2: the folders agents read, and what they never read

- **The top folder** (`fence.read`, its first): agents may read it and all in it, but what is off limits. It is also
  the pictures folder the phone may be shown (`pictures`), and PocketGod's own agent reads there (`harness.read`),
  when those were the old top folder or not set.
- **Off limits** (`fence.off_limits`): paths agents never read, as you name them. Each is labelled as PocketGod's
  keys are, no read up at medium trust (`S:(ML;OICI;NRNW;;;ME)` on a folder, for all in it; `S:(ML;;NRNW;;;ME)` on a
  file), so no program at low trust can read it. They are checked by their words alone: PocketGod never opens, reads,
  lists or copies one, and passes over anything inside one before it looks at it (`launch/limits.py`). Only their
  label is read and set. One that isn't there is noted, and labelled at the start after it is made. One Windows won't
  label keeps agents off, and the window says which and Windows' reason.
- **Which folders they see** (`fence.see`): names at the top folder's top. Left out (the default): all of them.
  Agents are told the names at its top at each start (`FOLDERS.md` in the work folder, and `<<folders>>` in an
  agent's own files), less what is off limits. Windows may not let a program at low trust list that folder itself.

Off limits must not be the top folder, nor hold the work folder: the setup refuses those.

### 3: the work folder

`fence.write`: the one folder anything agents do may change. Made when missing. Not off limits, nor holding anything
that is. PocketGod's own agent writes there too (`harness.write`).

### 4 to 6: models, the engine, the gate

With launchers of your own (each a `.bat` or `.cmd` that starts a model, as the settings' `models.find` names them),
the setup keeps them, names the engines in the folder they run from (`models.server_port.from`), and says whether
your gate answers (`models.status`). Each launcher's window title starting with `models.title_prefix` says models
start only through it.

With none, or when you choose model files:

- **Models**: `.gguf` files in the usual places (`~/models`, Hugging Face's cache, LM Studio's, llama.cpp's own,
  four folders deep, none off limits), a path you give, or a Hugging Face link (`.../blob/...` or `.../resolve/...`)
  fetched on your yes into `<home>/models` (its size checked; a stopped fetch goes on where it stopped).
- **The engine**: llama.cpp's `llama-server`, found on the PATH, in winget's places, or in `<home>/engines`. Else, on
  your yes, its latest release for this computer from GitHub (`ggml-org/llama.cpp`): an NVIDIA card with a driver
  580 or newer gets the CUDA 13 build and its runtime, an older driver CUDA 12, another graphics card Vulkan, none
  the CPU build. Unpacked into `<home>/engines/llama.cpp/<release>-<kind>/`, then run once (`--version`).
- **The gate**: PocketGod's own (`launch/gate.py`), a launcher for each model in PocketGod's folder
  (`models/model_<name>.cmd`, its settings beside it as `<name>.json`), titled `Model gate - <name>`. The settings'
  `models` become those launchers alone, its status page `/gate/status` at port 8090, and the phone's model endpoint
  the gate's address. Models start only through it: the phone's model sheet starts and stops them.

`<home>`: where PocketGod puts what it fetches (`setup.home`), asked the first time something is fetched. Its default
sits beside PocketGod's folder (`pocket-god-files`), or `~/PocketGod`.

#### The gate (`launch/gate.py`)

```
python gate.py <model>.json
{"name": "My model", "model": "C:/models/my-model.gguf", "engine": "C:/.../llama-server.exe",
 "port": 8090, "server_port": 8091, "context": 16384, "args": [], "log": "C:/.../my-model.log"}
```

It starts the engine on `server_port` (127.0.0.1 only), passes everything sent to `port` on to it as it comes
(streamed), and answers `GET /gate/status` with `{"model": "starting" | "ready" | "failed" | "stopping",
"answering", "waiting", "port", "name", "why"}`. A message sent while the model loads waits for it (ten minutes at
most); `waiting` counts those. When the engine ends on its own, the model is `failed`, and `why` is the end of its log.
Closing the window ends both (on Windows the engine is in a job that ends with the gate).

### 7: Python, agents, Tailscale, the phone, the fence

- **Python**: the one running the setup. `setup.cmd` finds `py -3` or `python` (3.10 or newer), or installs Python
  3.13 with winget on your yes.
- **Tools, then agents**: first each recipe's tool (`kind: tool`: found, or installed on your yes; a one-file install
  is kept only when its SHA-256 is the recipe's, and the report says whether the one found still is), so agents'
  recipes can name one (`<<tool:ID>>`: BusyBox, the shell agents run commands with inside the fence, where Git's bash
  can't start). Then PocketGod's own agent (on when the settings have a `harness`), then each recipe's agent (below):
  found where its recipe says, installed by its installer on your yes; one with no entry in the fence yet gets its
  recipe's. One already in the fence is brought up to its recipe (0.0.16): a file it lacks added, a file the recipe
  keeps current (`"refresh": true`) made the recipe's again, what PocketGod adds to the end of any other (its
  `append`, such as SOUL.md's "Skills here": 0.0.24) made the recipe's with its folders line kept, an env name it
  lacks added, what the phone may change of it (its recipe's `settings`, 0.0.18) and the drive letters for its
  programs (its recipe's `drives`, 0.0.22: `fence.md`, "What agents need beyond the work folder") made the recipe's,
  and the report says which ("brought up to its recipe: SOUL.md"); `--check` says
  what is behind. Agents whose files don't tell them their folders yet get `<<folders>>` appended to
  the file their recipe names (`told_in`). Agents in the fence with no recipe are named, with whether their program is
  there.
- **Tailscale and Serve**: found where its installers put it, signed in (its name on the tailnet), and whether Serve
  hands `https://<computer>/pocket-god` to PocketGod's door (port 8095). With your yes: Tailscale installed with
  winget, signed in (`tailscale up`: your browser opens), and Serve set
  (`tailscale serve --bg --set-path=/pocket-god 8095`; again as administrator when Windows asks for one). Tailscale may
  ask you to turn on HTTPS for your tailnet first: the report says what it said.
- **Pairing the phone**: the address the app asks for, and the phone key, shown in the window (made when there is
  none). The report says the key was shown, never the key. With the address known (0.0.18), a QR code too, to scan
  with the phone's own camera (`pc-side.md`, The window): its code works once, within 10 minutes, with PocketGod
  open, and goes in `keys/pair.json`, never in the report.
- **The fence**: when PocketGod is open, it proves the fence again by itself when the settings change: the setup
  waits for that and reads its result. Else it proves it here, as PocketGod does at each start (`fence.py`, "The proof,
  at each start"). When the old fence's entry is still where only an administrator can take it off, it offers to run
  PocketGod's script for that as administrator.

## Answers in a file

```json
{
  "top": "C:/Users/me/agents",
  "see": ["notes", "projects"],
  "off_limits": ["C:/Users/me/agents/projects/signing", "C:/Users/me/agents/recovery-codes.txt"],
  "work": "C:/Users/me/agents/pocket-god-work",
  "models": "keep",
  "home": "D:/pocket-god-files",
  "recipes": ["C:/Users/me/agents/my-recipes"],
  "yes": ["engine", "model", "serve"]
}
```

| Key | What | Left out |
| --- | --- | --- |
| `top` | the folder agents read | the settings' |
| `see` | the names of its folders they see; `null`: all | as the settings have it |
| `off_limits` | paths they never read | the settings' |
| `work` | the work folder | the settings' |
| `models` | `"keep"`, or a list of `.gguf` paths and `https://` links to fetch | `"keep"` |
| `home` | where fetched engines and models go | `setup.home`, or its default |
| `recipes` | more folders of recipes | `setup.recipes` |
| `yes` | what may be installed or set: `"python"`, `"engine"`, `"model"`, a recipe's id, `"tailscale"`, `"tailscale-up"`, `"serve"`, `"fence-admin"` | nothing |

Anything a step would install that `yes` doesn't name is left, and the report says which yes it needs.

## Recipes

Each agent's recipe says where it is usually installed, how to install it, and how PocketGod starts it in the fence;
a tool's, where it is and how to install it (a command, or one file fetched and checked by its SHA-256):
`recipes/README.md`. Read from `recipes/` beside `setup.cmd`, from `recipes/` in PocketGod's folder, and from the
folders the answers (or `setup.recipes`) name. A recipe's file name is its id. Each agent's recipe may declare what
the phone may change of it (0.0.18: its `fence.settings`, `agents.py` says how), its files taking each as
`<<setting:ID>>` (`pc-side.md`, What each agent may do), and drive letters for the folders its programs are started
from (0.0.22: its `fence.drives`, `{"L:": "<a folder>"}`, which PocketGod makes before it starts that agent: `fence.md`,
"Programs that stop as they start"). A recipe also says where its agent keeps the skills it makes:
in the work folder's own skills folder, `<<write>>/.agents/skills`, read there alone, with the global skills
(`<<skills>>`) read-only to it, its files telling it so (`fence.md`, Skills made in the fence). One already in the
fence gets this, as any change to its recipe, at the next setup.

## What it writes

| File | Where | What |
| --- | --- | --- |
| `pocket-god.json` | PocketGod's folder | your answers (only when something changed, never in `--check`) |
| `pocket-god.before-setup.json` | beside it | the settings as they were before the setup first changed them |
| `setup-report.md`, `setup-report.json` | beside it | each part: how it is (ready, done, kept, skipped, needs you, failed), what was found or done, and why |
| `models/model_<name>.cmd`, `<name>.json` | beside it | PocketGod's own gate's launchers (when models were chosen) |
| `logs/gate/<name>.log` | beside it | each model's engine, as the gate ran it |
| `FOLDERS.md` | the work folder | the names agents are told (also at each start of the fence and of each agent) |
| engines, models | `<home>` | what was fetched |
| a tool's one file, and `README.md` beside it | where its recipe says (`install.download.to`) | the file, once its SHA-256 is the recipe's; what it is, its address and its SHA-256 |

The settings' `setup` part keeps `home`, `engine` (the engine found or installed) and `recipes`.
