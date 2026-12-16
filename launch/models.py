"""The models a computer may run, for PocketGod: its launchers, which one runs, and starting, switching and
stopping them, as a double-click on a launcher and closing its window do. What the launchers are and how a model is
seen comes from the settings (settings.py, "models"):

  - which runs: the process answering at models.port, and up through its parents (6 at most) the window running one
    of the launchers (its file or its start command in that window's command line);
  - how it is doing: models.status, a JSON page the model's server keeps, read through models.state (the field, and
    what each of its values means: ready, starting, sleeping, stopping, failed); busy while the fields in models.busy
    count anything; models.notes, a field to look at and what to say while it is set. With no status: ready while
    the port answers;
  - stopping: the launcher's own stop command, or its window and everything it started ending at once (as closing
    the window does), then models.port waited on until it closes; models.server_port, a second port read from the
    status (a model server started apart), ended too if it stays open, when what holds it runs from its "from" folder;
  - starting: the launcher in a window of its own, as a double-click does; done when models.port answers;
  - installed (0.0.18): each launcher asked, as a model gate asks the start files it is handed, whether its engine
    and model are on this computer: the launcher itself when it answers `check` (its text compares its first word
    with "check", and then it starts nothing), else the start file it hands a model gate (--launcher "<file>") when
    that one does. Asked when the phone's list is read, all at once, 3 seconds at most each, the answers kept a
    minute; one that can't be asked counts as installed. A missing one is listed with what it says (which setup
    installs it), and isn't started.

Starting or stopping waits while the model is busy, unless told to go anyway. One at a time.
On Windows processes are found with netstat, PowerShell's Get-CimInstance and taskkill; elsewhere from /proc.
"""

import json
import os
import re
import socket
import subprocess
import threading
import time
import urllib.request

WIN = os.name == 'nt'
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
NEW_CONSOLE = getattr(subprocess, 'CREATE_NEW_CONSOLE', 0x10)
_open = urllib.request.build_opener(urllib.request.ProxyHandler({})).open   # (never through a proxy: all local)


def norm(path):
    return os.path.normcase(os.path.normpath(path)) if path else ''


def run(cmd, timeout=60):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, errors='replace',
                              creationflags=NO_WINDOW).stdout
    except Exception:  # noqa: BLE001
        return ''


def port_open(port):
    try:
        with socket.create_connection(('127.0.0.1', int(port)), timeout=1.0):
            return True
    except OSError:
        return False


def get_json(url, timeout=3):
    try:
        with _open(url, timeout=timeout) as r:
            return json.loads(r.read().decode('utf-8', 'replace'))
    except Exception:  # noqa: BLE001
        return None


# ---- processes

def listening_pid(port):
    """The process listening on <port>; None if none."""
    if WIN:
        for line in run(['netstat', '-ano']).splitlines():
            p = line.split()
            if (len(p) >= 5 and p[0].upper().startswith('TCP') and re.search(r'[:.]%d$' % int(port), p[1])
                    and 'LISTEN' in p[3].upper()):
                try:
                    return int(p[4])
                except ValueError:
                    pass
        return None
    want, inodes = ':%04X' % int(port), set()
    for fn in ('/proc/net/tcp', '/proc/net/tcp6'):
        try:
            with open(fn) as f:
                for line in f.read().splitlines()[1:]:
                    p = line.split()
                    if len(p) > 9 and p[1].endswith(want) and p[3] == '0A':
                        inodes.add(p[9])
        except OSError:
            pass
    for d in os.listdir('/proc'):
        if d.isdigit():
            try:
                for fd in os.listdir(f'/proc/{d}/fd'):
                    link = os.readlink(f'/proc/{d}/fd/{fd}')
                    if link.startswith('socket:[') and link[8:-1] in inodes:
                        return int(d)
            except OSError:
                pass
    return None


def process_info(pid):
    """{ProcessId, ParentProcessId, ExecutablePath, CommandLine} of a process, or {}."""
    if not pid:
        return {}
    if WIN:
        ps = ("Get-CimInstance Win32_Process -Filter 'ProcessId=%d' | "
              "Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress") % int(pid)
        try:
            return json.loads(run(['powershell', '-NoProfile', '-Command', ps]) or '{}') or {}
        except ValueError:
            return {}
    try:
        with open(f'/proc/{pid}/cmdline', 'rb') as f:
            cmd = f.read().replace(b'\0', b' ').decode(errors='replace').strip()
        with open(f'/proc/{pid}/stat') as f:
            ppid = int(f.read().rsplit(')', 1)[1].split()[1])
        try:
            exe = os.readlink(f'/proc/{pid}/exe')
        except OSError:
            exe = ''
        return {'ProcessId': int(pid), 'ParentProcessId': ppid, 'ExecutablePath': exe, 'CommandLine': cmd}
    except (OSError, ValueError, IndexError):
        return {}


def kill_tree(pid):
    """A process and every process it started, at once (as closing its window does)."""
    if WIN:
        run(['taskkill', '/PID', str(int(pid)), '/T', '/F'])
        return
    order, todo = [], [int(pid)]
    while todo:
        p = todo.pop()
        order.append(p)
        for d in os.listdir('/proc'):
            if d.isdigit():
                try:
                    with open(f'/proc/{d}/stat') as f:
                        if int(f.read().rsplit(')', 1)[1].split()[1]) == p:
                            todo.append(int(d))
                except (OSError, ValueError, IndexError):
                    pass
    for p in reversed(order):
        try:
            os.kill(p, 9)
        except OSError:
            pass


def shell(command, window=False):
    """A command from the settings, through the system's shell; in a window of its own when asked."""
    if WIN:
        return subprocess.Popen(['cmd.exe', '/c', command], creationflags=NEW_CONSOLE if window else NO_WINDOW).pid
    return subprocess.Popen(['sh', '-c', command], start_new_session=True, stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).pid


def launch_window(bat, cwd):
    """Start a launcher as a double-click does: in a console window of its own. Its process id."""
    if WIN:
        return subprocess.Popen(['cmd.exe', '/c', bat], cwd=cwd, creationflags=NEW_CONSOLE).pid
    return subprocess.Popen(['sh', bat], cwd=cwd, start_new_session=True, stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).pid


# ---- whether a launcher's model is installed

CHECK_WAIT = 3               # (seconds a launcher is given to say whether its model is installed)
CHECK_FOR = 60               # (seconds its answer is kept)


def answers_check(path):
    """Whether a script says it answers `check` (its text compares its first word with "check", as a model gate's
    start files do): asked so, it says whether its engine and model are installed, and starts nothing."""
    try:
        with open(path, encoding='utf-8', errors='replace') as f:
            return '=="check"' in f.read(400000)
    except OSError:
        return False


def handed(path):
    """The start file a launcher hands a model gate (--launcher "<file>"), or ''. %~dp0 is the launcher's folder and
    %VARIABLES% this computer's; one this computer doesn't have (a launcher sets it as it runs) is read as the folder,
    the launcher's or one above it, that the rest of the path is in."""
    try:
        with open(path, encoding='utf-8', errors='replace') as f:
            m = re.search(r'--launcher\s+"([^"]+)"', f.read(400000))
    except OSError:
        return ''
    if not m:
        return ''
    folder = os.path.dirname(os.path.abspath(path))
    raw = m.group(1).replace('%~dp0', folder + os.sep)
    found = os.path.expandvars(raw)
    if os.path.isfile(found):
        return found
    rest = re.match(r'%[A-Za-z_][A-Za-z0-9_]*%[\\/](.+)$', raw)
    if rest:
        d = folder
        for _ in range(6):
            p = os.path.join(d, *re.split(r'[\\/]', rest.group(1)))
            if os.path.isfile(p):
                return p
            if os.path.dirname(d) == d:
                break
            d = os.path.dirname(d)
    return ''


def missing(launcher):
    """What a launcher says is missing on this computer: '' when its model is installed or it can't be asked, None
    when it didn't answer in time (asked again next time)."""
    path = launcher.get('file') or ''
    for f in ([path] + [handed(path)]) if path else []:
        if not f or not answers_check(f):
            continue
        argv = ['cmd.exe', '/c', f, 'check'] if WIN else ['sh', f, 'check']
        try:
            r = subprocess.run(argv, cwd=os.path.dirname(f), capture_output=True, text=True, errors='replace',
                               stdin=subprocess.DEVNULL, timeout=CHECK_WAIT, creationflags=NO_WINDOW if WIN else 0)
        except subprocess.TimeoutExpired:
            return None
        except (OSError, subprocess.SubprocessError):
            return ''
        if r.returncode == 0:
            return ''
        said = '\n'.join(line.rstrip() for line in (r.stdout + r.stderr).strip().splitlines() if line.strip())
        return said or f'{launcher["name"]}: its engine or its model is not installed on this computer.'
    return ''


# ---- the launchers

STARTING_FOR = 240           # (seconds after a start that a model not yet answering is said to be starting)
STATES = ('ready', 'starting', 'sleeping', 'stopping', 'failed', 'stopped')


class Models:
    """The launchers of the settings, and the one switch at a time between them."""

    def __init__(self, settings, say=print):
        self.settings, self.say = settings, say
        self.lock = threading.Lock()
        self.doing = None       # {action, model, name, step, since}
        self.last = None        # the last switch's outcome: {action, model, name, ok, message, at}
        self.started = None     # (launcher id, when, the process started for it) of the last start made here
        self.seen = (None, None)  # (the pid answering at the port, the launcher it runs under): looked up once a pid
        self.checks = {}          # launcher id -> (when, its file, what it says is missing: '' installed, None asking)
        self.checking = threading.Lock()

    def cfg(self):
        return self.settings.models()

    def port(self):
        p = self.cfg().get('port')
        return int(p) if isinstance(p, int) or (isinstance(p, str) and p.isdigit()) else None

    def launchers(self):
        return self.settings.launchers()

    def missing(self, launchers):
        """{launcher id: what it says is missing} of those known not installed; the others asked (each in a thread of
        its own) when their answer is older than a minute, and listed when it comes."""
        now, out, ask = time.time(), {}, []
        with self.checking:
            for x in launchers:
                had = self.checks.get(x['id'])
                if had and had[1] == x.get('file') and (had[2] is None or now - had[0] < CHECK_FOR):
                    if had[2]:
                        out[x['id']] = had[2]
                    continue
                self.checks[x['id']] = (now, x.get('file'), None)
                ask.append(x)
        for x in ask:
            threading.Thread(target=self._check, args=(x,), daemon=True).start()
        return out

    def _check(self, x):
        said = missing(x)
        with self.checking:
            if said is None:
                self.checks.pop(x['id'], None)                     # (no answer in time: asked again next time)
            else:
                self.checks[x['id']] = (time.time(), x.get('file'), said)

    def status(self):
        url = self.cfg().get('status')
        port = self.port()
        if not isinstance(url, str) or not url or (port and not port_open(port)):
            return None
        s = get_json(url)
        return s if isinstance(s, dict) else None

    def _window(self, pid, launchers):
        """(the window's pid, the launcher's id) for the launcher window pid runs under (6 parents up), or (None, None).
        A launcher started here is also known by the process started for it, whatever its command line says."""
        marks = []
        for x in launchers:
            if x['file']:
                marks.append((norm(x['file']), x['id']))
                marks.append((os.path.basename(x['file']).lower(), x['id']))
            elif x['start']:
                marks.append((x['start'].lower(), x['id']))
        seen = 0
        while pid and seen < 7:
            info = process_info(pid)
            if not info:
                break
            line = (info.get('CommandLine') or '').lower()
            low = norm(info.get('CommandLine') or '')
            for mark, ident in marks:
                if mark and (mark in low or mark in line):
                    return int(info['ProcessId']), ident
            if self.started and self.started[2] == int(info['ProcessId']):
                return int(info['ProcessId']), self.started[0]
            pid = info.get('ParentProcessId')
            seen += 1
        return None, None

    def running(self, launchers=None):
        """The id of the launcher whose model runs; 'other' when something none of them started answers; None."""
        port = self.port()
        if not port or not port_open(port):
            return None
        pid = listening_pid(port)
        if pid and self.seen[0] == pid:
            return self.seen[1]
        _, ident = self._window(pid, launchers if launchers is not None else self.launchers())
        found = ident or 'other'
        if pid:
            self.seen = (pid, found)
        return found

    def look(self, status):
        """(state, busy, note) from the model server's status, as the settings read it."""
        c = self.cfg()
        if not status:
            return 'ready', False, None
        read = c.get('state') if isinstance(c.get('state'), dict) else {}
        state = 'ready'
        if read.get('field'):
            value = status.get(read['field'])
            state = read.get(str(value), str(value) if str(value) in STATES else 'ready')
        busy = 0
        for f in c.get('busy') or []:
            v = status.get(f) if isinstance(f, str) else None
            busy += v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0
        note = None
        for f, text in (c.get('notes') or {}).items():
            if status.get(f) and isinstance(text, str):
                note = text
                break
        return state, busy > 0, note

    def state(self):
        launchers = self.launchers()
        running = self.running(launchers)
        status = self.status() if running else None
        state, busy, note = self.look(status) if running else ('stopped', False, None)
        if not running and self.started and time.time() - self.started[1] < STARTING_FOR and self.doing is None:
            state = 'starting'
        if self.doing:
            state = 'stopping' if self.doing['step'] == 'stopping' else 'starting'
        last = self.last if self.last and time.time() - self.last['at'] < 120 else None
        loads = self.cfg().get('loads_in')
        lacking = self.missing(launchers)
        return {'launchers': [dict({'id': x['id'], 'name': x['name']},
                                   **({'missing': lacking[x['id']]} if x['id'] in lacking else {})) for x in launchers],
                'running': running,
                'state': state, 'busy': busy, 'note': note, 'doing': self.doing, 'last': last,
                'loads_in': loads if isinstance(loads, str) else ''}

    # ---- switching

    def ask(self, action, model=None, force=False):
        """Start a switch: (http status, answer). action 'start' (with a launcher's id) or 'stop'."""
        launchers = {x['id']: x for x in self.launchers()}
        if action == 'start' and model not in launchers:
            return 404, {'error': 'no_model', 'message': f'There is no launcher {model} in PocketGod\'s settings.'}
        if action == 'start':
            said = missing(launchers[model])                           # (asked again now: it may just have been installed)
            if said:
                return 409, {'error': 'not_installed', 'message': said}
        with self.lock:
            if self.doing:
                return 409, {'error': 'switching', 'message': 'A model is being started or stopped already.',
                             'doing': self.doing}
            now = self.running(list(launchers.values()))
            status = self.status() if now else None
            state, busy, _ = self.look(status) if now else ('stopped', False, None)
            if action == 'start' and now == model and state in ('ready', 'starting', 'sleeping'):
                return 200, {'already': True, 'running': model}
            if action == 'stop' and not now:
                return 200, {'already': True, 'running': None}
            if busy and not force:
                return 409, {'error': 'busy', 'message': 'The model is answering or holding a request right now.'}
            name = launchers[model]['name'] if action == 'start' else (
                launchers[now]['name'] if now in launchers else 'the model')
            self.doing = {'action': action, 'model': model if action == 'start' else now, 'name': name,
                          'step': 'stopping' if now else 'starting', 'since': time.time()}
        threading.Thread(target=self._switch, args=(action, launchers.get(model), now, launchers, status),
                         daemon=True).start()
        return 202, {'doing': self.doing}

    def _switch(self, action, target, now, launchers, status):
        ok, message = True, ''
        try:
            if now:
                self.doing['step'] = 'stopping'
                self.say(f'Stopping the running model{" for " + target["name"] if target else ""}.')
                ok, message = self._stop(launchers.get(now), status)
            if ok and target:
                self.doing['step'] = 'starting'
                self.say(f'Starting {target["name"]}.')
                ok, message = self._start(target)
            if ok and not message:
                loads = self.cfg().get('loads_in')
                message = (f'{target["name"]} started' + (f': it loads in {loads}.' if isinstance(loads, str) and loads
                                                          else '.')) if target else 'The model stopped.'
        except Exception as e:  # noqa: BLE001
            ok, message = False, f'It went wrong: {e!r}'
        self.say(message)
        self.last = {'action': action, 'model': (target or {}).get('id'), 'name': (target or {}).get('name'),
                     'ok': ok, 'message': message, 'at': time.time()}
        if not ok or not target:
            self.started = None
        self.seen = (None, None)
        self.doing = None

    def _wait_closed(self, port, seconds):
        end = time.time() + seconds
        while time.time() < end:
            if not port_open(port):
                return True
            time.sleep(0.5)
        return not port_open(port)

    def _from(self, pid, folder):
        """The topmost of pid and its parents (3 up) that runs from folder: a model server's own window."""
        folder, top, seen = norm(folder), None, 0
        while pid and seen < 4:
            info = process_info(pid)
            text = norm(info.get('ExecutablePath') or '') + ' ' + norm(info.get('CommandLine') or '')
            if not info or not folder or folder not in text:
                break
            top, pid, seen = int(info['ProcessId']), info.get('ParentProcessId'), seen + 1
        return top

    def _stop(self, launcher, status):
        c, port = self.cfg(), self.port()
        if launcher and launcher.get('stop'):
            shell(launcher['stop'])
        else:
            pid = listening_pid(port) if port else None
            if pid:
                window, _ = self._window(pid, self.launchers())
                kill_tree(window or pid)
        if port and not self._wait_closed(port, 30):
            return False, f'Something still answers at port {port}: close the model\'s window on the computer.'
        second = c.get('server_port') if isinstance(c.get('server_port'), dict) else {}
        other = (status or {}).get(second.get('field')) if second.get('field') else None
        if isinstance(other, int) and other != port and not self._wait_closed(other, 15):
            pid = listening_pid(other)
            top = self._from(pid, second.get('from') or '') if pid else None
            if top:
                kill_tree(top)
            if not self._wait_closed(other, 30):
                return False, f'Something still listens at port {other}, the model server\'s: look on the computer.'
        settle = c.get('settle')
        time.sleep(settle if isinstance(settle, (int, float)) and 0 <= settle <= 30 else 3)   # (memory given back)
        return True, ''

    def _start(self, target):
        if target['file']:
            pid = launch_window(target['file'], os.path.dirname(target['file']))
        else:
            pid = shell(target['start'], window=True)
        self.started = (target['id'], time.time(), pid)
        port = self.port()
        if not port:
            return True, ''
        wait = self.cfg().get('start_wait')
        end = time.time() + (wait if isinstance(wait, (int, float)) and 5 <= wait <= 600 else 60)
        while time.time() < end:
            if port_open(port):
                return True, ''
            time.sleep(1)
        return False, f'{target["name"]}\'s window opened, but nothing answered at port {port} within a minute: ' \
                      'look at that window on the computer.'
