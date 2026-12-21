# PocketGod's plugin kit

Since 0.0.34, every plugin made for PocketGod (an app it houses, `apps.md`) is built on one shared base, the plugin
kit. The kit is one script and one stylesheet, `plugin-kit/pocketgod-kit.js` and `pocketgod-kit.css`. A starter
plugin, `plugin-kit/template/`, shows a plugin made on it.

`window.pocketgod` (`src/app-bridge.js`) is what PocketGod gives a plugin. The kit is the part every plugin needs on
top of it, written once, so each plugin does it the way PocketGod expects:

- **Its sources: what it reads through PocketGod.**
  - The first reads are asked about one at a time, in the plugin's order. PocketGod shows one asking sheet at a
    time, and a second ask puts the first away unanswered.
  - While a sheet is up, a line at the top of the plugin says what that source is for.
  - A source you turn down is remembered and never asked again by itself. Its part says so, with Ask again.
  - Each source is read again on its schedule, only while the plugin is seen.
- **Seen or not**: PocketGod's `show` and `hide`, and the page's visibility.
- **Drawing**: at most once a frame. Each part of the page is put in only when its HTML changed, and never while
  you are typing in it.
- **Its actions for agents** (`phone_app_do {call}`), including the one every plugin has: `sources`.
- **What it keeps**:
  - its store, read at the start and cached;
  - its files in `data/`: JSON, and one log a day (`data/<dir>/<yyyy-mm-dd>.jsonl`).
- **Words for numbers and times**, said the same way in every plugin: "2 min ago", "4:32 pm", "about 30 m", "48 GB".
- **The look**: dark, numbers in step, parts as cards, words in sentence case (no capitals made by style). The
  classes are below.
- **Outside PocketGod**, a plugin says that it runs in PocketGod and does nothing else.

## How every plugin gets the same kit

A plugin carries the kit in its own folder, as `kit/pocketgod-kit.js` and `kit/pocketgod-kit.css`. A plugin's page
reaches only its own folder, so each one needs its own copy.

The kit can't drift: when a plugin is sent from the computer (`phone_app_install`, `launch/phone.py`, `kit_files`),
PocketGod sends its own current kit in `kit/`, in place of the plugin's copy. This happens for any plugin with a
`kit/` folder, or with a page that loads `kit/pocketgod-kit.*`. The answer says so: "PocketGod's plugin kit went
with it, in kit/". A plugin never changes the kit's files: what is its own goes in its own script and stylesheet,
after the kit's.

The kit's version is PocketGod's (`PGKit.version`). A plugin made on an older kit runs on the newer one: the kit only
adds, and a change that isn't backward-compatible gets its own name.

## A plugin made on the kit

```
Apps\<id>\
  app.json             {name, version, icon, color, entry, about} (apps.md)
  index.html           links kit/pocketgod-kit.css, then kit/pocketgod-kit.js, then its own script
  kit\                 PocketGod's (put there when sent from the computer)
  app.js               its own: sources, parts, actions, then kit.start
  data\  logs\         what it keeps and what it said (PocketGod keeps them when it is sent again)
```

What it said is on the computer too (0.0.38): PocketGod's logs folder there, `phone/app-<id>/<yyyy-mm-dd>.log`
(`pc-side.md`, The phone's logs), with how far each of its starts got. A plugin that doesn't start says there, and on
its screen, the furthest step it reached.

```html
<link rel="stylesheet" href="kit/pocketgod-kit.css">
...
<p class="headline" id="headline"></p>
<main class="cards"><section class="card" id="c-where"></section><section class="card" id="c-sources"></section></main>
<script src="kit/pocketgod-kit.js"></script>
<script src="app.js"></script>
```

```js
const kit = PGKit, pg = kit.pg, { esc } = kit.words;
kit.source('location', { name: 'Location', from: 'the phone', item: 'location', every: 30000,
  why: 'where you are, shown here', read: () => pg.location() });
kit.part('#c-where', () => { const p = kit.value('location');
  return p ? `<h2>Where${kit.when('location')}</h2><p class="sum">${esc(p.lat)}, ${esc(p.lon)}</p>`
           : `<h2>Where</h2>${kit.state('location')}`; });
kit.part('#c-sources', () => `<h2>Sources</h2>${kit.ledger()}`);
kit.action('readings', 'Everything it has read, as data', () => ({ location: kit.value('location') }));
kit.start({ asks: ['location'] });
```

## The kit's script: window.PGKit

| What | Does |
| --- | --- |
| `PGKit.version`, `.pg`, `.inPocketGod` | the kit's version (PocketGod's); `window.pocketgod`; whether the plugin runs in PocketGod |
| `.words` | `esc` (HTML), `num`, `cap`, `plural(n, one, many)`, `clock(time)` ("4:32 pm"), `ago(ms)` ("2 min ago"), `span(ms)` ("1 h 12 min"), `bytes(n, binary)`, `metres(m)` ("about 30 m", "12 km"), `day(date)` ("2026-12-20"); (0.0.36) `brief(text, most)` (its first two sentences, `most` words at most, 20 when left out, cut with an ellipsis: for a text from elsewhere put under something), `count(text)`, `sentences(text)`, `rules` (below) |
| `.wordsNow()` | (0.0.36) what is drawn now that breaks the rules for words (below): `[{kind: 'title' or 'small', text, why}]` |
| `.source(key, o)` | one thing it reads: `name` (said in its Sources and in the asking line), `from` (where it comes from), `item` (the "May use" item it needs: `location`, `network`, `bluetooth`, `web`, `crashes`, `sensors`, `files`...), `why` (what it is for, said while PocketGod asks), `every` (ms between reads while seen; 0: only when read), `read()` (a promise of the reading, through `pg`), `took(value)` (called with each reading) |
| `.start({asks, before, then})` | starts it: its store and what it may use read; `before()`; each source that needs no asking (its item On) read at once; then each in `asks`, in order, one at a time (one turned down before is left for Ask again); `then()` |
| `.read(key)` | reads one now (asks first if PocketGod must); a promise of whether it was read |
| `.value(key)`, `.src(key)` | its last reading; all of it (`ok`, `at`, `refused`: `off`, `no` or `unanswered`, `text`) |
| `.state(key, what)` | the part's body while that source waits, was turned down (with Ask again), is off, or failed; '' once read |
| `.when(key)` | "2 min ago", for a part's heading |
| `.ledger(rows)` | its Sources table: each source, where it comes from, when it was last read; `rows` adds more (`[name, from, when]`) |
| `.sources()` | the same as data (also the `sources` action) |
| `.askAgain(key)`, `.queue(job)`, `.pause(on)`, `.banner(html)` | ask again now; run a job after any ask under way; hold the schedule (a job of its own that listens hard); the asking line |
| `.part(el, html)` | a part of the page (a selector or an element): `html()` is drawn into it whenever it changes; `null` hides it |
| `.redraw()`, `.after(fn)` | draw again (once a frame at most); `fn` after each drawing (a canvas of its own) |
| `.seen`, `.onSeen(fn)` | whether it is seen; `fn(seen)` when that changes |
| `.action(name, about, fn)` | an action for agents: `fn(args)` gives data, or a promise of it, in under 30 s (agents' wait: a long job starts in one action and is read in another) |
| `.context(fn)` | (0.0.35) what the plugin's chat tells its agent is open, with each message from it: `fn()` gives a short object (or a promise of one), read then; the kit puts with it how each source stands (`sources`: "read 2 min ago", "turned down (no)"). Through `pocketgod.context` (`apps.md`, A chat in every plugin) |
| `.keep(key, value)`, `.kept(key)` | its store (`data/store.json`), cached |
| `.file` | `read`, `readJSON`, `write`, `writeJSON`, `log(dir, value)` (a line in `data/<dir>/<yyyy-mm-dd>.jsonl`), `remove` (to PocketGod's Trash), `list`: its own folder's paths, or `/Downloads/...` |

A tap on a `[data-kit="again"]` button (in `state`'s body) asks again.

### The rules for words (0.0.36)

The owner's, for PocketGod and every plugin (20 Dec 2026): every title fit for what it heads, and the small text under
anything one or two sentences at most.

- **A title names what is there**, in a few words: 6 at most (a sheet's one question, ending in ?, 8), never a
  sentence (no full stop at its end, no colon or semicolon in it). The headline's title is the view's name ("Radios
  around you", "Apps and servers"), never a count told as a sentence ("27 radios around you: 13 Wi-Fi..."). A row's
  name over lines of its own (a finding: "Open ports on your address", what it means under it) is a title too: give
  it the class `title`, so the kit measures it.
- **Small text under something** (a hint, a note, a caption, a row's second line, the headline's second line): two
  sentences at most, 20 words at most. What else there is to say goes in the plugin's docs, or a tap away.
- A source's `why` (said in the asking line) is 12 words at most.

The kit reads each drawing against them (every 2 s at most): what breaks one is said once in the plugin's logs
(`WARN Words: a title of 9 words (6 at most): "..."`) and listed by `kit.wordsNow()`. A title's own words are read
without the buttons in it and the time beside it; code, fields and `.mono` are not read. `kit.words.brief(text)` keeps
a text from elsewhere (an error, a phone's answer) to the rules before it is put under something. PocketGod's own
screens keep the same rules (`design.md`, Words).

The starter plugin tells its chat where the phone is:

```js
kit.context(() => {
  const p = kit.value('location');
  return { where: p ? `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}, within ${kit.words.metres(p.accuracy)}` : 'not known yet' };
});
```

## The kit's look: pocketgod-kit.css

| Class | What |
| --- | --- |
| `.headline` (`.one`, `.two`) | (0.0.36) at the top: its title (`.one`, a name for what is there: the rules for words) and one short line under it (`.two`); (0.0.35) in a short view (under 480 px tall: its chat open under it), the title alone, on one line |
| `.tabs` (buttons with `aria-selected`) | a row of tabs |
| `main.cards`, `.card` (`.note`: a card asking for something) | the parts, as cards |
| `h2` (with `.when`, `.see`), `h3.part`, `.sum`, `dl`/`dt`/`dd`, `.why`, `.line`, `.wait`, `.no` | a card's heading, its line in large type, its details, its notes |
| `.list`, `.row` (`.dot`, `.nm`, `.far`, `.more`), `.finding` (`b`, `small`) | lists; a dot's colours: `cyan`, `amber`, `rose`, `teal`, `violet`, `dim` |
| `.acts`, `.act` (`.quiet`, `.slim`) | buttons |
| `form.inline` | a field and its button in one line |
| `.sheet` (`.grab`) | one thing close up, from the bottom |
| `table.ledger` | the Sources table |
| `#pg-asking` | the asking line (the kit makes it) |
| `.mono` | addresses, codes |

Its colours are CSS variables (`--bg`, `--card`, `--text`, `--muted`, `--dim`, `--teal`, `--cyan`, `--amber`,
`--violet`, `--rose`, `--green`, `--line`, `--radius`).

## Where it is in the code

| Part | File |
| --- | --- |
| The kit | `plugin-kit/pocketgod-kit.js`, `pocketgod-kit.css` |
| The starter plugin | `plugin-kit/template/` (its `kit/` a copy of the kit) |
| Sending a plugin with the kit | `launch/phone.py` (`kit_files`, called by `install`) |
| What plugins have | `src/app-bridge.js` (`apps.md`) |
