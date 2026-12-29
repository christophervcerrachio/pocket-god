# Apps housed in PocketGod

Since 0.0.30, PocketGod houses apps of its own (plugins): web apps (HTML, CSS, JavaScript) that live in PocketGod's
files on the phone, run inside PocketGod in a view of their own, and are loaded and put away as you like. Since 0.0.34
every plugin is made on one shared base, PocketGod's plugin kit (`plugin-kit.md`): its asking, its schedule, its
actions for agents, what it keeps and its look, done the same way in each. Your agents make them
(they write the files, or send a folder from the computer), read their logs, and use them as you would: they read what
an app shows and tap, type and run JavaScript in it. An app has all PocketGod has: every tool PocketGod gives agents on
the phone, its shell, web requests made by the phone, the other apps, and your models on the computer, each as far as
you let that app.

```
the phone: PocketGod's files                      PocketGod (the page, src\apps.js)
  Apps\                                             Apps screen: the list; an app's own view; its page
    tally\              <- one app (its id)         asks you first (the asking sheet), keeps its logs
      app.json          name, version, icon...          |  {apps: {op...}}            ^ pgApp(id, said)
      index.html        its entry page                  v                             | pgAppEvent({id, kind})
      ...               the rest, any folders       PocketGod's app (ios\app.c, android\...\Apps.java)
      data\             what it keeps (stays)         one web view per app, at its own address, serving
        store.json      pocketgod.store               only its folder, with window.pocketgod put in first
      logs\             what it said (stays)                |  postMessage                ^ __pg.answer(...)
        2026-12-20.log                                      v                             |
    .incoming\          (hidden) an app being sent  the app's page: window.pocketgod (src\app-bridge.js)
```

## The format

An app is a folder in `Apps/` whose name is its id: a to z, 0 to 9 and `-`, 40 characters at most, starting with a
letter or a digit. In it:

| File | What it is |
| --- | --- |
| `app.json` | `{"name": "Tally", "version": "0.1.0", "icon": "T", "color": "#2d8cff", "entry": "index.html", "about": "Counts taps"}`. `icon`: an emoji or two letters; `color`: its tile's tint; `entry`: the page it opens on (default `index.html`); `about`: one line in the list. Without it the app still runs, named by its folder, with a note saying what is missing. |
| `index.html` and the rest | Its pages, styles, scripts and pictures, in any folders, linked by relative paths. One page fitted to a phone's screen (`<meta name="viewport" content="width=device-width,initial-scale=1">`). |
| `data/` | What it keeps: `store.json` (pocketgod.store) and any files it writes there, photos and recordings it takes. Kept when the app is sent again. |
| `logs/` | What it said, a file a day (`logs/<yyyy-mm-dd>.log`). Kept when the app is sent again. |

Folders whose names start with a dot are hidden from every listing (`Apps/.incoming/`, where an app being sent waits).

A minimal app:

```html
<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tally</title></head>
<body><h1>Tally</h1><p id="n">0</p><button id="plus">Add one</button>
<script>
let n = 0;
document.getElementById('plus').onclick = () => { n++; document.getElementById('n').textContent = n; };
pocketgod.action('reset', 'Back to zero', () => { n = 0; document.getElementById('n').textContent = '0'; return 'zero'; });
</script></body></html>
```

## How it runs

Each app gets its own web view, at its own address: `pgapp://<id>/` on the iPhone (a URL scheme handler), and
`https://<id>.app.pocketgod.invalid/` on Android (each request answered by the app). The view serves only that app's
folder (a path outside it is refused), never caches, and puts PocketGod's part, `src/app-bridge.js`, at the top of each
HTML page before the app's own scripts. Its address is its own, so its storage, cookies and scripts are its own; it
never sees PocketGod's page or key. It reaches PocketGod, and through it everything else, only through
`window.pocketgod`.

**Its address on the iPhone** (0.0.40): `pgapp://<id>/` and its entry, the entry alone percent-encoded. From 0.0.30 to
0.0.39 the whole address was encoded, its colon too (`pgapp%3A//<id>/index.html`, as an iPhone 12 on iOS 16.6.1
logged it), so it had no scheme: PocketGod's own check of where a plugin's view may go took it for an address that
wasn't the plugin's own and turned it away, and no plugin's page ever loaded on an iPhone, with nothing failing. Now
the phone's app checks the address it made before its view is told to open it (pgapp, the plugin's id; on Android,
`https`, `<id>.app.pocketgod.invalid`), and an address that isn't its own, or its own page turned away before its start
is under way, fails the start at once, its screen saying so: "Tally couldn't open: its page was turned away (...)".

- **Apps** (the grid button beside the gear on the chats screen) lists them: icon, name, version, and "Running" for
  those loaded.
- A tap opens one: its view is shown below PocketGod's bar, the bar holding back, its name, Reload and its page (the
  "more" button). Back leaves it running out of sight; it stays loaded until unloaded.
- **Its start** (0.0.38): "Opening..." shows while PocketGod waits for its page to say it is ready (PocketGod's part,
  called PocketGod's script on the screen and in its logs, says so first thing in the page), 15 seconds at most. If it
  never does, or its page can't be opened, its screen stays and says why, with **Try again** and **Its logs** (before
  0.0.38 it went back to the Apps list, and nothing said why). The reason names how far the start got: the phone's app
  tells the page each step (`step`: its view made; its page served, with PocketGod's script in it or without; its page
  begun; loaded) and the page adds its own (`ran`: PocketGod's script ran in it). A start that never ends says the
  furthest of them: "Tally didn't start in 15 seconds: its page loaded, but PocketGod's script never ran in it." Each
  step is a `(PocketGod)` line in its logs, and so is the reason.
- **A start that stalls** (0.0.39): the phone's app watches each start. Its start is under way once its page is served
  to its view, or has begun loading there. If neither has happened 4 seconds after its view was made, the start has
  stalled: what its view is doing goes into its logs, with what the phone's web engine said in those seconds, and the
  start is tried again another way, with a line saying so. "Opening..." becomes "Opening it another
  way...", and the 15 seconds start again. There are three ways:

  | Way | iPhone | Android |
  | --- | --- | --- |
  | 1 | Its view in a pool of web processes of its own, its page asked for at `pgapp://<id>/` (as before 0.0.39) | Its view in a process of its own (Android 13 and newer; older ones start at way 2) |
  | 2 | Its view in the pool of PocketGod's page, its page asked for the same way | Its view in PocketGod's process, for this start alone (other apps keep their own) |
  | 3 | The same pool, its page given to its view directly, PocketGod's script in it, with `pgapp://<id>/` as its address (its other files are still asked for there) | Its page given to its view directly the same way (`loadDataWithBaseURL`) |

  What goes into its logs when a way stalls: on the iPhone, `(PocketGod) after 4 s, way 1: loading, 10% done, at
  pgapp://tally/index.html, its web process 2187 (PocketGod's page's: 2041)`, then WebKit's own lines of the last 6
  seconds, each as `(WebKit) <category>: <message>` (read from the phone's log of PocketGod's own process, `OSLogStore`;
  no entitlement asked); on Android, its state and its process the same way, then the WebView's own lines of that
  process, each as `(WebView) ...` (`logcat`, which an app may read for its own processes). Both are read on a thread
  of their own and come into its log a moment later, while the next way is tried (0.0.40: on an iPhone, reading them
  held PocketGod's screen for 13 s, so the page gave up before the next way began); an iPhone's leave out those about
  PocketGod's own page's process, which its own calls into the page fill many times a second. A start that stalls in all
  three ways ends as in 0.0.38, 23 seconds after it began (4, 4, then 15): its screen says how far it got, and how long
  it was given ("Tally didn't start in 23 seconds: its view never asked for its page."). The iPhone also says two finer steps, so that the
  reason can be exact: `allowed` (its page let through, the first thing WebKit asks) and `asking` (its view asking for
  its page): "Tally didn't start in 15 seconds: its page was let through, but its view never asked for it." (On one
  iPhone an app's view was made, and nothing at all happened after it: no step, no failure, no crash. This is how the
  next such start says why, and may still start.)
- **Reload**, and a new version put in while it runs (`phone_app` install) (0.0.38): its screen stays, and it starts
  again there; if it doesn't, its screen says why, with Try again. (Before 0.0.38 both went back to the Apps list.)
- **Its page**: what it is, its logs (and its last error), Open or Reload, Unload, the model it asks ("Thinks with"),
  what it may use (below), and Remove (its whole folder, data and logs too, to PocketGod's Trash: nothing deleted).
- Twelve apps may run at once; past that, one must be unloaded first.
- **A folder deleted** (0.0.34): an app whose folder is deleted outside PocketGod (in the phone's Files app, which can
  delete in PocketGod's place on both phones) disappears from PocketGod. Back in PocketGod (the page hears
  `visibilitychange`), or the next time the list is read, PocketGod lets it go as Remove does: its screen closes to
  the Apps list if it was open, its view is unloaded, it leaves the list, and its logs (kept in PocketGod's page) say
  why ("its folder is gone"). Writing its logs never makes its folder again (`flushLogs` looks first). Before, it
  stayed open and listed until PocketGod started again.
- **Under PocketGod's sheets** (0.0.33): while one of PocketGod's sheets is up over an app (its picker, its alert, a
  question asked for it, any other), the app stays in sight behind the sheet, live, dimmed by the shade as the rest
  of the screen is; it never covers the sheet, and its touches go to the sheet. The phone's app puts its view under
  PocketGod's page, and the page leaves a hole where the view is (`html.app-under`: nothing of the page drawn there but
  the sheet and its shade), so the sheet goes over the app as over the rest; once the sheet has gone, the view is put
  back over the page and the hole closes. A screen pushed over the app's own (its page), or its own popped, still
  takes it out of sight at once, and it comes back when they settle. (Before 0.0.33 its place went dark from the tap
  that opened a sheet until half a second after the sheet went.)
- An app's `alert`, `confirm` and `prompt` show as PocketGod's own sheet, with the app's name; put away, it answers no.
  As many wait at once as apps may run (twelve; 0.0.31: the iPhone held four before).
- **Its lists and its date, time, date-and-time, month, week and color fields** (0.0.31) open PocketGod's own picker,
  the same on both phones (`#app-pick-sheet`): a list of the options (in their groups; several ticked, with Done, for
  a list of several), a month's calendar (its title opens the year's months; Today, Clear), hours and minutes (by the
  field's step; seconds where its step has them; AM and PM where the phone tells the time so), a year's months, a
  year's weeks, or colors (a field of them, hue, saturation and lightness, the code to type). What is chosen goes in
  the field with `input` and `change`, as the phone's own picker would put it; put away, nothing changes; the field's
  min and max hold. A tap opens one (`src/app-bridge.js` stops the phone's own picker and asks PocketGod: `pick`),
  and so does `showPicker()`; a scroll that begins on a field doesn't, nor a tap agents make (they `choose` and `type`).
  Why PocketGod's own: on Android an app may run in a process of its own (below), where Android's pickers can't open
  (they need a window of PocketGod's own), so both phones have PocketGod's.
- **Back** (0.0.31): the iPhone's edge swipe over an app's view, and Android's Back key or gesture while the app has the
  keys, go back as on PocketGod's own screens (`pgBack`: a sheet put away, else a screen back).
- **Links and new windows**: a link to its own pages (and `about:`, `blob:`, `data:`) stays in its view; any other goes
  to the app the phone has for it. `window.open` and a link with a target of its own go the same way, into its own view
  (0.0.31: the iPhone's did nothing before).

### Its own process

On the iPhone each app's view has a process of its own (its own `WKProcessPool`): a crash of its page stops it alone,
and PocketGod says so ("It stopped. Reload starts it again."). On Android 13 and newer (0.0.31) each app also runs in a
process of its own, one of twelve places (`AppHost.java`: `In0` .. `In11`, `:app0` .. `:app11` in the manifest): its
web view there is drawn into PocketGod's window (a `SurfaceControlViewHost` there; its `SurfacePackage` shown by a
`SurfaceView` here, above PocketGod's window while the app shows, so the touches and the keys go to it, and behind
the window while one of PocketGod's sheets is over it (0.0.33: seen through the page's hole), with web
storage of its own (`WebView.setDataDirectorySuffix("app-<id>")`), and a fresh process each time it is loaded. What
it says, its alerts, its file picks, its links, its pictures and Back come to PocketGod as Messages, and go on as in
PocketGod's own process; its timers stop while PocketGod is away, as all of an iPhone's do. Before 13 (typing in a
view drawn from another process came with Android 13), it runs in PocketGod's process as in 0.0.30, where Android's
web views share one renderer: a crash of an app's page takes PocketGod's page with it, which opens again. If an app's
own process can't start (no answer in 8 seconds, a failure it reports, or touches over it coming to PocketGod's window
instead of to it), it runs in PocketGod's process instead, with a line in its logs saying so, and so does every app
after it until PocketGod starts again.

(0.0.39) A start that stalls is tried again in other ways (above, A start that stalls): on the iPhone, its view's next
pool is the one PocketGod's page uses (its page still in a process of its own, as WebKit gives each view one; shared
are the pool's prewarmed process and its caches), and on Android, the next way runs it in PocketGod's process for that
start alone; a start after it begins with the first way again.

(0.0.30 looked for an app's files on Android one folder off, so `index.html` was never found and no app opened there;
0.0.31's `Apps.fileFor` is run on a computer by the project's checks.)

## The faces of an app's fields

A field's face, the box in the app's page before it is tapped, is drawn by the phone's own browser engine (WebKit on
the iPhone, Chromium's on Android), so its words can differ between the phones: a list of several (`<select
multiple>`) with two chosen reads "2 Items" on the iPhone and "2 selected" on Android, and a date or a time is written
as each engine writes it. What a tap opens is the same on both: PocketGod's own picker (above). PocketGod leaves the
faces to the engines (0.0.33): it doesn't restyle or replace an app's own fields, since that would change how every
app looks and could break its layout. An app that should read the same on both phones writes what is chosen itself:

- **Several choices**: checkboxes, one a choice (no face of the engine's to read differently), or the list of several
  with a line of the app's own beside it naming what is chosen ("Tent, Stove"), kept up to date on `change`.
- **One choice from a list**: a `<select>` reads the chosen option's own words on both phones.
- **Dates and times**: the field, with a line of the app's own beside it written from the field's value (its
  `value` is the same on both: `2026-12-20`, `18:30`).

```html
<select id="bring" multiple><option>Tent</option><option>Stove</option><option>Lamp</option></select>
<p id="chosen"></p>
<script>
const bring = document.getElementById('bring');
const say = () => { document.getElementById('chosen').textContent = [...bring.selectedOptions].map((o) => o.text).join(', ') || 'Nothing yet'; };
bring.addEventListener('change', say);
say();
</script>
```

## What an app has: window.pocketgod

Every call returns a promise; a refusal rejects it with an Error whose message says why (and `code`: `off`, `no`,
`unanswered`, `refused`).

| Call | What it does |
| --- | --- |
| `pocketgod.app` | `{id, name, version}` |
| `pocketgod.phone(tool, args)` | Any phone tool agents have, by its name with or without `phone_`: `location`, `sensors`, `network`, `bluetooth` (`{seconds}`), `traffic` (`{seconds}`, 0.0.36), `nfc` (`{why}`), `fetch`, `shell` (`{command}`), `photo` (`{why}`), `record` (`{seconds, why}`), `notify` (`{title, text, after}`), `open` (`{url}` or `{path}`), `crashes` (`{name, app}`), `haptic` (`{kind}`); the file and app tools too (`list_files`, `read_file`, `write_file`, `send_file`, `apps`, `app`, `app_look`, `app_do`, `app_logs`). The answer is data: the phone's own fields (location: `lat`, `lon`, `accuracy`, `altitude`, `speed`, `course`, `at`). |
| `pocketgod.location()`, `.sensors()`, `.network()`, `.bluetooth(seconds)`, `.nfc(why)`, `.notify(title, text, after)`, `.open(url or {path})`, `.haptic(kind)`, `.crashes({name, app})` | The same, by name. `navigator.geolocation` is PocketGod's location too. |
| `pocketgod.traffic({seconds})` | (0.0.36) Which apps on the phone talk to which servers: `{how, since, watching, flows}`. An iPhone gives each connection (`how: 'connections'`; a flow: `app`, `id`, `proto`, `address`, `port`, `state`, `rx`, `tx`, `first`, `last`, `open`, `via`); Android each name an app looked up (`how: 'lookups'`; a flow: `app`, `id`, `proto: 'dns'`, `host`, `addresses`, `count`, `first`, `last`). Its item is Connections (`phone-files.md`). |
| `pocketgod.fetch(url, {method, headers, body, as, save})` | A web request made by the phone itself, with no browser's rules between (any address): `{status, statusText, url, headers, size, text}`; `as: 'base64'` gives `base64` in place of `text`; `save: path` keeps the whole in that file (`saved`: its path). 8 MB in full at most; more is kept in a file. |
| `pocketgod.shell(command)` | PocketGod's shell (`phone-shell.md`), a session of its own that starts in its own folder (`/Apps/<id>`): `{out, err, code, cwd}`. What ran is in the Terminal's list under the app's name. |
| `pocketgod.photo(why)`, `pocketgod.record(seconds, why)` | PocketGod's camera or recorder sheet; you take it. Kept in its folder: `{path: 'data/photo-<time>.jpg', size, type, width, height}` (a recording: `seconds`). It shows it as `<img src="data/...">`. |
| `pocketgod.files.read(path, {as})`, `.write(path, data, {as})`, `.append(path, data, {as})`, `.list(path)`, `.stat(path)`, `.mkdir(path)`, `.move(from, to)`, `.copy(from, to)`, `.remove(path)` | A path is in its own folder, unless it starts with `/`: `/Downloads/...`, `/Apps/<id>/...` (another app), `/PocketGod/...` (read only); `..` goes up as in a shell. `as: 'base64'` for bytes. `remove` moves to PocketGod's Trash. A file is read whole up to 24 MB. |
| `pocketgod.apps.list()`, `.open(id)`, `.look(id)`, `.do(id, actions)`, `.call(id, name, args)`, `.logs(id, lines)`, `.reload(id)`, `.unload(id)` | The other apps, as agents have them. `list`: `[{id, name, version, about, icon, color, running, open, actions, problem}]`; `open` shows it in place of itself; `look` and `do` as `phone_app_look` and `phone_app_do`; `call` runs one of its actions and gives back its answer as data. One that isn't running is started out of sight for `look`, `do` and `call`. |
| `pocketgod.ask(prompt, {system, messages, model, onText, max_tokens, temperature})` | Your own model on the computer, through PocketGod's connection: the answer's text, its thinking left out. `onText(all so far)` as it comes. Leave `prompt` out and give `messages` (`[{role, content}]`) for a conversation. Its model: the one chosen on its page ("Thinks with"), else the first model PocketGod reaches. |
| `pocketgod.models()` | The models it can ask: `[{id, name, chosen}]`. |
| `pocketgod.store.get(key)`, `.set(key, value)`, `.remove(key)`, `.all()` | What it keeps, as JSON in `data/store.json` (1 MB at most; big things go in files). Agents read it there. |
| `pocketgod.permissions()` | What it may use now: `{files: 'on', location: 'ask', ...}`. |
| `pocketgod.action(name, about, fn)` | Something agents and other apps may do in it (`phone_app_do` `{call: name, args}`, `pocketgod.apps.call`); `fn(args)` may return a value or a promise of one. |
| `pocketgod.on('show' or 'hide', fn)` | Its view shown or hidden as you go to and from it. |
| `pocketgod.on('motion', fn)`, `pocketgod.motion(fn)` | (0.0.34) The phone's motion, live, about 30 times a second while its view is in sight (none while it is out of sight): `fn({gravity: [x, y, z] in g, rotation: [x, y, z] in radians a second, at})`, in the phone's own axes (x across its screen, y up it, z out of it; held upright, gravity is about `[0, -1, 0]`; lying face up, `[0, 0, -1]`), the same on both phones. PocketGod reads the phone's motion only while an app wants it (`{motion: true}` to the phone's app) and it may use Sensors and battery (On at first). `motion(fn)` is `on('motion', fn)` with a promise: true once it comes, refused (`off`, `no`) when it may not. |
| `pocketgod.off(event, fn)` | (0.0.34) That one no longer called; the last for `motion` stops PocketGod reading it. |
| `pocketgod.context(fn)` | (0.0.35) What it tells its chat's agent is open now: `fn()` gives a value or a promise of one (JSON-able, short: about 1,500 characters are sent), read each time a message is sent from its chat, for at most 2 s (below, A chat in every plugin). A plugin on the kit has it from `kit.context` (`plugin-kit.md`). |
| `pocketgod.log(...)`, `pocketgod.close()` | A line in its logs; put itself away (back to the list). |

## What it may use

Its page lists the same things as each agent's page (Settings > Agents > \<agent> > On this phone), and "Your models",
each Off, Ask or On for that app. At first each is as it is for agents:

| On | Ask | Never On |
| --- | --- | --- |
| Files, Terminal, Sensors and battery, Notifications, Apps | Location, Network and Wi-Fi, Bluetooth, Connections (0.0.36), NFC tags, Web requests, Microphone, Opening links and files, Crash reports, Your models | Camera (Off or Ask: you take the photo) |

- **Ask** shows the asking sheet ("Tally asks to know where this phone is"), the app's view behind it (0.0.33: in
  sight under the sheet; hidden before), never over it. **Allow**
  holds for that thing while the app runs (until it is unloaded); **Always allow Tally** makes it On; **Don't allow**,
  or no answer within a minute, refuses.
- **Off** refuses at once, saying where to change it (Apps > the app > May use).
- Its own folder needs none of them: an app reads and writes `Apps/<id>/` as it likes. Another app's folder is under
  Apps; Downloads and PocketGod's own folder are under Files.
- Its shell runs under Terminal; inside it, each command that reaches the phone (curl, open...) is checked as it is for
  agents.

## Its logs

What it says is kept: `console.log`, `info`, `warn`, `error` and `debug`, each error thrown and not caught, each
promise refused and not caught, each file it couldn't load, and PocketGod's own lines (started, installed, unloaded).
At most 200 lines a second. They go to `logs/<yyyy-mm-dd>.log` in its folder, a line each:
`14:07:36.494 ERROR Couldn't load .../missing.png (<img>)`. Its page shows the last 400 (Logs, with Copy), agents read
them with `phone_app_logs`, and other apps with `pocketgod.apps.logs`.

**A copy on the computer** (0.0.38): each line, as it is written, also goes to PocketGod on the computer
(`POST /pocket-god/phone/logs`, `pc-side.md`), which keeps it in its logs folder, under
`phone/app-<id>/<yyyy-mm-dd>.log`. PocketGod's own lines go there too, under `phone/pocketgod/`: its start (a line
naming its version and the phone), the steps `guard.js` logs, what went wrong in its page. So whoever looks into a
problem on the computer reads what the phone saw, even after the app is gone from the phone. Lines wait on the phone
while the computer can't be reached (4,000 at most, the oldest going first); a computer whose PocketGod is older answers
404, and is sent no more. The logs sheet says where the copy is. Nothing else about an app is kept anywhere.

**When its start stalls** (0.0.39): what its view was doing and what the phone's web engine said (above, A start that
stalls) are lines of its logs too, so they reach the computer with the rest.

## Agents and apps

| Tool | What it does |
| --- | --- |
| `phone_apps` | Lists them (id, name, version, running or open, about, actions, last error), and says what an app is made of. |
| `phone_app` | `{id, action}`: `open` (on the phone's screen), `reload` (from its files, after changing them), `unload`, `remove` (to the Trash). |
| `phone_app_install` | Done by the computer (`launch/phone.py` `install`): sends a folder from the computer (`from`; `id`, else the folder's name) into `Apps/.incoming/<id>/`, then puts it in place. Not sent: names starting with a dot, `node_modules`, `__pycache__`, `data/` and `logs/`; 500 files and 50 MB at most. A plugin made on the kit (0.0.34: a `kit/` folder, or a page loading `kit/pocketgod-kit.*`) is sent with this PocketGod's own kit in `kit/` (`kit_files`, `plugin-kit.md`). |
| `phone_app_look` | `{id, picture}`: its title, size and scroll, then each thing on its screen as a line, those that can be tapped or typed in numbered (`[1] button "Add one"`), with their state; its actions. `picture: true` also sends a picture of it to the computer. |
| `phone_app_do` | `{id, actions}`: up to 40 of `{tap: n}`, `{type: text, into: n}` (`add: true` adds), `{key: 'Enter'}`, `{choose: value, into: n}`, `{scroll: 'down'}` (`up`, `top`, `bottom`, `{x, y}`, or a number n to bring that thing into view), `{wait: ms}` (or a CSS selector, waited for up to 10 s), `{call: name, args}`, `{js: code}`; then what it shows now, and what it logged meanwhile. |
| `phone_app_logs` | `{id, lines}`: its last lines (80; 400 at most). |

They are under each agent's **Apps** item (Settings > Agents > \<agent> > On this phone), On at first; writing files in
`Apps/` is under it too. With Ask, a yes holds for ten minutes for that agent and that app.

## A chat in every plugin

(0.0.35) Every plugin's screen has a chat button in its bar (a speech bubble, before Open it again and About). It
opens PocketGod's own chat, with the agents and models you have, docked under the plugin:

- **Where it sits.** The chat rises from the foot as a sheet (`#chat.in-app`), its top under the plugin's bar with
  about two fifths of the rest left to the plugin, at least 170 px (`chatDock`: `--dock-top`). The plugin stays in
  sight above it, live and tappable: its view is put at the part of its place the chat leaves (`dockedRect`), at once,
  before the chat rises, and it is not told it is hidden. While the keyboard is up the chat takes the screen up to the
  plugin's bar (`--dock-full`) and the plugin is out of sight; sending puts the keyboard down, so the plugin is in sight
  as your agent works in it. Close (where Back was) puts the chat down, and the plugin has all its place again once it
  has gone. The edge swipe doesn't pull it away: Close does.
- **Which chat.** The plugin's chat is kept on the phone (`appChats` in PocketGod's store: `{"\<id>": {"ep", "chat",
  "title"}}`) and opens again with its history. The first time, it is with whichever agent and model was last chosen for a new
  chat (New chat's own choice); New chat in it opens the usual picker, and the new chat stays in the plugin. The bar
  says it: "In Tally", then its agent's name. With no agent and no model yet, the button opens adding one, as New chat
  does.
- **What its agent is told.** Each message sent from it carries, before the words, where it was sent from, as the
  plugin is right then (`appSituation`), in a `<pocketgod-plugin>` block: the plugin and what it is (its `about`);
  the lines of its screen in sight, as a look gives them and numbered as a look numbers them, so `phone_app_do` can
  tap them (with how many more are above and below, which `phone_app_look` reads); what the plugin says is open
  (`pocketgod.context`); its actions and how to run them; its last six lines of logs; and a last line asking for
  answers about what is in sight there, and for what is asked to be done in the plugin. About 1 to 3 kB. For example:

  ```
  <pocketgod-plugin id="tally" name="Tally" at="21:14">
  This message comes from the chat of Tally, a plugin housed in PocketGod on the user's phone (Counts). Tally is open
  above the chat: they see it as you read this.
  In sight on its screen (1 line below, out of sight: phone_app_look reads them):
  # Tally
  Count: 3
  [1] button "Add one"
  What Tally says is open:
  {"count":3,"open":"the count"}
  What it can do for them, as you run it (phone_app_do {"id": "tally", "actions": [{"call": "<name>", "args": {...}}]}):
  - add: Add one to the count
  Its last lines in its logs:
  21:14:02.118 LOG   Tally ready
  Answer about what they see in Tally; when they ask for something there, do it in Tally with those tools.
  </pocketgod-plugin>

  What do you see here?
  ```

  The plugin answers PocketGod's `{situation: true}` (`__pg.drive`, `app-bridge.js` `situation`): within 4 s, or the
  block says it didn't and that `phone_app_look` reads it.
- **What the chat shows.** Never the block: a bubble shows the words (`userText` takes the block out of a chat's
  history too). Read anywhere else (from the Chats list), each message sent from a plugin's chat says "In Tally" over
  it.
- **How long it stays.** A model on its own (a chat kept on the phone) reads the block with the newest message only
  (`dropSituation`); PocketGod's own agent likewise, each message before saying which plugin's chat it came from
  (`launch/harness.py`, `history`). Other agents keep what they are sent.

## Putting an app in place

`phone_app` `install` (what `phone_app_install` does after sending) moves `Apps/.incoming/<id>/` into place:

1. The first time, the folder becomes `Apps/<id>/` as it is.
2. Again: the app's old folder is put aside, the new one takes its place, its `data/` and `logs/` move into it, and the
   old files go to PocketGod's Trash as one folder named for what they were: `Tally 0.1.0, before 0.2.0`.
3. A running app starts again from its new files (on the screen if it was there).

## Played on the computer first

(0.0.41) Agents play a plugin on the computer before it goes to the phone: `phone_app_play` (`launch/play.py`). Agents
in the fence have no browser, so before this they could check a plugin's code but never see it.

```
phone_app_play {from, play, steps, like, size, answers, excuse, result}
   -> the door (/phone-tools/call), or PocketGod's own agent directly
   -> play.py: the plugin's files read and checked, then Chrome or Edge, with no window, at a phone's size,
        behind whatever else the computer does
        each page: play_phone.js (the phone, stood in for), then src\app-bridge.js (the part a phone puts in)
        each step: a real touch, a turn, a wait, an action; each look: a picture and its measures
   -> attachments\<yyyy-mm-dd>\<id>-play-<hhmmss>-<nn>.png and -sheet<n>.png in the work folder, and the answer's words
```

- **Kept plays**: `plays/<name>.json` beside the plugin's `app` folder, each `{"like", "size", "answers", "excuse", "steps":
  [...]}`. `play` with a name and steps keeps them there and plays them; a name alone plays it again; `"all"` plays every
  one. They are the plugin's test: written once, played after each change.
- **A sheet**: a play's pictures, 6 on one, numbered, each with the words of its `look` over it.
- **Against the last run**: each look of a kept play is held against the same look of that play's last run: the same (so
  what was changed since does not show there), or how much of it differs.
- **`{"explore": 12}`**: from where the play stands, each control in sight is pressed once, then what each opened the same
  way, a picture taken whenever the screen changed (`Play.explore`). Nobody has to think of every control.
- **`"is"`** on a `call` or `js` step: the value it must give; any other is a `FAULT`. What a picture can't show (a count, a
  saved value) is held so.
- **In the background**: whoever asked waits 150 s at most (`WAIT`); a longer play goes on by itself in a thread, and
  `{"result": true}` gives its answer. One plays at a time. PocketGod closing ends its browser (`Player.end`).

- **The steps** are in the tool's own words (`launch/phone.py`, `TOOL_INFO`). Points are as the pictures show them, two
  pixels each, the right way up when the phone is turned: gravity's x is +1 with the phone's right edge down.
- **What is measured in each look**: a thing cut off at an edge; two things lying over one another (parts of one row or
  one box are not held against each other); a control another thing covers; one color over 97% of the picture; nothing
  changed since the last look though something was done; the page's errors; files it asked for that aren't there. Each is
  a `FAULT` line. `excuse` lets one through, by its words and with a reason, which the answer repeats.
- **The phone, stood in for**: its files and store last through a `reload` and are gone at the end; motion comes as the
  steps turn it; a reading comes from `answers`, else the phone says no. Its speed is this computer's, drawn without the
  graphics card, which is the model's.
- **The wall**: every file is handed to the page by play.py, from the plugin's folder in the work folder alone, links
  followed and off-limits paths refused. All other addresses are refused, this computer's own too, and the browser has
  no way out of its own (a proxy that isn't there, no names found). Its profile is new each time, and removed after.
- **Installing**: `phone_app_install` asks `played.json` (in PocketGod's own folder) first. It refuses a plugin never
  played, changed since, with a kept play not played on these very files, or whose last run of any play had a fault. Not asked: a folder outside the work folder, a computer with no
  Chrome or Edge, and the plugins `plugins.json` lists.
- `POCKET_GOD_BROWSER` names another browser; `POCKET_GOD_PLAY=window` plays in a window, to watch.
- A class name the kit styles too is a `NOTE` line, once: the thing gets both looks.

## Plugins an install puts on the phone by default

(0.0.34) PocketGod comes with no plugins. An install can still have its own: a list in PocketGod's own folder on the
computer (`pc-side.md`, Its folder), `plugins.json`, names the plugins that install puts on the phone, each a folder
on that computer:

```json
{"plugins": [{"id": "beacon", "from": "C:\\Users\\you\\plugins\\beacon"}]}
```

- When the phone asks the computer for work (`/phone/next`), at most every 5 minutes, the computer reads the list.
  Each plugin not put yet is put on the phone as `phone_app_install` puts one, the kit with it, by PocketGod itself
  (none of your agents, so nothing is asked on the phone). One already on the phone under that id, put there some
  other way, is left as it is, then and after.
- **Each install of PocketGod on the phone** (0.0.39): the first time it starts, PocketGod's page makes an id for
  itself, 16 hex digits kept with its settings (`pg.install` in its page's storage), and asks for work with it:
  `/phone/next?install=3f9c0a51b2e4d687`. Installed again (or its data cleared), PocketGod starts with nothing kept,
  so it makes a new one; updated in place, it keeps its storage and its id. The computer looks at the list at once for an id it hasn't seen
  in this run, without waiting out the 5 minutes.
- What was put is kept beside the list, in `plugins-put.json`: `{"beacon": {"version": "2.0.0", "at": "2026-12-20
  20:17", "installs": ["3f9c0a51b2e4d687"]}}`, `installs` being the installs of PocketGod it has been on. A plugin
  deleted on the phone stays deleted on that install: it is never put back there. Missing on an install it was never
  on, it is put there: PocketGod installed again gets its plugins again, its folder having gone with the old install
  (before 0.0.39 such a plugin was taken for deleted, and never put back). Present on an install it was never on (kept
  through an update from 0.0.38, which had no install ids), it is only noted. A record from before 0.0.39 (no
  `installs`) counts as for no install. A phone that sends no id (a PocketGod older than 0.0.39) is answered as before.
  To have a deleted plugin again, take its line out of `plugins-put.json`, or have one of your agents put it there
  (`phone_app_install`).
- When a listed folder holds another version (its `app.json` `version`) and the plugin is still on the phone, the new
  one is put in place of it, as above (its `data/` and `logs/` kept, the old files to PocketGod's Trash). Deleted on
  the phone, a new version is passed over too (`"left": "<version>"`).
- The phone is asked anything only when a listed folder has a version not yet seen there, or the install asking is
  not yet in its `installs`; with nothing new, the list costs one read of two small files.
- With no `plugins.json` nothing is sent: a PocketGod as it is built puts nothing on the phone. The computer's window
  says each one put: `Put on the phone by default: beacon: done`.

## Between the page and the phone's app

The page (`src/apps.js`) sends `{apps: {op, ...}}`:

| op | What the phone's app does |
| --- | --- |
| `load {id, entry, script}` | Makes its view (hidden), `script` (`window.__PG_APP` and the bridge) put in each HTML page (0.0.38: on an iPhone also put at the start of each of its pages by WebKit, a user script; whichever runs first makes `window.pocketgod`, once), then opens `entry`. |
| `show {id, rect}` | Shows that view at `rect` (CSS pixels), over the page; the others hidden. |
| `under {id, rect}` | (0.0.33) Puts that view at `rect` under the page, nearest it of the apps' views there, the page seen through where it leaves a hole for it (the iPhone: the page's web view clear behind its page; Android: in PocketGod's process between the page and the others, in its own behind PocketGod's window); the others hidden; the page keeps the touches and the keys. |
| `hide {look}` | Hides them all (under the page, the page drawn whole over them); (0.0.37) with `look`, that view's picture is taken as it goes. |
| `look {id}` | (0.0.37) Takes a picture of that view as it shows (a JPEG, two-thirds of its sharpness) for the page: `look {src}` below. |
| `unload {id}`, `reload {id}` | Lets its view go; makes it again from its files. |
| `eval {id, js}` | Runs JavaScript in it (answers: `__pg.answer`, `__pg.event`, `__pg.drive`). |
| `dialog {dialog, yes, text}` | The answer to one of its alerts, confirms or prompts. |
| `reset` | Lets every view go (the page started again). |

The app's view sends `{req, op, args}` (its message handler `pgapp` on the iPhone, `PocketGodApp.post` on Android); the
phone's app hands it to the page as `pgApp(id, json)`. What happens to a view comes as `pgAppEvent({id, kind})`:
`missing {path, main}`, `failed {text}`, `gone` (its process ended), `dialog {dialog, type, text, value}`, `note {text}`
(0.0.31, Android: a line for its logs, as when its own process didn't work; 0.0.39, both phones: its start tried again
another way, which also gives it its 15 seconds again and puts "Opening it another way..." on its screen),
`look {src}` (0.0.37: its picture, a JPEG data URL), `step {step, text}` (0.0.38: its start, step by step, in the same
words on both phones: `made` "its view made, in a process of its own", `served` "its page served: index.html, 41570
bytes, PocketGod's script in it", `begun` "its page began loading", `loaded` "its page loaded"; Android's view in
PocketGod's own process says so; 0.0.39: the way in `made`, "its view made, in the pool of PocketGod's page", and the
iPhone's `allowed` "its page let through: pgapp://tally/index.html" and `asking` "its view asked for its page"),
`line {level, text}` (0.0.39: a line for its logs alone, `info`, `warn` or `error`: what its view and the web engine
said when its start stalled). A picker is
one of its requests, `pick {kind, ...}` (above), answered by the page. A picture of an app: the files op
`applook {app, path}` writes a PNG and answers `{path, width, height, size}`.

### While PocketGod's screens slide (0.0.37)

An app's view is the phone's own, laid over the page, so it can't slide with the page's screens. It goes out of sight
when a screen is pushed over its own, and comes back once its own screen has slid back in place. Until 0.0.37 its place
stayed dark meanwhile. Now the page shows the app's picture there (`#app-look`), sliding with its screen, until the view
is back over it.

- The page asks for the picture 1.2 seconds after the view is shown (`look`), and again as it goes (`hide {look}`).
  The newest is kept, one for each app.
- Only of its whole place: none while its chat is docked under it (the view smaller then), and none drawn behind the
  docked chat. While its chat rises or goes down, the app keeps its whole place under the page, seen through the chat
  as it moves (`under`, as under a sheet), and takes the chat's room (or its whole place again) once the chat has
  settled.
- Another app's picture is never shown in its place. An app unloaded or gone takes its picture with it.
- Under one of PocketGod's sheets the picture isn't drawn: the view itself is seen through the hole (`under`).
- The phones: an iPhone takes it with WKWebView's snapshot, Android draws the view into a picture (none sent if nothing
  was drawn); an app in its own process draws its own and sends it back (`AppHost`: `SNAP`, answered `SNAPPED`).

## Where it is in the code

| Part | Where |
| --- | --- |
| Its screens, its permissions, its logs, its requests, the agents' tools | `src/apps.js` |
| `window.pocketgod`, what it says to its logs, look and do | `src/app-bridge.js` (built into the page as a script that isn't run there) |
| The views on the iPhone | `ios/app.c` (the apps' part: `appLoad`, the `pgapp` scheme handler, the dialogs, `appLook`) |
| The views on Android | `android/java/app/pocketgod/Apps.java` (`Local`: in PocketGod's process; `Remote`: in its own), `AppHost.java` (its own process), `Embed.java` |
| The pickers | `src/app-bridge.js` (the tap, the value put in), `src/apps.js` ("pickers": the sheet) |
| Sending a folder; what agents are told | `launch/phone.py` (`install`, `kit_files`, `TOOL_INFO`), `harness.py`, `fenced.py` |
| A folder deleted; live motion (0.0.34) | `src/apps.js` (`appGone`, `appsLook`, `appMotion`, `pgAppMotion`), `src/app.js` (`pgMotion`, `tellMotion`) |
| The plugin kit (0.0.34) | `plugin-kit/` (`plugin-kit.md`) |
| Plugins an install puts on the phone by default (0.0.34) | `launch/phone.py` (`seed`, `SEED_FILE`, `SEED_PUT`), `launch/serve.py` (`seed_plugins`) |
| An app's start, step by step, and one that fails kept on its screen (0.0.38) | `src/apps.js` (`appLoad`, `appStep`, `stuckAt`, `slotNote`, `appReload`, `appInstall`), `ios/app.c` (`appStep`, `appTask`, `withScript`, `committed`, `loaded`), `android/java/app/pocketgod/Apps.java` (`step`, `servedText`, `Told`), `AppHost.java` (`step`) |
| Its logs, and PocketGod's own, to the computer (0.0.38) | `src/app.js` (`logToComputer`, `sendLogs`, `pageLines`), `src/apps.js` (`appLog`), `src/guard.js` (`lines`, `onLine`), `launch/serve.py` (`phone_logs`, `logs_folder`) |
| An app's picture while the screens slide (0.0.37) | `src/apps.js` (`appLooks`, `lookIn`, `appLooked`, `placeApp`, `appHide`), `ios/app.c` (`slideTake`, `slideTaken`), `android/java/app/pocketgod/Apps.java` (`snapped`, `blank`, `snapSoon`, `looked`), `AppHost.java` (`SNAP`) |
| A chat in every plugin (0.0.35) | `src/apps.js` (`openAppChat`, `keepAppChat`, `appSituation`, `appChatDocked`, `chatDock`, `dockedRect`), `src/app.js` (`openChat`'s `app`, `push`, `send`, `wire`, `dropSituation`, `userText`, `addUser`), `src/app-bridge.js` (`pocketgod.context`, `situation`), `src/style.css` (`#chat.in-app`), `launch/harness.py` (`history`, `SITUATION`) |
