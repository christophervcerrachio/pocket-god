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
phone. Since 0.0.30 agents also write in the phone's Apps (the apps PocketGod houses, docs/apps.md: Apps/<id>/, one
folder an app), under the Apps item, and work with those apps (phone_apps, phone_app, phone_app_look, phone_app_do,
phone_app_logs); phone_app_install, done here, sends a folder on the computer to the phone as one app. Standard library
only.
"""

import base64
import json
import os
import re
import threading
import time

TOOLS = ('phone_list_files', 'phone_read_file', 'phone_write_file', 'phone_send_file', 'phone_shell', 'phone_location',
         'phone_sensors', 'phone_network', 'phone_bluetooth', 'phone_traffic', 'phone_nfc', 'phone_fetch', 'phone_photo', 'phone_record',
         'phone_notify', 'phone_open', 'phone_crashes', 'phone_apps', 'phone_app', 'phone_app_look', 'phone_app_do',
         'phone_app_logs', 'phone_app_play')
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
    'traffic': ('Connections', 'ask', LEVELS),         # (0.0.36: which app on the phone talks to which server)
    'nfc': ('NFC tags', 'ask', LEVELS),
    'web': ('Web requests', 'ask', LEVELS),
    'camera': ('Camera', 'ask', ('off', 'ask')),
    'microphone': ('Microphone', 'ask', LEVELS),
    'notifications': ('Notifications', 'on', LEVELS),
    'open': ('Opening links and files', 'ask', LEVELS),
    'crashes': ('Crash reports', 'ask', LEVELS),
    'apps': ('Apps', 'on', LEVELS),                  # (0.0.30: the apps PocketGod houses, made and used by agents)
}
TOOL_ITEM = {'phone_list_files': 'files', 'phone_read_file': 'files', 'phone_write_file': 'files',
             'phone_send_file': 'files', 'phone_shell': 'terminal', 'phone_location': 'location',
             'phone_sensors': 'sensors', 'phone_network': 'network', 'phone_bluetooth': 'bluetooth', 'phone_traffic': 'traffic',
             'phone_nfc': 'nfc',
             'phone_fetch': 'web', 'phone_photo': 'camera', 'phone_record': 'microphone',
             'phone_notify': 'notifications', 'phone_open': 'open', 'phone_crashes': 'crashes', 'phone_apps': 'apps',
             'phone_app': 'apps', 'phone_app_look': 'apps', 'phone_app_do': 'apps', 'phone_app_logs': 'apps',
             'phone_app_play': 'apps'}
# How long a request may wait for the phone's answer (seconds); one the phone asks the user about first, ASK_WAIT more
# (the phone waits 60 s for an answer there).
WAITS = {'phone_shell': 150, 'phone_location': 60, 'phone_sensors': 30, 'phone_network': 40, 'phone_bluetooth': 70, 'phone_traffic': 80,
         'phone_nfc': 100, 'phone_fetch': 150, 'phone_photo': 300,
         'phone_record': 300, 'phone_notify': 30, 'phone_open': 60, 'phone_crashes': 40, 'phone_apps': 60,
         'phone_app': 120, 'phone_app_look': 120, 'phone_app_do': 120, 'phone_app_logs': 40,
         'phone_app_play': 200}
ASK_WAIT = 90
# The tools 0.0.25 and 0.0.26 add, as agents are told of them (harness.py and fenced.py list them so): what each does,
# and its arguments ('?': may be left out).
TOOL_INFO = {
    'phone_shell': (
        "Run a command line in the shell built into PocketGod on the user's phone (the phone, not the computer), "
        "which speaks bash's language: pipes, redirects, && || ;, functions, arrays, case, [[ ]], for ((...)), "
        '$((...)), here-strings, <(...), jobs (&, wait), traps, set -euo pipefail. 154 commands (help lists them): '
        'ls, cd, cat, grep, sed, awk, find, sort, cut, tr, jq, bc, unzip, tar, sha256sum, base64, curl, dig and the '
        "rest, and the phone's own: location, sensors, battery, network, ifconfig, wifi, bluetooth, traffic, nfc, crashes, notify "
        "(each asks as its tool does). Its folders: /Downloads and /Apps (the apps PocketGod houses), the two places it "
        "writes, and /PocketGod, PocketGod's own folder there (read only). It starts in /Downloads and keeps its folder from one call to the "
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
    'phone_traffic': (
        "Which apps on the user's phone talk to which servers, live (0.0.36). On an iPhone, each connection from iOS's "
        "own list: the app, the server's address and port, TCP or UDP, its state, bytes in and out, when it began; on "
        "Android, each name an app looks up (a VPN that stays on the phone, which Android asks the user once to allow, "
        'and which waits while another VPN such as Tailscale is on): the app, the name, the addresses it got, how '
        'often. The phone watches from the first ask until 10 minutes after the last. seconds: watch that long first '
        '(0 to 30; 0 when left out); app: only those whose name holds it. The phone may ask the user first.',
        {'seconds': 'integer?', 'app': 'string?'}),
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
    'phone_apps': (
        "The apps PocketGod houses on the user's phone (0.0.30): web apps, each a folder Apps/<id>/ there, run by "
        'PocketGod in a view of its own. Each one: its id, name, version, whether it is running or open on the screen, '
        "what it is, its actions, its last error. To make one, write its files into Apps/<id>/ (phone_write_file, "
        'phone_shell) or send a folder from the computer (phone_app_install): app.json ({"name", "version", "icon": an '
        'emoji or two letters, "color", "entry": "index.html", "about"}), index.html and the rest (HTML, CSS, '
        'JavaScript, pictures), all paths relative. In its pages window.pocketgod is there before its own scripts, with '
        'all PocketGod has (each use asked first unless the user lets that app): pocketgod.phone(tool, args) takes '
        'every phone tool you have, by its name (location, sensors, network, bluetooth, traffic, nfc, fetch, shell, photo, '
        'record, notify, open, crashes), its answer as data; pocketgod.fetch(url, {method, headers, body}) is a web '
        'request made by the phone; pocketgod.shell(command) runs PocketGod\'s shell; pocketgod.files.read / write / '
        'append / list / stat / mkdir / move / copy / remove (a path in its own folder, or /Downloads, /Apps/<id>/..., '
        '/PocketGod); pocketgod.apps.list / open / look / do / call(id, action, args) / logs, the other apps; '
        "pocketgod.ask(prompt, {system, messages, onText}) asks the user's model on the computer and gives back its "
        "answer's text; pocketgod.store.get(key) / set(key, value) keeps things (data/store.json); "
        'pocketgod.action(name, about, fn) lets agents and other apps do something in it (phone_app_do {call}); '
        'pocketgod.on("show" | "hide", fn); console lines and errors go to its logs (logs/). One page, fitted to a '
        "phone's screen (a viewport meta tag). Its fields' boxes are drawn by each phone's own browser (a list of "
        'several with two chosen reads "2 Items" on an iPhone, "2 selected" on Android): to read the same on both, it '
        'writes what is chosen in its own words (a line beside the field) or uses checkboxes for several.', {}),
    'phone_app': (
        "Do something with one of the apps PocketGod houses on the user's phone: id (its folder's name in Apps); "
        "action: open (shown on the phone's screen, in its own view), reload (started again from its files, after you "
        'change them), unload (stopped; its files, data and logs kept), remove (its folder to PocketGod\'s Trash, never '
        'deleted).', {'id': 'string', 'action': 'string'}),
    'phone_app_install': (
        "Put an app on the user's phone, in PocketGod, from a folder on this computer: from, the folder (it holds "
        'app.json, index.html and the rest); id, its name in Apps (a-z, 0-9 and -; left out: the folder\'s own name). '
        "Every file in it is sent (not those whose names start with a dot, nor node_modules; 500 files and 50 MB at "
        "most); what the app was made of before goes to PocketGod's Trash on the phone, what it kept (data/) and its "
        'logs (logs/) stay. A running app starts again from its new files. A plugin made on PocketGod\'s plugin kit (its '
        'kit/ folder, docs/plugin-kit.md) gets this PocketGod\'s own kit in kit/.', {'from': 'string', 'id': 'string?'}),
    'phone_app_play': (
        "Play a plugin on this computer, before it goes to the phone (0.0.41): it opens in a real browser at a phone's "
        "size, out of sight, with a stand-in for the phone, is played by touch, and comes back as pictures (each, and "
        'all on a sheet), with the faults measured (cut off, lying over one another, nothing drawn, nothing changed, '
        'errors) and what differs from that play\'s last run. phone_app_install refuses files that were not played, or '
        'whose plays had a fault. from: the folder with its app.json (in the work folder). play: "all" plays every play '
        'the plugin keeps; a name plays that one; a name with steps keeps them (plays/<name>.json) and plays them. '
        'steps, in order: {"look": "what should be on the screen"} takes a picture (24 at most; one after each thing to '
        'see); {"tap": t}; {"hold": t, "ms": 800}; {"press": t, "thumb": "left"} keeps a thumb down until {"release": '
        '"left"} or {"release": "all"}; {"drag": t, "to": {"dx": 100, "dy": 0}, "ms": 400}; {"type": "words", "into": '
        't}; {"turn": "right" | "left" | "upright"} turns the phone; {"wait": ms}; {"call": "action", "args": {}}; '
        '{"js": "..."}, either with "is": <value>, a fault when it gives anything else; {"reload": true} (closed and opened again, what it kept still there); {"explore": 12} presses '
        'every control it finds from there, by itself, a picture of what each opens. t: the words on it, a number from '
        'the last look, a CSS selector, or {"x", "y"} in points as the picture shows them. like: what it should be like '
        '("a chess clock"). size: iphone (left out), android or small. answers: what the phone would give, {"location": '
        '{...}}; without it the phone says no. excuse: {"a fault\'s words": "why it is meant so"}. A long play goes on by '
        'itself: ask for it with {"result": true}. 240 s and 80 steps at most in one.',
        {'from': 'string', 'play': 'string?', 'steps': 'array?', 'like': 'string?', 'size': 'string?',
         'answers': 'object?', 'excuse': 'object?', 'result': 'boolean?'}),
    'phone_app_look': (
        "What one of the apps PocketGod houses shows now (it is started, out of sight, when it isn't running): its "
        'title and size, then each thing on its screen as a line (headings, text, pictures), the ones that can be '
        'tapped or typed in numbered [1], [2]... for phone_app_do, with their state (a value typed, on or off); its '
        'actions. picture: true also sends a picture of it, as the phone shows it, to this computer (the answer '
        'says where), to look at.', {'id': 'string', 'picture': 'boolean?'}),
    'phone_app_do': (
        "Use one of the apps PocketGod houses, as a person would: actions, done in order (40 at most), each one of "
        '{"tap": 3} (a number from phone_app_look, or a CSS selector, or {"x", "y"}), {"type": "words", "into": 4} '
        '(replaces what is there; "add": true adds to it), {"key": "Enter"} (or Escape, Tab, ArrowDown...), '
        '{"choose": "Large", "into": 5} (a list), {"scroll": "down" | "up" | "top" | "bottom" | 7}, '
        '{"wait": 500} (ms, or a CSS selector to wait for), {"call": "name", "args": {...}} (one of its actions), '
        '{"js": "document.title"} (JavaScript run in it; its value comes back). What each did, what its screen shows '
        'after them (as phone_app_look), and what it logged meanwhile come back.', {'id': 'string', 'actions': 'array'}),
    'phone_app_logs': (
        "The end of what one of the apps PocketGod houses has said today: its console lines, its errors (each with "
        'where), what it couldn\'t load, when it started and stopped. lines: how many (80 when left out, 400 at most). '
        'The whole of each day is in Apps/<id>/logs/<yyyy-mm-dd>.log on the phone.', {'id': 'string', 'lines': 'integer?'}),
}
SEEN_FOR = 45                     # seconds after the app last asked for work that it counts as open
SEND_MOST = 100 * 1024 * 1024     # the biggest file sent to the phone (bytes)
SEND_PART = 2 * 1024 * 1024       # the bytes of one part (about 2.7 MB as base64)


def phone_path(given, src):
    """Where on the phone a file sent from src goes: 'Downloads/<name>', its own name when none is given, or a path in
    Apps (0.0.30: an app's file); or None when it names another place (the phone writes only in Downloads and Apps)."""
    p = str(given or '').strip().replace('\\', '/').lstrip('/')
    if not p:
        return 'Downloads/' + os.path.basename(src)
    if p.split('/')[0] == 'Downloads':
        return p if p != 'Downloads' else 'Downloads/' + os.path.basename(src)
    if p.split('/')[0] == 'Apps' and len([x for x in p.split('/') if x]) >= 3:
        return p
    return None if '/' in p else 'Downloads/' + p


def item_for(tool, args):
    """(0.0.30) What a request uses on the phone: its tool's item, but Apps for one that writes in Apps/."""
    path = str((args or {}).get('path') or '').replace('\\', '/').lstrip('/')
    if tool in ('phone_write_file', 'phone_send_file') and (path == 'Apps' or path.startswith('Apps/')):
        return 'apps'
    return TOOL_ITEM.get(tool)


APP_ID = re.compile(r'^[a-z0-9][a-z0-9-]{0,39}$')
INSTALL_MOST = 500                    # files in one app sent from the computer
INSTALL_BYTES = 50 * 1024 * 1024      # and their bytes, all told
INSTALL_SKIP = {'node_modules', '__pycache__'}
KIT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'plugin-kit')
KIT_FILES = ('pocketgod-kit.js', 'pocketgod-kit.css')


def kit_files(files):
    """(0.0.34) A plugin made on PocketGod's plugin kit (a kit/ folder, or a page that loads kit/pocketgod-kit.*) is sent
    with this PocketGod's own kit in kit/, in place of whatever copy it has: every plugin runs the kit of the PocketGod it
    runs in (docs/plugin-kit.md). [(full path, relative path)] and whether the kit was put in."""
    def loads_kit(full, rel):
        if not rel.lower().endswith(('.html', '.htm')):
            return False
        try:
            return 'kit/pocketgod-kit.' in open(full, encoding='utf-8', errors='replace').read()
        except OSError:
            return False
    wanted = any(rel.startswith('kit/') for _, rel in files) or any(loads_kit(f, r) for f, r in files)
    ours = [(os.path.join(KIT, n), 'kit/' + n) for n in KIT_FILES if os.path.isfile(os.path.join(KIT, n))]
    if not wanted or len(ours) != len(KIT_FILES):
        return files, False
    keep = [(f, r) for f, r in files if r not in {'kit/' + n for n in KIT_FILES}]
    return keep + ours, True


def app_id_of(given, folder):
    """An app's id: the one given, or its folder's name made into one (a-z, 0-9 and -); or None."""
    raw = str(given or '').strip() or os.path.basename(os.path.normpath(folder))
    ident = re.sub(r'[^a-z0-9-]+', '-', raw.lower()).strip('-')[:40].strip('-')
    return ident if APP_ID.match(ident or '') else None


def install(call, folder, given_id=None, readable=None, stop=None, played=True):
    """(ok, text): phone_app_install. The app in folder (on this computer) sent to the phone as Apps/<id>/, through
    call(tool, args) (Phone.call, or the door): what was waiting from an earlier try let go, each file sent to
    Apps/.incoming/<id>/ (as phone_send_file sends one), then put in place there by the phone (phone_app install).
    readable(path): the path as the caller may read it, or PermissionError (PocketGod's own agent's read rules; agents
    in the fence read as the fence lets them)."""
    folder = os.path.abspath(os.path.expanduser(str(folder or '').strip().strip('"')))
    if readable:
        try:
            folder = readable(folder)
        except PermissionError as e:
            return False, f'Refused: {e}'
    if not os.path.isdir(folder):
        return False, f'No such folder: {folder} (from: the app\'s folder on this computer).'
    ident = app_id_of(given_id, folder)
    if not ident:
        return False, 'Give it an id: a-z, 0-9 and -, 40 at most (its folder\'s name in Apps on the phone).'
    files, total = [], 0
    for root, dirs, names in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d not in INSTALL_SKIP)
        for n in sorted(names):
            if n.startswith('.'):
                continue
            full = os.path.join(root, n)
            rel = os.path.relpath(full, folder).replace(os.sep, '/')
            if rel.split('/')[0] in ('data', 'logs'):
                continue                              # (what the app keeps and says is the phone's own)
            files.append((full, rel))
            total += os.path.getsize(full)
            if len(files) > INSTALL_MOST or total > INSTALL_BYTES:
                return False, (f'Too much to send as one app: {INSTALL_MOST} files and '
                               f'{INSTALL_BYTES // (1024 * 1024)} MB at most (leave out what it doesn\'t need).')
    if not files:
        return False, f'Nothing to send: {folder} is empty.'
    files, kitted = kit_files(files)
    kit_paths = {os.path.join(KIT, n) for n in KIT_FILES}
    note = '' if any(rel == 'app.json' for _, rel in files) else ('\n(It has no app.json: its name on the phone is '
                                                                    'its id until it has one.)')
    if kitted:
        note += '\n(PocketGod\'s plugin kit went with it, in kit/: this PocketGod\'s own.)'
    if played:                                       # (0.0.41: agents' plugins go to the phone once played: play.py)
        ok, text = call('phone_app_play', {'from': folder, 'played': True})
        if not ok:
            return False, text
    ok, text = call('phone_app', {'id': ident, 'action': 'begin'})
    if not ok:
        return False, text
    for full, rel in files:
        if stop is not None and stop.is_set():
            return False, 'Stopped.'
        if readable and full not in kit_paths:          # (the kit is PocketGod's own: no agent's rules on reading it)
            try:
                full = readable(full)
            except PermissionError as e:
                return False, f'Refused: {rel}: {e}'
        ok, text = send(call, full, f'Apps/.incoming/{ident}/{rel}', stop)
        if not ok:
            return False, f'{rel}: {text}'
    ok, text = call('phone_app', {'id': ident, 'action': 'install'})
    return ok, (text + note) if ok else text


SEED_FILE = 'plugins.json'          # (0.0.34) in PocketGod's own folder on this computer: the plugins it puts on the phone
SEED_PUT = 'plugins-put.json'        # what it has put there already
SEED_WHO = {'id': 'pocketgod', 'name': 'PocketGod'}
SEED_LEVELS = {'files': 'on', 'apps': 'on'}


def seed(call, folder, now=None, install_id=None):
    """[(id, ok, text)]: (0.0.34) the plugins this install puts on the phone by default. PocketGod's own folder on this
    computer (where its keys and settings are) may hold plugins.json, {"plugins": [{"id": "<id>", "from": "<a plugin's
    folder on this computer>"}]}. Each one listed is put on the phone as phone_app_install puts one (the kit with it):
    once, and again whenever its folder has another version while it is still on the phone (its data/ and logs/ kept).
    One the phone had already, put there some other way, is left as it is, then and after ("there": true); one
    deleted on the phone stays deleted. plugins-put.json, beside it, keeps what was put ({id: {version, at, installs}};
    "left": a version passed over, as it was deleted). The phone is asked only when a listed folder has a version not
    yet seen, or (0.0.39) when it is an install of PocketGod not yet seen: install_id, the id the phone's PocketGod made
    for itself when it was installed (it asks for work with it), kept in "installs". A plugin missing from an install
    it was put on was deleted there, and stays deleted; missing from an install it was never put on (PocketGod
    installed again, its folder gone with it), it is put there. A phone that gives no install (install_id None) is
    treated as before. Nothing names any plugin but that file: a PocketGod without one puts nothing. call(tool, args):
    the phone's tools, as PocketGod itself (SEED_WHO)."""
    try:
        plan = json.load(open(os.path.join(folder, SEED_FILE), encoding='utf-8-sig')).get('plugins') or []
    except (OSError, ValueError, AttributeError):
        return []
    try:
        put = json.load(open(os.path.join(folder, SEED_PUT), encoding='utf-8'))
        put = put if isinstance(put, dict) else {}
    except (OSError, ValueError):
        put = {}
    out, there = [], None
    when = now or time.strftime('%Y-%m-%d %H:%M')
    for p in plan if isinstance(plan, list) else []:
        p = p if isinstance(p, dict) else {}
        src = os.path.expanduser(str(p.get('from') or '').strip())
        ident = app_id_of(p.get('id'), src) if src else None
        if not ident or not os.path.isfile(os.path.join(src, 'app.json')):
            continue
        try:
            ver = str(json.load(open(os.path.join(src, 'app.json'), encoding='utf-8-sig')).get('version') or '')
        except (OSError, ValueError, AttributeError):
            ver = ''
        rec = put.get(ident) if isinstance(put.get(ident), dict) else None
        seen = [x for x in rec.get('installs') or [] if isinstance(x, str)] if rec is not None else []
        mine = rec is not None and (install_id is None or install_id in seen)   # (on this install of PocketGod before)
        if mine and (rec.get('there') or ver in (rec.get('version'), rec.get('left'))):
            continue                                # (put already, and nothing new in its folder; or never ours)
        if there is None:
            ok, text = call('phone_list_files', {'path': 'Apps'})
            if not ok:
                return out                          # (the phone not reachable: tried again later)
            there = {line[:-1] for line in text.splitlines() if line.endswith('/')}
        known = seen + ([install_id] if install_id and install_id not in seen else [])
        update = False
        if ident in there and rec is None:          # (on the phone already, put there some other way: left as it is)
            put[ident] = dict({'version': ver, 'at': when, 'there': True}, **({'installs': known} if install_id else {}))
        elif ident in there:                        # (on this install: known; and another version put if it has one)
            if install_id:
                rec['installs'] = known
            update = not rec.get('there') and ver != rec.get('version')
        elif mine:
            rec['left'] = ver                       # (deleted on the phone: it stays deleted)
        else:
            update = True                           # (new here, or an install of PocketGod it was never put on)
        if update:
            ok, text = install(call, src, ident, played=False)
            out.append((ident, ok, text))
            if not ok:
                continue
            put[ident] = dict({'version': ver, 'at': when}, **({'installs': known} if known else {}))
        try:
            with open(os.path.join(folder, SEED_PUT), 'w', encoding='utf-8') as f:
                json.dump(put, f, indent=1)
        except OSError:
            pass
    return out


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
        return False, ('Refused: agents may write only in Downloads and Apps on the phone (path: Downloads/<name>, '
                       'or Apps/<id>/<name> for an app\'s file).')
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
        self.player = None            # (play.py's Player, 0.0.41: phone_app_play, done on this computer)

    def open_now(self):
        return time.time() - self.seen < SEEN_FOR

    def call(self, tool, args, timeout=None, stop=None, who=None, levels=None):
        """(ok, text): one request, answered by the phone, or why not. who: {'id', 'name'} of whichever agent asks;
        levels: what it may do on the phone (levels_of: the defaults when not given). Off is refused here."""
        if tool not in TOOLS:
            return False, f'There is no phone tool {tool}.'
        who = who if isinstance(who, dict) else {}
        levels = levels_of(levels)
        item = item_for(tool, args)
        level = levels[item]
        if level == 'off':
            return False, off_text(who.get('name'), item)
        if tool == 'phone_app_play':
            return self.player.play(args or {}) if self.player else (False, 'Nothing can be played here.')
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
