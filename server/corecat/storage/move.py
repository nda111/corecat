"""Moving the store's blocks to another folder (another disk, most often), the server running all the while.

1. Every block copied to the new folder, each read back from the old and checked against its hash as it's copied (a damaged one
   copied as it is, and counted: lost by no move, and for the scrub to mend from the backup, as before). Uploads and reads go on meanwhile, from the old folder.
2. With writes held (blocks.lock: an upload waits a moment), what changed meanwhile: new blocks copied, deleted ones deleted.
3. The store turned to the new folder, and that kept in config.toml (`store`): the next start finds it there.
4. The old folder emptied (only the blocks: anything else of the admin's in it left as it was).

Nothing in the new folder is used until step 3, and a failure before it leaves the old one as it was (what was copied removed)."""
import hashlib
import os
import shutil
import threading
import time
from pathlib import Path

from .blocks import HASH, MARK

state = {'running': False, 'to': None, 'done': 0, 'total': 0, 'bytes': 0, 'damaged': 0, 'error': None, 'finished': None}


def _blocks(root: Path):
    """(account folder name, hash, path) of each block under root"""
    if not root.is_dir():
        return
    for acc in root.iterdir():
        if not acc.is_dir() or not acc.name.isdigit():
            continue
        for sub in acc.iterdir():
            if not sub.is_dir():
                continue
            for p in sub.iterdir():
                if HASH.match(p.name):
                    yield acc.name, p.name, p


def _copy(src: Path, dest: Path, h: str) -> int:
    """One block, copied: its size, negative if the old one isn't what its hash says (copied all the same)"""
    data = src.read_bytes()
    good = hashlib.sha256(data).hexdigest() == h
    if dest.is_file() and dest.stat().st_size == len(data):
        return len(data) if good else -len(data) - 1
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f'.{h}.move.part')
    with open(tmp, 'wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, dest)
    return len(data) if good else -len(data) - 1


def check_target(blocks, to: Path) -> Path:
    """Where the blocks can go: a full path, not where they are, nor in or around it, empty (or not there yet), and writable.
    ValueError with why, else the resolved path"""
    to = Path(to).expanduser()
    if not to.is_absolute():
        raise ValueError('a full path')
    to, now = to.resolve(), blocks.root.resolve()
    if to == now or now in to.parents or to in now.parents:
        raise ValueError('not where the files are now, nor a folder in or around it')
    if to.exists() and (not to.is_dir() or any(to.iterdir())):
        raise ValueError('an empty folder (or one not there yet)')
    try:
        to.mkdir(parents=True, exist_ok=True)
        (to / '.corecat-write-test').write_bytes(b'ok')
        (to / '.corecat-write-test').unlink()
    except OSError:
        raise ValueError('a folder the server can write to') from None
    return to


def move(store, to: Path, save=None) -> dict:
    """The whole move (see above), in this thread. `save(path)`: keeps the new place (config.toml). The state, as it ended"""
    blocks = store.blocks
    old = blocks.root
    state.update(running=True, to=str(to), done=0, total=0, bytes=0, damaged=0, error=None, finished=None)
    try:
        if blocks.free() and shutil.disk_usage(to).free < store.db.one('select coalesce(sum(size), 0) n from store_blocks')['n']:
            raise ValueError('not enough room there')
        state['total'] = store.db.one('select count(*) n from store_blocks')['n']
        # 1. all of it, writes going on
        for acc, h, p in list(_blocks(old)):
            try:
                n = _copy(p, to / acc / h[:2] / h, h)
            except FileNotFoundError:  # (deleted meanwhile: the last pass sees to it)
                continue
            if n < 0:
                state['damaged'] += 1
            state['bytes'] += n if n >= 0 else -n - 1
            state['done'] += 1
        # 2. writes held: what's changed since
        with blocks.lock:
            there = {(a, h) for a, h, _ in _blocks(old)}
            for acc, h, p in _blocks(old):
                d = to / acc / h[:2] / h
                if not d.is_file():
                    n = _copy(p, d, h)
                    state['done'] += 1
                    state['damaged'] += n < 0
            for acc, h, p in list(_blocks(to)):
                if (acc, h) not in there:
                    p.unlink(missing_ok=True)
            # 3. turned
            blocks.root = to
            blocks.mark()
            if save:
                save(str(to))
        # 4. the old ones gone
        (old / MARK).unlink(missing_ok=True)
        for acc, h, p in list(_blocks(old)):
            p.unlink(missing_ok=True)
        for d in sorted((x for x in old.rglob('*') if x.is_dir()), key=lambda x: -len(x.parts)):
            try:
                d.rmdir()
            except OSError:
                pass
        state['finished'] = time.time()
    except Exception as e:
        state['error'] = str(e)
        if blocks.root != to:  # (not turned: what was copied, removed; the old as it was)
            for _, _, p in list(_blocks(to)):
                p.unlink(missing_ok=True)
    finally:
        state['running'] = False
    return dict(state)


def start(store, to: Path, save=None) -> dict:
    """The move, in a thread of its own; the state now (see `state`, asked again for how far it's got)"""
    if state['running']:
        raise ValueError('a move is under way')
    if not store.blocks.there():
        raise ValueError('the disk the files are on is not connected')
    to = check_target(store.blocks, to)
    if shutil.disk_usage(to).free < store.db.one('select coalesce(sum(size), 0) n from store_blocks')['n']:
        raise ValueError('not enough room there')
    state.update(running=True, to=str(to), done=0, total=0, error=None, finished=None)
    threading.Thread(target=move, args=(store, to, save), daemon=True).start()
    return dict(state)
