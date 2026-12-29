# Changes

Each version: what changed for you. Installing and updating: the [README](README.md).

## 0.0.41

- **The door turns a bad request away cleanly.** When PocketGod on the computer answers before it has read what a
  request carries (a wrong key, a message too big, too many pairing codes), it closes that connection, so what was
  left of the message is never read as a second request. A request whose length is no whole number gets an answer at
  once: before, a length of -1 kept it waiting for ever. [More](docs/pc-side.md)
- **A day's phone log stops at 20 MB once.** The line that says so is written once; before, it was written again with
  every batch of lines that came after. [More](docs/pc-side.md)
- **PocketGod's own agent reads the internet alone.** Its web tool refuses this computer's own addresses, its home
  network's and the tailnet's, after each redirect too, so a page can't send it to the servers on your computer.
  [More](docs/harness.md)
- **Agents see the plugin they make.** It is played on your computer first, in a real browser at a phone's size, with
  taps, two thumbs and the phone turned (`phone_app_play`). Back come pictures and a list of
  what is cut off, covered or broken. It all happens out of sight, and a long play goes on while other work does. A
  plugin keeps its plays and has them all played again after each change; it can't be installed until every one is
  clean. [More](docs/apps.md)
- **Drive letters go when PocketGod closes.** A letter PocketGod makes for agents' programs, such as L:, is there
  only while PocketGod runs. Before, it stayed until you signed out. [More](docs/fence.md)

## 0.0.40

- **Plugins open on an iPhone.** PocketGod mangled the address it gave a plugin's page on an iPhone, then turned the
  page away as if it belonged to someone else, so no plugin ever opened there. Now the address is right, and a start
  that goes wrong this way says so at once. [More](docs/apps.md)
- **No freeze when a start stalls.** Reading the phone's own log for a stalled plugin happens in the background now.
  Before, it froze PocketGod's screen for several seconds. [More](docs/apps.md)

## 0.0.39

- **A plugin that stalls is tried again.** If a plugin's page hasn't started loading 4 seconds after it is opened,
  PocketGod tries again another way, three in all, and its screen says so. What the phone saw goes into the plugin's
  logs, the phone's web engine's own messages included. [More](docs/apps.md)
- **Default plugins come back after a reinstall.** The plugins your install puts on the phone by default are put on
  again when PocketGod is installed again on the phone. One you delete still stays deleted. [More](docs/apps.md)

## 0.0.38

- **A plugin that doesn't start says why.** Its screen stays, saying how far its start got, with Try again and its
  logs. Before, it went back to the Apps list after 15 seconds, saying nothing. [More](docs/apps.md)
- **The phone's logs on your computer.** Each plugin's log, and PocketGod's own lines, are kept in PocketGod's logs
  folder on your computer too, so a problem on the phone can be looked into there. [More](docs/pc-side.md)
- **The launch picture plays once.** It plays when PocketGod starts afresh. After a pairing code is scanned, or when
  you come back to PocketGod from the app switcher, it shows still. [More](docs/app.md)
- **Reload keeps a plugin open.** A plugin's Reload button, and a new version put in while it runs, start it again in
  its own screen. Before, both went back to the Apps list. [More](docs/apps.md)

## 0.0.37

- **A plugin's place no longer goes dark as screens slide.** When you open a plugin's info, or go back to the plugin,
  a picture of it slides with its screen until the plugin is back. [More](docs/apps.md)

## 0.0.36

- **Which app talks to which server.** Agents, plugins and the shell's `traffic` can see the phone's own traffic, live.
  On an iPhone that is each app's connections from iOS's own list, with addresses, ports and bytes. On Android it is
  the names each app looks up, through a VPN that stays on the phone. Android asks once, and waits while another VPN
  is on. [More](docs/phone-files.md)
- **Titles name things, and small print stays short.** Every title is a few words, never a sentence. No line of small
  text runs past two sentences. The plugin kit keeps the same rules in every plugin and says in its logs what breaks
  one. [More](docs/plugin-kit.md)

## 0.0.35

- **A chat in every plugin.** A plugin's bar has a chat button: your agent's chat rises under the plugin, which stays
  in sight above it. Your agent sees what the plugin shows right then (its screen, what is open, what it can do) and
  can do it there for you, while you watch. Each plugin keeps its chat. [More](docs/apps.md)

## 0.0.34

- **A plugin you delete is gone.** Delete a plugin's folder in the phone's Files app and PocketGod lets it go: its
  screen closes, it stops, and it leaves the Apps list. 0.0.33 kept it open and listed.
- **Plugins feel the phone move.** A plugin can have the phone's gravity and turning, live, about 30 times a second
  while it is on screen, the same on both phones.
- **One base for every plugin.** PocketGod's plugin kit does what every plugin needs the same way: it asks for one
  thing at a time and says what for, remembers a no, reads only while you look, gives agents its actions, and has
  PocketGod's look. A plugin sent from the computer always gets the kit of the PocketGod it runs in. A starter plugin
  shows how. [More](docs/plugin-kit.md)
- **Your own plugins, on your phone.** A list in PocketGod's folder on the computer names plugins of yours that it
  puts on your phone, and keeps up to date while they are there. Delete one and it stays deleted. PocketGod itself
  comes with none. [More](docs/apps.md)

## 0.0.33

- **An app stays in sight behind PocketGod's sheets.** While PocketGod's picker, an app's alert or a question asked for
  it is up, the app shows behind the sheet, dimmed like the rest of the screen, and goes on running there. 0.0.32 hid
  it: its place went dark from the tap until half a second after the sheet had gone. The same on both phones.
- **An app's fields, the same words on both phones.** A field's box is each phone's own (a list of several with two
  chosen reads "2 Items" on an iPhone, "2 selected" on Android); PocketGod's pickers behind them are the same. The
  apps guide and what your agents are told about apps say how an app reads the same on both: it writes what is
  chosen in its own words, or uses checkboxes for several.
- **The front page's film** shows the app as it is now.

## 0.0.32

- **A launch of its own.** PocketGod opens on its ring, put together in your palette's colours: the sky comes up, a
  spark draws the ring round, the heart drops into it and lights. It stays until the screen PocketGod opens on is
  complete, then the ring grows a little as the picture fades. Once a session: opened again, the ring shows whole and
  still. With Reduce Motion it is still from the start and goes at once.
- **No blank screen at the start.** 0.0.31 showed the chats, then jumped to the chat you had open, "< Chats" at its top
  left and its messages still coming: a blank screen with a back button. That chat now opens under the picture and is
  shown with its messages; should the picture go before your computer answers, PocketGod stays where you are.
- **The phones' own launch screens are black**, as the picture starts: the iPhone's is no longer white when the phone is
  in light mode, and Android 12 and newer no longer put the app's icon on theirs.
- **Nothing heavy while it moves:** the 3D world is made once the picture has played, and drawn under it before it goes.

## 0.0.31

- **A calmer app, screen by screen.** Every screen was gone over as a newcomer meets it: one moving sign at a time while
  a model loads (three turned at once before), nothing moving under an open sheet, every label in sentence case,
  Cancel where a key said Don't, Back where a back label repeated its screen's title, Endpoints with the computer's
  rows (no Advanced section of one row), each background's line on one line, This phone's note shorter.
- **The resting world is a background.** Power saving's switch is gone: "3D world, resting" sits with the other five
  backgrounds and does what the switch did (still until you tilt the phone). If the switch was on with the 3D world,
  the resting world is chosen for you. The Colors pictures follow the background you pick: with Gradient, each palette shows as a
  gradient, no longer as its 3D world.
- **Both phones alike.** Android's Back goes back a screen or puts a sheet away before it leaves PocketGod; the
  iPhone's edge swipe goes back over an app too; an app's alerts, new windows and links behave the same on both; an
  app's view ends at the screen's foot on the iPhone and above Android's keys.
- **Apps in processes of their own on Android 13 and newer**, as on the iPhone: an app that crashes stops alone, and
  PocketGod's page stays. Below 13 they run in PocketGod's own process, as before.
- **PocketGod's own pickers for apps.** An app's lists and its date, time, month, week and color fields open PocketGod's
  picker, the same on both phones.
- **Fixed:** on Android, 0.0.30 never found an app's `index.html` (it looked one folder off), so no app opened there.

## 0.0.30

- **Apps inside PocketGod.** PocketGod houses web apps of its own, in its Apps folder on the phone: your agent writes
  one there (or sends a folder from the computer with `phone_app_install`), and you open it from the Apps button beside
  the gear, in a view of its own, and put it away when you like. Its page reloads or unloads it, shows its logs, picks
  the model it asks, sets what it may use, and removes it (to the Trash). `docs/apps.md`.
- **All PocketGod has, in each app.** Through `window.pocketgod`: every phone tool your agents have, the terminal, web
  requests made by the phone, files wherever PocketGod keeps them, the other apps (list, open, look, use, call one's
  actions), and your models on the computer (`pocketgod.ask`). Each app has its own May use list, Off, Ask or On, at
  first as for your agents; Allow holds while the app runs.
- **Your agents drive them.** `phone_apps`, `phone_app`, `phone_app_look` (its screen as numbered lines, or a picture),
  `phone_app_do` (taps, typing, its actions, JavaScript) and `phone_app_logs`. An app's logs stay in its folder
  (`logs/`): its console, its errors, a file it couldn't load. Sent again, an app's old files go to the Trash as one
  folder; what it kept stays.

## 0.0.29

- **Your agent's helpers, in the chat.** When your agent hands work to helpers (subagents), the chat shows a card
  with a row for each: its task, a pulse and how long while it works, then what it found or why it failed. Your agent may
  run helpers in the background, after its answer ends: the card and the badge keep counting them, PocketGod on
  the computer says when none are left working, and the card then offers to send your agent on with what they found.
- **Write while it answers.** The box stays open while your agent works. Empty, the round button is Stop; once you type,
  it is Send again, and a tap steers the answer: your words reach your agent at its next step, inside the answer it is
  writing (agents that take steering, PocketGod's own among them; words only). Hold the button for the other ways: Queue (sends when the
  answer is done) and Stop and send. Words it never got to read go as a message once it finishes.

## 0.0.28

- **Crash reports for your agents.** When an app on your phone won't open, your agent reads why: `phone_crashes`
  lists the phone's crash reports and reads one, and `crashes` does the same in the terminal (Settings > Agents > On
  this phone > Crash reports, Ask at first). The iPhone app reads iOS's crash folder through a read-only exception for
  that folder alone. Android needs a computer's step once (`adb shell pm grant app.pocketgod
  android.permission.READ_LOGS`, the repo page's steps): the one thing the two phones do differently.
- **What's still working, at a glance.** A badge over every screen while anything works: a helper your agent started,
  a command run with `&` in the terminal, a request on the phone, an answer in another chat. Tap it for the list, how
  long each has run, and Stop.
- **Backgrounds that save battery.** Settings > Background: the 3D world, or a picture of it, a gradient, a plain
  color or a soft glow, in the palette's colors. A still one isn't drawn frame by frame, the 3D scene isn't made, and
  the phone's motion isn't read.
- **No endless "thinking".** When an answer's connection dies without a word (the phone locked while it asked you
  something), the app notices within 30 s, looks the answer up and shows it.

## 0.0.27

- **The same phone on an iPhone and on Android.** Your agents and the terminal get the same readings from both, field
  for field. An iPhone now gives the Wi-Fi networks around it (name, access point, signal, frequency, security), the
  connection in use (its kind, whether it is metered, its DNS servers), the Wi-Fi's signal and frequency, the light
  sensor, proximity, and the phone's free memory beside what PocketGod may still use. Android now counts steps from
  midnight, as an iPhone does (it keeps the step counter's reading at midnight), and has more memory for the app.
  What only one phone could give is left out on both: distance, floors and "what it is doing" (an iPhone's), link
  speed, a scan's age and a tag's identifier and kinds (Android's).
- **One iPhone app, for TrollStore.** `PocketGod-0.0.27.ipa` is signed with the entitlements that give it all this:
  the Wi-Fi's name and the networks around it, NFC tags, the light sensor and more memory, still in its sandbox (never
  0.0.20's entitlements). A tool that signs with an Apple ID (Sideloadly, AltStore) can't give these, so it is no
  longer served.

## 0.0.26

- **The terminal is a whole shell now, still inside PocketGod's own folder.** Functions, arrays (`a=(x y)`,
  `${a[@]}`, `declare -A`), `local`, `case`, `[[ ... ]]` with patterns and `=~`, `for ((...))`, `select`, here-strings
  (`<<<`), `$'...'`, `<(...)`, jobs (`&`, `wait`, `jobs`, `kill`), `trap ... EXIT`, `set -euo pipefail` and `-x`,
  `read -r -a -p -n -d`, `mapfile`, `getopts`, `printf -v`, `eval`, aliases, every `${...}` form (slices, `/` and
  `//`, `^^` and `,,`, `@Q`, defaults, `${!name}`), and arithmetic with assignments, `++`, `?:` and bases. New
  commands: `bc` (exact, `-l` for its math), `factor`, `shuf`, `yes`, `nproc`, `fold`, `fmt`, `expand`, `unexpand`,
  `comm`, `join`, `split`, `cal`, `mktemp`, `dd`, and `dig`, `host` and `nslookup` (the phone asks DNS over HTTPS):
  153 in all since 0.0.28 (`crashes`). 187 of 189 test scripts print what bash prints (the two others: `fmt` fills lines its own way, and bash
  has no `cal`).
- **Every sensor of the phone, for your agents and in the terminal.** Three more tools and commands, each with its
  own level in each agent's **On this phone** (Ask at first): the phone's network (`phone_network`, `network`,
  `ifconfig`, `ip a`, `wifi`: its connections and addresses, the Wi-Fi it is on, its mobile network; on Android also
  the connection in use, its DNS servers and the Wi-Fi networks around it), the Bluetooth devices around it
  (`phone_bluetooth`, `bluetooth`: names, signal, services, makers), and an NFC tag held to it (`phone_nfc`, `nfc`:
  its links and texts). `phone_sensors` adds steps (since midnight on an iPhone, since the phone started on Android),
  what the iPhone is doing (still, walking, running, cycling, in a vehicle) and memory. The terminal also has
  `location`, `sensors`, `battery` and `notify`. The phone asks you once, the first time each is used: Bluetooth and
  Motion & Fitness on an iPhone; nearby devices, Location and physical activity on Android.
- **Two iPhone apps.** `PocketGod-0.0.26.ipa` as before, for sideloading or TrollStore. `PocketGod-0.0.26-TrollStore.ipa`
  is the same app with three entitlements only TrollStore can give it: the Wi-Fi's name, NFC tags, and more memory for
  the app itself. It keeps its sandbox (never 0.0.20's entitlements, which took it away), so its settings stay where
  they were; the plain one is the way back.
- **A web request from the phone gives every header** of its answer (0.0.25 gave five), so your agents see
  cookies, caching and CORS as the phone got them.
- **The iPhone app builds with a newer LLVM.** Since 0.0.25 one line of it stopped clang 19 and newer, whose `-Wextra`
  reports a block called through another block's type: every .ipa so far was made with clang 18. Now each block is
  called through its own type, so a computer's LLVM 23 builds it too.

## 0.0.25

- **A terminal on your phone.** PocketGod has a shell of its own, the same on an iPhone and on Android, on its own
  folder there: `/Downloads`, the one place it writes, and `/PocketGod`, read only. Your agents run command lines in
  it (`phone_shell`: ls, cat, grep, sed, awk, find, unzip, tar, jq, sha256sum, curl and nearly a hundred more, with
  pipes, redirections, if, for and while), keeping their folder from one call to the next; you type yours in Settings
  > This phone > Terminal, where every line run on the phone shows, newest last. It runs inside the app, as a-Shell's
  commands do: no program is started on the phone, so it works however the app is installed (TrollStore, or signed
  with an Apple ID), jailbroken or not, and on Android it can't read what PocketGod keeps. `rm` moves things to
  PocketGod's Trash, never deleting them.
- **Your phone, for your agents, as far as you let each one.** Seven more tools: where the phone is
  (`phone_location`), its sensors and battery (`phone_sensors`), a web request made from the phone, which reaches your
  home network as the phone does (`phone_fetch`, kept in Downloads if asked), a photo you take (`phone_photo`), a
  recording (`phone_record`, up to 2 minutes), a notification now or later (`phone_notify`), and a link or a file
  opened (`phone_open`: a file shows the share list). Each agent's screen in Settings > Agents has **On this phone**:
  Off, Ask or On for files, terminal, location, sensors, web requests, camera (Off or Ask: you always take the photo),
  microphone, notifications and opening. On Ask, the phone shows who asks and what, with Allow, Always allow and Don't
  allow; Off is refused on the computer before the phone hears of it. The photo and the recording go to the computer
  as a message's files do, and your agent gets their path there.
- **An app goes to the phone as a file.** To install one, your agent sends its .ipa or .apk to Downloads
  (`phone_send_file`) and opens it (`phone_open`); you pick TrollStore in the share list, or Android's installer. An
  install link (TrollStore's `apple-magnifier://`) is refused, saying to do that instead.
- **iOS and Android ask once, in PocketGod's words**, the first time it uses the camera, the microphone, where the
  phone is, the barometer or the local network.

## 0.0.24

- **Your agents can put any file on your phone.** A new tool, `phone_send_file`, sends a file from the computer into
  PocketGod's Downloads on the phone: an app's .ipa or .apk, a picture, a zip, up to 100 MB. It goes in parts of
  2 MB, put together on the phone and checked against its size before it takes the file's place. The phone's other
  tools carry text only.
- **A chat you delete stays deleted.** Deleted while PocketGod on the computer wasn't answering (its window closed,
  or out of reach for a moment), a chat went from the list and came back once the computer answered, as after an
  update: nothing had reached its agent. Now it is gone from the phone at once, and the phone has its agent delete it
  as soon as it can, saying so under the chats meanwhile. A refusal from PocketGod on the computer, or its agent still
  at work in the chat, no longer looks like a delete either; and a model's chat deleted while its answer is being
  written stays deleted.
- **Power saving saves.** It drew nothing only while the phone was level with how you held it when the app opened:
  held at any other angle, the ring kept turning and every frame was drawn, and the apps passed the phone's motion to
  the page sixty times a second either way. Now the scene rests whenever you hold the phone still, however it is
  tilted (tilt it and the ring turns, then comes to rest), and the apps pass on the motion only as the phone moves,
  resting while it is still.
- **Skills your agents make in the fence**: agents set up before PocketGod's words about them were added to their
  instructions get them at the next setup (where to keep the skills they make; the shared ones read-only).

## 0.0.23

- **A drive letter PocketGod could not make is named once in its window, with why**: "L: not made: it is already a
  drive for \<another folder> on this computer (left as it is)", and the same for a folder that isn't there or a
  refusal from Windows, which named the letter twice in 0.0.22. `/status` gives each why without its letter.

## 0.0.22

- **Programs that stopped as they started in the fence run there.** LLVM's tools (clang, ld64.lld and the rest) ask
  Windows for the long form of their own path as they start. In the fence Windows can't answer for a path below a
  folder the fence may not list (another app's sandbox entry on it), so they stopped at once with
  `<their path>: permission denied`. Each agent's settings may now name drive letters for the folders its programs
  are started from (`"drives": {"L:": "<a folder>"}`, from its recipe): PocketGod makes each one before it starts
  that agent, as `subst` makes them, and tells it to start those programs from the letter (`L:\bin\clang.exe`),
  never by the long path. No permission changes; a letter already in use is left as it is, and the window says so.

## 0.0.21

- **The iPhone app starts when TrollStore installs it.** From 0.0.18 to 0.0.20, the app for an iPhone with TrollStore
  was signed with TrollStore's unsandboxing entitlements. Out of its sandbox, its page stopped as soon as it had
  loaded, so the app showed its own notice in its place, and it looked for its settings outside its own folder, so it
  asked for the computer's address again. It asks for no entitlements now, as before 0.0.18: TrollStore installs the
  same .ipa as Sideloadly and the like, and the app runs in its sandbox on every iPhone, its settings where it keeps
  them. `devices.json`'s `"trollstore"` is no longer read, and the iPhone app is built with LLVM alone (no rcodesign).

## 0.0.20

- **This phone's files: PocketGod's own folder, the same on every phone.** Agents on your computer read all of it and
  write only in its Downloads; nothing is asked, and nothing else on the phone is shared. On an iPhone, installed by
  TrollStore or signed with an Apple ID alike, it is On My iPhone › PocketGod in the Files app. On Android it is a
  place called PocketGod in its Files app and in any app's file picker. Put a file there to give it to agents; find
  what they write in its Downloads. Folders picked in the phone's folder picker, and typed paths (0.0.18), are gone,
  with what the app kept for them; what agents wrote before in Android's Download › PocketGod stays there.
  TrollStore's entitlements are kept for now, though nothing needs them.

## 0.0.19

- **Power saving.** Settings has a Power saving switch, off at first. While it is on, the world's particles stop where
  they are and nothing is drawn while the phone is still; tilting turns the ring as ever, at the one size and frame
  rate. A model's heart glows steadily, without its pulse or its flare. Only the switch decides: the phone's own Low
  Power Mode or Battery Saver doesn't turn it on.
- **Chats kept through updates, checked before each release.** Agents' chats are kept on the computer, outside every
  build; chats straight with a model, on the phone, in the app's own data, which a new version installed over the
  old keeps. Each release now opens the last version's chat in the new page, at the same address and with the same
  data, and it must be there, connected, with nothing to pair again.
- **A chat goes on when its model changes.** Stop the model in the middle of a chat and start another, or the same
  one: the next message reaches the model now running with the whole conversation, as it always did. Each release
  now checks it with a stand-in model switched mid-chat.
- **TrollStore's app, signed by a standard tool.** The .ipa for TrollStore is signed ad hoc by rcodesign
  (`rcodesign sign --entitlements-xml-file`), with the same three entitlements (`ios/trollstore.entitlements`) as an
  XML plist and as DER, in place of the project's own signer; each release reads the signature back apart from the
  signer. The plain .ipa, for Sideloadly and the like, is as before.

## 0.0.18

- **Pair a phone by scanning a code.** PocketGod's window shows a QR code at each start (and when you type `pair`
  there), and its setup shows one too. Scan it with the phone's own camera: PocketGod's app opens, connected. The
  code is good once, for 10 minutes: the app trades it for the phone key over Tailscale (the door's `/pair`, no key
  asked), so a photo of the screen taken later is no use, and after five wrong codes none is taken for ten minutes.
  The app's Connect screen leads with "Scan the code on the computer"; typing the address and the key stays under
  it.
- **Sheets over the keyboard.** On the iPhone a sheet with a field being typed in (renaming a chat, say) stayed at the
  foot of the screen, under the keyboard. It now sits on the keyboard, its field in view.
- **No sheet across the title behind it.** A sheet stops below the title of the screen behind it, or, when what it
  holds is taller, rises to the status bar and covers it: never part way, cutting "< Chats" in half.
- **Android's three buttons get a strip of their own.** With the bottom bar holding Back, Home and Recents, a frosted
  strip in the world's own tint sits behind them, as the bar at the top does once a screen scrolls, so no line of a
  list runs under the buttons. With gestures, nothing changes.
- **Which side's Tailscale is off.** When the computer can't be reached, the app asks the phone whether its own
  Tailscale is on, and says "Tailscale is off on this phone: turn it on in the Tailscale app." or "This phone's
  Tailscale is on: the computer may be asleep, or its Tailscale off."
- **Models that aren't installed say so.** Each launcher is asked, as a model gate asks the start files it is handed,
  whether its model is on the computer. A missing one is greyed in the model list, "Not installed", and picked, what
  it said (which setup installs it) stands where Start was; it isn't started.
- **PocketGod's own agent's commands are held as the fence holds its programs.** Low trust alone still let a command
  write where Windows labels low (`AppData\LocalLow`); the fence's write-restricted token now closes that, and its test
  at each start asks LocalLow and your temp folder too.
- **What each agent may do, set on the phone.** Settings has Agents: for each one, whether its commands wait for
  Allow once ("Ask about risky ones" or "Allow all"), which of its tools it has, the commands it refuses
  (never run, even with Allow all; add or take away one at a tap), and how long Allow once waits before the command
  is refused. The computer keeps them (`agents.json` in PocketGod's folder) and each agent in the fence starts again with
  them once it isn't working on anything, so nothing it does is cut off; PocketGod's own uses them from its next
  answer. What a fenced agent has to set comes from its recipe (`launch/agents.py` says how one declares them).
- **The phone's folders by their paths.** In Settings, "This phone's files", type a folder's path
  (`/var/mobile/Documents`) to let agents read it, or `/var/mobile/Downloads` for where they write: on an iPhone that
  installs PocketGod with TrollStore, set `"trollstore": true` in `devices.json` and the .ipa is built unsandboxed for
  it, so any path opens. Signed with an Apple ID (Sideloadly, AltStore), iOS opens only folders chosen in Files: "Choose
  a folder in Files" uses iOS's newer picker, and says its one step ("Go into the folder, then tap Open."). Agents'
  Downloads is PocketGod's own folder in the Files app (On My iPhone › PocketGod) until you choose another, so there
  is nothing to pick before they can write.
- **A question nobody answered folds away.** When the time to answer a question ran out, its Allow once and Deny give
  way to "Not run: no answer came in time."
- **Every web feature the page uses, checked against the phones in `devices.json` before the release** (MDN's
  compatibility data): nothing new since 0.0.8's check.

## 0.0.17

- **Send anything with a message: any kind, any size, any number.** A video, a PDF, an archive, as many photos as you
  like: each goes to the computer as soon as you pick it, 4 MB at a time, into the work folder's
  `attachments/<date>` folder (`launch/uploads.py`), where agents in the fence can open it. When the connection drops,
  it goes on from where it stopped. Each file's chip shows how far it has got. A message sent before its files are
  there waits under its bubble ("Sending its files · 42%"), then goes by itself. Its agent reads a line for each file
  with where it is on the computer; photos also go in the message itself, made smaller, for its model to see; a text
  file's words too, up to 100 kB. A model alone gets the photos and text in the message, and any other file goes to
  the computer with its name and place in the message. Before a file is sent, the door checks the disk has room for
  it, and names Windows refuses are made safe. Parts of files never finished are thrown away after two days.
- **A moment's drop is no longer "Can't reach the computer".** One lost answer used to say so (and one message whose
  answer was lost said "Not sent"). Now the app asks again soon and says the computer is out of reach only after three
  looks in a row go unanswered. A question that drops is asked again once. A message is sent with an
  `Idempotency-Key`, and sent again by itself when its answer is lost: the door passes the key on, to agents in the
  fence too, and the same message is one run, never two (PocketGod's own agent keeps the key as agents' servers do).
- **No line through the ring seen edge-on.** The ring's quartic was solved from where a ray enters its bounding
  sphere, which touches the ring all round its outside: seen edge-on, rays started on the surface itself, and one
  branch divided by about nought, leaving dotted see-through lines along the tube. It starts from a sphere a little
  wider now, and a value just under nought from rounding counts as nought. The ring also stopped missing about a
  fifth of what it reflects of itself.
- **Every screen and state, checked for what was said twice, how it moves from state to state, how it is laid out,
  and its words** (three rounds):
  - A command its agent asks about shows once: the question sits in the tool's own row; answered, it folds away and
    the row goes on, running or Denied, as the chat's history shows it.
  - A message that didn't go says so once: "Not sent: couldn't reach the computer. Is Tailscale on, here and
    there?", its sign beside its words, Try again under them.
  - The model sheet: while a start asked from the phone shows its steps, the rows say nothing the steps say, and no
    "0.1s" sits beside the steps' m:ss; a model loading shows "Loading" in its row and only how long it takes above.
  - The status card when the computer can't be reached: what went wrong in full, then Try again. Settings' computer
    row has its line under its button, and its fence and models rows dim (what the computer said before).
  - The chat's strip, the card and every error say the same thing the same way ("Is Tailscale on, here and there?").
  - A sheet opens at its top. A chat row's Rename and Delete are out of reach, and unheard by VoiceOver, until you
    swipe the row.
  - Words: the fence's lead, "16 more paths outside it", an endpoint PocketGod shares.

## 0.0.16

- **Photos sent with a message reach agents in the fence.** Python 3.13 and newer make a folder with mode 0o700 private
  (permissions of its own), and a program in the fence can make one but not use it: agents that keep a photo in one
  answered "storage_unavailable". The fence's start-up file makes such folders as any other, and agents whose Python
  runs isolated now load it through a plugin their recipe gives them, found beside PocketGod's `fenced.py` (their own
  launcher may set a `PYTHONPATH` of its own). At each start, folders the work folder already has that Python made
  private take its permissions again, and the window says which.
- **Agents' tools start in the fence.** Python talks to a program it starts through named pipes with no permissions
  of their own, which a program in the fence could make but not open to write: the phone's files, a tool agents use,
  never started. The fence's start-up file gives such pipes the fence's own default permissions.
- **Agents run commands in the fence, with BusyBox.** Git's bash can't start inside the fence (its runtime's pipe is for
  your own account alone). The setup now fetches BusyBox for Windows, with your yes, checked against its SHA-256: one
  program whose shell and Unix tools agents run commands with there. Agents whose command tool writes lines of its own
  around each command in bash's words that BusyBox's shell lacks (`builtin`, arrays, `${!PREFIX*}`) have them written in
  words both know, by their plugin, with the commands' answers bash's; and `mkdir -p` makes only the folders missing
  (BusyBox's makes each from the drive's root, which the fence refuses for folders above the work folder). Recipes gain
  one-file installs checked by SHA-256 (`"install": {"download": ...}`) and `<<tool:ID>>` for a tool another recipe
  installs, and the setup brings agents already in the fence up to their recipe: their files and their environment.
- **Allow once holds the command, and shows it.** When agents ask before running something, the tool's row says
  "Waiting for you" (no spinner, no seconds counting) until you answer. Allow once starts it, Deny marks it Denied.
- **Thinking, folded, for agents too, as it comes.** A fold for each step of a turn, before its tools: PocketGod's own
  agent sends its model's thinking as it comes, and a step's thinking sent at once is folded too. A model whose chat
  template opens `<think>` itself (it starts mid-thought and ends with a lone `</think>`) is folded, in chats with a
  model or with agents and in their history, with no tag left in the answer.
- **Contour, a seventeenth world**, drawn as its lines alone, white on black: the striped sun and its hills, the grid,
  the ring's outline, the heart as a wire globe of what it reflects. As it is shown, each pixel is how much the
  picture's brightness changes there.
- **No seam in what a ring reflects.** A sky laid out round the horizon (Aurora's curtains, Synthwave's hills, the
  sea's shafts, the ridges, Ember's smoke) broke straight behind you, which the ring and the heart reflect: a line
  down the ring's front. Each reads its noise along a circle now, as fast as before. And no star is cut where the
  cells of their pattern meet.
- **"The computer".** Every line says "the computer" instead of "your computer"; the setup's first step and the
  settings' group are headed "Computer".
- **The model sheet says a start once.** While a start or stop asked from the phone shows its steps, the line over the
  models stays hidden.
- **Built for your phone, from the source.** The public repository carries no app ready-made: name your phones (their
  models, their iOS and Android versions) in `devices.json` and build both (`npm run build`, `npm run ipa`,
  `npm run apk`). The badges and the front page say the oldest each can be built for: iOS 16, Android 10.

## 0.0.15

- **One setup for every computer: `setup.cmd`.** Double-click it. With no Python, it offers to install one first. It
  asks only what you alone can answer and finds the rest. It installs what is missing only when you say yes, keeps
  your answers in PocketGod's settings, and writes what it found and did to `setup-report.md` beside them (never a
  key). Its steps:
  1. The folder agents may read, and which of its folders they see.
  2. What agents must never read. Each path is labelled as PocketGod's keys are, so nothing at low trust can read it,
     and PocketGod never opens, reads, lists or copies it.
  3. The one folder agents may write in.
  4. Models: your own launchers kept, or model files found, or fetched from a Hugging Face link.
  5. The engine that runs them: llama.cpp's model server, found, or installed for your graphics card.
  6. The model gate, through which alone models start: yours, or PocketGod's own (`launch/gate.py`), with a launcher
     for each model.
  7. Python, agents (by recipe: `recipes/README.md`), Tailscale and its Serve, pairing the phone, and the fence with
     its proof.

  `setup.cmd --check` finds and reports only. `setup.cmd --answers my.json` takes the answers from a file
  (`docs/setup.md` in the project).
- **Agents are told the names at the top of their folder** at each start, less what is off limits: in `FOLDERS.md` in
  the work folder, and in what each agent is told. The fence no longer sets its "list" line on that folder; the
  folders in it keep theirs.
- **When Windows refuses a permission, the window says so, and why**: icacls' own code and words, or Windows' error
  and what it means.
- **What agents never read is left out of everything they are told**: a rule naming it, a deny list's pattern for it.
  The phone is never shown a picture from there either.
- **Every world is drawn at one size and one frame rate, at all times**: one pixel for each of the screen's points,
  two rays where the ring is, at most 60 frames a second. That holds while the ring moves, at rest and between
  worlds. No world draws smaller when it is heavy, nor sharper at rest.
  - The heaviest worlds were made lighter to fit, with no change you can see: nothing is worked out where no pixel
    shows it (a sky's details below the horizon, or above its hills), and the skies' noise has three octaves.
  - A check measures every world, present and future, against a plain one.
- **The worlds always look alive.** Nothing greys when no model runs, or when the computer is out of reach.
- **Less said twice.** Every screen and state was checked for what it says twice:
  - Settings: "Connected" stands alone (the version is under About), and the models' row sits with the computer,
    naming the one running. The palette's name is no longer over the swatches. What endpoints are is said once, on
    their own screen, and there is one way to add one.
  - A chat: the box says "Message" (the bar names who it is with). In its sheet, the model is one row to tap, and
    Rename shows only once the name is changed.
  - The model's sheet: no "is ready" line over the model whose row says Running.
  - The chats: whose each chat is shows only when they aren't all one agent's, as its name and a dot, no longer with a
    colon (it read as if that agent had said the line after it).
  - New chat: no "Fenced" on every agent, only where some aren't. No line tells you to tap what is a button already.

## 0.0.14

- **Every palette is a world of its own.** Before, each one tinted the same scene. Now each has its own sky, floor,
  ring and heart, with their own shapes and materials, and something that moves through it, drawn over the scene at
  the screen's full resolution. Some of them:
  - **Ember:** a ring of cooling lava over a cracked lava field. Embers streak up off the lava, and the ring flings
    them off as it spins.
  - **Glacier:** an ice ring over a frozen lake under clouds, with snow falling.
  - **Sakura:** a pearl ring over a pond, with petals falling.
  - **Abyss:** a glowing ring over the seabed, under light from the surface, with bubbles rising.
  - **Synthwave:** a neon ring over the grid, under a striped sun.
  - **Aurora:** an obsidian ring over a dark lake under the northern lights, with shooting stars.
  - **Saffron:** a twisted rope of gold.
  - **Amethyst:** a faceted gem over glowing hexagons, under a nebula.
- **Crimson takes Patina's place:** a red lacquer ring with flakes of gold leaf in it, over black lacquer laid with
  gold, under a blood moon. A phone that had Patina gets Crimson.
- **Smoother and sharper.** The ring is now found exactly where it is, instead of stepped toward. The scene is drawn
  again only when something in it changes; the rest of the time only its particles move.
  - Edges are antialiased: four rays a pixel wherever the ring or its reflection is, at rest, and while it moves on
    a phone that keeps up.
  - When the ring comes to rest, it is drawn again sharper, a band at a time, so nothing stalls.
  - When frames come late, it draws smaller until they keep up.
- **The tilt feels like a ring with weight.**
  - Tilts of a few degrees do nothing, and a larger tilt starts the ring gently.
  - It picks up a new tilt within about a fifth of a second.
  - Level the phone and it coasts to a stop. Tilt it back and it brakes.
- **Always night, always dark.** The scenes are all night scenes, and the app stays dark even when the phone is in
  light mode, status bar included.
- **The fence's sheet, reworked.**
  - Its status comes first, then the one folder agents can change, by name, with its full path to copy.
  - The tries are in five groups, each a row that opens on a tap. A group where a try got through comes open.
  - What runs inside is a row of names.
- **Settings:** the phone key shows as dots until you touch it, and Save key appears only when you type a new key.
  During setup, each step's status now fits on one line.
- The glass's sheen moves at most eight times a second. Each move repaints every pane, and that cost frames.

**Agents in the fence:**

- **Agents that bring their own Python now start inside the fence.** What each agent's programs need beyond the work
  folder is now in its settings, and PocketGod does it before each start (`docs/fence.md`, "What agents need
  beyond the work folder"):
  - **`reads`**, the folders it runs from: any that Python made private (SYSTEM, Administrators and the folder's owner
    alone) is given your own read and run rights. A program in the fence is never a folder's owner, so it couldn't
    even read its own Python there. No one new gets anything.
  - **`links`**, folders it reads through a link in the work folder (one that looks for its packages beside its
    data finds them there). It reads them as they are; the fence keeps it from changing them.
  - **`writes`**, the few files outside the work folder its programs must change, like the lock and the lease its
    launcher takes at each start. The fence may change those, and nothing else there: the window lists them, and the
    phone's fence sheet says how many.
- Agents that couldn't start in the fence before (their Python unreadable, their packages elsewhere, their locks
  shut) now answer from inside it, about 15 seconds after they start.
- Agents whose links can't be made don't start, and the window and the phone say why.
- When agents on your computer have nothing where the phone asks (404), the phone says to check them in PocketGod's
  settings on the computer, not an address in the phone's Settings (they have none there).

## 0.0.13

- **A new fence, found on your PC before it was built.** The old one was Windows' app sandbox, which opens nothing
  unless each file is opened to it, while agents read everything and run every tool: each fix showed the next wall.
  A probe (a script, a double-click each time) asked the PC it was built on, round by round, what each way
  allows. Now every program in the fence runs at **low trust** with a **write-restricted token**: it reads as you do,
  and Windows refuses it every change outside the work folder: making, writing, **deleting**, **renaming**, the
  registry. PocketGod's keys and settings carry a label low trust can't read. cmd, PowerShell (which the app sandbox
  couldn't start), Python and node run inside. No administrator setup is needed for the fence itself, and PocketGod
  still proves all of it at each start, from inside, or keeps agents off.
- **The old fence's leftovers taken off, once.** The app sandbox had been let into everything it read: all it
  read, Python's folder, git's. At low trust, Windows opens nothing that names an app sandbox, so PocketGod
  takes that entry off at its first start (a few minutes over a large folder, once). Python's folder belongs to an
  administrator: PocketGod writes `fence-admin.cmd` for it, which also takes the old network exemption off;
  double-click it once and say Yes.
- **`fence list`.** Another app may have put its own sandbox entry on folders such as your home folder and
  Downloads, so programs in the fence can open what is below those folders but can't list them. The window
  says which; typing `fence list` lets the fence list them (any sandboxed app may then see the names in them, not
  what the files hold), and `fence unlist` takes that back.
- What the fence can't do, it now says without failing, in the window and on the phone's fence sheet: folders it
  can't list or read (with what to type when another app's entry is why), and that a program inside could end one of
  your programs (Windows lets low trust do that; it can't change them).

## 0.0.12

- **PocketGod's keys stay out of the fence's reach.** On your PC 0.0.11's fence ran at last, refused every write
  outside its work folder, and caught one thing: a program inside could read PocketGod's keys. Their folder had a
  refusal for the fence, but it also took a read from the folders above it, and that read won. The keys' folder now
  takes nothing from above: it and every file in it are yours, SYSTEM's and Administrators' alone, the fence refused
  too. PocketGod checks that at each start, and the proof tries to read them from inside.
- **Python's temporary folders work inside the fence.** Python 3.13 and newer give each one (`tempfile.mkdtemp`)
  permissions of its own that leave the sandbox out, so a program could make one and then not write in it. Every
  Python program started inside now makes them as ordinary folders, which take the work folder's permissions.
- Windows PowerShell can't start inside Windows' app sandbox (its event logging fails as it starts); `cmd` and Python
  do, and agents' commands run through `cmd`.

## 0.0.11

- **The fence starts its programs on your PC.** With Python's folder opened to it, the fence's first program still
  stopped before its first line (Windows' code 0xc0000022): its strictest kind, a Less Privileged AppContainer, can't
  give a program a console, and Python, like every command agents run, is a console program. The fence is now
  Windows' app sandbox, with a hidden console that the programs inside share: every write outside the work folder is
  still refused, and PocketGod still proves that at each start. If a way of starting won't do on a computer, PocketGod
  tries the next (the app sandbox with no console at all) and says in its window which one holds and what it passed
  over. The strict kind stays for anyone who asks for it in the settings (`"strict": true`), now with what it lacked
  (no console, and the right to read the registry keys Windows' own network code reads as it starts).

## 0.0.10

- **The fence asks an administrator, once, when Windows needs one.** On the PC it was built on, Windows refused to let
  PocketGod open the folder of the Python it runs to the fence: it wouldn't let PocketGod change who may read most of its files.
  PocketGod now says so plainly, in its window and on the phone, and writes `fence-admin.cmd` in its own folder.
  Double-click it once and say Yes when Windows asks: it lets the fence read and run programs from that folder, and
  reach your computer's own addresses. PocketGod sees when it is done and sets the fence up again; agents start once
  it holds. Typing `fence` in the window sets it up again by hand.
- **Only the phone's tilt turns the ring.** It follows which way gravity pulls through the phone, against the way it
  pulled when the app opened. Turning around, walking or swivelling with the phone held still in your hand leaves the
  ring alone; tilt the phone and it spins that way, faster the further you tilt; level it again and it stops.

## 0.0.9

- **The ring answers the phone alone.** Hold the phone turned from where it was when the app opened, and the ring
  spins about that same axis for as long as you hold it, faster the further you turn (a quarter turn: about three
  quarters of a turn a second); turn on to a new angle and it eases onto the new spin; hold it back where it began and
  it stops. It has no motion of its own any more: no drive, no momentum.
- **`play.cmd` is your phone's way in, and only that.** No page on the computer, no browser tab. Its window shows
  your phone key at every start (type it once in the app's Settings), your computer's address on the tailnet, and
  whether Tailscale Serve shares PocketGod. `key` in the window shows it again; `new key` makes another.
- **The fence starts on your PC.** Its Python couldn't load its own `python314.dll` from inside the
  sandbox (its folder had been moved into one the fence may read, after the fence was let read it, and kept its own
  permissions), so the fence's proof never ran and agents stayed off, with an error box from Windows. The folders
  programs run from are now let in file by file and checked at each start; a program that can't start ends quietly
  and the window says why; and PocketGod's keys sit in a folder the fence is denied, which its proof checks.
- **The start log keeps out of sight.** 0.0.8 opened on iOS 16, most likely because the phone's motion now waits for
  the page; its start log now comes up by itself only when a start goes wrong.

## 0.0.8

- **A start log on the iPhone.** 0.0.7 still opened to a black screen on iOS 16.6.1, and nothing the page uses needs a
  newer Safari (each of its 472 features checked against MDN's compatibility data for iOS 16.6). So the app shows what
  happens as it starts, at the foot of the screen: its own steps and the page's, each timed, how long since the page
  last said it was alive, and keys to open the page again, turn its 3D scene off or on, and turn the phone's motion off
  or on. Its text can be selected and copied; a tap on its first line folds it away.
- **The phone's motion waits for the page.** The iPhone app gave the page the gyroscope's reading at every frame from
  the moment it opened; now it starts once the page says it has started.
- **A fresh web view stays on screen.** When the app opened the page again in a fresh web view (without the 3D scene,
  or Try again), the new one could be left out of the window; now it takes the old one's place.

## 0.0.7

- **Built for your phones.** `devices.json` names them: the iPhone's model and iOS version, the Android phone's and its
  Android version. The iPhone app installs on that iOS and newer and its code is built for it; the Android app the
  same, by its API level; and the page uses only what those phones' browsers have: the build stops, naming the line,
  when it reaches for more. Settings, About, says what the app was built for. That version was built for an iPhone 12
  (iOS 16.6.1) and Android 10 and newer (a general build, for testers).
- **A first go at iOS 16's black screen.** 0.0.6 came up blank there. Its 3D scene's colours reached the shader as
  uniform arrays, which iOS 16's WebGL handles badly; each colour is its own value again, and the build refuses
  uniform arrays. That wasn't the cause: 0.0.7 still came up black (0.0.8 shows what happens).
- **Never a blank screen, whatever an older phone can't run.** The page watches its own start: if it can't start, it
  says so in the app's own look (its sky, floor and ring, drawn without the 3D scene), with Try again, Open without
  the 3D scene, and what went wrong a tap away. The iPhone app opens the page again without its
  3D scene, in a fresh web process, when it says nothing for 10 seconds or its web process stops while it opens, and
  if even that fails, the app says so itself (tap to try again). Settings says when the 3D scene is off, with Turn on.

## 0.0.6

- **The fence.** Whatever agent you use from the phone, its work runs inside Windows' own app sandbox (an
  AppContainer, its strictest kind): it and every command it runs can write only to its work folder. Not
  `AppData\LocalLow`, not temp, not your documents, not another drive. PocketGod proves it at each start, from inside:
  every one of those places must refuse a file and the work folder must take one, or agents stay off and the window
  and the phone say what wasn't refused. The phone uses no agent outside the fence. Any agent with an install of its
  own is run as a separate one for the phone, inside the fence, with its own settings in the work folder. PocketGod's
  own agent runs its tools and commands there too. Settings shows the fence and everything it tried.
- **This phone's files.** Agents on your computer read PocketGod's own folder on your phone and write in one place
  only: its Downloads (0.0.20). On an iPhone it is On My iPhone › PocketGod in the Files app; on Android, the place
  called PocketGod in its Files app and file picker. They ask while PocketGod is open on the phone; the app does the
  reading and writing. Besides text, they can put a file of any kind there from the computer (0.0.24: an app to
  install, a picture, a zip; up to 100 MB).
- **Files with a message.** The paperclip adds photos, as before, or text files: their text goes with the message.
- **Colors.** Seventeen palettes in Settings, from Gilded (the gold ring at dusk) to Glacier, Abyss, Synthwave, Noir
  and Contour (drawn as its lines alone).
  Each one colors all of it, in light and dark: the sky, the floor, the ring's metal and its glowing heart, the glass,
  the buttons, your messages. The scene eases into the new colors. Every palette is checked to keep its words as
  readable as Gilded's.
- **An Android app**, beside the iPhone's in every build: `dist/PocketGod-<version>.apk`, for Android 10 and newer,
  signed with the project's own key so each new one installs over the last.
- **Plug and play on a new computer.** At its first start PocketGod finds the model servers already running on the
  usual ports and puts them in its settings; `find` in its window looks again. At each start the window says this
  computer's address on your tailnet (what the phone asks for) and whether Tailscale Serve hands `/pocket-god` to it,
  with the one command when it doesn't. A step-by-step guide, written so any agent can follow it too: the project's
  `docs/setup-for-agents.md`.

## 0.0.5

- The ring answers the phone from the first frame the app shows: the iPhone app reads the phone's motion itself
  (CoreMotion) and gives it to the page at every frame, where a page alone would wait for a first tap.
- The ring spins like a flywheel on a breathing drive, with momentum. Your first turn of the phone sets it spinning
  the same way, about the same axis, and from then on its own speed swings from very fast (about a turn and a half a
  second) to very slow (a turn in about 20 seconds) and back, every 14 seconds, easing in and out. A turn or flick
  pushes it by as much as you turned: a flick the same way spins it much faster, a flick across tips its spin over
  (the new tilt stays), a flick against it brakes it or swings it back; then the extra speed eases off onto the
  drive's. A hand's tremor doesn't push it, only a deliberate turn. The view is as it always was; nothing else turns
  the ring. Its heart glows while a model is starting or working, it flares once when one is ready, and it greys while
  none can answer.
- What is going on is always shown. A model's start, from the phone, goes step by step: sent, "Your computer got
  it", the running one stopping, the new one starting, loading (with its time), ready (a ripple, and a tap back from
  the phone). The status card on top of the chats, a chat's strip and the model sheet all show it.
- New chat opens the chat at once, even while its model is still coming up: a message written meanwhile waits
  ("Sends when ... is ready") and goes as soon as it is.
- Your messages say what became of them (sending, sent, waiting, not sent with Try again). The answer is a bubble
  that waits with three dots, opens up as the words come, grows smoothly with a lit caret at its end, and settles
  with Copy under it. Tools show their time as they run and a tick as they finish; an approval glows until you
  answer it; thinking shimmers while it comes and says how long it took.
- More motion everywhere: panels rise in, buttons give under a finger and spring back, sheets spring up with what
  they ask you to do at their foot, rows shimmer while they come and fold away when deleted, and the glass catches
  the light as the phone tilts. Pull the chats down to look again. With Reduce Motion, things appear without moving.
- Connecting the first time is two checked steps: your computer's address (PocketGod there is looked for), then its
  phone key (checked as you type the last character).
- Settings: your computer's state at the top (connected, or what is wrong, with Try again), Models, and the
  endpoints under Advanced, on their own screen.
- Taps back from the phone (haptics) where something happens: a pick, a send, a swipe far enough, a model ready, an
  approval asked, something gone wrong.

## 0.0.4

- A chat row swiped open keeps its words clear of Rename and Delete on the iPhone too. Safari on iOS 16 lays a
  button's words out in a box that doesn't shrink with it, so the title and time ran under them; the rows that act as
  buttons (the chats, the model row, the model and New chat radios) are plain rows now, still buttons and radios to
  VoiceOver and the keyboard, each clipped to its own edge.
- Long model names wrap onto a second line, in the model row, the model sheet and New chat, instead of running off
  the row, so the end that tells two models apart stays in sight.

## 0.0.3

- New chat: pick one agent and one model. A model that isn't running is started (or switched to) first,
  asking while another is busy; the chat says both ("My agent · Big model (35B)"). A chat with a model alone is
  offered only when there is no agent at all.
- The models' own server is out of sight: you choose a model, by its launcher's name. With none running, the app says
  "No model is running on your computer", with Start one, instead of an endpoint that "isn't answering".
- For whoever has no agent of their own: PocketGod's own, run by PocketGod on the computer, on when its settings have a
  `harness` part. It thinks with the model you pick, reads your files (everywhere its settings say), writes only to one
  folder, follows your skills and your rules file, reads web pages and runs commands. Commands run under Windows' own
  lock, so they too can write only to that folder, and end with everything they started. A command or a web page waits
  for Allow once on the phone; a file written in its folder doesn't. Stop ends it at once.
- The model sheet: the radio is your pick (no more tick); the one running says "Running" on the right; Stop shows only
  while a model runs; the note under the list only for a start or stop that failed.
- More room: one even spacing in every sheet and grouped screen (28 px between parts, nothing left touching), taller
  rows.

## 0.0.2

- Any model or agent: endpoints are what your computer shares, not built in. PocketGod finds which kind each is.
- Chats with agents: each message a run on the computer; its answer as it is written, its thinking folded, each
  tool it uses as one line (a tick or a cross) that opens to what came back; Allow once or Deny when it asks before
  something risky; Stop at any time. Lock the phone or lose signal: it carries on at home, and the answer comes back
  whole when you return.
- Chats with a model: its answer as it is written, its thinking folded; pick which of its models; the chat kept on
  the phone.
- All your chats in one list, newest first; swipe a row for Rename and Delete; a new chat asks which endpoint.
- Photos with a message, from the camera or the library (made smaller on the phone first).
- Type `/` for your skills; a tap writes one into the message. A picture an answer names is shown in it.
- The model on your computer: your launchers by their window titles; start one, switch, stop; how it is doing, in
  words, on the chats.
- One line on top says what matters now (the computer out of reach, PocketGod not running, a key wrong, the model
  loading...) and what to do.
- The look: a gold ring with a chrome heart over a checkered floor, ray-traced live behind everything. It moves only
  when you tilt the phone: the view swings around it. It greys when no model runs. Glass panels, light and dark,
  your phone's text size.
- On the computer, `play.cmd` runs PocketGod there: your phone's way in, with your phone key, as its settings say.

## 0.0.1

- The first build: one box streaming an answer from the desktop's model, what the desktop is doing on top, and the
  same page on the PC.
