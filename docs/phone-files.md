# This phone, for agents

Agents on the computer read PocketGod's own folder on the phone, all of it, and write in one place only: its
Downloads (0.0.20), text or, since 0.0.24, a file of any kind sent from the computer (an app's .ipa or .apk, a
picture, a zip). Since 0.0.25 they also have a shell on the phone over those two folders (`phone_shell`:
`phone-shell.md`), and, as far as you let each one, the phone itself: where it is, its sensors, a web request made
from it, a photo you take, a recording, a notification, and a link or a file opened; since 0.0.26 also its network,
the Bluetooth devices around it and an NFC tag held to it, and its steps and memory (below). Nothing else on the
phone is shared: on an iPhone, installed by TrollStore or signed with an Apple ID alike, the folder is On My iPhone ›
PocketGod in the Files app; on Android, a place called PocketGod in its Files app and in any app's file picker. Since
0.0.30 they also write in its Apps, where the apps PocketGod houses live, and use those apps: open them, read their
screens and logs, tap and type in them (`apps.md`). Agents ask while PocketGod is open on the phone; the phone's app
does the reading, writing and the rest.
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
| `phone_list_files` | `path`: `""` for the folders (`Downloads/`, `Apps/` since 0.0.30, `PocketGod/`), else `<folder>/<path in it>` | One line a thing in it: `name/` for a folder, `name  (<n> bytes)` for a file |
| `phone_read_file` | `path` | The file's text (up to 200 kB, cut at a whole character, "(... the rest left out)"), or what it is when it isn't text |
| `phone_write_file` | `path` (under `Downloads/`, or since 0.0.30 `Apps/<id>/`), `content` | Where it was written; anywhere else is refused |
| `phone_send_file` (0.0.24) | `from`: a file on the computer; `path`: `Downloads/<name>` (left out: its own name; or since 0.0.30 `Apps/<id>/<path>`) | Where it was written and its size ("Written on the phone: Downloads/App.ipa (5242884 bytes)"); anywhere but Downloads and Apps is refused |
| `phone_shell` (0.0.25) | `command`: a command line | What it wrote, then what it said wrong, then `(exit code <n>)` when it failed (100 kB at most). `phone-shell.md` |
| `phone_location` (0.0.25) | (none) | Latitude, longitude and how close; altitude, speed and heading where known; when; a map link |
| `phone_sensors` (0.0.25) | (none) | How it is held and moving, its compass, air pressure, light and proximity, battery, storage, which phone; since 0.0.26 its steps and memory; since 0.0.27 the same on both phones: steps since midnight (Android keeps its step counter's reading at midnight), memory as the phone's total and free and what PocketGod may still use; what it can't read |
| `phone_network` (0.0.26) | (none) | Each connection (Wi-Fi, mobile data, a VPN...) and its addresses; the one in use (its kind, interface, metered or not, its DNS servers); the Wi-Fi it is on (name, access point, signal, frequency; the name where the phone lets an app see it, else why); its mobile network; the Wi-Fi networks around it (name, access point, signal, frequency, security), strongest first. The same on both phones since 0.0.27 (an iPhone: Network.framework's path, libresolv, MobileWiFi's scan) |
| `phone_bluetooth` (0.0.26) | `seconds` (1 to 30, 8 when left out) | The Bluetooth Low Energy devices heard, strongest first: name, identifier, signal (dBm), what it sends at, services, maker's data |
| `phone_traffic` (0.0.36) | `seconds` (watch that long first, 0 to 30; 0 when left out), `app` (only those whose name holds it) | Which apps talk to which servers, each app with its own, the busiest first. An iPhone: each connection from iOS's own list (the server's address and port, TCP or UDP, its state, bytes in and out, since when, and the process that made it for another, such as Safari's pages); Android: each name an app looked up (the addresses it got, how often, when last), through PocketGod's VPN on the phone. Watched from the first ask until 10 minutes after the last |
| `phone_nfc` (0.0.26) | `why` (one line, shown) | One tag's records (links, text, data), its kind NDEF; or that none came within a minute. The same on both phones since 0.0.27 (Android's identifier and kinds, which an iPhone doesn't read, left out) |
| `phone_crashes` (0.0.28) | `name` (one report), `app` (only those whose name holds it) | The phone's crash reports, newest first (name, when, size), or one's text (200 KB at most); read only. An iPhone: iOS's crash folder, through the TrollStore app's read-only exception for it alone. Android: the log's crash buffer, once a computer has granted READ_LOGS (`adb shell pm grant app.pocketgod android.permission.READ_LOGS`); without it, the answer says so |
| `phone_fetch` (0.0.25) | `url` (http or https), `method`, `headers` (an object), `body` (text), `save` (`Downloads/<name>`) | `HTTP <status>`, every header (0.0.26; five before), then the text that came back (100 kB at most); with `save`, where it was kept and its size (100 MB at most) |
| `phone_photo` (0.0.25) | `why` (one line, shown) | Where the photo is on the computer (`attachments/<date>/photo-<time>.jpg`), its size; or that it was turned down |
| `phone_record` (0.0.25) | `seconds` (1 to 120, 10 when left out), `why` | Where the recording is on the computer (`recording-<time>.m4a`, `.webm` on Android), its length and size |
| `phone_notify` (0.0.25) | `title`, `text`, `after` (seconds from now, 0 to 7 days) | That it was shown, or set for when |
| `phone_open` (0.0.25) | `path` (a file in PocketGod's folder) or `url` (a link) | A file: the share list is open (the user picks the app); a link: opened. An app's install link is refused: an app goes to the phone as a file and is opened this way |
| `phone_apps` (0.0.30) | (none) | The apps PocketGod houses (id, name, version, running or open, about, actions, last error) and what an app is made of. `apps.md` |
| `phone_app` (0.0.30) | `id`, `action`: `open`, `reload`, `unload`, `remove` | What was done |
| `phone_app_play` (0.0.41, done by the computer) | `from`: the plugin's folder in the work folder; `steps`, or `play`, a kept play's name or `all`; `like`, `size`, `answers`, `excuse`; `result` | The plugin played in a browser on the computer, no phone needed: its pictures, and the faults measured in them (`apps.md`, Played on the computer first) |
| `phone_app_install` (0.0.30, done by the computer) | `from`: a folder on the computer; `id` (left out: the folder's name) | The app in place in `Apps/<id>/`, what it was before in the Trash as one folder, its data and logs kept |
| `phone_app_look` (0.0.30) | `id`, `picture` | What it shows, as lines, those to tap or type in numbered; with `picture`, where its picture is on the computer |
| `phone_app_do` (0.0.30) | `id`, `actions` (taps, typing, keys, choices, scrolling, waiting, its actions, JavaScript) | What each did, what it shows now, what it logged meanwhile |
| `phone_app_logs` (0.0.30) | `id`, `lines` (80; 400 at most) | Its last lines, from `logs/<day>.log` in its folder |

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
| Location | `phone_location` (and `location` in its shell) | Ask |
| Sensors and battery | `phone_sensors` (`sensors`, `battery`) | On |
| Network and Wi-Fi (0.0.26) | `phone_network` (`network`, `ifconfig`, `ip`, `wifi`) | Ask |
| Bluetooth (0.0.26) | `phone_bluetooth` (`bluetooth`) | Ask |
| Connections (0.0.36) | `phone_traffic` (`traffic`) | Ask |
| NFC tags (0.0.26) | `phone_nfc` (`nfc`) | Ask |
| Web requests | `phone_fetch` (and `curl`, `wget`, `dig`, `host`, `nslookup` in its shell) | Ask |
| Camera | `phone_photo` (Off or Ask only: a photo is always yours to take) | Ask |
| Microphone | `phone_record` | Ask |
| Notifications | `phone_notify` (`notify`) | On |
| Opening links and files | `phone_open` (and `open` in its shell) | Ask |
| Crash reports (0.0.28) | `phone_crashes` (`crashes`) | Ask |
| Apps (0.0.30) | `phone_apps`, `phone_app`, `phone_app_play`, `phone_app_install`, `phone_app_look`, `phone_app_do`, `phone_app_logs`, and writing in `Apps/` (with Ask, a yes holds ten minutes for that app) | On |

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
- The queue's wait grows with each tool (`phone.WAITS`: 30 s for sensors, 40 s for the network, 70 s for Bluetooth,
  100 s for a tag, to 300 s for a photo or a recording), and by 90 s more when the phone asks first (`ASK_WAIT`).
- iOS and Android ask the user again, once each, the first time the app uses the camera, the microphone, location,
  notifications, motion (the barometer and steps, on an iPhone: Motion & Fitness), the local network and Bluetooth;
  on Android also nearby devices (Bluetooth, with Location) and physical activity (steps): their own question, in
  the words of the app's Info.plist (`build.md`) or manifest. An iPhone asks nothing for a tag: its own sheet shows
  why, and you hold the tag to it or put the sheet away.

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

  It offers the fifteen tools (the eight 0.0.25 adds and the three 0.0.26 adds, from `phone.TOOL_INFO`, the same
  words PocketGod's own agent gets); each call goes to the door (`POST /phone-tools/call`, with `X-PocketGod-Tools-Key`, a key PocketGod makes at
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

`install` (0.0.30, `phone_app_install`, done for both agents: `harness.py` and `fenced.py`'s MCP tool) sends a folder
from the computer as an app: `phone_app {action: "begin"}`, then each file to `Apps/.incoming/<id>/` with
`phone_send_file` (names starting with a dot, `node_modules`, `__pycache__`, `data/` and `logs/` left out; 500 files
and 50 MB at most), then `phone_app {action: "install"}` (`apps.md`, "Putting an app in place").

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
| `sense` | (none) | `{motion: {gravity, acceleration, rotation}, heading: {magnetic, true, accuracy}, pressure: {kPa, relativeAltitude}, light: {lux}, proximity: {near}, battery: {level, state, lowPower}, storage: {free, total}, steps: {steps, meters, floors, since}, activity, memory: {total, app or free}, device: {model, system}, thermal, missing}`: what it can read within a second (gravity in g, lying face up `0, 0, -1` on both phones; `steps` since `midnight` on an iPhone, with `activity`: still, walking, running, cycling or in a vehicle; since `the phone started` on Android; `memory.app` how much more an iPhone lets PocketGod use, `memory.free` Android's free memory) |
| `network` (0.0.26) | (none) | `{interfaces: [{name, kind, up, addresses: [{address, prefix}]}], active: {kind, interface, metered, down, up, dns} (Android), wifi: {ssid, bssid, rssi, frequency, speed} or {why}, mobile: {operator, country, kinds}, nearby: [{ssid, bssid, rssi, frequency, security, age}] (Android) or nearbyWhy, missing}` (`kind`: Wi-Fi, mobile data, VPN, tunnel, hotspot, AirDrop, wired or USB, Wi-Fi Direct, Bluetooth; `down`, `up` in kbit/s; `age` in seconds) |
| `bluetooth` (0.0.26) | `{seconds}` (1 to 30) | `{devices: [{id, name, rssi, tx, services, maker, connectable}], why}` (`maker`: `0x<company> <bytes>` in hex; `services` short where they are Bluetooth's own: `FE2C`) |
| `traffic` (0.0.36) | `{seconds}` (0 to 30) | `{how, since, watching, flows, note}`: `how` is `connections` on an iPhone (`flows`: `[{app, id, process, via, pid, proto: tcp or udp, address, port, local, localPort, state, rx, tx, first, last, open}]`, bytes and ms since 1970) and `lookups` on Android (`[{app, id, proto: dns, host, addresses, count, first, last}]`); `since`: when the watch began; `note`: what the phone adds (iOS has given nothing yet; Android's VPN turned off) |
| `nfc` (0.0.26) | `{why}` | `{kind, id, techs, records: [{type, uri or text or data}]}`: the first tag held within a minute (`type` link, text, a MIME type, or the record's own; `data` in hex) |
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
- **Apps** (0.0.30): `Documents/Apps`, made when missing, written as Downloads is; the folder's own listing leaves it
  out, listed on its own. Each app there runs in a web view of its own (`apps.md`); `applook {app, path}` takes a
  picture of a running one (`takeSnapshotWithConfiguration:`) and writes it as a PNG at `path`.
- **A file sent** (`put`, 0.0.24): in Downloads (and Apps since 0.0.30); each part's base64 decoded (`NSData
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
- **Its network, Bluetooth, NFC, steps** (0.0.26, "its network, the Bluetooth devices around it, an NFC tag"): each
  framework is loaded the first time it is asked for (`dlopen` by its system path: iOS's own, in its shared cache)
  and its delegate's protocol taken on then, so the app starts as before and loads no more libraries.
  - `network`: every address with `getifaddrs` (its kind by the connection's name: en0 Wi-Fi, pdp_ip mobile data,
    utun a tunnel, a VPN once it has an address of its own; a netmask's prefix counted, a short one too; a link-local
    address shown without its interface's number, as ifconfig shows it); the Wi-Fi's name and access point with
    SystemConfiguration's `CNCopyCurrentNetworkInfo` (iOS tells it only with the TrollStore build's Wi-Fi
    entitlement and Location allowed; otherwise `wifi.why` says so); the mobile network's kinds (LTE, 5G...) with
    CoreTelephony's `CTTelephonyNetworkInfo`. iOS lets no app list the Wi-Fi networks around it (`nearbyWhy`).
  - `bluetooth`: CoreBluetooth's `CBCentralManager` on the main queue; iOS asks the first time
    (`NSBluetoothAlwaysUsageDescription`); it looks once Bluetooth says it is on, for the seconds asked, keeping each
    device's latest (identifier: the one iOS gives it, not its address); off, or not allowed, said; 20 s more for
    iOS's question, then "Bluetooth didn't come on for PocketGod in time".
  - `traffic` (0.0.36): NetworkStatistics, iOS's own list of every connection (a private framework in the shared
    cache, opened with `dlopen`, its functions by name): `NStatManagerCreate` on the main queue, every TCP and UDP
    socket added (`NStatManagerAddAllTCP`, `NStatManagerAddAllUDP`), each handed over as a source whose description
    (`kNStatSrcKeyProcessName`, `PID`, `EPID`, `Local`, `Remote`, `TCPState`, `Provider`) and counts (`RxBytes`,
    `TxBytes`) come to blocks laid out by hand, one set to a slot of 400. TrollStore's entitlement
    `com.apple.private.network.statistics` opens it; first the kernel's door (the control
    `com.apple.network.statistics`) is tried, and refused there, the answer says so with its error. A socket made for
    another process (Safari's pages by WebKit's networking) is put under that one (`via`: the maker). Apps by their
    names and identifiers from `LSApplicationWorkspace`, iOS's own processes in words (Apple push, Name lookups...).
    Watched from the first ask to 10 minutes after the last (`trafficIdle`); a connection gone kept 5 minutes; only
    those with a server (not the phone itself, nor one only listening). Not yet run on a phone.
  - `nfc`: CoreNFC's `NFCNDEFReaderSession` (its sheet shows `why`; one tag, then it ends): link records with the NFC
    Forum's 36 beginnings (`https://www.` and the rest), text records (UTF-8 or UTF-16), others by type in hex. It
    needs the TrollStore build's NFC entitlement (`app.md`): without it, "This iPhone can't read NFC tags in this
    PocketGod: its TrollStore build (with the NFC entitlement) can."; put away, or no tag in a minute, said.
  - `sense`: steps, metres and floors since midnight with CoreMotion's `CMPedometer` (its answer handed to the main
    thread), what it is doing over the last ten minutes with `CMMotionActivityManager` (both after iOS's Motion &
    Fitness question: the first time, "the phone is asking about Motion & Fitness now: answer it, then ask again"),
    the phone's memory (`NSProcessInfo physicalMemory`) and how much more PocketGod may use
    (`os_proc_available_memory`).

## On Android (`Files.java`, `Folder.java`)

- **The folder**: `files/PocketGod` in the app's own storage, with its Downloads, made when missing. Android lets
  other apps reach an app's own storage only through it, so PocketGod offers the folder as a place of its own, called
  PocketGod (summary: "Read by agents on your computer"), in Android's Files app and file picker: a documents provider
  (`Folder.java`, Android's `DocumentsProvider`, declared in the manifest with `MANAGE_DOCUMENTS`, so only the system's
  own Files app and picker open it). There you save, copy, make, rename and remove files and folders in it, as in any
  other place; the folder itself and its Downloads stay. Nothing is asked: the files are PocketGod's own.
- **Apps** (0.0.30): `files/PocketGod/Apps`, written as Downloads is; each app there runs in a web view of its own
  (`Apps.java`, `apps.md`); `applook {app, path}` draws a running one into a picture and writes it as a PNG at `path`.
- Agents read all of it (plain files, a path's canonical form inside the folder's) and write in its Downloads (and Apps),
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
- **Its network, Bluetooth, NFC, steps** (0.0.26, `Phone.java`):
  - `network`: every connection and its addresses (`NetworkInterface`; its kind by name: wlan Wi-Fi, rmnet and ccmni
    mobile data, tun VPN, swlan and ap hotspot, p2p Wi-Fi Direct), the one in use (`ConnectivityManager`: its kind,
    metered or not, its speed, its DNS servers), the Wi-Fi it is on and the networks around it (`WifiManager`: a
    fresh look, 5 s at most, Android allowing a few a minute, else its last; their names only with Location allowed
    and on, else why), the mobile network's operator and country (`TelephonyManager`; its kind only where Android
    tells it without the phone permission).
  - `bluetooth`: `BluetoothLeScanner` at its quickest, for the seconds asked; Android asks the first time (12 and
    newer: nearby devices and Location; 10 and 11: Location), and hears devices only with Location on; each device by
    its address, its name from what it sends, services short as an iPhone says them.
  - `traffic` (0.0.36): `Lookups.java`, a VPN that stays on the phone: its own DNS server, 10.111.222.2, is the one
    address it routes, so every app's name lookups come to it (none of PocketGod's own: it is left out) and nothing
    else does. Each is read with the app that sent it (`getConnectionOwnerUid`), its name and the app's noted, passed
    on to the network's own DNS server as it was (a socket protected from the VPN, bound to that network), and the
    answer handed back with its addresses kept (A and AAAA). Android asks the user once (`VpnService.prepare`, then
    `onActivityResult`); while another VPN is on (Tailscale, say) it is not started, and the answer says so, since
    Android runs one VPN at a time. Lookups made encrypted by an app itself (DNS over HTTPS), or with Private DNS set
    to a provider, go straight there and are not seen. Watched until 10 minutes after the last ask; Android turning
    it off (`onRevoke`) said in `note`. Not yet run on a phone.
  - `nfc`: reader mode (NFC A, B, F and V) while PocketGod is open, a note on the screen with `why`; the first tag's
    identifier, kinds and NDEF records (text, links by `NdefRecord.toUri`, MIME types; others in hex); a minute at
    most.
  - `sense`: steps from the step counter (since the phone started), after Android's question about physical activity
    the first time ("the phone is asking about physical activity now: answer it, then ask again"); memory from
    `ActivityManager.MemoryInfo` (total and free).

## On the page

The page asks for the next request while it is open and connected (`phoneWork`), passes it to the app
(`postMessage({files: {id, op, ...}})`, answered by `pgFiles(id, answer)`), and answers the computer. A part of a
file sent goes to the app as `{op: "put", path, data, part, parts, size}`, with a minute for the app to answer. In a browser
(not the app) it answers that the phone's files can't be reached from there. Settings, "This phone" (0.0.25; "This
phone's files" before), shows the folders (Apps between them since 0.0.30), then the Terminal (`phone-shell.md`); each with where the phone shows it and what agents do there: Downloads ("Write") first, then PocketGod
("Read"). Where each is comes from the app (its `grants` answer), and reads the same before it answers: on an iPhone
"On My iPhone › PocketGod › Downloads" and "On My iPhone › PocketGod"; on Android "PocketGod › Downloads" and "Its own
place in Android's Files app" (there the folder is a place in Files, not a folder in a path). Under them, that agents read PocketGod's folder and write only in its Downloads while PocketGod is
open (and in its Apps since 0.0.30), that what else each may use is in its settings under Agents, and how to give them a file on this phone. Nothing there to choose, add or change (0.0.18 to 0.0.19 had the
pickers, a field for a typed path, and Downloads' Change).
