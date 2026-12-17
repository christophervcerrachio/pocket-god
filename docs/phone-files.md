# This phone's files

Agents on the computer read PocketGod's own folder on the phone, all of it, and write in one place only: its
Downloads (0.0.20), text or, since 0.0.24, a file of any kind sent from the computer (an app's .ipa or .apk, a
picture, a zip). Nothing else on the phone is shared, and nothing is asked: on an iPhone, installed by TrollStore
or signed with an Apple ID alike, the folder is On My iPhone › PocketGod in the Files app; on Android, a place called
PocketGod in its Files app and in any app's file picker. Agents ask while PocketGod is open on the phone; the phone's
app does the reading and writing. `launch/phone.py` (the queue), the phone tools in `harness.py` and `fenced.py` (MCP), the page's
side in `src/app.js` (`phoneWork`, `phoneTool`, `phoneFiles`), and each app's own: `ios/app.c` ("The phone's files"),
`android/java/app/pocketgod/Files.java`.

```
any agent (on the computer)         PocketGod (serve.py)            the page (on the phone)        the app
 phone_list_files {"path"} ----->  Phone.call: queued      <----  GET /phone/next (held 25 s)
 (PocketGod's own: a tool;          ...                     ---->  {"id", "tool", "args"}  -----> {files: {op, path}}
  a fenced agent: MCP, through                                                                     PocketGod's folder
  POST /phone-tools/call)          answer, back to its agent <---  POST /phone/answer  <------  pgFiles(id, answer)
```

## The tools

| Tool | Arguments | What comes back |
| --- | --- | --- |
| `phone_list_files` | `path`: `""` for the two folders (`Downloads/`, `PocketGod/`), else `<folder>/<path in it>` | One line a thing in it: `name/` for a folder, `name  (<n> bytes)` for a file |
| `phone_read_file` | `path` | The file's text (up to 200 kB, cut at a whole character, "(... the rest left out)"), or what it is when it isn't text |
| `phone_write_file` | `path` (under `Downloads/`), `content` | Where it was written; anywhere else is refused |
| `phone_send_file` (0.0.24) | `from`: a file on the computer; `path`: `Downloads/<name>` (left out: its own name) | Where it was written and its size ("Written on the phone: Downloads/App.ipa (5242884 bytes)"); anywhere but Downloads is refused |

Paths are the folder's name, then the path inside it: `PocketGod/notes/ideas.md`, `Downloads/summary.txt`. The
PocketGod folder's own listing leaves out its Downloads, listed on its own. A path with `..` or `.` in it is refused;
so is one that leads outside its folder through a link.

## Who can use them

- **PocketGod's own agent**: its `phone` tools (`harness.md`; in `harness.tools`, on by default).
- **Agents in the fence**: an MCP server, `fenced.py mcp`, that each agent starts itself (stdio, JSON-RPC: the
  standard way agents take more tools). In each agent's settings, written by PocketGod into its home:

  ```yaml
  mcp_servers:
    phone-files:
      command: <<python>>
      args: [<<fenced>>, mcp]
      env:
        POCKET_GOD_DOOR: <<door>>
        POCKET_GOD_TOOLS_KEY: <<tools_key>>
  ```

  It offers the four tools; each call goes to the door (`POST /phone-tools/call`, with `X-PocketGod-Tools-Key`, a
  key PocketGod makes at each start and gives only to the agents it starts) and waits for the phone's answer. (An
  agent that loads its MCP tools only on demand should be set to offer them outright, so the model sees them.)
- Nothing else: the door's phone routes need the phone's key; the tools route needs the tools key.

## The queue (`phone.py`)

A request waits for the phone for up to 90 seconds. The phone asks for the next one (`GET /phone/next`, held up to 25
seconds while there is none) as long as PocketGod is open on it; when it hasn't asked for 45 seconds, a request is
answered at once: "PocketGod isn't open on the user's phone". Each answer (`POST /phone/answer {"id", "ok", "text"}`)
goes back to whichever agent asked.

## A file of any kind (`phone_send_file`, 0.0.24)

The other tools carry text; this one carries bytes. The file is read on the computer by the sender's own rules:
PocketGod's own agent reads it by its read folders (`tools.readable`: a file outside them, or in a place agents never
read, is refused before anything is sent); each agent in the fence reads it in its MCP server (`fenced.py mcp`), which
runs inside the fence, so only what the fence lets it read. A file up to 100 MB (`SEND_MOST`) goes; a bigger one is
refused before it is read.

It goes in parts of 2 MB (`SEND_PART`), one request each, through the same queue (each part has its 90 seconds): the
tool `phone_send_file` with `{path, data, part, parts, size}`, `data` the part's bytes in base64 (about 2.7 MB),
`part` counting from 0, `size` the whole file's bytes. Where it goes (`phone.phone_path`): `Downloads/<name>` as given;
`Downloads` alone, or nothing, its own name there; a name alone, into Downloads; any other folder refused. A part the
phone refuses stops the sending, said with its number ("Part 2 of 3: ...").

On the phone each part is a `put` (below): the first starts `.<name>.part` beside the file afresh, each next one is
added to its end, and after the last the whole is checked against `size` and put in the file's place, replacing a
file of that name (never a folder: one of that name is left as it is, and the part refused). A file that came short is
let go ("It came short on the phone and was let go: send it again."). The partial file starts with a dot, so neither
app lists it. A 5 MB .ipa is three parts; the answer to the last says where it is and its size.

## On an iPhone (`ios/app.c`)

- **The folder**: the app's own Documents, which the Files app shows as On My iPhone › PocketGod (its Info.plist's
  `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace`). Agents read all of it; its Downloads (made when
  missing) is the one place they write. You put files in it with the Files app (move, copy, or save from another
  app), and find there what agents wrote.
- The same however the app is installed, by TrollStore or signed with an Apple ID (Sideloadly, AltStore and the like):
  the same .ipa, which asks for no entitlements, so the app runs in its sandbox on every iPhone (0.0.21: `build.md`).
  The app opens no other folder: no Files picker, no typed path. (0.0.18 to 0.0.19 let agents read folders picked in
  Files or, with TrollStore, typed as paths, and let Downloads be another folder; the settings kept for them,
  `files.read` and `files.write`, are removed as the app starts.)
- A path is put together from its parts and must still be inside its folder once its links are followed (the nearest
  part of it that exists is the folder or inside it). Writing replaces a file whole (written beside it first).
- Listing leaves out hidden files, 500 things at most.
- **A file sent** (`put`, 0.0.24): only in Downloads; each part's base64 decoded (`NSData
  initWithBase64EncodedString:options:`; one that isn't base64 is refused); the first written to `.<name>.part`
  whole and atomically, each next one added at its end (`NSFileHandle`); after the last, its size (`NSFileSize`)
  checked against the one sent, then the old file removed and the partial one moved into its place. Anything gone wrong
  removes the partial file. It shows in the Files app as soon as it is in place.

## On Android (`Files.java`, `Folder.java`)

- **The folder**: `files/PocketGod` in the app's own storage, with its Downloads, made when missing. Android lets
  other apps reach an app's own storage only through it, so PocketGod offers the folder as a place of its own, called
  PocketGod (summary: "Read by agents on your computer"), in Android's Files app and file picker: a documents provider
  (`Folder.java`, Android's `DocumentsProvider`, declared in the manifest with `MANAGE_DOCUMENTS`, so only the system's
  own Files app and picker open it). There you save, copy, make, rename and remove files and folders in it, as in any
  other place; the folder itself and its Downloads stay. Nothing is asked: the files are PocketGod's own.
- Agents read all of it (plain files, a path's canonical form inside the folder's) and write only in its Downloads,
  each file written beside itself and then put in its place; Android's Files app is told of the change.
- **A file sent** (`put`, 0.0.24): only in Downloads, as on an iPhone: each part's base64 decoded
  (`android.util.Base64`), put together in `.<name>.part` by `Files.putPart` (the first part starts it, the rest are
  added to its end), checked against its size, then renamed into the file's place; Android's Files app told once it is
  whole.
- (0.0.17 to 0.0.19: agents read folders picked in Android's folder picker, each with Android's permission kept, and
  wrote in `Download/PocketGod`. Those permissions are given back and the setting removed once, as the app starts;
  what agents wrote in `Download/PocketGod` stays there.)

## On the page

The page asks for the next request while it is open and connected (`phoneWork`), passes it to the app
(`postMessage({files: {id, op, ...}})`, answered by `pgFiles(id, answer)`), and answers the computer. A part of a
file sent goes to the app as `{op: "put", path, data, part, parts, size}`, with a minute for the app to answer. In a browser
(not the app) it answers that the phone's files can't be reached from there. Settings, "This phone's files", shows the
two folders, each with where the phone shows it and what agents do there: Downloads ("Write") first, then PocketGod
("Read"). Where each is comes from the app (its `grants` answer), and reads the same before it answers: on an iPhone
"On My iPhone › PocketGod › Downloads" and "On My iPhone › PocketGod"; on Android "PocketGod › Downloads" and "Its own
place in Android's Files app" (there the folder is a place in Files, not a folder in a path). Under them, that agents read PocketGod's folder and write only in its Downloads while PocketGod is
open, and how to give them a file on this phone. Nothing there to choose, add or change (0.0.18 to 0.0.19 had the
pickers, a field for a typed path, and Downloads' Change).
