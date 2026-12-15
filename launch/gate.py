"""PocketGod's own model gate: one model at a time on this computer, started only through it (setup.py writes a
launcher for each model, model_<name>.cmd, that runs it). What a launcher of yours with a gate of its own does, for a
computer that has none.

    python gate.py <model's settings>.json

    {"name": "My model", "model": "C:/models/my-model.gguf", "engine": "C:/.../llama-server.exe",
     "port": 8090, "server_port": 8091, "context": 16384, "args": ["--flash-attn", "on"], "log": "C:/.../my-model.log"}

  - It starts the engine (a model server that speaks OpenAI's API, as llama.cpp's llama-server does) on server_port,
    on 127.0.0.1 alone, and passes everything sent to port on to it, answers as they come (streamed).
  - GET /gate/status: {"model": "starting" | "ready" | "failed" | "stopping", "answering": n, "waiting": n,
    "port": server_port, "name", "why"}: what PocketGod's settings read (models.status, models.state, models.busy).
  - A message sent while the model is still loading waits for it (up to ten minutes): "waiting" counts those.
  - When the engine ends on its own, the model is "failed", and why is the end of its log. The gate stays, so the
    phone can show it; closing the window ends both (on Windows the engine is in a job that ends with the gate).

Python's standard library only.
"""

import http.client
import http.server
import json
import os
import socket
import subprocess
import sys
import threading
import time

WIN = os.name == 'nt'
HOP = {'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailers',
       'transfer-encoding', 'upgrade', 'content-length', 'host'}
WAIT = 600                                      # (how long a message waits for the model to load, at most)


def free(port):
    try:
        with socket.create_connection(('127.0.0.1', int(port)), timeout=0.5):
            return False
    except OSError:
        return True


def say(text):
    print(time.strftime('%H:%M ') + text, flush=True)


def job_that_ends_with_me(pid):
    """Windows: the engine put in a job that is ended when this process ends (its window closed, or killed)."""
    if not WIN:
        return
    import ctypes
    from ctypes import wintypes
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    k32.CreateJobObjectW.restype = wintypes.HANDLE
    k32.OpenProcess.restype = wintypes.HANDLE

    class BASIC(ctypes.Structure):
        _fields_ = [('PerProcessUserTimeLimit', ctypes.c_int64), ('PerJobUserTimeLimit', ctypes.c_int64),
                    ('LimitFlags', wintypes.DWORD), ('MinimumWorkingSetSize', ctypes.c_size_t),
                    ('MaximumWorkingSetSize', ctypes.c_size_t), ('ActiveProcessLimit', wintypes.DWORD),
                    ('Affinity', ctypes.c_size_t), ('PriorityClass', wintypes.DWORD),
                    ('SchedulingClass', wintypes.DWORD)]

    class IO(ctypes.Structure):
        _fields_ = [(n, ctypes.c_uint64) for n in ('r', 'w', 'o', 'rb', 'wb', 'ob')]

    class EXTENDED(ctypes.Structure):
        _fields_ = [('BasicLimitInformation', BASIC), ('IoInfo', IO), ('ProcessMemoryLimit', ctypes.c_size_t),
                    ('JobMemoryLimit', ctypes.c_size_t), ('PeakProcessMemoryUsed', ctypes.c_size_t),
                    ('PeakJobMemoryUsed', ctypes.c_size_t)]

    job = k32.CreateJobObjectW(None, None)
    info = EXTENDED()
    info.BasicLimitInformation.LimitFlags = 0x2000                 # (JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE)
    k32.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info))
    proc = k32.OpenProcess(0x0101, False, pid)                     # (PROCESS_SET_QUOTA | PROCESS_TERMINATE)
    if proc:
        k32.AssignProcessToJobObject(job, proc)
        k32.CloseHandle(proc)
    return job                                                     # (kept open: closed by Windows when the gate ends)


class Gate:
    def __init__(self, cfg):
        self.cfg = cfg
        self.name = cfg.get('name') or os.path.splitext(os.path.basename(cfg['model']))[0]
        self.port = int(cfg.get('port') or 8090)
        self.server_port = int(cfg.get('server_port') or self.port + 1)
        self.log = cfg.get('log') or os.path.join(os.path.dirname(os.path.abspath(cfg['model'])), 'gate.log')
        self.state, self.why = 'starting', ''
        self.answering = self.waiting = 0
        self.lock = threading.Lock()
        self.ready = threading.Event()
        self.proc = None
        self.job = None

    def status(self):
        with self.lock:
            return {'model': self.state, 'answering': self.answering, 'waiting': self.waiting,
                    'port': self.server_port, 'name': self.name, 'why': self.why}

    def tail(self, n=6):
        try:
            with open(self.log, 'rb') as f:
                f.seek(max(0, os.path.getsize(self.log) - 6000))
                lines = f.read().decode('utf-8', 'replace').splitlines()
            return ' | '.join(x.strip() for x in lines[-n:] if x.strip())
        except OSError:
            return ''

    def start(self):
        if not free(self.server_port):
            for p in range(self.server_port + 1, self.server_port + 40):
                if free(p) and p != self.port:
                    say(f'Port {self.server_port} is taken: the model\'s server takes {p} instead.')
                    self.server_port = p
                    break
        argv = [self.cfg['engine'], '-m', self.cfg['model'], '--host', '127.0.0.1', '--port', str(self.server_port),
                '-c', str(int(self.cfg.get('context') or 16384)), '-ngl', '999', '--jinja']
        argv += [str(a) for a in self.cfg.get('args') or []]
        os.makedirs(os.path.dirname(os.path.abspath(self.log)), exist_ok=True)
        if os.path.isfile(self.log) and os.path.getsize(self.log) > 4_000_000:
            os.replace(self.log, self.log + '.old')
        logf = open(self.log, 'ab')
        logf.write(f'\n---- {time.strftime("%Y-%m-%d %H:%M:%S")} {" ".join(argv)}\n'.encode('utf-8'))
        logf.flush()
        say(f'Starting {self.name} (its log: {self.log}).')
        try:
            self.proc = subprocess.Popen(argv, stdout=logf, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                         cwd=os.path.dirname(os.path.abspath(self.cfg['engine'])))
        except OSError as e:
            self.fail(f'its server would not start ({e})')
            return
        self.job = job_that_ends_with_me(self.proc.pid)
        threading.Thread(target=self.watch, daemon=True).start()

    def fail(self, why):
        with self.lock:
            self.state, self.why = 'failed', why
        self.ready.set()
        say(f'{self.name} failed: {why}')

    def watch(self):
        t0 = time.time()
        while self.proc.poll() is None:
            if not self.ready.is_set():
                try:
                    c = http.client.HTTPConnection('127.0.0.1', self.server_port, timeout=2)
                    c.request('GET', '/health')
                    ok = c.getresponse().status == 200
                    c.close()
                except (OSError, http.client.HTTPException):
                    ok = False
                if ok:
                    with self.lock:
                        self.state = 'ready'
                    self.ready.set()
                    say(f'{self.name} is ready ({time.time() - t0:.0f} s). Messages to port {self.port} reach it.')
            time.sleep(0.5)
        if self.state != 'stopping':
            self.fail(f'its server ended (code {self.proc.returncode}): {self.tail() or "its log says nothing"}')

    def stop(self):
        with self.lock:
            self.state = 'stopping'
        if self.proc and self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(15)
            except subprocess.TimeoutExpired:
                self.proc.kill()


def handler(gate):
    class Door(http.server.BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, *a):
            pass

        def send_json(self, code, obj):
            body = json.dumps(obj).encode('utf-8')
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path.split('?')[0] == '/gate/status':
                return self.send_json(200, gate.status())
            self.relay()

        def do_POST(self):
            self.relay()

        def do_OPTIONS(self):
            self.relay()

        def relay(self):
            n = int(self.headers.get('Content-Length') or 0)
            body = self.rfile.read(n) if n else b''
            if not gate.ready.is_set():
                with gate.lock:
                    gate.waiting += 1
                try:
                    gate.ready.wait(WAIT)
                finally:
                    with gate.lock:
                        gate.waiting -= 1
            if gate.state != 'ready':
                return self.send_json(503, {'error': {'type': 'model_' + gate.state, 'message':
                                                      f'{gate.name} is {gate.state}' + (f': {gate.why}' if gate.why else '.')}})
            talk = self.path.split('?')[0].endswith(('/chat/completions', '/completions'))
            if talk:
                with gate.lock:
                    gate.answering += 1
            try:
                c = http.client.HTTPConnection('127.0.0.1', gate.server_port, timeout=900)
                headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP}
                c.request(self.command, self.path, body=body or None, headers=headers)
                r = c.getresponse()
                self.send_response(r.status)
                for k, v in r.getheaders():
                    if k.lower() not in HOP:
                        self.send_header(k, v)
                length = r.getheader('Content-Length')
                if length is not None and r.getheader('Transfer-Encoding') is None:
                    data = r.read()
                    self.send_header('Content-Length', str(len(data)))
                    self.end_headers()
                    self.wfile.write(data)
                else:                                          # (streamed: passed on a piece at a time, as it comes)
                    self.send_header('Transfer-Encoding', 'chunked')
                    self.end_headers()
                    while True:
                        piece = r.read1(65536) if hasattr(r, 'read1') else r.read(4096)
                        if not piece:
                            break
                        self.wfile.write(b'%x\r\n%s\r\n' % (len(piece), piece))
                        self.wfile.flush()
                    self.wfile.write(b'0\r\n\r\n')
                c.close()
            except (OSError, http.client.HTTPException) as e:
                try:
                    self.send_json(502, {'error': {'type': 'model_unreachable', 'message': f'{gate.name}: {e}'}})
                except OSError:
                    pass
            finally:
                if talk:
                    with gate.lock:
                        gate.answering -= 1
    return Door


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    try:
        cfg = json.load(open(sys.argv[1], encoding='utf-8-sig'))
    except (OSError, ValueError) as e:
        print(f'The model\'s settings could not be read: {sys.argv[1]} ({e})')
        return 1
    for k in ('model', 'engine'):
        if not os.path.isfile(str(cfg.get(k) or '')):
            print(f'The model\'s settings name a {k} that isn\'t there: {cfg.get(k)!r} ({sys.argv[1]}). Run PocketGod\'s '
                  'setup again (setup.cmd): it finds or fetches it.')
            return 1
    gate = Gate(cfg)
    if not free(gate.port):
        print(f'Port {gate.port} is taken: another model (or its gate) is running. Close its window first.')
        return 1
    server = http.server.ThreadingHTTPServer(('127.0.0.1', gate.port), handler(gate))
    server.daemon_threads = True
    gate.start()
    say(f'The gate for {gate.name}: http://127.0.0.1:{gate.port} (its status: /gate/status). Close this window to '
        'stop the model.')
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        gate.stop()
    return 0


if __name__ == '__main__':
    sys.exit(main())
