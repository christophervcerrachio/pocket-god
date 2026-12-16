# This phone's files

Agents on the computer can list and read the folders on the phone you let them read, and write in one place only:
Downloads. It asks while PocketGod is open on the phone; the phone's app does the reading and writing, as the phone
lets apps do it. `launch/phone.py` (the queue), the phone tools in `harness.py` and `fenced.py` (MCP), the page's
side in `src/app.js` (`phoneWork`, `phoneTool`, `phoneFiles`), and each app's own: `ios/app.c` ("The phone's files"),
`android/java/app/pocketgod/Files.java`.

```
any agent (on the computer)         PocketGod (serve.py)            the page (on the phone)        the app
 phone_list_files {"path"} ----->  Phone.call: queued      <----  GET /phone/next (held 25 s)
 (PocketGod's own: a tool;          ...                     ---->  {"id", "tool", "args"}  -----> {files: {op, path}}
  a fenced agent: MCP, through                                                                     picker, bookmarks,
  POST /phone-tools/call)          answer, back to its agent <---  POST /phone/answer  <------  pgFiles(id, answer)
```

## The tools

| Tool | Arguments | What comes back |
| --- | --- | --- |
| `phone_list_files` | `path`: `""` for the folders themselves, else `<folder>/<path in it>` | One line a thing in it: `name/` for a folder, `name  (<n> bytes)` for a file |
| `phone_read_file` | `path` | The file's text (up to 200 kB, cut at a whole character, "(... the rest left out)"), or what it is when it isn't text |
| `phone_write_file` | `path` (under `Downloads/`), `content` | Where it was written; anywhere else is refused |

Paths are the folder's name, then the path inside it: `Notes/ideas.md`, `Downloads/summary.txt`. A path with `..` or
`.` in it is refused; so is one that leads outside its folder through a link.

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

  It offers the three tools; each call goes to the door (`POST /phone-tools/call`, with `X-PocketGod-Tools-Key`, a
  key PocketGod makes at each start and gives only to the agents it starts) and waits for the phone's answer. (An
  agent that loads its MCP tools only on demand should be set to offer them outright, so the model sees them.)
- Nothing else: the door's phone routes need the phone's key; the tools route needs the tools key.

## The queue (`phone.py`)

A request waits for the phone for up to 90 seconds. The phone asks for the next one (`GET /phone/next`, held up to 25
seconds while there is none) as long as PocketGod is open on it; when it hasn't asked for 45 seconds, a request is
answered at once: "PocketGod isn't open on the user's phone". Each answer (`POST /phone/answer {"id", "ok", "text"}`)
goes back to whichever agent asked.

## On an iPhone (`ios/app.c`)

- **Reading**, two ways (0.0.18), in Settings, "This phone's files":
  - **Its path, typed** (`/var/mobile/Documents`, then Add; `~` is `/var/mobile`): kept as it is, and opened as it
    is for each request. iOS lets an app open a path it types only when it runs unsandboxed: installed by TrollStore,
    with the .ipa built for that (`devices.json`, `"trollstore": true`: `build.md`). The field shows only where a
    path can open (the app may list `/var/mobile`); a path it can't open is refused with why ("There's no folder at
    ...", "PocketGod may not open ...").
  - **Chosen in Files**: "Choose a folder in Files", with its one step that isn't plain under it ("Go into the folder,
    then tap Open."), opens the Files app's own picker for a folder (iOS 14's, `initForOpeningContentTypes:` with
    `public.folder`: inside a folder, Open at the top; 0.0.17's used iOS 13's, whose Open could stay grey): any folder
    On My iPhone, in iCloud Drive or another place Files shows. The app keeps a bookmark of each (in its settings),
    opened for each request. A folder whose bookmark has gone stale (moved) is kept again where it is. This is the way
    on an app signed with an Apple ID (Sideloadly, AltStore and the like), which opens no path it types.
  
  Each shows where it is under its name: a typed path as it is; a chosen one in the Files app's words ("On My iPhone
  › Notes", "iCloud Drive › Work"). "Remove" forgets one.
- **Writing**: Downloads, and nowhere else. Until another is chosen, PocketGod's own folder in the Files app (On My
  iPhone › PocketGod › Downloads: the app's Documents, shared by `UIFileSharingEnabled` and
  `LSSupportsOpeningDocumentsInPlace` in its Info.plist; made when missing): nothing to choose, as Android's
  `Download/PocketGod`. "Change" shows the ways to another: its path (`/var/mobile/Downloads`, where a path opens),
  or chosen in Files; either must be called Downloads, and a typed one written to. Once it is another, "Use
  PocketGod's own folder" goes back.
- A path is put together from its parts and must still be inside its folder once its links are followed (the nearest
  part of it that exists is the folder or inside it). Writing replaces a file whole (written beside it first).
- Listing leaves out hidden files, 500 things at most.

## On Android (`Files.java`)

- **Reading**: "Let agents read a folder" opens Android's own folder picker (the document tree); the app keeps
  Android's permission to read it (persisted), and reads only what is inside it.
- **Writing**: always `Download/PocketGod` on the phone (Android lets an app write there with no permission asked,
  and read back what it wrote). Agents name it `Downloads`. Nothing else is ever written. Android may name a file
  `notes (1).txt` when another app's `notes.txt` is there; the answer says the name it got.

## On the page

The page asks for the next request while it is open and connected (`phoneWork`), passes it to the app
(`postMessage({files: {id, op, ...}})`, answered by `pgFiles(id, answer)`), and answers the computer. In a browser
(not the app) it answers that the phone's files can't be reached from there. Settings shows the folders kept, each
with where it is and Remove; a field for a folder's path where one opens; "Choose a folder in Files" (on Android
"Choose a folder", "Go into the folder, then tap Use this folder."); and, apart, Downloads with where it is (on an
iPhone with Change). What the app refuses stays under them for 5 s (0.0.17's was drawn over at once).
