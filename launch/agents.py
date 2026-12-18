"""What the phone may change of each agent, in Settings > Agents: its commands (ask about them, or allow them all), its
tools, the commands it refuses, and how long Allow once waits for an answer; and, for every agent alike (0.0.25), what
it may use on the phone itself (PHONE: its files, its shell, location, sensors, web requests, the camera, the
microphone, notifications, opening links and files, each Off, Ask or On), which the door holds it to (phone.py) and
which never starts one of them again.

What each agent has to set is declared: PocketGod's own agent's here (own()), a fenced agent's by its recipe, which
the setup carries into its entry in the settings (fence.agents[].settings). The phone's choices are kept in
agents.json in PocketGod's folder, beside pocket-god.json and never in it (that file is the owner's: the setup's or
written by hand). They win over the defaults; "Use the usual settings" on the phone takes them away.

What they become: for a fenced agent, the text of each <<setting:ID>> in its files, env and start, filled in at its
start (the door starts it again with them once it is idle: serve.py); for PocketGod's own agent, its settings from its
next run (harness.py).

A declaration (JSON; its settings shown in the order given):

    "settings": {
      "commands": {"kind": "pick", "name": "Commands", "about": "...", "default": "ask",
                   "picks": {"ask": {"name": "Ask about risky ones", "gives": "manual"},
                             "all": {"name": "Allow all", "gives": "'off'"}}},
      "tools":    {"kind": "switches", "name": "Its tools", "gives": "off",
                   "switches": {"terminal": "Commands", "file": "Files"}, "default_off": [], "always_off": ["memory"]},
      "refuses":  {"kind": "list", "name": "Commands it refuses", "default": ["*rm -r*"]},
      "wait":     {"kind": "seconds", "name": "Allow once waits", "picks": [60, 300, 900, 3600], "default": 300}
    }

pick: one of its picks; <<setting:ID>> is that pick's "gives", as written (quoted as its file needs it). switches:
which of its switches are on; <<setting:ID>> is a JSON list (a YAML list too) of those off with always_off ("gives":
"off", the default), or of those on ("on"). list: lines of words, at most 100 of 200 characters each; <<setting:ID>>
is them as a JSON list. seconds: one of its picks; <<setting:ID>> is the number. levels (0.0.25): for each of its
items, one of the levels that item takes, as {"items": {id: {"name", "default", "levels": [...]}}, "levels": {id:
name}}; its value {item: level}; <<setting:ID>> is that as JSON.
"""

import fnmatch
import json
import os
import re
import threading

import phone as phonefiles

KINDS = ('pick', 'switches', 'list', 'seconds', 'levels')
ID = re.compile(r'^[a-z][a-z0-9_-]{0,39}$')
SWITCH = re.compile(r'^[A-Za-z0-9_.:-]{1,64}$')
MAX_LINES, MAX_LINE = 100, 200
WAITS = [60, 300, 900, 3600]

# The commands PocketGod's own agent refuses unless its settings (harness.refuses) or the phone say otherwise: those
# that delete a folder's whole contents or a drive's, in cmd, PowerShell and a Unix shell.
REFUSES = ['*rm -r*', '*rm -fr*', '*rmdir /s*', '*rd /s*', '*del /s*', '*remove-item*-recurse*', '*format-volume*',
           '*diskpart*']
GROUP_NAMES = {'files': 'Reading files', 'write': 'Writing files', 'skills': 'Skills', 'web': 'Web pages',
               'commands': 'Commands', 'phone': 'The phone'}


def _text(v):
    return v.strip() if isinstance(v, str) else ''


def lines(v):
    """(the lines, or None, why not) of a list setting's value: each trimmed, none empty or repeated."""
    if not isinstance(v, list):
        return None, 'a list of lines'
    out = []
    for x in v:
        if not isinstance(x, str):
            return None, 'lines of words'
        x = ' '.join(x.split())
        if not x:
            continue
        if len(x) > MAX_LINE:
            return None, f'lines of {MAX_LINE} characters at most'
        if x not in out:
            out.append(x)
    if len(out) > MAX_LINES:
        return None, f'{MAX_LINES} lines at most'
    return out, ''


def declared(raw, note=lambda line: None, where='settings'):
    """A declaration made sound: {id: setting}, in its order; anything wrong in it left out, and said (note)."""
    out = {}
    if raw is None:
        return out
    if not isinstance(raw, dict):
        note(f'{where} is not a JSON object: left out.')
        return out
    for sid, s in raw.items():
        sid = str(sid)
        if not (ID.match(sid) and isinstance(s, dict) and s.get('kind') in KINDS):
            note(f'{where}.{sid}: not a setting (an id of small letters, with a "kind": {", ".join(KINDS)}): left out.')
            continue
        kind = s['kind']
        d = {'id': sid, 'kind': kind, 'name': _text(s.get('name')) or sid, 'about': _text(s.get('about'))}
        if kind == 'pick':
            picks = s.get('picks') if isinstance(s.get('picks'), dict) else {}
            d['picks'] = [{'id': str(k), 'name': _text(p.get('name')) or str(k), 'gives': str(p.get('gives', k))}
                          for k, p in picks.items() if ID.match(str(k)) and isinstance(p, dict)]
            ids = [p['id'] for p in d['picks']]
            if len(ids) < 2:
                note(f'{where}.{sid}: a pick needs two picks at least: left out.')
                continue
            d['default'] = s['default'] if s.get('default') in ids else ids[0]
        elif kind == 'switches':
            sw = s.get('switches') if isinstance(s.get('switches'), dict) else {}
            d['switches'] = [{'id': str(k), 'name': _text(n) or str(k)} for k, n in sw.items() if SWITCH.match(str(k))]
            ids = [x['id'] for x in d['switches']]
            if not ids:
                note(f'{where}.{sid}: no switches: left out.')
                continue
            off = s.get('default_off') if isinstance(s.get('default_off'), list) else []
            d['default'] = [x for x in ids if x not in off]
            d['always_off'] = [x for x in (s.get('always_off') or []) if isinstance(x, str) and SWITCH.match(x)
                               and x not in ids] if isinstance(s.get('always_off'), list) else []
            d['gives'] = 'on' if s.get('gives') == 'on' else 'off'
        elif kind == 'levels':
            names = s.get('levels') if isinstance(s.get('levels'), dict) else {}
            d['levels'] = [{'id': str(k), 'name': _text(n) or str(k)} for k, n in names.items() if ID.match(str(k))]
            known = [x['id'] for x in d['levels']]
            raw_items = s.get('items') if isinstance(s.get('items'), dict) else {}
            d['items'] = []
            for k, it in raw_items.items():
                if not (ID.match(str(k)) and isinstance(it, dict)):
                    continue
                lv = it.get('levels')
                ways = [x for x in (lv if isinstance(lv, list) else known) if x in known]
                if not ways:
                    continue
                d['items'].append({'id': str(k), 'name': _text(it.get('name')) or str(k), 'levels': ways,
                                   'default': it['default'] if it.get('default') in ways else ways[0]})
            if len(known) < 2 or not d['items']:
                note(f'{where}.{sid}: levels need two levels and an item at least: left out.')
                continue
            d['default'] = {x['id']: x['default'] for x in d['items']}
        elif kind == 'list':
            got, why = lines(s.get('default', []))
            if got is None:
                note(f'{where}.{sid}: its default is not {why}: an empty list is used.')
            d['default'] = got or []
        else:
            picks = [x for x in s.get('picks') or [] if isinstance(x, int) and not isinstance(x, bool)
                     and 1 <= x <= 86400] if isinstance(s.get('picks'), list) else []
            default = s.get('default')
            if not (isinstance(default, int) and not isinstance(default, bool) and 1 <= default <= 86400):
                default = picks[0] if picks else None
            if default is None:
                note(f'{where}.{sid}: no seconds to pick from: left out.')
                continue
            d['picks'] = sorted(set(picks) | {default})
            d['default'] = default
        out[sid] = d
    return out


def clean(s, v):
    """(True, the value made sound) or (False, what it should be) of a value the phone sent for setting s."""
    kind = s['kind']
    if kind == 'pick':
        ids = [p['id'] for p in s['picks']]
        return (True, v) if v in ids else (False, 'one of ' + ', '.join(ids))
    if kind == 'switches':
        ids = [x['id'] for x in s['switches']]
        if not (isinstance(v, list) and all(isinstance(x, str) and x in ids for x in v)):
            return False, 'a list of the switches that are on, of ' + ', '.join(ids)
        return True, [x for x in ids if x in v]
    if kind == 'list':
        got, why = lines(v)
        return (True, got) if got is not None else (False, why)
    if kind == 'levels':
        items = {x['id']: x for x in s['items']}
        if not (isinstance(v, dict) and all(k in items and x in items[k]['levels'] for k, x in v.items())):
            return False, 'for each of ' + ', '.join(items) + ', one of its levels (' + ', '.join(
                x['id'] for x in s['levels']) + ')'
        return True, {k: v.get(k, it['default']) for k, it in items.items()}
    ok = isinstance(v, int) and not isinstance(v, bool) and v in s['picks']
    return (True, v) if ok else (False, 'one of ' + ', '.join(str(x) for x in s['picks']) + ' (seconds)')


def value(s, chosen):
    """The setting's value: the phone's choice when it is still one it can be, else the default."""
    if chosen is None:
        return s['default']
    ok, v = clean(s, chosen)
    return v if ok else s['default']


def texts(decl, chosen):
    """{'setting:ID': its text}, for a fenced agent's <<setting:ID>>."""
    out = {}
    for sid, s in decl.items():
        v = value(s, chosen.get(sid))
        if s['kind'] == 'pick':
            text = next(p['gives'] for p in s['picks'] if p['id'] == v)
        elif s['kind'] == 'switches':
            off = [x['id'] for x in s['switches'] if x['id'] not in v]
            text = json.dumps(v if s['gives'] == 'on' else s['always_off'] + off)
        elif s['kind'] in ('list', 'levels'):
            text = json.dumps(v)
        else:
            text = str(v)
        out['setting:' + sid] = text
    return out


def view(decl, chosen):
    """The settings as the phone shows them: each with its value, and whether the phone changed it."""
    out = []
    for sid, s in decl.items():
        v = value(s, chosen.get(sid))
        row = {'id': sid, 'kind': s['kind'], 'name': s['name'], 'about': s['about'], 'value': v,
               'default': s['default'], 'changed': v != s['default']}
        if s['kind'] == 'pick':
            row['picks'] = [{'id': p['id'], 'name': p['name']} for p in s['picks']]
        elif s['kind'] == 'switches':
            row['switches'] = s['switches']
        elif s['kind'] == 'seconds':
            row['picks'] = s['picks']
        elif s['kind'] == 'levels':
            row['items'] = [{'id': x['id'], 'name': x['name'], 'levels': x['levels']} for x in s['items']]
            row['levels'] = s['levels']
        out.append(row)
    return out


def words(s, v):
    """A value in words, for PocketGod's window."""
    if s['kind'] == 'pick':
        return next((p['name'] for p in s['picks'] if p['id'] == v), str(v))
    if s['kind'] == 'switches':
        on = [x['name'] for x in s['switches'] if x['id'] in v]
        return ', '.join(on) + ' on' if on else 'all off'
    if s['kind'] == 'seconds':
        return minutes(v)
    if s['kind'] == 'levels':
        names = {x['id']: x['name'] for x in s['levels']}
        return ', '.join(f"{x['name']} {names.get(v.get(x['id']), v.get(x['id']))}" for x in s['items'])
    return f'{len(v)} line{"s" if len(v) != 1 else ""}'


def minutes(n):
    if n % 3600 == 0:
        return f'{n // 3600} hour' + ('s' if n != 3600 else '')
    if n % 60 == 0:
        return f'{n // 60} minute' + ('s' if n != 60 else '')
    return f'{n} seconds'


def refused(patterns, command):
    """The first pattern a command matches (fnmatch, whatever the case, spaces counted as one), or ''."""
    cmd = ' '.join(str(command or '').split()).lower()
    for p in patterns:
        if fnmatch.fnmatchcase(cmd, ' '.join(p.split()).lower()):
            return p
    return ''


# What every agent may use on the phone (0.0.25): phone.py's items, each Off, Ask or On; the door holds each agent to
# its own (serve.py), and a change never starts one again.
PHONE = declared({'phone': {
    'kind': 'levels', 'name': 'On this phone',
    'about': 'While PocketGod is open on your phone. Ask: the phone asks you each time (Always there makes it On). '
             'Opening a file shows your share list, and a photo is always yours to take.',
    'levels': {'off': 'Off', 'ask': 'Ask', 'on': 'On'},
    'items': {k: {'name': n, 'default': d, 'levels': list(w)} for k, (n, d, w) in phonefiles.ITEMS.items()}}})


def with_phone(decl):
    """Each agent's declaration with what it may use on the phone after its own settings."""
    return dict(decl, **PHONE)


def own(c):
    """PocketGod's own agent's declaration, its defaults those of its settings (harness: ask, tools, refuses, wait)."""
    ask = {'ask': {'name': 'Ask about each one'}, 'all': {'name': 'Allow all'}}
    return declared({
        'commands': {'kind': 'pick', 'name': 'Commands', 'picks': ask,
                     'default': 'ask' if 'commands' in c['ask'] else 'all',
                     'about': 'They run in its work folder, and can change nothing outside it.'},
        'web': {'kind': 'pick', 'name': 'Web pages', 'picks': ask, 'default': 'ask' if 'web' in c['ask'] else 'all'},
        'tools': {'kind': 'switches', 'name': 'Its tools', 'switches': GROUP_NAMES,
                  'default_off': [g for g in GROUP_NAMES if g not in c['tools']]},
        'refuses': {'kind': 'list', 'name': 'Commands it refuses', 'default': c['refuses'],
                    'about': 'Never run, even with Allow all. * stands for any words: *rm -r* refuses every command '
                             'with rm -r in it.'},
        'wait': {'kind': 'seconds', 'name': 'Allow once waits', 'picks': WAITS, 'default': c['wait'],
                 'about': "With no answer by then, the command isn't run."},
    })


def with_choices(c, chosen):
    """PocketGod's own agent's settings with the phone's choices in them."""
    d = own(c)
    v = {sid: value(s, chosen.get(sid)) for sid, s in d.items()}
    ask = [g for g in c['ask'] if g not in ('commands', 'web')] + [g for g in ('commands', 'web') if v[g] == 'ask']
    return dict(c, ask=ask, tools=v['tools'], refuses=v['refuses'], wait=v['wait'],
                phone=value(PHONE['phone'], chosen.get('phone')))


class Choices:
    """agents.json in PocketGod's folder: {"agents": {agent id: {setting id: value}}}, read again each time (it is
    small), written whole."""

    def __init__(self, folder):
        self.path = os.path.join(folder, 'agents.json')
        self.lock = threading.Lock()

    def all(self):
        try:
            data = json.load(open(self.path, encoding='utf-8'))
        except (OSError, ValueError):
            return {}
        got = data.get('agents') if isinstance(data, dict) else None
        return got if isinstance(got, dict) else {}

    def of(self, agent):
        got = self.all().get(agent)
        return got if isinstance(got, dict) else {}

    def put(self, agent, sid, v):
        with self.lock:
            data = self.all()
            data.setdefault(agent, {})[sid] = v
            self.write(data)

    def clear(self, agent):
        with self.lock:
            data = self.all()
            if data.pop(agent, None) is not None:
                self.write(data)

    def write(self, data):
        tmp = self.path + '.new'
        with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
            json.dump({'about': "The phone's choices in Settings > Agents (agents.py): they win over the settings'.",
                       'agents': data}, f, indent=1)
        os.replace(tmp, self.path)
