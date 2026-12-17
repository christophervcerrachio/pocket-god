"""PocketGod's setup on a computer: the same one for everyone (setup.cmd runs it; docs/setup.md explains each step).

It asks only what you alone can answer: the folder agents may read, what they must never read, the one folder they
may write in, and which models. It finds everything else that is already here, installs what is missing only when
you say yes, keeps your answers in PocketGod's settings (pocket-god.json), and writes what it found and did to
setup-report.md beside them. No key is ever written there.

    setup.cmd                       asks, step by step (Enter keeps what is in [brackets])
    setup.cmd --check               finds and reports only: changes nothing but its report
    setup.cmd --answers my.json     the answers from a file: asks nothing, and installs only what its "yes" names

The steps: the folder agents read and which of its folders they see; what they never read (off limits: labelled so
nothing at low trust can read it, and never opened); the work folder; models; the engine that runs them; the model
gate, through which alone models start; Python; agents (by recipe: recipes\\README.md); Tailscale and its Serve;
pairing the phone; the fence and its proof. Run it again any time: what is there is found again and kept.

Python's standard library only.
"""

import argparse
import glob
import hashlib
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
import tarfile
import time
import urllib.request
import zipfile

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import discover                                                                      # noqa: E402
import limits                                                                        # noqa: E402
import qr                                                                            # noqa: E402
from keys import Keys                                                                # noqa: E402
from settings import Settings, TEMPLATE, slug                                        # noqa: E402

WIN = os.name == 'nt'
PHONE_PORT = int(os.environ.get('POCKET_GOD_PHONE_PORT') or 8095)
GATE_PORT = int(os.environ.get('POCKET_GOD_GATE_PORT') or 8090)
RELEASES = os.environ.get('POCKET_GOD_ENGINE_RELEASES') or \
    'https://api.github.com/repos/ggml-org/llama.cpp/releases/latest'
ENGINE = 'llama-server.exe' if WIN else 'llama-server'
# Where model files usually are (each looked through four folders deep at most; what is off limits never).
MODEL_PLACES = ['~/models', '~/Models', '~/.cache/huggingface/hub', '~/.lmstudio/models', '~/.cache/lm-studio/models',
                '%LOCALAPPDATA%/llama.cpp', '~/.cache/llama.cpp', '~/Library/Caches/llama.cpp']
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
STATES = {'ready': 'ready', 'done': 'done', 'kept': 'kept', 'skipped': 'skipped', 'you': 'needs you',
          'failed': 'failed'}


def where():
    from serve import where as w
    return w()


def full(path):
    """A path as answered: quotes off, ~ and %VARIABLES% put in, made whole."""
    p = os.path.expandvars(os.path.expanduser(str(path or '').strip().strip('"\'')))
    return os.path.normpath(os.path.abspath(p)) if p else ''


def stored(path):
    """A path as the settings keep it: forward slashes (as JSON and YAML take them)."""
    return path.replace('\\', '/') if path else path


def same(a, b):
    return bool(a) and bool(b) and os.path.normcase(full(a)) == os.path.normcase(full(b))


def inside(path, root):
    p, r = os.path.normcase(full(path)), os.path.normcase(full(root)).rstrip('\\/')
    return p == r or p.startswith(r + os.sep)


def port_open(port):
    try:
        with socket.create_connection(('127.0.0.1', int(port)), timeout=0.6):
            return True
    except OSError:
        return False


def local(url):
    return bool(re.match(r'^http://(127\.0\.0\.1|localhost)[:/]', url))


def fetch(url, method='GET', headers=None, timeout=60):
    """A response from url (never through a proxy when it is this computer's own)."""
    req = urllib.request.Request(url, method=method, headers=dict({'User-Agent': 'PocketGod-setup'}, **(headers or {})))
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({})) if local(url) else urllib.request.build_opener()
    return opener.open(req, timeout=timeout)


def get_json(url, headers=None, timeout=8):
    with fetch(url, headers=headers, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8', 'replace'))


def count(n, word):
    return f'{n} {word}' + ('' if n == 1 else 's')


def size_words(n):
    n = float(n or 0)
    for unit in ('bytes', 'KB', 'MB', 'GB', 'TB'):
        if n < 1000 or unit == 'TB':
            return f'{n:.0f} {unit}' if unit in ('bytes', 'KB') else f'{n:.1f} {unit}'
        n /= 1000


def file_sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for piece in iter(lambda: f.read(1 << 20), b''):
            h.update(piece)
    return h.hexdigest()


def run(argv, timeout=120, show=False):
    """(exit code, what it printed) of a program; shown as it runs when show (an install), else kept."""
    try:
        if show:
            r = subprocess.run(argv, timeout=timeout)
            return r.returncode, ''
        r = subprocess.run(argv, capture_output=True, timeout=timeout, creationflags=NO_WINDOW)
        text = (r.stdout + r.stderr).decode('oem' if WIN else 'utf-8', 'replace')
        return r.returncode, text.strip()
    except (OSError, subprocess.SubprocessError) as e:
        return -1, f'{type(e).__name__}: {e}'


def as_admin(argv):
    """Windows: a program run as administrator (Windows asks you first), waited for. (exit code, words)."""
    quote = lambda x: "'" + str(x).replace("'", "''") + "'"           # noqa: E731
    ps = (f'$p = Start-Process -FilePath {quote(argv[0])} -Verb RunAs -Wait -PassThru -WindowStyle Hidden'
          + (f' -ArgumentList {",".join(quote(a) for a in argv[1:])}' if argv[1:] else '') + '; exit $p.ExitCode')
    return run(['powershell', '-NoProfile', '-Command', ps], timeout=600)


class Setup:
    def __init__(self, mode='ask', answers=None, inp=input, out=None):
        self.mode, self.answers, self.inp = mode, dict(answers or {}), inp
        self.out = out or (lambda text: print(text, flush=True))
        self.state = where()
        self.path = os.path.join(self.state, 'pocket-god.json')
        self.data = self.load()
        self.was = json.dumps(self.data, sort_keys=True)
        self.fence_was = json.dumps(self.data.get('fence'), sort_keys=True)
        self.fence_changed = False
        self.saved, self.saved_at = False, 0
        self._recipes = None
        self.items = []
        self.lim = limits.Limits(self.fence().get('off_limits') or [])
        self.models_chosen = None            # (None: keep the launchers there are; else the model files to start)
        self.engine_path = None
        self.key_shown = False

    # ---- the settings

    def load(self):
        try:
            raw = json.load(open(self.path, encoding='utf-8-sig'))
            return raw if isinstance(raw, dict) else dict(TEMPLATE)
        except (OSError, ValueError):
            return json.loads(json.dumps(TEMPLATE))

    def fence(self):
        if not isinstance(self.data.get('fence'), dict):
            self.data['fence'] = {}
        return self.data['fence']

    def setup_part(self):
        if not isinstance(self.data.get('setup'), dict):
            self.data['setup'] = {}
        return self.data['setup']

    def save(self):
        """The settings written, when they changed (never in --check), the ones before kept beside them once."""
        if self.mode == 'check' or json.dumps(self.data, sort_keys=True) == self.was:
            return False
        os.makedirs(self.state, exist_ok=True)
        before = os.path.join(self.state, 'pocket-god.before-setup.json')
        if os.path.isfile(self.path) and not os.path.isfile(before):
            shutil.copyfile(self.path, before)
        tmp = self.path + '.new'
        with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(self.data, f, indent=2)
            f.write('\n')
        os.replace(tmp, self.path)
        self.was = json.dumps(self.data, sort_keys=True)
        return True

    # ---- asking, and saying

    def say(self, text=''):
        self.out(text)

    def ask(self, key, question, default=''):
        if key in self.answers:
            return self.answers[key]
        if self.mode != 'ask':
            return default
        try:
            got = self.inp(f'{question}' + (f' [{default}]' if default else '') + ': ').strip()
        except EOFError:
            got = ''
        return got or default

    def ask_lines(self, key, question, now):
        """A list answered a line at a time (an empty line ends): Enter alone first keeps now, "-" clears it."""
        if key in self.answers:
            v = self.answers[key]
            return [v] if isinstance(v, str) else list(v or [])
        if self.mode != 'ask':
            return list(now)
        self.say(question)
        for x in now:
            self.say(f'    now: {x}')
        got = []
        while True:
            try:
                line = self.inp('  > ' if got or not now else '  > (Enter keeps these) ').strip().strip('"\'')
            except EOFError:
                line = ''
            if not line:
                return got if got else list(now)
            if line == '-':
                return []
            got.append(line)

    def yes(self, key, question):
        """Whether you said yes: asked here, or named in the answers' "yes"; never in --check."""
        if self.mode == 'check':
            return False
        if self.mode == 'answers' or key in (self.answers.get('yes') or []):
            return key in (self.answers.get('yes') or [])
        try:
            got = self.inp(f'{question} [y/N]: ').strip().lower()
        except EOFError:
            got = ''
        return got in ('y', 'yes')

    def item(self, name, state, what, why=''):
        """One line of the report (and of this window)."""
        self.items.append({'item': name, 'state': STATES.get(state, state), 'what': what, 'why': why})
        self.say(f'  -> {name}: {STATES.get(state, state)}. {what}' + (f' ({why})' if why else ''))

    def heading(self, n, text):
        self.say(f'\n{n}. {text}')

    def need_yes(self, key):
        return ('add "' + key + '" to the answers\' "yes", or run setup.cmd and answer y' if self.mode == 'answers'
                else 'run setup.cmd and answer y' if self.mode == 'check' else 'you said no')

    # ---- 1. the folder agents read, and which of its folders they see

    def step_top(self):
        f = self.fence()
        now = (f.get('read') or [''])[0] if isinstance(f.get('read'), list) and f.get('read') else ''
        default = now or os.path.expanduser('~')
        while True:
            top = full(self.ask('top', 'The folder agents may read: it, and all in it but what you keep off limits '
                                       '(next)', default))
            if top and os.path.isdir(top) and not self.lim.off(top):
                break
            why = 'it is off limits' if top and self.lim.off(top) else 'there is no such folder'
            if self.mode != 'ask':
                return self.item('The folder agents read', 'failed', f'{top or "none given"}: {why}',
                                 'answer "top" with a folder that is there')
            self.say(f'  {top}: {why}. Again:')
            self.answers.pop('top', None)
        self.top = top
        self.item('The folder agents read', 'ready', top + ('' if same(now, top) else ' (new)'))
        if not same(now, top):
            f['read'] = [stored(top)]
            pics = self.data.get('pictures')
            if not pics or (isinstance(pics, list) and len(pics) == 1 and same(pics[0], now)):
                self.data['pictures'] = [stored(top)]
            h = self.data.get('harness')
            if isinstance(h, dict) and (not h.get('read') or (len(h['read']) == 1 and same(h['read'][0], now)
                                                              or h['read'] == ['~'])):
                h['read'] = [stored(top)]
        return top

    def step_see(self):
        f, top = self.fence(), self.top
        names = sorted([n for n in self.lim.keep(top, os.listdir(top)) if os.path.isdir(os.path.join(top, n))],
                       key=str.lower)
        now = f.get('see') if isinstance(f.get('see'), list) else None
        if 'see' in self.answers:
            see = self.answers['see']
        elif self.mode == 'ask':
            self.say(f'  Its folders: {", ".join(names) or "none"}.')
            got = self.ask('see', 'Which of them agents see (names, with commas; Enter: ' +
                           ('as now' if now else 'all of them') + '; "all": all of them)', '')
            see = now if not got else None if got.strip().lower() == 'all' else [x.strip() for x in got.split(',')
                                                                                  if x.strip()]
        else:
            see = now
        if see:
            unknown = [n for n in see if n not in names]
            see = [n for n in see if n in names]
            if unknown:
                self.say(f'  Not folders at its top (left out): {", ".join(unknown)}')
        if see:
            f['see'] = see
            told = '; '.join(see)
        else:
            f.pop('see', None)
            told = (f'all of them ({len(names)}): agents are told their names at each start, less what is off '
                    'limits')
        self.item('The folders they see', 'ready', told)

    # ---- 2. what agents never read

    def step_off_limits(self):
        f = self.fence()
        now = [x for x in f.get('off_limits') or [] if isinstance(x, str)]
        given = self.ask_lines('off_limits', 'Paths agents must never read: keys, signing files, recovery codes ... '
                                             'One a line; an empty line ends. They are labelled so nothing at low '
                                             'trust can read them, and PocketGod never opens, reads, lists or copies '
                                             'them. "-" alone: none.', now)
        paths = []
        for p in given:
            p = full(p)
            if p and not any(same(p, q) for q in paths):
                paths.append(p)
        bad = [p for p in paths if same(p, self.top)]
        if bad:
            self.say(f'  Left out: {bad[0]} is the folder agents read itself (choose another folder for them instead).')
            paths = [p for p in paths if p not in bad]
        f['off_limits'] = [stored(p) for p in paths]
        self.lim = limits.Limits(paths)
        if not paths:
            return self.item('Off limits', 'ready', 'none')
        if not WIN and os.environ.get('POCKET_GOD_FENCE') != 'stand-in':
            return self.item('Off limits', 'skipped', f'{len(paths)} named: ' + '; '.join(paths),
                             'labels need Windows: here PocketGod only never opens them')
        fence = self.fence_object()
        if self.mode == 'check':
            labelled = [p for p in paths if os.path.lexists(p) and fence.hidden(p)]
            missing = [p for p in paths if not os.path.lexists(p)]
            rest = [p for p in paths if p not in labelled and p not in missing]
            return self.item('Off limits', 'ready' if not rest else 'you',
                             f'{len(paths)} named; {len(labelled)} labelled' + (f', {len(missing)} not there' if missing
                                                                               else '')
                             + (f'; not yet labelled: {"; ".join(rest)}' if rest else ''),
                             'run setup.cmd to label them' if rest else '')
        try:
            fence.hide_off_limits({'off_limits': paths})
        except OSError as e:
            return self.item('Off limits', 'failed', str(e), 'agents stay off until each one is labelled')
        d = fence.off_done
        parts = [f'{len(paths)} named']
        for k, words in (('labelled', 'labelled now'), ('kept', 'labelled already'), ('missing', 'not there (labelled '
                                                                                                  'when made)')):
            if d.get(k):
                parts.append(f'{len(d[k])} {words}')
        self.item('Off limits', 'done' if d.get('labelled') else 'ready', ', '.join(parts) + ': ' + '; '.join(paths)
                  + '. Labelled no read up, as PocketGod\'s keys are: never opened, listed or copied here.')

    def fence_object(self):
        """PocketGod's fence (fence.py), to label and to prove from here: one for the whole run."""
        if getattr(self, '_fence', None) is None:
            import fence as fence_mod
            self._fence = fence_mod.Fence(Settings(self.path), self.state, lambda text: self.say('  ' + text.strip()))
            self._fence.os = fence_mod.Win() if WIN else fence_mod.StandIn()
        self._fence.settings = Settings(self.path)
        return self._fence

    # ---- 3. the work folder

    def step_work(self):
        f = self.fence()
        now = f.get('write') if isinstance(f.get('write'), str) else ''
        default = now or os.path.join(self.top, 'pocket-god-work')
        while True:
            work = full(self.ask('work', 'The one folder agents may write in (anything they do changes nothing else)',
                                 default))
            bad = ('it is off limits' if self.lim.off(work) else 'something off limits is in it' if self.lim.holds(work)
                   else 'it is a file' if os.path.isfile(work) else '')
            if work and not bad:
                break
            if self.mode != 'ask':
                return self.item('The work folder', 'failed', f'{work or "none given"}: {bad or "none given"}',
                                 'answer "work" with another folder')
            self.say(f'  {work}: {bad}. Again:')
            self.answers.pop('work', None)
        made = ''
        if not os.path.isdir(work) and self.mode != 'check':
            os.makedirs(work, exist_ok=True)
            made = ' (made now)'
        f['write'] = stored(work)
        h = self.data.get('harness')
        if isinstance(h, dict) and (not h.get('write') or same(h.get('write'), now) or h.get('write') == '~/pocket-god-work'):
            h['write'] = stored(work)
        self.work = work
        self.item('The work folder', 'ready' if not made else 'done', work + made
                  + ('; it is in the folder they read, so they read it too' if inside(work, self.top) else ''))

    # ---- 4. models

    def model_files(self):
        """.gguf files in the places they usually are (and the settings' own), less what is off limits."""
        places = [full(p) for p in MODEL_PLACES] + [full(p) for p in self.setup_part().get('model_places') or []]
        places.append(os.path.join(self.home(ask=False), 'models'))
        found, seen = [], set()
        for root in places:
            if not root or not os.path.isdir(root) or self.lim.off(root):
                continue
            base = root.rstrip('\\/').count(os.sep)
            for d, dirs, files in os.walk(root):
                dirs[:] = [x for x in self.lim.keep(d, dirs) if not x.startswith('.')]
                if d.count(os.sep) - base >= 4:
                    dirs[:] = []
                for n in self.lim.keep(d, files):
                    p = os.path.join(d, n)
                    if n.lower().endswith('.gguf') and not re.search(r'mmproj|-0000[2-9]-of-', n.lower()):
                        r = os.path.realpath(p)
                        if r not in seen and os.path.getsize(r) > 50_000_000:
                            seen.add(r)
                            found.append(p)
                if len(found) >= 60:
                    return found
        return found

    def step_models(self):
        s = Settings(self.path)
        launchers = s.launchers()
        files = self.model_files()
        own = [x for x in launchers if os.path.dirname(x['file'] or '') == os.path.join(self.state, 'models')]
        theirs = [x for x in launchers if x not in own]
        if launchers:
            self.say(f'  Launchers there are: {", ".join(x["name"] for x in launchers)}.')
        if files:
            self.say('  Model files found:')
            for i, p in enumerate(files, 1):
                self.say(f'    {i}. {p} ({size_words(os.path.getsize(p))})')
        a = self.answers.get('models')
        if a is None and self.mode == 'ask':
            choice = self.ask('models', 'Models: Enter keeps ' + ('the launchers there are' if launchers else 'none')
                              + '; numbers (with commas) start those files through PocketGod\'s gate; or a .gguf file\'s '
                              'path; or a Hugging Face link to a .gguf to fetch', '')
            a = 'keep' if not choice else choice
        a = a or 'keep'
        if a == 'keep':
            if launchers:
                return self.item('Models', 'ready', f'{count(len(launchers), "launcher")}, kept: '
                                 + ', '.join(x['name'] for x in launchers)
                                 + ('' if not theirs else ' (your own: PocketGod starts and stops them as a double-click '
                                    'and closing its window do)'))
            if files:
                return self.item('Models', 'you', f'{count(len(files), "model file")} here, none started through a gate yet',
                                 'run setup.cmd and choose them by number')
            return self.item('Models', 'you', 'none here', 'run setup.cmd and give a .gguf file or a Hugging Face link '
                             'to one')
        chosen, fetch = [], []
        picks = a if isinstance(a, list) else [x.strip() for x in str(a).split(',') if x.strip()]
        for x in picks:
            if isinstance(x, dict):
                x = x.get('url') or x.get('file') or ''
            if str(x).isdigit() and 1 <= int(x) <= len(files):
                chosen.append(files[int(x) - 1])
            elif str(x).lower().startswith('https://') or local(str(x)):
                fetch.append(str(x))
            elif os.path.isfile(full(x)) and not self.lim.off(x):
                chosen.append(full(x))
            else:
                self.say(f'  Not a model file here, nor a number above, nor a link: {x}')
        for url in fetch:
            got = self.fetch_model(url)
            if got:
                chosen.append(got)
        if not chosen:
            return self.item('Models', 'you' if fetch else 'failed', 'none chosen could be used',
                             self.need_yes('model') if fetch else 'give a model file that is there')
        self.models_chosen = chosen
        self.item('Models', 'ready', f'{len(chosen)} to start through PocketGod\'s gate: ' + '; '.join(chosen))

    def home(self, ask=True):
        """Where PocketGod puts the engines and models it fetches (asked once, the first time something is)."""
        s = self.setup_part()
        if s.get('home'):
            return full(s['home'])
        default = os.path.join(os.path.dirname(self.state.rstrip('\\/')), 'pocket-god-files') \
            if os.path.basename(self.state.rstrip('\\/')) != '.pocket-god' else os.path.join(os.path.expanduser('~'),
                                                                                              'PocketGod')
        if not ask:
            return default
        h = full(self.ask('home', 'Where PocketGod puts the engines and models it fetches (they can be large)', default))
        s['home'] = stored(h)
        return h

    def fetch_model(self, url):
        """A .gguf from a Hugging Face link (or any https link to one), fetched with your yes."""
        url = re.sub(r'^(https://huggingface\.co/[^/]+/[^/]+)/blob/', r'\1/resolve/', url.split('?')[0])
        name = os.path.basename(url)
        if not name.lower().endswith('.gguf'):
            self.say(f'  Not a link to a .gguf file: {url}')
            return None
        try:
            with fetch(url, method='HEAD', timeout=30) as r:
                size = int(r.headers.get('Content-Length') or 0)
        except OSError as e:
            self.say(f'  {url} could not be reached ({e}).')
            return None
        if not self.yes('model', f'Fetch {name} ({size_words(size)}) from {url.split("/")[2]}?'):
            self.say(f'  Not fetched: {name}.')
            return None
        dest = os.path.join(self.home(), 'models', name)
        if os.path.isfile(dest) and (not size or os.path.getsize(dest) == size):
            self.say(f'  Already here: {dest}')
            return dest
        return self.download(url, dest, size)

    def download(self, url, dest, size=0):
        """url fetched to dest (a .part beside it until whole; picked up where it stopped)."""
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        part = dest + '.part'
        have = os.path.getsize(part) if os.path.isfile(part) else 0
        headers = {'Range': f'bytes={have}-'} if have else {}
        try:
            with fetch(url, headers=headers, timeout=60) as r, open(part, 'ab' if have and r.status == 206 else 'wb') as f:
                if r.status != 206:
                    have = 0
                total = size or (have + int(r.headers.get('Content-Length') or 0))
                t = 0
                while True:
                    piece = r.read(1 << 20)
                    if not piece:
                        break
                    f.write(piece)
                    have += len(piece)
                    if time.time() - t > 2:
                        t = time.time()
                        self.out(f'    {size_words(have)} of {size_words(total)}')
        except OSError as e:
            if not (getattr(e, 'code', 0) == 416 and size and os.path.getsize(part) == size):
                self.say(f'  Stopped: {e}. Run the setup again to go on from where it stopped.')
                return None
        if size and os.path.getsize(part) != size:
            self.say(f'  {os.path.basename(dest)} came {size_words(os.path.getsize(part))}, not {size_words(size)}: '
                     'run the setup again to finish it.')
            return None
        os.replace(part, dest)
        self.say(f'  Fetched: {dest}')
        return dest

    # ---- 5. the engine

    def find_engine(self):
        s = self.setup_part()
        tries = [s.get('engine'), shutil.which('llama-server')]
        if WIN:
            tries += [os.path.expandvars(r'%LOCALAPPDATA%\Microsoft\WinGet\Links\llama-server.exe')]
            tries += sorted(glob.glob(os.path.expandvars(r'%LOCALAPPDATA%\Microsoft\WinGet\Packages\ggml.llamacpp*'
                                                         r'\llama-server.exe')))
        tries += sorted(glob.glob(os.path.join(self.home(ask=False), 'engines', 'llama.cpp', '*', '**', ENGINE),
                                  recursive=True), key=os.path.getmtime, reverse=True)
        for t in tries:
            if t and os.path.isfile(full(t)):
                return full(t)
        return None

    def gpu(self):
        """('cuda', '13') / ('cuda', '12') / ('vulkan', '') / ('cpu', ''): the build for this computer's graphics."""
        code, said = run(['nvidia-smi', '--query-gpu=name,driver_version', '--format=csv,noheader'], 20)
        if code == 0 and said:
            m = re.search(r',\s*(\d+)', said)
            driver = int(m.group(1)) if m else 0
            return ('cuda', '13' if driver >= 580 else '12', said.splitlines()[0].strip())
        if WIN:
            code, said = run(['powershell', '-NoProfile', '-Command',
                              '(Get-CimInstance Win32_VideoController).Name -join "; "'], 30)
            names = [x.strip() for x in said.split(';') if x.strip() and 'basic' not in x.lower()]
            if code == 0 and names:
                return ('vulkan', '', names[0])
        elif os.path.isdir('/dev/dri') and glob.glob('/dev/dri/renderD*'):
            return ('vulkan', '', 'a GPU (/dev/dri)')
        return ('cpu', '', 'no GPU found')

    def pick_assets(self, release, kind):
        """The release's files for this computer: (the engine's archive, the CUDA runtime's or None)."""
        system = 'win' if WIN else 'macos' if sys.platform == 'darwin' else 'ubuntu'
        arch = 'arm64' if platform.machine().lower() in ('arm64', 'aarch64') else 'x64'
        assets = {a['name']: a for a in release.get('assets') or []}
        want = []
        if kind[0] == 'cuda' and system == 'win':
            cudas = sorted({m.group(1) for n in assets for m in [re.match(
                r'^llama-b\d+-bin-win-cuda-(\d+\.\d+)-x64\.zip$', n)] if m and m.group(1).startswith(kind[1] + '.')},
                key=lambda v: [int(x) for x in v.split('.')], reverse=True)
            for v in cudas:
                want.append((rf'^llama-b\d+-bin-win-cuda-{re.escape(v)}-x64\.zip$',
                             rf'^cudart-llama-bin-win-cuda-{re.escape(v)}-x64\.zip$'))
        if kind[0] in ('cuda', 'vulkan') and system != 'macos':
            want.append((rf'^llama-b\d+-bin-{system}-vulkan-{arch}\.(zip|tar\.gz)$', None))
        want.append((rf'^llama-b\d+-bin-{system}-(cpu-)?{arch}\.(zip|tar\.gz)$', None))
        for main, extra in want:
            a = next((assets[n] for n in sorted(assets) if re.match(main, n)), None)
            b = next((assets[n] for n in sorted(assets) if extra and re.match(extra, n)), None) if extra else None
            if a and (b or not extra):
                return a, b
        return None, None

    def install_engine(self):
        kind = self.gpu()
        try:
            release = get_json(RELEASES, timeout=30)
        except (OSError, ValueError) as e:
            self.say(f'  The engine\'s releases could not be read ({e}).')
            return None
        a, b = self.pick_assets(release, kind)
        if not a:
            self.say(f'  No build of the engine for this computer in its release {release.get("tag_name")}.')
            return None
        size = a.get('size', 0) + (b.get('size', 0) if b else 0)
        what = a['name'] + (f' and {b["name"]}' if b else '')
        self.say(f'  For {kind[2]}: {what} ({size_words(size)}), llama.cpp\'s release {release.get("tag_name")}.')
        if not self.yes('engine', f'Fetch and install llama.cpp\'s model server ({size_words(size)})?'):
            return None
        tag = release.get('tag_name') or 'latest'
        folder = os.path.join(self.home(), 'engines', 'llama.cpp', f'{tag}-{kind[0]}{kind[1]}')
        for asset in [x for x in (a, b) if x]:
            got = self.download(asset['browser_download_url'], os.path.join(folder, '.fetched', asset['name']),
                                asset.get('size', 0))
            if not got:
                return None
            if got.endswith('.zip'):
                with zipfile.ZipFile(got) as z:
                    z.extractall(folder)
            else:
                with tarfile.open(got) as t:
                    t.extractall(folder, filter='data') if hasattr(tarfile, 'data_filter') else t.extractall(folder)
        found = sorted(glob.glob(os.path.join(folder, '**', ENGINE), recursive=True), key=len)
        if not found:
            self.say(f'  {ENGINE} is not in what was fetched ({folder}).')
            return None
        if not WIN:
            os.chmod(found[0], 0o755)
        return found[0]

    def step_engine(self):
        s = self.setup_part()
        if self.models_chosen is None:
            frm = (self.data.get('models') or {}).get('server_port', {}) if isinstance(self.data.get('models'), dict) \
                else {}
            folder = full(frm.get('from')) if isinstance(frm, dict) and frm.get('from') else ''
            names = sorted(n for n in self.lim.keep(folder, os.listdir(folder)) if os.path.isdir(os.path.join(folder, n))) \
                if folder and os.path.isdir(folder) and not self.lim.off(folder) else []
            own = self.find_engine()
            line = ('your launchers start their own' + (f' (in {folder}: {", ".join(names)})' if names else '')
                    + (f'; llama.cpp\'s model server is here too ({own})' if own else ''))
            return self.item('Engines', 'ready' if (names or own or Settings(self.path).launchers()) else 'skipped',
                             line if Settings(self.path).launchers() else 'none needed: no model chosen')
        eng = self.find_engine()
        if eng:
            state, what = 'ready', 'found'
        elif self.mode == 'check':
            return self.item('Engines', 'you', 'llama.cpp\'s model server is not here', 'run setup.cmd to install it')
        else:
            eng = self.install_engine()
            if not eng:
                return self.item('Engines', 'you' if self.mode != 'ask' else 'skipped',
                                 'llama.cpp\'s model server is not here', self.need_yes('engine'))
            state, what = 'done', 'installed'
        code, said = run([eng, '--version'], 60)
        version = next((x.strip() for x in said.splitlines() if 'version' in x.lower()), said.splitlines()[0]
                       if said else '')
        if code != 0:
            return self.item('Engines', 'failed', f'{eng} would not run ({version or code})',
                             'on Windows it may need the Visual C++ Redistributable (aka.ms/vs/17/release/vc_redist.x64.exe)')
        s['engine'] = stored(eng)
        self.engine_path = eng
        self.item('Engines', state, f'llama.cpp\'s model server, {what}: {eng}' + (f' ({version})' if version else ''))

    # ---- 6. the model gate

    def step_gate(self):
        m = self.data.get('models') if isinstance(self.data.get('models'), dict) else {}
        if self.models_chosen is None:
            launchers = Settings(self.path).launchers()
            if not launchers:
                return self.item('The model gate', 'skipped', 'no models yet')
            prefix = m.get('title_prefix') or ''
            status = m.get('status') or ''
            up = ''
            if status and m.get('port') and port_open(m['port']):
                try:
                    st = get_json(status, timeout=4)
                    field = ((m.get('state') or {}).get('field')) or 'model'
                    up = f'; running now: {st.get(field)}'
                except (OSError, ValueError):
                    up = '; it answers, its status page does not'
            only = all(x['file'] for x in launchers) and (not prefix or all(
                open(x['file'], encoding='utf-8', errors='replace').read(20000).lower().count(prefix.lower())
                for x in launchers))
            return self.item('The model gate', 'ready', f'yours: started by your launchers, at port {m.get("port")}'
                             + (f', its status {status}' if status else '') + up + '. '
                             + ('Models start only through it: each launcher\'s window is "' + prefix + '...".'
                                if only and prefix else 'PocketGod starts models only by your launchers.'))
        if not self.engine_path:
            return self.item('The model gate', 'you', 'no engine to start the models with', 'see Engines')
        folder = os.path.join(self.state, 'models')
        if self.mode == 'check':
            return self.item('The model gate', 'you', 'PocketGod\'s own gate would start the models chosen',
                             'run setup.cmd')
        os.makedirs(folder, exist_ok=True)
        names = []
        for p in self.models_chosen:
            name = re.sub(r'(?i)\.gguf$', '', os.path.basename(p))
            sl = slug(name)
            cfg = {'name': name, 'model': stored(p), 'engine': stored(self.engine_path), 'port': GATE_PORT,
                   'server_port': GATE_PORT + 1, 'context': 16384, 'args': [],
                   'log': stored(os.path.join(self.state, 'logs', 'gate', sl + '.log'))}
            with open(os.path.join(folder, sl + '.json'), 'w', encoding='utf-8', newline='\n') as f:
                json.dump(cfg, f, indent=2)
                f.write('\n')
            gate = os.path.join(HERE, 'gate.py')
            if WIN:
                text = ('@echo off\r\nrem model_' + sl + '.cmd: starts ' + name + ' through PocketGod\'s model gate (made '
                        'by its setup; run setup.cmd again to change it).\r\ntitle Model gate - ' + name + '\r\n"'
                        + sys.executable + '" "' + gate + '" "' + os.path.join(folder, sl + '.json')
                        + '"\r\nif errorlevel 1 pause\r\n')
                path = os.path.join(folder, f'model_{sl}.cmd')
            else:
                text = ('#!/bin/sh\n# model_' + sl + '.sh: starts ' + name + ' through PocketGod\'s model gate (made by '
                        'its setup; run it again to change it).\ntitle() { printf \'\\033]0;%s\\007\' "$*"; }\n'
                        'title Model gate - ' + name + '\n"' + sys.executable + '" "' + gate + '" "'
                        + os.path.join(folder, sl + '.json') + '"\n')
                path = os.path.join(folder, f'model_{sl}.sh')
            with open(path, 'w', encoding='utf-8', newline='') as f:
                f.write(text)
            names.append(name)
        self.data['models'] = {
            'find': stored(os.path.join(folder, 'model_*.cmd' if WIN else 'model_*.sh')), 'title_prefix': 'Model gate - ',
            'port': GATE_PORT, 'status': f'http://127.0.0.1:{GATE_PORT}/gate/status',
            'state': {'field': 'model', 'up': 'ready', 'starting': 'starting', 'failed': 'failed',
                      'stopping': 'stopping'},
            'busy': ['answering', 'waiting'],
            'server_port': {'field': 'port', 'from': stored(os.path.dirname(self.engine_path))},
            'loads_in': 'about a minute'}
        eps = self.data.get('endpoints') if isinstance(self.data.get('endpoints'), list) else []
        if not any(isinstance(e, dict) and str(e.get('url', '')).rstrip('/') == f'http://127.0.0.1:{GATE_PORT}'
                   for e in eps):
            eps.append({'name': 'Local model', 'url': f'http://127.0.0.1:{GATE_PORT}', 'kind': 'chat',
                        'allow': ['/v1/models', '/v1/chat/completions']})
        self.data['endpoints'] = eps
        self.item('The model gate', 'done', f'PocketGod\'s own, at port {GATE_PORT}: a launcher for each model in '
                  f'{folder} ({", ".join(names)}). Models start only through it: the phone\'s model sheet starts and '
                  'stops them.')

    # ---- 7. Python, agents, Tailscale and its Serve, the phone, the fence

    def step_python(self):
        v = sys.version_info
        self.item('Python', 'ready' if v >= (3, 10) else 'failed', f'{platform.python_version()} at {sys.executable}',
                  '' if v >= (3, 10) else 'PocketGod needs 3.10 or newer')

    def recipes(self):
        if self._recipes is None:
            self._recipes = self.read_recipes()
        return self._recipes

    def read_recipes(self):
        folders = [os.path.join(BUILD, 'recipes'), os.path.join(self.state, 'recipes')]
        extra = self.answers.get('recipes') or self.setup_part().get('recipes') or []
        folders += [full(x) for x in ([extra] if isinstance(extra, str) else extra)]
        if self.answers.get('recipes'):
            self.setup_part()['recipes'] = [stored(full(x)) for x in folders[2:]]
        out, seen = [], set()
        for d in folders:
            for p in sorted(glob.glob(os.path.join(d, '*.json'))):
                try:
                    r = json.load(open(p, encoding='utf-8-sig'))
                except (OSError, ValueError) as e:
                    self.say(f'  A recipe could not be read: {p} ({e})')
                    continue
                rid = slug(os.path.splitext(os.path.basename(p))[0])
                if isinstance(r, dict) and r.get('name') and rid not in seen:
                    seen.add(rid)
                    out.append(dict(r, id=rid, file=p))
        return out

    def found_by(self, patterns):
        for pat in patterns or []:
            if '<<' in pat:
                continue
            for p in sorted(glob.glob(full(pat))):
                if os.path.exists(p) and not self.lim.off(p):
                    return p
            if not any(c in pat for c in '/\\*?') and shutil.which(pat):
                return shutil.which(pat)
        return None

    def fill(self, obj, values):
        if isinstance(obj, str):
            for k, v in values.items():
                obj = obj.replace(f'<<{k}>>', str(v))
            return obj
        if isinstance(obj, list):
            return [self.fill(x, values) for x in obj]
        if isinstance(obj, dict):
            return {k: self.fill(v, values) for k, v in obj.items()}
        return obj

    def model_url(self):
        for e in self.data.get('endpoints') or []:
            if isinstance(e, dict) and e.get('kind', 'chat') == 'chat' and e.get('url'):
                return str(e['url']).rstrip('/')
        return f'http://127.0.0.1:{GATE_PORT}'

    def tells_folders(self, entry):
        return '<<folders>>' in json.dumps(entry.get('files') or {})

    def step_agents(self):
        f = self.fence()
        agents = [a for a in f.get('agents') or [] if isinstance(a, dict)]
        h = self.data.get('harness')
        self.item('PocketGod\'s own agent', 'ready' if isinstance(h, dict) else 'skipped',
                  'on: it reads the folder agents read, and writes only in the work folder' if isinstance(h, dict)
                  else 'off (its settings have no "harness")')
        tools = {r['id']: self.tool_recipe(r, self.found_by(r.get('find')))
                 for r in self.recipes() if r.get('kind') == 'tool'}
        for r in self.recipes():
            if r.get('kind') == 'tool':
                continue
            got = self.found_by(r.get('find'))
            entry = next((a for a in agents if a.get('name') == r['name'] or (got and a.get('start') and same(
                a['start'][0], got))), None)
            if not got and self.mode != 'check' and self.install_recipe(r):
                got = self.found_by(r.get('find'))
            if not got:
                self.item(r['name'], 'you' if self.mode != 'ask' else 'skipped', 'not on this computer',
                          self.need_yes(r['id']) if r.get('install') else 'its recipe has no way to install it')
                continue
            values = {'found': stored(got), 'found_dir': stored(os.path.dirname(got)),
                      'found_home': stored(os.path.dirname(os.path.dirname(got))), 'model_url': self.model_url()}
            values.update({f'tool:{k}': stored(v) for k, v in tools.items() if v})       # (<<tool:busybox>>: its path)
            brought, was_told = '', entry is not None and self.tells_folders(entry)
            if entry is None and r.get('fence'):
                if self.mode == 'check':
                    self.item(r['name'], 'you', f'found ({got}), not in the fence yet', 'run setup.cmd')
                    continue
                entry = self.entry_from(r, values)
                agents.append(entry)
                f['agents'] = agents
                added = ', added to the fence'
            else:
                added = ''
                if entry is not None and r.get('fence'):
                    brought = self.bring_up(entry, r, values)
            told = ''
            if entry is not None and not self.tells_folders(entry) and r.get('told_in'):
                files = entry.setdefault('files', {})
                spot = files.get(r['told_in'])
                if isinstance(spot, dict) and self.mode != 'check':
                    spot['append'] = (spot.get('append') or '') + '\n\n## Your folders\n\n<<folders>>\n'
                    told = f'; now told its folders at each start (in its {r["told_in"]})'
                elif self.mode == 'check':
                    told = '; not yet told its folders at each start (run setup.cmd)'
            elif entry is not None and self.tells_folders(entry):
                told = '; told its folders at each start'
                if not was_told and not added and r.get('told_in'):       # (its recipe's words brought them: 0.0.24)
                    told = f'; now told its folders at each start (in its {r["told_in"]})'
            behind = brought.startswith('; behind')
            self.item(r['name'], 'you' if behind else 'done' if (added or told.startswith('; now') or brought) else 'ready',
                      f'found: {got}' + (', in the fence' if entry is not None and not added else added) + told + brought
                      + ('' if entry is not None else ' (its recipe doesn\'t start it in the fence)'),
                      'run setup.cmd' if behind else '')
        for a in agents:
            if not any(r['name'] == a.get('name') for r in self.recipes()):
                ok = a.get('start') and os.path.isfile(full(a['start'][0]))
                self.item(a.get('name') or 'One of the agents', 'ready' if ok else 'failed',
                          'in the fence' + ('' if ok else f': its program is not there ({(a.get("start") or ["?"])[0]})')
                          + ('; told its folders at each start' if self.tells_folders(a) else
                             '; not told its folders (add <<folders>> to one of its files: docs/setup.md)'))

    def entry_from(self, r, values):
        """A new agent's entry in the fence's settings, from its recipe: the recipe's values filled in, its files
        without the recipe's own marks (refresh)."""
        entry = self.fill(r['fence'], values)
        for how in (entry.get('files') or {}).values():
            if isinstance(how, dict):
                how.pop('refresh', None)
        env = entry.get('env') or {}
        for k in [k for k, v in env.items() if '<<tool:' in str(v)]:         # (a tool its recipe names, not here)
            env.pop(k)
        return entry

    def bring_up(self, entry, r, values):
        """One agent already in the fence, brought up to its recipe: the files the recipe gives it that its entry
        lacks, added; those the recipe keeps current ("refresh": true), made the recipe's again, keeping what the setup
        added to one (its folders line); what PocketGod adds to the end of any other (its "append", such as SOUL.md's
        "Skills here"), the recipe's, its folders line kept (0.0.24; before, only a file's first setup gave it); what
        the phone may change of it (its "settings", agents.py), and the drive letters for its
        programs ("drives", fence.py), the recipe's. Finding only (--check): what is behind, said. Returns it for the
        report."""
        files = entry.setdefault('files', {})
        new, changed = [], []
        for rel, how in ((r.get('fence') or {}).get('files') or {}).items():
            if not isinstance(how, dict):
                continue
            want = {k: v for k, v in self.fill(how, values).items() if k != 'refresh'}
            have = files.get(rel)
            if have is None:
                new.append(rel)
                if self.mode != 'check':
                    files[rel] = want
            elif how.get('refresh') and isinstance(have, dict):
                merged = dict(want, **{k: v for k, v in have.items() if k == 'append' and k not in want})
                if merged != have:
                    changed.append(rel)
                    if self.mode != 'check':
                        files[rel] = merged
            elif isinstance(have, dict) and 'append' in want and have.get('append') != want['append']:
                # (what PocketGod adds to the end of one of its files: the recipe's, its folders line kept: 0.0.24)
                add = want['append']
                if '<<folders>>' in str(have.get('append') or '') and '<<folders>>' not in add:
                    add = add.rstrip('\n') + '\n\n## Your folders\n\n<<folders>>\n'
                if add != have.get('append'):
                    changed.append(rel)
                    if self.mode != 'check':
                        have['append'] = add
        sets = (r.get('fence') or {}).get('settings')
        if isinstance(sets, dict) and entry.get('settings') != sets:      # (what the phone may change: the recipe's)
            (changed if 'settings' in entry else new).append('its settings for the phone')
            if self.mode != 'check':
                entry['settings'] = json.loads(json.dumps(sets))
        drives = (r.get('fence') or {}).get('drives')
        if isinstance(drives, dict) and entry.get('drives') != self.fill(drives, values):   # (its drive letters: the
            (changed if 'drives' in entry else new).append('its drive letters')        # recipe's, 0.0.22)
            if self.mode != 'check':
                entry['drives'] = self.fill(drives, values)
        env = entry.get('env') if isinstance(entry.get('env'), dict) else {}
        for k, v in ((r.get('fence') or {}).get('env') or {}).items():
            v = self.fill(v, values)
            if k not in env and '<<tool:' not in str(v):                     # (a tool it names, once it is here)
                new.append(f'its {k}')
                if self.mode != 'check':
                    env[k] = v
                    entry['env'] = env
        if not (new or changed):
            return ''
        what = ', '.join(new + changed)
        if self.mode == 'check':
            return f'; behind its recipe: {what}'
        return f'; brought up to its recipe: {what}'

    def install_recipe(self, r):
        how = r.get('install') or {}
        if isinstance(how.get('download'), dict):
            return self.install_download(r, how['download'])
        argv = how.get('windows' if WIN else 'other')
        if not argv:
            return False
        needs = r.get('needs') or {}
        values = {'home': stored(os.path.join(self.home(ask=False), 'agents', r['id']))}
        if needs:
            n = self.found_by(needs.get('find'))
            if not n:
                self.say(f'  {r["name"]} needs {needs.get("name")}, which is not here.')
                return False
            values['needs'] = n
        argv = self.fill(argv, values)
        self.say(f'  {r["name"]}: {r.get("about") or ""}\n  It would run: {" ".join(argv)}')
        if not self.yes(r['id'], f'Install {r["name"]}?'):
            return False
        code, _ = run(argv, timeout=3600, show=True)
        if code != 0:
            self.say(f'  {r["name"]}\'s install ended with {code}.')
        return code == 0

    def install_download(self, r, d):
        """A recipe's one-file install ({"url": https, "sha256", "to", "readme"}): the file fetched with your yes, kept
        under the name the recipe gives only if its SHA-256 is the recipe's; else left beside it (.download), unused.
        A README.md beside it says what it is (its "readme", the address and the SHA-256)."""
        url, want, dest = str(d.get('url') or ''), str(d.get('sha256') or '').lower(), full(str(d.get('to') or ''))
        if not (url.startswith('https://') and re.fullmatch(r'[0-9a-f]{64}', want) and d.get('to')):
            self.say(f'  {r["name"]}: its recipe\'s download needs an https address, a SHA-256 and where it goes.')
            return False
        self.say(f'  {r["name"]}: {r.get("about") or ""}\n  It would fetch {url}\n  to {dest}, kept only if its '
                 f'SHA-256 is {want}.')
        if not self.yes(r['id'], f'Install {r["name"]}?'):
            return False
        got = self.download(url, dest + '.download')
        if not got:
            return False
        have = file_sha256(got)
        if have != want:
            self.say(f'  {r["name"]}: what came has SHA-256 {have}, not {want}: not used (left as {got}).')
            return False
        os.replace(got, dest)
        with open(os.path.join(os.path.dirname(dest), 'README.md'), 'w', encoding='utf-8', newline='\n') as f:
            f.write(f'# {r["name"]}\n\n{d.get("readme") or r.get("about") or ""}\n\n- From: {url}\n- SHA-256: {want} '
                    '(checked when PocketGod\'s setup fetched it)\n')
        self.say(f'  {r["name"]}: {dest} (its SHA-256 checked).')
        return True

    def checked(self, r):
        """A recipe's "check": a program it needs, asked (its "argv", <<needs>> in it), and the words its answer has
        when the thing is there (an extension a program lists, say)."""
        ck, needs = r.get('check') or {}, r.get('needs') or {}
        n = self.found_by(needs.get('find')) if needs else None
        if not ck.get('argv') or (needs and not n):
            return None
        code, said = run(self.fill(ck['argv'], {'needs': n or ''}), 120)
        if code == 0 and str(ck.get('has', '')).lower() in said.lower():
            return f'{n} ({ck.get("has")})'
        return None

    def tool_recipe(self, r, got):
        """A tool a recipe names: found (or installed, with your yes) and said. Returns its path, or None."""
        got = got or self.checked(r)
        if not got and self.mode != 'check' and self.install_recipe(r):
            got = self.found_by(r.get('find')) or self.checked(r)
        if got:
            want = str(((r.get('install') or {}).get('download') or {}).get('sha256') or '').lower()
            mark = ''
            if want and os.path.isfile(got):
                mark = ', the build its recipe names' if file_sha256(got) == want else \
                    ', not the build its recipe names (another SHA-256): it is used as it is'
            self.item(r['name'], 'ready', f'found: {got}{mark}' + (f'. {r["note"]}' if r.get('note') else ''))
        else:
            self.item(r['name'], 'you' if self.mode != 'ask' else 'skipped', 'not on this computer',
                      self.need_yes(r['id']) if r.get('install') else 'its recipe has no way to install it')
        return got

    def step_tailscale(self):
        t = discover.tailnet(PHONE_PORT)
        if not t['cli'] and WIN and self.mode != 'check' and shutil.which('winget'):
            if self.yes('tailscale', 'Tailscale is not here: install it (from Tailscale, with winget)?'):
                run(['winget', 'install', '-e', '--id', 'Tailscale.Tailscale', '--accept-package-agreements',
                     '--accept-source-agreements'], timeout=1800, show=True)
                t = discover.tailnet(PHONE_PORT)
        if not t['cli']:
            self.item('Tailscale', 'you', 'not on this computer',
                      'install it from tailscale.com/download and sign in, here and on your phone'
                      if not WIN or self.mode == 'check' else self.need_yes('tailscale'))
            return self.item('Tailscale Serve', 'skipped', 'needs Tailscale first')
        if not t['host'] and self.mode != 'check':
            if self.yes('tailscale-up', 'Tailscale is here but not signed in: sign in now (your browser opens)?'):
                run([t['cli'], 'up'], timeout=600, show=True)
                t = discover.tailnet(PHONE_PORT)
        if not t['host']:
            self.item('Tailscale', 'you', f'here ({t["cli"]}), not signed in',
                      'sign in (its icon by the clock), here and on your phone')
            return self.item('Tailscale Serve', 'skipped', 'needs Tailscale signed in first')
        self.host = t['host']
        self.item('Tailscale', 'ready', f'signed in: this computer is {t["host"]} on your tailnet ({t["cli"]})')
        if t['served']:
            return self.item('Tailscale Serve', 'ready', f'https://{t["host"]}/pocket-god reaches PocketGod (port '
                             f'{PHONE_PORT})')
        if self.mode != 'check' and self.yes('serve', f'Let Tailscale Serve hand https://{t["host"]}/pocket-god to '
                                                      f'PocketGod (port {PHONE_PORT}, your tailnet only)?'):
            argv = [t['cli'], 'serve', '--bg', f'--set-path={discover.PATH}', str(PHONE_PORT)]
            code, said = run(argv, 60)
            if code != 0 and WIN:
                self.say(f'  Tailscale said: {" ".join(said.split())[:300]}\n  Again, as administrator (Windows asks):')
                code, said = as_admin(argv)
            t = discover.tailnet(PHONE_PORT)
            if t['served']:
                return self.item('Tailscale Serve', 'done', f'https://{t["host"]}/pocket-god now reaches PocketGod')
            return self.item('Tailscale Serve', 'failed', f'Serve still doesn\'t hand {discover.PATH} to PocketGod',
                             f'Tailscale said: {" ".join(said.split())[:300] or code}; it may want HTTPS turned on for '
                             'your tailnet first (its admin console, DNS)')
        self.item('Tailscale Serve', 'you', f'doesn\'t hand {discover.PATH} to PocketGod yet', self.need_yes('serve'))

    def door(self):
        """PocketGod's window, if it is open here: (the phone key, its /status) or None."""
        if not port_open(PHONE_PORT):
            return None
        key = Keys(self.state).phone_key()
        try:
            return get_json(f'http://127.0.0.1:{PHONE_PORT}/status', {'X-PocketGod-Key': key}, timeout=8)
        except (OSError, ValueError):
            return {}

    def step_phone(self):
        keys = Keys(self.state)
        if self.mode == 'check':
            key = keys.phone_key()
        else:
            key = keys.ensure()
        host = getattr(self, 'host', None)
        address = f'https://{host}' if host else 'https://<this computer>.<your tailnet>.ts.net (once Tailscale is set up)'
        self.say('\n  On your phone: install PocketGod\'s app, open it, and give it:\n'
                 f'    the computer\'s address: {address}\n'
                 f'    your phone key:          {key or "(made at PocketGod\'s first start)"}\n'
                 '  (The key is shown here only: never in the report. PocketGod\'s window shows it at each start.)')
        self.key_shown = bool(key)
        if host and key and self.mode != 'check':        # (0.0.18: a pairing code, scanned with the phone's camera)
            art = '\n'.join(qr.console(qr.encode(f'pocketgod://pair?a={host}&c={keys.new_pair_code()}')))
            try:
                art.encode(sys.stdout.encoding or 'utf-8')
            except (UnicodeEncodeError, LookupError):
                art = ''                                 # (a window that can't draw it: the key, typed, still works)
            if art:
                self.say('\n  Or scan this with the phone\'s camera, with PocketGod open here: the app opens there, '
                         'connected. It works once, within 10 minutes (PocketGod\'s window shows a new one at each '
                         'start, and "pair" there makes another).\n' + art)
        running = port_open(PHONE_PORT)
        self.item('Pairing the phone', 'ready' if host and key else 'you',
                  f'the address is {address}; the phone key was shown on screen' + (' (made now)' if key and
                                                                                    keys.remade else '')
                  + ('; PocketGod is open now' if running else '; PocketGod is not open now: start it (play.cmd, or '
                     'your launcher) so the phone can reach it'))

    def step_fence(self):
        c = Settings(self.path).fence()
        if not c:
            return self.item('The fence', 'failed', 'its settings are not whole', '; '.join(Settings(self.path).problems))
        if not WIN and os.environ.get('POCKET_GOD_FENCE') != 'stand-in':
            return self.item('The fence', 'skipped', 'it needs Windows (its low trust and labels): agents here aren\'t '
                             'fenced', 'PocketGod\'s own agent still writes only in the work folder')
        status = self.door()
        if status is not None:
            return self.fence_by_door(status)
        if self.mode == 'check':
            return self.item('The fence', 'you', 'not proven now: PocketGod is not open',
                             'open PocketGod, or run setup.cmd: it proves the fence')
        import fence as fence_mod
        fence = self.fence_object()
        if not WIN:
            fence.prepare_folders(c)
            fence.c = c
            fence.hide(c)
            fence.lists(fence.remember(), c)
            fence.write_folders(c)
            return self.item('The fence', 'ready', 'the checks\' stand-in: labels and the names agents are told were '
                             'made; nothing is fenced away from Windows')
        fence.c = c
        try:
            fence.prepare(c)
        except fence_mod.NeedsAdmin as e:
            self.say(f'  The old fence\'s permission entry is still on {" and ".join(e.folders)}: only an administrator '
                     'can take it off.')
            if self.yes('fence-admin', 'Run PocketGod\'s script for that now, as administrator (Windows asks)?'):
                code, said = as_admin(['cmd.exe', '/c', e.script])
                try:
                    fence.prepare(c)
                except Exception as e2:  # noqa: BLE001
                    return self.item('The fence', 'failed', f'not ready: {e2}', f'the script ended with {code}')
            else:
                return self.item('The fence', 'you', f'needs an administrator once: {e.script}', self.need_yes('fence-admin'))
        except Exception as e:  # noqa: BLE001
            return self.item('The fence', 'failed', f'it could not be set up: {type(e).__name__}: {e}')
        self.fence_result(fence.st, c)

    def fence_by_door(self, status):
        """PocketGod is open: it proves the fence again by itself when its settings change; its result, read."""
        t0 = time.time()
        while True:
            f = (status or {}).get('fence') or {}
            if f.get('state') in ('proven', 'failed', 'off', 'unsupported', 'stand-in') and (
                    not self.fence_changed or f.get('at', 0) >= self.saved_at):
                break
            if time.time() - t0 > 180:
                break
            time.sleep(3)
            status = self.door() or {}
        if not f:
            return self.item('The fence', 'you', 'PocketGod is open, but its status could not be read',
                             'its window says how the fence is')
        self.fence_result(f, None, by_door=True)

    def fence_result(self, st, c, by_door=False):
        src = ' (as PocketGod, open now, proved it)' if by_door else ''
        if st.get('state') == 'proven':
            refused = sum(1 for t in st.get('tests') or [] if t.get('ok') and not str(t.get('what', '')).startswith(
                ('Read ', 'Write ')))
            hidden = sum(1 for t in st.get('tests') or [] if str(t.get('what', '')).startswith('Read ') and t.get('ok'))
            cmds = ', '.join(x['name'] for x in st.get('commands') or [] if x.get('ok')) or 'none'
            off = st.get('off_limits') or {}
            self.item('The fence', 'ready', f'proven{src}: {refused} tries to change things outside the work folder '
                      f'refused; {hidden} of PocketGod\'s own files unread from inside; commands that run inside: {cmds}'
                      + (f'; off limits: {off.get("named", 0)} named, {off.get("labelled", 0) + off.get("kept", 0)} '
                         'labelled' if isinstance(off, dict) and off.get('named') else ''),
                      '; '.join(st.get('limits') or []))
        else:
            self.item('The fence', 'failed', f'{st.get("state")}{src}: {st.get("why") or "no reason given"}',
                      'agents stay off until it holds')

    # ---- all of it

    def run_all(self):
        self.say(f'PocketGod\'s setup ({ {"ask": "it asks", "check": "finding only: nothing is changed",
                                           "answers": "answers from a file"}[self.mode]}).\n'
                 f'Its settings: {self.path}')
        steps = [('1', 'The folder agents read', [self.step_top]),
                 ('2', 'What agents never read, and which folders they see', [self.step_off_limits, self.step_see]),
                 ('3', 'The work folder', [self.step_work]),
                 ('4', 'Models', [self.step_models]),
                 ('5', 'The engine', [self.step_engine]),
                 ('6', 'The model gate', [self.step_gate]),
                 ('7', 'Python, agents, Tailscale, the phone, the fence', [self.step_python, self.step_agents,
                                                                          self.step_tailscale])]
        needed = {self.step_top: 'top', self.step_work: 'work'}
        stop = False
        for n, title, fns in steps:
            if title:
                self.heading(n, title)
            for fn in fns:
                self.one(fn)
                if fn in needed and not hasattr(self, needed[fn]):
                    stop = True
                    break
            if stop:
                self.say('\nStopped: the folders above are needed for the rest.')
                break
        if not stop:
            fence_now = json.dumps(self.data.get('fence'), sort_keys=True)
            self.saved = self.save()
            self.fence_changed = self.saved and fence_now != self.fence_was
            self.saved_at = time.time() - 1
            if self.saved:
                self.say(f'\nYour answers are kept in {self.path}.')
            for fn in (self.step_phone, self.step_fence):
                self.one(fn)
        self.write_report()
        return 0 if not any(i['state'] == 'failed' for i in self.items) else 1

    def one(self, fn):
        try:
            fn()
        except Exception as e:  # noqa: BLE001
            self.item(fn.__name__.replace('step_', '').replace('_', ' ').capitalize(), 'failed', f'{type(e).__name__}: {e}')

    def write_report(self):
        os.makedirs(self.state, exist_ok=True)
        lines = ['# PocketGod\'s setup on this computer', '',
                 f'{time.strftime("%Y-%m-%d %H:%M")}, PocketGod {self.version()}, '
                 + {'ask': 'answered here', 'check': 'finding only (nothing changed)',
                    'answers': 'answers from a file'}[self.mode] + '.', '',
                 '| What | How it is | What was found or done |', '| --- | --- | --- |']
        for i in self.items:
            what = (i['what'] + (f' ({i["why"]})' if i['why'] else '')).replace('|', '/').replace('\n', ' ')
            lines.append(f'| {i["item"]} | {i["state"]} | {what} |')
        lines += ['', 'No key is written here: the phone key is shown in the setup\'s window and in PocketGod\'s, at '
                  'each start.', '']
        text = '\n'.join(lines)
        path = os.path.join(self.state, 'setup-report.md')
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            f.write(text)
        with open(os.path.join(self.state, 'setup-report.json'), 'w', encoding='utf-8', newline='\n') as f:
            json.dump({'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'mode': self.mode, 'version': self.version(),
                       'items': self.items}, f, indent=1)
        failed = [i for i in self.items if i['state'] == 'failed']
        you = [i for i in self.items if i['state'] == 'needs you']
        self.say(f'\nDone: {len(self.items)} things looked at; {len(you)} need you, {len(failed)} failed. '
                 f'The report: {path}')

    @staticmethod
    def version():
        try:
            return json.load(open(os.path.join(BUILD, 'package.json'), encoding='utf-8')).get('version') or '?'
        except (OSError, ValueError):
            return '?'


def main(argv=None):
    p = argparse.ArgumentParser(description='PocketGod\'s setup on this computer (docs/setup.md).')
    p.add_argument('--check', action='store_true', help='find and report only: change nothing but the report')
    p.add_argument('--answers', help='the answers from a JSON file (docs/setup.md, "Answers in a file")')
    a = p.parse_args(argv)
    answers = {}
    if a.answers:
        try:
            answers = json.load(open(a.answers, encoding='utf-8-sig'))
        except (OSError, ValueError) as e:
            print(f'The answers could not be read: {a.answers} ({e})')
            return 2
    mode = 'check' if a.check else 'answers' if a.answers else 'ask'
    try:
        return Setup(mode, answers).run_all()
    except KeyboardInterrupt:
        print('\nStopped. Nothing after the last step shown was changed.')
        return 1


if __name__ == '__main__':
    sys.exit(main())
