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
       /agents, /agents/<id>   (0.0.18) what the phone may change of each agent (Settings > Agents: agents.py):
                          its commands asked about or allowed, its tools, the commands it refuses, how long Allow
                          once waits; kept in agents.json here. A fenced agent starts again with them once it is
                          idle (no request of the phone's on its way, no run of the phone's going).
       /phone/next, /phone/answer   the phone takes the agents' requests for it, and answers (phone.py): its files,
                          its shell, and (0.0.25) its location, sensors, web requests, camera, microphone,
                          notifications, links and files opened, each agent held to what it may use there.
                          (0.0.34) When the phone asks, the plugins this install puts on it by default go too
                          (plugins.json in its folder, if made: phone.py's seed).
       /phone-tools/call  (each fenced agent's own key, not the phone's) agents in the fence ask the phone.
       /ping              (no key needed) PocketGod's version, and whether the key sent is right.
       /pair              (0.0.18; no key needed: a pairing code instead) the phone key, for a code from the QR
                          code this window shows (keys.py): once, within its 10 minutes; after 5 wrong codes in
                          10 minutes, none is taken until they are past.
     With a fence that is required (the default), any agent outside it (an endpoint of the runs kind) is turned
     away (403 not_fenced): the phone uses only fenced agents.
  3. The window: the phone's key at each start (type it in the app's Settings; keys.py), this computer's address on
     the tailnet, whether Tailscale Serve hands /pocket-god to PocketGod (the command that makes it so, when it
     doesn't), a QR code to pair a phone by scanning it (0.0.18: qr.py; a pocketgod://pair link with this computer's
     address and a pairing code), the fence, and what the phone asks for.

Its folder (its keys in keys\\, pocket-god.json, agents.json, and plugins.json with plugins-put.json if made; labelled so
the fence can't read anything in it). Its logs (0.0.38: the phone's, under phone\\; logs_folder): runtime\\logs\\pocket-god
beside runtime\\state, else logs in its folder, or POCKET_GOD_LOGS. Its folder:
POCKET_GOD_STATE when set; else runtime\\state\\pocket-god in the nearest folder above it that has a runtime\\state
folder (a workspace that keeps its tools' state there); else ~/.pocket-god. In the window: "pair" shows a new QR code to
pair a phone; "new key" makes a new phone key; "keys" shows the keys made for endpoints again; "find" looks for model
servers on this computer and adds those found to the settings (discover.py: done by itself at the first start, when the
settings are made); "reload" reads the settings again (they are also read again when they change); "fence" sets the
fence up again (after an administrator did by hand what its fence-admin.cmd does, say); "fence list" lets the fence list
the folders it found another app's sandbox entry on, and "fence unlist" takes that back (fence.py, Fence.let_list). At
each start the window also says this computer's address on the tailnet, and whether Tailscale Serve hands /pocket-god to
PocketGod (the command that makes it so, when it doesn't). Closing the window stops it. Python's standard library only.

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
import play                                                                          # noqa: E402
import phone as phonefiles                                                           # noqa: E402
from phone import Phone                                                              # noqa: E402
from uploads import Uploads                                                          # noqa: E402
import agents                                                                        # noqa: E402
import discover                                                                      # noqa: E402
import qr                                                                            # noqa: E402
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


def ends_with(path, text):
    """(0.0.41) Whether the file ends with text: its last bytes alone are read."""
    data = text.encode('utf-8')
    with open(path, 'rb') as f:
        f.seek(max(0, os.path.getsize(path) - len(data)))
        return f.read() == data


def logs_folder(state):
    """(0.0.38) Where PocketGod keeps its logs on this computer: POCKET_GOD_LOGS when set; else, when its own folder is
    runtime\\state\\pocket-god (a workspace that keeps its tools' state there), runtime\\logs\\pocket-god beside it; else
    logs in its own folder. The phone's logs go under phone\\ there (Desk.phone_logs)."""
    if os.environ.get('POCKET_GOD_LOGS'):
        return os.environ['POCKET_GOD_LOGS']
    up = os.path.dirname(os.path.abspath(state))
    if os.path.basename(up).lower() == 'state' and os.path.basename(os.path.dirname(up)).lower() == 'runtime':
        return os.path.join(os.path.dirname(up), 'logs', 'pocket-god')
    return os.path.join(state, 'logs')


PHONE_LOG_SOURCE = re.compile(r'^(pocketgod|app-[a-z0-9][a-z0-9-]{0,39})$')
PHONE_LOG_DAY = re.compile(r'^\d{4}-\d\d-\d\d$')
PHONE_LOG_MOST = 20_000_000                     # (a day's log of one source, at most: past it, one line says so)
PHONE_LOG_FULL = '(PocketGod: this day\'s log is at 20 MB; the rest of it is on the phone)\n'   # (that line: 0.0.41)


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
        self.logs_lock = threading.Lock()           # (0.0.38: the phone's logs, one write at a time)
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
        self.host = None                     # (this computer on the tailnet, once Tailscale says it: for pairing links)
        self.pair_misses = []                # (when wrong pairing codes came, the last 10 minutes)
        self.told = set()
        self.phone = Phone()
        self.phone.player = play.Player(self.play_rules, self.folder, say)
        self.seed_tried = 0.0                # (0.0.34: when the plugins this install puts on the phone were last looked at)
        self.seed_install = None             # (0.0.39: the install of PocketGod on the phone they were looked at for)
        self.seeding = threading.Lock()
        self.tools_keys = {}                 # fenced agent id -> the key for its phone tools (0.0.25: one each, so the
                                             # door knows who asks; made at each start, kept here)
        self.fence = Fence(self.settings, self.folder, say, ports=self.fence_ports)
        self.agents = {}                     # fenced agent id -> fence.Agent
        self.agents_lock = threading.Lock()
        self.choices = agents.Choices(self.folder)      # (what the phone set in Settings > Agents: agents.py)
        self.harness = Harness(self, say)
        self.uploads = Uploads(self.work_folder, say)

    def work_folder(self):
        """Where agents work: the fence's work folder, else PocketGod's own agent's, else ~/pocket-god-work."""
        f = self.settings.fence() or {}
        h = self.settings.harness() or {}
        return f.get('write') or h.get('write') or os.path.join(os.path.expanduser('~'), 'pocket-god-work')

    def play_rules(self):
        """(the work folder, what agents never read): where a plugin may be played from (play.py)."""
        f = self.settings.fence() or {}
        return self.work_folder(), limits.Limits(f.get('off_limits') or [])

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

    def tools_key(self, ident):
        """The key a fenced agent's phone tools give the door: its own, so the door knows which agent asks."""
        return self.tools_keys.setdefault(ident, secrets.token_hex(24))

    def seed_plugins(self, install=None):
        """(0.0.34) The plugins this install puts on the phone by default (plugins.json in its own folder: phone.py's
        seed), looked at when the phone asks for work, at most every 5 minutes, out of the phone's way; (0.0.39) at
        once when the phone asking is an install of PocketGod not seen before (install: the id it made for itself)."""
        fresh = install is not None and install != self.seed_install
        if (not fresh and time.time() - self.seed_tried < 300) or not os.path.isfile(os.path.join(self.folder, phonefiles.SEED_FILE)):
            return
        self.seed_tried = time.time()
        self.seed_install = install or self.seed_install

        def go():
            if not self.seeding.acquire(blocking=False):
                if fresh:                       # (still putting them there from the last look: this install looked
                    self.seed_install, self.seed_tried = None, 0     # at again at its next ask)
                return
            try:
                time.sleep(1)                   # (the phone's poll first: it is open once it asks)
                for ident, ok, text in phonefiles.seed(lambda tool, args: self.phone.call(
                        tool, args, who=phonefiles.SEED_WHO, levels=phonefiles.SEED_LEVELS), self.folder, install_id=install):
                    say(f'Put on the phone by default: {ident}: {"done" if ok else (text.splitlines() or [""])[0]}')
            finally:
                self.seeding.release()
        threading.Thread(target=go, daemon=True).start()

    def phone_call(self, who, tool, args, stop=None):
        """A request to the phone from one of the agents (who: {'id', 'name'}), held to what it may do there
        (Settings > Agents > On this phone: phone.py's levels, Off refused before the phone hears of it)."""
        levels = phonefiles.levels_of(self.choices.of(who['id']).get('phone'))
        return self.phone.call(tool, args, stop=stop, who=who, levels=levels)

    def agent_values(self, c, spec):
        slash = lambda p: str(p).replace('\\', '/')             # noqa: E731  (forward slashes: in YAML and JSON alike)
        return dict({'key': self.keys.made('fenced-' + spec['id']), 'write': slash(c['write']),
                     'skills': slash(self.settings.skills()), 'python': slash(sys.executable), 'fenced': slash(FENCED),
                     'door': f'http://127.0.0.1:{PHONE_PORT}', 'tools_key': self.tools_key(spec['id'])},
                    **agents.texts(spec.get('settings') or {}, self.choices.of(spec['id'])))

    def keep_agents(self):
        """Start the fence's agents once it holds; again when one failed (each 2 minutes at most), when its settings
        changed, or when the phone changed what it may do (Settings > Agents: once it is idle, so that nothing it does
        is cut off); stop those no longer in the settings, or all of them when the fence doesn't hold."""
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
                values = self.agent_values(c, spec)
                if a is None:
                    a = self.agents[ident] = Agent(self.fence, spec, values, say)
                    a.start()
                elif a.state == 'failed' and time.time() - a.started_at > 120:
                    a.stop()
                    a = self.agents[ident] = Agent(self.fence, spec, values, say)
                    a.start()
                elif a.values != values and a.state == 'ready' and not a.busy():
                    say(f'{a.name} (in the fence) starts again, with what the phone changed in its settings.')
                    a.stop()
                    a = self.agents[ident] = Agent(self.fence, spec, values, say)
                    a.start()

    # ---- what the phone may change of each agent (Settings > Agents: agents.py)

    def agent_settings(self, ident=None):
        """[{id, name, settings, now}] of PocketGod's own agent and each fenced one (or the one asked for). now: in_use;
        waiting, until that agent is idle (a fenced agent the phone changed: it starts again with them then);
        next_start, for one not running; next_answer, PocketGod's own (it takes its settings at each run)."""
        out = []
        c = self.settings.harness()
        if c and ident in (None, 'harness'):
            out.append({'id': 'harness', 'name': c['name'], 'own': True, 'now': 'next_answer',
                        'settings': agents.view(agents.with_phone(agents.own(c)), self.choices.of('harness'))})
        f = self.settings.fence()
        for spec in (f['agents'] if f else []):
            if ident not in (None, spec['id']):
                continue
            a = self.agents.get(spec['id'])
            now = 'next_start'
            if a and a.state == 'ready':
                now = 'in_use' if a.values == self.agent_values(f, spec) else 'waiting'
            out.append({'id': spec['id'], 'name': spec['name'], 'own': False, 'now': now,
                        'settings': agents.view(agents.with_phone(spec.get('settings') or {}),
                                                self.choices.of(spec['id']))})
        return out

    def set_agent(self, h, ident, body):
        """The phone changing a setting of one of the agents ({setting, value}), or taking its changes away ({reset})."""
        try:
            ask = json.loads(body or b'{}')
        except ValueError:
            ask = {}
        ask = ask if isinstance(ask, dict) else {}
        c = self.settings.harness()
        f = self.settings.fence()
        spec = next((a for a in (f['agents'] if f else []) if a['id'] == ident), None)
        if ident == 'harness' and c:
            decl, name = agents.with_phone(agents.own(c)), c['name']
        elif spec:
            decl, name = agents.with_phone(spec.get('settings') or {}), spec['name']
        else:
            return h.send_json(404, {'error': {'type': 'not_found', 'message': f'PocketGod has no agent {ident}.'}})
        if ask.get('reset'):
            self.choices.clear(ident)
            say(f'{name}: its settings are the usual ones again (the phone).')
        else:
            s = decl.get(str(ask.get('setting') or ''))
            if not s:
                return h.send_json(404, {'error': {'type': 'not_found', 'message': f'{name} has no such setting.'}})
            ok, v = agents.clean(s, ask.get('value'))
            if not ok:
                return h.send_json(400, {'error': {'type': 'bad_value', 'message': f'{s["name"]} takes {v}.'}})
            was = agents.value(s, self.choices.of(ident).get(s['id']))
            self.choices.put(ident, s['id'], v)
            if s['kind'] == 'list':
                gone, added = [x for x in was if x not in v], [x for x in v if x not in was]
                what = '; '.join([f'added {x}' for x in added] + [f'took away {x}' for x in gone]) or 'the same'
            elif s['kind'] == 'levels':
                names = {x['id']: x['name'] for x in s['levels']}
                what = ', '.join(f"{x['name']} {names[v[x['id']]]}" for x in s['items']
                                 if v[x['id']] != was.get(x['id'])) or 'the same'
            else:
                what = agents.words(s, v)
            say(f'{name}: {s["name"]}: {what} (the phone).'
                + (' It starts again with this once it is idle.' if spec and ident in self.agents
                   and s['id'] not in agents.PHONE else ''))
        return h.send_json(200, {'agent': self.agent_settings(ident)[0]})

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

    # ---- pairing a phone

    def pair(self, h):
        """POST /pair {"code": "<pairing code>"}, asked without a key (the code stands in for it): the phone's key, for
        a good code (keys.py: once, within its 10 minutes). After 5 wrong codes in 10 minutes none is taken until
        they are past."""
        now = time.time()
        self.pair_misses = [t for t in self.pair_misses if t > now - 600]
        if len(self.pair_misses) >= 5:
            return h.send_json(429, {'error': {'type': 'pair', 'message': 'Too many wrong codes: wait a few minutes, '
                                               'then scan a new one.'}})
        body = h.read_body()
        try:
            code = str((json.loads(body or b'{}') or {}).get('code') or '') if body is not False else ''
        except (ValueError, AttributeError):
            code = ''
        key = self.keys.pair(code) if code else ''
        if not key:
            self.pair_misses.append(now)
            return h.send_json(403, {'error': {'type': 'pair', 'message': 'That code was used, or is more than 10 '
                                               'minutes old: type "pair" in PocketGod\'s window on the computer for '
                                               'a new one.'}})
        say('A phone was paired, with a code from this window.')
        return h.send_json(200, {'pocket_god': self.version, 'key': key})

    def show_pair(self):
        """A new pairing code, as a QR code to scan with the phone's own camera: a pocketgod://pair link with this
        computer's address, which opens PocketGod's app there, connected. Good once, for 10 minutes."""
        if not self.host:
            say('A code to pair a phone needs this computer\'s address on your tailnet: Tailscale isn\'t connected yet.')
            return
        code = self.keys.new_pair_code()
        art = '\n'.join(qr.console(qr.encode(f'pocketgod://pair?a={self.host}&c={code}')))
        try:
            art.encode(sys.stdout.encoding or 'utf-8')
        except (UnicodeEncodeError, LookupError):
            art = ''                                 # (a window that can't draw it: the key, typed, still works)
        say('To pair a phone, scan this with its camera: PocketGod opens there, connected. It works once, within 10 '
            'minutes; type "pair" for another.' + ('\n' + art if art else ' (This window can\'t draw it: type the key '
                                                                         'in the app instead.)'))

    # ---- the door

    def serve(self, h, method):
        """Answer a request to the phone's door (h: the handler, its path already without /pocket-god)."""
        path, _, query = h.path_inside.partition('?')
        key = h.headers.get('X-PocketGod-Key')
        if path == '/phone-tools/call' and method == 'POST':
            return self.phone_tools(h)
        if path == '/ping' and method == 'GET':
            return h.send_json(200, {'pocket_god': self.version, 'key': self.keys.phone_ok(key)})
        if path == '/pair' and method == 'POST':
            return self.pair(h)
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
            install = (urllib.parse.parse_qs(query).get('install') or [''])[0]
            self.seed_plugins(install if re.match(r'^[0-9a-f]{16}$', install) else None)
            req = self.phone.next(25)
            return h.send_json(200, req) if req else h.send_json(200, {'none': True})
        if path == '/phone/logs' and method == 'POST':
            return self.phone_logs(h, body)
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
        if path == '/agents' and method == 'GET':
            return h.send_json(200, {'agents': self.agent_settings()})
        m = re.match(r'^/agents/([a-z0-9-]+)$', path)
        if m and method == 'POST':
            return self.set_agent(h, m.group(1), body)
        if path in ('/models/start', '/models/stop') and method == 'POST':
            try:
                ask = json.loads(body or b'{}')
            except ValueError:
                ask = {}
            action = path.rsplit('/', 1)[1]
            code, answer = self.models.ask(action, ask.get('model'), bool(ask.get('force')))
            return h.send_json(code, answer)
        return h.send_json(404, {'error': {'type': 'not_found', 'message': f'PocketGod has no {method} {path}.'}})

    def phone_logs(self, h, body):
        """(0.0.38) The phone's logs, kept here too: {lines: [{source, day, text}]}, each line put at the end of
        <logs>\\phone\\<source>\\<day>.log (source: pocketgod, PocketGod's own; app-<id>, an app's own log as the phone
        writes it in its folder). 400 lines a time at most; a day's file of one source stops at 20 MB, with a line to
        say so, written once (0.0.41: nothing goes in after it). Nothing is ever taken out of them here."""
        try:
            got = json.loads(body or b'{}')
        except ValueError:
            got = {}
        lines = got.get('lines') if isinstance(got, dict) else None
        if not isinstance(lines, list) or len(lines) > 400:
            return h.send_json(400, {'error': {'type': 'bad_logs', 'message': 'Logs come as {lines: [{source, day, '
                                               'text}]}, 400 lines at most.'}})
        by = {}
        for x in lines:
            if not isinstance(x, dict):
                continue
            source, day, text = str(x.get('source') or ''), str(x.get('day') or ''), x.get('text')
            if not PHONE_LOG_SOURCE.match(source) or not PHONE_LOG_DAY.match(day) or not isinstance(text, str):
                continue
            by.setdefault((source, day), []).append(text[:8000].replace('\r', ''))
        kept = 0
        with self.logs_lock:
            for (source, day), texts in by.items():
                folder = os.path.join(logs_folder(self.folder), 'phone', source)
                path = os.path.join(folder, day + '.log')
                try:
                    os.makedirs(folder, exist_ok=True)
                    size = os.path.getsize(path) if os.path.isfile(path) else 0
                    if size >= PHONE_LOG_MOST or (size and ends_with(path, PHONE_LOG_FULL)):
                        continue                                   # (full, or its line already says so: 0.0.41)
                    text = '\n'.join(texts) + '\n'
                    if size + len(text.encode('utf-8')) > PHONE_LOG_MOST:
                        text = PHONE_LOG_FULL
                    with open(path, 'a', encoding='utf-8', newline='\n') as f:
                        f.write(text)
                    kept += len(texts)
                except OSError as e:
                    say(f'The phone\'s log for {source} couldn\'t be kept: {e}')
        return h.send_json(200, {'kept': kept})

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
        """A fenced agent asking for the phone (fenced.py mcp), with the key PocketGod gave it alone: which agent it is,
        so it is held to what it may do there (phone_call)."""
        given = h.headers.get('X-PocketGod-Tools-Key') or ''
        body = h.read_body()
        f = self.settings.fence()
        who = None
        for spec in (f['agents'] if f else []):
            mine = self.tools_keys.get(spec['id'])
            if mine and secrets.compare_digest(given, mine):
                who = {'id': spec['id'], 'name': spec['name']}
        if not who:
            return h.send_json(401, {'error': {'type': 'key', 'message': 'Not one of the agents PocketGod started.'}})
        try:
            a = json.loads(body or b'{}')
        except ValueError:
            a = {}
        ok, text = self.phone_call(who, str(a.get('tool') or ''), a.get('args') or {})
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
        run = re.match(r'^/v1/runs/([A-Za-z0-9_-]{1,80})(/|$)', path)
        if run:
            agent.runs.add(run.group(1))                # (a run the phone follows: is it over? before a restart)
        elif method == 'POST' and path == '/v1/runs' and 200 <= status < 300:
            pieces = agent.keep_run(pieces)
        h.pass_pieces(status, head, pieces)

    def helpers_working(self, h, e):
        """(0.0.29) GET /v1/helpers: how many helpers (subagents) your agent has working in the background, as
        {"working": n}. One that says so does it in its /health/detailed (readiness.active_delegations); only that number goes to
        the phone. 404 when it doesn't say."""
        status, data = self.ask_endpoint(e, '/health/detailed')

        def find(x, depth=0):
            if depth > 6:
                return None
            if isinstance(x, dict):
                if isinstance(x.get('active_delegations'), int):
                    return x['active_delegations']
                x = list(x.values())
            if isinstance(x, list):
                for v in x:
                    n = find(v, depth + 1)
                    if n is not None:
                        return n
            return None
        n = find(data) if 200 <= status < 300 else None
        if n is None:
            return h.send_json(404, {'error': {'type': 'not_found', 'message': f"{e['name']} doesn't say how many "
                                               'helpers it has working.'}})
        return h.send_json(200, {'working': max(0, n)})

    def pass_on(self, h, method, ident, path, query, body):
        e = self.endpoint(ident)
        if not e:
            return h.send_json(404, {'error': {'type': 'not_found', 'message': f'PocketGod has no endpoint {ident}.'}})
        kind = (self.states.get(ident) or {}).get('kind') or e['kind']
        if kind == 'runs' and self.fence.required() and not (self.settings.launchers() and self.on_models_port(e)):
            return h.send_json(403, {'error': {'type': 'not_fenced', 'message': f"{e['name']} isn't inside "
                                               "PocketGod's fence on the computer, so the phone doesn't use it. "
                                               'PocketGod starts the agents that are, by itself.'}})
        if method == 'GET' and path == '/v1/helpers' and kind == 'runs':
            return self.helpers_working(h, e)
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
        if self.body_left():                 # (0.0.41: an answer before its body was read closes the connection, so
            self.send_header('Connection', 'close')     # what is left of the body is never read as a request)
            self.close_connection = True
        super().end_headers()

    def body_left(self):
        """(0.0.41) Whether this request has a body, or some of one, not read yet: a length above 0 or chunked pieces,
        and read_body (or the file's pieces, uploads.py) hasn't taken all of it."""
        if getattr(self, 'body_done', True):
            return False
        length = (self.headers.get('Content-Length') or '').strip()
        return length not in ('', '0') or 'chunked' in (self.headers.get('Transfer-Encoding') or '').lower()

    def bad_length(self):
        """(0.0.41) A request whose length can't be trusted: one that is no whole number (-1, "abc"), two of them, or a
        length with chunked pieces. Asked of every request, before anything reads its body."""
        lengths = self.headers.get_all('Content-Length') or []
        chunked = 'chunked' in (self.headers.get('Transfer-Encoding') or '').lower()
        return len(lengths) > 1 or bool(lengths and (chunked or not re.fullmatch(r'\d{1,12}', lengths[0].strip())))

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
        n = int((self.headers.get('Content-Length') or '0').strip())    # (a whole number: route() lets no other in)
        if n > MAX_BODY:
            return False                            # (left unread: its answer closes the connection, end_headers)
        if 'chunked' not in (self.headers.get('Transfer-Encoding') or '').lower():
            self.body_done = True                   # (chunked pieces are read for a file alone, uploads.py)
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
        self.body_done = False
        if self.bad_length():
            return self.send_json(400, {'error': {'type': 'bad_length', 'message': 'A request needs one length, a whole '
                                                  'number of bytes, or chunked pieces, not both.'}})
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


def tailnet(desk):
    """Tailscale, as the window tells it at each start (discover.tell); then, with this computer's address known, a
    QR code to pair a phone."""
    t = discover.tell(PHONE_PORT, say)
    desk.host = t.get('host')
    if desk.host:
        desk.show_pair()


def window_commands(desk):
    while True:
        try:
            line = input().strip().lower()
        except (EOFError, OSError):
            return
        if line == 'pair':
            desk.show_pair()
        elif line in ('new key', 'newkey'):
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
            say('Type "pair" for a code to pair a phone, "key" to see the phone key again, "new key" for a new one, '
                '"keys" for the keys made for endpoints, '
                '"find" to look for model servers on this computer, "reload" to read the settings again, "fence" to '
                'set the fence up again, or "fence list" to let it list the folders another app\'s sandbox entry keeps '
                'it from listing ("fence unlist" takes that back). Close this window to stop.')


def when_closed(do):
    """do() when this window is closed, you sign out or the computer shuts down (Windows; its Ctrl+C ends main as always).
    Windows calls it on a thread of its own, waits a few seconds, then ends PocketGod. Returns what must be kept while
    PocketGod runs (Windows holds only its address), or None away from Windows."""
    if os.name != 'nt':
        return None
    import ctypes

    def told(event):
        if event in (2, 5, 6):                                          # (CTRL_CLOSE_, LOGOFF_, SHUTDOWN_EVENT)
            do()
        return 0                                                        # (0: Windows goes on as it would have)
    kept = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_ulong)(told)
    ctypes.WinDLL('kernel32').SetConsoleCtrlHandler(kept, 1)
    return kept


def main():
    desk = Desk()
    def end():
        desk.phone.player.end()                                         # (0.0.41: a play's browser goes with it)
        desk.fence.end_drives()
    kept = when_closed(end)                                             # (kept: named, so it lasts as long as main)
    try:
        return run_desk(desk)
    finally:
        end()                                                           # (Ctrl+C, or any other end)
        del kept


def run_desk(desk):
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
    print(f'\nYour phone key: {desk.shown_key}\n  Type it in PocketGod\'s Settings on your phone (once: the app keeps it), '
          'or scan the code below, once this window has found your tailnet. This window shows the key at each start; '
          '"new key" makes another.'
          + ('\n  It is new: PocketGod kept only a fingerprint of the one before, which could be shown just once, so the '
             'app needs this one.' if desk.keys.remade else '') + '\n', flush=True)
    threading.Thread(target=tailnet, args=(desk,), daemon=True).start()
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
