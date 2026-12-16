"""Blocks: an account's bytes, kept once per account under their SHA-256, on a backend. The backend is small on purpose: a disk now,
several disks or an S3-compatible store later, behind the same few calls. Nothing above it knows where the bytes are.

Each account is its own dedup domain: the same block of two accounts is kept twice. A block shared across accounts would let one
learn, from an instant "already here", that another keeps a given file."""
import hashlib
import os
import re
import secrets
from pathlib import Path

# (the largest block taken: a request of one block stays small, through the hub and the guard. A file is cut into 8 MB at most; locked in
# the browser, each block is a little longer: its mark, its nonce, its tag (40 bytes: client/src/files/lock.ts; an app's own seal, some more))
MAX_BLOCK = 8 * 1024 * 1024 + 1024
HASH = re.compile(r'^[0-9a-f]{64}$')


class BlockError(Exception):
    pass


class StoreAway(BlockError):
    """The folder the blocks are in isn't there: its disk isn't connected"""


MARK = '.corecat-store'


class LocalBlocks:
    """Blocks in a folder: <root>/<account>/<aa>/<hash>. Written to a temp file beside it, fsynced, renamed in: never half a block
    under a hash. A block's bytes are checked against its hash as they're written."""

    def __init__(self, root: Path):
        self.root = Path(root)
        # (held while a block is written or deleted; and by a move of the folder, for its last pass: see storage/move.py)
        import threading
        self.lock = threading.RLock()
        # (moved to a folder of its own, another disk most often: a mark kept in it (MARK). Not there (the disk not connected, its
        # mount point an empty folder of another disk): nothing is read, written, or taken for damaged till it's back)
        self.marked = False

    def mark(self):
        """This folder is the store: its mark put in it, and asked for from now on"""
        self.root.mkdir(parents=True, exist_ok=True)
        (self.root / MARK).write_text('The files of this server\'s storage. Moved or deleted by the server only (its admin page).\n')
        self.marked = True

    def there(self) -> bool:
        return not self.marked or (self.root / MARK).is_file()

    def _there(self):
        if not self.there():
            raise StoreAway('the storage disk is not connected')

    def _path(self, account: int, h: str) -> Path:
        if not HASH.match(h):
            raise BlockError('not a block hash')
        return self.root / str(int(account)) / h[:2] / h

    def put(self, account: int, h: str, data: bytes) -> int:
        """The block, kept (if it isn't already). Its size. BlockError: not what its hash says, or too big."""
        if len(data) > MAX_BLOCK:
            raise BlockError(f'a block is {MAX_BLOCK} bytes at most')
        if hashlib.sha256(data).hexdigest() != h:
            raise BlockError('the block is not what its hash says')
        self._there()
        p = self._path(account, h)
        if p.is_file() and p.stat().st_size == len(data):
            return len(data)
        with self.lock:
            return self._write(p, h, data)

    def _write(self, p: Path, h: str, data: bytes) -> int:
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_name(f'.{h}.{secrets.token_hex(4)}.part')
        try:
            with open(tmp, 'wb') as f:
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, p)
        finally:
            tmp.unlink(missing_ok=True)
        return len(data)

    def get(self, account: int, h: str, start: int = 0, end: int | None = None) -> bytes:
        """The block's bytes [start, end). BlockError: not there."""
        self._there()
        p = self._path(account, h)
        try:
            with open(p, 'rb') as f:
                f.seek(start)
                return f.read(-1 if end is None else max(0, end - start))
        except FileNotFoundError:
            raise BlockError('no such block') from None

    def has(self, account: int, h: str) -> bool:
        return self._path(account, h).is_file()

    def delete(self, account: int, h: str):
        self._there()
        with self.lock:
            self._path(account, h).unlink(missing_ok=True)

    def check(self, account: int, h: str) -> bool:
        """Read back and found whole (its hash still its name)"""
        try:
            return hashlib.sha256(self.get(account, h)).hexdigest() == h
        except BlockError:
            return False

    def tidy(self):
        """Half-written blocks left by a stop in the middle: gone (at start)"""
        if self.root.is_dir():
            for p in self.root.glob('*/*/.*.part'):
                p.unlink(missing_ok=True)

    def free(self) -> int:
        """Bytes free on the disk it's on"""
        self._there()
        self.root.mkdir(parents=True, exist_ok=True)
        st = os.statvfs(self.root) if hasattr(os, 'statvfs') else None
        if st:
            return st.f_bavail * st.f_frsize
        import shutil
        return shutil.disk_usage(self.root).free
