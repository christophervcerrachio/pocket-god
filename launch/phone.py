"""The phone, for the agents: a queue the phone answers while PocketGod is open on it (docs/phone-files.md, and
docs/phone-shell.md for its shell).

Agents ask (PocketGod's own agent directly; one in the fence through its phone tools, fenced.py mcp, which ask the
door at /phone-tools/call with the key PocketGod gave that agent alone, so the door knows who asks); the request waits
here, with who asks and what that agent may do on the phone (ITEMS, 0.0.25: each Off, Ask or On for each agent, set
on the phone in Settings > Agents, agents.py: Off is refused here, before the phone hears of it); the app, while it is
open, asks the door for the next one (/phone/next, waiting up to 25 s), does it on the phone (asking the user there
first when it is Ask) and answers (/phone/answer). The phone itself keeps the rules: it reads only PocketGod's own
folder there, writes only in Downloads, and its shell (phone_shell) works on those alone. A file of any kind
(phone_send_file, 0.0.24: an app's .ipa, a picture) goes in parts, each its bytes in base64, put together on the
phone. Standard library only.
"""

import base64
import os
import threading
import time

TOOLS = ('phone_list_files', 'phone_read_file', 'phone_write_file', 'phone_send_file', 'phone_shell', 'phone_location',
         'phone_sensors', 'phone_network', 'phone_bluetooth', 'phone_nfc', 'phone_fetch', 'phone_photo', 'phone_record',
         'phone_notify', 'phone_open', 'phone_crashes')
LEVELS = ('off', 'ask', 'on')
# What agents may use on the phone (0.0.25), each Off, Ask (the phone asks the user each time) or On, for each agent:
# its name on the phone, its default, and the levels it can be (a photo is always taken by the user: Off or Ask).
ITEMS = {
    'files': ('Files', 'on', LEVELS),
    'terminal': ('Terminal', 'on', LEVELS),
    'location': ('Location', 'ask', LEVELS),
    'sensors': ('Sensors and battery', 'on', LEVELS),
    'network': ('Network and Wi-Fi', 'ask', LEVELS),
    'bluetooth': ('Bluetooth', 'ask', LEVELS),
    'nfc': ('NFC tags', 'ask', LEVELS),
    'web': ('Web requests', 'ask', LEVELS),
    'camera': ('Camera', 'ask', ('off', 'ask')),
    'microphone': ('Microphone', 'ask', LEVELS),
    'notifications': ('Notifications', 'on', LEVELS),
    'open': ('Opening links and files', 'ask', LEVELS),
    'crashes': ('Crash reports', 'ask', LEVELS),
}
TOOL_ITEM = {'phone_list_files': 'files', 'phone_read_file': 'files', 'phone_write_file': 'files',
             'phone_send_file': 'files', 'phone_shell': 'terminal', 'phone_location': 'location',
             'phone_sensors': 'sensors', 'phone_network': 'network', 'phone_bluetooth': 'bluetooth', 'phone_nfc': 'nfc',
             'phone_fetch': 'web', 'phone_photo': 'camera', 'phone_record': 'microphone',
             'phone_notify': 'notifications', 'phone_open': 'open', 'phone_crashes': 'crashes'}
# How long a request may wait for the phone's answer (seconds); one the phone asks the user about first, ASK_WAIT more
# (the phone waits 60 s for an answer there).
WAITS = {'phone_shell': 150, 'phone_location': 60, 'phone_sensors': 30, 'phone_network': 40, 'phone_bluetooth': 70,
         'phone_nfc': 100, 'phone_fetch': 150, 'phone_photo': 300,
         'phone_record': 300, 'phone_notify': 30, 'phone_open': 60, 'phone_crashes': 40}
ASK_WAIT = 90
# The tools 0.0.25 and 0.0.26 add, as agents are told of them (harness.py and fenced.py list them so): what each does,
# and its arguments ('?': may be left out).
TOOL_INFO = {
    'phone_shell': (
        "Run a command line in the shell built into PocketGod on the user's phone (the phone, not the computer), "
        "which speaks bash's language: pipes, redirects, && || ;, functions, arrays, case, [[ ]], for ((...)), "
        '$((...)), here-strings, <(...), jobs (&, wait), traps, set -euo pipefail. 153 commands (help lists them): '
        'ls, cd, cat, grep, sed, awk, find, sort, cut, tr, jq, bc, unzip, tar, sha256sum, base64, curl, dig and the '
        "rest, and the phone's own: location, sensors, battery, network, ifconfig, wifi, bluetooth, nfc, crashes, notify "
        "(each asks as its tool does). Its folders: /Downloads, the one place it writes, and /PocketGod, "
        "PocketGod's own folder there (read only). It starts in /Downloads and keeps its folder from one call to the "
        'next (its variables and functions too, while PocketGod stays open). rm moves things to PocketGod\'s Trash '
        'there; curl and dig ask as phone_fetch does, open as phone_open does.', {'command': 'string'}),
    'phone_location': (
        "Where the user's phone is now: latitude, longitude, how close that is, altitude, speed and heading, from its "
        'GPS and networks. The phone may ask the user first.', {}),
    'phone_sensors': (
        "The user's phone's sensors now: how it is held and moving (tilt, turning, acceleration), its compass heading, "
        'air pressure and relative altitude (barometer), steps since midnight, battery level and charging, light and '
        'proximity, its free storage and memory (the phone\'s, and what PocketGod may still use), how warm it runs, and '
        'which phone it is. The same on an iPhone and on Android.', {}),
    'phone_network': (
        "The user's phone's network now: each connection it has (Wi-Fi, mobile data, a VPN such as Tailscale) with its "
        'addresses; the connection in use (its kind, metered or not, its DNS servers); the Wi-Fi it is on (name, the '
        'access point, signal, frequency); its mobile network (operator, kind: LTE, 5G...); and the Wi-Fi networks '
        'around it (name, access point, signal, frequency, security). The same on an iPhone and on Android. The phone '
        'may ask the user first.', {}),
    'phone_bluetooth': (
        "The Bluetooth Low Energy devices around the user's phone: each one's name, identifier, signal strength (RSSI), "
        "the services it offers and its maker's data, as heard over seconds (1 to 30; 8 when left out). The phone may "
        'ask the user first.', {'seconds': 'integer?'}),
    'phone_nfc': (
        "Read an NFC tag with the user's phone: the phone shows why (one line: an iPhone in its own sheet, Android in a "
        'note) and the user holds a tag to it within a minute; its records (text, links, data) come back. The same on an '
        'iPhone and on Android.', {'why': 'string?'}),
    'phone_fetch': (
        "A web request made from the user's phone (its own Wi-Fi or mobile data, so it reaches the phone's local "
        'network too): url (http or https); method (GET when left out); headers (an object); body (text); save: '
        "'Downloads/<name>' to keep what comes back on the phone (any kind, up to 100 MB) instead of reading it. Text "
        'comes back here (100 KB at most). The phone may ask the user first.',
        {'url': 'string', 'method': 'string?', 'headers': 'object?', 'body': 'string?', 'save': 'string?'}),
    'phone_photo': (
        "Ask the user for a photo from their phone's camera: the phone shows its camera with why (one line: what it "
        'is for); the user takes it, or says no. It comes to this computer, and the answer says where.',
        {'why': 'string'}),
    'phone_record': (
        "Record sound with the user's phone's microphone: seconds (1 to 120; 10 when left out); why (one line, shown "
        'to the user). It comes to this computer, and the answer says where. The phone may ask the user first.',
        {'seconds': 'integer?', 'why': 'string'}),
    'phone_notify': (
        "Show the user a notification on their phone: title, text; after: seconds from now (0 or left out: now; up to "
        '7 days), a reminder for later, shown even with PocketGod closed by then.',
        {'title': 'string', 'text': 'string', 'after': 'integer?'}),
    'phone_open': (
        "Open something on the user's phone: path, a file in PocketGod's folder there ('Downloads/<name>'), for which "
        'the phone shows its share list and the user picks the app to open it in (to hand over an app to install, '
        'send its .ipa or .apk with phone_send_file, then open it this way); or url, a link (https, mailto, tel, '
        'maps...) opened in the app the phone has for it. The phone may ask the user first.',
        {'path': 'string?', 'url': 'string?'}),
    'phone_crashes': (
        "Read the crash reports the user's phone keeps (an app that won't open, say: one you made). With no name: each "
        'report, newest first (its name, the app, when, its size); app: only those whose name holds it. name: one '
        "report's text (200 KB at most). Read only. An iPhone reads them through PocketGod's TrollStore entitlement; "
        'Android once a computer has granted PocketGod READ_LOGS over USB (the answer says how when it is missing). '
        'The phone may ask the user first.',
        {'name': 'string?', 'app': 'string?'}),
}
SEEN_FOR = 45                     # seconds after the app last asked for work that it counts as open
SEND_MOST = 100 * 1024 * 1024     # the biggest file sent to the phone (bytes)
SEND_PART = 2 * 1024 * 1024       # the bytes of one part (about 2.7 MB as base64)


def phone_path(given, src):
    """Where on the phone a file sent from src goes: 'Downloads/<name>', its own name when none is given; or None when
    it names another place (the phone writes only in Downloads)."""
    p = str(given or '').strip().replace('\\', '/').lstrip('/')
    if not p:
        return 'Downloads/' + os.path.basename(src)
    if p.split('/')[0] == 'Downloads':
        return p if p != 'Downloads' else 'Downloads/' + os.path.basename(src)
    return None if '/' in p else 'Downloads/' + p


def send(call, src, given, stop=None):
    """(ok, text): the file at src (already let in by the caller's rules) to the phone's Downloads, in parts, through
    call(tool, args) (Phone.call, or the door, for agents in the fence)."""
    if not os.path.isfile(src):
        return False, f'No such file: {src}'
    size = os.path.getsize(src)
    if size > SEND_MOST:
        return False, f'Too big to send to the phone: {size} bytes ({SEND_MOST // (1024 * 1024)} MB at most).'
    path = phone_path(given, src)
    if not path:
        return False, 'Refused: agents may write only in Downloads on the phone (path: Downloads/<name>).'
    parts = max(1, -(-size // SEND_PART))
    text = ''
    with open(src, 'rb') as f:
        for i in range(parts):
            if stop is not None and stop.is_set():
                return False, 'Stopped.'
            data = base64.b64encode(f.read(SEND_PART)).decode('ascii')
            ok, text = call('phone_send_file', {'path': path, 'data': data, 'part': i, 'parts': parts, 'size': size})
            if not ok:
                return False, text if parts == 1 else f'Part {i + 1} of {parts}: {text}'
    return True, text


def levels_of(chosen):
    """What one agent may do on the phone, every item there: its choice where it is one that item takes, else the
    default."""
    chosen = chosen if isinstance(chosen, dict) else {}
    return {k: chosen.get(k) if chosen.get(k) in ways else default for k, (_, default, ways) in ITEMS.items()}


def wait_for(tool, level='on'):
    """The seconds a request waits for the phone (ASK_WAIT more when the user is asked first)."""
    return WAITS.get(tool, 90) + (ASK_WAIT if level == 'ask' else 0)


def off_text(name, item):
    return (f"{name or 'This agent'} may not use the phone's {ITEMS[item][0].lower()}: it is off for it on the phone "
            f"(PocketGod's Settings > Agents > {name or 'this agent'} > On this phone). Say so, and go on without it.")


class Phone:
    def __init__(self):
        self.cond = threading.Condition()
        self.pending = []             # requests not yet taken by the phone
        self.waiting = {}             # id -> {'done': Event, 'answer': (ok, text)}
        self.count = 0
        self.seen = 0.0               # when the app last asked for work

    def open_now(self):
        return time.time() - self.seen < SEEN_FOR

    def call(self, tool, args, timeout=None, stop=None, who=None, levels=None):
        """(ok, text): one request, answered by the phone, or why not. who: {'id', 'name'} of whichever agent asks;
        levels: what it may do on the phone (levels_of: the defaults when not given). Off is refused here."""
        if tool not in TOOLS:
            return False, f'There is no phone tool {tool}.'
        who = who if isinstance(who, dict) else {}
        levels = levels_of(levels)
        level = levels[TOOL_ITEM[tool]]
        if level == 'off':
            return False, off_text(who.get('name'), TOOL_ITEM[tool])
        if not self.open_now():
            return False, ("PocketGod isn't open on the user's phone right now, so the phone can't be reached. Say so, "
                           'and go on without it.')
        timeout = timeout or wait_for(tool, level)
        with self.cond:
            self.count += 1
            ident = f'p{self.count}'
            done = threading.Event()
            self.waiting[ident] = {'done': done, 'answer': None}
            self.pending.append({'id': ident, 'tool': tool, 'args': args or {}, 'at': time.time(),
                                 'agent': str(who.get('name') or ''), 'agent_id': str(who.get('id') or ''),
                                 'level': level, 'levels': levels})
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
