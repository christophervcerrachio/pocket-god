"""QR codes for PocketGod's pairing links (pocketgod://pair?a=<computer>&c=<code>), made with Python's standard library
alone: the code PocketGod's window and its setup show, for the phone's own camera to scan.

    encode(text)    the code's modules, rows of True (dark) and False (light): byte mode, error correction level M
                    (a code on a screen loses nothing to dirt), versions 1 to 10 (up to 213 bytes)
    console(rows)   the code as lines of text, two rows of modules to a line (the half blocks), with the light margin
                    of four modules a reader wants around it; its light parts are drawn, as a window's text is light on
                    its dark ground

It follows the standard (ISO/IEC 18004) as it is written down in the open: the data in its blocks, each with its
Reed-Solomon codewords, placed in the zigzag around the finder, timing and alignment patterns, then each of the eight
masks tried and the one that scores best kept, its format bits (and, from version 7, its version bits) beside it.
"""

# Error correction level M: per version (1 to 10), the error correction codewords in each block, and how many blocks.
ECC_PER_BLOCK = [None, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]
BLOCKS = [None, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5]
FORMAT_M = 0                                  # (level M's two format bits: L 01, M 00, Q 11, H 10)


def raw_modules(ver):
    """How many modules of a version hold data and its error correction (all but the patterns and format bits)."""
    n = (16 * ver + 128) * ver + 64
    if ver >= 2:
        align = ver // 7 + 2
        n -= (25 * align - 10) * align - 55
        if ver >= 7:
            n -= 36
    return n


def data_codewords(ver):
    return raw_modules(ver) // 8 - ECC_PER_BLOCK[ver] * BLOCKS[ver]


def gf_mul(x, y):
    """x times y in GF(2^8), modulo x^8 + x^4 + x^3 + x^2 + 1 (0x11D)."""
    z = 0
    for i in reversed(range(8)):
        z = (z << 1) ^ ((z >> 7) * 0x11D)
        z ^= ((y >> i) & 1) * x
    return z


def rs_divisor(degree):
    """The Reed-Solomon generator polynomial's coefficients (its leading 1 left out), highest power first."""
    result = [0] * (degree - 1) + [1]
    root = 1
    for _ in range(degree):
        for j in range(degree):
            result[j] = gf_mul(result[j], root)
            if j + 1 < degree:
                result[j] ^= result[j + 1]
        root = gf_mul(root, 0x02)
    return result


def rs_remainder(data, divisor):
    result = [0] * len(divisor)
    for b in data:
        factor = b ^ result.pop(0)
        result.append(0)
        for i, coef in enumerate(divisor):
            result[i] ^= gf_mul(coef, factor)
    return result


def codewords(text):
    """(version, every codeword in the order it is placed): the text in byte mode, padded, in its blocks, each block's
    error correction after the data, all interleaved."""
    data = text.encode('utf-8')
    for ver in range(1, 11):
        count_bits = 8 if ver <= 9 else 16
        if 4 + count_bits + 8 * len(data) <= data_codewords(ver) * 8:
            break
    else:
        raise ValueError(f'{len(data)} bytes is more than a version 10 code holds (213)')
    bits = []

    def put(value, n):
        bits.extend((value >> i) & 1 for i in reversed(range(n)))
    put(0b0100, 4)                                                    # (byte mode)
    put(len(data), count_bits)
    for b in data:
        put(b, 8)
    room = data_codewords(ver) * 8
    put(0, min(4, room - len(bits)))                                  # (the terminator)
    put(0, -len(bits) % 8)
    words = [int(''.join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    pad = 0xEC
    while len(words) < data_codewords(ver):
        words.append(pad)
        pad ^= 0xEC ^ 0x11
    nblocks, ecc = BLOCKS[ver], ECC_PER_BLOCK[ver]
    raw = raw_modules(ver) // 8
    short, short_len = nblocks - raw % nblocks, raw // nblocks
    divisor = rs_divisor(ecc)
    blocks, k = [], 0
    for i in range(nblocks):
        dat = words[k:k + short_len - ecc + (0 if i < short else 1)]
        k += len(dat)
        tail = rs_remainder(dat, divisor)
        if i < short:
            dat.append(0)                                             # (a place-holder: short blocks skip it below)
        blocks.append(dat + tail)
    out = []
    for i in range(len(blocks[0])):
        for j, blk in enumerate(blocks):
            if i != short_len - ecc or j >= short:
                out.append(blk[i])
    return ver, out


class _Code:
    def __init__(self, ver):
        self.ver, self.size = ver, ver * 4 + 17
        self.dark = [[False] * self.size for _ in range(self.size)]
        self.fixed = [[False] * self.size for _ in range(self.size)]

    def set(self, x, y, dark):
        self.dark[y][x] = dark
        self.fixed[y][x] = True

    def patterns(self):
        n = self.size
        for i in range(n):                                            # (the timing patterns)
            self.set(6, i, i % 2 == 0)
            self.set(i, 6, i % 2 == 0)
        for cx, cy in ((3, 3), (n - 4, 3), (3, n - 4)):              # (the finders, with their light borders)
            for dy in range(-4, 5):
                for dx in range(-4, 5):
                    x, y = cx + dx, cy + dy
                    if 0 <= x < n and 0 <= y < n:
                        self.set(x, y, max(abs(dx), abs(dy)) not in (2, 4))
        at = self.alignment_positions()
        last = len(at) - 1
        for i, ay in enumerate(at):                                   # (the alignment patterns, but at the finders)
            for j, ax in enumerate(at):
                if (i, j) in ((0, 0), (0, last), (last, 0)):
                    continue
                for dy in range(-2, 3):
                    for dx in range(-2, 3):
                        self.set(ax + dx, ay + dy, max(abs(dx), abs(dy)) != 1)
        self.format_bits(0)                                           # (their places kept; written at the end)
        self.version_bits()

    def alignment_positions(self):
        if self.ver == 1:
            return []
        align = self.ver // 7 + 2
        step = (self.ver * 8 + align * 3 + 5) // (align * 4 - 4) * 2
        return [6] + list(reversed([self.size - 7 - i * step for i in range(align - 1)]))

    def format_bits(self, mask):
        data = FORMAT_M << 3 | mask
        rem = data
        for _ in range(10):
            rem = (rem << 1) ^ ((rem >> 9) * 0x537)
        bits = (data << 10 | rem) ^ 0x5412
        bit = lambda i: (bits >> i) & 1 == 1                          # noqa: E731
        n = self.size
        for i in range(6):
            self.set(8, i, bit(i))
        self.set(8, 7, bit(6))
        self.set(8, 8, bit(7))
        self.set(7, 8, bit(8))
        for i in range(9, 15):
            self.set(14 - i, 8, bit(i))
        for i in range(8):
            self.set(n - 1 - i, 8, bit(i))
        for i in range(8, 15):
            self.set(8, n - 15 + i, bit(i))
        self.set(8, n - 8, True)                                      # (the one module that is always dark)

    def version_bits(self):
        if self.ver < 7:
            return
        rem = self.ver
        for _ in range(12):
            rem = (rem << 1) ^ ((rem >> 11) * 0x1F25)
        bits = self.ver << 12 | rem
        for i in range(18):
            dark = (bits >> i) & 1 == 1
            a, b = self.size - 11 + i % 3, i // 3
            self.set(a, b, dark)
            self.set(b, a, dark)

    def place(self, words):
        """The codewords' bits, two columns at a time from the right, up then down, around what is fixed."""
        n, i, total = self.size, 0, len(words) * 8
        right = n - 1
        while right >= 1:
            if right == 6:
                right = 5                                             # (the vertical timing pattern's column)
            for vert in range(n):
                for j in range(2):
                    x = right - j
                    upward = (right + 1) & 2 == 0
                    y = n - 1 - vert if upward else vert
                    if not self.fixed[y][x] and i < total:
                        self.dark[y][x] = (words[i >> 3] >> (7 - (i & 7))) & 1 == 1
                        i += 1
            right -= 2

    MASKS = [lambda x, y: (x + y) % 2 == 0, lambda x, y: y % 2 == 0, lambda x, y: x % 3 == 0,
             lambda x, y: (x + y) % 3 == 0, lambda x, y: (x // 3 + y // 2) % 2 == 0,
             lambda x, y: x * y % 2 + x * y % 3 == 0, lambda x, y: (x * y % 2 + x * y % 3) % 2 == 0,
             lambda x, y: ((x + y) % 2 + x * y % 3) % 2 == 0]

    def mask(self, m):
        f = self.MASKS[m]
        for y in range(self.size):
            for x in range(self.size):
                if not self.fixed[y][x] and f(x, y):
                    self.dark[y][x] = not self.dark[y][x]

    def penalty(self):
        """The standard's score of how hard a reader finds a mask: runs of one colour, 2 x 2 blocks, finder-like
        stretches, and how far from half dark it is."""
        n, d, score = self.size, self.dark, 0

        def lines():
            for y in range(n):
                yield d[y]
            for x in range(n):
                yield [d[y][x] for y in range(n)]

        def finderlike(h):
            k = h[1]
            core = k > 0 and h[2] == h[4] == h[5] == k and h[3] == k * 3
            return (1 if core and h[0] >= k * 4 and h[6] >= k else 0) + (1 if core and h[6] >= k * 4 and h[0] >= k else 0)

        def push(h, run):
            if h[0] == 0:
                run += n                                              # (the light border before the first run)
            h.insert(0, run)
            del h[7:]

        for line in lines():
            colour, run, h = False, 0, [0] * 7
            for cell in line:
                if cell == colour:
                    run += 1
                    if run == 5:
                        score += 3
                    elif run > 5:
                        score += 1
                else:
                    push(h, run)
                    if not colour:
                        score += finderlike(h) * 40
                    colour, run = cell, 1
            if colour:
                push(h, run)
                run = 0
            push(h, run + n)                                          # (the light border after the last run)
            score += finderlike(h) * 40
        for y in range(n - 1):
            for x in range(n - 1):
                if d[y][x] == d[y][x + 1] == d[y + 1][x] == d[y + 1][x + 1]:
                    score += 3
        dark = sum(row.count(True) for row in d)
        total = n * n
        score += ((abs(dark * 20 - total * 10) + total - 1) // total - 1) * 10
        return score


def encode(text):
    """The QR code of text: rows of True (dark) and False (light), without its margin."""
    ver, words = codewords(text)
    code = _Code(ver)
    code.patterns()
    code.place(words)
    best = None
    for m in range(8):
        code.mask(m)
        code.format_bits(m)
        p = code.penalty()
        if best is None or p < best[0]:
            best = (p, m)
        code.mask(m)                                                  # (a mask undoes itself)
    code.mask(best[1])
    code.format_bits(best[1])
    return [row[:] for row in code.dark]


def console(rows, margin=4):
    """The code as lines of text, two rows of modules a line, its light parts drawn (a window's text is light on its
    dark ground): full block, upper half, lower half, space."""
    n = len(rows)
    size = n + 2 * margin
    light = [[True] * size for _ in range(size)]
    for y in range(n):
        for x in range(n):
            light[y + margin][x + margin] = not rows[y][x]
    if size % 2:
        light.append([True] * size)
    out = []
    for y in range(0, len(light), 2):
        top, bottom = light[y], light[y + 1]
        out.append(''.join('█' if t and b else '▀' if t else '▄' if b else ' '
                           for t, b in zip(top, bottom)))
    return out
