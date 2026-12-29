"""PocketGod's own agent on the computer: the loop that lets a model use tools, run here so it goes on while the phone
sleeps. The phone reaches it as one more agent (the chats-and-runs kind, docs/endpoints.md), at /e/harness/...

A message is a run: the chat so far, the tools and a short system prompt go to the model (the chat endpoint its
settings name, OpenAI-compatible, streamed); each tool it asks for is run here and what came back is sent to it;
that repeats until it answers without asking for a tool, or the step limit, or Stop. Every step is an event the phone
reads as it comes, and can read again from where it was.

Its settings (pocket-god.json, "harness"):
    {"name": "PocketGod", "model": "<a chat endpoint's id>", "read": ["<folder>", ...], "write": "<folder>",
     "tools": ["files", "write", "skills", "web", "commands"], "ask": ["commands", "web"], "steps": 40,
     "rules": ["<a rules file>", ...], "refuses": ["*rm -r*", ...], "wait": 300}
read: where its file tools may read (anywhere inside these). write: the one folder anything may write to. With a
fence in the settings (fence.py, the usual way on Windows) its file tools and commands run inside it, so Windows
itself refuses every write outside the fence's work folder, which is then its write folder, and its read folders the
fence's; it is off until the fence is proven. Without one: write_file checks the folder, and on Windows every command
runs as the fence runs its programs (0.0.18): with a write-restricted token whose one way to write is the write folder
(its own SID, let in there alone), at low trust (Windows' own lock, as browsers use for their sandboxes). The lock is
tried at each start (a write outside must fail; LocalLow and your temp folder must refuse a new file; a write inside
must work), or commands stay off. Elsewhere commands are off. phone: the user's phone (its files, PocketGod's own
folder there and its Downloads, the one place it may write; and, 0.0.25, its shell over those, its location, sensors,
web requests, camera, microphone, notifications, links and files opened), asked of the phone while PocketGod is open
on it, as far as the phone lets this agent (Settings > Agents > On this phone, kept by the door). ask: the tools
that wait for Allow once on the phone (commands and web pages by default: either can send out what was read). rules:
files whose text goes into its instructions, read at each message. refuses: the commands it never runs, asked or not
(patterns, * for any words, whatever the case: agents.py's list of those that delete whole folders when left out).
wait: the seconds Allow once waits; with no answer by then the command is not run (300). The phone changes tools, ask
(commands and web pages), refuses and wait in Settings > Agents (agents.py): its choices count from the next run.
Chats are kept in its folder (harness/), one file each. Standard library only.
"""

import html
import http.client
import ipaddress
import json
import os
import re
import subprocess
import sys
import threading
import time
import socket
import urllib.error
import urllib.parse
import urllib.request

import agents
import limits
import phone as phonefiles
import tools as filetools

WIN = os.name == 'nt'
MAX_READ = 100_000
# (0.0.35) Where a message from a plugin's chat was sent from (the page's appSituation): its plugin's name kept.
SITUATION = re.compile(r'<pocketgod-plugin\b[^>]*?\bname="([^"]*)"[^>]*>[\s\S]*?</pocketgod-plugin>\s*')
MAX_LINES = 2000
MAX_OUT = 20_000
KEEP_RUN = 300                     # seconds a finished run's events stay readable

TOOLS = {
    'list_files': ('files', 'List a folder: its files (with sizes) and folders. pattern: optional, like *.py.',
                   {'path': 'string', 'pattern': 'string?'}),
    'read_file': ('files', 'Read a text file. offset: first line (1 = the start); limit: how many lines (2000 at most).',
                  {'path': 'string', 'offset': 'integer?', 'limit': 'integer?'}),
    'search_files': ('files', 'Find text in the files under a folder (any case). pattern: which files, like *.md.',
                     {'path': 'string', 'text': 'string', 'pattern': 'string?'}),
    'write_file': ('write', 'Write a text file (made, or replaced whole). Only inside the write folder; a path without '
                            'a folder goes there.', {'path': 'string', 'content': 'string'}),
    'read_skill': ('skills', "Read one of the user's skills (its SKILL.md) by name, before following it.",
                   {'name': 'string'}),
    'fetch_url': ('web', 'Read a web page (http or https) as text.', {'url': 'string'}),
    'run_command': ('commands', 'Run a command on the computer (Windows: cmd). It starts in the write folder and can '
                                'write nowhere else; it may read anything.', {'command': 'string'}),
    'phone_list_files': ('phone', "List a folder on the user's phone: '' for its two (Downloads, PocketGod: "
                                  "PocketGod's own folder); then '<folder>/<sub>'.", {'path': 'string?'}),
    'phone_read_file': ('phone', "Read a file on the user's phone (text; other files: their kind and size). path as "
                                 'phone_list_files gives it.', {'path': 'string'}),
    'phone_write_file': ('phone', "Write a text file on the user's phone, only in Downloads (path 'Downloads/<name>') "
                                  "and, for an app PocketGod houses there, in Apps (path 'Apps/<id>/<name>': phone_apps "
                                  'says what an app is made of).', {'path': 'string', 'content': 'string'}),
    'phone_send_file': ('phone', "Put a file from the computer on the user's phone, in its Downloads: any kind (an app's "
                                 ".ipa or .apk, a picture, a zip), up to 100 MB. from: the file (where you may read); "
                                 "path: 'Downloads/<name>' (left out: its own name), or 'Apps/<id>/<name>' for an "
                                 "app's file.", {'from': 'string', 'path': 'string?'}),
    **{name: ('phone', text, params) for name, (text, params) in phonefiles.TOOL_INFO.items()},   # (0.0.25)
}


def schema(name):
    _, text, params = TOOLS[name]
    props = {k: {'type': v.rstrip('?')} for k, v in params.items()}
    return {'type': 'function', 'function': {'name': name, 'description': text, 'parameters': {
        'type': 'object', 'properties': props, 'required': [k for k, v in params.items() if not v.endswith('?')]}}}


def inside(path, root):
    path, root = os.path.normcase(os.path.realpath(path)), os.path.normcase(os.path.realpath(root))
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


def page_text(raw, kind):
    text = raw.decode('utf-8', 'replace')
    if 'html' in (kind or '') or text.lstrip()[:15].lower().startswith(('<!doctype', '<html')):
        text = re.sub(r'(?is)<(script|style|noscript)[^>]*>.*?</\1>', ' ', text)
        text = re.sub(r'(?i)<br\s*/?>|</(p|div|li|h[1-6]|tr)>', '\n', text)
        text = html.unescape(re.sub(r'<[^>]+>', ' ', text))
        text = re.sub(r'[ \t]+', ' ', text)
        text = re.sub(r'\n\s*\n+', '\n\n', text)
    return text.strip()


# ---- the lock for commands (Windows)

# Run by a locked command at each start (Lock.try_places): may it make a file in each place? Asked of Windows without
# making anything (fenced.may_add); its answer, one line of JSON.
LOCK_PLACES = """import json, sys
sys.path.insert(0, sys.argv[1])
import fenced
print(json.dumps({name: fenced.may_add(path) for name, path in json.load(open(sys.argv[2], encoding='utf-8'))}))
"""


class Lock:
    """Runs a command as the fence runs its programs (0.0.18; low trust alone before): with the fence's token
    (fence.Win.token, write-restricted, so a write needs this lock's own SID, or the session's or Everyone's, let in
    too, and the lock's SID is let into the write folder alone; at low trust, Windows' mandatory integrity control, the
    lock browsers' sandboxes use). It may read what the user can. Low trust alone left it every place Windows labels
    low (AppData\\LocalLow, the low temp folders); the token closes those. The write folder is labelled low
    (icacls /setintegritylevel (OI)(CI)low) and lets the lock's SID in, so it and everything made in it may be
    written. Each command runs in a job, so Stop or the time limit ends it and whatever it started; its temp files go
    to the write folder's .temp, and Python programs load the fence's sitecustomize (their private folders usable)."""

    def __init__(self, write, folder):
        self.write, self.folder = write, folder
        self.ok, self.why = False, ''
        self.sid = ''                             # (the lock's own SID: made once for this computer, kept in lock.json)
        self.starting = threading.Lock()          # (one start at a time: each pipe's end goes to its own process only)

    def own_sid(self):
        """The lock's own SID, made up once for this computer (as the fence's is) and kept in its folder's lock.json:
        its own, not the fence's, so fenced agents are not let into this write folder by it."""
        import fence
        path = os.path.join(self.folder, 'lock.json')
        try:
            sid = json.load(open(path, encoding='utf-8')).get('sid', '')
        except (OSError, ValueError):
            sid = ''
        if not re.fullmatch(r'S-1-5-21-\d+-\d+-\d+-1000', sid or ''):
            sid = fence.made_up_sid()
            os.makedirs(self.folder, exist_ok=True)
            with open(path, 'w', encoding='utf-8') as f:
                json.dump({'sid': sid, 'about': "PocketGod's own agent's lock: the SID let into its write folder"}, f)
        return sid

    def prepare(self):
        if not WIN:
            if os.environ.get('POCKET_GOD_TEST_COMMANDS') == '1':
                self.ok, self.why = True, 'test mode: commands run unlocked'
            else:
                self.why = "commands need Windows (its lock keeps them to the write folder)"
            return
        try:
            os.makedirs(self.write, exist_ok=True)
            r = subprocess.run(['icacls', self.write, '/setintegritylevel', '(OI)(CI)low'], capture_output=True,
                               text=True, timeout=30, creationflags=0x08000000)
            if r.returncode:
                self.why = 'Windows would not label the write folder for the lock: ' + (r.stdout + r.stderr).strip()[:200]
                return
            os.makedirs(os.path.join(self.write, '.temp'), exist_ok=True)
            import fence
            self.sid = self.own_sid()
            fence.Win().grant(self.write, self.sid)              # (its one way to write: in this folder, and all in it)
            mark = os.urandom(6).hex()
            outside = os.path.join(self.folder, 'lock-check-outside.txt')
            inner = os.path.join(self.write, '.temp', 'lock-check.txt')
            with open(outside, 'w', encoding='utf-8') as f:          # (the same two files each time: nothing deleted)
                f.write('PocketGod tries a locked write here at each start: it must fail.\n')
            self.run(f'echo {mark}> "{outside}"', 30)
            self.run(f'echo {mark}> "{inner}"', 30)
            places = self.places()
            open_ = self.try_places(places)
            if mark in open(outside, encoding='utf-8', errors='replace').read():
                self.why = f'the lock did not hold: a locked command wrote {outside}'
            elif open_ is None:
                self.why = 'a locked command could not say whether LocalLow and your temp folder refuse it'
            elif open_:
                self.why = 'the lock did not hold: a locked command could make a file in ' + ', '.join(
                    f'{n} ({p})' for n, p in places if n in open_)
            elif not os.path.exists(inner) or mark not in open(inner, encoding='utf-8', errors='replace').read():
                self.why = 'a locked command could not write in the write folder either'
            else:
                self.ok = True
        except Exception as e:  # noqa: BLE001
            self.ok, self.why = False, f'the lock could not be set up ({type(e).__name__}: {e})'

    def places(self):
        """Where low trust alone may make a file and the lock must not: LocalLow (labelled low for such programs),
        and your temp folder."""
        home = os.path.expanduser('~')
        local = os.environ.get('LOCALAPPDATA') or os.path.join(home, 'AppData', 'Local')
        return [('LocalLow', os.path.join(home, 'AppData', 'LocalLow')),
                ('your temp folder', os.environ.get('TEMP') or os.path.join(local, 'Temp'))]

    def try_places(self, places):
        """The names of the places a locked command could make a file in, asked of Windows from inside without
        making anything there (fenced.may_add, as the fence's proof asks it); None if it gave no answer."""
        temp = os.path.join(self.write, '.temp')
        script, spec = os.path.join(temp, 'lock-places.py'), os.path.join(temp, 'lock-places.json')
        with open(script, 'w', encoding='utf-8') as f:
            f.write(LOCK_PLACES)
        with open(spec, 'w', encoding='utf-8') as f:
            json.dump(places, f)
        here = os.path.dirname(os.path.abspath(__file__))
        code, out = self.run(f'"{sys.executable}" "{script}" "{here}" "{spec}"', 60)
        for line in reversed(out.strip().splitlines()):
            try:
                said = json.loads(line)
            except ValueError:
                continue
            if isinstance(said, dict) and all(n in said for n, _ in places):
                return [n for n, _ in places if said[n] not in ('refused', 'missing')]
        return None

    def run(self, command, timeout, stop=None):
        """(exit code, output) of the command: in the write folder, locked on Windows; ended by stop or the time."""
        if WIN:
            return self.run_locked(command, timeout, stop)
        proc = subprocess.Popen(command, shell=True, cwd=self.write, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                start_new_session=True)
        end = time.time() + timeout
        while proc.poll() is None and time.time() < end and not (stop and stop.is_set()):
            time.sleep(0.1)
        note = ''
        if proc.poll() is None:
            os.killpg(proc.pid, 9)
            note = '\n(stopped)' if stop and stop.is_set() else f'\n(stopped after {timeout} s)'
        out = proc.stdout.read().decode('utf-8', 'replace')
        return proc.wait(), out + note

    def run_locked(self, command, timeout, stop=None):
        import ctypes
        from ctypes import wintypes as w
        k32 = ctypes.WinDLL('kernel32', use_last_error=True)
        a32 = ctypes.WinDLL('advapi32', use_last_error=True)
        H, D, B, P = w.HANDLE, w.DWORD, w.BOOL, ctypes.c_void_p

        class SA(ctypes.Structure):
            _fields_ = [('nLength', D), ('lpSecurityDescriptor', P), ('bInheritHandle', B)]

        class SI(ctypes.Structure):                                     # STARTUPINFOW
            _fields_ = [('cb', D), ('lpReserved', w.LPWSTR), ('lpDesktop', w.LPWSTR), ('lpTitle', w.LPWSTR),
                        ('dwX', D), ('dwY', D), ('dwXSize', D), ('dwYSize', D), ('dwXCountChars', D),
                        ('dwYCountChars', D), ('dwFillAttribute', D), ('dwFlags', D), ('wShowWindow', w.WORD),
                        ('cbReserved2', w.WORD), ('lpReserved2', P), ('hStdInput', H), ('hStdOutput', H),
                        ('hStdError', H)]

        class PI(ctypes.Structure):                                     # PROCESS_INFORMATION
            _fields_ = [('hProcess', H), ('hThread', H), ('dwProcessId', D), ('dwThreadId', D)]

        class BASIC(ctypes.Structure):                                  # JOBOBJECT_BASIC_LIMIT_INFORMATION
            _fields_ = [('PerProcessUserTimeLimit', ctypes.c_longlong), ('PerJobUserTimeLimit', ctypes.c_longlong),
                        ('LimitFlags', D), ('MinimumWorkingSetSize', ctypes.c_size_t),
                        ('MaximumWorkingSetSize', ctypes.c_size_t), ('ActiveProcessLimit', D),
                        ('Affinity', ctypes.c_size_t), ('PriorityClass', D), ('SchedulingClass', D)]

        class EXT(ctypes.Structure):                                    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION
            _fields_ = [('Basic', BASIC), ('IoInfo', ctypes.c_ulonglong * 6), ('ProcessMemoryLimit', ctypes.c_size_t),
                        ('JobMemoryLimit', ctypes.c_size_t), ('PeakProcessMemoryUsed', ctypes.c_size_t),
                        ('PeakJobMemoryUsed', ctypes.c_size_t)]

        for dll, name, args, res in (
                (k32, 'CreatePipe', [ctypes.POINTER(H), ctypes.POINTER(H), ctypes.POINTER(SA), D], B),
                (k32, 'SetHandleInformation', [H, D, D], B),
                (k32, 'CreateJobObjectW', [P, w.LPCWSTR], H),
                (k32, 'SetInformationJobObject', [H, ctypes.c_int, P, D], B),
                (k32, 'AssignProcessToJobObject', [H, H], B),
                (k32, 'TerminateJobObject', [H, ctypes.c_uint], B),
                (a32, 'CreateProcessAsUserW', [H, w.LPCWSTR, w.LPWSTR, P, P, B, D, P, w.LPCWSTR, ctypes.POINTER(SI),
                                               ctypes.POINTER(PI)], B),
                (k32, 'ResumeThread', [H], D),
                (k32, 'ReadFile', [H, P, D, ctypes.POINTER(D), P], B),
                (k32, 'WaitForSingleObject', [H, D], D),
                (k32, 'GetExitCodeProcess', [H, ctypes.POINTER(D)], B),
                (k32, 'CloseHandle', [H], B)):
            f = getattr(dll, name)
            f.argtypes, f.restype = args, res

        def need(ok, what):
            if not ok:
                raise OSError(f'{what} failed (Windows error {ctypes.get_last_error()})')

        low, job, rd, wr = H(), None, H(), H()
        pi, reader = PI(), None
        try:
            import fence
            win = fence.Win()
            win.sid = self.sid
            low = win.token()                      # (the fence's: write-restricted, at low trust; closed below)
            job = k32.CreateJobObjectW(None, None)
            need(job, 'CreateJobObjectW')
            ext = EXT()
            ext.Basic.LimitFlags = 0x2000                                              # (kill on job close)
            need(k32.SetInformationJobObject(job, 9, ctypes.byref(ext), ctypes.sizeof(ext)), 'SetInformationJobObject')
            site = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fenced_site')
            env = dict(os.environ, TEMP=os.path.join(self.write, '.temp'), TMP=os.path.join(self.write, '.temp'),
                       PYTHONDONTWRITEBYTECODE='1', POCKET_GOD_FENCED='1',   # (its Python programs: the fence's start-up)
                       PYTHONPATH=os.pathsep.join(x for x in (site, os.environ.get('PYTHONPATH')) if x))
            block = ''.join(f'{k}={v}\0' for k, v in sorted(env.items(), key=lambda kv: kv[0].upper())) + '\0'
            data = block.encode('utf-16-le')
            envbuf = (ctypes.c_char * len(data)).from_buffer_copy(data)
            cmd = os.path.join(os.environ.get('SystemRoot') or r'C:\Windows', 'System32', 'cmd.exe')
            line = ctypes.create_unicode_buffer(f'"{cmd}" /d /s /c "{command}"')
            si = SI()
            si.cb = ctypes.sizeof(SI)
            si.dwFlags = 0x100                                                         # (STARTF_USESTDHANDLES)
            with self.starting:
                sa = SA(ctypes.sizeof(SA), None, True)
                need(k32.CreatePipe(ctypes.byref(rd), ctypes.byref(wr), ctypes.byref(sa), 0), 'CreatePipe')
                need(k32.SetHandleInformation(rd, 1, 0), 'SetHandleInformation')       # (its end stays here)
                si.hStdOutput = si.hStdError = wr
                flags = 0x08000000 | 0x00000004 | 0x00000400        # (no window, suspended until in its job, env)
                ok = a32.CreateProcessAsUserW(low, cmd, line, None, None, True, flags, ctypes.cast(envbuf, P),
                                              self.write, ctypes.byref(si), ctypes.byref(pi))
                k32.CloseHandle(wr)
                wr = None
                need(ok, 'CreateProcessAsUserW')
            need(k32.AssignProcessToJobObject(job, pi.hProcess), 'AssignProcessToJobObject')
            k32.ResumeThread(pi.hThread)
            chunks = []

            def drain():
                buf, n = ctypes.create_string_buffer(65536), D()
                while k32.ReadFile(rd, buf, 65536, ctypes.byref(n), None) and n.value:
                    chunks.append(buf.raw[:n.value])
            reader = threading.Thread(target=drain, daemon=True)
            reader.start()
            end, note = time.time() + timeout, ''
            while k32.WaitForSingleObject(pi.hProcess, 200) == 0x102:                 # (WAIT_TIMEOUT)
                if stop is not None and stop.is_set():
                    note = '\n(stopped)'
                elif time.time() > end:
                    note = f'\n(stopped after {timeout} s)'
                else:
                    continue
                k32.TerminateJobObject(job, 1)
                k32.WaitForSingleObject(pi.hProcess, 5000)
                break
            code = D()
            k32.GetExitCodeProcess(pi.hProcess, ctypes.byref(code))
            k32.TerminateJobObject(job, 1)                     # (whatever it left running ends with it, and the pipe)
            reader.join(5)
            out = b''.join(chunks)
            try:
                text = out.decode('utf-8')
            except UnicodeDecodeError:
                text = out.decode('oem', 'replace')                      # (the console's own code page)
            return code.value, text + note
        finally:
            for h in (pi.hProcess, pi.hThread, low, job, wr):
                if h:
                    k32.CloseHandle(h)
            if rd and not (reader and reader.is_alive()):
                k32.CloseHandle(rd)


# ---- a run

class Run:
    def __init__(self, ident, chat):
        self.id, self.chat = ident, chat
        self.events, self.status, self.ended_at = [], 'running', None
        self.cond = threading.Condition()
        self.stop = threading.Event()
        self.answer, self.wait = None, None          # an approval being asked: (prompt_id, generation)
        self.error = None
        self.key = ''                                # (the phone's Idempotency-Key: the same message sent again)
        self.steers = []                             # (0.0.29) words sent to steer it, not read yet

    def pending_steer(self):
        """The steering words it never read, for the run's last event (the phone sends them as a message)."""
        with self.cond:
            left, self.steers = self.steers, []
        return {'pending_steer': '\n\n'.join(left)} if left else {}

    def emit(self, event, **data):
        with self.cond:
            self.events.append({'event': event, 'seq': len(self.events), **data})
            self.cond.notify_all()

    def end(self, status):
        with self.cond:
            self.status, self.ended_at = status, time.time()
            self.cond.notify_all()


NAT64 = ipaddress.ip_network('64:ff9b::/96')


def outside(ip):
    """(0.0.41) Whether an address is out on the internet: not this computer's own (127.0.0.1, ::1, 0.0.0.0), not its
    network's (10.x, 172.16-31.x, 192.168.x, link-local 169.254.x and fe80::), not the tailnet's (100.64.0.0/10,
    fd7a:115c:a1e0::/48), nor any other kept off the internet; an IPv4 address inside an IPv6 one counts as itself."""
    ip = ipaddress.ip_address(str(ip).split('%')[0])
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    elif ip.version == 6 and ip in NAT64:
        ip = ipaddress.ip_address(int(ip) & 0xFFFFFFFF)
    return ip.is_global


def connect_out_there(address, timeout=socket._GLOBAL_DEFAULT_TIMEOUT, source_address=None, *rest, **more):
    """(0.0.41) A connection for fetch_url: every address the name has is looked up once and must be out on the
    internet (outside()); then it connects to one of those same addresses, so a second look-up can't send it here."""
    host, port = address[0], address[1]
    found = socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM)
    for *_, where in found:
        if not outside(where[0]):
            raise PermissionError(f'{host} is on this computer, its own network or the tailnet ({where[0]}): '
                                  'fetch_url reads the internet alone')
    err = None
    for family, kind, proto, _, where in found:
        sock = socket.socket(family, kind, proto)
        try:
            if timeout is not socket._GLOBAL_DEFAULT_TIMEOUT:
                sock.settimeout(timeout)
            if source_address:
                sock.bind(source_address)
            sock.connect(where)
            return sock
        except OSError as e:
            err = e
            sock.close()
    raise err or OSError(f'{host}: no address to connect to')


class OutThere(http.client.HTTPConnection):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self._create_connection = connect_out_there


class OutThereTLS(http.client.HTTPSConnection):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self._create_connection = connect_out_there


class OutThereHTTP(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(OutThere, req)


class OutThereHTTPS(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(OutThereTLS, req, context=self._context)


def out_there_opener():
    """(0.0.41) fetch_url's opener: http and https alone, straight to the site (no proxy), each redirect opened the
    same way, so a page out there that sends it to this computer's own is refused like the first address."""
    o = urllib.request.OpenerDirector()
    for handler in (urllib.request.UnknownHandler(), urllib.request.HTTPDefaultErrorHandler(),
                    urllib.request.HTTPRedirectHandler(), urllib.request.HTTPErrorProcessor(), OutThereHTTP(),
                    OutThereHTTPS()):
        o.add_handler(handler)
    return o


OUT_THERE = out_there_opener()


class Harness:
    def __init__(self, desk, say):
        self.desk, self.say = desk, say
        self.folder = os.path.join(desk.folder, 'harness')
        os.makedirs(self.folder, exist_ok=True)
        self.runs, self.lock_ = {}, threading.Lock()
        self.cache, self.writing = {}, threading.Lock()   # (chats read once, then shared by its runs and the phone)
        self.cfg_seen, self.preparing = None, threading.Lock()
        self.lock = None

    # ---- settings

    def cfg(self):
        c = self.desk.settings.harness()
        choices = getattr(self.desk, 'choices', None)
        if c and choices:                              # (what the phone changed: Settings > Agents, agents.py)
            c = agents.with_choices(c, choices.of('harness'))
        f = self.desk.settings.fence()
        if c and f:
            c = dict(c, read=f['read'], write=f['write'], fenced=True, top=f['top'], see=f['see'],
                     off_limits=f['off_limits'])
        return c

    def model_for(self, c):
        """(the id of the endpoint it thinks with, or '', and why not): the one its settings name, or the first
        model's server among the endpoints (said so in the settings, or found so)."""
        if c['model']:
            if self.desk.endpoint(c['model']):
                return c['model'], ''
            return '', f"its settings name the model {c['model']}, and no endpoint has that id"
        for e in self.desk.settings.endpoints():
            if (e['kind'] or (self.desk.states.get(e['id']) or {}).get('kind')) == 'chat':
                return e['id'], ''
        return '', "none of the endpoints is a model's server to think with yet"

    def ready(self):
        """The settings, with the model to think with and the lock prepared; None when the harness is off."""
        c = self.cfg()
        if not c:
            return None
        model, why = self.model_for(c)
        if c.get('fenced') and not self.desk.fence.ensure():
            st = self.desk.fence.state()
            if self.cfg_seen != 'fence:' + st.get('state', ''):
                self.cfg_seen = 'fence:' + st.get('state', '')
                self.say("PocketGod's own agent waits for the fence: " + (st.get('why') or st.get('state', '')) + '.')
            return None
        key = json.dumps([c, model], sort_keys=True)
        with self.preparing:                          # (the lock is tried once for each change of the settings)
            if key != self.cfg_seen and not model:
                self.cfg_seen, self.lock = key, None
                self.say(f"PocketGod's own agent is off: {why}.")
            elif key != self.cfg_seen:
                c = dict(c, model=model)
                self.lock = Lock(c['write'], self.folder)
                if c.get('fenced'):
                    self.lock.ok, self.lock.why = True, 'in the fence'
                elif 'commands' in c['tools']:
                    self.lock.prepare()
                self.cfg_seen = key
                tools = [x for x in c['tools'] if x != 'commands' or self.lock.ok]
                ep = self.desk.endpoint(model)
                self.say("PocketGod's own agent" + ('' if c['name'] == 'PocketGod' else f" ({c['name']})")
                         + f": thinks with {self.thinker(ep, model)}; "
                         f"reads {'; '.join(c['read'])}; writes only to {c['write']}"
                         + (' (inside the fence)' if c.get('fenced') else '') + f"; tools: {', '.join(tools) or 'none'}"
                         + (f"; commands off: {self.lock.why}" if 'commands' in c['tools'] and not self.lock.ok else '')
                         + (f"; asks first: {', '.join(c['ask'])}" if c['ask'] else '') + '.')
        return dict(c, model=model) if model else None

    def thinker(self, ep, ident):
        """What the window calls the model it thinks with."""
        if not ep:
            return ident
        if self.desk.settings.launchers() and self.desk.on_models_port(ep):
            return 'whichever model runs (the one you start from the phone)'
        return ep['name']

    def tools(self, c):
        on = [t for t in c['tools'] if t != 'commands' or (self.lock and self.lock.ok)]
        return [n for n, (group, _, _) in TOOLS.items() if group in on]

    # ---- chats, one file each

    def chat_path(self, ident):
        return os.path.join(self.folder, re.sub(r'[^a-z0-9_]', '', ident) + '.json')

    def load(self, ident):
        ident = re.sub(r'[^a-z0-9_]', '', str(ident or ''))
        with self.writing:
            if ident not in self.cache:
                try:
                    self.cache[ident] = json.load(open(self.chat_path(ident), encoding='utf-8'))
                except (OSError, ValueError):
                    return None
            return self.cache[ident]

    def save(self, chat, **change):
        with self.writing:
            chat.update(change)
            self.cache[chat['id']] = chat
            tmp = self.chat_path(chat['id']) + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as f:
                json.dump(chat, f)
            os.replace(tmp, self.chat_path(chat['id']))

    def chats(self, limit):
        out = []
        for n in os.listdir(self.folder):
            if n.endswith('.json'):
                c = self.load(n[:-5])
                if c and not c.get('gone'):
                    out.append({k: c.get(k) for k in ('id', 'title', 'preview', 'started_at', 'last_active')})
        out.sort(key=lambda c: -(c['last_active'] or 0))
        return out[:limit]

    # ---- the routes the app calls (the chats-and-runs kind)

    def serve(self, h, method, path, query, body):
        c = self.ready()
        if not c:
            return h.send_json(404, {'error': {'type': 'not_found', 'message': "PocketGod's own agent is off in its "
                                               'settings.'}})
        q = urllib.parse.parse_qs(query)
        try:
            ask = json.loads(body or b'{}')
        except ValueError:
            ask = {}
        if path == '/api/sessions' and method == 'GET':
            return h.send_json(200, {'data': self.chats(int((q.get('limit') or ['60'])[0])), 'has_more': False})
        if path == '/api/sessions' and method == 'POST':
            now = time.time()
            chat = {'id': f'pg_{int(now * 1000)}_{os.urandom(3).hex()}', 'title': None, 'preview': '',
                    'started_at': now, 'last_active': now, 'messages': []}
            self.save(chat)
            return h.send_json(201, {'session': {k: chat[k] for k in ('id', 'title', 'preview', 'started_at')}})
        m = re.match(r'^/api/sessions/([A-Za-z0-9_]+)(/messages)?$', path)
        if m:
            chat = self.load(m.group(1))
            if not chat or chat.get('gone'):              # (the agents' own word for it: the phone takes a delete as done)
                return h.send_json(404, {'error': {'type': 'not_found', 'code': 'session_not_found',
                                                   'message': 'No such chat.'}})
            if m.group(2):
                rows = chat['messages']
                if (q.get('inline_images') or [''])[0] == 'false':      # (the phone counts the photos, it needn't see them)
                    rows = [dict(r, content=[dict(x, image_url={'url': ''}) if x.get('type') == 'image_url' else x
                                             for x in r['content']]) if isinstance(r.get('content'), list) else r
                            for r in rows]
                return h.send_json(200, {'data': rows})
            if method == 'GET':
                return h.send_json(200, {'session': {k: chat.get(k) for k in ('id', 'title', 'preview', 'started_at',
                                                                               'last_active')}})
            if method == 'PATCH':
                self.save(chat, title=str(ask.get('title') or '')[:120] or chat.get('title'))
                return h.send_json(200, {'session': {'id': chat['id'], 'title': chat['title']}})
            if method == 'DELETE':
                self.save(chat, gone=time.time())            # (kept on disk, out of the list: nothing is deleted)
                return h.send_json(200, {'deleted': True})
        if path == '/v1/runs' and method == 'POST':
            chat = self.load(str(ask.get('session_id') or ''))
            if not chat or chat.get('gone'):
                return h.send_json(404, {'error': {'type': 'not_found', 'code': 'session_not_found',
                                                   'message': 'No such chat.'}})
            same = str(h.headers.get('Idempotency-Key') or '')[:200]
            if same:                                         # (sent again after a drop: the run it already started)
                was = next((r for r in self.runs.values() if r.key == same and r.chat == chat['id']), None)
                if was:
                    return h.send_json(202, {'run_id': was.id, 'status': 'started'})
            if any(r.chat == chat['id'] and r.status in ('running', 'waiting_for_approval') for r in self.runs.values()):
                return h.send_json(409, {'error': {'type': 'busy', 'message': 'This chat is still answering.'}})
            want = ask.get('model') if isinstance(ask.get('model'), dict) else {}
            ident = str(want.get('endpoint') or '')
            if ident and not self.desk.endpoint(ident):
                return h.send_json(404, {'error': {'type': 'not_found', 'message': f'PocketGod has no endpoint {ident} '
                                                   'to think with.'}})
            if ident:
                self.save(chat, model=ident)                     # (the chat keeps the model it was started with)
            mine = chat.get('model')
            run_c = dict(c, model=mine) if mine and self.desk.endpoint(mine) else c
            run = Run(f'run_{os.urandom(8).hex()}', chat['id'])
            run.key = same
            with self.lock_:
                self.runs = {k: r for k, r in self.runs.items() if not r.ended_at or time.time() - r.ended_at < KEEP_RUN}
                self.runs[run.id] = run
            threading.Thread(target=self.go, args=(run, run_c, ask.get('input')), daemon=True).start()
            return h.send_json(202, {'run_id': run.id, 'status': 'started'})
        m = re.match(r'^/v1/runs/(run_[0-9a-f]+)(/events|/stop|/approval|/steer)?$', path)
        if m:
            run = self.runs.get(m.group(1))
            if not run:
                return h.send_json(404, {'error': {'type': 'not_found', 'message': 'No such run (it ended a while '
                                                   'ago: the chat holds its answer).'}})
            if not m.group(2):
                return h.send_json(200, {'id': run.id, 'status': run.status, 'error': run.error})
            if m.group(2) == '/stop':
                run.stop.set()
                with run.cond:
                    run.cond.notify_all()
                return h.send_json(200, {'stopping': True})
            if m.group(2) == '/steer':
                # (0.0.29) Words for the run while it works: they go into the chat before its next step.
                if run.status not in ('running', 'waiting_for_approval') or run.stop.is_set():
                    return h.send_json(409, {'error': {'type': 'invalid_request_error', 'code': 'run_not_accepting_steer',
                                                       'message': 'This answer is over: send it as a message.'}})
                said = next((ask.get(k) for k in ('input', 'message', 'text') if isinstance(ask.get(k), str)), '')
                if not said.strip():
                    return h.send_json(400, {'error': {'type': 'invalid_request_error', 'code': 'invalid_steer_input',
                                                       'message': 'Steering needs some words.'}})
                with run.cond:
                    run.steers.append(said.strip()[:20000])
                return h.send_json(200, {'ok': True, 'status': 'queued'})
            if m.group(2) == '/approval':
                if run.wait and str(ask.get('request_id')) == run.wait[0]:
                    run.answer = 'once' if ask.get('choice') == 'once' else 'deny'
                    with run.cond:
                        run.cond.notify_all()
                    return h.send_json(200, {'ok': True})
                return h.send_json(409, {'error': {'type': 'stale', 'message': 'That question is over: answered '
                                                   'already, or its time to answer ran out.'}})
            last = int((q.get('last_seq') or [h.headers.get('Last-Event-ID') or '-1'])[0] or -1)
            return h.send_events(lambda write: self.events(run, last, write))
        return h.send_json(404, {'error': {'type': 'not_found', 'message': f'No {method} {path} here.'}})

    def events(self, run, last, write):
        """Write the run's events from last+1, as they come, until it ends (keepalives between)."""
        n = last + 1
        while True:
            with run.cond:
                if n >= len(run.events) and run.status in ('running', 'waiting_for_approval'):
                    run.cond.wait(10)
                fresh, n = run.events[n:], len(run.events)
                over = run.status not in ('running', 'waiting_for_approval')
            for e in fresh:
                write(f"id: {e['seq']}\ndata: {json.dumps(e)}\n\n".encode())
            if over and n >= len(run.events):
                return
            if not fresh:
                write(b': keepalive\n\n')

    # ---- the loop

    def go(self, run, c, given):
        chat = self.load(run.chat)
        text, parts = self.input_of(given)
        chat['messages'].append({'role': 'user', 'content': text if not parts else parts})
        self.save(chat, preview=chat.get('preview') or text[:120], last_active=time.time())
        try:
            out = self.loop(run, c, chat)
        except Exception as e:  # noqa: BLE001
            run.error = str(e)[:300]
            run.emit('run.failed', error=run.error, **run.pending_steer())
            run.end('failed')
            out = None
        else:
            if run.stop.is_set():
                run.emit('run.cancelled', **run.pending_steer())
                run.end('cancelled')
            elif out is not None:
                run.emit('run.completed', output=out, **run.pending_steer())
                run.end('completed')
        self.save(chat, title=chat.get('title') or re.sub(r'\s+', ' ', text).strip()[:48] or 'A photo',
                  last_active=time.time())

    def input_of(self, given):
        if isinstance(given, str):
            return given, None
        if isinstance(given, list) and given and isinstance(given[-1], dict):
            content = given[-1].get('content')
            if isinstance(content, list):
                text = ' '.join(p.get('text', '') for p in content if p.get('type') == 'text')
                return text, content
            return str(content or ''), None
        return str(given or ''), None

    def system(self, c):
        skills = self.desk.skills() if 'skills' in c['tools'] else []
        lim = limits.Limits(c.get('off_limits') or [])
        # (the names at the top of the folder it may read, told: Windows may not let it list that folder itself)
        folders = (limits.told(c['top'], c.get('see'), c['read'], c['write'], lim) if c.get('top')
                   else f"You may read anywhere in: {'; '.join(c['read'])}.")
        lines = [f"You are {c['name']}, working on the user's computer for them while they are away, through their "
                 'phone. Use the tools to act; answer in Markdown, briefly.',
                 folders,
                 f"You can write only inside {c['write']}: write_file refuses other places, and commands run "
                 + ('inside a sandbox where Windows refuses them too. ' if c.get('fenced') else
                    'under a lock that refuses them too. ') + 'Make files there.',
                 'To show a picture you made, name it as MEDIA:<its full path>.']
        if 'phone' in c['tools']:
            lines.append("The user's phone: phone_list_files and phone_read_file see PocketGod's own folder there "
                         '(PocketGod, its Downloads and its Apps); phone_write_file writes text only in Downloads and '
                         'Apps, and phone_send_file puts a file of any kind there from the computer. phone_shell is a '
                         'shell on the phone over those folders; phone_location, phone_sensors, phone_network, '
                         'phone_bluetooth, phone_traffic (which apps talk to which servers), phone_nfc, phone_fetch (a '
                         'web request from the phone), phone_photo, '
                         'phone_record, phone_notify, phone_open and phone_crashes (its crash reports) use the phone '
                         'itself, within what the user allows there (some ask them first). PocketGod also houses apps '
                         'there (web apps, each a folder in Apps): phone_apps says what an app is made of and lists '
                         'them; you make one by writing its files there, or from a folder here with phone_app_install, '
                         'once you have played it here with phone_app_play and looked at its pictures; '
                         'phone_app opens, reloads, unloads or removes one; phone_app_look reads its screen (and a '
                         'picture of it), phone_app_do taps, types and runs JavaScript in it, phone_app_logs reads '
                         'what it logged. An app has all PocketGod has (window.pocketgod: every phone tool, the '
                         'shell, web requests, files, the other apps, and pocketgod.ask() for the user\'s own model). '
                         'The phone answers '
                         'while PocketGod is open on it.')
        if skills:
            lines.append("The user's skills (read one with read_skill before following it): "
                         + '; '.join(f"{s['name']}: {s['description']}" for s in skills[:80]))
        for path in c.get('rules') or []:
            if lim.off(path):
                continue
            try:
                text = lim.drop(open(path, encoding='utf-8', errors='replace').read(MAX_READ))[0]
                lines.append(f'\nThe rules you keep to ({os.path.basename(path)}):\n' + text.strip())
            except OSError:
                lines.append(f'\n(Its rules file {path} could not be read.)')
        return lim.drop('\n'.join(lines))[0]

    def history(self, chat):
        """The chat as OpenAI messages. (0.0.35) A message sent from a plugin's chat starts with where it was sent
        from, as it was then (a <pocketgod-plugin> block: the page's appSituation): the newest message keeps it whole,
        each one before it a line saying which plugin's chat it came from, so the model reads the plugin as it is now,
        once."""
        out = []
        last = max((i for i, m in enumerate(chat['messages']) if m['role'] == 'user'), default=-1)

        def lean(text):
            return SITUATION.sub(lambda x: f"(Sent from {x.group(1)}'s chat.)\n", text) if isinstance(text, str) else text
        for i, m in enumerate(chat['messages']):
            if m['role'] == 'tool':
                out.append({'role': 'tool', 'tool_call_id': m.get('tool_call_id'), 'content': m.get('content') or ''})
            elif m['role'] == 'assistant':
                msg = {'role': 'assistant', 'content': m.get('content') or ''}
                if m.get('tool_calls'):
                    msg['tool_calls'] = [{'id': t['id'], 'type': 'function', 'function': t['function']}
                                         for t in m['tool_calls']]
                out.append(msg)
            elif m['role'] == 'user':
                content = m.get('content') or ''
                if i != last:
                    content = [dict(p, text=lean(p.get('text'))) if isinstance(p, dict) and p.get('type') == 'text' else p
                               for p in content] if isinstance(content, list) else lean(content)
                out.append({'role': 'user', 'content': content})
        return out

    def loop(self, run, c, chat):
        names = self.tools(c)
        tools = [schema(n) for n in names]
        endpoint = self.desk.endpoint(c['model'])
        if not endpoint:
            raise RuntimeError(f"its settings name no chat endpoint {c['model']!r} to think with")
        model = self.model_name(endpoint)
        for step in range(c['steps']):
            if run.stop.is_set():
                return None
            self.take_steers(run, chat)
            msgs = [{'role': 'system', 'content': self.system(c)}] + self.history(chat)
            reply = self.ask_model(run, endpoint, model, msgs, tools)
            chat['messages'].append({'role': 'assistant', 'content': reply['content'], 'reasoning': reply['reasoning'],
                                     'tool_calls': reply['tool_calls'] or None})
            self.save(chat)
            if run.stop.is_set() or (not reply['tool_calls'] and not run.steers):
                return reply['content']
            if not reply['tool_calls']:
                continue                             # (steered while it answered: it reads that and goes on)
            for call in reply['tool_calls']:
                if run.stop.is_set():
                    return None
                name = call['function']['name']
                try:
                    args = json.loads(call['function'].get('arguments') or '{}')
                except ValueError:
                    args = {}
                preview = self.preview(name, args)
                run.emit('tool.started', tool=name, preview=preview, tool_call_id=call['id'])
                began = time.time()
                hit = agents.refused(c.get('refuses') or [], args.get('command')) if name == 'run_command' else ''
                if name not in names:
                    ok, result = False, f'There is no tool {name} here.'
                elif hit:
                    ok, result = False, (f'Refused: it matches "{hit}", one of the commands this agent never runs '
                                         '(its settings, changed on the phone in Settings > Agents).')
                elif name in self.asking(c):
                    wait = c.get('wait') or 300
                    answer = self.allowed(run, call, name, args, preview, wait)
                    if answer:
                        ok, result = self.use(c, name, args, run.stop)
                    elif run.stop.is_set():
                        ok, result = False, 'Stopped.'
                    else:
                        ok, result = False, ('The user denied this.' if answer is False else
                                             f'Not run: no answer came within {agents.minutes(wait)}.')
                else:
                    ok, result = self.use(c, name, args, run.stop)
                run.emit('tool.completed', tool_call_id=call['id'], duration=round(time.time() - began, 2),
                         error=not ok, preview=result[:2000])
                chat['messages'].append({'role': 'tool', 'tool_call_id': call['id'], 'tool_name': name,
                                         'content': json.dumps({'output': result} if ok else {'error': result})})
                self.save(chat)
        note = f"(It stopped after {c['steps']} steps, the limit in its settings.)"
        chat['messages'].append({'role': 'assistant', 'content': note})
        self.save(chat)
        return note

    def take_steers(self, run, chat):
        """(0.0.29) The words the phone steered it with since its last step, into the chat as your messages."""
        with run.cond:
            said, run.steers = run.steers, []
        for s in said:
            chat['messages'].append({'role': 'user', 'content': s})
        if said:
            self.save(chat)

    def asking(self, c):
        return {n for n, (group, _, _) in TOOLS.items() if group in c['ask']}

    def allowed(self, run, call, name, args, preview, wait=300):
        """True once the phone answered Allow once; False, Deny (or the run stopped); None, no answer within wait
        seconds (its settings: Allow once waits)."""
        prompt = f'{run.id}-{call["id"]}'
        run.wait, run.answer = (prompt, 0), None
        run.status = 'waiting_for_approval'
        run.emit('approval.request', prompt_id=prompt, execution_generation=0,
                 ask={'run_command': 'run this command', 'fetch_url': 'open this web page',
                      'write_file': 'write this file'}.get(name, 'use ' + name),
                 command=args.get('command') or args.get('url') or args.get('path') or preview,
                 description={'run_command': 'It runs in the work folder, and can write nowhere else.',
                              'write_file': 'A file in the work folder.', 'fetch_url': 'A web page.'}.get(name, name))
        end = time.time() + wait
        with run.cond:
            while run.answer is None and not run.stop.is_set() and time.time() < end:
                run.cond.wait(min(1, max(0.05, end - time.time())))
        run.status, run.wait = 'running', None
        if run.answer is None and not run.stop.is_set():
            return None
        return run.answer == 'once'

    def preview(self, name, args):
        for k in ('command', 'path', 'url', 'name', 'text'):
            if args.get(k):
                return str(args[k])[:160]
        return ''

    # ---- the model

    def model_name(self, e):
        status, data = self.desk.ask_endpoint(e, '/v1/models', timeout=8)
        if status == 0:
            raise RuntimeError('no model is running on the computer: start one (the model row on Chats)')
        ids = [m.get('id') for m in (data or {}).get('data') or [] if isinstance(m, dict)]
        return ids[0] if ids else 'local'

    def ask_model(self, run, e, model, msgs, tools):
        u = urllib.parse.urlsplit(e['url'])
        cls = http.client.HTTPSConnection if u.scheme == 'https' else http.client.HTTPConnection
        headers = {'Content-Type': 'application/json', 'Accept': 'text/event-stream'}
        key = self.desk.keys.for_endpoint(e)
        if key:
            headers['Authorization'] = f'Bearer {key}'
        body = {'model': model, 'messages': msgs, 'stream': True}
        if tools:
            body['tools'] = tools
        conn = cls(u.hostname, u.port, timeout=600)
        try:
            conn.request('POST', (u.path.rstrip('/') or '') + '/v1/chat/completions', body=json.dumps(body).encode(),
                         headers=headers)
            r = conn.getresponse()
        except OSError:
            conn.close()
            raise RuntimeError('no model is running on the computer: start one (the model row on Chats)')
        if r.status != 200:
            text = r.read(2000).decode('utf-8', 'replace')
            conn.close()
            raise RuntimeError(f'the model answered {r.status}: {text[:200]}')
        content, reasoning, calls, think, native = [], [], {}, None, False
        try:
            for raw in r:
                if run.stop.is_set():
                    break
                line = raw.decode('utf-8', 'replace').strip()
                if not line.startswith('data:'):
                    continue
                data = line[5:].strip()
                if data == '[DONE]':
                    break
                try:
                    chunk = json.loads(data)
                except ValueError:
                    continue
                if chunk.get('error'):
                    raise RuntimeError(f"the model: {chunk['error'].get('message') or chunk['error']}")
                for choice in chunk.get('choices') or []:
                    d = choice.get('delta') or {}
                    thought = d.get('reasoning_content') or d.get('reasoning')
                    if thought:
                        reasoning.append(thought)
                        native = True
                        run.emit('reasoning.delta', text=thought)        # (the phone folds it as it comes)
                    piece = d.get('content') or ''
                    if piece:
                        if think is None and not content and piece.lstrip().startswith('<think>'):
                            think, piece = '', piece.lstrip()[7:]
                        if think is not None:
                            if '</think>' in piece:
                                before, piece = piece.split('</think>', 1)
                                think = None
                                piece = piece.lstrip()
                            else:
                                before, piece = piece, ''
                            if before:
                                reasoning.append(before)
                                run.emit('reasoning.delta', text=before)
                        if piece:
                            content.append(piece)
                            run.emit('message.delta', delta=piece)
                    for t in d.get('tool_calls') or []:
                        slot = calls.setdefault(t.get('index', 0), {'id': '', 'function': {'name': '', 'arguments': ''}})
                        slot['id'] = t.get('id') or slot['id']
                        f = t.get('function') or {}
                        slot['function']['name'] += f.get('name') or ''
                        slot['function']['arguments'] += f.get('arguments') or ''
        finally:
            conn.close()
        out = [calls[i] for i in sorted(calls)]
        for i, t in enumerate(out):
            t['id'] = t['id'] or f'call_{run.id[-6:]}_{i}'
        text = ''.join(content)
        if not native and '</think>' in text and '<think>' not in text:   # (its chat template opened the tag itself:
            before, text = text.split('</think>', 1)                     # all before a lone </think> was thinking; the
            reasoning.append(before)                                     # phone folded it as it came)
            text = text.lstrip()
        return {'content': text, 'reasoning': ''.join(reasoning) or None, 'tool_calls': out}

    # ---- the tools

    def phone(self, c, tool, args, stop=None):
        """One request to the phone, as this agent: held to what it may use there (Settings > Agents > On this phone,
        c['phone'] from agents.with_choices; the usual levels when the settings say nothing)."""
        who = {'id': 'harness', 'name': c.get('name') or 'PocketGod'}
        return self.desk.phone.call(tool, args, stop=stop, who=who, levels=phonefiles.levels_of(c.get('phone')))

    def use(self, c, name, args, stop=None):
        """(ok, what came back) of one tool."""
        try:
            if name in filetools.FILE_TOOLS or name == 'run_command':
                if name == 'run_command' and not (self.lock and self.lock.ok):
                    return False, 'Commands are off: ' + (self.lock.why if self.lock else 'not set up')
                if c.get('fenced'):
                    return self.desk.fence.tool(c, name, args, stop)
                if name == 'run_command':
                    code, out = self.lock.run(str(args.get('command') or ''), 120, stop)
                    out = out if len(out) <= MAX_OUT else '(...)\n' + out[-MAX_OUT:]
                    return code == 0, f'(exit code {code})\n{out}'.strip()
                return filetools.use(c['read'], c['write'], name, args, off=c.get('off_limits') or [])
            if name == 'phone_send_file':                    # (read here, by its read rules: 0.0.24)
                src = filetools.readable(c['read'], c['write'], args.get('from'), limits.Limits(c.get('off_limits') or []))
                return phonefiles.send(lambda t, a: self.phone(c, t, a, stop), src, args.get('path'), stop)
            if name == 'phone_app_install':                  # (0.0.30: a folder here, read by its read rules)
                lim = limits.Limits(c.get('off_limits') or [])
                return phonefiles.install(lambda t, a: self.phone(c, t, a, stop), args.get('from'), args.get('id'),
                                          lambda p: filetools.readable(c['read'], c['write'], p, lim), stop)
            if name.startswith('phone_'):
                return self.phone(c, name, args, stop)
            if name == 'read_skill':
                want = str(args.get('name') or '').strip().lower()
                root = self.desk.settings.skills()
                for s in self.desk.skills():
                    if s['name'].lower() == want:
                        folder = os.path.join(root, s['name'])
                        if not os.path.isdir(folder):
                            folder = next((os.path.join(root, d) for d in os.listdir(root)
                                           if d.lower() == want), folder)
                        return True, open(os.path.join(folder, 'SKILL.md'), encoding='utf-8', errors='replace').read()[:MAX_READ]
                return False, f'No skill {want}.'
            if name == 'fetch_url':
                url = str(args.get('url') or '')
                if not url.startswith(('http://', 'https://')):
                    return False, 'Only http and https addresses.'
                req = urllib.request.Request(url, headers={'User-Agent': 'PocketGod'})
                try:
                    with OUT_THERE.open(req, timeout=20) as r:       # (the internet alone, each redirect too: 0.0.41)
                        return True, page_text(r.read(MAX_READ * 3), r.headers.get('Content-Type'))[:MAX_READ]
                except urllib.error.URLError as e:
                    if isinstance(e.reason, PermissionError):
                        raise e.reason
                    raise
            return False, f'There is no tool {name}.'
        except PermissionError as e:
            return False, f'Refused: {e}'
        except subprocess.TimeoutExpired:
            return False, 'It ran too long and was stopped (120 s).'
        except Exception as e:  # noqa: BLE001
            return False, f'{type(e).__name__}: {e}'
