# This phone, for agents

Agents on the computer read PocketGod's own folder on the phone, all of it, and write in one place only: its
Downloads (0.0.20), text or, since 0.0.24, a file of any kind sent from the computer (an app's .ipa or .apk, a
picture, a zip). Since 0.0.25 they also have a shell on the phone over those two folders (`phone_shell`:
`phone-shell.md`), and, as far as you let each one, the phone itself: where it is, its sensors, a web request made
from it, a photo you take, a recording, a notification, and a link or a file opened (below). Nothing else on the
phone is shared: on an iPhone, installed by TrollStore or signed with an Apple ID alike, the folder is On My iPhone ›
PocketGod in the Files app; on Android, a place called PocketGod in its Files app and in any app's file picker. Agents
ask while PocketGod is open on the phone; the phone's app does the reading, writing and the rest.
`launch/phone.py` (the queue, and what each agent may use), the phone tools in `harness.py` and `fenced.py` (MCP),
`agents.py` (Settings > Agents > On this phone), the page's side in `src/app.js` (`phoneWork`, `phoneTool`,
`phoneFiles`, `askUser`, `takePhoto`, `recordSound`) and `src/shell.js`, and each app's own: `ios/app.c` ("The
phone's files", "The phone itself"), `android/java/app/pocketgod/Files.java` and `Phone.java`.

```
any agent (on the computer)         PocketGod (serve.py)            the page (on the phone)        the app
 phone_location {} ------------->  its levels: Off refused here
 (PocketGod's own: a tool;         Phone.call: queued, with  <----  GET /phone/next (held 25 s)
  a fenced agent: MCP, through     who asks and its levels   ---->  {"id", "tool", "args",
  POST /phone-tools/call, its                                        "agent", "level", "levels"}
  own tools key)                                                    Ask: asks you here first  -----> {files: {op: "locate"}}
                                                                                                    CoreLocation, or
                                   answer, back to its agent <----  POST /phone/answer  <------  Android's LocationManager
                                                                                                  pgFiles(id, answer)
```

## The tools

| Tool | Arguments | What comes back |
| --- | --- | --- |
| `phone_list_files` | `path`: `""` for the two folders (`Downloads/`, `PocketGod/`), else `<folder>/<path in it>` | One line a thing in it: `name/` for a folder, `name  (<n> bytes)` for a file |
| `phone_read_file` | `path` | The file's text (up to 200 kB, cut at a whole character, "(... the rest left out)"), or what it is when it isn't text |
| `phone_write_file` | `path` (under `Downloads/`), `content` | Where it was written; anywhere else is refused |
| `phone_send_file` (0.0.24) | `from`: a file on the computer; `path`: `Downloads/<name>` (left out: its own name) | Where it was written and its size ("Written on the phone: Downloads/App.ipa (5242884 bytes)"); anywhere but Downloads is refused |
| `phone_shell` (0.0.25) | `command`: a command line | What it wrote, then what it said wrong, then `(exit code <n>)` when it failed (100 kB at most). `phone-shell.md` |
| `phone_location` (0.0.25) | (none) | Latitude, longitude and how close; altitude, speed and heading where known; when; a map link |
| `phone_sensors` (0.0.25) | (none) | How it is held and moving, its compass, air pressure, light and proximity (Android), battery, storage, which phone; what it can't read |
| `phone_fetch` (0.0.25) | `url` (http or https), `method`, `headers` (an object), `body` (text), `save` (`Downloads/<name>`) | `HTTP <status>`, a few headers, then the text that came back (100 kB at most); with `save`, where it was kept and its size (100 MB at most) |
| `phone_photo` (0.0.25) | `why` (one line, shown) | Where the photo is on the computer (`attachments/<date>/photo-<time>.jpg`), its size; or that it was turned down |
| `phone_record` (0.0.25) | `seconds` (1 to 120, 10 when left out), `why` | Where the recording is on the computer (`recording-<time>.m4a`, `.webm` on Android), its length and size |
| `phone_notify` (0.0.25) | `title`, `text`, `after` (seconds from now, 0 to 7 days) | That it was shown, or set for when |
| `phone_open` (0.0.25) | `path` (a file in PocketGod's folder) or `url` (a link) | A file: the share list is open (the user picks the app); a link: opened. An app's install link is refused: an app goes to the phone as a file and is opened this way |

Paths are the folder's name, then the path inside it: `PocketGod/notes/ideas.md`, `Downloads/summary.txt`. The
PocketGod folder's own listing leaves out its Downloads, listed on its own. A path with `..` or `.` in it is refused;
so is one that leads outside its folder through a link.

## What each agent may use (0.0.25)

Each agent has its own levels for the phone, set in the app: Settings > Agents > its name > **On this phone**, one
row each, **Off**, **Ask** or **On** (`agents.py`'s `PHONE`, a setting of the kind `levels`, which every agent has
whatever its recipe declares; the computer keeps them in `agents.json`, and changing one never starts one again):

| Item | Its tools | Usual |
| --- | --- | --- |
| Files | `phone_list_files`, `phone_read_file`, `phone_write_file`, `phone_send_file` | On |
| Terminal | `phone_shell` | On |
| Location | `phone_location` | Ask |
| Sensors and battery | `phone_sensors` | On |
| Web requests | `phone_fetch` (and `curl`, `wget` in its shell) | Ask |
| Camera | `phone_photo` (Off or Ask only: a photo is always yours to take) | Ask |
| Microphone | `phone_record` | Ask |
| Notifications | `phone_notify` | On |
| Opening links and files | `phone_open` (and `open` in its shell) | Ask |

- **Off** is refused by the door before the phone hears of it ("\<agent> may not use the phone's location: it is off for
  it on the phone (PocketGod's Settings > Agents > \<agent> > On this phone)."), `phone.Phone.call`.
- **Ask**: the request goes to the phone with who asks; the phone shows a sheet over whatever is open, "\<agent> asks to
  know where this phone is", what it asks in a line ("GET https://...", "$ ls -l", a file's path; none for where the
  phone is, which the title says), and three keys:
  **Allow** (this once), **Always allow \<agent>** (its level becomes On, sent to the computer as a change in its
  settings), **Don't allow**. A minute with no answer, or the sheet put away, is a no ("Not allowed on the phone: it
  wasn't done."). A file sent in parts is asked about once, at its first part.
- **On**: done at once. A photo is never On: the camera sheet opens, and the photo is yours to take. A recording On
  starts at once, the sheet showing it and a key to stop.
- The door knows who asks: PocketGod's own agent asks it directly; each agent in the fence has a tools key of its own
  (`<<tools_key>>`, made for it at each start), so a call with one key is that agent's alone.
- The queue's wait grows with each tool (`phone.WAITS`: 30 s for sensors to 300 s for a photo or a recording), and by
  90 s more when the phone asks first (`ASK_WAIT`).
- iOS and Android ask the user again, once each, the first time the app uses the camera, the microphone, location,
  notifications, motion (the barometer, on an iPhone) and the local network: their own question, in the words of the
  app's Info.plist (`build.md`) or manifest.

## Who can use them

- **PocketGod's own agent**: its `phone` tools (`harness.md`; in `harness.tools`, on by default; the group is called
  "The phone" in its settings), held to its own levels.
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

  It offers the twelve tools (the eight 0.0.25 adds from `phone.TOOL_INFO`, the same words PocketGod's own agent
  gets); each call goes to the door (`POST /phone-tools/call`, with `X-PocketGod-Tools-Key`, a key PocketGod makes at
  each start for that agent alone) and waits for the phone's answer, as long as that tool may take. (Agents that
  load their MCP tools only on demand should be set to offer them outright, so the model sees them.)
- Nothing else: the door's phone routes need the phone's key; the tools route needs the tools key.

## The queue (`phone.py`)

A request waits for the phone for up to 90 seconds (0.0.25: each tool its own wait, `WAITS`, and `ASK_WAIT` more
when it asks you first); it carries who asks (`agent`, `agent_id`) and what that agent may do here (`level` for this
tool, `levels` for all, which its shell uses for curl and open). The phone asks for the next one (`GET /phone/next`, held up to 25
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

## The phone itself (0.0.25)

The page asks the app as it asks for the files, `{files: {id, op, ...}}`, answered by `pgFiles(id, answer)`:

| Op | Asks | Answers |
| --- | --- | --- |
| `locate` | (none) | `{lat, lon, accuracy, altitude, altitudeAccuracy, speed, course, at}` (metres, m/s, degrees, ms since 1970); once, 30 s at most |
| `sense` | (none) | `{motion: {gravity, acceleration, rotation}, heading: {magnetic, true, accuracy}, pressure: {kPa, relativeAltitude}, light: {lux}, proximity: {near}, battery: {level, state, lowPower}, storage: {free, total}, device: {model, system}, thermal, missing}`: what it can read within a second (gravity in g, lying face up `0, 0, -1` on both phones) |
| `fetch` | `{url, method, headers, body, save, max}` | `{status, statusText, url, headers, size, data, cut}` (`data`: the first `max` bytes in base64); with `save`: `{status, ..., saved, size}` |
| `notify` | `{title, text, after}` | `{ok}`, or why not |
| `open` | `{url}` or `{path}` | `{ok}`: a link opened, or the share list (iPhone) or the phone's list of apps (Android) shown for a file |

A photo and a recording are the page's own: it asks for the camera or the microphone (`getUserMedia`) in its sheets,
and each app grants them to the page's own address alone (`app.md`, `android.md`). The page sends what was taken to
the computer as a message's files go (`POST /files`, then its bytes: `uploads.py`), into the work folder's
`attachments/<date>/`, where agents in the fence open it, and answers with its path there.

The shell's file operations, on the same two folders by the same rules (`phone-shell.md`):

| Op | Asks | Answers |
| --- | --- | --- |
| `stat` | `{path}` | `{dir, size, mtime}`; list's entries carry `mtime` too |
| `get` | `{path, at, max}` | `{data, size, at, count}`: bytes of a file of any kind, from `at`, 4 MB a time at most, in base64 |
| `mkdir` | `{path}` | a folder in Downloads, and the folders it goes in |
| `write`, `put` | `{..., append: true}` | added to the end of the file there (`put` from a copy of it, part by part) |
| `move`, `copy` | `{from, to}` | to a path in Downloads (moved only from Downloads; copied from PocketGod's folder too); a file there replaced, never a folder, never into itself |
| `trash` | `{path}` | from Downloads to PocketGod › Trash (a number added to a name taken), never deleted |
| `grants` | | now with `free` and `total`: the room on the phone |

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
  initWithBase64EncodedString:options:`; one that isn't base64 is refused); the first written to `.\<name>.part`
  whole and atomically, each next one added at its end (`NSFileHandle`); after the last, its size (`NSFileSize`)
  checked against the one sent, then the old file removed and the partial one moved into its place. Anything gone wrong
  removes the partial file. It shows in the Files app as soon as it is in place.

- **The phone itself** (0.0.25, "The phone itself"): `locate` with CoreLocation (`requestLocation` once, after iOS's
  question the first time: `NSLocationWhenInUseUsageDescription`); `sense` from the motion the app already reads, the
  compass (`startUpdatingHeading`, once), the barometer (`CMAltimeter`, its handler a block made by hand:
  `GLOBAL_BLOCK`), the battery (`UIDevice`), the room (`NSFileManager`), the model (`sysctlbyname("hw.machine")`) and
  the heat (`NSProcessInfo`); `fetch` with `NSURLSession` (its delegate the scene's; `NSAllowsArbitraryLoads` lets a
  plain http address through, `NSLocalNetworkUsageDescription` names the local network); `notify` with
  UserNotifications (shown while PocketGod is open too: the app's delegate is the center's); `open` with
  `openURL:options:completionHandler:`, or `UIActivityViewController` for a file: the share list, where TrollStore
  is among the apps that open an .ipa. The camera and the microphone: `webView:requestMediaCapturePermissionFor
  Origin:...` grants them to the page's own address alone; the camera's picture plays in place
  (`allowsInlineMediaPlayback`).
- **The shell's operations** (0.0.25): `stat`, `get` (mapped, a range at a time), `mkdir`, `write` and `put` with
  `append` (`NSFileHandle`, `put` from a copy of the file there), `move` and `copy` (`NSFileManager`), `trash` (into
  Documents/Trash).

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

- **The phone itself** (0.0.25, `Phone.java`): `locate` with `LocationManager` (GPS, else the network; once,
  `requestSingleUpdate`; 30 s at most, then the last known place), after Android's question the first time; `sense`
  from the sensors it has (gravity, motion, gyroscope, compass from the magnetometer, pressure, light, proximity) for
  a second, the battery, the room, the model; `fetch` with `HttpURLConnection` on a thread of its own (plain http let
  through: `usesCleartextTraffic`); `notify` in PocketGod's own channel, now or by an alarm for later (`Reminder`, a
  receiver: it shows even with the app closed); `open` with `ACTION_VIEW` for a link, or Android's list of apps for a
  file (its `content://` address from PocketGod's place, read rights given to the app picked: an .apk goes to the
  package installer, `REQUEST_INSTALL_PACKAGES`). The camera and the microphone: `onPermissionRequest` grants them
  to the page's own address alone, after Android's question the first time.
- **The shell's operations** (0.0.25): as on an iPhone (`stat`, `get`, `mkdir`, `append`, `move`, `copy`, `trash`);
  a folder copied with all it holds (`copyAll`).

## On the page

The page asks for the next request while it is open and connected (`phoneWork`), passes it to the app
(`postMessage({files: {id, op, ...}})`, answered by `pgFiles(id, answer)`), and answers the computer. A part of a
file sent goes to the app as `{op: "put", path, data, part, parts, size}`, with a minute for the app to answer. In a browser
(not the app) it answers that the phone's files can't be reached from there. Settings, "This phone" (0.0.25; "This
phone's files" before), shows the two folders, then the Terminal (`phone-shell.md`); each with where the phone shows it and what agents do there: Downloads ("Write") first, then PocketGod
("Read"). Where each is comes from the app (its `grants` answer), and reads the same before it answers: on an iPhone
"On My iPhone › PocketGod › Downloads" and "On My iPhone › PocketGod"; on Android "PocketGod › Downloads" and "Its own
place in Android's Files app" (there the folder is a place in Files, not a folder in a path). Under them, that agents read PocketGod's folder and write only in its Downloads while PocketGod is
open, that what else each may use is in its settings under Agents, and how to give them a file on this phone. Nothing there to choose, add or change (0.0.18 to 0.0.19 had the
pickers, a field for a typed path, and Downloads' Change).
