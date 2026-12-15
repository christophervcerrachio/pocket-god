# Changes

Each version: what changed for you. Installing and updating: the [README](README.md).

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
  when it reaches for more. Settings, About, says what the app was built for. Here: an iPhone 12 on iOS 16.6.1, and
  Android 10 and newer (a general build, for testers).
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
- **This phone's files.** Agents on your computer can list and read the folders on your phone you let them (picked in
  the phone's own folder picker) and write in one place only: Downloads. They ask while PocketGod is open on the
  phone; the app does the reading and writing. Settings lists the folders, with Remove.
- **Files with a message.** The paperclip adds photos, as before, or text files: their text goes with the message.
- **Colors.** Sixteen palettes in Settings, from Gilded (the gold ring at dusk) to Glacier, Abyss, Synthwave and Noir.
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
