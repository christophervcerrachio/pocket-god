"""PocketGod's keys on a computer, kept in keys\\keys.json beside its settings (a folder the fence keeps its programs
out of: fence.py, hide_keys; the fence's proof checks it):

  - the phone's key: made once, typed once into the app, and shown in PocketGod's window at each start, so it is
    there whenever the phone needs it again. Kept as it is (to be shown) and as a salted hash (to check one sent).
  - the keys PocketGod makes for endpoints whose settings say "key": "make": what it adds to the requests it passes
    on to them (Authorization: Bearer). The endpoint is given the same key (its window shows it, with the endpoint's
    key_note); it never leaves the computer.

    {"phone": {"key": "abcd-efgh-...", "salt": "<hex>", "hash": "<hex>", "made": "2026-12-14 18:55"},
     "made": {"my-agent": "<48 hex>"}}

  - pairing codes (0.0.18), in keys\\pair.json beside it: each made for one phone to scan (the QR code PocketGod's
    window and its setup show, a pocketgod://pair link) and traded once, within 10 minutes, for the phone's key (the
    door's /pair). Kept as salted hashes, with when each stops working and whether it was used; read fresh at each
    use, so a code its setup made works with the window's PocketGod too.

    {"codes": [{"salt": "<hex>", "hash": "<hex>", "until": 1797438000.0, "used": null}]}

Before 0.0.9 the file was keys.json in the settings' own folder, and the phone's key was kept as its hash alone (so it
could be shown only once): it is moved into keys\\ at the first start, and a phone key with no words kept is made
again, to be shown (Keys.remade says so).
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time

ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'          # no i, l, o, 0 or 1: nothing to misread on a phone


def clean(key):
    """A key as typed: any case, with or without its dashes and spaces."""
    return re.sub(r'[^a-z0-9]', '', (key or '').lower())


def make_phone_key():
    raw = ''.join(secrets.choice(ALPHABET) for _ in range(16))          # 16 of 31: about 79 bits
    return '-'.join(raw[i:i + 4] for i in range(0, 16, 4))


PAIR_FOR = 600                 # (a pairing code works for 10 minutes, once)


def make_pair_code():
    raw = ''.join(secrets.choice(ALPHABET) for _ in range(10))          # 10 of 31: about 50 bits
    return raw[:5] + '-' + raw[5:]


def digest(salt, key):
    return hashlib.sha256(bytes.fromhex(salt) + clean(key).encode()).hexdigest()


class Keys:
    def __init__(self, folder):
        self.folder = os.path.join(folder, 'keys')
        self.path = os.path.join(self.folder, 'keys.json')
        self.remade = False
        old = os.path.join(folder, 'keys.json')
        if os.path.isfile(old) and not os.path.isfile(self.path):          # (where it was before 0.0.9)
            os.makedirs(self.folder, exist_ok=True)
            os.replace(old, self.path)
        self.data = {}
        try:
            self.data = json.load(open(self.path, encoding='utf-8')) or {}
        except (OSError, ValueError):
            self.data = {}

    def save(self):
        os.makedirs(self.folder, exist_ok=True)
        tmp = self.path + '.tmp'
        with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(self.data, f, indent=1)
            f.write('\n')
        os.replace(tmp, self.path)

    def ensure(self):
        """The phone's key, to show: made now if there is none, or none kept to show (one made before 0.0.9, of which
        only the hash was kept: remade is then True)."""
        phone = self.data.get('phone') or {}
        if phone.get('key') and phone.get('hash') and self.phone_ok(phone['key']):
            return phone['key']
        self.remade = bool(phone.get('hash'))
        return self.new_phone_key()

    def phone_key(self):
        return (self.data.get('phone') or {}).get('key') or ''

    def new_phone_key(self):
        key = make_phone_key()
        salt = secrets.token_hex(16)
        self.data['phone'] = {'key': key, 'salt': salt, 'hash': digest(salt, key), 'made': time.strftime('%Y-%m-%d %H:%M')}
        self.save()
        return key

    def phone_ok(self, key):
        phone = self.data.get('phone') or {}
        if not key or not phone.get('hash'):
            return False
        return hmac.compare_digest(digest(phone['salt'], key), phone['hash'])

    # ---- pairing codes

    def pair_path(self):
        return os.path.join(self.folder, 'pair.json')

    def _codes(self):
        try:
            return (json.load(open(self.pair_path(), encoding='utf-8')) or {}).get('codes') or []
        except (OSError, ValueError, AttributeError):
            return []

    def _keep_codes(self, codes):
        os.makedirs(self.folder, exist_ok=True)
        tmp = self.pair_path() + '.tmp'
        with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
            json.dump({'codes': codes}, f, indent=1)
            f.write('\n')
        os.replace(tmp, self.pair_path())

    _pairing = threading.Lock()

    def new_pair_code(self):
        """A pairing code, good once for the next 10 minutes (those past their time or used are dropped)."""
        code, salt, now = make_pair_code(), secrets.token_hex(16), time.time()
        with self._pairing:
            codes = [c for c in self._codes() if c.get('until', 0) > now and not c.get('used')]
            codes.append({'salt': salt, 'hash': digest(salt, code), 'until': now + PAIR_FOR, 'used': None})
            self._keep_codes(codes)
        return code

    def pair(self, code):
        """The phone's key, for a pairing code that is good (used now: it works once); else ''."""
        if not code or not self.phone_key():
            return ''
        now = time.time()
        with self._pairing:
            codes = self._codes()
            for c in codes:
                if not c.get('used') and c.get('until', 0) > now and c.get('salt') and c.get('hash') \
                        and hmac.compare_digest(digest(c['salt'], code), c['hash']):
                    c['used'] = now
                    self._keep_codes([x for x in codes if x.get('until', 0) > now - 86400])
                    return self.phone_key()
        return ''

    def made(self, ident):
        """The key PocketGod made for an endpoint, made now if there is none yet."""
        made = self.data.setdefault('made', {})
        if not made.get(ident):
            made[ident] = secrets.token_hex(24)
            self.save()
        return made[ident]

    def for_endpoint(self, e):
        """The key to add to what is passed on to endpoint e (settings.py), or ''."""
        if e.get('key_file'):
            try:
                return open(os.path.expandvars(os.path.expanduser(e['key_file'])), encoding='utf-8').read().strip()
            except OSError:
                return ''
        if e.get('key') == 'make':
            return self.made(e['id'])
        return e.get('key') or ''
