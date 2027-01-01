"""The server's files, its own user's only: passwords' hashes, everyone's data and files are in them, and a computer may have other users.

`mine()` as the server, and the product's command, start: whatever is made from then on is the user's alone (a umask). `narrow()` the
first time: what an earlier version left readable by others, narrowed. A folder the person chose (a disk's root, say) keeps its mode:
only what the server made in it is narrowed. Nothing of this on Windows, whose own folder for it is private."""
import os
import re
from pathlib import Path


def mine():
    if os.name == 'posix':
        os.umask(0o077)


def _only(p: Path):
    """Its owner's only, if it isn't yet. (Another user's, or a disk that keeps no modes: left as it is)"""
    try:
        st = p.lstat()
        if not (p.is_symlink() or st.st_uid != os.getuid()) and st.st_mode & 0o077:
            p.chmod(st.st_mode & 0o700)
    except OSError:
        pass


HEX2 = re.compile(r'^[0-9a-f]{2}$')
DONE = '.corecat-private'


def _inside(p: Path) -> list:
    try:
        return list(p.iterdir())
    except OSError:
        return []


def _of_app(p: Path) -> bool:
    """A folder of a plugin's own files (bibcat/files/<account>, pdfcat/<account>), and nothing else in it"""
    inside = [x for x in _inside(p) if not x.name.startswith('.')]
    return bool(inside) and all(x.is_dir() and (x.name.isdigit() or x.name == 'files') for x in inside)


def _backups(p: Path) -> bool:
    inside = _inside(p)
    return bool(inside) and all(x.name == 'state.json' or x.name.startswith('backup-') for x in inside)


def _blocks(root: Path, accounts):
    """In a folder of the store's blocks (a disk's root, maybe), each account's own: a folder by its number, with only <aa> folders in it"""
    for uid in accounts:
        p = root / str(uid)
        inside = _inside(p)
        if inside and all(HEX2.match(x.name) for x in inside):
            _only(p)


def numbers(config, apps=(), backup: str = '') -> list:
    """The accounts' numbers the folders on the disk are called by, whoever is there now: the plugins' (bibcat/files/<number>,
    pdfcat/<number>) and the store's blocks (only <aa> folders in it: a folder the person chose may have others called by a number)"""
    number = lambda p: int(p.name) if re.match(r'^[1-9][0-9]{0,8}$', p.name) and p.is_dir() else 0
    out = [number(p) for at in {config.data_dir, config.db_path.parent} for app in apps for folder in (at / app, at / app / 'files') for p in _inside(folder)]
    for root in {config.store_path, *([Path(backup)] if backup else [])}:
        out += [number(p) for p in _inside(root) if number(p) and (inside := _inside(p)) and all(HEX2.match(x.name) for x in inside)]
    return out


def narrow(config, apps=(), backup: str = '', accounts=()):
    """What this server made before it kept it to itself, narrowed: once (remembered in the data folder), so access given since, on purpose,
    stays. Only what's known for its own by its name and what's in it; never a folder the person chose"""
    if os.name != 'posix' or (config.data_dir / DONE).exists():
        return
    data, db = config.data_dir, config.db_path
    for folder in {data, db.parent}:
        for p in _inside(folder):
            if p.name.startswith(db.name) or (folder == data and p.name in ('store', 'config.toml', f'{config.name}-server.log')) \
                    or (p.name == 'backups' and _backups(p)) or (p.name in apps and _of_app(p)):
                _only(p)
    ours = {'backups', 'store', 'config.toml', f'{config.name}-server.log', *apps}
    if not [p for p in _inside(data) if not (p.name in ours or p.name.startswith((db.name, '.')))]:
        _only(data)
    for root in {config.store_path, *([Path(backup)] if backup else [])}:
        _blocks(root, accounts)
    try:
        (data / DONE).write_text('What an earlier version left readable by others was narrowed. Delete this file to have it done again at the next start.\n')
    except OSError:
        pass
