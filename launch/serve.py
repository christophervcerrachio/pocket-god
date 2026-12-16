"""PocketGod on a computer: play.cmd runs it, in a window that stays open while the phone needs it. It is the
phone's way to this computer over Tailscale, and nothing else (no page here, no browser tab: the app carries the page):

  1. The phone's way in, on http://127.0.0.1:8095: Tailscale Serve hands it to one's own devices as
     https://<computer>.<tailnet>.ts.net/pocket-god (tailscale serve --bg --set-path=/pocket-god 8095), the path taken
     off. Every request carries the phone's key (X-PocketGod-Key); a missing or wrong one is turned away.
  2. Behind that door, as its settings say (settings.py, pocket-god.json):
       /e/<id>/...        an endpoint on this computer (a model's or agent's server): passed on with its own key
                          added, only the paths it allows; answers come back as they come (a stream of events).
       /models...         the launchers: which runs, start, switch, stop (models.py).
       /skills            the skills in the skills folder (each SKILL.md's name and description).
       /media?path=...    a picture an answer named (MEDIA:<path>): only a picture, and only from the pictures folders.
       /files...          (0.0.17) what the phone sends with a message, any kind and size, in pieces, into the work
                          folder's attachments (uploads.py), where agents can open it.
       /e/harness/...     PocketGod's own agent (harness.py): its chats and runs, the loop run here.
       /e/<agent>/...     each agent PocketGod started in its fence (fence.py), through its relay.
       /status            PocketGod's version, each endpoint (its kind, runs or chat; whether it answers; whether it
                          is fenced), and the fence (whether it holds, what its proof found).
       /phone/next, /phone/answer   the phone takes the agents' requests for its files, and answers (phone.py).
       /phone-tools/call  (the agents' key, not the phone's) agents in the fence ask for the phone's files.
       /ping              (no key needed) PocketGod's version, and whether the key sent is right.
     With a fence that is required (the default), any agent outside it (an endpoint of the runs kind) is turned
     away (403 not_fenced): the phone uses only fenced agents.
  3. The window: the phone's key at each start (type it in the app's Settings; keys.py), this computer's address on
     the tailnet, whether Tailscale Serve hands /pocket-god to PocketGod (the command that makes it so, when it
     doesn't), the fence, and what the phone asks for.

Its folder (its keys in keys\\, pocket-god.json; labelled so the fence can't read anything in it): POCKET_GOD_STATE
when set; else runtime\\state\\pocket-god in the nearest folder above it that has a runtime\\state folder (a workspace
that keeps its tools' state there); else ~/.pocket-god. In the window: "new key" makes a new phone key; "keys" shows
the keys made for endpoints again; "find" looks for model servers on this computer and adds those found to the
settings (discover.py: done by itself at the first start, when the settings are made); "reload" reads the settings
again (they are also read again when they change); "fence" sets the fence up again (after an administrator did by hand
what its fence-admin.cmd does, say); "fence list" lets the fence list the folders it found another app's sandbox entry
on, and "fence unlist" takes that back (fence.py, Fence.let_list). At each start the window also says this computer's
address on the tailnet, and whether Tailscale Serve hands /pocket-god to PocketGod (the command that makes it so, when
it doesn't). Closing the window stops it. Python's standard library only.

    py launch\\serve.py            (play.cmd runs it)

Settings for a test: POCKET_GOD_STATE, POCKET_GOD_PHONE_PORT.
"""

import sys

sys.dont_write_bytecode = True               # (a build folder is never changed, not even by a __pycache__)

import http.client                                                                   # noqa: E402
import http.server                                                                   # noqa: E402
import json                                                                          # noqa: E402
import os                                                                            # noqa: E402
import re                                                                            # noqa: E402
import secrets                                                                       # noqa: E402
import threading                                                                     # noqa: E402
import time                                                                          # noqa: E402
import urllib.parse                                                                  # noqa: E402
import urllib.request                                                                # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from keys import Keys                                                                # noqa: E402
from models import Models                                                            # noqa: E402
from settings import Settings                                                        # noqa: E402
from harness import Harness                                                          # noqa: E402
from fence import Agent, Fence, FENCED                                               # noqa: E402
from phone import Phone                                                              # noqa: E402
from uploads import Uploads                                                          # noqa: E402
import discover                                                                      # noqa: E402
import limits                                                                        # noqa: E402

BUILD = os.path.dirname(HERE)
PHONE_PORT = int(os.environ.get('POCKET_GOD_PHONE_PORT') or 8095)
MAX_BODY = 64_000_000                         # (a message with its photos at 1600 px; files come by /files)
PICTURES = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
            '.webp': 'image/webp'}
MAX_PICTURE = 25_000_000
# What is passed on as it comes, never held: a request's own headers that say how this hop is carried are not.
HOP = {'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding',
       'upgrade', 'host', 'content-length'}
def where():
    """PocketGod's own folder on this computer (its keys and settings)."""
    if os.environ.get('POCKET_GOD_STATE'):
        return os.environ['POCKET_GOD_STATE']
    d = HERE
    for _ in range(10):
        up = os.path.dirname(d)
        if up == d:
            break
        d = up
        if os.path.isdir(os.path.join(d, 'runtime', 'state')):
            return os.path.join(d, 'runtime', 'state', 'pocket-god')
    return os.path.join(os.path.expanduser('~'), '.pocket-god')


def version():
    try:
        return json.load(open(os.path.join(BUILD, 'package.json'), encoding='utf-8')).get('version') or '?'
    except (OSError, ValueError):
        return '?'


def say(text):
    print(time.strftime('%H:%M ') + text, flush=True)


class Desk:
    """What the phone's door leads to, shared by both ports."""

    def __init__(self):
        self.version = version()
        self.folder = where()
        self.settings = Settings(os.path.join(self.folder, 'pocket-god.json'))
        self.made_settings = self.settings.ensure()
        self.found = None
        if self.made_settings:
            # A first start: the model servers this computer already runs, put in the new settings.
            self.found = discover.find(skip_ports=self.own_ports())
            self.found['added'] = discover.add(self.settings.path, self.found['models'])
        self.settings.fresh()
        self.keys = Keys(self.folder)
        self.shown_key = self.keys.ensure()
        self.models = Models(self.settings, say=say)
        self.states = {}                     # endpoint id -> {'state': ready|key|off, 'kind': runs|chat|None}
        self.skills_cache = (0, '', [])
        self.turned_away = 0
        self.told = set()
        self.phone = Phone()
        self.tools_key = secrets.token_hex(24)          # (for the agents' phone tools; made at each start, kept here)
        self.fence = Fence(self.settings, self.folder, say, ports=self.fence_ports)
        self.agents = {}                     # fenced agent id -> fence.Agent
        self.agents_lock = threading.Lock()
        self.harness = Harness(self, say)
        self.uploads = Uploads(self.work_folder, say)

    def work_folder(self):
        """Where agents work: the fence's work folder, else PocketGod's own agent's, else ~/pocket-god-work."""
        f = self.settings.fence() or {}
        h = self.settings.harness() or {}
        return f.get('write') or h.get('write') or os.path.join(os.path.expanduser('~'), 'pocket-god-work')

    def own_ports(self):
        """The ports PocketGod itself, and what its settings already name, take: never looked at as found."""
        ports = {PHONE_PORT}
        for e in self.settings.endpoints() if os.path.exists(self.settings.path) else []:
            port = urllib.parse.urlsplit(e['url']).port
            if port:
                ports.add(port)
        if isinstance(self.settings.models().get('port'), int):
            ports.add(self.settings.models()['port'])
        return ports

    def tell_found(self, found):
        """What a look found, in the window."""
        added = found.get('added') or []
        for m in found['models']:
            kept = ' (added to the settings)' if m['name'] in added else ' (already in the settings)'
            more = f', and {len(m["models"]) - 1} more' if len(m['models']) > 1 else ''
            say(f'Found a model server: {m["url"]}, serving {", ".join(m["models"][:1]) or "models"}{more}{kept}')
        for a in found['agents']:
            say(f'Found a server for agents: {a["url"]}{" (it asks for a key)" if a["key"] else ""}. The phone uses '
                'agents inside the fence, which PocketGod starts itself: docs/fence.md says how.')
        if not found['models'] and not found['agents']:
            say('Nothing new answers on the usual ports here (what the settings name already is left out). Start your '
                'model server, then type "find"; or add it to the settings by hand (README.md, "PocketGod on your '
                'computer").')

    # ---- the fence and the agents in it

    def fence_ports(self):
        """The ports agents in the fence need to reach on this computer: PocketGod's door (the phone's files), and
        the models' own server."""
        out = [("PocketGod's door", PHONE_PORT)]
        port = self.settings.models().get('port')
        if isinstance(port, int):
            out.append(('your model', port))
        return out

    def agent_values(self, c, spec):
        slash = lambda p: str(p).replace('\\', '/')             # noqa: E731  (forward slashes: in YAML and JSON alike)
        return {'key': self.keys.made('fenced-' + spec['id']), 'write': slash(c['write']),
                'skills': slash(self.settings.skills()), 'python': slash(sys.executable), 'fenced': slash(FENCED),
                'door': f'http://127.0.0.1:{PHONE_PORT}', 'tools_key': self.tools_key}

    def keep_agents(self):
        """Start the fence's agents once it holds; again when one failed (each 2 minutes at most) or its settings
        changed; stop those no longer in the settings, or all of them when the fence doesn't hold."""
        c = self.fence.ensure()
        with self.agents_lock:
            want = {a['id']: a for a in (c['agents'] if c else [])}
            for ident in list(self.agents):
                a = self.agents[ident]
                if ident not in want or a.spec != want[ident]:
                    a.stop()
                    del self.agents[ident]
            for ident, spec in want.items():
                a = self.agents.get(ident)
                if a is None:
                    a = self.agents[ident] = Agent(self.fence, spec, self.agent_values(c, spec), say)
                    a.start()
                elif a.state == 'failed' and time.time() - a.started_at > 120:
                    a.stop()
                    a.start()

    # ---- endpoints

    def endpoint(self, ident):
        return next((e for e in self.settings.endpoints() if e['id'] == ident), None)

    def ask_endpoint(self, e, path, timeout=5):
        """(http status or 0, its JSON or None) of a GET to endpoint e, with its key."""
        u = urllib.parse.urlsplit(e['url'])
        cls = http.client.HTTPSConnection if u.scheme == 'https' else http.client.HTTPConnection
        headers = {'Accept': 'application/json'}
        key = self.keys.for_endpoint(e)
        if key:
            headers['Authorization'] = f'Bearer {key}'
        try:
            c = cls(u.hostname, u.port, timeout=timeout)
            c.request('GET', (u.path.rstrip('/') or '') + path, headers=headers)
            r = c.getresponse()
            body = r.read(200_000)
            c.close()
        except OSError:
            return 0, None
        try:
            return r.status, json.loads(body.decode('utf-8', 'replace'))
        except ValueError:
            return r.status, None

    def allowed(self, e, path):
        return not e['allow'] or any(path == a.rstrip('/') or path.startswith(a.rstrip('/') + '/') for a in e['allow'])

    def check(self, e):
        """{'state', 'kind'}: what endpoint e is (runs: chats and runs; chat: OpenAI-compatible chat completions) and
        whether it answers with its key."""
        kind, state = e['kind'], 'off'
        for k, path in (('runs', '/api/sessions?limit=1'), ('chat', '/v1/models')):
            if (kind and kind != k) or not self.allowed(e, path.split('?')[0]):
                continue
            status, data = self.ask_endpoint(e, path)
            if status in (401, 403):
                state = 'key'
                break
            if status == 200 and isinstance(data, dict) and isinstance(data.get('data'), list):
                kind, state = k, 'ready'
                break
            if status:
                state = 'odd'
        if state == 'off' and self.on_models_port(e):
            state = 'nomodel'
        return {'state': state, 'kind': kind}

    def on_models_port(self, e):
        """Whether endpoint e is the models' own server (the port the launchers' models answer on)."""
        port = self.settings.models().get('port')
        return isinstance(port, int) and urllib.parse.urlsplit(e['url']).port == port

    def note_for(self, e, state):
        if state == 'ready':
            return f'{e["name"]}: answering.'
        if state == 'nomodel':
            return f'{e["name"]}: no model is running (start one from the phone, or with a launcher).'
        why = {'off': "isn't answering", 'key': 'turns its key away',
               'odd': "answers, but not as a model's or agent's server would"}[state]
        line = f'{e["name"]} ({e["url"]}) {why}.'
        if e['key'] == 'make' and state in ('off', 'key'):
            note = e['key_note'] or 'Give it this key: {key}'
            line += '\n  ' + note.replace('{key}', self.keys.for_endpoint(e)).replace('\n', '\n  ')
        return line

    def watch(self):
        while True:
            if self.settings.fresh():
                say(f'Settings read again: {self.settings.summary()}.')
            try:
                self.keep_agents()
            except Exception as e:  # noqa: BLE001
                say(f'The fence\'s agents: {type(e).__name__}: {e}')
            for line in self.settings.problems:
                if line not in self.told:
                    self.told.add(line)
                    say(line)
            ids = set()
            for e in self.settings.endpoints():
                ids.add(e['id'])
                found = self.check(e)
                if found != self.states.get(e['id']):
                    say(self.note_for(e, found['state']))
                self.states[e['id']] = found
            for gone in set(self.states) - ids:
                self.states.pop(gone, None)
            for i in range(20):
                time.sleep(1)
                if i % 5 == 4:
                    self.keep_agents()                     # (the fence and its agents are looked at more often)

    def status(self):
        out, launchers = [], self.settings.launchers()
        fence = self.settings.fence()
        for e in self.settings.endpoints():
            s = self.states.get(e['id']) or {'state': 'unknown', 'kind': e['kind']}
            row = {'id': e['id'], 'name': e['name'], 'kind': s['kind'], 'state': s['state']}
            if launchers and self.on_models_port(e):
                row.update(kind='chat', models=True)      # (the models' own server: the phone shows the model, not it)
            elif s['kind'] == 'runs':
                row['fenced'] = False                     # (one PocketGod didn't start in its fence)
            out.append(row)
        for a in list(self.agents.values()):
            out.append({'id': a.id, 'name': a.name, 'kind': 'runs', 'fenced': True,
                        'state': {'ready': 'ready', 'starting': 'starting'}.get(a.state, 'off'), 'why': a.why})
        c = self.harness.ready()
        if c:
            out.append({'id': 'harness', 'name': c['name'], 'kind': 'runs', 'state': 'ready',
                        'fenced': bool(c.get('fenced'))})
        f = self.fence.state()
        f.pop('sid', None)
        return {'pocket_god': self.version, 'endpoints': out, 'launchers': len(launchers),
                'skills': bool(self.settings.skills()), 'pictures': bool(self.settings.pictures()),
                'fence': f if fence else None, 'phone_files': True, 'files': True}

    # ---- skills

    def skills(self):
        root = self.settings.skills()
        at, was, items = self.skills_cache
        if was == root and time.time() - at < 60:
            return items
        items = []
        try:
            names = sorted(os.listdir(root)) if root else []
        except OSError:
            names = []
        for n in names:
            p = os.path.join(root, n, 'SKILL.md')
            try:
                head = open(p, encoding='utf-8', errors='replace').read(4000)
            except OSError:
                continue
            m = re.match(r'^---\s*\n(.*?)\n---', head, re.S)
            meta = m.group(1) if m else ''
            name = re.search(r'^name:\s*(.+?)\s*$', meta, re.M)
            desc = re.search(r'^description:\s*(.+?)\s*$', meta, re.M)
            items.append({'name': (name.group(1) if name else n).strip('"\''),
                          'description': (desc.group(1) if desc else '').strip('"\'')})
        self.skills_cache = (time.time(), root, items)
        return items

    # ---- the door

    def serve(self, h, method):
        """Answer a request to the phone's door (h: the handler, its path already without /pocket-god)."""
        path, _, query = h.path_inside.partition('?')
        key = h.headers.get('X-PocketGod-Key')
        if path == '/phone-tools/call' and method == 'POST':
            return self.phone_tools(h)
        if path == '/ping' and method == 'GET':
            return h.send_json(200, {'pocket_god': self.version, 'key': self.keys.phone_ok(key)})
        if not self.keys.phone_ok(key):
            self.turned_away += 1
            if self.turned_away in (1, 10, 100):
                say(f'A request with {"no" if not key else "a wrong"} phone key was turned away '
                    f'({self.turned_away} so far).')
            return h.send_json(401, {'error': {'type': 'key', 'message': "PocketGod's key is missing or wrong: type "
                                               "the key from PocketGod's window on the computer in Settings."}})
        if path == '/files' or path.startswith('/files/'):           # (read as they come, never whole)
            return self.uploads.serve(h, method, path, query)
        body = h.read_body()
        if body is False:
            return h.send_json(413, {'error': {'type': 'too_big', 'message': 'That message is too big to send: '
                                               'fewer photos with it.'}})
        m = re.match(r'^/e/([a-z0-9-]+)(/.*)?$', path)
        if m and m.group(1) == 'harness':
            return self.harness.serve(h, method, m.group(2) or '/', query, body)
        if m and m.group(1) in self.agents:
            return self.pass_agent(h, method, self.agents[m.group(1)], m.group(2) or '/', query, body)
        if m:
            return self.pass_on(h, method, m.group(1), m.group(2) or '/', query, body)
        if path == '/phone/next' and method == 'GET':
            req = self.phone.next(25)
            return h.send_json(200, req) if req else h.send_json(200, {'none': True})
        if path == '/phone/answer' and method == 'POST':
            try:
                a = json.loads(body or b'{}')
            except ValueError:
                a = {}
            ok = self.phone.answer(str(a.get('id') or ''), a.get('ok'), a.get('text'))
            return h.send_json(200 if ok else 404, {'taken': ok})
        if path == '/status' and method == 'GET':
            return h.send_json(200, self.status())
        if path == '/skills' and method == 'GET':
            return h.send_json(200, {'skills': self.skills()})
        if path == '/media' and method == 'GET':
            return self.media(h, (urllib.parse.parse_qs(query).get('path') or [''])[0])
        if path == '/models' and method == 'GET':
            return h.send_json(200, self.models.state())
        if path in ('/models/start', '/models/stop') and method == 'POST':
            try:
                ask = json.loads(body or b'{}')
            except ValueError:
                ask = {}
            action = path.rsplit('/', 1)[1]
            code, answer = self.models.ask(action, ask.get('model'), bool(ask.get('force')))
            return h.send_json(code, answer)
        return h.send_json(404, {'error': {'type': 'not_found', 'message': f'PocketGod has no {method} {path}.'}})

    def media(self, h, path):
        """A picture from this computer, for the app to show: only a picture, only from the pictures folders, never
        one from a place agents never read (asked by its words first: nothing of it opened)."""
        f = self.settings.fence() or {}
        lim = limits.Limits(f.get('off_limits') or [])
        raw = path.strip().strip('"\'`') if path else ''
        real = os.path.realpath(raw) if raw and not lim.off(raw) else ''
        if real and lim.off(real):
            real = ''
        inside = any(os.path.normcase(real).startswith(os.path.normcase(root) + os.sep)
                     for root in self.settings.pictures())
        kind = PICTURES.get(os.path.splitext(real)[1].lower())
        if not (inside and kind and os.path.isfile(real)):
            return h.send_json(404, {'error': {'type': 'not_found', 'message': 'No picture there that PocketGod may '
                                               'show (only pictures in the folders its settings name).'}})
        if os.path.getsize(real) > MAX_PICTURE:
            return h.send_json(413, {'error': {'type': 'too_big', 'message': 'That picture is too big to send.'}})
        data = open(real, 'rb').read()
        h.send_response(200)
        h.send_header('Content-Type', kind)
        h.send_header('Content-Length', str(len(data)))
        h.send_header('X-PocketGod', self.version)
        h.end_headers()
        h.wfile.write(data)

    def phone_tools(self, h):
        """A fenced agent asking for the phone's files (fenced.py mcp), with the key PocketGod gave it."""
        given = h.headers.get('X-PocketGod-Tools-Key') or ''
        body = h.read_body()
        if not secrets.compare_digest(given, self.tools_key):
            return h.send_json(401, {'error': {'type': 'key', 'message': 'Not one of the agents PocketGod started.'}})
        try:
            a = json.loads(body or b'{}')
        except ValueError:
            a = {}
        ok, text = self.phone.call(str(a.get('tool') or ''), a.get('args') or {})
        return h.send_json(200, {'ok': ok, 'text': text})

    def pass_agent(self, h, method, agent, path, query, body):
        """A request to a fenced agent, through its relay; the answer back as it comes."""
        headers = {'Accept': h.headers.get('Accept') or '*/*'}
        if body is not None:
            headers['Content-Type'] = h.headers.get('Content-Type') or 'application/json'
        for name in ('Last-Event-ID', 'Idempotency-Key'):     # (the same key: the same run, if it was sent twice)
            if h.headers.get(name):
                headers[name] = h.headers[name]
        if agent.spec['allow'] and not any(path == a.rstrip('/') or path.startswith(a.rstrip('/') + '/')
                                           for a in agent.spec['allow']):
            return h.send_json(404, {'error': {'type': 'not_found', 'message': f'PocketGod passes no {path} on to '
                                               f'{agent.name}.'}})
        try:
            status, head, pieces = agent.request(method, path + ('?' + query if query else ''), headers, body)
        except OSError as e:
            return h.send_json(502, {'error': {'type': 'endpoint_off', 'message': f'{agent.name} isn\'t answering '
                                               f'in the fence: {e}'}})
        h.pass_pieces(status, head, pieces)

    def pass_on(self, h, method, ident, path, query, body):
        e = self.endpoint(ident)
        if not e:
            return h.send_json(404, {'error': {'type': 'not_found', 'message': f'PocketGod has no endpoint {ident}.'}})
        kind = (self.states.get(ident) or {}).get('kind') or e['kind']
        if kind == 'runs' and self.fence.required() and not (self.settings.launchers() and self.on_models_port(e)):
            return h.send_json(403, {'error': {'type': 'not_fenced', 'message': f"{e['name']} isn't inside "
                                               "PocketGod's fence on the computer, so the phone doesn't use it. "
                                               'PocketGod starts the agents that are, by itself.'}})
        if not self.allowed(e, path):
            return h.send_json(404, {'error': {'type': 'not_found', 'message': f'PocketGod passes no {path} on to '
                                               f'{e["name"]}.'}})
        headers = {'Accept': h.headers.get('Accept') or '*/*'}
        key = self.keys.for_endpoint(e)
        if key:
            headers['Authorization'] = f'Bearer {key}'
        if body is not None:
            headers['Content-Type'] = h.headers.get('Content-Type') or 'application/json'
        for name in ('Last-Event-ID', 'Idempotency-Key'):
            if h.headers.get(name):
                headers[name] = h.headers[name]
        u = urllib.parse.urlsplit(e['url'])
        cls = http.client.HTTPSConnection if u.scheme == 'https' else http.client.HTTPConnection
        c = cls(u.hostname, u.port, timeout=300)
        try:
            c.request(method, (u.path.rstrip('/') or '') + path + ('?' + query if query else ''), body=body,
                      headers=headers)
            r = c.getresponse()
        except OSError:
            c.close()
            kind = (self.states.get(ident) or {}).get('kind') or e['kind']
            if self.on_models_port(e):
                self.states[ident] = {'state': 'nomodel', 'kind': kind}
                return h.send_json(503, {'error': {'type': 'no_model', 'message': 'No model is running on the '
                                                   'computer: start one (the model row on Chats).'}})
            self.states[ident] = {'state': 'off', 'kind': kind}
            return h.send_json(502, {'error': {'type': 'endpoint_off', 'message': f"{e['name']} isn't answering on "
                                               'the computer.'}})
        if r.status in (401, 403):
            r.read()
            c.close()
            self.states[ident] = {'state': 'key', 'kind': (self.states.get(ident) or {}).get('kind') or e['kind']}
            return h.send_json(502, {'error': {'type': 'endpoint_key', 'message': f"{e['name']} turned PocketGod's "
                                               "key away: PocketGod's window on the computer says what it needs."}})
        h.pass_back(r, c)


class Handler(http.server.BaseHTTPRequestHandler):
    """The phone's door."""
    protocol_version = 'HTTP/1.1'
    desk = None          # set in main()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, format, *args):
        pass

    def send_json(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('X-PocketGod', self.desk.version)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def read_body(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n > MAX_BODY:
            return False
        return self.rfile.read(n) if n else None

    def send_events(self, produce):
        """A stream of events made here (PocketGod's own agent): produce(write) writes them as they come."""
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('X-PocketGod', self.desk.version)
        self.send_header('Transfer-Encoding', 'chunked')
        self.end_headers()

        def write(data):
            self.wfile.write(b'%x\r\n%s\r\n' % (len(data), data))
            self.wfile.flush()
        try:
            produce(write)
            self.wfile.write(b'0\r\n\r\n')
            self.wfile.flush()
        except OSError:
            self.close_connection = True       # (the phone went away: the run goes on without it)

    def pass_pieces(self, status, head, pieces):
        """An answer that comes in pieces (a fenced agent, through its relay), back as it comes."""
        try:
            self.send_response(status)
            for k, v in head:
                if k.lower() not in HOP:
                    self.send_header(k, v)
            self.send_header('X-PocketGod', self.desk.version)
            self.send_header('Transfer-Encoding', 'chunked')
            self.end_headers()
            for piece in pieces:
                if piece:
                    self.wfile.write(b'%x\r\n%s\r\n' % (len(piece), piece))
                    self.wfile.flush()
            self.wfile.write(b'0\r\n\r\n')
            self.wfile.flush()
        except OSError:
            self.close_connection = True
        finally:
            pieces.close()

    def pass_back(self, answer, conn):
        """An endpoint's answer, back as it comes: a stream of events piece by piece."""
        try:
            self.send_response(answer.status)
            for k, v in answer.getheaders():
                if k.lower() not in HOP:
                    self.send_header(k, v)
            self.send_header('X-PocketGod', self.desk.version)
            self.send_header('Transfer-Encoding', 'chunked')
            self.end_headers()
            while True:
                piece = answer.read1(65536)
                if not piece:
                    break
                self.wfile.write(b'%x\r\n%s\r\n' % (len(piece), piece))
                self.wfile.flush()
            self.wfile.write(b'0\r\n\r\n')
            self.wfile.flush()
        except OSError:
            self.close_connection = True       # (the phone went away: a run goes on without it)
        finally:
            conn.close()

    def route(self, method):
        p = self.path
        inside = None
        if p == '/pocket-god' or p.startswith('/pocket-god/') or p.startswith('/pocket-god?'):
            inside = p[len('/pocket-god'):] or '/'
        else:
            inside = p                          # (Tailscale Serve takes /pocket-god off before it passes it on)
        if inside is not None:
            self.path_inside = inside
            try:
                return self.desk.serve(self, method)
            except (ConnectionError, TimeoutError):
                self.close_connection = True
                return None
        return self.send_json(404, {'error': {'type': 'not_found', 'message': f'No {method} {p} here.'}})

    def do_GET(self):
        self.route('GET')

    def do_POST(self):
        self.route('POST')

    def do_PATCH(self):
        self.route('PATCH')

    def do_PUT(self):
        self.route('PUT')

    def do_DELETE(self):
        self.route('DELETE')


class Server(http.server.ThreadingHTTPServer):
    # Not on Windows, where reusing the address would let a second one open on the same port as the first.
    allow_reuse_address = os.name != 'nt'
    daemon_threads = True

    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            super().handle_error(request, client_address)


def already_ours(port):
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/ping', timeout=2) as r:
            return bool(r.headers.get('X-PocketGod'))
    except Exception:  # noqa: BLE001
        return False


def listen(port, desk):
    handler = type('PhoneHandler', (Handler,), {'desk': desk})
    try:
        return Server(('127.0.0.1', port), handler)
    except OSError:
        return None


def window_commands(desk):
    while True:
        try:
            line = input().strip().lower()
        except (EOFError, OSError):
            return
        if line in ('new key', 'newkey'):
            key = desk.keys.new_phone_key()
            say(f"Your new phone key: {key}  (type it in PocketGod's Settings on your phone; the old one no longer "
                'works. This window shows it at each start.)')
        elif line == 'key':
            say(f'Your phone key: {desk.keys.phone_key()}')
        elif line == 'keys':
            made = [e for e in desk.settings.endpoints() if e['key'] == 'make']
            for e in made:
                note = e['key_note'] or 'Give it this key: {key}'
                say(f'{e["name"]}:\n  ' + note.replace('{key}', desk.keys.for_endpoint(e)).replace('\n', '\n  '))
            if not made:
                say('No endpoint in the settings has a key PocketGod makes ("key": "make").')
        elif line == 'find':
            found = discover.find(skip_ports=desk.own_ports())
            found['added'] = discover.add(desk.settings.path, found['models'])
            desk.tell_found(found)
            desk.settings.stamp = None
            desk.settings.fresh()
        elif line == 'reload':
            desk.settings.stamp = None
            desk.settings.fresh()
            say(f'Settings read again: {desk.settings.summary()}.')
        elif line == 'fence':
            desk.fence.again()
            say('Setting the fence up again.')
        elif line == 'fence list':
            say(desk.fence.let_list())
        elif line == 'fence unlist':
            say(desk.fence.unlist())
        elif line:
            say('Type "key" to see the phone key again, "new key" for a new one, "keys" for the keys made for endpoints, '
                '"find" to look for model servers on this computer, "reload" to read the settings again, "fence" to '
                'set the fence up again, or "fence list" to let it list the folders another app\'s sandbox entry keeps '
                'it from listing ("fence unlist" takes that back). Close this window to stop.')


def main():
    desk = Desk()
    print(f'PocketGod {desk.version} on this computer: your phone\'s way in, over Tailscale', flush=True)
    print(f'Its settings: {desk.settings.path}  ({desk.settings.summary()})'
          + ('\n  Made now: what was found on this computer is in them; add the rest there (README.md, "PocketGod on '
             'your computer").' if desk.made_settings else ''), flush=True)
    if desk.found:
        desk.tell_found(desk.found)
    phone = listen(PHONE_PORT, desk)
    if phone is None:
        if already_ours(PHONE_PORT):
            print('PocketGod is already running on this computer, in another window: that one is your phone\'s way in.')
        else:
            print(f'Port {PHONE_PORT} is taken by another program: your phone can\'t reach PocketGod until it is free.')
        try:
            input('Press Enter to close this window.')
        except EOFError:
            pass
        return 1
    print(f"Your phone's way in: port {PHONE_PORT}, which Tailscale Serve hands out as /pocket-god.", flush=True)
    print(f'\nYour phone key: {desk.shown_key}\n  Type it in PocketGod\'s Settings on your phone (once: the app keeps it). '
          'This window shows it at each start; "new key" makes another.'
          + ('\n  It is new: PocketGod kept only a fingerprint of the one before, which could be shown just once, so the '
             'app needs this one.' if desk.keys.remade else '') + '\n', flush=True)
    threading.Thread(target=discover.tell, args=(PHONE_PORT, say), daemon=True).start()
    threading.Thread(target=desk.harness.ready, daemon=True).start()     # (its window line, and the lock tried)
    threading.Thread(target=desk.watch, daemon=True).start()
    threading.Thread(target=desk.uploads.tidy, daemon=True).start()     # (parts of files never finished, days old)
    threading.Thread(target=window_commands, args=(desk,), daemon=True).start()
    print('Leave this window open while you use PocketGod from your phone; closing it stops PocketGod here.\n',
          flush=True)
    try:
        phone.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == '__main__':
    sys.exit(main())
