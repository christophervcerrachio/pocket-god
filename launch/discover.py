"""What this computer already has, found for PocketGod: on its first start (when it makes its settings), and whenever
"find" is typed in its window.

  Model servers: whatever answers OpenAI's API (GET /v1/models, a list of models) on 127.0.0.1, on the ports model
  servers usually take (MODEL_PORTS). Each is added to the settings as an endpoint (kind chat), named by the model it
  serves first: one the phone can talk to, and PocketGod's own agent can think with. One already in the settings (the
  same address) is left as it is.
  Agents' servers: whatever answers an agent's chats and runs (GET /api/sessions: the answer, or a key asked for) on
  the ports such servers usually take (AGENT_PORTS). Only told, never added: the phone uses an agent inside the fence,
  which PocketGod starts itself (docs/fence.md).
  Tailscale: this computer's name on the tailnet (what the phone's app asks for), and whether Tailscale Serve hands
  https://<that name>/pocket-god to PocketGod's door, with the command that makes it so when it doesn't.

Python's standard library only. Every look is quick (under a second a port, all ports at once), and finding nothing
is no trouble: the settings can always be written by hand (docs/pc-side.md, docs/setup-for-agents.md).
"""

import http.client
import json
import os
import shutil
import subprocess
import threading

MODEL_PORTS = (8080, 8000, 1234, 11434, 1337, 5000, 5001, 8081, 8082, 8888, 3000)
AGENT_PORTS = (8642, 8643, 8644)
PATH = '/pocket-god'


def ask(port, path, timeout=0.8):
    """(http status or 0, its JSON or None) of a GET to 127.0.0.1:port."""
    try:
        c = http.client.HTTPConnection('127.0.0.1', port, timeout=timeout)
        c.request('GET', path, headers={'Accept': 'application/json'})
        r = c.getresponse()
        body = r.read(400_000)
        c.close()
    except (OSError, http.client.HTTPException):
        return 0, None
    try:
        return r.status, json.loads(body.decode('utf-8', 'replace'))
    except ValueError:
        return r.status, None


def find(skip_ports=()):
    """{'models': [{'name', 'url', 'models'}], 'agents': [{'url', 'key'}]}: what answers on this computer's usual
    ports, less skip_ports (PocketGod's own, and what the settings already have)."""
    found = {'models': [], 'agents': []}
    lock = threading.Lock()

    def model(port):
        status, data = ask(port, '/v1/models')
        if status != 200 or not isinstance(data, dict) or not isinstance(data.get('data'), list):
            return
        ids = [m.get('id') for m in data['data'] if isinstance(m, dict) and isinstance(m.get('id'), str)]
        name = f'{ids[0]} (port {port})' if ids else f'Models on port {port}'
        with lock:
            found['models'].append({'name': name, 'url': f'http://127.0.0.1:{port}', 'models': ids, 'port': port})

    def agent(port):
        status, data = ask(port, '/api/sessions?limit=1')
        if status in (401, 403) or (status == 200 and isinstance(data, (dict, list))):
            with lock:
                found['agents'].append({'url': f'http://127.0.0.1:{port}', 'key': status in (401, 403), 'port': port})

    looks = [threading.Thread(target=model, args=(p,)) for p in MODEL_PORTS if p not in skip_ports]
    looks += [threading.Thread(target=agent, args=(p,)) for p in AGENT_PORTS if p not in skip_ports]
    for t in looks:
        t.start()
    for t in looks:
        t.join(5)
    for kind in found.values():
        kind.sort(key=lambda f: f['port'])
    return found


def add(path, models):
    """The model servers found, added to the settings file as endpoints: the names of those added."""
    try:
        data = json.load(open(path, encoding='utf-8-sig'))
    except (OSError, ValueError):
        return []
    if not isinstance(data, dict):
        return []
    endpoints = data.get('endpoints') if isinstance(data.get('endpoints'), list) else []
    have = {str(e.get('url', '')).rstrip('/') for e in endpoints if isinstance(e, dict)}
    added = []
    for m in models:
        if m['url'] in have:
            continue
        endpoints.append({'name': m['name'], 'url': m['url'], 'kind': 'chat'})
        added.append(m['name'])
    if not added:
        return []
    data['endpoints'] = endpoints
    temp = path + '.new'
    with open(temp, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(data, f, indent=2)
        f.write('\n')
    os.replace(temp, path)
    return added


# ---- Tailscale

def tailscale():
    """The tailscale command: on the PATH, or where its installers put it."""
    for c in (shutil.which('tailscale'), r'C:\Program Files\Tailscale\tailscale.exe', r'C:\Tailscale\tailscale.exe',
              '/Applications/Tailscale.app/Contents/MacOS/Tailscale'):
        if c and os.path.isfile(c):
            return c
    return None


def _json(cli, *args):
    try:
        r = subprocess.run([cli, *args], capture_output=True, text=True, timeout=8,
                           creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        return json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def tailnet(port):
    """{'cli', 'host', 'served', 'command'}: this computer's name on the tailnet (None when Tailscale isn't running
    here), whether Serve hands https://<host>/pocket-god to 127.0.0.1:<port> (None when it can't be told), and the
    command that makes it so."""
    cli = tailscale()
    out = {'cli': cli, 'host': None, 'served': None,
           'command': f'tailscale serve --bg --set-path={PATH} {port}'}
    if not cli:
        return out
    status = _json(cli, 'status', '--json') or {}
    me = status.get('Self') if isinstance(status, dict) else None
    host = (me or {}).get('DNSName') if isinstance(me, dict) else None
    out['host'] = host.rstrip('.') if isinstance(host, str) and host else None
    serve = _json(cli, 'serve', 'status', '--json')
    if isinstance(serve, dict):
        out['served'] = False
        for site in (serve.get('Web') or {}).values():
            handlers = (site or {}).get('Handlers') or {}
            proxy = str((handlers.get(PATH) or {}).get('Proxy') or '')
            if proxy.rstrip('/').endswith(f':{port}'):
                out['served'] = True
    return out


def tell(port, say):
    """Tailscale, as the window tells it at each start."""
    t = tailnet(port)
    if not t['cli']:
        say('Tailscale isn\'t on this computer (or not where it is usually put): install it (tailscale.com/download) '
            'and sign in, on this computer and on your phone, then open PocketGod again.')
        return t
    if not t['host']:
        say('Tailscale is here but not connected: sign in to it (its icon by the clock), then open PocketGod again.')
        return t
    say(f'This computer on your tailnet: https://{t["host"]}  (the address PocketGod\'s app on your phone asks for)')
    if t['served']:
        say(f'Tailscale Serve hands https://{t["host"]}{PATH} to PocketGod: your phone can reach it.')
    elif t['served'] is None:
        say(f'(Whether Tailscale Serve hands {PATH} to PocketGod couldn\'t be read here. If your phone can\'t reach it: '
            f'once, in a terminal opened as administrator, {t["command"]})')
    else:
        say(f'Tailscale Serve doesn\'t hand {PATH} to PocketGod yet: once, in a terminal opened as administrator, type\n'
            f'  {t["command"]}\n  (Tailscale may ask you to turn on HTTPS for your tailnet first: its message says '
            'where.)')
    return t
