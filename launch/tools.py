"""The file tools PocketGod's own agent uses, kept apart so the same code runs in two places: inside the fence
(fenced.py tool, the usual way: Windows itself then keeps every write in the work folder) and in PocketGod's own
process (harness.py, when the settings have no fence). Each takes the folders it may read and the one it may write,
checks a path against them after its links are followed, and returns (ok, text). What agents never read (off: the
settings' fence.off_limits, limits.py) is refused by its words before anything is opened, and left out of every list
and search. Standard library only.
"""

import fnmatch
import os
import subprocess
import time

import limits

WIN = os.name == 'nt'
MAX_READ = 100_000
MAX_LINES = 2000
MAX_OUT = 20_000


def inside(path, root):
    path, root = os.path.normcase(os.path.realpath(path)), os.path.normcase(os.path.realpath(root))
    return path == root or path.startswith(root.rstrip(os.sep) + os.sep)


NONE = limits.Limits()


def readable(read, write, path, lim=NONE):
    raw = os.path.expanduser(str(path or '').strip().strip('"'))
    if lim.off(raw):                                    # (by its words first: nothing of it opened)
        raise PermissionError('that is a place agents never read')
    p = os.path.realpath(raw)
    if lim.off(p):
        raise PermissionError('that is a place agents never read')
    if not any(inside(p, r) for r in list(read) + [write]):
        raise PermissionError(f"{p} is outside the folders it may read ({'; '.join(read)})")
    return p


def writable(write, path):
    raw = os.path.expanduser(str(path or '').strip().strip('"'))
    p = os.path.realpath(raw if os.path.isabs(raw) else os.path.join(write, raw))
    if not inside(p, write):
        raise PermissionError(f'{p} is outside the one folder it may write to ({write})')
    return p


def list_files(read, write, args, lim=NONE):
    p = readable(read, write, args.get('path'), lim)
    pattern = args.get('pattern') or '*'
    rows = []
    for n in lim.keep(p, sorted(os.listdir(p), key=str.lower)[:2000]):
        q = os.path.join(p, n)
        if os.path.isdir(q):
            rows.append(n + ('\\' if WIN else '/'))
        elif fnmatch.fnmatch(n.lower(), pattern.lower()):
            rows.append(f'{n}  ({os.path.getsize(q)} bytes)')
    return True, '\n'.join(rows[:500]) or '(empty)'


def read_file(read, write, args, lim=NONE):
    p = readable(read, write, args.get('path'), lim)
    if os.path.getsize(p) > 50_000_000:
        return False, 'That file is too big to read here.'
    data = open(p, 'rb').read(MAX_READ * 20)
    if b'\0' in data[:8000]:
        return False, 'That is not a text file.'
    lines = data.decode('utf-8', 'replace').splitlines()
    first = max(1, int(args.get('offset') or 1))
    count = max(1, min(MAX_LINES, int(args.get('limit') or MAX_LINES)))
    part = '\n'.join(lines[first - 1:first - 1 + count])[:MAX_READ]
    more = len(lines) > first - 1 + count
    return True, part + (f'\n(... {len(lines)} lines in all: read on with offset)' if more else '')


def search_files(read, write, args, lim=NONE):
    p = readable(read, write, args.get('path'), lim)
    want, pattern, hits = str(args.get('text') or '').lower(), args.get('pattern') or '*', []
    if not want:
        return False, 'Say what text to find.'
    for dp, dn, fn in os.walk(p):
        dn[:] = lim.keep(dp, [d for d in dn if d not in ('.git', 'node_modules', '__pycache__')])
        for n in lim.keep(dp, fn):
            if not fnmatch.fnmatch(n.lower(), pattern.lower()):
                continue
            q = os.path.join(dp, n)
            try:
                if os.path.getsize(q) > 2_000_000:
                    continue
                data = open(q, 'rb').read()
            except OSError:
                continue
            if b'\0' in data[:4000]:
                continue
            for i, line in enumerate(data.decode('utf-8', 'replace').splitlines(), 1):
                if want in line.lower():
                    hits.append(f'{q}:{i}: {line.strip()[:200]}')
                    if len(hits) >= 100:
                        return True, '\n'.join(hits) + '\n(the first 100)'
    return True, '\n'.join(hits) or 'Not found.'


def write_file(read, write, args, lim=NONE):
    p = writable(write, args.get('path'))
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8', newline='\n') as f:
        f.write(str(args.get('content') or ''))
    return True, f'Written: {p}'


def run_command(write, command, timeout, stop=None):
    """(exit code, output) of a command started in the write folder, its output kept in a file there (a pipe needs
    nothing a sandbox may refuse); ended by stop or the time limit, with whatever it started."""
    temp = os.path.join(write, '.temp')
    os.makedirs(temp, exist_ok=True)
    out_path = os.path.join(temp, f'command-{os.getpid()}-{int(time.time() * 1000)}.txt')
    with open(out_path, 'wb') as out:
        if WIN:
            cmd = os.path.join(os.environ.get('SystemRoot') or r'C:\Windows', 'System32', 'cmd.exe')
            proc = subprocess.Popen(f'"{cmd}" /d /s /c "{command}"', cwd=write, stdin=subprocess.DEVNULL, stdout=out,
                                    stderr=subprocess.STDOUT, creationflags=0x08000000 | 0x00000200)
        else:
            proc = subprocess.Popen(command, shell=True, cwd=write, stdin=subprocess.DEVNULL, stdout=out,
                                    stderr=subprocess.STDOUT, start_new_session=True)
        end, note = time.time() + timeout, ''
        while proc.poll() is None:
            if stop is not None and stop():
                note = '\n(stopped)'
            elif time.time() > end:
                note = f'\n(stopped after {timeout} s)'
            else:
                time.sleep(0.1)
                continue
            if WIN:
                subprocess.run(['taskkill', '/T', '/F', '/PID', str(proc.pid)], capture_output=True,
                               creationflags=0x08000000)
            else:
                os.killpg(proc.pid, 9)
            break
        code = proc.wait()
    data = open(out_path, 'rb').read()
    try:
        os.replace(out_path, os.path.join(temp, 'last-command.txt'))     # (one file kept: the last command's output)
    except OSError:
        pass
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        text = data.decode('oem' if WIN else 'latin-1', 'replace')
    if len(text) > MAX_OUT:
        text = '(...)\n' + text[-MAX_OUT:]
    return code, text + note


FILE_TOOLS = {'list_files': list_files, 'read_file': read_file, 'search_files': search_files,
              'write_file': write_file}


def use(read, write, name, args, stop=None, off=()):
    """(ok, what came back) of one file tool or a command. off: the paths agents never read."""
    try:
        if name in FILE_TOOLS:
            return FILE_TOOLS[name](read, write, args, limits.Limits(off))
        if name == 'run_command':
            code, out = run_command(write, str(args.get('command') or ''), 120, stop)
            return code == 0, f'(exit code {code})\n{out}'.strip()
        return False, f'There is no tool {name} here.'
    except PermissionError as e:
        return False, f'Refused: {e}'
    except Exception as e:  # noqa: BLE001
        return False, f'{type(e).__name__}: {e}'
