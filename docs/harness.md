# PocketGod's own agent

It runs inside PocketGod on the computer (`launch/harness.py`, Python's standard library only), for whoever
has no agent of their own. The loop runs there, not on the phone, so it uses the computer's files, skills and
tools, and goes on while the phone sleeps. The phone reaches it like any agent with chats and runs (`endpoints.md`), at
`/pocket-god/e/harness/...`, and lists it as "PocketGod". It thinks with a model's server among PocketGod's endpoints:
the one New chat picked, kept with each chat, or the one its settings name.

```
the phone                    PocketGod (harness.py)                       the model (a model's server)
POST /v1/runs  ----------->  the chat, its instructions, the tools  ---->  /v1/chat/completions, streamed
events  <------------------  text as it comes; each tool it asks for <---  an answer, or tool calls
(Allow once / Deny) ------>  run here: read, write (one folder),
                             skills, web, commands (locked)
```

## A message, step by step

1. Your message joins the chat. The chat so far, its instructions (below) and the tools go to the model, streamed.
2. What it writes comes to the phone as `message.delta`; its thinking (`reasoning_content`, or `<think>...</think>`
   at the start) is kept with its turn and shown folded in the history.
3. Each tool it asks for: `tool.started`; for a tool that asks first, `approval.request`, and it waits for Allow once
   or Deny; the tool runs here; `tool.completed` (how long, whether it failed, the first 2000 characters of what came
   back). What came back goes to the model.
4. Again, until it answers without asking for a tool (`run.completed`), or Stop (`run.cancelled`), or the step limit
   (`steps`: a note says it stopped there), or something fails (`run.failed`, with why: no model running, the
   model's error).
5. (0.0.29) Steering: `POST /v1/runs/<id>/steer {"input"}` while it runs keeps the words (`Run.steers`); before each
   step they join the chat as your messages (`take_steers`), and an answer that came while words were waiting doesn't
   end the run: it takes one more step to read them. Once the run is over, 409 (`run_not_accepting_steer`). Words it
   never read (it was stopped, or failed) go back in its last event as `pending_steer`; the phone sends them as a
   message.

Its events can be read again from any point while it runs and for 5 minutes after (`last_seq`); after that the chat
holds the answer.

## Its instructions

Made again at each step: who it is ("You are PocketGod, working on the user's computer for them..."), the folders it
may read, the one folder it may write, `MEDIA:<path>` for a picture it made, your skills (name: description; it reads
one with `read_skill` before following it), and the text of each `rules` file: the rules the model keeps to in
every harness on the computer, when there is such a file.

## The tools

| Tool | Group | What it does | Limits |
| --- | --- | --- | --- |
| `list_files` | files | A folder's files (with sizes) and folders; `pattern` like `*.py` | 500 lines |
| `read_file` | files | A text file; `offset` (first line), `limit` (lines) | 2000 lines, 100 kB; not a binary file |
| `search_files` | files | Text in the files under a folder, any case; `pattern` | skips `.git`, `node_modules`, `__pycache__` and files over 2 MB; the first 100 lines found |
| `write_file` | write | Makes or replaces a text file, only inside the write folder; a path without a folder goes there | a link that leads out is refused |
| `read_skill` | skills | One of your skills, its `SKILL.md`, by name | 100 kB |
| `fetch_url` | web | A web page (http or https) as text, scripts and styles left out; the internet alone (0.0.41): this computer's own addresses, its network's and the tailnet's are refused before anything is sent, after each redirect too, and it goes straight to the site, never through a proxy (`outside`, `connect_out_there`) | 20 s, 100 kB |
| `run_command` | commands | A command (Windows: `cmd /c`), started in the write folder, under the lock (below), or in the fence | 120 s; the last 20 kB of what it printed |
| `phone_list_files` | phone | A folder on the phone you let agents read; `""` for those folders themselves | the phone answers while PocketGod is open on it (`phone-files.md`) |
| `phone_read_file` | phone | A file on the phone, as text (else what it is) | 200 kB |
| `phone_write_file` | phone | A text file on the phone, in its Downloads or (0.0.30) an app's folder in Apps | anywhere else is refused, by the phone |
| `phone_send_file` | phone | A file of any kind from the computer (`from`, where it may read) into the phone's Downloads (`path`, left out: its own name), in parts of 2 MB (0.0.24) | 100 MB; one outside its read folders refused before anything is sent (`phone-files.md`) |
| `phone_shell` | phone | A command line in the shell built into PocketGod on the phone (0.0.25), on `/Downloads` (written) and `/PocketGod` (read only); its folder kept from one call to the next (`phone-shell.md`) | 100 s; 100 kB back |
| `phone_location` | phone | Where the phone is, once (0.0.25) | 30 s on the phone |
| `phone_sensors` | phone | How it is held and moving, its compass, air pressure, battery, storage, which phone (0.0.25); its steps and memory, and what an iPhone is doing (0.0.26) | a second's reading |
| `phone_network` | phone | Its connections and addresses, the Wi-Fi it is on, its mobile network; on Android the connection in use and the Wi-Fi around it (0.0.26) | 40 s |
| `phone_bluetooth` | phone | The Bluetooth Low Energy devices around it, heard for `seconds` (0.0.26) | 1 to 30 s |
| `phone_nfc` | phone | One NFC tag held to the phone, with `why` shown (0.0.26; an iPhone needs PocketGod's TrollStore build) | a minute |
| `phone_fetch` | phone | A web request made from the phone (0.0.25): `url`, `method`, `headers`, `body`; `save` keeps what came back in its Downloads | 100 kB back; 100 MB kept |
| `phone_photo` | phone | A photo you take on the phone (0.0.25), sent to the computer; its path there comes back | you take it, or turn it down |
| `phone_record` | phone | A recording on the phone (0.0.25), sent to the computer; its path there comes back | 1 to 120 s |
| `phone_notify` | phone | A notification on the phone, now or `after` seconds (0.0.25) | 7 days ahead |
| `phone_open` | phone | A link opened on the phone, or a file in its folder in the share list (0.0.25: an app to install goes this way) | an install link refused |
| `phone_apps`, `phone_app`, `phone_app_look`, `phone_app_do`, `phone_app_logs` | phone | The apps PocketGod houses (0.0.30, `apps.md`): list them, open, reload, unload or remove one, read its screen (and a picture of it), tap, type and run JavaScript in it, read its logs | the phone's Apps item |
| `phone_app_install` | phone | An app from a folder here (`from`, where it may read; `id`): each file sent into `Apps/.incoming/<id>/`, then put in place (0.0.30) | 500 files, 50 MB; one outside its read folders refused before anything is sent |

Each `phone_` tool is held to its levels for the phone (0.0.25: Settings > Agents > PocketGod > On this phone, `phone`
in `agents.json`): Off refused here, Ask asked on the phone first (`phone-files.md`, What each agent may use). Its
rules tell the model so: that the phone tools reach the phone, not the computer, within what you allow there.

A tool that fails or is refused comes back to the model as `{"error": "..."}`, and the phone marks it with a cross.

## What it may read and write

- Read: anything inside the `read` folders, links followed; nothing in them is kept out.
- Write: `write_file` only inside the `write` folder; commands only there too, by Windows' lock.
- **In the fence** (0.0.6, when the settings have a `fence`: `fence.md`): `read` and `write` are the fence's, and each
  file tool and command runs as one program inside the fence (`fenced.py tool`): Windows itself refuses every change
  outside the work folder (writing, deleting, renaming), whatever a command does. The tools wait until the fence's
  proof has passed at the start ("PocketGod's own agent waits for the fence"); the window's line says "(inside the
  fence)". Its file tools read inside the fence too: a folder another app's sandbox entry keeps the fence from
  listing can't be listed until `fence list` (`fence.md`).

## The lock for commands (Windows)

Since 0.0.18 a command runs as the fence runs its programs (`fence.md`), with the fence's write-restricted token, so a
write needs one of its own SIDs let in too, and at low trust (Windows' mandatory integrity control, the lock browsers
use for their sandboxes). Low trust alone, before, still let a command write wherever Windows labels low:
`AppData\LocalLow`, the low temp folders. The token's SIDs are the lock's own (made up once for this computer, as the
fence's is, and kept in `harness/lock.json`: its own, so fenced agents are not let into this write folder by it), the
session's logon SID and Everyone; the lock's SID is let into the write folder alone. The token is made by
`fence.Win.token`, and a command started with it (`CreateProcessAsUserW`), suspended until it is in a job of its own
(`kill on job close`), then let go. It may read what you can read.

At each start, and each change of its settings, PocketGod:

1. labels the write folder low: `icacls <write> /setintegritylevel (OI)(CI)low`, and lets the lock's SID into it
   (modify, inherited by all in it: `fence.Win.grant`, as icacls won't name a made-up SID);
2. makes `<write>/.temp`, which commands get as `TEMP` and `TMP`; Python programs among them get the fence's start-up
   file (`POCKET_GOD_FENCED`, `launch/fenced_site` on `PYTHONPATH`), so the private folders and pipes they make are
   usable;
3. tries the lock: a locked `echo` into `harness/lock-check-outside.txt` in PocketGod's own folder must fail;
   LocalLow and your temp folder must refuse a new file (asked from inside without making anything there:
   `fenced.may_add`, through `<write>/.temp/lock-places.py`, as the fence's proof asks); one into
   `<write>/.temp/lock-check.txt` must work. They are the same files every time, and nothing is deleted. If any test
   goes wrong, commands stay off and the window and the phone say why ("the lock did not hold: a locked command could
   make a file in LocalLow (...)").

What that means for a command: it can read anything, run programs and use the network; it cannot write outside the
write folder, LocalLow included, change settings, or leave a program running: when it ends, is stopped, or passes
120 s, its job ends with everything it started. Files put in the write folder before it was labelled keep their own
label: commands can't change those (`write_file` can). A tool that insists on keeping its cache outside the write
folder fails there. Away from Windows, commands are off.

## Asking first

`ask` holds the groups that wait for Allow once on the phone: by default `commands` and `web`. Either can send out
what was read (a web address can carry it), and a page it reads could try to talk the model into it. The phone shows
"PocketGod wants to run this command" (or "open this web page"), what it is, and Allow once or Deny. Deny tells the
model "The user denied this."; Stop while it waits ends the run. Writing in the work folder doesn't ask.

It waits `wait` seconds (300; 0.0.18): with no answer by then the command isn't run, and the model is told "Not run:
no answer came within 5 minutes."; on the phone the question gives way to "Not run: no answer came in time." Before
0.0.18 it waited until an answer came.

`refuses` (0.0.18) lists the commands it never runs, asked or not, Allow all or not: patterns, `*` for any words,
whatever the case, spaces counted as one (`*rm -r*` refuses `RM  -R build`). The model is told which one refused it.
Left out, the list is `agents.py`'s: what deletes a whole folder or drive in cmd, PowerShell and a Unix shell (`rm -r`,
`rm -fr`, `rmdir /s`, `rd /s`, `del /s`, `Remove-Item -Recurse`, `Format-Volume`, `diskpart`).

The phone changes these in Settings > Agents (0.0.18; `pc-side.md`, What each agent may do): Commands and Web pages
("Ask about each one" or "Allow all": `commands` and `web` in `ask`), Its tools (`tools`), Commands it refuses
(`refuses`), Allow once waits (`wait`), and (0.0.25) On this phone (`phone`: what its phone tools may use there). Kept on the computer in `agents.json`, they win over its settings, from its
next run.

## The model a chat thinks with

The phone may send, with a message, the endpoint to think with: `POST /v1/runs {"input", "session_id", "model":
{"endpoint": "\<id>"}}` (an id PocketGod has, else 404). The chat keeps it (`"model"` in its file) and the next
messages use it; a chat without one uses the settings' `model`. New chat sends the models' own server when you pick
a launcher's model (and starts that model first), or another model's server by its id.

## Its chats

`harness/<id>.json` in PocketGod's folder (`pc-side.md`), one a chat, kept in memory once read:

```json
{"id": "pg_1797219604606_5fe6e0", "title": "What is in the work folder", "preview": "What is in the work folder?",
 "started_at": 1797219604.6, "last_active": 1797219611.2, "model": "local-model",
 "messages": [
  {"role": "user", "content": "What is in the work folder?"},
  {"role": "assistant", "content": "", "reasoning": "List it.",
   "tool_calls": [{"id": "call_1", "function": {"name": "list_files", "arguments": "{\"path\": \"...\"}"}}]},
  {"role": "tool", "tool_call_id": "call_1", "tool_name": "list_files", "content": "{\"output\": \"notes/\"}"},
  {"role": "assistant", "content": "One folder: notes.", "reasoning": null, "tool_calls": null}]}
```

A photo is kept as an `image_url` part of your message, and left out (an empty `url`) of the history the phone reads.
Delete keeps the file, marked `gone`, out of the list: nothing is deleted. A chat it doesn't have, or one gone, is
answered 404 with the agents' own word for it, `"code": "session_not_found"` (0.0.24), which the phone takes as
deleted (`app.md`, In 0.0.24).

## Its settings

The `harness` part of `pocket-god.json`:

```json
"harness": {
  "name": "PocketGod", "model": "my-model",
  "read": ["C:/agents"],
  "write": "C:/agents/pocket-god-work",
  "tools": ["files", "write", "skills", "web", "commands"], "ask": ["commands", "web"], "steps": 40,
  "rules": ["C:/agents/rules.md"], "refuses": ["*rm -r*", "*del /s*"], "wait": 300
}
```

| Field | What it is | When left out |
| --- | --- | --- |
| `name` | What the phone calls it | PocketGod |
| `model` | The id of the endpoint it thinks with | the first model's server among the endpoints |
| `read` | The folders it may read | your home folder |
| `write` | The one folder anything it does may write to | (needed: without it, it is off) |
| `tools` | The groups it has: `files`, `write`, `skills`, `web`, `commands`, `phone` | all |
| `ask` | The groups that wait for Allow once | `commands`, `web` |
| `steps` | The most tool calls one message may take (1 to 200) | 40 |
| `rules` | Files whose text it keeps to | none |
| `refuses` | The commands it never runs (patterns: Asking first, above) | what deletes a whole folder or drive |
| `wait` | Seconds Allow once waits, then the command isn't run (10 to 86400) | 300 |

Without a `harness` part it is off. With no model's server to think with, it is off too, and not listed on the
phone, until one is there.

## The window

When it starts, and when its settings change:

```
22:52 PocketGod's own agent: thinks with whichever model runs (the one you start from the phone); reads C:\agents;
writes only to C:\agents\pocket-god-work; tools: files, write, skills, web, commands; asks first: commands, web.
```

With `; commands off: <why>` when the lock could not be set up or did not hold; or, with nothing to think with,
`PocketGod's own agent is off: none of the endpoints is a model's server to think with yet.`

## Changing it

- A tool: an entry in `TOOLS` (its name, group, what the model is told, its parameters), its branch in
  `Harness.use()`, and a row in the table above.
- The routes are those of any agent with chats and runs (`endpoints.md`), so the phone needs nothing new for it.
