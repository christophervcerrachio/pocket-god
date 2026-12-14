# The app

One page (`src/index.html`, `style.css`, `palettes.js`, `app.js`; plain JavaScript, no libraries), built into
one file (`dist/index.html`) that the iPhone app and the Android app (`android.md`) carry and open as if from
the computer's address. Everything it asks for goes to that address: PocketGod's door at `/pocket-god`
(`pc-side.md`), or an endpoint added on the phone. The look: `design.md`.

## The iPhone app (the shell)

`ios/app.c`, in C against the Objective-C runtime: a full-screen WebKit view of the page.

- First open: no address yet, so the page opens as `https://pocketgod.invalid/index.html` and asks for one (step 1,
  the computer's Tailscale address, like `computer.tailnet.ts.net`). It hands the address to the app
  (`window.webkit.messageHandlers.pocketgod`), which keeps it (the phone's settings for the app, `address`) and
  opens the page again as if from there. There, with no phone key yet, the page looks for PocketGod (step 1 ticked
  "Found PocketGod", or what is wrong: out of reach, not running, not shared at `/pocket-god`, with Try again and
  Change address) and asks for its phone key (step 2, checked as soon as its 16th letter is typed, or pasted; a wrong
  one shakes). Connected, the chats come up. Settings changes the address the same way.
- Motion: the app reads the phone's motion itself (CoreMotion: its attitude, gravity, and the gyroscope's rate) from
  the moment it shows, and gives it to the page at every frame the screen draws (CADisplayLink), as
  `pgMotion(x, y, z, w, gx, gy, gz, rx, ry, rz, start)`: the attitude as a quaternion, gravity in the phone's axes,
  the rate of turn about its axes (radians a second), and how many times reading has begun. Nothing is asked of you
  (iOS asks nothing for this), and the ring answers your first turn. Not read while the app is away.
- Taps back (haptics): the page asks with `postMessage({haptic: "<kind>"})`: light, medium, heavy, soft, rigid,
  select, success, warning, error (`UIImpactFeedbackGenerator`, `UISelectionFeedbackGenerator`,
  `UINotificationFeedbackGenerator`).
- The page goes only to that address: a link elsewhere opens in Safari.
- Motion read by the page itself (Safari's way) is granted to the page from that address only; the camera and photos
  are asked for by iOS when a photo is first added.
- Every address has its own storage: after a change of address, the phone key and the chats kept on the phone
  are asked for or started afresh.
- This phone's files (0.0.6): the page asks `postMessage({files: {id, op, ...}})` and the app answers
  `pgFiles(id, answer)`: folders picked in the Files app's own picker, kept as bookmarks, read; the Downloads folder
  picked the same way, the one place agents write (`phone-files.md`).

## In 0.0.6

- **Colors** (Settings): sixteen palettes, each a little scene of its own (its sky, its floor, its ring and heart);
  the one picked colours everything at once (the interface in one step; the scene eases to it over 0.9 s) and is kept
  on the phone (`pg.palette`, read in the page's head before anything is drawn). Light or dark follows the phone.
  `design.md`, "The palettes".
- **The fence**: Settings, Your computer has the fence's row ("Fenced", "Not fenced yet", "Checking the fence"); its
  sheet says what the fence tried from inside, each place and its result, what runs inside, and the administrator's
  command (Copy) while it is needed (`fence.md`). New chat marks each agent "Fenced" or "Not fenced"; one outside
  the fence can't be picked (a note says why) and its chats aren't asked for.
- **This phone's files** (Settings): the folders kept (each with Remove), "Let agents read a folder", and Downloads
  (to choose on an iPhone; always `Download/PocketGod` on Android). While the app is open and connected, the page takes
  the agents' requests from the computer and answers them through the app (`phone-files.md`).
- **The paperclip**: a photo (4 at most, as before) or a text file (6 at most, 300 kB each, UTF-8) with a message; a
  file goes in the message as `[File: <name>]` and its text in a fenced block. Other files are named as not added.

## Screens

- **Chats** (the first screen): Settings and New chat at the top; the status card (below: the one thing to know
  now, or the model, with Start when none runs; a tap opens the model sheet); every chat, newest first, from every
  endpoint, each with its name, when, and "endpoint: how it began" (shimmering rows while they come). Pull the list
  down to look again. Swipe a row left for Rename and Delete (Delete asks once more, "Sure?", then the row folds
  away); the row's words get narrower rather than covered.
- **A chat**: back (or swipe from the left edge), the chat's name and who it is with ("<agent> · <model>", the
  model's light beside it; a tap opens the chat's sheet), New chat. Under the bar, the strip (below) when something
  is in the way or the chat's model is coming up. Your messages on the right in blue, each saying what became of it
  (Sending, Sent, Sends when ... is ready, Not sent with Try again); the other side's turns: thinking folded into one
  line ("Thinking" while it comes, then how long it took), each tool as one line (what it ran, its time and a
  spinner, then a tick or a cross) that opens to what came back, the answer in a bubble, in Markdown (code with Copy,
  links to Safari, pictures shown), waiting with three dots, growing as it is written, Copy under it when done; a
  card when your agent asks before a risky command ("<name> wants to run this command", what it is, Allow once,
  Deny; it glows until answered); a note when a run stops or fails. New, at the foot, when more came below where you
  scrolled to. The box: the camera (up to 4 photos), the message, Send, which is Stop while an answer comes. `/` at
  the start lists the skills; typing narrows them; a tap writes one in. What you were writing (or waiting) is kept
  when you leave the chat, and back in the box when you return.
- **New chat**: one agent and one model, as radios in two sections. Agent: the agents
  your computer shares or you added (PocketGod's own among them when it is on); "None" (the model alone) only when
  there is no agent at all. Model: the models PocketGod starts, by their launchers' names, the one running saying so;
  for PocketGod's own agent also the other models' servers PocketGod shares; for None, any model's server. The button
  says what happens: "Start chat", or "Start <model> and chat" / "Switch to <model> and chat" when the model picked
  isn't running (then it asks "Switch anyway?" while the running one is busy). Then the chat opens at once, as soon
  as the computer says it got it: the strip shows the model coming up, and a message written meanwhile waits for it.
  The last picks are picked again.
- **The chat's sheet**: its agent ("None" for the model alone) and its model; for a model's server with several
  models, which one; Choose the model (the model sheet) when the model is one PocketGod starts; rename; delete (a
  second tap; a chat with your agent is deleted there too).
- **The model sheet**: the launchers PocketGod on the computer may start (by their window titles), each a row with a
  radio: the radio is your pick, and the one running says so on the right ("Running", "Loading", "Resting",
  "Stopping", "Failed"). Start or Switch to your pick (Switch anyway while it is busy); Stop the model, shown only while
  one runs; both at the sheet's foot. A start or stop asked from here shows its steps, each ticked off as the
  computer says it is done (`A start, step by step`, below). It is looked at every 2 s while open, every second
  while a start goes on.
- **Settings**: your computer: how it is (Connected, with PocketGod's version, its models and skills; or what is
  wrong, with Try again), its address (Change), the phone key (Save checks it and says so); Models (the model sheet);
  under Advanced, Endpoints; the app's version and PocketGod's on the computer.
- **Endpoints**: those PocketGod on the computer shares (its own agent among them) and those added here, each lit as
  it answers: a tap opens one; + or Add an endpoint adds one. The models' own server is not among them: you choose
  the model, in the model sheet (`endpoints.md`).
- **An endpoint** (added on the phone): a name, an address (a path the computer's Serve shares, like `/agent`, or a
  whole `https://` address), a key if it asks for one (sent as `Authorization: Bearer`), Check (what it is: an
  agent, a model's server with its models), the model to use for a model's server, Delete.

No browser dialogs anywhere: every question is asked in the page.

## The status card and the strip: the first that applies

The status card (on top of the chats) and a chat's strip (under its bar) say the first of these that applies; with
nothing to say, the card shows the model (its light, its name, how it is), and the strip folds away. The strip is
only for a wait or a problem: the chat's bar already names the model with its light, so a ready model is never said
twice. When a start from this phone goes well, the card says Ready for 4.5 s; the strip folds away at once, the bar's
light ripples, and the phone taps.

| When | It says | Its button |
| --- | --- | --- |
| nothing at the address answers | Can't reach your computer (Tailscale, here and there) | Try again |
| the door answers 502 (Serve, with PocketGod not running) | PocketGod isn't running on your computer | |
| no phone key / a wrong one | PocketGod on your computer needs your phone key / That phone key is wrong | Settings |
| in a chat: its endpoint not answering, turning its key away, or not a model or agent | in those words | Try again / Settings |
| in a chat with the model on the computer, none running (with no launchers to start one) | No model is running on your computer | |
| a start or stop asked from this phone, going on (the card: and Ready for 4.5 s when it went well) | the step it is at, with its time | Details (the model sheet) |
| the model on the computer: none running, starting, stopping, failed, a job holding the GPU | in plain words, from its launcher and status | Start / Model |

PocketGod on the computer is looked at every 15 s, the endpoints added on the phone every 30 s, and both when the
app comes back to the screen or the chats are pulled down.

## A start, step by step

Asked from the model sheet or New chat (`POST /pocket-god/models/start`, `pc-side.md`), then followed through
`GET /pocket-god/models` every second until it ends:

1. Sending to your computer, until it answers; 202 is "Your computer got it" (a tick, the time it took).
2. Stopping the running one, while `doing.step` is `stopping` (only when one ran).
3. Starting the new one, while `doing.step` is `starting` (its launcher's window opening, until its port answers).
4. Loading it, while it runs and its status says `starting` ("It loads in ...", from the settings).
5. Ready: the steps tick off, a ripple goes out from its light, the ring flares, the phone taps back; the steps go a
   few seconds later. If the computer says it went wrong (`last.ok` false, newer than the start), the step it was at
   turns red with what it said.

A stop goes the same way (sending, stopping).

## Chats with agents

With `<base>` the endpoint's address (`/pocket-god/e/<id>` through PocketGod; the path or address added on the
phone otherwise). The routes are in `endpoints.md`.

1. A new chat: `POST <base>/api/sessions {}`. Your agent names it after its first answer.
2. A message: `POST <base>/v1/runs {"input", "session_id"}`; with photos, `input` is one message whose content is a
   text part and an `image_url` part per photo. Your message is drawn at once (Sending), Sent once your agent takes
   it, Not sent (why, and Try again) if it doesn't. While the chat's model is still coming up, it waits ("Sends when
   ... is ready") and goes once it is; several wait in order, each after the one before has its answer.
3. Its events as they come: `GET <base>/v1/runs/<run>/events?last_seq=<n>` (text, thinking, tools, approvals, the
   end), then the chat is read again (`/api/sessions/<chat>/messages`) and drawn from it.
4. Stop: `POST <base>/v1/runs/<run>/stop`. Allow once or Deny: `POST <base>/v1/runs/<run>/approval`.

Coming back: the run going on is kept (`live`). When its events stop without an end (the phone locked, the signal
lost), or the app comes back or opens afresh, it asks `GET <base>/v1/runs/<run>`: still going, it reads the events
again (from where it was; from the start after the app opened afresh, since a chat's history holds a run's answer
only once it ends); ended, it reads the chat again.

## The model a chat thinks with

Agents on your computer think with the model that runs there: picking a model in New chat starts or switches it
first. PocketGod's own agent can also think with another model's server PocketGod shares: the phone sends it with
each message (`"model": {"endpoint": "<id>"}` in `POST /v1/runs`), and its chat keeps it (`harness.md`). What a chat
was started with is kept on the phone too (`choices`), for its title and sheet.

## A model's chat (None: the model alone)

Only when there is no agent to choose. With the model on the computer (the models' own server, through PocketGod),
the chat is with whichever model runs: it is named after it, and listed by the model that answered it (kept with the
chat, `who`).

1. The models: `GET <base>/v1/models` (kept on the phone, `models`); the chat uses the one chosen.
2. A message: `POST <base>/v1/chat/completions {"model", "messages", "stream": true}` with the whole chat so far;
   photos as `image_url` parts.
3. The answer as it comes; thinking (`reasoning_content`, or `<think>...</think>` at the start) folded.
4. Stop ends the request; what came stays. Leaving the chat does not stop it. Each answer, whole or cut, is kept.

These chats live on the phone (`chats`, and `chat.<id>` for each), not on the computer.

## Photos and pictures

- Photos: up to 4 a message, drawn at 1600 px at most and sent as JPEG (quality 0.85).
- Pictures in an answer: `MEDIA:<path>` (a file your agent made) is fetched from `/pocket-god/media` with the phone
  key and shown, when PocketGod on the computer shows pictures; Markdown pictures (`![...](https://...)`,
  `data:image/...`) as they are.

## Kept on the phone

Its storage for the computer's address (`pg.` before each name): `key` (the phone key), `palette` (the colours
picked), `endpoints` (those added here), `chats` and `chat.<id>` (models' chats), `models`, `open` (the chat open last), `live` (a run going
on), `lastEp`, `lastAgent` and `lastModel` (New chat's last picks), `choices` (the model each agent's chat was
started with), `connected` (connected once: no connecting screen again), `draft` (what was being written in a chat,
or waiting, when you left it). Storage that fails keeps them in memory only.
