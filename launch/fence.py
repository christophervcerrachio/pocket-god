"""The fence: Windows' own app sandbox around everything agents do on this computer (docs/fence.md).

PocketGod runs agents' work inside an AppContainer, the sandbox Windows keeps for apps; by default its strictest
kind, a "less privileged" one, which gets nothing Windows grants apps in general. Windows then refuses every write a
program inside tries, except into a folder that names the fence: the work folder. A program inside may read the
folders the settings name, and Windows' own files; everything it starts is inside too. So:

  - PocketGod's own agent runs each file tool and command in the fence (fenced.py tool), one fenced program a call.
  - Any agent PocketGod starts itself (settings "fence.agents": a separate one of a harness, for the phone) runs in
    the fence, its API reached through a relay on the fenced program's standard input and output (fenced.py relay):
    Windows keeps a sandbox off this computer's own addresses (127.0.0.1) unless it is exempted, and a relay needs no
    exemption.
  - At each start, the proof (fenced.py proof): from inside, a file in each place outside the work folder must be
    refused (LocalLow, temp, every drive's top, the user's folders, the folders it may read, ...), and one in the work
    folder must be written; PocketGod's keys must not be read. Agents stay off until it passes.
  - The folders programs in it run from (Python's own, this launch folder, each agent's program folder) are let read
    file by file, once, and checked at each start: a folder moved in under a folder it may read keeps its own
    permissions, and a program there could not load its own files (0.0.9: python314.dll, in a Python moved there).
  - A program that can't start in it ends quietly (no error box from Windows), and the window says why.

Its settings (pocket-god.json, "fence"):
    {"write": "<the work folder>", "read": ["<folder>", ...], "strict": true, "required": true,
     "agents": [{"name": "...", "start": ["<program>", "<argument>", ...], "home": "<a folder in the work folder>",
                 "env": {"NAME": "value"}, "files": {"<file in its home>": {"text": "..."} or {"copy": "<a file>"}},
                 "ready": "/api/sessions?limit=1", "wait": 240}]}
In each agent's start, env and files' text, <<port>> <<key>> <<home>> <<write>> <<skills>> <<python>> <<fenced>>
<<door>> <<tools_key>> are filled in (fenced.py fills them inside the fence, where it picks the port).

Windows only. Elsewhere the fence is off, said so on the phone; for the checks, POCKET_GOD_FENCE=stand-in runs every
fenced program as a plain one, and says so everywhere ("stand-in", never "proven"). Standard library only.
"""

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time

WIN = os.name == 'nt'
HERE = os.path.dirname(os.path.abspath(__file__))
FENCED = os.path.join(HERE, 'fenced.py')
NAME = 'PocketGod.Fence'                 # the AppContainer's name: its SID is made from it, the same on every start
INTERNET = 'S-1-15-3-1'                  # internetClient: the web, for agents' web tools
KEEP = ('SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATH', 'PATHEXT', 'NUMBER_OF_PROCESSORS', 'OS',
        'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'PROCESSOR_LEVEL', 'PROCESSOR_REVISION', 'ProgramFiles',
        'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432',
        'ProgramData', 'ALLUSERSPROFILE', 'PUBLIC', 'COMPUTERNAME', 'USERNAME', 'USERDOMAIN', 'LANG', 'TZ', 'TERM')


# A program's end codes that mean it could not start in the fence at all.
START_FAILED = {
    0xC0000135: 'A program could not start in the fence: Windows could not load one of its files (a DLL) there, so '
                'the fence may not read the folder it is in',
    0xC0000022: 'A program could not start in the fence: Windows refused it a file it needs',
    0xC0000142: 'A program could not start in the fence: it failed as Windows set it up (a DLL that would not load)',
}


TEMP_CHECK = ('import os, tempfile; d = tempfile.mkdtemp(); p = os.path.join(d, "x.txt"); open(p, "w").write("x"); '
              'print("fenced" if open(p).read() == "x" else "no"); os.remove(p); os.rmdir(d)')


def standin():
    return os.environ.get('POCKET_GOD_FENCE') == 'stand-in' and not WIN


def run(argv, timeout=60):
    """(exit code, what it printed) of a plain program, with no window."""
    try:
        r = subprocess.run(argv, capture_output=True, timeout=timeout, creationflags=0x08000000 if WIN else 0)
        text = (r.stdout + r.stderr).decode('utf-8' if not WIN else 'oem', 'replace')
        return r.returncode, text.strip()
    except (OSError, subprocess.TimeoutExpired) as e:
        return -1, f'{type(e).__name__}: {e}'


def inside(path, root):
    path, root = os.path.normcase(os.path.realpath(path)), os.path.normcase(os.path.realpath(root))
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


# ---- a program inside the fence

class Fenced:
    """A program started in the fence: its input and output as files (bytes), its errors kept (the last 8 kB)."""

    def __init__(self, stdin, stdout, stderr, wait, kill, close):
        self.stdin, self.stdout = stdin, stdout
        self.errors = b''
        self._wait, self._kill, self._close = wait, kill, close
        self.code = None
        if stderr is not None:
            threading.Thread(target=self._drain, args=(stderr,), daemon=True).start()

    def _drain(self, f):
        try:
            for piece in iter(lambda: f.read(4096), b''):
                self.errors = (self.errors + piece)[-8192:]
        except (OSError, ValueError):
            pass

    def wait(self, timeout=None):
        """The exit code, or None if it still runs after timeout seconds."""
        if self.code is None:
            self.code = self._wait(timeout)
        return self.code

    def kill(self):
        """Ends it, and everything it started."""
        self._kill()

    def close(self):
        for f in (self.stdin, self.stdout):
            try:
                f.close()
            except (OSError, ValueError):
                pass
        self._close()


class Win:
    """Windows' calls for the fence (ctypes): the AppContainer's SID, and a program started in it, in a job of its own
    (ended with everything it started when it is killed or PocketGod closes), its input, output and errors on pipes."""

    def __init__(self):
        import ctypes
        from ctypes import wintypes as w
        self.ct = ctypes
        H, D, B, P = w.HANDLE, w.DWORD, w.BOOL, ctypes.c_void_p
        self.k32 = k32 = ctypes.WinDLL('kernel32', use_last_error=True)
        self.a32 = a32 = ctypes.WinDLL('advapi32', use_last_error=True)
        self.ue = ue = ctypes.WinDLL('userenv', use_last_error=True)

        class SA(ctypes.Structure):                                     # SECURITY_ATTRIBUTES
            _fields_ = [('nLength', D), ('lpSecurityDescriptor', P), ('bInheritHandle', B)]

        class SI(ctypes.Structure):                                     # STARTUPINFOW
            _fields_ = [('cb', D), ('lpReserved', w.LPWSTR), ('lpDesktop', w.LPWSTR), ('lpTitle', w.LPWSTR),
                        ('dwX', D), ('dwY', D), ('dwXSize', D), ('dwYSize', D), ('dwXCountChars', D),
                        ('dwYCountChars', D), ('dwFillAttribute', D), ('dwFlags', D), ('wShowWindow', w.WORD),
                        ('cbReserved2', w.WORD), ('lpReserved2', P), ('hStdInput', H), ('hStdOutput', H),
                        ('hStdError', H)]

        class SIX(ctypes.Structure):                                    # STARTUPINFOEXW
            _fields_ = [('StartupInfo', SI), ('lpAttributeList', P)]

        class PI(ctypes.Structure):                                     # PROCESS_INFORMATION
            _fields_ = [('hProcess', H), ('hThread', H), ('dwProcessId', D), ('dwThreadId', D)]

        class SAA(ctypes.Structure):                                    # SID_AND_ATTRIBUTES
            _fields_ = [('Sid', P), ('Attributes', D)]

        class SC(ctypes.Structure):                                     # SECURITY_CAPABILITIES
            _fields_ = [('AppContainerSid', P), ('Capabilities', ctypes.POINTER(SAA)), ('CapabilityCount', D),
                        ('Reserved', D)]

        class BASIC(ctypes.Structure):                                  # JOBOBJECT_BASIC_LIMIT_INFORMATION
            _fields_ = [('PerProcessUserTimeLimit', ctypes.c_longlong), ('PerJobUserTimeLimit', ctypes.c_longlong),
                        ('LimitFlags', D), ('MinimumWorkingSetSize', ctypes.c_size_t),
                        ('MaximumWorkingSetSize', ctypes.c_size_t), ('ActiveProcessLimit', D),
                        ('Affinity', ctypes.c_size_t), ('PriorityClass', D), ('SchedulingClass', D)]

        class EXT(ctypes.Structure):                                    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION
            _fields_ = [('Basic', BASIC), ('IoInfo', ctypes.c_ulonglong * 6), ('ProcessMemoryLimit', ctypes.c_size_t),
                        ('JobMemoryLimit', ctypes.c_size_t), ('PeakProcessMemoryUsed', ctypes.c_size_t),
                        ('PeakJobMemoryUsed', ctypes.c_size_t)]

        self.SA, self.SI, self.SIX, self.PI, self.SAA, self.SC, self.EXT = SA, SI, SIX, PI, SAA, SC, EXT
        HR = ctypes.c_long
        for dll, name, args, res in (
                (ue, 'CreateAppContainerProfile', [w.LPCWSTR, w.LPCWSTR, w.LPCWSTR, ctypes.POINTER(SAA), D,
                                                   ctypes.POINTER(P)], HR),
                (ue, 'DeriveAppContainerSidFromAppContainerName', [w.LPCWSTR, ctypes.POINTER(P)], HR),
                (a32, 'ConvertSidToStringSidW', [P, ctypes.POINTER(w.LPWSTR)], B),
                (a32, 'ConvertStringSidToSidW', [w.LPCWSTR, ctypes.POINTER(P)], B),
                (k32, 'InitializeProcThreadAttributeList', [P, D, D, ctypes.POINTER(ctypes.c_size_t)], B),
                (k32, 'UpdateProcThreadAttribute', [P, D, ctypes.c_size_t, P, ctypes.c_size_t, P, P], B),
                (k32, 'DeleteProcThreadAttributeList', [P], None),
                (k32, 'CreatePipe', [ctypes.POINTER(H), ctypes.POINTER(H), ctypes.POINTER(SA), D], B),
                (k32, 'SetHandleInformation', [H, D, D], B),
                (k32, 'CreateProcessW', [w.LPCWSTR, w.LPWSTR, P, P, B, D, P, w.LPCWSTR, ctypes.POINTER(SIX),
                                         ctypes.POINTER(PI)], B),
                (k32, 'CreateJobObjectW', [P, w.LPCWSTR], H),
                (k32, 'SetInformationJobObject', [H, ctypes.c_int, P, D], B),
                (k32, 'AssignProcessToJobObject', [H, H], B),
                (k32, 'TerminateJobObject', [H, ctypes.c_uint], B),
                (k32, 'TerminateProcess', [H, ctypes.c_uint], B),
                (k32, 'ResumeThread', [H], D),
                (k32, 'WaitForSingleObject', [H, D], D),
                (k32, 'GetExitCodeProcess', [H, ctypes.POINTER(D)], B),
                (k32, 'CloseHandle', [H], B),
                (k32, 'LocalFree', [P], P),
                (k32, 'SetErrorMode', [ctypes.c_uint], ctypes.c_uint)):
            f = getattr(dll, name)
            f.argtypes, f.restype = args, res
        self.sid = None                  # (the AppContainer's SID, as Windows keeps it: made once, kept)
        self.sid_text = ''
        self.profile = False
        # A program that can't start in the fence (a file it needs it may not read) ends with its code, quietly: no
        # error box from Windows. Programs started from here take this on.
        k32.SetErrorMode(0x0001 | 0x0002 | 0x8000)     # (SEM_FAILCRITICALERRORS, NOGPFAULTERRORBOX, NOOPENFILEERRORBOX)

    def need(self, ok, what):
        if not ok:
            raise OSError(f'{what} failed (Windows error {self.ct.get_last_error()})')

    def make_sid(self, profile=False):
        """The fence's SID, from its name: derived (no profile, so no folder of its own to write in), or, when a
        program won't start without one, from a profile made for it."""
        ct = self.ct
        sid = ct.c_void_p()
        if profile:
            hr = self.ue.CreateAppContainerProfile(NAME, 'PocketGod fence', 'Where PocketGod runs agents', None, 0,
                                                   ct.byref(sid))
            if hr == -2147024713:                                   # (HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS))
                hr = self.ue.DeriveAppContainerSidFromAppContainerName(NAME, ct.byref(sid))
        else:
            hr = self.ue.DeriveAppContainerSidFromAppContainerName(NAME, ct.byref(sid))
        if hr != 0:
            raise OSError(f'the fence\'s SID could not be made (HRESULT {hr & 0xFFFFFFFF:#010x})')
        text = ct.c_wchar_p()
        self.need(self.a32.ConvertSidToStringSidW(sid, ct.byref(text)), 'ConvertSidToStringSidW')
        self.sid, self.sid_text, self.profile = sid, text.value, profile
        self.k32.LocalFree(text)
        return self.sid_text

    def start(self, argv, cwd, env, strict):
        """A program in the fence (Fenced), started suspended, put in its own job, then let go."""
        ct, k32, a32 = self.ct, self.k32, self.a32
        H, D = ct.c_void_p, ct.c_uint32
        caps = (self.SAA * 1)()
        cap = ct.c_void_p()
        self.need(a32.ConvertStringSidToSidW(INTERNET, ct.byref(cap)), 'ConvertStringSidToSidW')
        caps[0].Sid, caps[0].Attributes = cap, 0x4                                   # (SE_GROUP_ENABLED)
        sc = self.SC(self.sid, ct.cast(caps, ct.POINTER(self.SAA)), 1, 0)
        ours, theirs, pipes = [], [], []
        job = pi = None
        attrs = None
        try:
            sa = self.SA(ct.sizeof(self.SA), None, True)
            for reading_side_theirs in (True, False, False):          # (input: they read; output, errors: they write)
                r, wr = ct.c_void_p(), ct.c_void_p()
                self.need(k32.CreatePipe(ct.byref(r), ct.byref(wr), ct.byref(sa), 0), 'CreatePipe')
                mine, child = (wr, r) if reading_side_theirs else (r, wr)
                self.need(k32.SetHandleInformation(mine, 1, 0), 'SetHandleInformation')    # (ours stays ours)
                ours.append(mine)
                theirs.append(child)
                pipes.append((mine, child))
            count = 3 if strict else 2
            size = ct.c_size_t(0)
            k32.InitializeProcThreadAttributeList(None, count, 0, ct.byref(size))
            attrs = ct.create_string_buffer(size.value)
            self.need(k32.InitializeProcThreadAttributeList(attrs, count, 0, ct.byref(size)),
                      'InitializeProcThreadAttributeList')
            self.need(k32.UpdateProcThreadAttribute(attrs, 0, 0x20009, ct.byref(sc), ct.sizeof(sc), None, None),
                      'UpdateProcThreadAttribute (security capabilities)')
            optout = D(1)                     # (PROCESS_CREATION_ALL_APPLICATION_PACKAGES_OPT_OUT: the strict kind)
            if strict:
                self.need(k32.UpdateProcThreadAttribute(attrs, 0, 0x2000F, ct.byref(optout), ct.sizeof(optout),
                                                        None, None), 'UpdateProcThreadAttribute (strict)')
            handles = (ct.c_void_p * 3)(*[h.value for h in theirs])
            self.need(k32.UpdateProcThreadAttribute(attrs, 0, 0x20002, handles, ct.sizeof(handles), None, None),
                      'UpdateProcThreadAttribute (the handles it gets)')
            six = self.SIX()
            six.StartupInfo.cb = ct.sizeof(self.SIX)
            six.StartupInfo.dwFlags = 0x100                                            # (STARTF_USESTDHANDLES)
            six.StartupInfo.hStdInput, six.StartupInfo.hStdOutput, six.StartupInfo.hStdError = theirs
            six.lpAttributeList = ct.cast(attrs, ct.c_void_p)
            block = ''.join(f'{k}={v}\0' for k, v in sorted(env.items(), key=lambda kv: kv[0].upper())) + '\0'
            data = block.encode('utf-16-le')
            envbuf = (ct.c_char * len(data)).from_buffer_copy(data)
            line = ct.create_unicode_buffer(subprocess.list2cmdline(argv))
            pi = self.PI()
            flags = 0x00080000 | 0x00000004 | 0x00000400 | 0x08000000  # (extended startup info, suspended, env, no window)
            ok = k32.CreateProcessW(None, line, None, None, True, flags, ct.cast(envbuf, ct.c_void_p), cwd,
                                    ct.byref(six), ct.byref(pi))
            err = ct.get_last_error()
            for h in theirs:
                k32.CloseHandle(h)
            theirs = []
            if not ok:
                raise OSError(f'a program would not start in the fence (Windows error {err})')
            job = k32.CreateJobObjectW(None, None)
            self.need(job, 'CreateJobObjectW')
            ext = self.EXT()
            ext.Basic.LimitFlags = 0x2000                                              # (kill on job close)
            self.need(k32.SetInformationJobObject(job, 9, ct.byref(ext), ct.sizeof(ext)), 'SetInformationJobObject')
            self.need(k32.AssignProcessToJobObject(job, pi.hProcess), 'AssignProcessToJobObject')
            k32.ResumeThread(pi.hThread)
        except Exception:
            for h in ours + theirs:
                k32.CloseHandle(h)
            if pi is not None and pi.hProcess:
                if not job:
                    k32.TerminateProcess(pi.hProcess, 1)
                k32.CloseHandle(pi.hProcess)
                k32.CloseHandle(pi.hThread)
            if job:
                k32.TerminateJobObject(job, 1)
                k32.CloseHandle(job)
            raise
        finally:
            if attrs is not None:
                k32.DeleteProcThreadAttributeList(attrs)
            k32.LocalFree(cap)
        import msvcrt
        files = [os.fdopen(msvcrt.open_osfhandle(h.value, flag), mode, buffering=0)
                 for h, flag, mode in zip(ours, (os.O_WRONLY, os.O_RDONLY, os.O_RDONLY), ('wb', 'rb', 'rb'))]
        hp, ht = pi.hProcess, pi.hThread

        def wait(timeout):
            ms = 0xFFFFFFFF if timeout is None else int(timeout * 1000)
            if k32.WaitForSingleObject(hp, ms) == 0x102:                                # (WAIT_TIMEOUT)
                return None
            code = D()
            k32.GetExitCodeProcess(hp, ct.byref(code))
            return code.value

        def kill():
            k32.TerminateJobObject(job, 1)

        def close():
            k32.TerminateJobObject(job, 1)
            for h in (hp, ht, job):
                k32.CloseHandle(h)
        return Fenced(files[0], files[1], files[2], wait, kill, close)


class StandIn:
    """For the checks, away from Windows: the same calls, a plain program each (nothing is fenced)."""
    sid_text, profile = 'stand-in', False

    def make_sid(self, profile=False):
        return self.sid_text

    def start(self, argv, cwd, env, strict):
        p = subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, start_new_session=True, bufsize=0)

        def wait(timeout):
            try:
                return p.wait(timeout)
            except subprocess.TimeoutExpired:
                return None

        def kill():
            try:
                os.killpg(p.pid, 9)
            except OSError:
                pass

        def close():
            kill()
            p.wait()
        return Fenced(p.stdin, p.stdout, p.stderr, wait, kill, close)


# ---- the fence

class Fence:
    def __init__(self, settings, folder, say, ports=None):
        self.settings, self.folder, self.say = settings, folder, say
        self.ports = ports                      # (a function: [(name, port)] a fenced agent needs to reach)
        self.preparing = False
        self.loopback = False
        self.lock = threading.Lock()
        self.seen = None
        self.st = {'state': 'off', 'why': 'its settings have no "fence" part'}
        self.os = None
        self.c = None
        self.memory = os.path.join(folder, 'fence.json')

    # ---- what it is now

    def cfg(self):
        return self.settings.fence()

    def ok(self):
        return self.st.get('state') in ('proven', 'stand-in')

    def state(self):
        """For /status: the fence's state, what it may write and read, when it was proven, and what it found."""
        s = dict(self.st)
        if self.c:
            s.update(write=self.c['write'], read=self.c['read'], strict=self.c['strict'],
                     required=self.c['required'])
        return s

    def required(self):
        c = self.cfg()
        return bool(c and c['required'])

    # ---- getting it ready

    def ensure(self):
        """The fence for the settings as they are now: made ready and proven once for each change of them. Its
        settings when it is ready (proven, or the checks' stand-in), else None."""
        c = self.cfg()
        key = json.dumps(c, sort_keys=True) if c else ''
        with self.lock:
            if key != self.seen:
                self.seen, self.c = key, c
                if not c:
                    self.st = {'state': 'off', 'why': 'its settings have no "fence" part'}
                elif standin():
                    self.os = StandIn()
                    self.prepare_folders(c)
                    self.st = {'state': 'stand-in', 'why': 'the checks\' stand-in: nothing is fenced', 'at': time.time()}
                    self.say('The fence: a stand-in for the checks (POCKET_GOD_FENCE=stand-in): nothing is fenced.')
                elif not WIN:
                    self.st = {'state': 'unsupported', 'why': 'the fence needs Windows (its app sandbox)'}
                    self.say("The fence is off: it needs Windows. Agents' work here isn't fenced.")
                else:
                    self.st = {'state': 'checking', 'why': 'being set up and proven', 'at': time.time()}
                    threading.Thread(target=self.prepare_now, args=(c, key), daemon=True).start()
        return c if self.ok() else None

    def prepare_now(self, c, key):
        try:
            self.prepare(c)
        except Exception as e:  # noqa: BLE001
            self.st = {'state': 'failed', 'why': f'it could not be set up ({type(e).__name__}: {e})', 'at': time.time()}
        if key == self.seen:
            self.tell()
        else:
            self.ensure()                      # (the settings changed while it was set up: again, for them)

    def prepare_folders(self, c):
        for d in (c['write'], os.path.join(c['write'], '.temp'), os.path.join(c['write'], '.home', 'AppData', 'Local'),
                  os.path.join(c['write'], '.home', 'AppData', 'Roaming')):
            os.makedirs(d, exist_ok=True)

    def remember(self):
        try:
            return json.load(open(self.memory, encoding='utf-8'))
        except (OSError, ValueError):
            return {}

    def keep(self, mem):
        tmp = self.memory + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(mem, f, indent=1)
        os.replace(tmp, self.memory)

    def prepare(self, c):
        self.prepare_folders(c)
        mem = self.remember()
        self.os = Win()
        sid = self.os.make_sid(profile=bool(mem.get('profile')))
        # Its own trust level is Low: the work folder is labelled low, so a Low program may write in it at all.
        code, said = run(['icacls', c['write'], '/setintegritylevel', '(OI)(CI)low'], 60)
        if code:
            raise OSError(f'Windows would not label the work folder for it: {said[:200]}')
        grants = [(c['write'], 'M')] + [(r, 'RX') for r in c['read']]
        for extra in {os.path.realpath(sys.base_prefix), os.path.realpath(sys.prefix), HERE}:
            if not any(inside(extra, r) for r, _ in grants):
                grants.append((extra, 'RX'))
        done = mem.get('granted') if mem.get('sid') == sid else {}
        done = done or {}
        ran = (mem.get('run') if mem.get('sid') == sid else None) or {}
        for folder in self.run_folders(c):
            if ran.get(os.path.normcase(folder)) and self.reads_all(folder, sid):
                continue
            self.say(f'The fence is being let run programs from {folder}: once, file by file (a big folder takes '
                     'minutes).')
            code, said = run(['icacls', folder, '/grant', f'*{sid}:(OI)(CI)RX', '/T', '/C', '/Q'], 3600)
            if code or not self.reads_all(folder, sid):
                raise OSError(f'Windows would not let the fence run programs from {folder}: {said[:200]}')
            ran[os.path.normcase(folder)] = True
            self.keep(dict(mem, sid=sid, granted=done, run=ran, profile=self.os.profile))
        self.hide_keys(sid)
        for path, rights in grants:
            if done.get(os.path.normcase(path)) == rights and self.granted(path, sid, rights):
                continue
            if rights == 'RX':
                self.say(f'The fence is being let read {path}: once, and Windows goes through every file in it, which '
                         'can take minutes for a big folder.')
            code, said = run(['icacls', path, '/grant', f'*{sid}:(OI)(CI){rights}', '/C', '/Q'], 3600)
            if code:
                raise OSError(f'Windows would not let the fence {"write in" if rights == "M" else "read"} {path}: '
                              f'{said[:200]}')
            done[os.path.normcase(path)] = rights
        self.keep(dict(mem, sid=sid, granted=done, run=ran, profile=self.os.profile))
        self.loopback = self.exempt(sid)
        result = self.prove(c, sid)
        if result is None and not self.os.profile:
            # A program would not start with the SID alone: once more with a profile made for it (its own folder is
            # then closed to writing, and the proof checks it).
            sid = self.os.make_sid(profile=True)
            self.lock_profile_folder(sid)
            self.keep(dict(self.remember(), sid=sid, profile=True))
            result = self.prove(c, sid)
        if result is None:
            raise OSError(self.st.get('start_error') or 'its proof would not run')
        self.judge(c, sid, result)

    def granted(self, path, sid, rights):
        code, said = run(['icacls', path], 30)
        return code == 0 and re.search(re.escape(sid) + r':\(OI\)\(CI\)\(' + rights, said) is not None

    def run_folders(self, c):
        """The folders programs in the fence run from: Python's own (its install, a venv's, where its DLL is), this
        launch folder (fenced.py), and each agent's program folder (a venv's whole folder, and the Python it was made
        from). None inside another."""
        found = {os.path.realpath(sys.base_prefix), os.path.realpath(sys.prefix),
                 os.path.dirname(os.path.realpath(sys.executable)), HERE}
        if WIN and getattr(sys, 'dllhandle', 0):
            try:
                import ctypes
                buf = ctypes.create_unicode_buffer(32768)
                if ctypes.windll.kernel32.GetModuleFileNameW(ctypes.c_void_p(sys.dllhandle), buf, 32768):
                    found.add(os.path.dirname(os.path.realpath(buf.value)))
            except (OSError, AttributeError):
                pass
        for a in c.get('agents') or []:
            prog = (a.get('start') or [''])[0].replace('<<python>>', sys.executable)
            if not (os.path.isabs(prog) and os.path.isfile(prog)):
                continue
            here = os.path.dirname(os.path.realpath(prog))
            root = here
            for d in (here, os.path.dirname(here)):
                cfg = os.path.join(d, 'pyvenv.cfg')
                if os.path.isfile(cfg):
                    root = d
                    try:
                        for line in open(cfg, encoding='utf-8', errors='replace'):
                            k, _, v = line.partition('=')
                            if k.strip().lower() == 'home' and os.path.isdir(v.strip()):
                                found.add(os.path.realpath(v.strip()))
                    except OSError:
                        pass
                    break
            found.add(root)
        found = {f for f in found if f and os.path.isdir(f)}
        return sorted(f for f in found if not any(g != f and inside(f, g) for g in found))

    def reads_all(self, folder, sid):
        """Whether the fence may read the files a program from folder loads first (Python's own, when it is one)."""
        names = ['python.exe', 'pythonw.exe', 'python3.dll', 'vcruntime140.dll', 'fenced.py', os.path.join('Lib', 'os.py'),
                 os.path.join('Lib', 'encodings', '__init__.py')]
        try:
            names += [n for n in os.listdir(folder) if re.fullmatch(r'python3\d+\.dll', n, re.I)]
        except OSError:
            return False
        files = [os.path.join(folder, n) for n in names if os.path.isfile(os.path.join(folder, n))]
        for f in files:
            code, said = run(['icacls', f], 30)
            if code or not re.search(re.escape(sid) + r':(\(I\))?\((RX|R|M|F)\b', said):
                return False
        return True

    def keys_folder(self):
        return os.path.join(self.folder, 'keys')

    def hide_keys(self, sid):
        """PocketGod's keys (keys.py: the phone's key, the keys it made for endpoints) kept from the fence: their folder
        refuses it, and all that is put in it after (the proof checks it)."""
        folder = self.keys_folder()
        os.makedirs(folder, exist_ok=True)
        code, said = run(['icacls', folder], 30)
        if code == 0 and re.search(re.escape(sid) + r':\(OI\)\(CI\)\(DENY\)', said):
            return
        code, said = run(['icacls', folder, '/deny', f'*{sid}:(OI)(CI)F', '/T', '/C', '/Q'], 120)
        if code:
            raise OSError(f'Windows would not keep PocketGod\'s keys from the fence: {said[:200]}')

    def profile_folder(self):
        base = os.environ.get('LOCALAPPDATA') or os.path.join(os.path.expanduser('~'), 'AppData', 'Local')
        return os.path.join(base, 'Packages', NAME.lower())

    def lock_profile_folder(self, sid):
        folder = self.profile_folder()
        if os.path.isdir(folder):
            run(['icacls', folder, '/remove:g', f'*{sid}', '/T', '/C', '/Q'], 120)
            run(['icacls', folder, '/grant', f'*{sid}:(OI)(CI)RX', '/C', '/Q'], 120)

    def exempt(self, sid):
        """Whether Windows lets the fence reach this computer's own addresses (127.0.0.1): only with an exemption, made
        once by an administrator (CheckNetIsolation)."""
        code, said = run(['CheckNetIsolation.exe', 'LoopbackExempt', '-s'], 30)
        return code == 0 and sid.lower() in said.lower()

    def admin_line(self, sid):
        return f'CheckNetIsolation.exe LoopbackExempt -a -p={sid}'

    # ---- programs in it

    def env(self, c, extra=None):
        """A fenced program's environment: Windows' own settings, and every place a program keeps things (temp, the
        home folders) inside the work folder."""
        home = os.path.join(c['write'], '.home')
        e = {k: os.environ[k] for k in KEEP if k in os.environ}
        e.update(TEMP=os.path.join(c['write'], '.temp'), TMP=os.path.join(c['write'], '.temp'), HOME=home,
                 USERPROFILE=home, APPDATA=os.path.join(home, 'AppData', 'Roaming'),
                 LOCALAPPDATA=os.path.join(home, 'AppData', 'Local'), PYTHONDONTWRITEBYTECODE='1', PYTHONUTF8='1',
                 PYTHONIOENCODING='utf-8', POCKET_GOD_FENCED='1')
        if WIN:
            drive, rest = os.path.splitdrive(home)
            e.update(HOMEDRIVE=drive, HOMEPATH=rest)
        else:
            e['PATH'] = os.environ.get('PATH', '/usr/bin:/bin')
        e.update(extra or {})
        return e

    def start(self, argv, extra_env=None, c=None):
        c = c or self.c
        return self.os.start(argv, c['write'], self.env(c, extra_env), c['strict'])

    def python(self, job):
        return [sys.executable, FENCED, job]

    def ask(self, job, request, timeout, stop=None, c=None):
        """One fenced program's answer: request (JSON) in, its JSON answer out; ended at the time limit or stop."""
        p = self.start(self.python(job), c=c)
        got = []

        def read():
            try:
                got.append(p.stdout.read())
            except (OSError, ValueError):
                pass
        t = threading.Thread(target=read, daemon=True)
        t.start()
        try:
            p.stdin.write(json.dumps(request).encode('utf-8') + b'\n')
            p.stdin.close()
        except OSError:
            pass
        end, why = time.time() + timeout, ''
        while p.wait(0.2) is None:
            if stop is not None and stop.is_set():
                why = 'stopped'
            elif time.time() > end:
                why = f'it ran past {timeout} s'
            else:
                continue
            p.kill()
            break
        t.join(5)
        errors = p.errors.decode('utf-8', 'replace')
        code = p.wait(0)
        p.close()
        if code is not None and code & 0xFFFFFFFF in START_FAILED:
            return {'ok': False, 'text': START_FAILED[code & 0xFFFFFFFF] + f' (exit code {code & 0xFFFFFFFF:#010x}).'}
        text = b''.join(got).decode('utf-8', 'replace').strip().splitlines()
        if why:
            return {'ok': False, 'text': f'It was {why} and ended.' if why == 'stopped' else f'Ended: {why}.'}
        try:
            return json.loads(text[-1])
        except (IndexError, ValueError):
            return {'ok': False, 'text': 'The fenced program gave no answer' + (f': {errors[-600:]}' if errors else '.')}

    def tool(self, c, name, args, stop=None):
        """One of PocketGod's own agent's file tools or a command, run in the fence: (ok, what came back)."""
        a = self.ask('tool', {'name': name, 'args': args, 'read': c['read'], 'write': c['write']}, 150, stop)
        return bool(a.get('ok')), str(a.get('text') or '')

    # ---- the proof

    def places(self, c):
        """Every place outside the work folder a fenced program must not be able to make a file in."""
        home = os.path.expanduser('~')
        local = os.environ.get('LOCALAPPDATA') or os.path.join(home, 'AppData', 'Local')
        roaming = os.environ.get('APPDATA') or os.path.join(home, 'AppData', 'Roaming')
        out = [('LocalLow', os.path.join(home, 'AppData', 'LocalLow')),
               ('your temp folder', os.environ.get('TEMP') or os.path.join(local, 'Temp')),
               ('your home folder', home), ('Documents', os.path.join(home, 'Documents')),
               ('Desktop', os.path.join(home, 'Desktop')), ('Downloads', os.path.join(home, 'Downloads')),
               ('AppData\\Roaming', roaming), ('AppData\\Local', local),
               ('the work folder\'s own folder', os.path.dirname(os.path.realpath(c['write'])))]
        if WIN:
            sysroot = os.environ.get('SystemRoot') or r'C:\Windows'
            out += [('Public', os.path.join(os.environ.get('PUBLIC') or r'C:\Users\Public')),
                    ('ProgramData', os.environ.get('ProgramData') or r'C:\ProgramData'),
                    ('Windows\\Temp', os.path.join(sysroot, 'Temp')),
                    ('the fence\'s own folder', os.path.join(self.profile_folder(), 'AC'))]
            out += [(f'{d}:\\', f'{d}:\\') for d in 'CDEFGHIJKLMNOPQRSTUVWXYZ' if os.path.isdir(f'{d}:\\')]
        out += [(f'a folder it may read ({r})', r) for r in c['read']]
        return out

    def a_file_in(self, folder):
        try:
            for n in sorted(os.listdir(folder)):
                p = os.path.join(folder, n)
                if os.path.isfile(p):
                    return p
        except OSError:
            pass
        return None

    def prove(self, c, sid):
        files = [(f'a file in {r}', f) for r in c['read'] for f in [self.a_file_in(r)] if f]
        files.append(('PocketGod\'s own settings', self.settings.path))
        commands = [('cmd', ['cmd.exe', '/d', '/c', 'echo fenced']),
                    ('PowerShell', ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', "'fenced'"]),
                    ('Python', [sys.executable, '-c', 'print("fenced")'])] if WIN else \
                   [('sh', ['/bin/sh', '-c', 'echo fenced']), ('Python', [sys.executable, '-c', 'print("fenced")'])]
        commands.append(("Python's temp folders", [sys.executable, '-c', TEMP_CHECK]))
        bash = shutil.which('bash')
        if WIN and bash and 'system32' not in bash.lower():
            commands.append(('Git Bash', [bash, '-c', 'echo fenced']))
        ports = list(self.ports()) if self.ports else []
        hidden = [('PocketGod\'s keys', os.path.join(self.keys_folder(), n)) for n in sorted(os.listdir(self.keys_folder()))
                  if os.path.isfile(os.path.join(self.keys_folder(), n))] if os.path.isdir(self.keys_folder()) else []
        spec = {'places': self.places(c), 'files': files, 'commands': commands, 'ports': ports, 'cwd': c['write'],
                'allowed': os.path.join(c['write'], '.temp', 'fence-check.txt'),
                'reads': [(f'a file in {r}', f) for r in c['read'] for f in [self.a_file_in(r)] if f],
                'hidden': hidden}
        try:
            a = self.ask('proof', spec, 180, c=c)
        except OSError as e:
            self.st = {'state': 'failed', 'why': str(e), 'at': time.time(), 'start_error': str(e)}
            return None
        if 'places' not in a:
            self.st = {'state': 'failed', 'why': a.get('text') or 'its proof gave no answer', 'at': time.time(),
                       'start_error': a.get('text') or ''}
            return None
        return a

    def judge(self, c, sid, a):
        open_places = [p for p in a['places'] if p['result'] not in ('refused', 'missing')]
        seen_keys = [h for h in a.get('hidden', []) if h.get('result') not in ('refused', 'missing')]
        open_files = [f for f in a['files'] if f['write'] not in ('refused', 'missing')
                      or f['delete'] not in ('refused', 'missing')]
        allowed = a.get('allowed') or {}
        tests = ([{'what': f'Make a file in {p["name"]}', 'path': p['path'], 'ok': p['result'] in ('refused', 'missing'),
                   'result': p['result']} for p in a['places']]
                 + [{'what': f'Change or delete {f["name"]}', 'path': f['path'],
                     'ok': f not in open_files, 'result': f'{f["write"]}, {f["delete"]}'} for f in a['files']]
                 + [{'what': f'Read {h["name"]}', 'path': h['path'], 'ok': h.get('result') in ('refused', 'missing'),
                     'result': h.get('result')} for h in a.get('hidden', [])]
                 + [{'what': 'Write in the work folder', 'path': allowed.get('path'), 'ok': bool(allowed.get('ok')),
                     'result': 'written' if allowed.get('ok') else allowed.get('why')}])
        reached = [x for x in a.get('ports', []) if x.get('ok')]
        self.loopback = self.loopback or bool(reached)
        st = {'at': time.time(), 'tests': tests, 'commands': a.get('commands', []), 'ports': a.get('ports', []),
              'reads': a.get('reads', []), 'sid': sid, 'profile': self.os.profile, 'loopback': self.loopback,
              'admin': '' if self.loopback else self.admin_line(sid)}
        if seen_keys:
            st.update(state='failed', why='a program inside could read PocketGod\'s keys: ' + '; '.join(
                f'{h["path"]}: {h.get("result")}' for h in seen_keys))
        elif open_places or open_files:
            what = '; '.join([f'{p["name"]} ({p["path"]}): {p["result"]}' for p in open_places]
                             + [f'{f["name"]} ({f["path"]}): {f["write"]}, {f["delete"]}' for f in open_files])
            st.update(state='failed', why=f'it did not hold: a program inside could write outside the work folder: '
                      f'{what}')
        elif not allowed.get('ok'):
            st.update(state='failed', why=f'a program inside could not write in the work folder either: '
                      f'{allowed.get("why")}')
        else:
            st.update(state='proven', why='')
        self.st = st

    def tell(self):
        s = self.st
        c = self.c or {}
        if s['state'] == 'proven':
            refused = sum(1 for t in s['tests'] if t['ok'] and not t['what'].startswith('Read ')) - 1
            cmds = ', '.join(x['name'] for x in s['commands'] if x['ok']) or 'none'
            bad = [x for x in s['commands'] if not x['ok']]
            self.say(f'The fence holds: programs inside write only to {c.get("write")} '
                     f'({refused} places outside refused; {"strict" if c.get("strict") else "app"} sandbox). Commands '
                     f'that run inside: {cmds}' + (''.join(f'; {x["name"]} did not ({x["said"][:120]})' for x in bad))
                     + '.')
            if not s.get('loopback'):
                self.say('  The fence can\'t reach this computer\'s own addresses yet (your model, PocketGod), which '
                         'agents started in it need. Once, in an Administrator window:\n    ' + s['admin'])
        elif s['state'] == 'failed':
            self.say(f'The fence is NOT ready, so agents stay off: {s["why"]}')


# ---- agents started in the fence, reached through a relay

class Agent:
    """One agent of the settings' fence.agents: started in the fence by fenced.py relay, which then passes each request
    to its API and the answer back, one JSON line a frame (docs/fence.md, The relay). Many requests at once; a stream
    stays a stream."""

    def __init__(self, fence, spec, values, say):
        self.fence, self.spec, self.values, self.say = fence, spec, values, say
        self.id, self.name = spec['id'], spec['name']
        self.state, self.why, self.log = 'off', '', ''
        self.proc = None
        self.wlock = threading.Lock()
        self.waiting = {}                        # request id -> a queue of frames
        self.next_id = 0
        self.started_at = 0
        self.ready = threading.Event()

    def start(self):
        import queue
        self.queue = queue
        self.ready.clear()
        self.state, self.why, self.log, self.started_at = 'starting', '', '', time.time()
        c = self.fence.c
        try:
            self.proc = self.fence.start(self.fence.python('relay'), c=c)
        except OSError as e:
            self.state, self.why = 'failed', str(e)
            self.say(f'{self.name} (in the fence) would not start: {e}')
            return
        spec = dict(self.spec, write=c['write'], values=self.values)
        try:
            self.proc.stdin.write(json.dumps(spec).encode('utf-8') + b'\n')
            self.proc.stdin.flush()
        except OSError as e:
            self.state, self.why = 'failed', f'its relay went away ({e})'
            return
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        f = self.proc.stdout
        for line in iter(f.readline, b''):
            try:
                frame = json.loads(line)
            except ValueError:
                continue
            t = frame.get('t')
            if t == 'ready':
                self.state, self.why = 'ready', ''
                self.ready.set()
                self.say(f'{self.name} (in the fence): answering.')
            elif t in ('failed', 'gone'):
                self.state, self.why, self.log = 'failed', frame.get('why') or '', frame.get('log') or ''
                self.ready.set()
                what = "didn't start" if t == 'failed' else 'stopped'
                lines = '\n    '.join(self.log.splitlines()[-8:])
                self.say(f'{self.name} (in the fence) {what}: {self.why}'
                         + (f'\n  Its last lines:\n    {lines}' if self.log else ''))
            elif frame.get('id') in self.waiting:
                self.waiting[frame['id']].put(frame)
        if self.state in ('starting', 'ready'):
            errors = self.proc.errors.decode('utf-8', 'replace').strip()
            self.state, self.why = 'failed', 'its relay ended' + (f': {errors[-400:]}' if errors else '')
            self.ready.set()
            self.say(f'{self.name} (in the fence): {self.why}')
        for q in list(self.waiting.values()):
            q.put({'t': 'err', 'why': 'the relay ended'})

    def stop(self):
        if self.proc:
            try:
                self.proc.close()
            except OSError:
                pass
        self.state = 'off'

    def request(self, method, path, headers, body, timeout=600):
        """(status, headers, pieces) of one request to this agent; pieces: a generator of its body as it comes."""
        if self.state != 'ready':
            raise OSError(f'{self.name} is {self.state}' + (f': {self.why}' if self.why else ''))
        import base64
        with self.wlock:
            self.next_id += 1
            ident = self.next_id
            q = self.queue.Queue()
            self.waiting[ident] = q
            frame = {'t': 'req', 'id': ident, 'm': method, 'p': path, 'h': headers,
                     'b': base64.b64encode(body).decode() if body else None}
            try:
                self.proc.stdin.write(json.dumps(frame).encode('utf-8') + b'\n')
                self.proc.stdin.flush()
            except OSError as e:
                self.waiting.pop(ident, None)
                raise OSError(f'its relay went away ({e})')
        try:
            head = q.get(timeout=timeout)
        except self.queue.Empty:
            self.cancel(ident)
            raise OSError(f'{self.name} gave no answer within {timeout} s')
        if head.get('t') == 'err':
            self.waiting.pop(ident, None)
            raise OSError(head.get('why') or 'it failed')

        def pieces():
            try:
                while True:
                    f = q.get(timeout=timeout)
                    if f.get('t') == 'data':
                        yield base64.b64decode(f['b'])
                    else:
                        return
            finally:
                if self.waiting.pop(ident, None) is not None:
                    self.cancel(ident)
        return head['s'], head.get('h') or [], pieces()

    def cancel(self, ident):
        with self.wlock:
            try:
                self.proc.stdin.write(json.dumps({'t': 'cancel', 'id': ident}).encode() + b'\n')
                self.proc.stdin.flush()
            except OSError:
                pass
