"""What agents never read, and what they are told about the folders they may: one place for both, used by PocketGod
itself (fence.py, harness.py, serve.py) and inside the fence (tools.py, fenced.py). Standard library only.

off_limits (pocket-god.json, fence.off_limits): the paths you said agents never read (keys, signing material, recovery
codes ...). PocketGod labels each so no program at low trust can read it (fence.py, Fence.hide: as its own keys are)
and never opens, reads, lists or copies one itself: every path it is about to look at is checked against them by its
words alone (no link followed, nothing opened) and passed over when it is one of them or inside one, and any line it
would give agents that names one is left out (its full path, or its last name when that name is one of a kind:
six characters or more, not letters alone), or a pattern matching one (a glob such as *-signing*, with four letters
or more of its own: what a deny list would say of it).

    lim = Limits(['C:/secrets/signing', 'C:/agents/recovery-codes.txt'])
    lim.off('C:/secrets/signing/key.p12')   -> True
    lim.keep('C:/agents', ['apps', 'recovery-codes.txt'])   -> ['apps']
    lim.drop('a line\\nkeep recovery-codes.txt away\\n')   -> ('a line\\n', 1)
"""

import fnmatch
import os
import re

GLOB = re.compile(r'[^\s\'"`,;()\[\]{}<>|]*[*?][^\s\'"`,;()\[\]{}<>|]*')


def norm(path):
    """A path by its words: the user's ~ and %VARIABLES% put in, made whole, its case as Windows compares it. Nothing
    is opened (no link followed)."""
    p = os.path.expandvars(os.path.expanduser(str(path or '').strip().strip('"')))
    return os.path.normcase(os.path.normpath(os.path.abspath(p))) if p else ''


def one_of_a_kind(name):
    return len(name) >= 6 and not name.isalpha()


class Limits:
    def __init__(self, paths=()):
        self.paths = []
        for p in paths or ():
            n = norm(p)
            if n and n not in self.paths:
                self.paths.append(n)
        words = set()
        for p in self.paths:
            words.add(p)
            words.add(p.replace('\\', '/'))
            last = os.path.basename(p.rstrip('\\/'))
            if one_of_a_kind(last):
                words.add(last)
                stem = os.path.splitext(last)[0]
                if stem != last and one_of_a_kind(stem):
                    words.add(stem)
        self.words = sorted(words, key=len, reverse=True)
        self.names = sorted({w.lower() for w in words})        # (what a pattern in a line is matched against)

    def __bool__(self):
        return bool(self.paths)

    def __len__(self):
        return len(self.paths)

    def off(self, path):
        """Whether path is one of them, or inside one (by its words)."""
        if not self.paths:
            return False
        p = norm(path)
        return any(p == o or p.startswith(o.rstrip('\\/') + os.sep) for o in self.paths)

    def holds(self, path):
        """Whether one of them is inside path (so path's contents need care, though path itself may be looked at)."""
        p = norm(path).rstrip('\\/') + os.sep
        return any(o.startswith(p) for o in self.paths)

    def keep(self, folder, names):
        """The names (in folder) that are not one of them."""
        return [n for n in names if not self.off(os.path.join(folder, n))]

    def says(self, text):
        """Whether text names one of them: its words, or a pattern (four letters or more besides * and ?) that
        matches one."""
        low = str(text or '').lower()
        if any(w.lower() in low for w in self.words):
            return True
        for g in GLOB.findall(low):
            if len(re.sub(r'[*?]', '', g)) >= 4 and any(fnmatch.fnmatchcase(n, g) for n in self.names):
                return True
        return False

    def drop(self, text):
        """(text less every line that names one of them, how many lines were left out)."""
        if not self.words or not text:
            return text, 0
        lines = re.split(r'(?<=\n)', text)
        kept = [x for x in lines if not self.says(x)]
        return ''.join(kept), len(lines) - len(kept)


def told(top, see, read, write, lim, names=None):
    """What agents are told about the folders they may read: the top folder and the names at its top (PocketGod lists
    it itself, at your own trust, so they need not: Windows may not let a program at low trust list it), or the
    folders of it you chose; less whatever they never read. names: the top's names, when already listed."""
    if see:
        shown = [os.path.join(top, n) for n in see if not lim.off(os.path.join(top, n))]
        lines = ['The folders you may read: ' + '; '.join(shown) + '.']
    else:
        if names is None:
            try:
                names = sorted(os.listdir(top), key=str.lower)
            except OSError:
                names = []
        shown = []
        for n in lim.keep(top, names):
            p = os.path.join(top, n)
            shown.append(n + ('\\' if os.name == 'nt' else '/') if os.path.isdir(p) else n)
        lines = [f'The folder you may read: {top}.']
        if shown:
            lines.append('At its top (as PocketGod sees it; Windows may not let you list it yourself): '
                         + ', '.join(shown[:400]) + ('.' if len(shown) <= 400 else f', and {len(shown) - 400} more.'))
    if read and see is None and [r for r in read if norm(r) != norm(top)]:
        lines.append('Also: ' + '; '.join(r for r in read if norm(r) != norm(top)) + '.')
    lines.append(f'You can write only in the work folder: {write}.')
    return '\n'.join(lines)
