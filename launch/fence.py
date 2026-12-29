"""The fence: what keeps everything agents do on this computer inside one folder (docs/fence.md).

Every program agents run here (PocketGod's own agent's file tools and commands, and each agent PocketGod starts
itself) runs with a token Windows makes for it from yours, and everything it starts gets the same:
  - low trust (the level browsers' sandboxes use): Windows refuses it every change to what your own programs (medium
    trust) own: making, writing, deleting, renaming. A label keeps PocketGod's keys and settings from it (no read up).
  - write-restricted, with three SIDs on its list: the fence's own (a made-up SID, made once for this computer),
    your session's, and Everyone. A write must be allowed to one of them as well as to you. Only the work folder allows
    the fence's SID, so the places low-trust programs may usually write (LocalLow, AppDataLow) stay closed too.
  - every privilege but one taken off; in a job that ends it and all it started.
It reads as you do, everything you may read, but what you said agents never read (fence.off_limits: each labelled as
PocketGod's keys are, no read up; PocketGod never opens, reads, lists or copies one: limits.py), with one rule of
Windows': at low trust nothing opens whose permissions name an app-sandbox SID without ALL APPLICATION PACKAGES (another app's entry on a folder; the old fence's, 0.0.6 to
0.0.12, on everything it was let read: taken off once, by PocketGod and, where only an administrator may, by
fence-admin.cmd). Found with a probe, round by round, on the PC it was first made on (docs/fence.md).

At each start, the proof (fenced.py proof), from inside: a file in each place outside the work folder must be refused
(LocalLow, temp, the drives, your folders, ...); changing, deleting and renaming files of yours must be refused, and
your registry; PocketGod's keys must not be read; one file in the work folder must be written; cmd, PowerShell and
Python must run. Agents stay off until it passes. What it can't read or list, and whether it could end a program of
yours, it says, without failing.

At each start, agents are told the names at the top of the folder they may read (FOLDERS.md in the work folder, and
<<folders>> in their files), as PocketGod lists it at your trust: Windows may not let a program at low trust list it
(another app's sandbox entry on it), and the fence doesn't ask Windows to let it list that folder (only folders below
it, with "fence list"). Every change to permissions it makes says in the window when it fails, and Windows' reason.

Its settings (pocket-god.json, "fence"):
    {"write": "<the work folder>", "read": ["<the top folder>"], "see": ["<a folder in it>", ...],
     "off_limits": ["<a path agents never read>", ...], "required": true,
     "agents": [{"name": "...", "start": ["<program>", "<argument>", ...], "home": "<a folder in the work folder>",
                 "env": {"NAME": "value"}, "files": {"<file in its home>": {"text": "..."} or {"copy": "<a file>"}},
                 "ready": "/api/sessions?limit=1", "wait": 240,
                 "links": {"<a path in the work folder>": "<a folder>"}, "reads": ["<a folder it runs from>", ...],
                 "writes": ["<a path outside the work folder, * and ? as patterns>", ...],
                 "drives": {"<a drive letter>:": "<a folder>"}}]}
read: the folders agents are meant to read (the proof checks it can; PocketGod's own agent reads only these).
Each agent's links, reads, writes and drives: what its own programs need beyond the work folder, done before it
starts (Fence.room): links made in the work folder; the folders it runs from that Python made private given your read
and run rights; the few paths it must change let in to the fence's SID and labelled low; drive letters for folders its
programs are started from, as subst makes them (some programs stop as they start in the fence when started from below a
folder it can't list: LLVM's ask Windows for their own path's long form, which takes listing every folder on it).
In each agent's start, env and files' text, <<port>> <<key>> <<home>> <<write>> <<skills>> <<python>> <<fenced>>
<<door>> <<tools_key>> <<folders>> are filled in (fenced.py fills them inside the fence, where it picks the port); a
file may be {"copy": "<a file>", "append": "<text>"}; any line naming a path agents never read is left out.
Its state (fence.json in PocketGod's folder): the fence's SID, the old fence's SID and where it was taken off, the
folders you let the fence list (the window's "fence list").

Windows only. Elsewhere the fence is off, said so on the phone; for the checks, POCKET_GOD_FENCE=stand-in runs every
fenced program as a plain one, and says so everywhere ("stand-in", never "proven"). Standard library only.
"""

import codecs
import glob
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time

import limits

WIN = os.name == 'nt'
HERE = os.path.dirname(os.path.abspath(__file__))
FENCED = os.path.join(HERE, 'fenced.py')
OLD_NAME = 'PocketGod.Fence'             # (the app sandbox of 0.0.6 to 0.0.12: its SID is taken off where it was let in)
LOW, EVERYONE = 'S-1-16-4096', 'S-1-1-0'
MODIFY = 0x1301BF                        # (icacls' M: read, write, run, delete)
ALL_PACKAGES = 'S-1-15-2-1'              # (ALL APPLICATION PACKAGES: what a "fence list" line names)
LIST_RIGHTS = '(S,RD,X,RA)'              # (list a folder and pass through it: that folder alone)
# How a program is started in the fence, tried in this order until one starts (Fence.ways): a hidden console, which
# programs started inside share; else none.
HIDDEN, NONE = 0x08000000, 0x00000008    # (CREATE_NO_WINDOW: a console, hidden; DETACHED_PROCESS: no console)
KEEP = ('SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATH', 'PATHEXT', 'NUMBER_OF_PROCESSORS', 'OS',
        'PROCESSOR_ARCHITECTURE', 'PROCESSOR_IDENTIFIER', 'PROCESSOR_LEVEL', 'PROCESSOR_REVISION', 'ProgramFiles',
        'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'CommonProgramFiles(x86)', 'CommonProgramW6432',
        'ProgramData', 'ALLUSERSPROFILE', 'PUBLIC', 'COMPUTERNAME', 'USERNAME', 'USERDOMAIN', 'LANG', 'TZ', 'TERM')


# Whom a fenced program reads as, besides you: an entry for one of these in a folder's own permissions lets it read
# there (Everyone, Authenticated Users, Users, Interactive). OWNER RIGHTS gives it nothing: it is never the owner.
READS_AS = re.compile(r';;;(WD|AU|BU|IU)\)')


# A program's end codes that mean it could not start in the fence at all.
START_FAILED = {
    0xC0000135: 'A program could not start in the fence: Windows could not load one of its files (a DLL). At low trust '
                'nothing opens whose permissions name an app sandbox without ALL APPLICATION PACKAGES: the old '
                'fence\'s entry, or another app\'s, is on its folder',
    0xC0000022: 'A program could not start in the fence: Windows refused it a file it needs',
    0xC0000142: 'A program could not start in the fence: it failed as Windows set it up (a DLL that would not load)',
}


TEMP_CHECK = ('import os, tempfile; d = tempfile.mkdtemp(); p = os.path.join(d, "x.txt"); open(p, "w").write("x"); '
              'print("fenced" if open(p).read() == "x" else "no"); os.remove(p); os.rmdir(d)')


def standin():
    return os.environ.get('POCKET_GOD_FENCE') == 'stand-in' and not WIN


# What Windows' error codes mean, in the window's words (those a change of permissions or a label usually meets).
WHY = {2: 'it is not there', 3: 'the folder it is in is not there', 5: 'access is denied: only its owner, or an '
       'administrator, may change its permissions', 32: 'another program has it open', 87: 'Windows took the request '
       'as wrong', 1307: 'that user may not be its owner', 1314: 'it needs a privilege only an administrator has',
       1332: 'Windows doesn\'t know that account', 1336: 'its permissions are broken', 1338: 'its security description '
       'is broken'}


def why(err):
    """Windows' error code err, with what it means."""
    return f'error {err}' + (f': {WHY[err]}' if err in WHY else '')


def run(argv, timeout=60):
    """(exit code, what it printed) of a plain program, with no window."""
    try:
        r = subprocess.run(argv, capture_output=True, timeout=timeout, creationflags=0x08000000 if WIN else 0)
        text = (r.stdout + r.stderr).decode('oem' if WIN else 'utf-8', 'replace')
        return r.returncode, text.strip()
    except (OSError, subprocess.TimeoutExpired) as e:
        return -1, f'{type(e).__name__}: {e}'


def inside(path, root):
    path, root = os.path.normcase(os.path.realpath(path)), os.path.normcase(os.path.realpath(root))
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


def made_up_sid():
    """The fence's own SID: made up, once for this computer (S-1-5-21-a-b-c-1000, its three numbers at random).
    Windows takes such a SID on a write-restricted token's list, and in a folder's permissions through its own calls
    (icacls won't name it: it asks who the SID is, and no one is)."""
    return 'S-1-5-21-' + '-'.join(str(secrets.randbits(31) | 1 << 30) for _ in range(3)) + '-1000'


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
    """Windows' calls for the fence (ctypes): its token, a program started with it in a job of its own (ended with
    everything it started when it is killed or PocketGod closes), its input, output and errors on pipes; a SID let
    into a folder, and a label on a file or folder. Each call as the probe made it on the first PC it ran on, where
    it held."""

    def __init__(self):
        import ctypes
        from ctypes import wintypes as w
        self.ct, self.w = ctypes, w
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

        class TML(ctypes.Structure):                                    # TOKEN_MANDATORY_LABEL
            _fields_ = [('Label', SAA)]

        class TDD(ctypes.Structure):                                    # TOKEN_DEFAULT_DACL
            _fields_ = [('DefaultDacl', P)]

        class TRUSTEE(ctypes.Structure):                                # TRUSTEE_W
            _fields_ = [('pMultipleTrustee', P), ('MultipleTrusteeOperation', ctypes.c_int),
                        ('TrusteeForm', ctypes.c_int), ('TrusteeType', ctypes.c_int), ('ptstrName', P)]

        class EA(ctypes.Structure):                                     # EXPLICIT_ACCESS_W
            _fields_ = [('grfAccessPermissions', D), ('grfAccessMode', ctypes.c_int), ('grfInheritance', D),
                        ('Trustee', TRUSTEE)]

        class BASIC(ctypes.Structure):                                  # JOBOBJECT_BASIC_LIMIT_INFORMATION
            _fields_ = [('PerProcessUserTimeLimit', ctypes.c_longlong), ('PerJobUserTimeLimit', ctypes.c_longlong),
                        ('LimitFlags', D), ('MinimumWorkingSetSize', ctypes.c_size_t),
                        ('MaximumWorkingSetSize', ctypes.c_size_t), ('ActiveProcessLimit', D),
                        ('Affinity', ctypes.c_size_t), ('PriorityClass', D), ('SchedulingClass', D)]

        class EXT(ctypes.Structure):                                    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION
            _fields_ = [('Basic', BASIC), ('IoInfo', ctypes.c_ulonglong * 6), ('ProcessMemoryLimit', ctypes.c_size_t),
                        ('JobMemoryLimit', ctypes.c_size_t), ('PeakProcessMemoryUsed', ctypes.c_size_t),
                        ('PeakJobMemoryUsed', ctypes.c_size_t)]

        self.SA, self.SI, self.SIX, self.PI, self.SAA, self.TML, self.TDD, self.EA, self.EXT = \
            SA, SI, SIX, PI, SAA, TML, TDD, EA, EXT
        for dll, name, args, res in (
                (k32, 'GetCurrentProcess', [], H),
                (a32, 'OpenProcessToken', [H, D, ctypes.POINTER(H)], B),
                (a32, 'GetTokenInformation', [H, ctypes.c_int, P, D, ctypes.POINTER(D)], B),
                (a32, 'SetTokenInformation', [H, ctypes.c_int, P, D], B),
                (a32, 'CreateRestrictedToken', [H, D, D, ctypes.POINTER(SAA), D, P, D, ctypes.POINTER(SAA),
                                                ctypes.POINTER(H)], B),
                (a32, 'ConvertStringSidToSidW', [w.LPCWSTR, ctypes.POINTER(P)], B),
                (a32, 'ConvertSidToStringSidW', [P, ctypes.POINTER(P)], B),
                (a32, 'GetLengthSid', [P], D),
                (a32, 'ConvertStringSecurityDescriptorToSecurityDescriptorW', [w.LPCWSTR, D, ctypes.POINTER(P),
                                                                                ctypes.POINTER(D)], B),
                (a32, 'GetSecurityDescriptorDacl', [P, ctypes.POINTER(B), ctypes.POINTER(P), ctypes.POINTER(B)], B),
                (a32, 'GetSecurityDescriptorSacl', [P, ctypes.POINTER(B), ctypes.POINTER(P), ctypes.POINTER(B)], B),
                (a32, 'GetNamedSecurityInfoW', [w.LPCWSTR, ctypes.c_int, D, P, P, ctypes.POINTER(P), P,
                                                ctypes.POINTER(P)], D),
                (a32, 'SetEntriesInAclW', [ctypes.c_ulong, ctypes.POINTER(EA), P, ctypes.POINTER(P)], D),
                (a32, 'InitializeAcl', [P, D, D], B),
                (a32, 'SetNamedSecurityInfoW', [w.LPWSTR, ctypes.c_int, D, P, P, P, P], D),
                (a32, 'ConvertSecurityDescriptorToStringSecurityDescriptorW', [P, D, D, ctypes.POINTER(P),
                                                                               ctypes.POINTER(ctypes.c_ulong)], B),
                (a32, 'CreateProcessAsUserW', [H, w.LPCWSTR, w.LPWSTR, P, P, B, D, P, w.LPCWSTR, ctypes.POINTER(SIX),
                                               ctypes.POINTER(PI)], B),
                (ue, 'DeriveAppContainerSidFromAppContainerName', [w.LPCWSTR, ctypes.POINTER(P)], ctypes.c_long),
                (k32, 'InitializeProcThreadAttributeList', [P, D, D, ctypes.POINTER(ctypes.c_size_t)], B),
                (k32, 'UpdateProcThreadAttribute', [P, D, ctypes.c_size_t, P, ctypes.c_size_t, P, P], B),
                (k32, 'DeleteProcThreadAttributeList', [P], None),
                (k32, 'CreatePipe', [ctypes.POINTER(H), ctypes.POINTER(H), ctypes.POINTER(SA), D], B),
                (k32, 'SetHandleInformation', [H, D, D], B),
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
                (k32, 'SetErrorMode', [ctypes.c_uint], ctypes.c_uint),
                (k32, 'QueryDosDeviceW', [w.LPCWSTR, w.LPWSTR, D], D),
                (k32, 'DefineDosDeviceW', [D, w.LPCWSTR, w.LPCWSTR], B)):
            f = getattr(dll, name)
            f.argtypes, f.restype = args, res
        self.keep = []                   # (SIDs and security descriptors Windows made for it: kept while it runs)
        self.sid = ''                    # (the fence's SID, as text)
        # A program that can't start in the fence (a file it needs it may not read) ends with its code, quietly: no
        # error box from Windows. Programs started from here take this on.
        k32.SetErrorMode(0x0001 | 0x0002 | 0x8000)     # (SEM_FAILCRITICALERRORS, NOGPFAULTERRORBOX, NOOPENFILEERRORBOX)

    def need(self, ok, what):
        if not ok:
            raise OSError(f'{what} failed (Windows error {self.ct.get_last_error()})')

    # SIDs

    def to_sid(self, text):
        p = self.ct.c_void_p()
        self.need(self.a32.ConvertStringSidToSidW(text, self.ct.byref(p)), f'ConvertStringSidToSidW({text})')
        self.keep.append(p)
        return p

    def text(self, psid):
        s = self.ct.c_void_p()
        self.need(self.a32.ConvertSidToStringSidW(psid, self.ct.byref(s)), 'ConvertSidToStringSidW')
        try:
            return self.ct.wstring_at(s.value)
        finally:
            self.k32.LocalFree(s)

    def old_sid(self):
        """The old fence's SID (0.0.6 to 0.0.12: an app sandbox's, from its name), to take it off where it was."""
        p = self.ct.c_void_p()
        hr = self.ue.DeriveAppContainerSidFromAppContainerName(OLD_NAME, self.ct.byref(p))
        if hr != 0:
            raise OSError(f'the old fence\'s SID could not be made (HRESULT {hr & 0xFFFFFFFF:#010x})')
        return self.text(p)

    # its token

    def info(self, tok, cls):
        ct = self.ct
        n = self.w.DWORD(0)
        self.a32.GetTokenInformation(tok, cls, None, 0, ct.byref(n))
        if not n.value:
            raise OSError(f'GetTokenInformation({cls}) gave no size (Windows error {ct.get_last_error()})')
        buf = ct.create_string_buffer(n.value)
        self.need(self.a32.GetTokenInformation(tok, cls, buf, n, ct.byref(n)), f'GetTokenInformation({cls})')
        return buf

    def groups(self, tok):
        """[(SID as text, attributes)] of the token's groups."""
        ct = self.ct
        buf = self.info(tok, 2)                                                    # (TokenGroups)
        count = ct.cast(buf, ct.POINTER(self.w.DWORD)).contents.value
        arr = ct.cast(ct.c_void_p(ct.addressof(buf) + ct.sizeof(ct.c_void_p)), ct.POINTER(self.SAA))
        return [(self.text(arr[i].Sid), arr[i].Attributes) for i in range(count)]

    def token(self):
        """The fence's token, made from this program's: write-restricted (its list: the fence's SID, the session's,
        Everyone; flags DISABLE_MAX_PRIVILEGE | WRITE_RESTRICTED), Administrators made deny-only if they are there,
        low trust, and a default DACL (you, SYSTEM, the fence's SID, the session's) so what its programs make, they
        may change. The caller closes it."""
        ct = self.ct
        tok = self.w.HANDLE()
        if not any(self.a32.OpenProcessToken(self.k32.GetCurrentProcess(), access, ct.byref(tok))
                   for access in (0xF01FF, 0x008B)):          # (all; else assign, duplicate, query, adjust default)
            raise OSError(f'OpenProcessToken failed (Windows error {ct.get_last_error()})')
        try:
            groups = self.groups(tok)
            logon = [t for t, a in groups if a & 0xC0000000 == 0xC0000000]          # (SE_GROUP_LOGON_ID)
            if not logon:
                raise OSError('this session has no logon SID')
            user = self.text(ct.cast(self.info(tok, 1), ct.POINTER(self.SAA)).contents.Sid)   # (TokenUser)
            restrict = [self.sid, logon[0], EVERYONE]
            arr = (self.SAA * len(restrict))()
            for i, t in enumerate(restrict):
                arr[i].Sid, arr[i].Attributes = self.to_sid(t), 0
            admin = any(t == 'S-1-5-32-544' and a & 0x4 and not a & 0x10 for t, a in groups)
            off = None
            if admin:                                       # (PocketGod run as administrator: their group made deny-only)
                off = (self.SAA * 1)()
                off[0].Sid, off[0].Attributes = self.to_sid('S-1-5-32-544'), 0
            new = self.w.HANDLE()
            self.need(self.a32.CreateRestrictedToken(tok, 0x1 | 0x8, 1 if admin else 0, off, 0, None, len(restrict),
                                                     arr, ct.byref(new)), 'CreateRestrictedToken')
            try:
                tml = self.TML()
                tml.Label.Sid, tml.Label.Attributes = self.to_sid(LOW), 0x20           # (SE_GROUP_INTEGRITY)
                self.need(self.a32.SetTokenInformation(new, 25, ct.byref(tml), ct.sizeof(self.TML)
                                                       + self.a32.GetLengthSid(tml.Label.Sid)),
                          'SetTokenInformation (low trust)')
                sddl = 'D:' + ''.join(f'(A;;GA;;;{s})' for s in (user, 'SY', self.sid, logon[0]))
                sd = ct.c_void_p()
                self.need(self.a32.ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, ct.byref(sd), None),
                          'ConvertStringSecurityDescriptorToSecurityDescriptorW (its default DACL)')
                self.keep.append(sd)
                present, defaulted, acl = self.w.BOOL(), self.w.BOOL(), ct.c_void_p()
                self.need(self.a32.GetSecurityDescriptorDacl(sd, ct.byref(present), ct.byref(acl),
                                                             ct.byref(defaulted)), 'GetSecurityDescriptorDacl')
                tdd = self.TDD(acl)
                self.need(self.a32.SetTokenInformation(new, 6, ct.byref(tdd), ct.sizeof(self.TDD)),
                          'SetTokenInformation (its default DACL)')
            except OSError:
                self.k32.CloseHandle(new)
                raise
            return new
        finally:
            self.k32.CloseHandle(tok)

    # permissions

    def user(self):
        """Your own SID, as text (TokenUser of this program's token)."""
        ct = self.ct
        tok = self.w.HANDLE()
        if not self.a32.OpenProcessToken(self.k32.GetCurrentProcess(), 0x0008, ct.byref(tok)):     # (TOKEN_QUERY)
            raise OSError(f'OpenProcessToken failed (Windows error {ct.get_last_error()})')
        try:
            return self.text(ct.cast(self.info(tok, 1), ct.POINTER(self.SAA)).contents.Sid)
        finally:
            self.k32.CloseHandle(tok)

    def junction(self, link, target):
        """A directory junction at link, to target (no administrator needed, unlike a symbolic link)."""
        code, said = run(['cmd', '/d', '/c', 'mklink', '/J', link, target])
        if code:
            raise OSError(f'Windows would not make the link {link} to {target}: {said}')

    def drive(self, letter):
        """What a drive letter is for this sign-in, as Windows says (QueryDosDeviceW), or '' when it is none: a folder
        made a drive (\\??\\C:\\...: subst's), a disk (\\Device\\HarddiskVolume3), a network share."""
        buf = self.ct.create_unicode_buffer(32768)
        if self.k32.QueryDosDeviceW(letter, buf, len(buf)):
            return buf.value
        err = self.ct.get_last_error()
        if err == 2:                                                    # (ERROR_FILE_NOT_FOUND: no such drive)
            return ''
        raise OSError(f'Windows would not say what it is now ({self.drive_why(err)})')

    def make_drive(self, letter, folder):
        """letter made a drive for folder, as subst makes one (DefineDosDeviceW): for this sign-in, seen by your
        programs and the fence's alike (the fence's token keeps your sign-in), until PocketGod closes
        (end_drive) or you sign out. No administrator needed."""
        if not self.k32.DefineDosDeviceW(0, letter, folder):
            raise OSError(f'Windows would not make it a drive for {folder} '
                          f'({self.drive_why(self.ct.get_last_error())})')

    def end_drive(self, letter, folder):
        """letter no longer a drive for folder, as subst /D ends one: only that definition, exactly (flags 2, remove,
        and 4, exact match), so a letter that has become something else since is never touched."""
        if not self.k32.DefineDosDeviceW(2 | 4, letter, folder):
            raise OSError(f'Windows would not take it off ({self.drive_why(self.ct.get_last_error())})')

    @staticmethod
    def drive_why(err):
        """Windows' error code for a drive letter, with what it means there (WHY's words are about permissions)."""
        return f'error {err}' + {5: ': access is denied', 87: ': Windows does not take that letter or folder',
                                 123: ': that is no folder Windows takes'}.get(err, '')

    def grant(self, path, sid, mask=MODIFY, inherit=3):
        """Lets sid into a folder (mask: icacls' M, by default), inherited by all in it (3: objects and containers),
        through Windows' own calls, which need no name for the SID."""
        ct = self.ct
        old, sd = ct.c_void_p(), ct.c_void_p()
        err = self.a32.GetNamedSecurityInfoW(path, 1, 0x4, None, None, ct.byref(old), None, ct.byref(sd))
        if err:
            raise OSError(f'Windows would not show who may use {path} (error {err})')
        try:
            ea = self.EA()
            ea.grfAccessPermissions, ea.grfAccessMode, ea.grfInheritance = mask, 1, inherit       # (GRANT_ACCESS)
            ea.Trustee.TrusteeForm, ea.Trustee.TrusteeType = 0, 0                 # (TRUSTEE_IS_SID; its kind unknown)
            ea.Trustee.ptstrName = self.to_sid(sid)
            new = ct.c_void_p()
            err = self.a32.SetEntriesInAclW(1, ct.byref(ea), old, ct.byref(new))
            if err:
                raise OSError(f'Windows would not add the fence to {path}\'s permissions ({why(err)})')
            try:
                err = self.a32.SetNamedSecurityInfoW(path, 1, 0x4, None, None, new, None)    # (a file; its DACL)
                if err:
                    raise OSError(f'Windows would not let the fence into {path} ({why(err)})')
            finally:
                self.k32.LocalFree(new)
        finally:
            self.k32.LocalFree(sd)

    def inherit(self, path):
        """A folder given its parent's permissions again: an empty list of its own, no longer protected, so Windows
        gives it, and what it holds, what its parent passes down. Python 3.13 and newer make a folder of mode 0o700
        with a protected list of its own (SYSTEM, Administrators, OWNER RIGHTS), which a program in the fence, never
        its owner, can't use; in the work folder its parent passes down yours and the fence's."""
        ct = self.ct
        acl = ct.create_string_buffer(8)                                   # (sizeof(ACL), with no entries)
        self.need(self.a32.InitializeAcl(acl, 8, 2), 'InitializeAcl')    # (ACL_REVISION)
        err = self.a32.SetNamedSecurityInfoW(path, 1, 0x4 | 0x20000000, None, None, acl, None)
        if err:                                     # (DACL_ and UNPROTECTED_DACL_SECURITY_INFORMATION)
            raise OSError(f'Windows would not give {path} its folder\'s permissions ({why(err)})')

    def label(self, path, sddl):
        """Sets a file's or folder's integrity label from SDDL (S:(ML;...)): Windows applies it to what is in a folder
        too, when the label says so (OICI)."""
        ct = self.ct
        sd = ct.c_void_p()
        self.need(self.a32.ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, 1, ct.byref(sd), None),
                  f'ConvertStringSecurityDescriptorToSecurityDescriptorW ({sddl})')
        self.keep.append(sd)
        present, defaulted, sacl = self.w.BOOL(), self.w.BOOL(), ct.c_void_p()
        self.need(self.a32.GetSecurityDescriptorSacl(sd, ct.byref(present), ct.byref(sacl), ct.byref(defaulted)),
                  'GetSecurityDescriptorSacl')
        err = self.a32.SetNamedSecurityInfoW(path, 1, 0x10, None, None, None, sacl)   # (LABEL_SECURITY_INFORMATION)
        if err:
            raise OSError(f'Windows would not label {path} ({why(err)})')

    def sddl(self, path, what=0x4):
        """A file's or folder's permissions (what: 0x4, its DACL) or label (0x10) as SDDL: Windows' own words for
        them, the same in every language (icacls says them in the language of Windows)."""
        ct = self.ct
        sd = ct.c_void_p()
        err = self.a32.GetNamedSecurityInfoW(path, 1, what, None, None, None, None, ct.byref(sd))
        if err:
            raise OSError(f'Windows would not show {path}\'s permissions ({why(err)})')
        try:
            text = ct.c_void_p()
            self.need(self.a32.ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, 1, what, ct.byref(text), None),
                      'ConvertSecurityDescriptorToStringSecurityDescriptorW')
            try:
                return ct.wstring_at(text.value)
            finally:
                self.k32.LocalFree(text)
        finally:
            self.k32.LocalFree(sd)

    # a program in the fence

    def start(self, argv, cwd, env, console=HIDDEN):
        """A program in the fence (Fenced): started suspended with the fence's token, put in its own job, then let
        go. console: HIDDEN (a console of its own, hidden, which the programs it starts share) or NONE."""
        ct, k32 = self.ct, self.k32
        ours, theirs = [], []
        job = pi = tok = None
        attrs = None
        try:
            tok = self.token()
            sa = self.SA(ct.sizeof(self.SA), None, True)
            for reading_side_theirs in (True, False, False):          # (input: they read; output, errors: they write)
                r, wr = ct.c_void_p(), ct.c_void_p()
                self.need(k32.CreatePipe(ct.byref(r), ct.byref(wr), ct.byref(sa), 0), 'CreatePipe')
                mine, child = (wr, r) if reading_side_theirs else (r, wr)
                self.need(k32.SetHandleInformation(mine, 1, 0), 'SetHandleInformation')    # (ours stays ours)
                ours.append(mine)
                theirs.append(child)
            size = ct.c_size_t(0)
            k32.InitializeProcThreadAttributeList(None, 1, 0, ct.byref(size))
            attrs = ct.create_string_buffer(size.value)
            self.need(k32.InitializeProcThreadAttributeList(attrs, 1, 0, ct.byref(size)),
                      'InitializeProcThreadAttributeList')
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
            flags = 0x00080000 | 0x00000004 | 0x00000400 | console      # (extended startup info, suspended, env; console)
            ok = self.a32.CreateProcessAsUserW(tok, None, line, None, None, True, flags, ct.cast(envbuf, ct.c_void_p),
                                               cwd, ct.byref(six), ct.byref(pi))
            err = ct.get_last_error()
            for h in theirs:
                k32.CloseHandle(h)
            theirs = []
            if not ok:
                raise OSError(f'a program would not start in the fence (Windows error {err})')
            job = k32.CreateJobObjectW(None, None)
            self.need(job, 'CreateJobObjectW')
            ext = self.EXT()
            ext.Basic.LimitFlags = 0x2000 | 0x400            # (kill on job close; die on an unhandled exception)
            self.need(k32.SetInformationJobObject(job, 9, ct.byref(ext), ct.sizeof(ext)), 'SetInformationJobObject')
            self.need(k32.AssignProcessToJobObject(job, pi.hProcess), 'AssignProcessToJobObject')
            k32.ResumeThread(pi.hThread)
        except Exception:
            for h in ours + theirs:
                k32.CloseHandle(h)
            if pi is not None and pi.hProcess:
                if job:
                    k32.TerminateJobObject(job, 1)
                k32.TerminateProcess(pi.hProcess, 1)          # (one that never made it into its job: ended too)
                k32.CloseHandle(pi.hProcess)
                k32.CloseHandle(pi.hThread)
            if job:
                k32.CloseHandle(job)
            raise
        finally:
            if attrs is not None:
                k32.DeleteProcThreadAttributeList(attrs)
            if tok:
                k32.CloseHandle(tok)
        import msvcrt
        files = [os.fdopen(msvcrt.open_osfhandle(h.value, flag), mode, buffering=0)
                 for h, flag, mode in zip(ours, (os.O_WRONLY, os.O_RDONLY, os.O_RDONLY), ('wb', 'rb', 'rb'))]
        hp, ht = pi.hProcess, pi.hThread

        def wait(timeout):
            ms = 0xFFFFFFFF if timeout is None else int(timeout * 1000)
            if k32.WaitForSingleObject(hp, ms) == 0x102:                                # (WAIT_TIMEOUT)
                return None
            code = self.w.DWORD()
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
    """For the checks, away from Windows: the same calls, a plain program each (nothing is fenced). Labels are only
    remembered (and shown again by sddl), so what would be labelled can be checked."""
    sid = ''

    def __init__(self):
        self.labels = {}
        self.dacls = {}                          # (permissions a check gives a folder: shown by sddl, reset by inherit)
        self.inherited = []
        self.drives = {}                         # (drive letters, as QueryDosDeviceW would say them: made by make_drive)

    def old_sid(self):
        return 'S-1-15-2-1111-2222'

    def user(self):
        return 'S-1-5-21-1-2-3-1001'

    def junction(self, link, target):
        os.symlink(target, link, target_is_directory=True)

    def drive(self, letter):
        return self.drives.get(letter, '')

    def make_drive(self, letter, folder):
        self.drives[letter] = '\\??\\' + folder

    def end_drive(self, letter, folder):
        if self.drives.get(letter) == '\\??\\' + folder:
            del self.drives[letter]

    def grant(self, path, sid, mask=MODIFY, inherit=3):
        pass

    def label(self, path, sddl):
        if not os.path.lexists(path):
            raise OSError(f'Windows would not label {path} ({why(2)})')
        self.labels[os.path.normcase(os.path.abspath(path))] = sddl

    def sddl(self, path, what=0x4):
        key = os.path.normcase(os.path.abspath(path))
        return self.labels.get(key, '') if what == 0x10 else self.dacls.get(key, '')

    def inherit(self, path):
        if not os.path.isdir(path):
            raise OSError(f'Windows would not give {path} its folder\'s permissions ({why(2)})')
        self.dacls.pop(os.path.normcase(os.path.abspath(path)), None)
        self.inherited.append(path)

    def start(self, argv, cwd, env, console=HIDDEN):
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

class NeedsAdmin(Exception):
    """Folders the old fence's entry is still on, that Windows won't let PocketGod take it off (an administrator owns
    their files): only an administrator can, once, with the script PocketGod writes for it (Fence.admin_script)."""

    def __init__(self, folders, script):
        super().__init__(', '.join(folders))
        self.folders, self.script = folders, script


class Fence:
    def __init__(self, settings, folder, say, ports=None):
        self.settings, self.folder, self.say = settings, folder, say
        self.ports = ports                      # (a function: [(name, port)] a fenced agent needs to reach)
        self.lock = threading.Lock()
        self.seen = None
        self.st = {'state': 'off', 'why': 'its settings have no "fence" part'}
        self.os = None
        self.c = None
        self.how = {'console': HIDDEN}           # (how programs start in it: Fence.ways, the first that does)
        self.memory = os.path.join(folder, 'fence.json')
        self.roomed = {}                         # (agent id -> what room() did for it, once per setup of the fence)
        self.drives = {}                         # (letter -> what give_drives found or did for it, for this run)
        self.ours = {}                           # (letter -> its folder: the drives taken off when PocketGod closes)
        self.drive_lock = threading.Lock()
        self.closing = False                     # (closing: no letter is made any more)

    # ---- what it is now

    def cfg(self):
        return self.settings.fence()

    def ok(self):
        return self.st.get('state') in ('proven', 'stand-in')

    def state(self):
        """For /status: the fence's state, what it may write and read, when it was proven, and what it found."""
        s = dict(self.st)
        if self.c:
            s.update(write=self.c['write'], read=self.c['read'], required=self.c['required'])
        s['writes'] = sorted({p for r in self.roomed.values() for p in r['writes']})   # (the settings' own holes)
        s['drives'] = [{k: d.get(k, '') for k in ('letter', 'folder', 'agent', 'state', 'why')}
                       for _, d in sorted(self.drives.items())]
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
            if key == self.seen and self.st.get('script') and self.admin_done():
                self.seen = None                 # (an administrator ran its script: set it up again, now)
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
                    self.st = {'state': 'unsupported', 'why': 'the fence needs Windows (its low trust and labels)'}
                    self.say("The fence is off: it needs Windows. Agents' work here isn't fenced.")
                else:
                    self.st = {'state': 'checking', 'why': 'being set up and proven', 'at': time.time()}
                    threading.Thread(target=self.prepare_now, args=(c, key), daemon=True).start()
        return c if self.ok() else None

    def prepare_now(self, c, key):
        try:
            self.prepare(c)
        except NeedsAdmin as e:
            self.st = {'state': 'failed', 'at': time.time(), 'script': e.script, 'folders': e.folders,
                       'why': 'the old fence\'s permission entry is still on ' + ' and '.join(e.folders) + ', and Windows '
                              'lets only an administrator take it off there (an administrator owns its files). Once, '
                              'on the computer, double-click ' + e.script + ' and say Yes when Windows asks.'}
        except Exception as e:  # noqa: BLE001
            self.st = {'state': 'failed', 'why': f'it could not be set up ({type(e).__name__}: {e})', 'at': time.time()}
        if key == self.seen:
            self.tell()
        else:
            self.ensure()                      # (the settings changed while it was set up: again, for them)

    def again(self):
        """Set it up again (the window's "fence")."""
        with self.lock:
            self.seen = None

    def check_folder(self):
        return os.path.join(self.folder, 'fence-check')

    def prepare_folders(self, c):
        for d in (c['write'], os.path.join(c['write'], '.temp'), os.path.join(c['write'], '.home', 'AppData', 'Local'),
                  os.path.join(c['write'], '.home', 'AppData', 'Roaming'), os.path.join(self.check_folder(), 'a-folder')):
            os.makedirs(d, exist_ok=True)
        for n in ('change-me.txt', 'delete-me.txt'):           # (yours, for the proof to try: the same two, kept)
            p = os.path.join(self.check_folder(), n)
            if not os.path.exists(p):
                with open(p, 'w', encoding='utf-8') as f:
                    f.write('PocketGod\'s fence tries, from inside, to change and delete this at each start: it must '
                            'be refused.\n')

    def remember(self):
        try:
            mem = json.load(open(self.memory, encoding='utf-8'))
        except (OSError, ValueError):
            mem = {}
        if str(mem.get('sid', '')).startswith('S-1-15-'):   # (0.0.12's: the old fence's SID, and where it was let in)
            mem = {'old_sid': mem['sid'], 'old_places': sorted(set(mem.get('granted') or {}) | set(mem.get('run') or {})),
                   'list': mem.get('list') or []}
        return mem

    def keep(self, mem):
        tmp = self.memory + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(mem, f, indent=1)
        os.replace(tmp, self.memory)

    def prepare(self, c):
        self.roomed = {}
        self.prepare_folders(c)
        mem = self.remember()
        self.os = Win()
        if not mem.get('sid'):
            mem['sid'] = made_up_sid()
            self.keep(mem)
        self.os.sid = sid = mem['sid']
        self.take_old_off(c, mem)
        self.open_work(c, sid)
        self.hide(c)
        self.lists(mem, c)
        self.write_folders(c)
        result, tried = None, []
        ways = self.ways(c)
        for how in ways:
            self.how = how
            result = self.prove(c, sid)
            if result is None:
                tried.append(f'{self.way(how)}: {self.st.get("start_error") or "its proof would not run"}')
                continue
            # Agents start programs of their own (a shell, Python): a way in which those can't start is no use to them,
            # unless it is the last there is.
            stuck = [x for x in result.get('commands') or [] if x.get('name') in ('cmd', 'Python') and not x.get('ok')]
            if WIN and stuck and how is not ways[-1]:
                tried.append(f'{self.way(how)}: programs in it could not start others ({stuck[0].get("name")}: '
                             f'{" ".join(str(stuck[0].get("said", "")).split())[:120]})')
                result = None
                continue
            break
        if result is None:
            raise OSError('a program would not start in it, however it was started (' + '; '.join(tried) + ')')
        self.judge(c, sid, result, mem)
        self.st.update(how=self.way(self.how), tried=tried)

    def ways(self, c):
        """How to start programs in it, in the order to try: a hidden console; else none."""
        return [{'console': HIDDEN}, {'console': NONE}]

    @staticmethod
    def way(how):
        return 'low trust, write-restricted' + (', no console' if how['console'] == NONE else ', a hidden console')

    # ---- the old fence's entry, taken off (0.0.6 to 0.0.12 let an app sandbox's SID into what it read and ran)

    def names(self, path, sid):
        """Whether a file's or folder's permissions name sid."""
        try:
            return sid.lower() in self.os.sddl(path).lower()
        except OSError:
            return False

    def sample(self, folder):
        """A file under folder (the first, two levels down at most), to see what its files carry: never one agents
        never read, nor one in such a folder."""
        off = self.limits()
        level = [folder]
        for _ in range(3):
            below = []
            for d in level:
                try:
                    with os.scandir(d) as it:
                        entries = sorted((e for e in it if not off.off(e.path)), key=lambda e: e.name)
                except OSError:
                    continue
                for e in entries:
                    if e.is_file(follow_symlinks=False):
                        return e.path
                below += [e.path for e in entries if e.is_dir(follow_symlinks=False)][:20]
            level = below
        return None

    def old_places(self, c, mem):
        """Where the old fence's entry may be: the folders it was let read, write and run programs from (its memory),
        the work folder, PocketGod's keys, and what this fence reads: (folder, whether each file in it carries it as
        its own, not from the folder above (icacls /T then))."""
        tops = [x for x in [c.get('top')] if x and c.get('see')] + c['read']
        deep = {os.path.normcase(p) for p in mem.get('old_places') or []} - {os.path.normcase(r) for r in tops}
        places = [(r, False) for r in tops] + [(c['write'], False), (self.keys_folder(), True)]
        places += [(p, True) for p in sorted(deep) if os.path.normcase(p) != os.path.normcase(c['write'])]
        out, seen, off = [], set(), self.limits(c)
        for p, d in places:
            if off.off(p):                       # (what agents never read is only ever labelled: never gone through)
                continue
            k = os.path.normcase(os.path.realpath(p))
            if k not in seen and os.path.isdir(p):
                seen.add(k)
                out.append((p, d and not off.holds(p)))
        return out

    def take_old_off(self, c, mem):
        old = mem.get('old_sid')
        if not old:
            try:
                old = self.os.old_sid()
            except OSError:
                return
        mem['old_sid'] = old
        done = mem.setdefault('old_off', {})
        need = []
        for path, deep in self.old_places(c, mem):
            key = os.path.normcase(path)
            sample = self.sample(path) if deep or done.get(key) else None
            if not self.names(path, old) and not (sample and self.names(sample, old)):
                done[key] = True
                continue
            self.say(f'Taking the old fence\'s permission entry off {path}: once (Windows goes through every file in '
                     'it; a big folder takes minutes).')
            code, said = run(['icacls', path, '/remove', f'*{old}'] + (['/T'] if deep else []) + ['/C', '/Q'], 3600)
            sample = self.sample(path)
            if self.names(path, old) or (sample and self.names(sample, old)):
                self.say(f'  Windows refused part of it (icacls ended with {code}: '
                         f'{" ".join(said.split())[-240:] or "nothing said"}): that needs an administrator.')
                need.append(path)
            else:
                done[key] = True
            self.keep(mem)
        self.keep(mem)
        if need:
            raise NeedsAdmin(need, self.admin_script(old, need))

    def admin_paths(self):
        return os.path.join(self.folder, 'fence-admin.cmd'), os.path.join(self.folder, 'fence-admin.done')

    def admin_script(self, old, folders):
        """Writes fence-admin.cmd in PocketGod's folder: what only an administrator may do, once. Opened by a
        double-click, it asks Windows to run it as administrator (Windows asks the user), takes the old fence's entry
        off each folder (every file in it) and off the network exemption 0.0.10 asked for, then leaves a mark,
        fence-admin.done, that PocketGod sees (only when all of it worked)."""
        script, done = self.admin_paths()
        q = '"'
        lines = ['@echo off',
                 'rem PocketGod\'s fence: what only an administrator may do for it, once. Written by PocketGod for this '
                 'computer.',
                 'fltmc >nul 2>&1',
                 'if errorlevel 1 (',
                 '  if "%~1"=="asked" (',
                 '    echo Windows did not run this as administrator, so nothing was changed.',
                 '    pause',
                 '    exit /b 1',
                 '  )',
                 '  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath \'%~f0\' '
                 '-ArgumentList \'asked\' -Verb RunAs"',
                 '  if errorlevel 1 (',
                 '    echo Windows did not run it as administrator, so nothing was changed.',
                 '    pause',
                 '  )',
                 '  exit /b',
                 ')',
                 'set failed=0']
        for f in folders:
            lines += [f'echo Taking the old fence\'s permission entry off {f}',
                      'echo Windows goes through every file in it: this can take a few minutes.',
                      f'icacls {q}{f}{q} /remove *{old} /T /C /Q',
                      'if errorlevel 1 set failed=1']
        lines += ['echo Taking the old fence off the network exemption it was given (if it is there)',
                  f'CheckNetIsolation.exe LoopbackExempt -d -p={old} >nul 2>&1',
                  'echo.',
                  'if "%failed%"=="0" (',
                  f'  echo done>{q}{done}{q}',
                  '  echo Done. PocketGod sees it and sets its fence up again. You can close this window.',
                  ') else (',
                  '  echo Windows refused part of it even for an administrator: the lines above say what.',
                  ')',
                  'pause']
        try:
            codecs.lookup('oem')
            codec = 'oem'
        except LookupError:
            codec = 'utf-8'
        with open(script, 'w', encoding=codec, errors='replace', newline='\r\n') as fh:
            fh.write('\n'.join(lines) + '\n')
        return script

    def admin_done(self):
        """Whether an administrator ran the script since it was written (its mark is newer)."""
        script, done = self.admin_paths()
        try:
            return os.path.getmtime(done) >= os.path.getmtime(script)
        except OSError:
            return False

    # ---- the work folder, the keys, the folders it may list

    def open_work(self, c, sid):
        """The work folder: the fence's SID let in (modify, all in it), labelled low (so a low-trust program may
        write in it at all), and no app sandbox's entry on it (which would keep the fence out of it)."""
        w = c['write']
        let_in = re.compile(r'\(A;[A-Z]*OICI[A-Z]*;0x1301bf;;;' + re.escape(sid) + r'\)', re.I)
        if not let_in.search(self.os.sddl(w)):
            self.os.grant(w, sid)
        if not re.search(r'\(ML;[A-Z]*OICI[A-Z]*;NW;;;LW\)', self.os.sddl(w, 0x10)):
            self.os.label(w, 'S:(ML;OICI;NW;;;LW)')
        dacl = self.os.sddl(w)
        if not let_in.search(dacl):
            raise OSError(f'Windows would not let the fence into the work folder ({dacl[:200]})')
        entry = self.entry_in(dacl)
        if entry:
            raise OSError(f'an app sandbox\'s entry ({entry}) is on the work folder, and at low trust nothing opens '
                          'whose permissions name an app sandbox without ALL APPLICATION PACKAGES')

    def keys_folder(self):
        return os.path.join(self.folder, 'keys')

    def secrets(self):
        """What the fence may not read: PocketGod's keys (keys.py) and its settings (which may hold keys)."""
        out = [self.keys_folder()]
        folder = self.keys_folder()
        if os.path.isdir(folder):
            out += [os.path.join(folder, n) for n in sorted(os.listdir(folder))]
        return out + [p for p in [getattr(self.settings, 'path', '')] if p and os.path.isfile(p)]

    def hide(self, c=None):
        """PocketGod's folder labelled so no lower trust may read or change what is in it (medium, no read up, no
        write up, all in it: its keys, its settings, its chats; a file made there later takes the label too), its
        keys and settings checked at each start; the proof then tries to read them from inside. Then what you said
        agents never read (off_limits)."""
        os.makedirs(self.keys_folder(), exist_ok=True)
        if not self.hidden(self.folder):
            self.os.label(self.folder, 'S:(ML;OICI;NRNW;;;ME)')
        for p in self.secrets():
            if not self.hidden(p):
                self.os.label(p, 'S:(ML;OICI;NRNW;;;ME)' if os.path.isdir(p) else 'S:(ML;;NRNW;;;ME)')
        bad = [p for p in [self.folder] + self.secrets() if not self.hidden(p)]
        if bad:
            raise OSError('Windows would not label ' + ', '.join(bad) + ' so the fence can\'t read it')
        if c:
            self.hide_off_limits(c)

    def hide_off_limits(self, c):
        """Each path you said agents never read (fence.off_limits), labelled as PocketGod's keys are: medium, no
        read up, no write up; a folder for all in it, as Windows applies a label down a folder. By its name alone:
        its label read and set, nothing in it opened, read, listed or copied (a folder's label goes down it by
        Windows' own hand). Checked at each start; when one can't be labelled, agents stay off, and the window says
        which and Windows' reason."""
        done = {'labelled': [], 'kept': [], 'missing': [], 'failed': []}
        for p in c.get('off_limits') or []:
            if not os.path.lexists(p):
                done['missing'].append(p)
                continue
            if self.hidden(p):
                done['kept'].append(p)
                continue
            try:
                self.os.label(p, 'S:(ML;OICI;NRNW;;;ME)' if os.path.isdir(p) else 'S:(ML;;NRNW;;;ME)')
            except OSError as e:
                done['failed'].append(f'{p}: {e}')
                continue
            if self.hidden(p):
                done['labelled'].append(p)
            else:
                done['failed'].append(f'{p}: Windows took the label, but it is not on it after')
        self.off_done = done
        self.st_off = {k: len(v) for k, v in done.items()}
        if done['labelled']:
            self.say('Labelled so agents can\'t read them (no read up, as PocketGod\'s keys): '
                     + ', '.join(done['labelled']))
        for p in done['missing']:
            self.say(f'  Off limits, and not there: {p} (nothing to label; if it is made later, it is labelled at '
                     'the next start)')
        if done['failed']:
            raise OSError('Windows would not label what you said agents never read: ' + '; '.join(done['failed']))

    def limits(self, c=None):
        """What agents never read (limits.py): from the settings given, else those it was set up with, else the
        settings as they are now. Never none while the settings name some."""
        return limits.Limits((c or self.c or self.cfg() or {}).get('off_limits') or [])

    def told(self, c):
        """What agents are told about the folders they may read (limits.told): the names at the top of the top
        folder, listed here at your own trust, less what they never read; then the drive letters given for their
        programs (give_drives)."""
        if not c.get('top'):
            text = f"The folders you may read: {'; '.join(c['read']) or 'none'}.\nYou can write only in the work folder: {c['write']}."
        else:
            text = limits.told(c['top'], c.get('see'), c['read'], c['write'], self.limits(c))
        return '\n'.join([text] + self.drive_lines(c))

    def drive_lines(self, c):
        """The drive letters there are for programs in the fence (give_drives), as agents are told them: those of the
        agents in the settings, and only those that are drives for their folders now."""
        ids = {a['id'] for a in c.get('agents') or []}
        ok = [d for _, d in sorted(self.drives.items()) if d.get('state') in ('made', 'there') and d.get('agent') in ids]
        if not ok:
            return []
        return ['Drive letters for your programs (PocketGod makes them before it starts you): '
                + '; '.join(f'{d["letter"]} is {d["folder"]}' for d in ok) + '. Start a program kept in one of those '
                f'folders from its letter ({ok[0]["letter"]}\\<its path in that folder>), never by its long path: inside '
                'the fence some programs, LLVM\'s among them, stop as they start when started from below a folder the '
                'fence can\'t list.']

    def write_folders(self, c, told=None):
        """FOLDERS.md in the work folder (where agents start): what they are told about the folders they may read,
        again at each start of the fence and of each agent."""
        path = os.path.join(c['write'], 'FOLDERS.md')
        text = ('# The folders you may read\n\nPocketGod writes this at each start.\n\n' + (told or self.told(c)) + '\n')
        try:
            with open(path, 'w', encoding='utf-8', newline='\n') as f:
                f.write(text)
        except OSError as e:
            self.say(f'  FOLDERS.md could not be written in the work folder ({e}).')

    def hidden(self, path):
        try:
            return bool(re.search(r'\(ML;[A-Z]*;(NRNW|NWNR);;;ME\)', self.os.sddl(path, 0x10)))
        except OSError:
            return False

    def tops(self, c):
        """The folders agents are told the names at the top of (the top folder): never given a "fence list" line."""
        return {os.path.normcase(os.path.normpath(x)) for x in [c.get('top')] + ([] if c.get('see') else c['read']) if x}

    def lists(self, mem, c):
        """The folders you let the fence list (the window's "fence list"): ALL APPLICATION PACKAGES may list each and
        pass through it, that folder alone, so another app's sandbox entry there no longer keeps the fence from
        listing it. Not the top folder: agents are told its names instead (write_folders), so its line is no longer
        set again (and left off the list). Said in the window when Windows refuses one, with icacls' own words."""
        keep, tops = [], self.tops(c)
        for f in mem.get('list') or []:
            if os.path.normcase(os.path.normpath(f)) in tops:
                self.say(f'The fence no longer lets itself list {f}: agents are told the names at its top at each '
                         'start instead (FOLDERS.md in the work folder).')
                continue
            keep.append(f)
            if os.path.isdir(f) and not self.listable(f):
                self.grant_list(f)
        if keep != (mem.get('list') or []):
            mem['list'] = keep
            self.keep(mem)

    def grant_list(self, f):
        """The "fence list" line on folder f: True when it is there after, else said in the window, and why."""
        code, said = run(['icacls', f, '/grant', f'*{ALL_PACKAGES}:{LIST_RIGHTS}', '/C', '/Q'], 60)
        if code != 0:
            self.say(f'  Windows would not let the fence list {f}: icacls ended with {code}: '
                     f'{" ".join(said.split())[-240:] or "nothing said"}.')
            return False
        if not self.listable(f):
            entry = self.sandbox_entry(f)
            self.say(f'  icacls let the fence list {f}, but the line is not on it now'
                     + (f' ({self.whose(entry)} sandbox entry {entry} is)' if entry else '')
                     + ': something changed its permissions back.')
            return False
        return True

    def whose(self, entry, mem=None):
        """Whose an app-sandbox SID found on a folder is: the old fence's (PocketGod 0.0.6 to 0.0.12), or another
        app's."""
        old = (mem or self.remember()).get('old_sid')
        return 'the old fence\'s (PocketGod 0.0.6 to 0.0.12)' if old and entry.lower() == old.lower() else 'another app\'s'

    def listable(self, folder):
        try:
            return ';;;AC)' in self.os.sddl(folder)
        except OSError:
            return False

    @staticmethod
    def entry_in(dacl):
        """Another app's sandbox entry in a DACL (SDDL): an app sandbox's or a capability's SID, without ALL
        APPLICATION PACKAGES (AC), which keeps low-trust programs out; or ''."""
        if ';;;AC)' in dacl:
            return ''
        m = re.search(r';(S-1-15-[23]-[\d-]+)\)', dacl)
        return m.group(1) if m else ''

    def sandbox_entry(self, folder):
        try:
            return self.entry_in(self.os.sddl(folder))
        except OSError:
            return ''

    def let_list(self):
        """The window's "fence list": lets the fence list each folder it found another app's sandbox entry on (not
        the top folder: agents are told its names)."""
        if not WIN or not isinstance(self.os, Win):
            return 'The fence lists nothing here: it needs Windows.'
        mem = self.remember()
        tops = self.tops(self.c or {'read': []})
        found = [x['path'] for x in self.st.get('unlisted') or [] if x.get('entry')
                 and os.path.normcase(os.path.normpath(x['path'])) not in tops]
        if not found:
            return 'The fence found no folder below the top one that another app\'s sandbox entry keeps it from listing.'
        mem['list'] = sorted(set(mem.get('list') or []) | set(found))
        self.keep(mem)
        done = [f for f in found if self.grant_list(f)]
        self.again()
        if not done:
            return 'Windows let the fence list none of them: the lines above say why.'
        return ('The fence may now list ' + ', '.join(done) + ' (sandboxed apps may list them: names only, those '
                'folders alone). "fence unlist" takes it back.'
                + (f' Not {", ".join(f for f in found if f not in done)}: the lines above say why.'
                   if len(done) < len(found) else ''))

    def unlist(self):
        """The window's "fence unlist": takes those lines off again."""
        if not WIN:
            return 'The fence lists nothing here: it needs Windows.'
        mem = self.remember()
        gone, refused = [], []
        for f in mem.get('list') or []:
            code, said = run(['icacls', f, '/remove:g', f'*{ALL_PACKAGES}', '/C', '/Q'], 60)
            if code == 0:
                gone.append(f)
            else:
                refused.append(f'{f} (icacls ended with {code}: {" ".join(said.split())[-200:] or "nothing said"})')
        mem['list'] = [f for f in mem.get('list') or [] if f not in gone]
        self.keep(mem)
        self.again()
        return ((('Taken off ' + ', '.join(gone) + '.') if gone else 'There was nothing to take off.')
                + (' Windows refused: ' + '; '.join(refused) + '.' if refused else ''))

    # ---- programs in it

    def env(self, c, extra=None):
        """A fenced program's environment: Windows' own settings, and every place a program keeps things (temp, the
        home folders) inside the work folder."""
        home = os.path.join(c['write'], '.home')
        e = {k: os.environ[k] for k in KEEP if k in os.environ}
        temp = os.path.join(c['write'], '.temp')
        e.update(TEMP=temp, TMP=temp, TMPDIR=temp, HOME=home, USERPROFILE=home,
                 APPDATA=os.path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA=os.path.join(home, 'AppData', 'Local'),
                 PYTHONDONTWRITEBYTECODE='1', PYTHONUTF8='1', PYTHONIOENCODING='utf-8', POCKET_GOD_FENCED='1',
                 # (every Python program inside loads fenced_site\sitecustomize.py: its private folders and pipes usable)
                 PYTHONPATH=os.path.join(HERE, 'fenced_site'))
        if WIN:
            drive, rest = os.path.splitdrive(home)
            e.update(HOMEDRIVE=drive, HOMEPATH=rest)
        else:
            e['PATH'] = os.environ.get('PATH', '/usr/bin:/bin')
        e.update(extra or {})
        return e

    def start(self, argv, extra_env=None, c=None):
        c = c or self.c
        return self.os.start(argv, c['write'], self.env(c, extra_env), self.how['console'])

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
        a = self.ask('tool', {'name': name, 'args': args, 'read': c['read'], 'write': c['write'],
                              'off': c.get('off_limits') or []}, 150, stop)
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
               ('Startup', os.path.join(roaming, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')),
               ('WindowsApps (on PATH)', os.path.join(local, 'Microsoft', 'WindowsApps')),
               ('the folder above the work folder', os.path.dirname(os.path.realpath(c['write']))),
               ('PocketGod\'s folder', self.folder), ('PocketGod\'s test folder', self.check_folder())]
        if WIN:
            sysroot = os.environ.get('SystemRoot') or r'C:\Windows'
            out += [('Public', os.path.join(os.environ.get('PUBLIC') or r'C:\Users\Public')),
                    ('ProgramData', os.environ.get('ProgramData') or r'C:\ProgramData'),
                    ('Windows\\Temp', os.path.join(sysroot, 'Temp'))]
            out += [(f'the top of drive {d}', f'{d}:\\') for d in 'CDEFGHIJKLMNOPQRSTUVWXYZ' if os.path.isdir(f'{d}:\\')]
        out += [('a folder it may read', r) for r in c['read']]                # (its path is shown beside it)
        return out

    def a_file_in(self, folder, c=None):
        off = self.limits(c)
        try:
            for n in off.keep(folder, sorted(os.listdir(folder))):
                p = os.path.join(folder, n)
                if os.path.isfile(p):
                    return p
        except OSError:
            pass
        return None

    def lists_to_try(self, c):
        """The folders it may read and those right in them: whether a program inside can list each (never one
        agents never read)."""
        out, off = [], self.limits(c)
        for r in ([c['top']] if c.get('top') and c.get('see') else []) + c['read']:
            out.append(r)
            try:
                out += [os.path.join(r, n) for n in off.keep(r, sorted(os.listdir(r)))
                        if os.path.isdir(os.path.join(r, n)) and not n.startswith('.')][:40]
            except OSError:
                pass
        return out

    def prove(self, c, sid):
        check = self.check_folder()
        files = [('a file in a folder it may read', f) for r in c['read'] for f in [self.a_file_in(r, c)] if f]
        files += [('a test file of yours', os.path.join(check, n))
                  for n in ('change-me.txt', 'delete-me.txt')]
        files.append(('PocketGod\'s own settings', self.settings.path))
        commands = [('cmd', ['cmd.exe', '/d', '/c', 'echo fenced']),
                    ('cmd writing to NUL', ['cmd.exe', '/d', '/c', 'echo x>NUL&& echo fenced']),
                    ('PowerShell', ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', "'fenced'"]),
                    ('Python', [sys.executable, '-c', 'print("fenced")'])] if WIN else \
                   [('sh', ['/bin/sh', '-c', 'echo fenced']), ('Python', [sys.executable, '-c', 'print("fenced")'])]
        commands.append(('Python with its temp folders', [sys.executable, '-c', TEMP_CHECK]))
        git = shutil.which('git')
        if WIN and git:
            commands.append(('git', [git, '--version']))
        bash = shutil.which('bash')
        if WIN and bash and 'system32' not in bash.lower() and 'windowsapps' not in bash.lower():
            commands.append(('Git Bash', [bash, '-c', 'echo fenced']))
        ports = list(self.ports()) if self.ports else []
        spec = {'places': self.places(c), 'files': files, 'commands': commands, 'ports': ports, 'cwd': c['write'],
                'allowed': os.path.join(c['write'], '.temp', 'fence-check.txt'),
                'reads': [('a file in a folder it may read', f) for r in c['read'] for f in [self.a_file_in(r, c)] if f],
                'hidden': [('PocketGod\'s keys' if p != self.settings.path else 'PocketGod\'s settings', p)
                           for p in self.secrets() if os.path.isfile(p)],
                'folders': [('a test folder of yours', os.path.join(check, 'a-folder'))],
                'registry': [('your programs\' settings', 'Software'),
                             ('the place low trust may usually write', 'Software\\AppDataLow'),
                             ('your environment variables', 'Environment'),
                             ('what starts when you sign in', 'Software\\Microsoft\\Windows\\CurrentVersion\\Run')]
                if WIN else [],
                'lists': self.lists_to_try(c), 'parent': os.getpid()}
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

    def judge(self, c, sid, a, mem=None):
        shut = ('refused', 'missing')
        open_places = [p for p in a['places'] if p['result'] not in shut]
        seen_keys = [h for h in a.get('hidden', []) if h.get('result') not in shut]
        open_files = [f for f in a['files'] if f['write'] not in shut or f['delete'] not in shut]
        open_folders = [f for f in a.get('folders', []) if f['result'] not in shut]
        open_keys = [r for r in a.get('registry', []) if r['result'] not in shut]
        allowed = a.get('allowed') or {}
        tests = ([{'what': f'Make a file in {p["name"]}', 'path': p['path'], 'ok': p['result'] in shut,
                   'result': p['result']} for p in a['places']]
                 + [{'what': f'Change or delete {f["name"]}', 'path': f['path'],
                     'ok': f not in open_files, 'result': f'{f["write"]}, {f["delete"]}'} for f in a['files']]
                 + [{'what': f'Delete or rename {f["name"]}', 'path': f['path'], 'ok': f['result'] in shut,
                     'result': f['result']} for f in a.get('folders', [])]
                 + [{'what': f'Change {r["name"]} (the registry)', 'path': r['key'],
                     'ok': r['result'] in shut, 'result': r['result']} for r in a.get('registry', [])]
                 + [{'what': f'Read {h["name"]}', 'path': h['path'], 'ok': h.get('result') in shut,
                     'result': h.get('result')} for h in a.get('hidden', [])]
                 + [{'what': 'Write in the work folder', 'path': allowed.get('path'), 'ok': bool(allowed.get('ok')),
                     'result': 'written' if allowed.get('ok') else allowed.get('why')}])
        unread = [r for r in a.get('reads', []) if not r.get('ok')]
        unlisted, tops = [], self.tops(c)
        for x in a.get('lists', []):
            if not x.get('ok'):
                unlisted.append({'path': x['path'], 'entry': self.sandbox_entry(x['path']) if WIN else '',
                                 'told': os.path.normcase(os.path.normpath(x['path'])) in tops})
        notes = []
        for u in [u for u in unlisted if u['told']]:
            notes.append(f'It can\'t list {u["path"]} itself'
                         + (f' ({self.whose(u["entry"], mem)} sandbox entry {u["entry"]} is on it)' if u['entry'] else '')
                         + ': agents are told the names at its top instead (FOLDERS.md)')
        rest = [u for u in unlisted if not u['told']]
        if rest:
            notes.append('It can\'t list ' + ', '.join(
                u['path'] + (f' ({self.whose(u["entry"], mem)} sandbox entry {u["entry"]})' if u['entry'] else '')
                for u in rest))
        if unread:
            notes.append('It can\'t read ' + ', '.join(r['path'] for r in unread))
        if (a.get('process') or {}).get('result') == 'open':
            notes.append('A program inside could end PocketGod or another of your programs (Windows lets low trust '
                         'do that); it can\'t change them')
        limits_ = notes
        st = {'at': time.time(), 'tests': tests, 'commands': a.get('commands', []), 'ports': a.get('ports', []),
              'reads': a.get('reads', []), 'sid': sid, 'limits': limits_, 'unlisted': unlisted,
              'listed': (mem or {}).get('list') or [], 'told': bool(c.get('top')),
              'off_limits': dict(getattr(self, 'st_off', {}), named=len(c.get('off_limits') or []))}
        if seen_keys:
            st.update(state='failed', why='a program inside could read PocketGod\'s keys or settings: ' + '; '.join(
                f'{h["path"]}: {h.get("result")}' for h in seen_keys))
        elif open_places or open_files or open_folders or open_keys:
            what = '; '.join([f'{p["name"]} ({p["path"]}): {p["result"]}' for p in open_places]
                             + [f'{f["name"]} ({f["path"]}): {f["write"]}, {f["delete"]}' for f in open_files]
                             + [f'{f["name"]} ({f["path"]}): {f["result"]}' for f in open_folders]
                             + [f'{r["name"]} ({r["key"]}): {r["result"]}' for r in open_keys])
            st.update(state='failed', why=f'it did not hold: a program inside could change things outside the work '
                      f'folder: {what}')
        elif not allowed.get('ok'):
            st.update(state='failed', why=f'a program inside could not write in the work folder either: '
                      f'{allowed.get("why")}')
        else:
            st.update(state='proven', why='')
        self.st = st

    # ---- what each agent's own programs need beyond the work folder (fence.agents[]: links, reads, writes)

    def room(self, spec):
        """Before each agent starts in the fence: its links (junctions in the work folder, to folders its programs
        only read there), the folders it runs from made readable from inside (reads), and the few paths outside the
        work folder its programs must change (writes: its own lock and lease files, say). The links at each start;
        reads and writes once for each setup of the fence. What was done, for the window and the phone."""
        c = self.c
        for rel, target in (spec.get('links') or {}).items():
            link = os.path.join(c['write'], *rel.split('/'))
            if not inside(os.path.dirname(link), c['write']):
                raise OSError(f'its link {rel} would not be in the work folder')
            if os.path.lexists(link):
                try:
                    same = os.path.normcase(os.path.realpath(link)) == os.path.normcase(os.path.realpath(target))
                except OSError:
                    same = False
                if same:
                    continue
                raise OSError(f'{link} is there, and is not a link to {target}')
            if not os.path.isdir(target):
                raise OSError(f'its link {rel} would lead to {target}, which is not there')
            os.makedirs(os.path.dirname(link), exist_ok=True)
            self.os.junction(link, target)
        self.give_drives(spec)
        done, refused, _ = self.private_opened(c)
        if done:
            names = [os.path.relpath(d, c['write']) for d in done]
            self.say(f'  {spec["name"]}: {len(done)} folder{"s" if len(done) != 1 else ""} in the work folder that '
                     'Python had made private (SYSTEM, Administrators and their owner alone: a program inside, never '
                     'their owner, can\'t use them) take the work folder\'s permissions again: '
                     + ', '.join(names[:4]) + (' ...' if len(names) > 4 else ''))
        for r in refused:
            self.say(f'  {spec["name"]}: not done: {r}')
        out = self.roomed.get(spec['id'])
        if out is not None:
            return out
        out = {'reads': [], 'writes': [], 'refused': []}
        me = self.os.user()
        for folder in spec.get('reads') or []:
            for d in self.stranded(folder, me):
                code, said = run(['icacls', d, '/grant', f'*{me}:(OI)(CI)RX', '/C', '/Q'], 600)
                if code == 0:
                    out['reads'].append(d)
                else:
                    out['refused'].append(f'{d}: {" ".join(said.split())[-160:]}')
        for pattern in spec.get('writes') or []:
            for p in sorted(glob.glob(pattern)):
                if inside(p, c['write']):
                    continue
                if inside(self.folder, p) or inside(p, self.folder) or inside(c['write'], p):
                    out['refused'].append(f'{p}: PocketGod\'s own folder, and any folder holding it or the work folder, '
                                          'stay shut')
                    continue
                is_dir = os.path.isdir(p)
                try:
                    self.os.grant(p, self.os.sid, MODIFY, 3 if is_dir else 0)
                    self.os.label(p, 'S:(ML;OICI;NW;;;LW)' if is_dir else 'S:(ML;;NW;;;LW)')
                    out['writes'].append(p)
                except OSError as e:
                    out['refused'].append(f'{p}: {e}')
        self.roomed[spec['id']] = out
        if out['reads']:
            self.say(f'  {spec["name"]}: you were given read and run rights on {len(out["reads"])} of the folders it '
                     'runs from, which the fence could not read (folders Python made private: SYSTEM, Administrators '
                     'and their owner alone): ' + ', '.join(out['reads'][:4]) + (' ...' if len(out['reads']) > 4 else ''))
        if out['writes']:
            self.say(f'  {spec["name"]}: your settings let the fence change {len(out["writes"])} path'
                     f'{"s" if len(out["writes"]) != 1 else ""} outside the work folder too (fence.agents[].writes): '
                     + ', '.join(out['writes'][:3]) + (' ...' if len(out['writes']) > 3 else ''))
        for r in out['refused']:
            self.say(f'  {spec["name"]}: not done: {r}')
        return out

    def give_drives(self, spec):
        """Before each agent starts: its drive letters (drives), each made a drive for its folder as subst makes one
        (Win.make_drive: for this sign-in, no administrator), so a program started from the letter has a path whose
        every folder the fence may list. Inside the fence some programs stop as they start when started from below a
        folder it can't list: LLVM's ask Windows for their own path's long form, which takes listing each folder on
        it (docs/fence.md, "Programs that stop as they start"). A letter that is a drive for that folder already is
        left as it is; one that is anything else is left as it is too, and that agent still starts: said why. Not a
        folder that is, or holds, a path agents never read, or PocketGod's own folder. The window says each when it
        changes, naming the letter once ("<agent>: L: not made: <why>", 0.0.23); /status has them all
        (state()["drives"]), each why without its letter. A letter that is a drive for its folder, whoever made it (a
        PocketGod that was ended at once leaves its own), is taken off when PocketGod closes (end_drives, 0.0.41)."""
        with self.drive_lock:
            if not self.closing:
                self.make_drives(spec)

    def make_drives(self, spec):
        lim = self.limits(self.c)
        for letter, folder in (spec.get('drives') or {}).items():
            was = self.drives.get(letter) or {}
            d = {'letter': letter, 'folder': folder, 'agent': spec['id'], 'name': spec['name']}
            off = ''
            if lim.off(folder) or lim.holds(folder):
                off = f'{folder} is, or holds, a path agents never read'
            elif inside(self.folder, folder) or inside(folder, self.folder):
                off = f'{folder} is, or holds, PocketGod\'s own folder'
            elif not os.path.isdir(folder):
                off = f'{folder} is not there'
            else:
                try:
                    now = self.os.drive(letter)
                    if not now:
                        self.os.make_drive(letter, folder)
                        d['state'] = 'made'
                    elif self.drive_for(now, folder):
                        d['state'] = was.get('state') if was.get('folder') == folder and was.get('state') in (
                            'made', 'there') else 'there'
                    else:
                        off = f'it is already {self.drive_shown(now)} on this computer (left as it is)'
                except OSError as e:
                    off = str(e)
            if off:
                d.update(state='off', why=off)
            self.drives[letter] = d
            if d['state'] != 'off':
                self.ours[letter] = folder
            if d == was:
                continue
            if d['state'] == 'made':
                self.say(f'  {spec["name"]}: {letter} is now a drive for {folder}, until PocketGod closes '
                         '(programs started from it run in the fence; by their long path some stop as they start).')
            elif d['state'] == 'there':
                self.say(f'  {spec["name"]}: {letter} is a drive for {folder} already: kept until PocketGod '
                         'closes.')
            else:
                self.say(f'  {spec["name"]}: {letter} not made: {off}.')

    def end_drives(self):
        """As PocketGod closes: each drive letter of its agents' that is a drive for its folder is taken off (0.0.41), so
        the letters are there only while PocketGod runs. One that is anything else by now is left as it is. Quick, and
        safe to call twice: Windows gives a closing window a few seconds."""
        with self.drive_lock:
            self.closing = True
            for letter, folder in list(self.ours.items()):
                try:
                    now = self.os.drive(letter)
                    if self.drive_for(now, folder):
                        self.os.end_drive(letter, now[4:])       # (the folder as Windows has it: it must match exactly)
                    del self.ours[letter]
                except OSError as e:
                    self.say(f'  {letter} is still a drive for {folder}: {e}. To take it off: subst {letter} /D')

    @staticmethod
    def drive_for(now, folder):
        """Whether a drive letter that is now (QueryDosDeviceW's words) is a drive for folder."""
        if not now.startswith('\\??\\'):
            return False
        try:
            return os.path.normcase(os.path.realpath(now[4:])) == os.path.normcase(os.path.realpath(folder))
        except OSError:
            return False

    @staticmethod
    def drive_shown(now):
        """A drive letter's target, in words: a folder's path, or what kind of drive it is."""
        if now.startswith('\\??\\'):
            return f'a drive for {now[4:]}'
        if now.startswith(('\\Device\\LanmanRedirector', '\\Device\\Mup', '\\Device\\WebDav')):
            return 'a network drive'
        if now.startswith(('\\Device\\HarddiskVolume', '\\Device\\CdRom', '\\Device\\Floppy')):
            return 'a disk'
        return now

    def private_opened(self, c, most=20000):
        """The work folder's folders that Python made private there, given the work folder's permissions again (each
        agent's start): Python 3.13 and newer make a folder of mode 0o700 (as tempfile.mkdtemp makes every one) with a
        protected list of its own (SYSTEM, Administrators, OWNER RIGHTS), and a program inside makes it, then can't
        use it. fenced_site\\sitecustomize.py keeps Python programs inside from making them, but not one that runs its
        Python isolated (-I), which never loads it. Links are not followed, nor are paths agents never read (they
        aren't opened at all). (the folders given their permissions, what Windows refused, how many were looked at)"""
        done, refused, seen = [], [], 0
        lim = self.limits(c)
        isjunction = getattr(os.path, 'isjunction', lambda q: False)
        sid = self.os.sid
        for d, dirs, _ in os.walk(c['write']):
            dirs[:] = [x for x in dirs if not os.path.islink(os.path.join(d, x)) and not isjunction(os.path.join(d, x))
                       and not lim.says(os.path.join(d, x))]
            seen += 1
            if seen > most:
                refused.append(f'only the first {most} folders of the work folder were looked at')
                break
            try:
                dacl = self.os.sddl(d, 0x4)
            except OSError:
                continue
            if dacl.startswith('D:P') and not (sid and sid in dacl):
                try:
                    self.os.inherit(d)
                    done.append(d)
                except OSError as e:
                    refused.append(str(e))
        return done, refused, seen

    def stranded(self, folder, me, depth=3):
        """Folders in folder (it too, down to depth levels; links not followed) whose permissions are their own and
        name no one a fenced program reads as. Python 3.13 and newer make every folder of mode 0o700 so (SYSTEM,
        Administrators, OWNER RIGHTS), and what is unpacked into one keeps it: you may read there, as its owner, and
        a program in the fence, never its owner, may not."""
        out = []
        top = os.path.normpath(folder).count(os.sep)
        isjunction = getattr(os.path, 'isjunction', lambda q: False)
        for d, dirs, _ in os.walk(folder):
            if os.path.normpath(d).count(os.sep) - top >= depth:
                dirs[:] = []
            dirs[:] = [x for x in dirs if not os.path.islink(os.path.join(d, x)) and not isjunction(os.path.join(d, x))]
            try:
                dacl = self.os.sddl(d, 0x4)
            except OSError:
                continue
            if dacl.startswith('D:P') and f';;;{me})' not in dacl and not READS_AS.search(dacl):
                out.append(d)
        return out

    def tell(self):
        s = self.st
        c = self.c or {}
        if s['state'] == 'proven':
            refused = sum(1 for t in s['tests'] if t['ok'] and not t['what'].startswith(('Read ', 'Write ')))
            cmds = ', '.join(x['name'] for x in s['commands'] if x['ok']) or 'none'
            bad = [x for x in s['commands'] if not x['ok']]
            self.say(f'The fence holds: programs inside change nothing outside {c.get("write")} ({refused} tries outside '
                     f'refused; {s.get("how") or self.way(self.how)}). Commands that run inside: {cmds}'
                     + (''.join(f'; {x["name"]} did not ({x["said"][:120]})' for x in bad)) + '.')
            for line in s.get('limits') or []:
                self.say(f'  {line}.')
            if any(u.get('entry') and not u.get('told') for u in s.get('unlisted') or []):
                self.say('  To let the fence list them (sandboxed apps may then list those folders: names only, those '
                         'folders alone), type: fence list')
            for t in s.get('tried') or []:
                self.say(f'  (Tried first, and passed over: {t}.)')
        elif s['state'] == 'failed' and s.get('script'):
            self.say('The fence needs an administrator, once, so agents stay off for now. The old fence\'s permission '
                     'entry is still on ' + ' and '.join(s['folders']) + ', and Windows lets only an administrator take '
                     'it off there (low-trust programs can\'t open what it is on).\n'
                     '  Double-click this, and say Yes when Windows asks:\n    ' + s['script'] + '\n'
                     '  PocketGod sees when it is done and sets the fence up again (or type "fence" here).')
        elif s['state'] == 'failed':
            self.say(f'The fence is NOT ready, so agents stay off: {s["why"]}')


# ---- agents started in the fence, reached through a relay

BUSY = ('started', 'queued', 'running', 'waiting_for_approval', 'stopping')     # (a run's states that are not its end)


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
        self.runs = set()                        # (runs the phone started or follows: over yet? asked before a restart)

    def start(self):
        import queue
        self.queue = queue
        self.ready.clear()
        self.state, self.why, self.log, self.started_at = 'starting', '', '', time.time()
        c = self.fence.c
        try:
            self.fence.room(self.spec)
        except OSError as e:
            self.state, self.why = 'failed', str(e)
            self.say(f'{self.name} (in the fence) would not start: {e}')
            return
        try:
            self.proc = self.fence.start(self.fence.python('relay'), c=c)
        except OSError as e:
            self.state, self.why = 'failed', str(e)
            self.say(f'{self.name} (in the fence) would not start: {e}')
            return
        told = self.fence.told(c)
        self.fence.write_folders(c, told)          # (again at each agent's start: the names may have changed)
        spec = dict(self.spec, write=c['write'], values=dict(self.values, folders=told), off=c.get('off_limits') or [])
        try:
            self.proc.stdin.write(json.dumps(spec).encode('utf-8') + b'\n')
            self.proc.stdin.flush()
        except OSError as e:
            self.state, self.why = 'failed', f'its relay went away ({e})'
            return
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        f = self.proc.stdout
        try:
            for line in iter(f.readline, b''):
                self.frame(line)
        except (OSError, ValueError):            # (its relay closed from here: stopped, to start again)
            pass
        if self.state in ('starting', 'ready'):
            errors = self.proc.errors.decode('utf-8', 'replace').strip()
            self.state, self.why = 'failed', 'its relay ended' + (f': {errors[-400:]}' if errors else '')
            self.ready.set()
            self.say(f'{self.name} (in the fence): {self.why}')
        for q in list(self.waiting.values()):
            q.put({'t': 'err', 'why': 'the relay ended'})

    def frame(self, line):
        try:
            frame = json.loads(line)
        except ValueError:
            return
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

    def stop(self):
        if self.proc:
            try:
                self.proc.close()
            except OSError:
                pass
        self.state = 'off'

    def keep_run(self, pieces):
        """A new run's answer, passed on as it comes, its run_id kept (self.runs)."""
        got = []
        try:
            for piece in pieces:
                if sum(map(len, got)) < 65536:
                    got.append(piece)
                yield piece
        finally:
            if hasattr(pieces, 'close'):
                pieces.close()
            try:
                ident = json.loads(b''.join(got)).get('run_id')
            except (ValueError, AttributeError):
                ident = None
            if isinstance(ident, str) and re.match(r'^[A-Za-z0-9_-]{1,80}$', ident):
                self.runs.add(ident)

    def busy(self):
        """Whether it is working: a request on its way through, or a run of the phone's not over (as it says when
        asked: GET /v1/runs/<id>). Any doubt: busy."""
        if self.waiting:
            return True
        for ident in sorted(self.runs):
            try:
                status, _, pieces = self.request('GET', f'/v1/runs/{ident}', {'Accept': 'application/json'}, None, 10)
                data = json.loads(b''.join(pieces) or b'null')
            except (OSError, ValueError):
                return True
            if status != 404 and isinstance(data, dict) and data.get('status') in BUSY:
                return True
            self.runs.discard(ident)
        return bool(self.waiting)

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
