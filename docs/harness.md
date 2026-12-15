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
| `fetch_url` | web | A web page (http or https) as text, scripts and styles left out | 20 s, 100 kB |
| `run_command` | commands | A command (Windows: `cmd /c`), started in the write folder, under the lock (below), or in the fence | 120 s; the last 20 kB of what it printed |
| `phone_list_files` | phone | A folder on the phone you let agents read; `""` for those folders themselves | the phone answers while PocketGod is open on it (`phone-files.md`) |
| `phone_read_file` | phone | A file on the phone, as text (else what it is) | 200 kB |
| `phone_write_file` | phone | A text file on the phone, only in its Downloads | anywhere else is refused, by the phone |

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

Windows' mandatory integrity control, the lock browsers use for their sandboxes. A command runs as a low-integrity
process: a copy of PocketGod's own token with its level set to Low (`S-1-16-4096`), started with it
(`CreateProcessAsUserW`), suspended until it is in a job of its own (`kill on job close`), then let go. A low process
may read what you can read, and write only to what is labelled low.

At each start, and each change of its settings, PocketGod:

1. labels the write folder low: `icacls <write> /setintegritylevel (OI)(CI)low`. Everything made in it from then on is
   low too;
2. makes `<write>/.temp`, which commands get as `TEMP` and `TMP`;
3. tries the lock: a locked `echo` into `harness/lock-check-outside.txt` in PocketGod's own folder must fail, and one
   into `<write>/.temp/lock-check.txt` must work. They are the same two files every time, and nothing is deleted.
   If either test goes wrong, commands stay off and the window says why.

What that means for a command: it can read anything, run programs and use the network; it cannot write outside the
write folder (Windows' own low places, such as `AppData\LocalLow`, aside: nothing of yours is there), change
settings, or leave a program running: when it ends, is stopped, or passes 120 s, its job ends with everything it
started. Files put in the write folder before it was labelled keep their own label: commands can't change those
(`write_file` can). Away from Windows, commands are off.

## Asking first

`ask` holds the groups that wait for Allow once on the phone: by default `commands` and `web`. Either can send out
what was read (a web address can carry it), and a page it reads could try to talk the model into it. The phone shows
"PocketGod wants to run this command" (or "open this web page"), what it is, and Allow once or Deny. Deny tells the
model "The user denied this."; Stop while it waits ends the run. Writing in the work folder doesn't ask.

## The model a chat thinks with

The phone may send, with a message, the endpoint to think with: `POST /v1/runs {"input", "session_id", "model":
{"endpoint": "<id>"}}` (an id PocketGod has, else 404). The chat keeps it (`"model"` in its file) and the next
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
Delete keeps the file, marked `gone`, out of the list: nothing is deleted.

## Its settings

The `harness` part of `pocket-god.json`:

```json
"harness": {
  "name": "PocketGod", "model": "my-model",
  "read": ["C:/agents"],
  "write": "C:/agents/pocket-god-work",
  "tools": ["files", "write", "skills", "web", "commands"], "ask": ["commands", "web"], "steps": 40,
  "rules": ["C:/agents/rules.md"]
}
```

| Field | What it is | When left out |
| --- | --- | --- |
| `name` | What the phone calls it | PocketGod |
| `model` | The id of the endpoint it thinks with | the first model's server among the endpoints |
| `read` | The folders it may read | your home folder |
| `write` | The one folder anything it does may write to | (needed: without it, it is off) |
| `tools` | The groups it has: `files`, `write`, `skills`, `web`, `commands` | all |
| `ask` | The groups that wait for Allow once | `commands`, `web` |
| `steps` | The most tool calls one message may take (1 to 200) | 40 |
| `rules` | Files whose text it keeps to | none |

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
