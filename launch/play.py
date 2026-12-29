"""A plugin played on this computer, for agents (phone_app_play, 0.0.41; docs/apps.md, "Played on the computer first").

Agents in the fence have no browser, so they could only check a plugin's code, never see it. This opens the plugin's
page in the computer's own Chrome or Edge, with no window (POCKET_GOD_PLAY=window shows one), at a phone's size and
behind whatever else the computer does, with a stand-in for the phone
(play_phone.js: its files, its motion, its actions), plays it by touch as a person would, and gives back pictures, the
right way up, with what was measured in each: things cut off at an edge, things lying over one another, a screen all
one color, nothing changed since the last picture, errors.

A plugin keeps its plays beside its app folder (plays/<name>.json: {"like", "size", "steps", "answers", "excuse"}), so
each is written once and played again after every change: play "all" plays them one after another. The pictures of a
play also come as one sheet, each with its words over it, and each is held against the same one of the play before. A
play goes on by itself past the time its asker can wait; {"result": true} asks for it.

The page is walled in: each file it asks for is given to it here (Fetch), from the plugin's folder alone, links
followed and checked; everything else is refused, and the browser itself has no way out (a proxy that isn't there for
every address, this computer's own too; no names found; no WebRTC past the proxy). Its profile is new each time.

phone_app_install asks here first (played): the files must be the very ones last played. Standard library
only.
"""
import base64
import hashlib
import json
import mimetypes
import os
import queue
import shutil
import socket
import struct
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request

SIZES = {'iphone': (390, 752), 'android': (412, 780), 'small': (320, 540)}    # (the view a plugin gets, in points)
SCALE = 2
MOST_STEPS, MOST_LOOKS, MOST_SECONDS = 80, 24, 240
WAIT = 150                          # seconds its asker waits before it is told to ask again
SHEET = 6                           # pictures on one sheet
SKIP = {'node_modules', '__pycache__'}
HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.join(os.path.dirname(HERE), 'plugin-kit')
KIT_FILES = {'kit/pocketgod-kit.js', 'kit/pocketgod-kit.css'}
TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json':
         'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webp': 'image/webp'}
NEXT = """
Now look, before anything else. For each sheet (vision_analyze, its full path; a picture you doubt, alone), three
questions, one at a time:
1. "For each numbered picture, list everything that is wrong, odd, broken, floating, cut off, covered or unlike {like}."
   Say nothing of what should be there.
2. "For each numbered picture: is every single thing its caption names really in it? Name each that is not."
3. "Beside the best {like} you know, what makes this look plain, flat, empty or unfinished? The three biggest."
Every FAULT, every NOTE and every answer to 1 and 2 is a fault until you have changed the code and a new picture no
longer shows it. Data that looks right does not clear a picture that looks wrong. When 1 and 2 are clean, do the three
of 3, and look again. Tell the user to try it only when no FAULT is left and 1 and 2 have no answer; say what still
differs from {like}."""


def browser():
    """The computer's own Chrome or Edge (or POCKET_GOD_BROWSER), or ''."""
    tries = [os.environ.get('POCKET_GOD_BROWSER') or '']
    for base in ('ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'):
        root = os.environ.get(base)
        if root:
            tries.append(os.path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'))
    for base in ('ProgramFiles(x86)', 'ProgramFiles'):
        root = os.environ.get(base)
        if root:
            tries.append(os.path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    tries += [shutil.which(n) or '' for n in ('google-chrome', 'chromium', 'microsoft-edge')]
    return next((t for t in tries if t and os.path.isfile(t)), '')


def files_of(folder):
    """{relative path: full path} of the plugin's own files, as phone_app_install sends them (not data, logs, .x)."""
    out = {}
    for root, dirs, names in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d not in SKIP)
        for n in sorted(names):
            rel = os.path.relpath(os.path.join(root, n), folder).replace(os.sep, '/')
            if not n.startswith('.') and rel.split('/')[0] not in ('data', 'logs'):
                out[rel] = os.path.join(root, n)
        if len(out) > 500:
            raise ValueError('more than 500 files: leave out what the plugin does not need')
    return out


def stamp(files):
    """One word for the very bytes of these files (its kit left out: PocketGod's own is always used)."""
    h = hashlib.sha256()
    for rel in sorted(files):
        if rel in KIT_FILES:
            continue
        with open(files[rel], 'rb') as f:
            h.update(rel.encode() + b'\0' + hashlib.sha256(f.read()).digest())
    return h.hexdigest()


class Pipe:
    """The browser's DevTools, over its own WebSocket: ask(method, params, session) waits for its answer; events go to
    a queue each session's reader takes from."""

    def __init__(self, port, path):
        self.s = socket.create_connection(('127.0.0.1', port), 10)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f'GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                        f'Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n').encode())
        self.f = self.s.makefile('rb')
        if b'101' not in self.f.readline():
            raise OSError('the browser would not talk')
        while self.f.readline().strip():
            pass
        self.s.settimeout(None)
        self.n, self.lock, self.waits, self.events = 0, threading.Lock(), {}, queue.Queue()
        threading.Thread(target=self.read, daemon=True).start()

    def frame(self, data, op=1):
        size, mask = len(data), os.urandom(4)
        head = bytes([0x80 | op]) + (bytes([0x80 | size]) if size < 126 else bytes([0xFE]) + struct.pack('>H', size)
                                     if size < 65536 else bytes([0xFF]) + struct.pack('>Q', size))
        long = (mask * (size // 4 + 1))[:size]
        body = (int.from_bytes(data, 'big') ^ int.from_bytes(long, 'big')).to_bytes(size, 'big') if size else b''
        self.s.sendall(head + mask + body)

    def read(self):
        whole = b''
        try:
            while True:
                a, b = self.f.read(2)
                size = b & 127
                if size > 125:
                    size = struct.unpack('>H' if size == 126 else '>Q', self.f.read(2 if size == 126 else 8))[0]
                data = self.f.read(size)
                if a & 15 == 8:
                    break
                if a & 15 == 9:
                    with self.lock:
                        self.frame(data, 10)
                    continue
                whole += data
                if a & 128:
                    m, whole = json.loads(whole), b''
                    box = self.waits.pop(m.get('id'), None)
                    if box is not None:
                        box.put(m)
                    elif 'method' in m:
                        self.events.put(m)
        except (OSError, ValueError):
            pass
        for box in list(self.waits.values()):
            box.put({'error': {'message': 'the browser went away'}})
        self.events.put(None)

    def ask(self, method, params=None, session=None, wait=30):
        box = queue.Queue()
        with self.lock:
            self.n += 1
            n = self.n
            self.waits[n] = box
            m = {'id': n, 'method': method, 'params': params or {}}
            if session:
                m['sessionId'] = session
            self.frame(json.dumps(m).encode())
        if not wait:                                             # (its answer is let go by)
            self.waits.pop(n, None)
            return None
        try:
            a = box.get(timeout=wait)
        except queue.Empty:
            self.waits.pop(n, None)
            raise TimeoutError(f'the page did not answer in {wait} s (a loop that never ends?)') from None
        if 'error' in a:
            raise OSError(a['error'].get('message') or 'refused')
        return a.get('result') or {}


class Play:
    """One plugin, open: its page, its touches, its pictures."""

    def __init__(self, files, app_id, info, size, answers, out, hidden=False):
        self.files, self.size, self.out = files, size, out
        self.origin = f'https://{app_id}.app.pocketgod.invalid'
        self.clashed = set()
        self.turned, self.touches, self.said, self.missing = 'upright', {}, [], []
        self.pictures, self.box, self.acted = [], None, False
        self.before, self.sheets = {}, []                        # (the same play's last pictures; this one's sheets)
        self.home = tempfile.mkdtemp(prefix='pocketgod-play-')
        w, h = size
        args = [browser(), f'--user-data-dir={self.home}', '--remote-debugging-port=0', '--no-first-run',
                '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking',
                '--disable-component-update', '--disable-default-apps', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
                '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>',
                '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
                '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic',
                '--use-angle=swiftshader', '--enable-unsafe-swiftshader',        # (the graphics card is the model's)
                '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
                '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion,Translate',
                f'--window-size={w + 40},{h + 140}']
        if hidden:
            args.append('--headless=new')
        quiet = {'creationflags': 0x4000 | 0x08000000} if os.name == 'nt' else {}     # (below normal, no console)
        if os.name != 'nt' and hasattr(os, 'geteuid') and os.geteuid() == 0:
            args.append('--no-sandbox')
        self.proc = subprocess.Popen(args + ['about:blank'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                     stderr=subprocess.DEVNULL, **quiet)
        try:
            self.start(app_id, info, answers)
        except BaseException:
            self.close()
            raise

    def start(self, app_id, info, answers):
        where, end = os.path.join(self.home, 'DevToolsActivePort'), time.time() + 25
        while True:
            try:
                port, path = open(where).read().split('\n')[:2]
                break
            except (OSError, ValueError):
                if time.time() > end or self.proc.poll() is not None:
                    raise OSError('the browser did not start') from None
                time.sleep(0.1)
        self.p = Pipe(int(port), path)
        def tab(url='about:blank'):
            t = self.p.ask('Target.createTarget', {'url': url})['targetId']
            return self.p.ask('Target.attachToTarget', {'targetId': t, 'flatten': True})['sessionId']
        self.bench = tab()                                       # (where pictures are turned and measured)
        self.page = tab()
        self.p.ask('Emulation.setFocusEmulationEnabled', {'enabled': True}, self.bench)
        threading.Thread(target=self.hear, daemon=True).start()
        w, h = self.size
        for method, params in (
                ('Page.enable', {}), ('Runtime.enable', {}), ('Log.enable', {}),
                ('Fetch.enable', {'patterns': [{'urlPattern': '*'}]}),
                ('Emulation.setDeviceMetricsOverride', {'width': w, 'height': h, 'deviceScaleFactor': SCALE, 'mobile': True}),
                ('Emulation.setFocusEmulationEnabled', {'enabled': True}),
                ('Emulation.setTouchEmulationEnabled', {'enabled': True, 'maxTouchPoints': 5}),
                ('Page.addScriptToEvaluateOnNewDocument', {'source': f'window.__PLAY = {json.dumps({"app": info, "answers": answers, "size": self.size})};\n'
                 + open(os.path.join(HERE, 'play_phone.js'), encoding='utf-8').read() + '\n'
                 + open(os.path.join(os.path.dirname(HERE), 'src', 'app-bridge.js'), encoding='utf-8').read()})):
            self.p.ask(method, params, self.page)
        self.entry = f'{self.origin}/{urllib.parse.quote(info["entry"])}'
        self.p.ask('Page.navigate', {'url': self.entry}, self.page)
        time.sleep(1.5)

    def hear(self):
        while True:
            m = self.p.events.get()
            if m is None:
                return
            if m.get('sessionId') != self.page:
                continue
            p = m['params']
            try:
                if m['method'] == 'Fetch.requestPaused':
                    self.give(p)
                elif m['method'] == 'Runtime.exceptionThrown':
                    d = p['exceptionDetails']
                    e = (d.get('exception') or {}).get('description') or d.get('text') or ''
                    self.said.append('ERROR ' + e.replace(self.origin + '/', '')[:400])
                elif m['method'] == 'Runtime.consoleAPICalled' and p['type'] in ('error', 'warning', 'assert'):
                    text = ' '.join(str(a.get('value', a.get('description', ''))) for a in p['args'])
                    self.said.append(('ERROR ' if p['type'] != 'warning' else 'WARN ') + text[:400])
            except OSError:
                pass

    def give(self, p):
        """The page's own files, from the plugin's folder (the list made and checked before); all else refused."""
        url = urllib.parse.urlsplit(p['request']['url'])
        rel = urllib.parse.unquote(url.path).lstrip('/')
        mine = f'{url.scheme}://{url.netloc}' == self.origin
        full = self.files.get(rel) if mine else None
        if full is None:
            if rel != 'favicon.ico':
                self.missing.append(rel if mine else p['request']['url'][:120])
            self.p.ask('Fetch.failRequest', {'requestId': p['requestId'], 'errorReason':
                                            'AddressUnreachable' if mine else 'BlockedByClient'}, self.page)
            return
        kind = TYPES.get(os.path.splitext(rel)[1].lower()) or mimetypes.guess_type(rel)[0] or 'application/octet-stream'
        with open(full, 'rb') as f:
            body = base64.b64encode(f.read()).decode()
        self.p.ask('Fetch.fulfillRequest', {'requestId': p['requestId'], 'responseCode': 200, 'body': body,
                                            'responseHeaders': [{'name': 'Content-Type', 'value': kind},
                                                                {'name': 'Cache-Control', 'value': 'no-store'}]}, self.page)

    def js(self, code, session=None, wait=30):
        r = self.p.ask('Runtime.evaluate', {'expression': code, 'awaitPromise': True, 'returnByValue': True,
                                            'userGesture': True}, session or self.page, wait)
        if r.get('exceptionDetails'):
            d = r['exceptionDetails']
            raise ValueError(((d.get('exception') or {}).get('description') or d.get('text') or 'it failed')[:300])
        return r['result'].get('value')

    # ---- where: points as the pictures show them, the right way up

    def on_page(self, x, y):
        w, h = self.size
        if self.turned == 'right':                               # (its right edge down: the picture turned clockwise)
            return y, h - x
        if self.turned == 'left':
            return w - y, x
        return x, y

    def spot(self, t):
        """The point on the page a step names: {x, y} as in the picture, a number from the list, a selector, or words."""
        if isinstance(t, dict) and 'x' in t and 'y' in t:
            return self.on_page(float(t['x']), float(t['y']))
        r = self.js(f'window.__play.find({json.dumps(t)})')
        if not r:
            raise ValueError(f'nothing on the screen matches {json.dumps(t)}')
        if r.get('under'):
            self.notes.append(f'FAULT: {json.dumps(t)} cannot be touched: {r["under"]} lies over it. (A screen that is open? Close it first. If not, two things are in one place.)')
        return r['x'], r['y']

    def touch(self, kind, at=None, wait=30):
        self.p.ask('Input.dispatchTouchEvent', {'type': kind, 'timestamp': at or time.time(), 'touchPoints': [
            {'x': round(x, 1), 'y': round(y, 1), 'id': i} for i, (x, y) in self.touches.items()]}, self.page, wait)

    def down(self, i, at):
        self.touches[i] = at
        self.touch('touchStart')

    def up(self, i):
        if self.touches.pop(i, None) is not None:
            self.touch('touchEnd')

    def step(self, s):
        """One step done; what it did, in words."""
        ms = max(0, min(15000, int(s.get('ms') or 0)))
        if 'explore' in s:
            return self.explore(max(1, min(20, int(s['explore'] if s['explore'] is not True else 12))))
        if not {'look', 'wait', 'js'} & set(s):
            self.acted = True
        if 'look' in s:
            return self.look(str(s['look'] or ''))
        if 'tap' in s:
            # a finger is quick however slow the page is: both halves go at once, 70 ms apart by the touch's own clock
            now, self.touches[9] = time.time(), self.spot(s['tap'])
            self.touch('touchStart', now, 0)
            time.sleep(0.07)
            self.touches.pop(9, None)
            self.touch('touchEnd', now + 0.07)
            time.sleep(0.25)
            return 'tapped'
        if 'hold' in s:
            self.down(8, self.spot(s['hold']))
            time.sleep((ms or 800) / 1000)
            self.up(8)
            return f'held {ms or 800} ms'
        if 'press' in s:                                         # (kept down until its release: two thumbs at once)
            i = {'left': 1, 'right': 2}.get(s.get('thumb'), 1)
            self.up(i)
            self.down(i, self.spot(s['press']))
            return 'pressed, and kept down'
        if 'release' in s:
            for i in list(self.touches) if s['release'] in (True, 'all', '') else [{'left': 1, 'right': 2}.get(s['release'], 1)]:
                self.up(i)
            return 'let go'
        if 'drag' in s:
            x, y = self.spot(s['drag'])
            to = s.get('to') or {}
            if 'dx' in to or 'dy' in to:
                a, b = self.on_page(0, 0), self.on_page(float(to.get('dx') or 0), float(to.get('dy') or 0))
                end = (x + b[0] - a[0], y + b[1] - a[1])
            else:
                end = self.spot(to)
            self.down(7, (x, y))
            n = max(4, (ms or 400) // 30)
            for k in range(1, n + 1):
                self.touches[7] = (x + (end[0] - x) * k / n, y + (end[1] - y) * k / n)
                self.touch('touchMove')
                time.sleep((ms or 400) / 1000 / n)
            self.up(7)
            time.sleep(0.15)
            return 'dragged'
        if 'type' in s:
            x, y = self.spot(s.get('into'))
            self.down(9, (x, y))
            self.up(9)
            time.sleep(0.1)
            self.js('document.activeElement && document.activeElement.select && document.activeElement.select()')
            self.p.ask('Input.insertText', {'text': str(s['type'])}, self.page)
            return 'typed'
        if 'turn' in s:
            way = str(s['turn'])
            if way not in ('left', 'right', 'upright'):
                raise ValueError('turn: left, right or upright')
            self.turned = way
            self.js(f'window.__play.turn({json.dumps({"left": -1, "right": 1}.get(way, 0))})')
            time.sleep(1.2)
            return f'the phone turned: {way}'
        if 'wait' in s:
            time.sleep(max(0, min(20000, int(s['wait']))) / 1000)
            return 'waited'
        if 'call' in s or 'js' in s:
            v = self.js(f'window.__play.call({json.dumps(s["call"])}, {json.dumps(s.get("args") or {})})' if 'call' in s else str(s['js']))
            if s.get('is') is not None and v != s['is']:                       # (a number held, as a look holds a picture)
                raise ValueError(f'gave {json.dumps(v)[:300]}, not {json.dumps(s["is"])[:200]}')
            return 'gave ' + json.dumps(v)[:900]
        if s.get('reload'):
            self.p.ask('Page.reload', {}, self.page)
            time.sleep(2)
            self.js(f'window.__play.turn({json.dumps({"left": -1, "right": 1}.get(self.turned, 0))})')
            time.sleep(1.2)
            return 'closed and opened again (what it kept in data/ is still there)'
        raise ValueError('a step is one of look, tap, hold, press, release, drag, type, turn, wait, call, js, reload, explore')

    def explore(self, most):
        """Every control in sight pressed once, and what each opens the same way; a picture whenever the screen changed.
        Run before the page loads again: what a press leads to is played on from there."""
        done, n, before = set(), 0, self.js(SHAPE)
        while n < most and len(self.pictures) < MOST_LOOKS:
            now = self.js('(() => { const l = window.__play.layout(); return l.tap; })()')
            names = [t.split('] ', 1)[-1] for t in now]
            i = next((k for k, t in enumerate(names) if t not in done), None)
            if i is None:
                break
            done.add(names[i])
            n += 1
            try:
                self.step({'tap': i + 1})
            except ValueError as e:
                self.notes.append(f'FAULT: exploring, {names[i]}: {e}')
                continue
            time.sleep(0.4)
            after = self.js(SHAPE)
            if after != before:
                self.look('after ' + names[i])
            before = after
        return f'{n} control(s) pressed: ' + ', '.join(sorted(done))[:500]

    def sheet(self):
        """This play's pictures, SHEET at a time, on one picture each, numbered, what each should show over it."""
        for k in range(0, len(self.pictures), SHEET):
            part = self.pictures[k:k + SHEET]
            for j, (path, want) in enumerate(part):
                with open(path, 'rb') as f:
                    self.js(f'({ONE})({json.dumps(base64.b64encode(f.read()).decode())}, {json.dumps(f"{k + j + 1}. {want}")}, {j})', self.bench, 60)
            png = self.js(f'({ALL})({len(part)})', self.bench, 60)
            path = os.path.join(self.out, f'{self.stem}-sheet{k // SHEET + 1}.png')
            with open(path, 'wb') as f:
                f.write(base64.b64decode(png))
            self.sheets.append(path)

    # ---- a picture, and what can be measured in it

    def look(self, want):
        if len(self.pictures) >= MOST_LOOKS:
            return f'no more pictures: {MOST_LOOKS} at most in one play'
        layout = self.js('window.__play.layout()')
        raw = None
        for wait in (12, 30):                                    # (a page that stands still can keep the first waiting)
            try:
                self.p.ask('Page.bringToFront', {}, self.page)
                self.js('new Promise((go) => { document.documentElement.style.outline = "0 solid"; setTimeout(go, 60); })')
                raw = self.p.ask('Page.captureScreenshot', {'format': 'png'}, self.page, wait)['data']
                break
            except TimeoutError:
                pass
        if raw is None:
            raise TimeoutError('no picture could be taken of it (a loop that never ends?)')
        turn = {'right': 1, 'left': -1}.get(self.turned, 0)
        m = self.js(f'({BENCH})({json.dumps(raw)}, {turn}, {json.dumps(self.box)})', self.bench, 60)
        self.box = m['small']
        n = len(self.pictures) + 1
        path = os.path.join(self.out, f'{self.stem}-{n:02d}.png')
        with open(path, 'wb') as f:
            f.write(base64.b64decode(m['png']))
        self.pictures.append((path, want))
        acted, self.acted = self.acted, False
        lines = [f'picture {n}: {path}', f'    should show: {want or "(not said: say it in look)"}']
        for c in layout.get('clash') or []:
            if c not in self.clashed:
                self.clashed.add(c)
                self.notes.append(f'NOTE: .{c} is styled by the kit too, so yours gets both looks: a name of its own is safer.')
        for x in layout.get('below') or []:
            if ('below', x) not in self.clashed:
                self.clashed.add(('below', x))
                self.notes.append(f'NOTE in picture {n}: {x} is cut off or out of sight until its box is scrolled: does its panel fit this screen?')
        for x in layout['faults'][:8]:
            self.notes.append(f'FAULT in picture {n}: {x}')
        if m['one'] > 0.97:
            self.notes.append(f'FAULT in picture {n}: {round(m["one"] * 100)}% of it is one color: is anything drawn?')
        if n > 1 and m['changed'] is not None:
            lines.append(f'    changed since picture {n - 1}: {m["changed"]}%')
            if m['changed'] == 0 and acted:
                self.notes.append(f'FAULT in picture {n}: nothing changed since picture {n - 1}: the steps between did nothing.')
        old = self.before.get(want) if want else None
        if old and os.path.isfile(old):                          # (against the same look of this play's last run)
            with open(old, 'rb') as f:
                moved = self.js(f'({DIFF})({json.dumps(base64.b64encode(f.read()).decode())}, {json.dumps(m["png"])})', self.bench, 60)
            lines.append('    the same as in this play\'s last run: what you changed since does not show here' if moved == 0
                         else f'    {moved}% of it differs from this play\'s last run')
        if layout['tap']:
            lines.append('    can be touched: ' + '; '.join(layout['tap'][:24]))
        return '\n'.join(lines)

    def close(self):
        try:
            self.p.ask('Browser.close', wait=5)
        except Exception:                                        # noqa: BLE001
            pass
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        shutil.rmtree(self.home, ignore_errors=True)             # (its own profile, made for this play)


# What the screen is now, in words: a press that changes none of it opened nothing.
SHAPE = 'document.body.innerText.slice(0, 4000) + "|" + document.querySelectorAll("body *").length + "|" + document.body.className'
# In the bench tab: one picture kept for the sheet, its words over it; the sheet of them; how much of one differs from
# another, a pixel counted when it moved by more than a little.
LOAD = "const load = async (b) => { const i = new Image(); await new Promise((go) => { i.onload = i.onerror = go; i.src = 'data:image/png;base64,' + b; }); return i; };"
ONE = "async (b, words, k) => { " + LOAD + " (window.kept = window.kept || [])[k] = { i: await load(b), words }; }"
ALL = r"""(n) => {
  const l = window.kept.slice(0, n), wide = l.some((x) => x.i.width > x.i.height), cols = Math.min(n, wide ? 2 : 3);
  const w = wide ? 752 : 390, h = Math.max(...l.map((x) => Math.min(780, Math.round(x.i.height * Math.min(w / x.i.width, 780 / x.i.height))))) + 26;
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = cols * w; c.height = Math.ceil(n / cols) * h;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.font = '600 16px sans-serif';
  l.forEach((x, k) => { const X = (k % cols) * w, Y = Math.floor(k / cols) * h, s = Math.min(w / x.i.width, (h - 26) / x.i.height);
    g.drawImage(x.i, X, Y + 26, x.i.width * s, x.i.height * s); g.fillStyle = '#fff'; g.fillText(x.words, X + 6, Y + 18, w - 12); });
  return c.toDataURL('image/png').split(',')[1];
}"""
DIFF = "async (a, b) => { " + LOAD + r"""
  const [x, y] = [await load(a), await load(b)]; if (x.width !== y.width || x.height !== y.height) return 100;
  const get = (i) => { const c = document.createElement('canvas'); c.width = i.width / 4; c.height = i.height / 4; const g = c.getContext('2d'); g.drawImage(i, 0, 0, c.width, c.height); return g.getImageData(0, 0, c.width, c.height).data; };
  const p = get(x), q = get(y); let n = 0; for (let k = 0; k < p.length; k += 4) if (Math.abs(p[k] - q[k]) + Math.abs(p[k + 1] - q[k + 1]) + Math.abs(p[k + 2] - q[k + 2]) > 24) n++;
  return Math.round(n / (p.length / 4) * 1000) / 10;
}"""
# In the bench tab: a picture turned the right way up; how much of it is one color; how much changed since the last.
BENCH = r"""async (png, turn, last) => {
  const i = new Image(); await new Promise((go) => { i.onload = go; i.src = 'data:image/png;base64,' + png; });
  const c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = turn ? i.height : i.width; c.height = turn ? i.width : i.height;
  g.translate(c.width / 2, c.height / 2); g.rotate(turn * Math.PI / 2); g.drawImage(i, -i.width / 2, -i.height / 2);
  const s = document.createElement('canvas'); s.width = Math.round(c.width / 4); s.height = Math.round(c.height / 4);
  const t = s.getContext('2d'); t.drawImage(c, 0, 0, s.width, s.height);
  const d = t.getImageData(0, 0, s.width, s.height).data, seen = {}; let most = 0, n = 0, moved = 0;
  const small = [s.width];
  for (let k = 0; k < d.length; k += 4) {
    const v = (d[k] >> 3) << 10 | (d[k + 1] >> 3) << 5 | d[k + 2] >> 3;
    seen[v] = (seen[v] || 0) + 1; if (seen[v] > most) most = seen[v];
    small.push(v); n++;
  }
  const same = last && last.length === small.length && last[0] === small[0];
  if (same) for (let k = 1; k < small.length; k++) if (small[k] !== last[k]) moved++;
  return {png: c.toDataURL('image/png').split(',')[1], one: most / n, small,
          changed: last ? (same ? Math.round(moved / n * 10000) / 100 : 100) : null};
}"""


class Player:
    """phone_app_play for the door: one play at a time; which files were played last, so an install can ask."""

    def __init__(self, rules, folder, say=print):
        self.rules, self.say = rules, say                        # (rules(): (the work folder, limits) or None)
        self.memory = os.path.join(folder, 'played.json')
        self.lock = threading.Lock()
        self.job = self.answer = self.now = None                 # (the play going on, in a thread of its own)
        self.at, self.ended, self.wait = '', False, WAIT

    def kept(self):
        try:
            k = json.load(open(self.memory, encoding='utf-8'))
            return k if isinstance(k, dict) else {}
        except (OSError, ValueError):
            return {}

    def app(self, given):
        """(folder, its files), each checked: in the work folder, links followed, no path agents never read."""
        rules = self.rules()
        if not rules:
            raise PermissionError('there is no work folder in the settings')
        write, lim = rules
        def let_in(p):
            real = os.path.realpath(p)
            root = os.path.realpath(write)
            a, b = os.path.normcase(real), os.path.normcase(root)
            if not (a == b or a.startswith(b.rstrip(os.sep) + os.sep)):
                raise PermissionError(f'{p} is outside the work folder ({write}): a plugin is played from there')
            if lim.off(p) or lim.off(real):
                raise PermissionError('that is a place agents never read')
            return real
        raw = os.path.expanduser(str(given or '').strip().strip('"'))
        folder = let_in(raw if os.path.isabs(raw) else os.path.join(write, raw))
        if not os.path.isdir(folder):
            raise ValueError(f'no such folder: {folder} (from: the folder with its app.json)')
        files = {rel: let_in(full) for rel, full in files_of(folder).items()}
        if 'app.json' not in files:
            raise ValueError(f'{folder} has no app.json: from is the plugin\'s app folder')
        for rel in KIT_FILES:                                    # (PocketGod's own kit, as an install puts it)
            ours = os.path.join(KIT, rel.split('/')[1])
            if os.path.isfile(ours):
                files[rel] = ours
        return folder, files

    def played(self, given):
        """(ok, words): may these files be installed? Only the very files last played with no fault found."""
        try:
            folder, files = self.app(given)
        except PermissionError:
            return True, 'not in the work folder: not played here'
        except (OSError, ValueError) as e:
            return False, str(e)
        if not browser():
            return True, 'no Chrome or Edge on this computer: not played here'
        k = self.kept().get(os.path.normcase(folder)) or {}
        if not k or k.get('stamp') != stamp(files):
            return False, ('Not installed: ' + ('it was changed since it was last played.' if k else 'it was never played.')
                           + ' Play these very files first with phone_app_play, look at its sheets, fix what is wrong, then '
                             'install.')
        ran = k.get('plays') or {}
        left = [n for n in self.plays_of(folder) if n not in ran]
        if left:
            return False, f'Not installed: these files were not played with its kept play(s) {", ".join(left)}: play "all" first.'
        faults = [f'{n}: {x}' if n else x for n, r in ran.items() for x in r.get('faults') or []]
        if faults:
            return False, (f'Not installed: its last play found {len(faults)} fault(s): ' + ' | '.join(faults[:4])
                           + ' Fix them and play it again. If one is meant to be so, say why in excuse: '
                             '{"<its words>": "<why>"} in phone_app_play.')
        return True, 'played'

    @staticmethod
    def plays_of(folder):
        """{name: path} of the plays a plugin keeps: plays/<name>.json beside its app folder (or in the plugin's own)."""
        at = os.path.join(os.path.dirname(folder) if os.path.basename(folder) == 'app' else folder, 'plays')
        try:
            return {n[:-5]: os.path.join(at, n) for n in sorted(os.listdir(at)) if n.endswith('.json')}
        except OSError:
            return {}

    def play(self, args):
        """(ok, words) of phone_app_play: done here when it is quick, else told to ask again while it goes on."""
        if args.get('played'):
            return self.played(args.get('from'))
        if not browser():
            return False, 'There is no Chrome or Edge on this computer to play it in.'
        if not args.get('result'):
            if self.job and self.job.is_alive():
                return False, 'A play is still going on: ask for it with {"result": true}, or try again when it is done.'
            try:
                todo = self.todo(args)
            except PermissionError as e:
                return False, f'Refused: {e}'
            except (OSError, ValueError) as e:
                return False, f'Not played: {e}'
            self.answer = None

            def go():
                said = []
                try:
                    for k, (name, a) in enumerate(todo):
                        self.at = f'{k} of {len(todo)} play(s) done'
                        if self.ended:
                            break
                        ok, text = self.once(a, name)
                        said.append((ok, (f'== {name}\n' if name else '') + text))
                except Exception as e:                           # noqa: BLE001 (its asker always gets an answer)
                    said.append((False, f'Not played: {type(e).__name__}: {e}'))
                like = str(todo[0][1].get('like') or 'what was wanted')[:120]
                ok = all(o for o, _ in said)
                bad = sum(t.count('\nFAULT') for _, t in said)
                text = '\n\n'.join(t for _, t in said)
                if len(todo) > 1:
                    text = f'{len(said)} plays, {bad} fault(s) measured in all.\n\n' + text
                self.answer = (ok, text + ('\n' + NEXT.replace('{like}', like) if ok else ''))
            self.job = threading.Thread(target=go, daemon=True)
            self.job.start()
        elif not self.job:
            return False, 'Nothing was played yet.'
        self.job.join(self.wait)
        if self.job.is_alive():
            return True, (f'Still playing, by itself ({self.at}). Do something else that does not change its files, then ask '
                          'with {"result": true}.')
        return self.answer or (False, 'It was stopped.')

    def end(self):
        """PocketGod closes: the browser of a play still going on closes with it."""
        self.ended = True
        if self.now:
            try:
                self.now.proc.kill()
            except OSError:
                pass

    def todo(self, args):
        """[(name, its arguments)]: the kept plays asked for, or the steps given (kept under save's name first)."""
        if not args.get('from'):
            raise ValueError('from is missing: the folder with the plugin\'s app.json')
        folder, _ = self.app(args.get('from'))
        kept, name = self.plays_of(folder), str(args.get('play') or '').strip()
        steps = args.get('steps')
        if isinstance(steps, str):
            steps = json.loads(steps)
        if name and not steps:
            names = list(kept) if name == 'all' else [name]
            if not names or any(n not in kept for n in names):
                raise ValueError(f'it keeps no play {name}: ' + (', '.join(kept) or 'none') + '. Give steps with play, its name, to keep one')
            out = []
            for n in names:
                with open(kept[n], encoding='utf-8-sig') as f:
                    a = json.load(f)
                if not isinstance(a, dict):
                    a = {'steps': a}
                out.append((n, {**a, 'from': args.get('from')}))
            return out
        if name:                                                 # (steps under a name: kept, then played)
            if name == 'all' or not all(c.isalnum() or c in '-_' for c in name):
                raise ValueError('play, a name to keep it under: letters, digits, - and _')
            self.check(steps)
            at = os.path.join(os.path.dirname(folder) if os.path.basename(folder) == 'app' else folder, 'plays')
            write, lim = self.rules()
            real, root = os.path.normcase(os.path.realpath(at)), os.path.normcase(os.path.realpath(write))
            if not real.startswith(root.rstrip(os.sep) + os.sep) or lim.off(at):
                raise PermissionError('its plays folder leads out of the work folder')
            os.makedirs(at, exist_ok=True)
            to = os.path.join(at, name + '.json')
            if os.path.islink(to):
                raise PermissionError('that play is a link')
            with open(to, 'w', encoding='utf-8', newline='\n') as f:
                f.write('{\n' + ''.join(f' {json.dumps(k)}: {json.dumps(args[k], ensure_ascii=False)},\n' for k in ('like', 'size', 'answers', 'excuse') if args.get(k))
                        + ' "steps": [\n  ' + ',\n  '.join(json.dumps(x, ensure_ascii=False) for x in steps) + '\n ]\n}\n')
        return [(name, {**args, 'steps': steps})]

    @staticmethod
    def check(steps):
        if not isinstance(steps, list) or not steps or not all(isinstance(s, dict) for s in steps):
            raise ValueError('give play, "all" or a kept play\'s name, or steps: a list, each one step, with a look after each thing to see')
        if not any('look' in s or 'explore' in s for s in steps):
            raise ValueError('no step looks: add {"look": "<what should be on the screen>"} after each thing to see')

    def once(self, args, name=''):
        """One play, from its start to its end: (ok, words)."""
        steps = args.get('steps')
        try:
            self.check(steps)
            folder, files = self.app(args.get('from'))
            info = json.load(open(files['app.json'], encoding='utf-8-sig'))
            mark = stamp(files)
        except PermissionError as e:
            return False, f'Refused: {e}'
        except (OSError, ValueError) as e:
            return False, f'Not played: {e}'
        ident = ''.join(c if c.isalnum() else '-' for c in os.path.basename(folder if os.path.basename(folder) != 'app'
                                                                            else os.path.dirname(folder)).lower()).strip('-')
        info = {'id': ident, 'name': str(info.get('name') or ident), 'version': str(info.get('version') or ''),
                'entry': str(info.get('entry') or 'index.html')}
        size = SIZES.get(str(args.get('size') or 'iphone'))
        if not size:
            return False, 'size: ' + ', '.join(SIZES)
        write, _ = self.rules()
        out = os.path.join(write, 'attachments', time.strftime('%Y-%m-%d'))
        if not self.lock.acquire(timeout=5):
            return False, 'Another plugin is being played now: try again when it is done.'
        play, did, begun = None, [], time.time()
        try:
            os.makedirs(out, exist_ok=True)
            self.say(f'Playing {info["name"]} {info["version"]} on this computer{(": " + name) if name else ""}.')
            play = Play(files, ident, info, size, args.get('answers') if isinstance(args.get('answers'), dict) else {}, out,
                        hidden=os.environ.get('POCKET_GOD_PLAY') != 'window')
            self.now = play
            last = (self.kept().get(os.path.normcase(folder)) or {}).get('pictures') or {}
            play.before = last.get(name) or {}
            play.stem, play.notes = f'{ident}-play-{time.strftime("%H%M%S")}' + (f'-{name}' if name else ''), []
            for i, s in enumerate(steps[:MOST_STEPS], 1):
                if time.time() - begun > MOST_SECONDS:
                    play.notes.append(f'FAULT: stopped at step {i}: {MOST_SECONDS} s in one play at most. Play the rest apart.')
                    break
                words = json.dumps(s, ensure_ascii=False)
                try:
                    did.append(f'{i}. {words if "look" not in s else "look"}: {play.step(s)}')
                except (ValueError, OSError, TimeoutError, TypeError) as e:
                    play.notes.append(f'FAULT at step {i}, {words[:120]}: {e}')
                    did.append(f'{i}. {words[:200]}: FAILED: {e}')
            if len(steps) > MOST_STEPS:
                play.notes.append(f'FAULT: only the first {MOST_STEPS} steps were done.')
            for x in dict.fromkeys(play.said):
                if x.startswith('ERROR'):
                    play.notes.append('FAULT: its page said ' + x)
            play.sheet()
            for x in dict.fromkeys(play.missing):
                play.notes.append(f'FAULT: it asked for {x}, which is '
                                  + ('not in its folder' if '://' not in x else 'outside: a plugin asks through pocketgod.fetch'))
        except (OSError, TimeoutError, ValueError) as e:
            return False, f'Not played: {e}'
        finally:
            self.now = None
            if play:
                play.close()
            self.lock.release()
        excuse = args.get('excuse') if isinstance(args.get('excuse'), dict) else {}
        faults, excused = [], []
        for x in dict.fromkeys(play.notes):
            why = next((w for k, w in excuse.items() if len(str(k)) > 7 and str(k) in x.split(': ', 1)[-1] and len(str(w)) > 9), None)
            (excused if why or x.startswith('NOTE') else faults).append(f'{x} (meant to be so: {why})' if why else x)
        k = self.kept()
        was = k.get(os.path.normcase(folder)) or {}
        ran = (was.get('plays') or {}) if was.get('stamp') == mark else {}      # (one set of files, every play of it)
        if name:
            ran.pop('', None)                                    # (a try by hand gives way to a kept play)
        ran[name] = {'faults': faults}
        shown = was.get('pictures') or {}
        shown[name] = {w: p for p, w in play.pictures if w}
        k[os.path.normcase(folder)] = {'stamp': mark, 'version': info['version'], 'at': time.strftime('%Y-%m-%d %H:%M'),
                                       'plays': ran, 'pictures': shown}
        with open(self.memory, 'w', encoding='utf-8') as f:
            json.dump(k, f, indent=1)
        text = [f'{info["name"]} {info["version"]} played on the computer: {len(play.pictures)} picture(s), '
                f'{len(faults)} fault(s) measured. Points are as in the pictures, which are {SCALE} pixels a point. Its '
                'speed here is not the phone\'s.', *(f'sheet: {p}' for p in play.sheets), *did, '']
        text += faults or ['No fault measured. That does not mean it looks right: only the pictures say that.']
        text += excused
        text += [x for x in dict.fromkeys(play.said) if x.startswith('WARN')][:6]
        return True, '\n'.join(text)
