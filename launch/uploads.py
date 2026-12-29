"""Files the phone sends with a message (0.0.17): any kind, any size, any number. Each goes into the work folder's
attachments folder (attachments\\<yyyy-mm-dd>\\<its name>), where agents in the fence can open it. A file comes in
pieces (4 MB from the phone), each written as it arrives. When the connection drops, the phone asks how much
arrived and goes on from there.

  POST   /files              {name, size, type}  ->  201 {id, have: 0}  (507 no_room: the disk lacks room for it)
  PUT    /files/<id>?at=<n>  its bytes from n    ->  200 {have, done, path, name}  (409 {have}: it isn't at n)
  GET    /files/<id>                             ->  200 {have, size, done, path, name}
  DELETE /files/<id>                             ->  200 {gone: true}  (an unfinished file's part is thrown away)

Until it is whole, a file is "<its name>.<id>.part" in that folder. Once whole, it takes its own name ("name (2).ext"
and so on when that is taken). A part is written where its bytes go, so a piece sent again after a drop can only
write the same bytes again. Parts left behind for more than two days are thrown away when the door starts. Python's
standard library only.
"""

import json
import os
import re
import secrets
import shutil
import threading
import time
import urllib.parse

ROOM = 256 * 1024 * 1024          # (left free on the disk beside a file)
PIECE = 1 << 20                   # (read from the phone and written this much at a time)
MAX_PUT = 64 * 1024 * 1024        # (one request's bytes at most: the phone sends 4 MB)
WAIT = 60                         # (seconds a piece may stall before the door gives up on it)
STALE = 2 * 86400
BAD = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
RESERVED = {'con', 'prn', 'aux', 'nul', 'conin$', 'conout$'} | {f'{d}{i}' for d in ('com', 'lpt') for i in range(1, 10)}


def clean_name(name):
    """A name Windows takes as it is: the last part only, without the characters it forbids, never a device's."""
    base = os.path.basename(str(name or '').replace('\\', '/')).strip()
    base = BAD.sub('_', base).strip(' .')
    stem, ext = os.path.splitext(base or 'file')
    if len(ext) > 16:
        stem, ext = stem + ext, ''
    if stem.lower() in RESERVED:
        stem = '_' + stem
    return (stem[:120].rstrip(' .') or 'file') + ext


def free_name(folder, name):
    stem, ext = os.path.splitext(name)
    n, cand = 1, name
    while os.path.exists(os.path.join(folder, cand)):
        n += 1
        cand = f'{stem} ({n}){ext}'
    return cand


def size_text(n):
    if n < 1000:
        return f'{n} bytes'
    if n < 1e6:
        return f'{round(n / 1e3)} kB'
    if n < 1e9:
        return f'{n / 1e6:.1f} MB' if n < 1e7 else f'{round(n / 1e6)} MB'
    return f'{n / 1e9:.1f} GB'


class Uploads:
    """The files on their way from the phone, by id (in memory: after a restart the phone starts a file again)."""

    def __init__(self, root_of, say=print):
        self.root_of = root_of            # () -> the work folder (fence.write, else the own agent's write folder)
        self.say = say
        self.items = {}
        self.lock = threading.Lock()

    def folder(self):
        return os.path.join(self.root_of(), 'attachments', time.strftime('%Y-%m-%d'))

    def tidy(self):
        """Parts more than two days old, from files never finished: thrown away (they were never anyone's file)."""
        top = os.path.join(self.root_of(), 'attachments')
        gone = 0
        try:
            days = os.listdir(top)
        except OSError:
            return 0
        for d in days:
            try:
                names = os.listdir(os.path.join(top, d))
            except OSError:
                continue
            for n in names:
                p = os.path.join(top, d, n)
                if n.endswith('.part') and time.time() - os.path.getmtime(p) > STALE:
                    try:
                        os.remove(p)
                        gone += 1
                    except OSError:
                        pass
        return gone

    # ---- one file

    def have(self, it):
        try:
            return os.path.getsize(it['part'])
        except OSError:
            return 0

    def finish(self, it):
        """The part, once whole, takes its own name. False while another hand on it keeps it open (it is tried again
        at the next question)."""
        with self.lock:
            if it['done']:
                return True
            name = free_name(it['folder'], it['name'])
            try:
                os.replace(it['part'], os.path.join(it['folder'], name))
            except OSError:
                return False
            it.update(done=True, path=os.path.join(it['folder'], name), name=name)
        self.say(f'From the phone: {name} ({size_text(it["size"])}), in {it["folder"]}.')
        return True

    def view(self, it):
        have = it['size'] if it['done'] else self.have(it)
        if not it['done'] and have >= it['size']:
            self.finish(it)
            have = it['size'] if it['done'] else have
        return {'id': it['id'], 'have': have, 'size': it['size'], 'done': it['done'], 'name': it['name'],
                'path': it['path'] if it['done'] else ''}

    # ---- the door's part

    def serve(self, h, method, path, query):
        m = re.match(r'^/files(?:/([0-9a-f]{16}))?$', path)
        if not m:
            return h.send_json(404, {'error': {'type': 'not_found', 'message': f'PocketGod has no {method} {path}.'}})
        ident = m.group(1)
        if not ident:
            if method != 'POST':
                return h.send_json(405, {'error': {'type': 'method', 'message': 'Send a file with POST /files.'}})
            return self.start(h)
        it = self.items.get(ident)
        if not it:
            h.close_connection = True       # (its bytes, if any, are not read)
            return h.send_json(404, {'error': {'type': 'not_found', 'message': 'No such file on its way (PocketGod '
                                               'restarted since?): send it again.'}})
        if method == 'GET':
            return h.send_json(200, self.view(it))
        if method == 'DELETE':
            if not it['done']:
                try:
                    os.remove(it['part'])
                except OSError:
                    pass
            self.items.pop(ident, None)
            return h.send_json(200, {'gone': True})
        if method == 'PUT':
            return self.put(h, it, query)
        return h.send_json(405, {'error': {'type': 'method', 'message': f'{method} does nothing to a file.'}})

    def start(self, h):
        try:
            ask = json.loads(h.read_body() or b'{}')
        except ValueError:
            ask = {}
        try:
            size = int(ask.get('size'))
        except (TypeError, ValueError):
            size = -1
        if size < 0:
            return h.send_json(400, {'error': {'type': 'bad', 'message': 'A file needs its size.'}})
        name = clean_name(ask.get('name'))
        folder = self.folder()
        try:
            os.makedirs(folder, exist_ok=True)
            free = shutil.disk_usage(folder).free
        except OSError as e:
            return h.send_json(500, {'error': {'type': 'no_folder', 'message': f"PocketGod couldn't make its "
                                               f"attachments folder on the computer ({e})."}})
        if size + ROOM > free:
            return h.send_json(507, {'error': {'type': 'no_room', 'message': f"The computer hasn't room for {name} "
                                               f'({size_text(size)}; {size_text(max(free - ROOM, 0))} free).'}})
        ident = secrets.token_hex(8)
        part = os.path.join(folder, f'{name}.{ident}.part')
        try:
            open(part, 'wb').close()
        except OSError as e:
            return h.send_json(500, {'error': {'type': 'no_folder', 'message': f"PocketGod couldn't write in its "
                                               f"attachments folder on the computer ({e})."}})
        it = {'id': ident, 'name': name, 'size': size, 'type': str(ask.get('type') or '')[:100], 'folder': folder,
              'part': part, 'done': False, 'path': '', 'made': time.time()}
        self.items[ident] = it
        if size == 0:
            self.finish(it)
        return h.send_json(201, self.view(it))

    def put(self, h, it, query):
        q = urllib.parse.parse_qs(query)
        try:
            at = int((q.get('at') or ['-1'])[0])
        except ValueError:
            at = -1
        n = h.headers.get('Content-Length')
        chunked = 'chunked' in (h.headers.get('Transfer-Encoding') or '').lower()
        if it['done']:
            h.close_connection = True
            return h.send_json(200, self.view(it))
        have = self.have(it)
        if at != have:
            h.close_connection = True
            return h.send_json(409, {'error': {'type': 'not_there', 'message': f'It has {have} bytes, not {at}.'},
                                     'have': have})
        if n is None and not chunked:
            h.close_connection = True
            return h.send_json(411, {'error': {'type': 'length', 'message': 'A piece needs its length.'}})
        want = int(n) if n is not None else MAX_PUT
        if want > MAX_PUT or (n is not None and at + want > it['size']):
            h.close_connection = True
            return h.send_json(413, {'error': {'type': 'too_big', 'message': 'That piece is more than the file.'}})
        try:
            h.connection.settimeout(WAIT)
        except OSError:
            pass
        wrote = 0
        try:
            with open(it['part'], 'r+b') as f:
                f.seek(at)
                for piece in (self.pieces_chunked(h) if chunked and n is None else self.pieces(h, want)):
                    if at + wrote + len(piece) > it['size']:
                        piece = piece[:max(it['size'] - at - wrote, 0)]
                    f.write(piece)
                    wrote += len(piece)
                    if at + wrote >= it['size']:
                        break
        except OSError:
            h.close_connection = True                  # (the phone went: what arrived is kept, it goes on from there)
            return None
        h.body_done = n is not None and wrote == want  # (0.0.41: all of its length read keeps the connection; else
        return h.send_json(200, self.view(it))        # its answer closes it, serve.py's end_headers)

    @staticmethod
    def pieces(h, n):
        while n > 0:
            piece = h.rfile.read(min(PIECE, n))
            if not piece:
                raise ConnectionError('the piece ended early')
            n -= len(piece)
            yield piece

    @staticmethod
    def pieces_chunked(h):
        while True:
            line = h.rfile.readline(100)
            size = int(line.split(b';')[0].strip() or b'0', 16)
            if size == 0:
                h.rfile.readline(100)
                return
            left = size
            while left > 0:
                piece = h.rfile.read(min(PIECE, left))
                if not piece:
                    raise ConnectionError('the piece ended early')
                left -= len(piece)
                yield piece
            h.rfile.readline(100)
