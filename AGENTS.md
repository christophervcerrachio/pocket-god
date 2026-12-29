# Working on PocketGod

PocketGod has two parts: the app on your phone (iPhone and Android), for the models and agents on your own computer,
and PocketGod on your computer, one small Python program that is the phone's only way in. People start at
[README.md](README.md); this page is for coding assistants working in this repository.

## Setting it up on a computer

Follow [docs/setup-for-agents.md](docs/setup-for-agents.md). Run the setup with `--check` first (`setup.cmd --check`
on Windows, `sh setup.sh --check` elsewhere), check each step as the guide says, and ask before anything that needs an
administrator or installs something.

## Building and running

| Command | What it does |
| --- | --- |
| `npm run build` | The page, `dist/index.html`, checked first against the phones in `devices.json`. Node.js 22 or newer; nothing to install with npm |
| `npm run ipa`, `npm run apk` | The iPhone and Android apps, for the phones in `devices.json`: [docs/building.md](docs/building.md) |
| `python3 launch/serve.py` | PocketGod on the computer, Python's standard library only (Windows: `play.cmd`). For a test, give it a folder of its own in `POCKET_GOD_STATE`; away from Windows, set `POCKET_GOD_FENCE=stand-in` |

## Ground rules

- The two apps (`ios/app.c` and `android/`) do the same thing: a change to one is made to the other in the same piece
  of work. The one difference, crash reports, is in [docs/android.md](docs/android.md).
- A change to code, files or settings changes the docs that describe it, in the same piece of work.
  [docs/README.md](docs/README.md) is their map.
- The apps in `dist/` (`.ipa`, `.apk`) and the Android app's key are never committed; `dist/index.html`, the built
  page, is. The key lives in `../deps/android/`, outside this folder.
- Words on screen and in the docs are plain, in sentence case.
