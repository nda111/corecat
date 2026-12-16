"""The server's files, its own user's only: passwords' hashes, everyone's data and files are in them, and a computer may have other users.

`mine()` as the server, and the product's command, start: whatever is made from then on is the user's alone (a umask). `narrow()` once at
each start: what an earlier version left readable by others, narrowed. A folder the person chose that holds other things too (a disk's
root, say) keeps its mode: only what the server made in it is narrowed. Nothing of this on Windows, whose own folder for it is private."""
import os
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


def _blocks(root: Path, whole: bool):
    """A folder of the store's blocks: each account's folder in it; itself, if it's only that"""
    try:
        inside = list(root.iterdir())
    except OSError:
        return
    ours = [p for p in inside if p.name.isdigit() or p.name.startswith('.corecat-')]
    for p in ours:
        _only(p)
    if whole or (ours and len(ours) == len(inside)):
        _only(root)


def narrow(config, apps=(), backup: str = ''):
    """What this server keeps: the data folder, the database wherever it is, its backups, the store and its backup"""
    if os.name != 'posix':
        return
    data, db = config.data_dir, config.db_path

    def of_db(p):  # (the database, its -wal and -shm, the copies kept beside it)
        return p.name.startswith(db.name)
    for folder in {data, db.parent}:
        try:
            inside = list(folder.iterdir())
        except OSError:
            continue
        names = {'backups', *(('store', 'config.toml', f'{config.name}-server.log', *apps) if folder == data else ())}
        ours = [p for p in inside if p.name in names or of_db(p)]
        for p in ours:
            _only(p)
        # (its own folder, and nothing else in it)
        if len(ours) == len(inside) or folder == data and len([p for p in inside if not p.name.startswith('.')]) == len([p for p in ours if not p.name.startswith('.')]):
            _only(folder)
    _blocks(config.store_path, not config.store)
    if backup:
        _blocks(Path(backup), False)
