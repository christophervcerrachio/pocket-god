"""PocketGod's keys on a computer, kept in keys.json beside its settings:

  - the phone's key: made once, shown once in PocketGod's window, typed once into the app. Only a salted hash of it
    is kept, so it is written nowhere on the computer: nothing there (a local model included) can use PocketGod
    with it.
  - the keys PocketGod makes for endpoints whose settings say "key": "make": what it adds to the requests it passes
    on to them (Authorization: Bearer). The endpoint is given the same key (its window shows it, with the endpoint's
    key_note); it never leaves the computer.

    {"phone": {"salt": "<hex>", "hash": "<hex>", "made": "2026-12-13 19:40"}, "made": {"my-agent": "<48 hex>"}}
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import time

ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'          # no i, l, o, 0 or 1: nothing to misread on a phone


def clean(key):
    """A key as typed: any case, with or without its dashes and spaces."""
    return re.sub(r'[^a-z0-9]', '', (key or '').lower())


def make_phone_key():
    raw = ''.join(secrets.choice(ALPHABET) for _ in range(16))          # 16 of 31: about 79 bits
    return '-'.join(raw[i:i + 4] for i in range(0, 16, 4))


def digest(salt, key):
    return hashlib.sha256(bytes.fromhex(salt) + clean(key).encode()).hexdigest()


class Keys:
    def __init__(self, folder):
        self.folder = folder
        self.path = os.path.join(folder, 'keys.json')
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
        """Make the phone's key if there is none. The key, if made now (to show once), else None."""
        if (self.data.get('phone') or {}).get('hash'):
            return None
        return self.new_phone_key()

    def new_phone_key(self):
        key = make_phone_key()
        salt = secrets.token_hex(16)
        self.data['phone'] = {'salt': salt, 'hash': digest(salt, key), 'made': time.strftime('%Y-%m-%d %H:%M')}
        self.save()
        return key

    def phone_ok(self, key):
        phone = self.data.get('phone') or {}
        if not key or not phone.get('hash'):
            return False
        return hmac.compare_digest(digest(phone['salt'], key), phone['hash'])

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
