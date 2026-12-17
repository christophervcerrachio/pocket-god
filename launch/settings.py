"""PocketGod's settings on a computer: what it passes on to the phone, and what it may start.

They are one JSON file, pocket-god.json, in PocketGod's own folder on the computer (serve.py, where()):

    {
      "endpoints": [
        {"name": "My agent", "url": "http://127.0.0.1:8642", "key": "make",
         "key_note": "Give your agent this key: {key}", "allow": ["/api/sessions", "/v1/runs"]},
        {"name": "My model", "url": "http://127.0.0.1:8080"}
      ],
      "models": {
        "find": "C:/models/start/model_*.bat", "title_prefix": "", "port": 8080,
        "launchers": [{"name": "Another model", "start": "C:/models/other.bat"}],
        "status": "http://127.0.0.1:8080/status",
        "state": {"field": "model", "up": "ready", "starting": "starting"},
        "busy": ["answering", "waiting"], "notes": {"lease": "A job has the GPU: messages wait for it."},
        "server_port": {"field": "port", "from": "C:/models/engines"}, "loads_in": "1 to 3 minutes"
      },
      "skills": "C:/agents/skills",
      "pictures": ["C:/agents/pictures"],
      "harness": {
        "name": "PocketGod", "model": "my-model", "read": ["C:/agents"], "write": "C:/agents/pocket-god-work",
        "tools": ["files", "write", "skills", "web", "commands", "phone"], "ask": ["commands", "web"], "steps": 40,
        "rules": ["C:/agents/rules.md"], "refuses": ["*rm -r*", "*del /s*"], "wait": 300
      },
      "fence": {
        "write": "C:/agents/pocket-god-work", "read": ["C:/agents"], "see": ["notes", "projects"],
        "off_limits": ["C:/agents/projects/signing", "C:/agents/recovery-codes.txt"], "required": true,
        "agents": [{"name": "My agent", "start": ["C:/agents/my-agent.exe", "serve"], "home": "my-agent",
                    "env": {"MY_AGENT_HOME": "<<home>>", "MY_AGENT_PORT": "<<port>>", "MY_AGENT_KEY": "<<key>>"},
                    "files": {"settings.yaml": {"text": "model: http://127.0.0.1:8080/v1"}},
                    "ready": "/api/sessions?limit=1"}]
      }
    }

Every part may be left out. endpoints: what the phone reaches through PocketGod, each at /e/<its id>/..., with its key
added here (key: the key itself; "make": one PocketGod makes and keeps, shown in its window with key_note; key_file: a
file holding it); allow: the paths passed on (all, when left out). models: the launchers the phone may start and stop
(models.py). skills: a folder of skills (<name>\\SKILL.md each). pictures: the folders whose pictures the phone may be
shown. harness: PocketGod's own agent (harness.py): model, the id of the chat endpoint it thinks with (the first one
when left out); read, the folders it may read; write, the one folder anything it does may write to; tools, which it has;
ask, which wait for Allow once on the phone; steps, the most tool calls a message may take; rules, files whose text it
keeps to (a rules file for the model); refuses, the commands it never runs (patterns: agents.py's list when left out);
wait, the seconds Allow once waits before the command is refused (300). The phone may change tools, ask (for commands
and web pages), refuses and wait in Settings > Agents: its choices (agents.json) win over these. fence: what keeps every
agent's work on Windows inside one folder (fence.py, docs/fence.md: low trust and a write-restricted token): write, the
one folder a fenced program may change anything in (PocketGod's own agent then writes and reads as it says); read, the
folder agents are meant to read (its first: the top folder; the fence's proof checks it can; PocketGod's own agent reads
only there); see, which of the top folder's children they see (all when left out: they are told the names at its top at
each start, limits.py); off_limits, the paths agents never read (labelled no read up, as PocketGod's keys are, and never
opened, read, listed or copied by PocketGod: limits.py); required, the phone uses no agent outside it (the default);
agents, the agents PocketGod starts inside it itself, each reached through a relay (its settings: what the phone may
change of it, as its recipe declares them, agents.py). setup.py (setup.cmd) writes most of it. The file is read again
whenever it changes.
"""

import glob
import json
import os
import re

import agents
import limits

TEMPLATE = {'endpoints': [], 'models': {'launchers': []}, 'skills': '', 'pictures': [],
            'harness': {'read': ['~'], 'write': '~/pocket-god-work'}}
STATES = ('ready', 'starting', 'sleeping', 'stopping', 'failed', 'stopped')


def slug(name):
    return re.sub(r'[^a-z0-9]+', '-', str(name or '').lower()).strip('-') or 'endpoint'


def _text(v):
    return v.strip() if isinstance(v, str) else ''


def _list(v):
    return [x for x in v if isinstance(x, str) and x.strip()] if isinstance(v, list) else []


def read_title(path, prefix):
    """A launcher's name: its window's title (a `title` line, as in a .bat or .cmd file) less the prefix given, or its
    file name."""
    stem = os.path.splitext(os.path.basename(path))[0]
    try:
        text = open(path, encoding='utf-8', errors='replace').read(20000)
    except OSError:
        return stem
    m = re.search(r'^\s*title\s+(.+?)\s*$', text, re.I | re.M)
    name = m.group(1) if m else stem
    if prefix and name.lower().startswith(prefix.lower()):
        name = name[len(prefix):]
    return name.strip() or stem


class Settings:
    """pocket-god.json, read again when it changes. Problems are kept in .problems, one line each."""

    def __init__(self, path):
        self.path = path
        self.stamp = None
        self.problems = []
        self.data = dict(TEMPLATE)

    def ensure(self):
        """Make the file with nothing in it, if there is none. True when it was made now."""
        if os.path.exists(self.path):
            return False
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        with open(self.path, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(TEMPLATE, f, indent=2)
            f.write('\n')
        return True

    def fresh(self):
        """Read the file again if it changed since it was read. True when it did."""
        try:
            st = os.stat(self.path)
            stamp = (st.st_mtime_ns, st.st_size)
        except OSError:
            stamp = None
        if stamp == self.stamp:
            return False
        self.stamp = stamp
        self.problems = []
        try:
            raw = json.load(open(self.path, encoding='utf-8-sig')) if stamp else dict(TEMPLATE)
            if not isinstance(raw, dict):
                raise ValueError('it is not one JSON object')
        except (OSError, ValueError) as e:
            self.problems.append(f'{self.path} could not be read ({e}): nothing is passed on until it is fixed.')
            raw = dict(TEMPLATE)
        self.data = raw
        return True

    # ---- the parts, checked

    def endpoints(self):
        self.fresh()
        out, seen = [], set()
        for i, e in enumerate(self.data.get('endpoints') or []):
            if not isinstance(e, dict) or not _text(e.get('url')).startswith(('http://', 'https://')):
                self.note(f'endpoints[{i}] has no url starting with http:// or https://: left out.')
                continue
            name = _text(e.get('name')) or _text(e.get('url'))
            ident = slug(e.get('id') or name)
            while ident in seen:
                ident += '-2'
            seen.add(ident)
            kind = e.get('kind') if e.get('kind') in ('runs', 'chat') else None
            out.append({'id': ident, 'name': name, 'url': _text(e['url']).rstrip('/'), 'kind': kind,
                        'key': e.get('key') if isinstance(e.get('key'), str) else '',
                        'key_file': _text(e.get('key_file')), 'key_note': _text(e.get('key_note')),
                        'allow': _list(e.get('allow'))})
        return out

    def models(self):
        self.fresh()
        m = self.data.get('models')
        return m if isinstance(m, dict) else {}

    def launchers(self):
        """[{id, name, file, start, stop}]: those found by models.find, then those listed in models.launchers."""
        m, out, seen = self.models(), [], set()
        pattern = _text(m.get('find'))
        prefix = m.get('title_prefix') if isinstance(m.get('title_prefix'), str) else ''
        for path in sorted(glob.glob(os.path.expandvars(os.path.expanduser(pattern)))) if pattern else []:
            if os.path.isfile(path):
                out.append({'id': slug(os.path.splitext(os.path.basename(path))[0]), 'name': read_title(path, prefix),
                            'file': os.path.abspath(path), 'start': '', 'stop': ''})
        for i, x in enumerate(m.get('launchers') or []):
            if not isinstance(x, dict) or not _text(x.get('start')):
                self.note(f'models.launchers[{i}] has no start: left out.')
                continue
            start = _text(x['start'])
            is_file = os.path.isfile(os.path.expandvars(os.path.expanduser(start)))
            out.append({'id': slug(x.get('id') or x.get('name') or start), 'name': _text(x.get('name')) or start,
                        'file': os.path.abspath(os.path.expandvars(os.path.expanduser(start))) if is_file else '',
                        'start': '' if is_file else start, 'stop': _text(x.get('stop'))})
        for x in out:
            while x['id'] in seen:
                x['id'] += '-2'
            seen.add(x['id'])
        return out

    def skills(self):
        self.fresh()
        return os.path.expandvars(os.path.expanduser(_text(self.data.get('skills'))))

    def pictures(self):
        self.fresh()
        return [os.path.realpath(os.path.expandvars(os.path.expanduser(p))) for p in _list(self.data.get('pictures'))]

    def harness(self):
        """PocketGod's own agent (harness.py), or None when the settings have no "harness" or it lacks what it needs:
        {name, model (a chat endpoint's id), read [folders], write (one folder), tools, ask, steps}."""
        self.fresh()
        h = self.data.get('harness')
        if not isinstance(h, dict):
            return None
        full = lambda p: os.path.realpath(os.path.expandvars(os.path.expanduser(p)))   # noqa: E731
        write = _text(h.get('write')) or _text((self.data.get('fence') or {}).get('write')
                                               if isinstance(self.data.get('fence'), dict) else '')
        if not write:
            self.note('harness has no "write" folder: its agent is off.')
            return None
        model = slug(h.get('model')) if _text(h.get('model')) else ''      # (none: harness.py takes the first model's server)
        groups = ('files', 'write', 'skills', 'web', 'commands', 'phone')
        tools = [x for x in _list(h.get('tools')) if x in groups] if 'tools' in h else list(groups)
        ask = [x for x in _list(h.get('ask')) if x in groups] if 'ask' in h else ['commands', 'web']
        steps = h.get('steps') if isinstance(h.get('steps'), int) and 1 <= h.get('steps') <= 200 else 40
        rules = [h['rules']] if isinstance(h.get('rules'), str) else _list(h.get('rules'))
        refuses, why = agents.lines(h['refuses']) if 'refuses' in h else (list(agents.REFUSES), '')
        if refuses is None:
            self.note(f'harness.refuses is not {why}: the usual list is used.')
            refuses = list(agents.REFUSES)
        wait = h.get('wait')
        if not (isinstance(wait, int) and not isinstance(wait, bool) and 10 <= wait <= 86400):
            wait = 300
        return {'name': _text(h.get('name')) or 'PocketGod', 'model': model,
                'read': [full(x) for x in _list(h.get('read'))] or [full('~')], 'write': full(write),
                'tools': tools, 'ask': ask, 'steps': steps, 'rules': [full(x) for x in rules if x.strip()],
                'refuses': refuses, 'wait': wait}

    def fence(self):
        """The fence (fence.py), or None: {write, read [folders], required, agents [{id, name, start [program and
        arguments], home (a folder in the work folder), env, files, ready, wait, allow, links {a path in the work
        folder: a folder it links to}, reads [folders its programs run from], writes [paths outside the work folder
        its programs must change: patterns], drives {a drive letter: a folder its programs are started from}]}. (A
        "strict" left from 0.0.11 is passed over: the app sandbox it chose is gone.)"""
        self.fresh()
        f = self.data.get('fence')
        if not isinstance(f, dict):
            return None
        full = lambda p: os.path.realpath(os.path.expandvars(os.path.expanduser(p)))   # noqa: E731
        write = _text(f.get('write'))
        if not write:
            self.note('fence has no "write" folder: it is off.')
            return None
        found, seen = [], {'harness'}
        for i, a in enumerate(f.get('agents') or []):
            start = a.get('start') if isinstance(a, dict) else None
            if not (isinstance(start, list) and start and all(isinstance(x, str) and x for x in start)):
                self.note(f'fence.agents[{i}] has no "start" (its program, then its arguments): left out.')
                continue
            name = _text(a.get('name')) or os.path.splitext(os.path.basename(start[0]))[0]
            ident = slug(a.get('id') or name)
            while ident in seen:
                ident += '-2'
            seen.add(ident)
            home = _text(a.get('home')).replace('\\', '/').strip('/') or ident
            if os.path.isabs(home) or ':' in home or '..' in home.split('/'):
                self.note(f'fence.agents[{i}] has a "home" outside the work folder: {ident} is used.')
                home = ident
            env = {str(k): str(v) for k, v in a['env'].items()} if isinstance(a.get('env'), dict) else {}
            files = {}
            for rel, how in (a.get('files') or {}).items() if isinstance(a.get('files'), dict) else []:
                if isinstance(how, dict) and isinstance(how.get('text', how.get('copy')), str):
                    files[str(rel)] = {k: str(v) for k, v in how.items() if k in ('text', 'copy', 'append')}
            wait = a.get('wait') if isinstance(a.get('wait'), (int, float)) and 5 <= a['wait'] <= 1800 else 240
            links = {}
            for rel, target in (a.get('links') or {}).items() if isinstance(a.get('links'), dict) else []:
                rel = str(rel).replace('\\', '/').strip('/')
                if not rel or os.path.isabs(rel) or ':' in rel or '..' in rel.split('/') or not isinstance(target, str):
                    self.note(f'fence.agents[{i}].links: "{rel}" is not a path in the work folder: left out.')
                    continue
                links[rel] = full(target)
            writes = []
            for x in _list(a.get('writes')):
                if not os.path.isabs(os.path.expandvars(os.path.expanduser(x))):
                    self.note(f'fence.agents[{i}].writes: "{x}" is not a full path: left out.')
                    continue
                writes.append(os.path.normpath(os.path.expandvars(os.path.expanduser(x))))
            drives = {}
            for letter, target in (a.get('drives') or {}).items() if isinstance(a.get('drives'), dict) else []:
                d = str(letter).strip().upper().rstrip('\\/')
                d += '' if d.endswith(':') else ':'
                if not re.fullmatch(r'[A-Z]:', d) or not isinstance(target, str) or not os.path.isabs(
                        os.path.expandvars(os.path.expanduser(target))):
                    self.note(f'fence.agents[{i}].drives: "{letter}" is not a drive letter for a full path: left out.')
                    continue
                drives[d] = full(target)
            sets = agents.declared(a.get('settings'), self.note, f'fence.agents[{i}].settings')
            for x in sorted(set(re.findall(r'<<setting:([^<>]*)>>', json.dumps([start, env, files]))) - set(sets)):
                self.note(f'fence.agents[{i}] ({name}) has <<setting:{x}>> in its files, but no such setting in its '
                          '"settings": it is left as it is.')
            found.append({'id': ident, 'name': name, 'start': list(start), 'home': home, 'env': env, 'files': files,
                          'ready': _text(a.get('ready')) or '/api/sessions?limit=1', 'wait': wait,
                          'allow': _list(a.get('allow')), 'links': links,
                          'reads': [full(x) for x in _list(a.get('reads'))], 'writes': writes, 'drives': drives,
                          'settings': sets})
        off = [limits.norm(x) for x in _list(f.get('off_limits'))]      # (by their words: never opened, no link followed)
        tops = [full(x) for x in _list(f.get('read'))]
        top = tops[0] if tops else ''
        see = None
        if isinstance(f.get('see'), list):
            see = []
            for n in _list(f.get('see')):
                n = n.replace('/', '\\' if os.name == 'nt' else '/').strip('\\/')
                if not n or os.path.isabs(n) or ':' in n or '..' in re.split(r'[\\/]', n):
                    self.note(f'fence.see: "{n}" is not a folder in the top folder: left out.')
                elif n not in see:
                    see.append(n)
        lim = limits.Limits(off)
        if top and lim.off(top):
            self.note('fence.read: the top folder is one of fence.off_limits: agents get no folder to read.')
            tops, top, see = [], '', None
        if lim.off(write) or lim.holds(write):
            self.note('fence.write: the work folder is (or holds) one of fence.off_limits: the fence is off.')
            return None
        read = ([os.path.join(top, n) for n in see if not lim.off(os.path.join(top, n))] if see is not None and top
                else [r for r in tops if not lim.off(r)])
        return {'write': full(write), 'read': read, 'top': top, 'see': see, 'off_limits': off,
                'required': f.get('required') is not False, 'agents': found}

    def note(self, line):
        if line not in self.problems:
            self.problems.append(line)

    def summary(self):
        e, ln = self.endpoints(), self.launchers()
        parts = [f'{len(e)} endpoint{"s" if len(e) != 1 else ""}', f'{len(ln)} launcher{"s" if len(ln) != 1 else ""}']
        if self.skills():
            parts.append('skills')
        if self.pictures():
            parts.append('pictures')
        return ', '.join(parts)
