"""The disks of the server's computer, for the admin page to choose where the files are kept (the folder then: storage/move.py).
Each: where it's mounted, its size and free room, whether the server can write there, whether it's removable, and whether it's
there when the computer starts (Linux: in /etc/fstab; one plugged in by hand isn't). Nothing but what's mounted; no snaps, boot
partitions or memory."""
import os
import shutil
import sys
from pathlib import Path

REAL = {'ext2', 'ext3', 'ext4', 'xfs', 'btrfs', 'zfs', 'f2fs', 'ntfs', 'ntfs3', 'fuseblk', 'vfat', 'exfat', 'nfs', 'nfs4', 'cifs', 'smb3', 'apfs', 'hfsplus'}
SKIP = ('/boot', '/snap', '/var/lib/docker', '/run', '/efi')


def _unescape(s: str) -> str:
    return s.replace('\\040', ' ').replace('\\011', '\t').replace('\\134', '\\')


def _removable(dev: str) -> bool:
    """A disk that can be pulled out: the kernel says so, or it's on USB"""
    try:
        at = Path('/sys/class/block') / Path(os.path.realpath(dev)).name
        real = at.resolve()
        if '/usb' in str(real):
            return True
        for p in (real, real.parent):
            f = p / 'removable'
            if f.is_file():
                return f.read_text().strip() == '1'
    except OSError:
        pass
    return False


def _linux() -> list:
    try:
        fstab = {_unescape(l.split()[1]) for l in Path('/etc/fstab').read_text().splitlines() if l.strip() and not l.lstrip().startswith('#') and len(l.split()) > 1}
    except OSError:
        fstab = set()
    out, seen = [], set()
    for line in Path('/proc/self/mounts').read_text().splitlines():
        dev, at, fs, *_ = line.split()
        at = _unescape(at)
        if fs not in REAL or dev in seen or any(at == s or at.startswith(s + '/') for s in SKIP if not at.startswith('/run/media/')):
            continue
        seen.add(dev)  # (the first place a disk is mounted at: the rest are the same disk again)
        out.append({'mount': at, 'removable': _removable(dev), 'at_start': at == '/' or at in fstab})
    return out


def _mac() -> list:
    vols = [p for p in Path('/Volumes').iterdir() if p.is_dir() and not p.is_symlink()] if Path('/Volumes').is_dir() else []
    return [{'mount': '/', 'removable': False, 'at_start': True}] + [{'mount': str(p), 'removable': True, 'at_start': False} for p in vols]


def _windows() -> list:
    import ctypes
    k, out = ctypes.windll.kernel32, []
    for i, c in enumerate('ABCDEFGHIJKLMNOPQRSTUVWXYZ'):
        if k.GetLogicalDrives() >> i & 1:
            kind = k.GetDriveTypeW(f'{c}:\\')  # (2 removable, 3 fixed, 4 network)
            if kind in (2, 3, 4):
                out.append({'mount': f'{c}:\\', 'removable': kind == 2, 'at_start': kind == 3})
    return out


def _writable_parent(p: Path) -> bool:
    while not p.exists() and p != p.parent:
        p = p.parent
    return os.access(p, os.W_OK)


def disks(home: Path, now: Path, name: str) -> list:
    """`home`: where the files are kept unless moved (its disk: that folder is the one offered); `now`: where they are. Each disk with
    the folder it would be (`folder`), and whether the files are on it now (`current`)"""
    found = _linux() if sys.platform.startswith('linux') else _mac() if sys.platform == 'darwin' else _windows() if os.name == 'nt' else []

    def holding(p: Path) -> str | None:
        p = str(p.resolve())
        fit = [d['mount'] for d in found if p == d['mount'] or p.startswith(d['mount'].rstrip('/\\') + os.sep)]
        return max(fit, key=len) if fit else None
    at_home, at_now, out = holding(home), holding(now), []
    for d in found:
        try:
            u = shutil.disk_usage(d['mount'])
        except OSError:
            continue
        folder = home if d['mount'] == at_home else Path(d['mount']) / f'{name}-files'
        out.append({**d, 'size': u.total, 'free': u.free, 'folder': str(folder), 'current': d['mount'] == at_now, 'writable': _writable_parent(folder)})
    return sorted(out, key=lambda d: (not d['current'], -d['size']))
