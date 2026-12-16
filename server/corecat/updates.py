"""Keeping the server up to date: a newer release on GitHub said on the admin page (looked up once a day); installed
and started again from there, when it was installed with pip or as a uv tool (hubcat's installers); Docker and a working
copy update their own way.

The release is the product's (hubcat, which puts corecat together with the apps), not corecat's: the product says
which (see configure). It's installed from the release's own list of wheels (requirements.txt on the GitHub release:
`<name> @ <the wheel's address on that release>`), never from git (a wheel can carry what git hasn't, a site's build) and
never by name from PyPI (where these names aren't ours)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

from . import __version__

REPO = ''                         # (the product's repository, its releases tagged vX.Y.Z; none said: none looked up. hubcat's:
PACKAGE = ''                      # configure(repo='nda111/hubcat', package='hubcat-server', version=...)): what's installed
REQUIREMENTS = 'requirements.txt' # (the release's list of its wheels, a file on it)
REINSTALL = ''                    # (where it can't update itself (a uv tool on Windows): the product's installer, run again)
VERSION = __version__             # (the product's version: corecat's until it says)
HEADERS = {'User-Agent': 'corecat', 'Accept': 'application/vnd.github+json'}
_cache = {'release': None, 'checked': 0}


def _get(url: str):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=20) as r:
        return json.loads(r.read())


def configure(repo: str | None = None, package: str | None = None, version: str | None = None, requirements: str | None = None,
              reinstall: str | None = None, subdirectory: str | None = None):
    """The product's own: where its releases are, what's installed, its version, the list of wheels on each release, and the
    command that runs its installer again. (`subdirectory`: 1.0.0's, from git; no longer used)"""
    global REPO, PACKAGE, VERSION, REQUIREMENTS, REINSTALL
    REPO, PACKAGE = repo or REPO, package or PACKAGE
    VERSION = version or VERSION
    REQUIREMENTS, REINSTALL = requirements or REQUIREMENTS, reinstall or REINSTALL


TAG = 'v'  # (the releases' tags: v1.0.0)


def newest_tag(releases, prefix: str) -> str | None:
    """Of a list of GitHub releases, the newest published one tagged with that prefix."""
    tags = [r.get('tag_name') or '' for r in releases if not r.get('draft') and not r.get('prerelease')]
    tags = [t for t in tags if t.startswith(prefix) and t[len(prefix):][:1].isdigit()]
    return max(tags, key=_parts, default=None)


def latest_release(max_age=6 * 3600) -> str | None:
    """The newest release's tag (v1.2.0), looked up at most every few hours."""
    if not REPO:
        return _cache['release']  # (no product said where its releases are: none looked up)
    if time.time() - _cache['checked'] > max_age:
        try:
            _cache['release'] = newest_tag(_get(f'https://api.github.com/repos/{REPO}/releases?per_page=50'), TAG)
        except Exception:
            pass  # (offline: as it was)
        _cache['checked'] = time.time()
    return _cache['release']


def shown(tag: str | None) -> str | None:
    """A release's tag as said to people: server-v1.2.0 -> v1.2.0."""
    return tag and 'v' + tag.split('-v')[-1].lstrip('v')


def known_release() -> str | None:
    """The newest release as last looked up (in the background: see keep_up), without waiting on GitHub."""
    return _cache['release']


def _parts(v: str):
    out = []
    for p in v.split('-v')[-1].lstrip('v').split('.')[:3]:
        digits = ''.join(c for c in p if c.isdigit())
        out.append(int(digits or 0))
    return tuple(out + [0] * (3 - len(out)))


def newer(tag: str | None) -> bool:
    """Is that release newer than this server? (1.1.0.dev0 counts as before 1.1.0)"""
    if not tag:
        return False
    mine, theirs = _parts(VERSION), _parts(tag)
    return theirs > mine or (theirs == mine and 'dev' in VERSION)


def install_kind() -> str:
    """How this server was installed: 'docker', 'checkout' (a working copy, pip -e), 'uv-tool' (uv tool install: hubcat's
    installers; its environment has no pip) or 'pip'."""
    if Path('/.dockerenv').exists():
        return 'docker'
    here = Path(__file__).resolve()
    if 'site-packages' not in here.parts and 'dist-packages' not in here.parts:
        return 'checkout'
    if (Path(sys.prefix) / 'uv-receipt.toml').exists():
        return 'uv-tool'
    return 'pip'


def updatable() -> bool:
    """Can it install a release and start again by itself? (A uv tool on Windows can't: its running .exe can't be replaced.
    The admin page says to run the installer again.)"""
    kind = install_kind()
    return kind == 'pip' or (kind == 'uv-tool' and os.name != 'nt')


def requirements_url(tag: str) -> str:
    return f'https://github.com/{REPO}/releases/download/{tag}/{REQUIREMENTS}'


def find_uv() -> str | None:
    """uv: on PATH, or where its installer puts it (a service's PATH may lack it)."""
    home = Path.home() / '.local' / 'bin' / ('uv.exe' if os.name == 'nt' else 'uv')
    return shutil.which('uv') or (str(home) if home.exists() else None)


def _run(cmd: list[str], what: str):
    # (what's installed is read by whoever runs it, not only by who installed it: not the server's own umask, see private.py)
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=900, **({'umask': 0o022} if os.name == 'posix' else {}))
    if r.returncode:
        out = (r.stderr or r.stdout).strip()
        raise RuntimeError(out.splitlines()[-1] if out else f'{what} failed')


def upgrade(tag: str):
    """Install that release's wheels, as this server was installed: pip in its own Python, or uv tool install."""
    if not REPO or not PACKAGE:
        raise RuntimeError('no release to update to: the product says where its releases are (updates.configure)')
    url = requirements_url(tag)
    if install_kind() != 'uv-tool':
        return _run([sys.executable, '-m', 'pip', 'install', '--upgrade', '-r', url], 'pip')
    uv = find_uv()
    if not uv:
        raise RuntimeError('uv was not found (on PATH, or in ~/.local/bin)')
    with tempfile.TemporaryDirectory() as d:
        listed = Path(d) / REQUIREMENTS
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'corecat'}), timeout=60) as r:
            listed.write_bytes(r.read())
        py = f'{sys.version_info.major}.{sys.version_info.minor}'  # (the same Python it runs on now)
        _run([uv, 'tool', 'install', '--force', '--python', py, '--with-requirements', str(listed), PACKAGE], 'uv tool install')


def restart(delay=1.0):
    """Start again as it was started (in a moment: the answer that said so goes out first). The same process (execv), so a
    systemd service or a launchd agent goes on watching it."""
    def go():
        time.sleep(delay)
        os.execv(sys.executable, getattr(sys, 'orig_argv', [sys.executable] + sys.argv))
    threading.Thread(target=go, daemon=True).start()


def keep_up():
    """Once a day: the newest release looked up (in the background)."""
    def loop():
        time.sleep(5)  # (not while starting)
        while True:
            latest_release(max_age=0)
            time.sleep(24 * 3600)
    threading.Thread(target=loop, daemon=True).start()
