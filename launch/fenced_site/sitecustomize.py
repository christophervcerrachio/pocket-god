"""The fence's start-up file: every Python program PocketGod starts inside its fence loads it (fence.py puts this
folder on PYTHONPATH there), so that two things work there that otherwise don't. A program that runs its Python
isolated (-I) never loads it by itself: its recipe gives such a program a plugin of its own that loads it (from
beside fenced.py, else from the folder PYTHONPATH names there).

Folders. Python 3.13 and newer, on Windows, give a folder made with mode 0o700 (as tempfile.mkdtemp makes every one) an
access list of its own: SYSTEM, Administrators and OWNER RIGHTS, nothing inherited. A program in the fence is never
treated as its owner (its token is write-restricted: a write must be allowed to one of the fence's own SIDs too), so
it can make such a folder and then can't write in it ("Permission denied"). Inside the fence such a folder is made as
any other instead: it takes the work folder's permissions, which only you and the fence have.

Pipes. Python talks to a program it starts with asyncio (and multiprocessing) through named pipes it makes with no
permissions of their own, and Windows then gives such a pipe full control for its owner, the administrators and
SYSTEM, and reading alone to everyone else. For the same reason, a program in the fence made the pipe and then couldn't
open its other end to write ([WinError 5] Access is denied: agents' tool servers, the phone's files among them,
never started). Inside the fence such a pipe is made with the fence's default permissions
instead, as everything else made there without permissions of its own: you, SYSTEM, the fence and this session.
"""
import os


def keep_private_folders_usable(osmod=os):
    mkdir = osmod.mkdir

    def fenced_mkdir(path, mode=0o777, *, dir_fd=None):
        return mkdir(path, 0o777 if mode == 0o700 else mode, dir_fd=dir_fd)

    fenced_mkdir.pocket_god = True
    if not getattr(osmod.mkdir, 'pocket_god', False):
        osmod.mkdir = fenced_mkdir
        return True
    return False


def default_permissions():
    """This program's default permissions (its token's default DACL: what it makes without permissions of its own
    gets), as an absolute security descriptor and the buffer its access list lives in, both to be kept as long as
    they are used; None when the token has none."""
    import ctypes
    from ctypes import wintypes as w
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    a32 = ctypes.WinDLL('advapi32', use_last_error=True)
    k32.GetCurrentProcess.restype = w.HANDLE
    k32.CloseHandle.argtypes = [w.HANDLE]
    a32.OpenProcessToken.argtypes = [w.HANDLE, w.DWORD, ctypes.POINTER(w.HANDLE)]
    a32.GetTokenInformation.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD, ctypes.POINTER(w.DWORD)]
    a32.InitializeSecurityDescriptor.argtypes = [ctypes.c_void_p, w.DWORD]
    a32.SetSecurityDescriptorDacl.argtypes = [ctypes.c_void_p, w.BOOL, ctypes.c_void_p, w.BOOL]
    tok = w.HANDLE()
    if not a32.OpenProcessToken(k32.GetCurrentProcess(), 0x0008, ctypes.byref(tok)):          # (TOKEN_QUERY)
        return None
    try:
        n = w.DWORD()
        a32.GetTokenInformation(tok, 6, None, 0, ctypes.byref(n))                            # (TokenDefaultDacl)
        if not n.value:
            return None
        info = ctypes.create_string_buffer(n.value)
        if not a32.GetTokenInformation(tok, 6, info, n, ctypes.byref(n)):
            return None
    finally:
        k32.CloseHandle(tok)
    dacl = ctypes.c_void_p.from_buffer(info).value      # (TOKEN_DEFAULT_DACL: one pointer, into the same buffer)
    if not dacl:
        return None
    sd = ctypes.create_string_buffer(64)                # (SECURITY_DESCRIPTOR, absolute: 40 bytes on 64-bit Windows)
    if not a32.InitializeSecurityDescriptor(sd, 1) or not a32.SetSecurityDescriptorDacl(sd, True, dacl, False):
        return None
    return sd, info


def keep_pipes_usable(winapi=None):
    """Named pipes Python makes with no permissions of their own (asyncio's, multiprocessing's: _winapi.CreateNamedPipe
    given NULL) made with this program's default permissions instead. Returns whether it was done now."""
    import ctypes
    from ctypes import wintypes as w
    if winapi is None:
        import _winapi as winapi
    if getattr(winapi.CreateNamedPipe, 'pocket_god', False):
        return False
    kept = default_permissions()
    if kept is None:
        return False

    class SECURITY_ATTRIBUTES(ctypes.Structure):
        _fields_ = [('nLength', w.DWORD), ('lpSecurityDescriptor', ctypes.c_void_p), ('bInheritHandle', w.BOOL)]
    sa = SECURITY_ATTRIBUTES(ctypes.sizeof(SECURITY_ATTRIBUTES), ctypes.addressof(kept[0]), False)
    given = ctypes.addressof(sa)
    made = winapi.CreateNamedPipe

    def CreateNamedPipe(name, open_mode, pipe_mode, max_instances, out_buffer_size, in_buffer_size, default_timeout,
                        security_attributes, /):
        return made(name, open_mode, pipe_mode, max_instances, out_buffer_size, in_buffer_size, default_timeout,
                    security_attributes or given)

    CreateNamedPipe.pocket_god = True
    CreateNamedPipe.kept = (kept, sa)                   # (alive as long as the function is)
    winapi.CreateNamedPipe = CreateNamedPipe
    return True


def fenced():
    """Both of the above, inside the fence on Windows (POCKET_GOD_FENCED=1); nothing anywhere else. Returns what was
    done now, in words (a second load does nothing)."""
    if os.name != 'nt' or os.environ.get('POCKET_GOD_FENCED') != '1':
        return []
    done = []
    if keep_private_folders_usable():
        done.append('folders made with mode 0o700 are made as any other')
    try:
        if keep_pipes_usable():
            done.append("named pipes are made with the fence's default permissions")
    except (OSError, ImportError, AttributeError, ValueError) as e:
        done.append(f'named pipes left as they are ({type(e).__name__}: {e})')
    return done


DONE = fenced()
