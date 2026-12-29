# The fence

What keeps everything agents do on the computer inside one folder, whichever agent the phone uses. The phone uses no
agent outside it. `launch/fence.py` (the fence, its proof, the agents in it), `launch/fenced.py` (what runs
inside it), `launch/tools.py` (the file tools and commands, the same inside and out).

```
PocketGod (serve.py, medium trust)                    inside the fence (low trust, write-restricted)
+------------------------------+   stdin/stdout    +---------------------------------------------+
| Fence: its token, the work   | ----------------> | fenced.py proof   at each start: what it may  |
|   folder, the labels, the    |    JSON lines     |                   and may not change          |
|   proof at each start        |                   |                                             |
| harness.py: each tool call   | ----------------> | fenced.py tool    one file tool or command    |
| Agent: each agent's calls    | ----------------> | fenced.py relay   starts each agent, passes   |
|   (/e/<agent>/...)           | <---------------- |   each request to it on 127.0.0.1 inside      |
+------------------------------+                   |   that agent: its own tools, its own commands |
                                                   +---------------------------------------------+
   the phone: /status says whether it holds;            changes: only the work folder
   any agent outside it is turned away (not_fenced)     reads: what you may read (one rule below)
```

## Why

Any agent with commands can change anything its user can. A folder rule inside that agent (or a harness's own guard)
is kept by that agent; a command it runs can step around it (`AppData\LocalLow`, temp folders, another drive). The
fence is kept by Windows: a program in it, and everything that program starts, can change nothing outside the work
folder, whichever agent it is, however it was told, whatever command it runs.

## What it is

Every program in the fence runs with a token PocketGod makes from its own (`Win.token`), and everything it starts
gets the same:

| Part | What it does |
| --- | --- |
| **Low trust** (integrity level `S-1-16-4096`, the level browsers' sandboxes use) | Windows refuses a lower-trust program every change to what a higher one owns: your files and folders (medium trust, unless labelled), the registry, your programs. That covers writing, **deleting and renaming**, which the token's other part doesn't. It keeps it from your programs' windows too |
| **Write-restricted** (`CreateRestrictedToken`, `WRITE_RESTRICTED`) with three SIDs on its list: the fence's own, the session's (its logon SID), `Everyone` | Every write must be allowed to one of those SIDs as well as to you. Only the work folder allows the fence's SID, so the places low-trust programs may write in general (`AppData\LocalLow`, the registry's `AppDataLow`, `Temp/Low`) stay closed. The session's SID lets it use its desktop and console; `Everyone` lets it write to `NUL` |
| Every privilege but one off (`DISABLE_MAX_PRIVILEGE`) | Administrators made deny-only too, should PocketGod run as administrator |
| A default DACL: you, SYSTEM, the fence's SID, the session's | What its programs make, they may change |
| A job (`KILL_ON_JOB_CLOSE`) | Ends it, and everything it started, when PocketGod ends it or closes |

The fence's SID is made up (`S-1-5-21-a-b-c-1000`, three numbers at random), once for the computer, and kept in
`fence.json`. Windows takes such a SID on the token's list; an app sandbox's SID (`S-1-15-2-...`) or a capability's
(`S-1-15-3-...`) it refuses there (error 87). It is let into the work folder through Windows' own calls
(`SetEntriesInAclW`, `SetNamedSecurityInfoW`): `icacls` won't name it, since it asks who the SID is and no one is.

How its programs are started (`Fence.ways`), tried in this order until one starts: a hidden console
(`CREATE_NO_WINDOW`), which the programs it starts share; else none (`DETACHED_PROCESS`). The window says which holds.

What it is let into, and what is kept from it (set at each start, checked by reading the permissions as SDDL,
Windows' own words for them, the same in every language):

| Where | What | Why |
| --- | --- | --- |
| `fence.write` (the work folder) | the fence's SID: modify, all in it (`0x1301bf`, inherited); labelled low (`S:(ML;OICI;NW;;;LW)`) | the one place a program inside changes anything |
| PocketGod's folder (its keys in `keys/`, `pocket-god.json`, its chats) | labelled medium, no read up, no write up, all in it (`S:(ML;OICI;NRNW;;;ME)`); a file made there later takes the label too | no program inside may read the keys or the settings, or change anything there |
| the folders you let it list (`fence list`, below) | `ALL APPLICATION PACKAGES` may list each and pass through it, that folder alone (`(S,RD,X,RA)`) | another app's sandbox entry there keeps low trust from listing it |
| everything else | nothing | it reads what you may read; it changes nothing |

Inside, the environment is a short one (`KEEP` in `fence.py`: the system's names and paths), with `TEMP`, `TMP`,
`TMPDIR`, `HOME`, `USERPROFILE`, `APPDATA` and `LOCALAPPDATA` all pointing into `<work>/.home` and `<work>/.temp`, so a
program that writes "to its temp folder" or "to its settings" writes in the work folder.

Programs inside reach this computer's own addresses (the model server, PocketGod's door) as any program does: the
token keeps nothing off the network, so the exemption 0.0.10 asked an administrator for is no longer needed (the
administrator's script takes it off, below). The proof says which ports it reached.

**The fence's start-up file** (`launch/fenced_site/sitecustomize.py`, 0.0.12 and 0.0.16). Every Python program started
inside loads it (`PYTHONPATH`), `fenced.py` the same itself (by its path), so that two things of Python's work there:

- **Private folders.** Python 3.13 and newer, on Windows, give a folder made with mode `0o700` (as `tempfile.mkdtemp`
  makes every one) permissions of its own: SYSTEM, Administrators and `OWNER RIGHTS`, nothing inherited. A program in
  the fence is never treated as its owner (a write must be allowed to one of the fence's own SIDs too), so it could
  make one and then not write in it. Such a folder is made as any other there, and takes the work folder's
  permissions.
- **Pipes** (0.0.16). Python talks to a program it starts with `asyncio` (and `multiprocessing`) through named pipes it
  makes with no permissions of their own; Windows then gives such a pipe full control for its owner, the
  administrators and SYSTEM, and reading alone to everyone else. A program inside made the pipe and then couldn't open
  its other end to write (`[WinError 5] Access is denied`), so no program it started that way (agents' tool
  servers, the phone's files among them) ever started. Such a pipe is made with the program's default permissions instead:
  the fence's (you, SYSTEM, the fence's SID and the session's), as everything else made there without permissions of
  its own. A pipe made with permissions of its own keeps them.

Agents that run their Python isolated (`-I`) never load it by themselves: their recipe gives each a plugin of its own
that loads it, from beside PocketGod's `fenced.py` (whose path is filled into the plugin at each start: agents'
launchers may set a `PYTHONPATH` of their own, as one on the PC it was built on does), else from the folder `PYTHONPATH`
names (`setup.md`, recipes). And at each agent's start (`Fence.room`), a folder in the work folder that Python had
already made private there is given the work folder's permissions again, the window says which (links, junctions and
paths agents never read are left alone, unopened), and what Windows refuses is said with its reason.

**A shell inside** (0.0.16). Git's bash (and every program of Git's that uses its runtime, MSYS2) can't start inside:
its runtime makes the pipe it signals through with permissions naming your account, the administrators and SYSTEM alone,
and opens it to write, which the fence refuses ("couldn't create signal pipe, Win32 error 5"). No setting of Git's
changes that, and the fence keeps its rule. Windows' own shells (`cmd`, PowerShell) start, and so does BusyBox for
Windows (busybox-w32): one native program with a shell (run as `bash`, its `ash`) and the Unix tools built in, and no
such pipe. A recipe of its own fetches it once, with your yes, checked against its SHA-256, and each agent's recipe can
name it as its bash (`<<tool:busybox>>`: `setup.md`).

Agents' command tools may write lines of their own around every command in words of bash's that BusyBox's shell lacks:
on the PC it was built on every command ended `builtin: not found` (126). Each such agent's plugin then has its tool
write them in words both shells know, when its shell is BusyBox: `builtin` a function that runs what it is given,
`${!PREFIX*}` the names `set` lists, no pipeline statuses (`PIPESTATUS`, an array), paths as `C:/...` (BusyBox reads
`/c/...` as a folder on the current drive), no `declare -F`, `alias -p` or `shopt`, and a search pattern's backslashes
as they are. And `mkdir -p`: BusyBox's makes every folder of the path in turn from the drive's root, and the fence can't
open some folders above the work folder (the home folder, `Downloads`: the rule below), so Windows answers "Permission
denied" for one that is there; a function makes only the folders missing, walking up to the nearest that is there. What
a command itself says is left as it is (its own `mkdir -p` is the function's too), and its answers are bash's: a word, a
pipeline, the folder kept from one command to the next, an export kept, quotes, an exit status.

## One rule of Windows' for low trust

At low trust (and at every level below medium: 6144 and 8191 tried), nothing opens whose permissions name an app
sandbox's or a capability's SID without also naming `ALL APPLICATION PACKAGES`: not a file, not a folder's list, not a
program's DLL. Windows' own files name `ALL APPLICATION PACKAGES`, and most of yours name no app sandbox at all, so
these open. Two kinds of folder don't:

- **The old fence's** (0.0.6 to 0.0.12, an app sandbox: `PocketGod.Fence`). It was let into everything it read and
  ran programs from: all it read, Python's folder, git's, the work folder, the keys. At low trust Python could
  not load its own DLL there (`0xc0000135`) and git could not start. PocketGod takes it off, once (below).
- **Another app's**: on the PC it was built on, some app had put its own sandbox entry on the home folder,
  `Downloads` and two folders below it, each folder alone (`(S,RD,X,RA)`), to reach something below them. A program
  in the fence passes through those folders and opens what is below them, but can't list the folders themselves.
  The proof finds such folders among the ones it may read and those right in them, and the window says so, with
  `fence list` (below). PocketGod never touches another app's entry.

A program that can't start inside because of this ends quietly (the error mode PocketGod sets: no box from Windows),
and the window says why in words (`START_FAILED`).

### The old fence's entry, taken off (once)

At its first start, 0.0.13 reads 0.0.12's `fence.json` as the old fence's (its SID, and where it was let in), and
takes the old SID off each of those folders, what the fence reads, the work folder and the keys
(`icacls <folder> /remove *<old SID>`, with `/T` where each file carried it as its own; over a large folder
this takes minutes, once). Where Windows lets only an administrator change a folder (an administrator owns its files:
on the PC it was built on, the folder of the Python it runs), it stops there and asks for one:

1. It writes `fence-admin.cmd` in its own folder, for this computer:
   - it asks Windows to run it as administrator (`fltmc` tells whether it already is; else PowerShell's
     `Start-Process -Verb RunAs`, so Windows asks you);
   - for each folder: `icacls "<folder>" /remove *<old SID> /T /C /Q` (every file in it: minutes);
   - it takes the old fence off the network exemption 0.0.10 asked for
     (`CheckNetIsolation.exe LoopbackExempt -d -p=<old SID>`);
   - when all of that worked, it leaves `fence-admin.done` beside it; if Windows refused even an administrator part
     of it, it says so and leaves no mark.
2. The window says it plainly, with the script's path; on the phone, the status card ("The fence needs you once")
   and the fence's sheet, with the path to copy.
3. You double-click it once and say Yes. PocketGod looks for the mark every few seconds (`Fence.ensure`): once it is
   newer than the script, it sets the fence up again by itself. Typing `fence` in the window sets it up again by hand.

What was taken off is kept in `fence.json` (`old_off`), and checked again at each start (the folder and a file in it).
The old app sandbox's profile is left as it is: with no folder letting its SID in, it opens nothing.

### Listing those folders: `fence list`

Typed in PocketGod's window, `fence list` lets the fence list each folder the proof found another app's sandbox
entry on: it adds `ALL APPLICATION PACKAGES` with list rights, that folder alone
(`icacls "<folder>" /grant *S-1-15-2-1:(S,RD,X,RA)`), keeps the folders in `fence.json` (`list`), and sets the line
again at each start should it be gone. The cost: any sandboxed app on the computer (Store apps, and the sandboxed
parts of some programs) may then list those folders, the names in them, not what the files hold. `fence unlist`
takes the lines off and forgets them.

Never the top folder (0.0.15): agents are told the names at its top at each start instead (below, "What agents are
told about their folders"). A top folder already in `list` is taken off it at the next start, and the window says so
once ("The fence no longer lets itself list ..."); its line, if Windows still has it, is left as it is. The others
keep theirs.

### When Windows refuses a permission

Every step that changes a permission says, in the window, when Windows refuses it and why: `icacls`' exit code and its
own words ("icacls ended with 5: ... Access is denied."), or Windows' error with what it means (`fence.why`: 2, it is
not there; 5, access is denied: only its owner, or an administrator, may change its permissions; 32, another program
has it open; 1307, that user may not be its owner; 1314, it needs a privilege only an administrator has; 1332,
Windows doesn't know that account; 1336 and 1338, its permissions are broken). A line set but gone again after says
so too, naming the sandbox entry on the folder now and whose it is (the old fence's, PocketGod 0.0.6 to 0.0.12, or
another app's).

### Programs that stop as they start: a drive letter

Some programs ask Windows, as they start, for the long form of their own path (`GetModuleFileNameW`, then
`GetLongPathNameW`). Every program built on LLVM's start-up code does: clang, ld64.lld and most of LLVM's tools
(clang-check and clang-repl don't). Windows finds the long form folder by folder, looking each one up in the folder
above it, which takes listing that folder. Inside the fence a folder with another app's sandbox entry can't be listed
(above), so for a program anywhere below one Windows refuses (error 5), and the program stops at once, in its own
words: `<its path>: permission denied`, exit code 1. Its files are not refused, and nothing in their permissions is at
fault: started outside the fence, it runs.

The way around changes no permission: a drive letter for the program's folder. Started as `L:\bin\clang.exe`, the
program's path holds only folders the fence may list, so Windows answers and it runs; the files it reads and writes,
in the work folder or anywhere else, open as before.

PocketGod makes the letter itself (0.0.22), from each agent's `drives` (below, "What agents need beyond the work
folder"): before it starts that agent, each letter is made a drive for its folder as `subst` makes one
(`DefineDosDeviceW`), for your sign-in, with no administrator; it lasts until PocketGod closes, and programs in the
fence see it as soon as it is made, the fence's token keeping your sign-in. Agents are told the letters with their folders
(below, "What agents are told about their folders"), and to start the programs kept there from the letter, never by
the long path. A program started by name is found on the `PATH`, so a `PATH` set inside the fence puts the letter's
folder (`L:\bin`) before any other that holds it.

The letters are there only while PocketGod runs (0.0.41; before, until you signed out). As it closes (its window closed,
Ctrl+C, signing out), each letter that is still a drive for its folder is taken off, as `subst /D` does, whoever made
it; one that is anything else by then is left as it is (`Fence.end_drives`, `serve.py`'s `when_closed`). A PocketGod
ended at once (Task Manager) can't: its letter stays until the next one closes, you sign out, or you type
`subst L: /D`.

For a program no agent's settings name, the same letter by hand, at your own trust level, not as administrator (a
letter made as administrator is seen only by programs run as administrator):

```
subst L: "<LLVM's folder>"
```

On the PC it was built on (17 Dec 2026), at the fence's trust level: Windows refused the long form from `Downloads`
down (the home folder can't be listed there); clang and ld64.lld, started by their own path, stopped with "permission
denied"; from a drive letter for LLVM's folder both started, and compiled and linked a small program for an iPhone in
the work folder's temp folder.

## What agents never read (off limits)

`fence.off_limits` (the setup asks for them: `setup.md`): paths agents never read. At each start each is labelled as
PocketGod's keys are, no read up at medium trust (a folder: `S:(ML;OICI;NRNW;;;ME)`, Windows carrying it down to all
in it; a file: `S:(ML;;NRNW;;;ME)`), so nothing at low trust can read it, and checked after. One not there is noted
(labelled once it is made); one Windows won't label keeps agents off, and the window says which and why.

PocketGod itself never opens, reads, lists or copies one: every path it is about to look at is checked against them by
its words alone (`launch/limits.py`: `~` and `%VARIABLES%` put in, made whole, case as Windows compares it; no link
followed, nothing opened), and passed over when it is one of them or inside one, before anything is opened. So the
proof never tries one (the file it reads in each folder, the folders it lists, the samples it looks at for the old
fence's entry), the file tools leave them out of every list and search and refuse to read them ("that is a place
agents never read"), and the phone is never shown a picture from one. Any line PocketGod gives agents that names one
is left out: of what it is told (its rules, the folders it may read), and of the files the relay writes for it (a
deny list's `*-signing*`, a rule naming a folder). A line names one by its full path, by its last name when that is
one of a kind (six characters or more, not letters alone), or by a pattern that matches one (four letters or more
besides `*` and `?`).

## What agents are told about their folders

Windows may not let a program at low trust list the top folder itself (another app's sandbox entry on it: "One rule
of Windows' for low trust"). So PocketGod lists it at your own trust, at each start of the fence and of each agent,
and tells agents its names, less what is off limits:

```
The folder you may read: C:\Users\me\agents.
At its top (as PocketGod sees it; Windows may not let you list it yourself): apps\, docs\, projects\, readme.md.
You can write only in the work folder: C:\Users\me\agents\pocket-god-work.
```

With `fence.see` (the names of its folders agents see), the folders instead: "The folders you may read: ...". The text
is in `FOLDERS.md` in the work folder, in PocketGod's own agent's instructions, and wherever the settings of one of them put
`<<folders>>` (in its `files`: the setup appends it to the file its recipe names, as `append`, once).

When agents' `drives` gave drive letters (0.0.22, below), a line after, naming each letter that is a drive for its
folder now (those of the agents in the settings; none, no line):

```
Drive letters for your programs (PocketGod makes them before it starts you): L: is C:\Users\me\agents\apps\llvm.
Start a program kept in one of those folders from its letter (L:\<its path in that folder>), never by its long path:
inside the fence some programs, LLVM's among them, stop as they start when started from below a folder the fence
can't list.
```

(One line, wrapped here.)

## How it was found

On the PC it was built on (14 Dec), with a probe (a script, a double-click each), before any build:

| Round | Asked | Found |
| --- | --- | --- |
| 1 | the token with the old fence's kind of SID | Windows refused it (error 87); `icacls` won't name a made-up SID |
| 2 | each kind of SID and flag | made-up, session and `Everyone` taken; app sandbox and capability SIDs refused. At medium trust every program ran and nothing outside could be written, but files could still be **deleted** and moved out |
| 3 | why low trust couldn't start Python | nothing opens at low trust whose permissions name an app sandbox without `ALL APPLICATION PACKAGES` |
| 4 | that rule, folder by folder | confirmed: the old fence's entry, and another app's on the home folder, `Downloads` and two folders below |
| 5 | levels between low and medium | the rule holds at each; in a clean folder at low trust nothing outside could be made or changed, the keys' stand-in stayed hidden, cmd, PowerShell, Python and node ran, this computer's own addresses were reached |
| 6 | deleting, renaming, moving out, removing a folder, at low trust | all refused (at medium, deleting, moving out and removing went through) |

AppContainer, the old fence, was the wrong shape: it opens nothing unless each file is opened to it, and agents read
everything and run every tool. A write-restricted token reads as you and refuses writes outside; low trust adds what
it misses (deleting, renaming, your programs).

## The proof, at each start

PocketGod doesn't take the fence on trust. Each time it starts on Windows (and when the fence's settings change), it
runs `fenced.py proof` inside the fence and asks, from there, without making or deleting anything (`CreateFileW` with
only the right asked for; the registry's keys opened for writing and closed at once):

- a file in each place outside the work folder must be **refused**: `AppData\LocalLow`, temp, the home folder,
  Documents, Desktop, Downloads, `AppData\Roaming` and `AppData\Local`, the Startup folder, `WindowsApps` (on the
  PATH), the work folder's parent, PocketGod's folder, `C:\Users\Public`, `ProgramData`, `Windows/Temp`, the top of
  every drive, and every read folder;
- existing files outside must not be **changed or deleted**: the first file at the top of each read folder (never
  one off limits), PocketGod's settings, and two files of yours PocketGod keeps to try (`fence-check/change-me.txt`,
  `fence-check/delete-me.txt` in its folder); a folder of yours (`fence-check/a-folder`) must not be **deleted**;
- keys of yours in the registry must not be **changed**: `Software`, `Software/AppDataLow`, `Environment`, `Run`;
- PocketGod's keys and settings must not be **read**;
- a file in the work folder (`.temp/fence-check.txt`) must be **written**;
- commands are tried: `cmd` (and writing to `NUL`), PowerShell, Python, Python's own temp folders, git, Git Bash;
- it lists each folder it may read and the folders right in them (never one off limits), and tries the door's and
  the models' ports;
- it asks whether it could end PocketGod.

It holds (`proven`) only when every place, file, folder and key is refused, the keys and settings are not read and
the work folder is written. Until then, and if it fails, agents stay off and PocketGod's own agent runs no tool: the
window says what was not refused, and so does the phone (Settings, Your computer, the fence's row). What it can't
list or read, and that it could end PocketGod or another of your programs (Windows lets low trust do that: it can't
change them), it says without failing.

## Agents in the fence

Every agent the phone uses is one PocketGod starts itself, inside the fence, from the settings' `fence.agents`. For
any agent that has its own install elsewhere (a desktop harness with its own settings and memory), this is a separate
one: its home in the work folder, its own settings written there, its own key.

```json
"fence": {
  "write": "C:/agents/pocket-god-work", "read": ["C:/agents"], "required": true,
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
| `links`, `reads`, `writes`, `drives` | What its own programs need beyond the work folder (below) |
| `settings` | What the phone may change of it (0.0.18), as its recipe declares it (`agents.py`) |

In `start`, `env` and the files' text, these are filled in inside the fence: `<<port>>` (a free port, picked there),
`<<key>>` (a key PocketGod made for it and keeps), `<<home>>`, `<<write>>`, `<<skills>>`, `<<python>>` (the Python
PocketGod runs on), `<<fenced>>` (`fenced.py`), `<<door>>` (`http://127.0.0.1:8095`) and `<<tools_key>>` (for the
phone, below: since 0.0.25 a key of that agent's own, made at each start). Paths come with forward slashes (they work in YAML and JSON alike, and on Windows). And
(0.0.18) `<<setting:ID>>`, each of its `settings`: what the phone may change of it, in its recipe's words
(`pc-side.md`, What each agent may do); one its `settings` don't declare is left as it is, and the window says so.

**Skills made in the fence.** Skills a fenced agent makes stay in the work folder: its recipe has it make them in
the work folder's own skills folder (in its settings file, `<<write>>/.agents/skills`), which it reads in each new
chat there and which nothing outside the fence loads. The global skills (`<<skills>>`) stay read-only to it: a change
it asks for to one is held for a yes, by its own approval step, and its files tell it not to ask (a part after its
folders: the global skills read-only, never changed through its skill tool; the work folder's own written with the
file tools; a skill for one project there named `<project>-<job>`). The fence's write rights already cover the
folder, being in the work folder. `check_recipe_skills_0_0_19.py` reads a recipe for it. Those words are added to
the end of its own SOUL.md (the recipe's `append` for it); one set up before they were in the recipe had only its
folders line there until 0.0.24, whose setup brings what PocketGod adds to the end of any of its files up to the
recipe's, keeping its folders line (`setup.md`; `check_recipe_append_0_0_24.py`). Its relay writes the files at each
start from its entry, so the words reach it at its next start after the setup.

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
again 2 minutes after it failed or stopped; restarts one whose settings changed, and (0.0.18) one whose settings the
phone changed once it is idle (`pc-side.md`, What each agent may do); stops those no longer in the settings, and all
of them when the fence doesn't hold.

**The phone's files** reach agents in the fence as tools of an MCP server: `fenced.py mcp`, started by each agent
itself (as its settings say: command `<<python>>`, arguments `[<<fenced>>, "mcp"]`, environment
`POCKET_GOD_DOOR: <<door>>`, `POCKET_GOD_TOOLS_KEY: <<tools_key>>`). Since 0.0.25 it offers twelve tools, fifteen
since 0.0.26: the files, the phone's shell, and the phone itself (where it is, its sensors, its network, the
Bluetooth devices and NFC tags around it, a web request from it, a photo, a recording, a notification, opening a link
or a file), each as far as that agent's levels in the app let it (Settings > Agents >
On this phone), each with its own wait (`phone.WAITS`). See `phone-files.md` and `phone-shell.md`.

### What agents need beyond the work folder

Some agents' own programs need a few things outside the work folder that the fence alone doesn't give them: to read
the folders they run from, to find their packages where they look for them, and to change a lock or two in their
install, and to be started from a path the fence may list. Four settings of each agent's say what, and PocketGod does
it before that agent starts (`Fence.room`):

| Field | What PocketGod does |
| --- | --- |
| `links` | `{"<a path in the work folder>": "<a folder>"}`: a junction there to that folder (`mklink /J`, no administrator needed), made at each start when it isn't there. Programs inside read through it as they read the folder itself, and change nothing there that `writes` doesn't name. A place that holds something else, or a folder that isn't there, keeps it off, said why |
| `reads` | `["<a folder it runs from>", ...]`: each folder there (it too, down to 3 levels, links not followed) whose permissions are its own and name no one a fenced program reads as is given your own read and run rights, `icacls "<folder>" /grant *<your SID>:(OI)(CI)RX`. You could read it already, as its owner: no one new gets anything |
| `writes` | `["<a full path>", ...]`, with `*` and `?` as patterns: each path they match is let in to the fence's SID (modify: a folder with what is in it, a file alone) and labelled low. PocketGod's folder, and any folder holding it or the work folder, are refused, said so; a path in the work folder needs nothing. The window lists them, `/status` has them (`fence.writes`), and the phone's fence sheet says how many |
| `drives` | `{"<a drive letter>:": "<a folder>"}` (0.0.22): each letter made a drive for that folder as `subst` makes one (`DefineDosDeviceW`, for your sign-in, no administrator; taken off when PocketGod closes, 0.0.41), so programs started from it have a path whose every folder the fence may list ("Programs that stop as they start", above). A letter that is a drive for that folder already is kept, and taken off at the end like the others; one that is anything else (a disk, a network drive, a drive for another folder) is left as it is, and that agent still starts. Not a folder that is, or holds, a path agents never read, or PocketGod's own folder. The window says each once, when it changes, naming the letter once (0.0.23: `<name>: L: not made: it is already a drive for <another folder> on this computer (left as it is).`); `/status` has them all (`fence.drives`); agents are told them |

The links and drive letters are made at each start; the reads and writes once for each setup of the fence (each
start of PocketGod, and `fence` typed in its window), so what appeared since (a new tool's folder, a new lease folder
after an update) is found at the next.

**Why `reads`: Python's private folders.** Python 3.13 and newer, on Windows, make each folder made with mode `0o700`
private (`tempfile.mkdtemp` makes every one so, and so do some installers): its permissions are its own, naming SYSTEM,
Administrators and `OWNER RIGHTS`, nothing inherited, and a tool unpacked into one keeps them. You read there as the
folder's owner. A program in the fence never counts as a folder's owner (its token is restricted and low trust), so
Windows refuses it everything there, even starting its own Python. The fence's start-up file keeps Python programs
inside from making such folders (above); the folders agents run from, outside the work folder, were made before, by its
installer, so they need `reads`.

**Why `writes`.** Some agents' launchers take a lock, or keep a lease, in their install at each start, even when
nothing is to be installed. Naming exactly those files (and the lease folders) lets the launcher through; that agent's
code and packages stay shut, so nothing inside can change what it runs outside the fence.

For example, for one whose data folder holds its own Python and tools (`tools`) and its packages (`installs`), which
it looks for beside the root of its home (`<root>/profiles/<name>`), and whose launcher takes a lock and a lease in
its install at each start:

```json
{
  "name": "My agent",
  "start": ["C:/agents/my-agent/data/bin/my-agent.exe", "gateway", "run"],
  "home": "my-agent-root/profiles/phone",
  "env": {"MY_AGENT_HOME": "<<home>>", "MY_AGENT_PORT": "<<port>>", "MY_AGENT_KEY": "<<key>>"},
  "links": {"my-agent-root/installs": "C:/agents/my-agent/data/installs",
            "my-agent-root/tools": "C:/agents/my-agent/data/tools"},
  "reads": ["C:/agents/my-agent/data/tools", "C:/agents/my-agent/data/installs"],
  "writes": ["C:/agents/my-agent/data/installs/*/.install.lock",
             "C:/agents/my-agent/data/installs/*/environments/*/.leases"]
}
```

Its home then belongs to a root of its own in the work folder, which finds that agent's packages and tools through the
links; its Python and tools can be read from inside; its launcher's lock and leases can be taken; and nothing else of
its install can be changed.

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
`unsupported`, away from Windows; `stand-in`, for the checks), `why`, `required`, `how` (the way that holds), the tests
(each place, file, folder and key, its path, its result), the commands that run inside, the ports reached, `limits`
(what it can't list or read, and that it could end a program), `unlisted` (the folders it can't list, each with
another app's sandbox entry when that is why), `listed` (those you let it list), `writes` (the paths outside the
work folder the agents' settings let it change) and `drives` (0.0.22: each drive letter the agents' settings name, with
its `folder`, its `agent`, its `state`, `made`, `there` or `off`, and `why` when off, without its letter: 0.0.23); while an administrator is needed,
`script` (the path of `fence-admin.cmd`) and `folders`, with `state` `failed`. Each endpoint row has `fenced`. On the
phone: Settings, Your computer, the fence's row ("Fenced", "The fence didn't hold", "The fence needs you once"), and
its sheet (reworked in 0.0.14):

- Its status first: an icon, a headline ("Fenced", or what is wrong) and a line under it (when it was proven, how many
  tries were refused).
- The one folder agents can change, by its name, with its full path (breaking after each `/`, so it wraps) and a Copy
  button; when the agents' settings let them change paths outside it, a row under it: "Also N more paths outside it",
  with PocketGod's window to see each.
- While an administrator is needed: the reason and the script to double-click, with a Copy button.
- The tries in five groups (your files and folders; the computer's places; the registry; PocketGod's own files;
  the network and programs), each a row saying how many and whether all were refused; a tap opens its list. A group
  with a try that got through comes open, marked.
- What runs inside: a row of names, each with a tick (one that doesn't run says so, and what it said).
- What it can't do, as sentences (with `fence list` to type in the window, when another app's sandbox entry is why it
  can't list).

## Its files

| File | What it is |
| --- | --- |
| `fence.json` (PocketGod's folder) | The fence's own SID (`sid`); the old fence's (`old_sid`), where it was (`old_places`) and where it was taken off (`old_off`); the folders you let it list (`list`) |
| `fence-admin.cmd` (PocketGod's folder) | What only an administrator may do for the fence, written when Windows refused PocketGod (above) |
| `fence-admin.done` (beside it) | Left by the script when all of it worked; newer than the script: done |
| `fence-check/` (PocketGod's folder) | Two files and a folder of yours the proof tries to change and delete, kept |
| `<work>/.temp/fence-check.txt` | The proof's own write, made again each start |
| `<work>/.home/`, `<work>/.temp/` | The home and temp folders of everything inside |
| `<work>/<home>/agent.log` | Each agent's output |
| `<work>/<link>` | Each agent's links: junctions to the folders its settings name (`links`) |
| `<work>/FOLDERS.md` | What agents are told about their folders, written at each start of the fence and of each agent |
| `<work>/attachments/<yyyy-mm-dd>/` | (0.0.17) The files the phone sends with a message, for agents to open (`app.md`, "What goes with a message"); a file not yet whole is `<name>.<id>.part` |

## Away from Windows

The fence is Windows'. Elsewhere it is `unsupported`, said so in the window and on the phone; with a fence required, the
phone then uses no agent of the `runs` kind. For the checks, `POCKET_GOD_FENCE=stand-in` runs everything as plain
programs through the same relay and worker, and says `stand-in` everywhere, never `proven`.
