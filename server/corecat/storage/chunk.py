"""Cutting a file into the store's blocks on the server, exactly as the browser does (@corecat/client/files' chunk.ts: FastCDC,
normalized; 1, 4 and 8 MB; the same gear table): a file the server takes in itself (an app's own files moved in, storage.Store.ingest)
is cut the same way, so the same bytes uploaded later from a browser are the same blocks, kept once."""
import hashlib

MIN, AVG, MAX = 1 << 20, 1 << 22, 8 << 20
WINDOW = 16 << 20


def _gear():
    t, x = [], 0x9e3779b9
    for _ in range(256):
        x ^= (x << 13) & 0xffffffff
        x ^= x >> 17
        x ^= (x << 5) & 0xffffffff
        t.append(x & 0xffffffff)
    return t


GEAR = _gear()
_mask = lambda bits: (((1 << bits) - 1) << (32 - bits)) & 0xffffffff
MASK_S, MASK_L = _mask(24), _mask(20)


def boundary(buf: bytes, end: bool) -> int:
    """Where the next cut falls in `buf` (a block's bytes so far, from its start): its end, or -1 if more bytes are wanted"""
    n = len(buf)
    if n <= MIN:
        return n if end else -1
    v, stop, gear = 0, min(n, MAX), GEAR
    for i in range(MIN, stop):
        v = ((v << 1) + gear[buf[i]]) & 0xffffffff
        if v & (MASK_S if i < AVG else MASK_L) == 0:
            return i + 1
    if n >= MAX:
        return MAX
    return n if end else -1


def blocks(read, size: int):
    """(hash, bytes) of each block of a file read by `read(n)`, `size` bytes in all, in order"""
    if size == 0:
        yield hashlib.sha256(b'').hexdigest(), b''
        return
    pending, got = b'', 0
    while got < size or pending:
        if got < size:
            more = read(min(WINDOW, size - got))
            got += len(more)
            pending += more
            if not more:
                size = got
        last = got >= size
        while pending:
            at = boundary(pending, last)
            if at < 0:
                break
            yield hashlib.sha256(pending[:at]).hexdigest(), pending[:at]
            pending = pending[at:]
        if last:
            break
