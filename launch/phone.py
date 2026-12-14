"""The phone's files, for the agents: a queue the phone answers while PocketGod is open on it (docs/phone-files.md).

An agent asks (PocketGod's own agent directly; an agent in the fence through its phone-files tools, fenced.py mcp,
which ask the door at /phone-tools/call with the key PocketGod gave it); the request waits here; the app, while it is
open, asks the door for the next one (/phone/next, waiting up to 25 s), does it on the phone and answers
(/phone/answer). The phone itself keeps the rules: it reads only the folders the user let it, and writes only in
Downloads. Standard library only.
"""

import threading
import time

TOOLS = ('phone_list_files', 'phone_read_file', 'phone_write_file')
SEEN_FOR = 45                     # seconds after the app last asked for work that it counts as open


class Phone:
    def __init__(self):
        self.cond = threading.Condition()
        self.pending = []             # requests not yet taken by the phone
        self.waiting = {}             # id -> {'done': Event, 'answer': (ok, text)}
        self.count = 0
        self.seen = 0.0               # when the app last asked for work

    def open_now(self):
        return time.time() - self.seen < SEEN_FOR

    def call(self, tool, args, timeout=90, stop=None):
        """(ok, text): one request, answered by the phone, or why not."""
        if tool not in TOOLS:
            return False, f'There is no phone tool {tool}.'
        if not self.open_now():
            return False, ("PocketGod isn't open on the user's phone right now, so its files can't be reached. Say so, "
                           'and go on without them.')
        with self.cond:
            self.count += 1
            ident = f'p{self.count}'
            done = threading.Event()
            self.waiting[ident] = {'done': done, 'answer': None}
            self.pending.append({'id': ident, 'tool': tool, 'args': args or {}, 'at': time.time()})
            self.cond.notify_all()
        end = time.time() + timeout
        while not done.wait(0.25):
            if (stop is not None and stop.is_set()) or time.time() > end:
                break
        with self.cond:
            self.pending = [r for r in self.pending if r['id'] != ident]
            w = self.waiting.pop(ident, None)
        if w and w['answer'] is not None:
            return w['answer']
        if stop is not None and stop.is_set():
            return False, 'Stopped.'
        return False, f"The phone didn't answer within {timeout} s."

    def next(self, timeout=25):
        """The oldest request not yet taken, or None after timeout seconds; the app asking counts as it being open."""
        end = time.time() + timeout
        with self.cond:
            self.seen = time.time()
            while not self.pending:
                left = end - time.time()
                if left <= 0:
                    return None
                self.cond.wait(min(left, 5))
                self.seen = time.time()
            return self.pending.pop(0)

    def answer(self, ident, ok, text):
        with self.cond:
            w = self.waiting.get(ident)
            if not w:
                return False
            w['answer'] = (bool(ok), str(text or ''))
            w['done'].set()
            return True
