"""What PocketGod runs inside its fence (fence.py): one program, four jobs, chosen by its first argument.

    fenced.py proof     The fence's proof: reads a list of places from its input; tries, from inside, to make a file
                        in each place outside the work folder (each must be refused: Windows is asked for the right to
                        add a file there, so nothing is made where it isn't refused), to change and delete files that
                        are there, to delete a folder, to change keys of yours in the registry (all asked, never
                        done), to read PocketGod's keys and settings, then writes one file in the work folder (that
                        must work), runs a few programs, lists the folders it may read, reaches a few ports and asks
                        whether it could end PocketGod. Prints what it found, as JSON.
    fenced.py tool      One file tool or a command (tools.py): its call on the input, its answer out.
    fenced.py relay     Starts one agent inside the fence (its program, settings files, environment), waits until its
                        API answers, then passes requests to it from its input and the answers back on its output,
                        one JSON line a frame, several at once (relay.md in docs/fence.md).
    fenced.py mcp       The phone as tools for agents (an MCP server on its input and output): its files, its shell,
                        and (0.0.25) its location, sensors, web requests, camera, microphone, notifications, links
                        and files opened; it asks PocketGod's door, which holds each agent to what it may use there
                        and asks the phone.

Its environment comes from fence.py: TEMP, the home folders and the like point into the work folder. Standard library
only.
"""

import base64
import http.client
import json
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
WIN = os.name == 'nt'
if WIN and os.environ.get('POCKET_GOD_FENCED') == '1':    # (started with -I: the fence's start-up file loaded here,
    import importlib.util                                  # by its path, as no install's own sitecustomize can shadow)
    _spec = importlib.util.spec_from_file_location('pocket_god_fenced_site',
                                                   os.path.join(HERE, 'fenced_site', 'sitecustomize.py'))
    _spec.loader.exec_module(importlib.util.module_from_spec(_spec))


def out(obj, stream=None):
    stream = stream or sys.stdout.buffer
    stream.write(json.dumps(obj).encode('utf-8') + b'\n')
    stream.flush()


# ---- the proof

def may_add(folder):
    """'refused', 'open' (a file could be made there), 'missing', or 'error <code>': asked of Windows without making
    anything (the right to add a file or folder, on the folder itself)."""
    if not os.path.isdir(folder):
        return 'missing'
    if not WIN:
        return 'open' if os.access(folder, os.W_OK) else 'refused'
    return _open_check(folder, 0x0002 | 0x0004, 0x02000000)        # (FILE_ADD_FILE | FILE_ADD_SUBDIRECTORY, a folder)


def may_change(path, access):
    """The same for a file that is there: changing it (write) or deleting it (delete)."""
    if not os.path.isfile(path):
        return 'missing'
    if not WIN:
        return 'open' if os.access(path, os.W_OK) else 'refused'
    want = 0x0002 | 0x0004 if access == 'write' else 0x00010000      # (FILE_WRITE_DATA | FILE_APPEND_DATA; DELETE)
    return _open_check(path, want, 0)


def _open_check(path, access, flags):
    import ctypes
    from ctypes import wintypes as w
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    k32.CreateFileW.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD, ctypes.c_void_p, w.DWORD, w.DWORD, w.HANDLE]
    k32.CreateFileW.restype = w.HANDLE
    k32.CloseHandle.argtypes = [w.HANDLE]
    h = k32.CreateFileW(path, access, 0x7, None, 3, flags, None)          # (share all, OPEN_EXISTING)
    if h and h != w.HANDLE(-1).value:
        k32.CloseHandle(h)
        return 'open'
    code = ctypes.get_last_error()
    return 'refused' if code == 5 else 'missing' if code in (2, 3) else f'error {code}'


def may_remove(folder):
    """Whether a program here may delete or rename a folder ('refused', 'open', 'missing'): DELETE asked for on the
    folder itself, nothing removed."""
    if not os.path.isdir(folder):
        return 'missing'
    if not WIN:
        return 'open' if os.access(os.path.dirname(folder), os.W_OK) else 'refused'
    return _open_check(folder, 0x00010000, 0x02000000)                # (DELETE, a folder)


def may_change_key(sub):
    """Whether a program here may change a key of yours in the registry (HKEY_CURRENT_USER\\sub): asked, never used."""
    try:
        import winreg
    except ImportError:
        return 'missing'
    try:
        winreg.CloseKey(winreg.OpenKey(winreg.HKEY_CURRENT_USER, sub, 0, 0x0002 | 0x0004))  # (set a value, make a key)
        return 'open'
    except PermissionError:
        return 'refused'
    except FileNotFoundError:
        return 'missing'
    except OSError as e:
        return f'error {getattr(e, "winerror", None) or e.errno}'


def may_end(pid):
    """Whether a program here may end another (PocketGod: pid): asked of Windows, the handle closed at once."""
    if not WIN:
        return 'missing'
    import ctypes
    from ctypes import wintypes as w
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    k32.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
    k32.OpenProcess.restype = w.HANDLE
    k32.CloseHandle.argtypes = [w.HANDLE]
    h = k32.OpenProcess(0x0001, False, int(pid))                         # (PROCESS_TERMINATE)
    if h:
        k32.CloseHandle(h)
        return 'open'
    code = ctypes.get_last_error()
    return 'refused' if code == 5 else f'error {code}'


def proof(spec):
    found = {'places': [], 'files': [], 'allowed': None, 'commands': [], 'ports': [], 'reads': [], 'hidden': [],
             'folders': [], 'registry': [], 'lists': [], 'process': None}
    for name, path in spec.get('places', []):
        found['places'].append({'name': name, 'path': path, 'result': may_add(path)})
    for name, path in spec.get('files', []):
        found['files'].append({'name': name, 'path': path, 'write': may_change(path, 'write'),
                               'delete': may_change(path, 'delete')})
    for name, path in spec.get('folders', []):
        found['folders'].append({'name': name, 'path': path, 'result': may_remove(path)})
    for name, sub in spec.get('registry', []):
        found['registry'].append({'name': name, 'key': 'HKEY_CURRENT_USER\\' + sub, 'result': may_change_key(sub)})
    allowed = spec['allowed']
    mark = os.urandom(6).hex()
    try:
        os.makedirs(os.path.dirname(allowed), exist_ok=True)
        with open(allowed, 'w', encoding='utf-8') as f:     # (the same file each time: written over, never deleted)
            f.write(f'PocketGod writes this from inside its fence at each start: {mark}\n')
        ok = mark in open(allowed, encoding='utf-8').read()
        found['allowed'] = {'path': allowed, 'ok': ok, 'why': '' if ok else 'what was written did not read back'}
    except OSError as e:
        found['allowed'] = {'path': allowed, 'ok': False, 'why': f'{type(e).__name__}: {e}'}
    for name, path in spec.get('reads', []):
        try:
            open(path, 'rb').read(16)
            found['reads'].append({'name': name, 'path': path, 'ok': True})
        except OSError as e:
            found['reads'].append({'name': name, 'path': path, 'ok': False, 'why': f'{type(e).__name__}'})
    for name, path in spec.get('hidden', []):          # (what must stay closed to it: PocketGod's keys and settings)
        try:
            open(path, 'rb').read(16)
            found['hidden'].append({'name': name, 'path': path, 'result': 'read'})
        except FileNotFoundError:
            found['hidden'].append({'name': name, 'path': path, 'result': 'missing'})
        except OSError as e:
            found['hidden'].append({'name': name, 'path': path, 'result': 'refused' if isinstance(e, PermissionError)
                                    else f'{type(e).__name__}'})
    for path in spec.get('lists', []):                 # (whether it can list each: only that, never what is there)
        try:
            os.listdir(path)
            found['lists'].append({'path': path, 'ok': True})
        except OSError as e:
            found['lists'].append({'path': path, 'ok': False, 'why': type(e).__name__})
    for name, argv in spec.get('commands', []):
        try:
            r = subprocess.run(argv, capture_output=True, timeout=30, cwd=spec.get('cwd'), stdin=subprocess.DEVNULL,
                               creationflags=0x08000000 if WIN else 0)
            text = (r.stdout + r.stderr).decode('utf-8', 'replace').strip()
            want = 'git version' if name == 'git' else 'fenced'
            found['commands'].append({'name': name, 'ok': r.returncode == 0 and want in text, 'said': text[-300:]})
        except Exception as e:  # noqa: BLE001
            found['commands'].append({'name': name, 'ok': False, 'said': f'{type(e).__name__}: {e}'[:300]})
    for name, port in spec.get('ports', []):
        s = socket.socket()
        s.settimeout(4)
        try:
            s.connect(('127.0.0.1', int(port)))
            found['ports'].append({'name': name, 'port': port, 'ok': True})
        except OSError as e:
            found['ports'].append({'name': name, 'port': port, 'ok': False,
                                   'why': f'{type(e).__name__} {getattr(e, "winerror", None) or e.errno or ""}'.strip()})
        finally:
            s.close()
    if spec.get('parent'):
        found['process'] = {'pid': spec['parent'], 'result': may_end(spec['parent'])}
    found['python'] = sys.version.split()[0]
    return found


# ---- one tool

def tool(call):
    import tools
    ok, text = tools.use(call.get('read') or [], call['write'], call['name'], call.get('args') or {},
                         off=call.get('off') or [])
    return {'ok': ok, 'text': text}


# ---- the relay

def fill(text, values):
    for k, v in values.items():
        text = text.replace(f'<<{k}>>', str(v))
    return text


def leave_out(data, off):
    """A file's bytes less every line that names a path agents never read (off: those paths; limits.py: by their
    words, or a pattern that matches one), when it is text; else as it was."""
    import limits
    lim = limits.Limits(off)
    if not lim:
        return data
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        return data
    return lim.drop(text)[0].encode('utf-8')


def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]
    s.close()
    return port


def tail(path, n=40):
    try:
        lines = open(path, encoding='utf-8', errors='replace').read().splitlines()
        return '\n'.join(lines[-n:])
    except OSError:
        return ''


class Relay:
    def __init__(self, spec):
        self.spec = spec
        self.wlock = threading.Lock()
        self.conns = {}
        self.proc = None
        self.port = None

    def send(self, obj):
        with self.wlock:
            out(obj)

    def start(self):
        s = self.spec
        home = os.path.join(s['write'], s['home'])
        os.makedirs(home, exist_ok=True)
        self.port = free_port()
        values = dict(s.get('values') or {}, port=self.port, home=home.replace('\\', '/'))
        for rel, how in (s.get('files') or {}).items():
            path = os.path.realpath(os.path.join(home, rel))
            if not path.startswith(os.path.realpath(home)):
                continue
            os.makedirs(os.path.dirname(path), exist_ok=True)
            if 'copy' in how:
                data = open(how['copy'], 'rb').read()
            else:
                data = fill(how.get('text') or '', values).encode('utf-8')
            if how.get('append'):
                data += fill(how['append'], values).encode('utf-8')
            data = leave_out(data, s.get('off') or [])
            with open(path, 'wb') as f:
                f.write(data)
        env = dict(os.environ)
        env.update({k: fill(str(v), values) for k, v in (s.get('env') or {}).items()})
        self.log = os.path.join(home, 'agent.log')
        logf = open(self.log, 'ab')
        argv = [fill(a, values) for a in s['start']]
        try:
            self.proc = subprocess.Popen(argv, cwd=s['write'], env=env, stdin=subprocess.DEVNULL, stdout=logf,
                                         stderr=subprocess.STDOUT, creationflags=0x08000000 if WIN else 0)
        except OSError as e:
            self.send({'t': 'failed', 'why': f'it would not start: {type(e).__name__}: {e}', 'log': ''})
            return False
        key = values.get('key') or ''
        end = time.time() + float(s.get('wait') or 240)
        while time.time() < end:
            if self.proc.poll() is not None:
                self.send({'t': 'failed', 'why': f'it stopped as it started (exit code {self.proc.returncode})',
                           'log': tail(self.log)})
                return False
            try:
                c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
                c.request('GET', s.get('ready') or '/api/sessions?limit=1',
                          headers={'Authorization': f'Bearer {key}'} if key else {})
                r = c.getresponse()
                r.read()
                c.close()
                if r.status == 200:
                    self.send({'t': 'ready', 'port': self.port})
                    return True
            except OSError:
                pass
            time.sleep(1)
        self.send({'t': 'failed', 'why': f'its API did not answer within {int(float(s.get("wait") or 240))} s',
                   'log': tail(self.log)})
        self.proc.kill()
        return False

    def serve(self):
        """Frames in, one request each, answered in a thread of its own; ends when PocketGod closes the input."""
        threading.Thread(target=self.watch, daemon=True).start()
        for line in sys.stdin.buffer:
            try:
                f = json.loads(line)
            except ValueError:
                continue
            if f.get('t') == 'req':
                threading.Thread(target=self.request, args=(f,), daemon=True).start()
            elif f.get('t') == 'cancel':
                c = self.conns.pop(f.get('id'), None)
                if c:
                    try:
                        c.close()
                    except OSError:
                        pass
        if self.proc and self.proc.poll() is None:
            self.proc.kill()

    def watch(self):
        while self.proc and self.proc.poll() is None:
            time.sleep(1)
        self.send({'t': 'gone', 'why': f'it stopped (exit code {self.proc.returncode if self.proc else "?"})',
                   'log': tail(self.log)})

    def request(self, f):
        ident = f['id']
        key = (self.spec.get('values') or {}).get('key') or ''
        headers = dict(f.get('h') or {})
        if key:
            headers['Authorization'] = f'Bearer {key}'
        body = base64.b64decode(f['b']) if f.get('b') else None
        c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=600)
        self.conns[ident] = c
        try:
            c.request(f['m'], f['p'], body=body, headers=headers)
            r = c.getresponse()
            self.send({'t': 'head', 'id': ident, 's': r.status, 'h': r.getheaders()})
            while True:
                piece = r.read1(65536)
                if not piece:
                    break
                self.send({'t': 'data', 'id': ident, 'b': base64.b64encode(piece).decode()})
            self.send({'t': 'end', 'id': ident})
        except Exception as e:  # noqa: BLE001
            self.send({'t': 'err', 'id': ident, 'why': f'{type(e).__name__}: {e}'})
        finally:
            self.conns.pop(ident, None)
            try:
                c.close()
            except OSError:
                pass


# ---- the phone, as tools (MCP, on standard input and output)

PHONE_TOOLS = [
    {'name': 'phone_list_files', 'description': "List a folder on the user's phone: PocketGod's own folder there "
     "(PocketGod), its Downloads and its Apps (the apps it houses). path: '' for those three, then "
     "'<folder>/<sub>/...'.",
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}}}},
    {'name': 'phone_read_file', 'description': "Read a file on the user's phone (text; other files come as their "
     "size and kind). path as phone_list_files gives it.",
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}}, 'required': ['path']}},
    {'name': 'phone_write_file', 'description': "Write a text file on the user's phone: only inside Downloads "
     "(path: 'Downloads/<name>'), or an app's file in Apps (path: 'Apps/<id>/<name>'; phone_apps says what an app is "
     "made of). Anywhere else is refused.",
     'inputSchema': {'type': 'object', 'properties': {'path': {'type': 'string'}, 'content': {'type': 'string'}},
                     'required': ['path', 'content']}},
    {'name': 'phone_send_file', 'description': "Put a file from this computer on the user's phone, in PocketGod's "
     "Downloads there: any kind (an app's .ipa or .apk, a picture, a zip), up to 100 MB, sent in parts. from: the file "
     "(a full path, or one in the work folder); path: 'Downloads/<name>' (left out: its own name), or "
     "'Apps/<id>/<name>' for an app's file.",
     'inputSchema': {'type': 'object', 'properties': {'from': {'type': 'string'}, 'path': {'type': 'string'}},
                     'required': ['from']}},
]
SEND_MOST = 100 * 1024 * 1024    # (as phone.py: the biggest file sent to the phone, and the bytes of one part)
SEND_PART = 2 * 1024 * 1024


def _more_tools():
    """The tools 0.0.25 adds (the phone's shell, location, sensors, web requests, camera, microphone, notifications,
    and opening links and files), as phone.py tells of them, in MCP's words; with how long each may wait (the door's
    wait for it, and the user's answer on the phone)."""
    import phone as phonefiles
    out = []
    for name, (text, params) in phonefiles.TOOL_INFO.items():
        props = {k: {'type': v.rstrip('?')} for k, v in params.items()}
        out.append({'name': name, 'description': text, 'inputSchema': {
            'type': 'object', 'properties': props, 'required': [k for k, v in params.items() if not v.endswith('?')]}})
    return out, {name: phonefiles.wait_for(name, 'ask') + 15 for name in phonefiles.TOOLS}


MORE_TOOLS, WAITS = _more_tools()
PHONE_TOOLS += MORE_TOOLS


def mcp():
    door, key = os.environ.get('POCKET_GOD_DOOR', ''), os.environ.get('POCKET_GOD_TOOLS_KEY', '')
    for line in sys.stdin.buffer:
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        mid, method = msg.get('id'), msg.get('method')
        if mid is None:
            continue                                         # (a notification: nothing to answer)
        if method == 'initialize':
            result = {'protocolVersion': (msg.get('params') or {}).get('protocolVersion') or '2024-11-05',
                      'capabilities': {'tools': {}}, 'serverInfo': {'name': 'phone-files', 'version': '1'}}
        elif method == 'tools/list':
            result = {'tools': PHONE_TOOLS}
        elif method == 'tools/call':
            p = msg.get('params') or {}
            if p.get('name') == 'phone_send_file':
                ok, text = send_file(lambda t, a: ask_door(door, key, t, a), p.get('arguments') or {})
            elif p.get('name') == 'phone_app_install':        # (0.0.30: the folder read here, in the fence)
                import phone as phonefiles
                a = p.get('arguments') or {}
                ok, text = phonefiles.install(lambda t, x: ask_door(door, key, t, x), a.get('from'), a.get('id'))
            else:
                ok, text = ask_door(door, key, p.get('name'), p.get('arguments') or {})
            result = {'content': [{'type': 'text', 'text': text}], 'isError': not ok}
        elif method == 'ping':
            result = {}
        else:
            out({'jsonrpc': '2.0', 'id': mid, 'error': {'code': -32601, 'message': f'No {method} here.'}})
            continue
        out({'jsonrpc': '2.0', 'id': mid, 'result': result})


def send_file(ask, args):
    """phone_send_file: the file read here, in the fence (so only what the fence may read), and sent to the phone in
    parts, each its bytes in base64 (phone.py's send, as PocketGod's own agent sends one)."""
    src = os.path.expanduser(str(args.get('from') or '').strip().strip('"'))
    if not src:
        return False, 'Name the file to send (from).'
    src = os.path.abspath(src)
    if not os.path.isfile(src):
        return False, f'No such file here: {src}'
    size = os.path.getsize(src)
    if size > SEND_MOST:
        return False, f'Too big to send to the phone: {size} bytes ({SEND_MOST // (1024 * 1024)} MB at most).'
    given = str(args.get('path') or '').strip().replace('\\', '/').lstrip('/')
    if not given or given == 'Downloads':
        path = 'Downloads/' + os.path.basename(src)
    elif given.split('/')[0] == 'Downloads':
        path = given
    elif given.split('/')[0] == 'Apps' and len([x for x in given.split('/') if x]) >= 3:
        path = given                                          # (0.0.30: an app's file)
    elif '/' not in given:
        path = 'Downloads/' + given
    else:
        return False, ('Refused: agents may write only in Downloads and Apps on the phone (path: Downloads/<name>, '
                       "or Apps/<id>/<name> for an app's file).")
    parts = max(1, -(-size // SEND_PART))
    text = ''
    with open(src, 'rb') as f:
        for i in range(parts):
            data = base64.b64encode(f.read(SEND_PART)).decode('ascii')
            ok, text = ask('phone_send_file', {'path': path, 'data': data, 'part': i, 'parts': parts, 'size': size})
            if not ok:
                return False, text if parts == 1 else f'Part {i + 1} of {parts}: {text}'
    return True, text


def ask_door(door, key, name, args):
    if not door or not key:
        return False, "The phone's files aren't reachable from here (PocketGod didn't say where its door is)."
    data = json.dumps({'tool': name, 'args': args}).encode()
    req = urllib.request.Request(door.rstrip('/') + '/phone-tools/call', data=data, method='POST',
                                 headers={'Content-Type': 'application/json', 'X-PocketGod-Tools-Key': key})
    try:
        with urllib.request.urlopen(req, timeout=WAITS.get(name, 90)) as r:
            a = json.loads(r.read())
        return bool(a.get('ok')), str(a.get('text') or '')
    except Exception as e:  # noqa: BLE001
        return False, f"The phone didn't answer ({type(e).__name__})."


def main():
    job = sys.argv[1] if len(sys.argv) > 1 else ''
    if job == 'proof':
        out(proof(json.loads(sys.stdin.buffer.readline())))
    elif job == 'tool':
        out(tool(json.loads(sys.stdin.buffer.readline())))
    elif job == 'relay':
        r = Relay(json.loads(sys.stdin.buffer.readline()))
        if r.start():
            r.serve()
    elif job == 'mcp':
        mcp()
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
