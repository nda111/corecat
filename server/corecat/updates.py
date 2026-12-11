"""Keeping the server up to date: a newer release on GitHub said on the admin page (looked up once a day); installed
and started again from there, when it was installed with pip; Docker and a working copy update their own way.

The release is the product's (hubcat, which puts corecat together with the apps), not corecat's: the product says
which (see configure)."""
import json
import os
import sys
import threading
import time
import urllib.request
from pathlib import Path

from . import __version__

REPO = ''                         # (the product's repository, its releases tagged vX.Y.Z; none said: none looked up. hubcat's:
PACKAGE = ''                      # configure(repo='nda111/hubcat', package='hubcat-server', version=...)): what pip installs, and from which folder
SUBDIRECTORY = 'server'
VERSION = __version__             # (the product's version: corecat's until it says)
HEADERS = {'User-Agent': 'corecat', 'Accept': 'application/vnd.github+json'}
_cache = {'release': None, 'checked': 0}


def _get(url: str):
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=20) as r:
        return json.loads(r.read())


def configure(repo: str | None = None, package: str | None = None, subdirectory: str | None = None, version: str | None = None):
    """The product's own: where its releases are, what pip installs, its version."""
    global REPO, PACKAGE, SUBDIRECTORY, VERSION
    REPO, PACKAGE = repo or REPO, package or PACKAGE
    SUBDIRECTORY = SUBDIRECTORY if subdirectory is None else subdirectory
    VERSION = version or VERSION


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
    """How this server was installed: 'docker', 'checkout' (a working copy, pip -e) or 'pip'."""
    if Path('/.dockerenv').exists():
        return 'docker'
    here = Path(__file__).resolve()
    if 'site-packages' not in here.parts and 'dist-packages' not in here.parts:
        return 'checkout'
    return 'pip'


def upgrade(tag: str):
    """Install that release with this server's own Python (pip, from GitHub)."""
    if not REPO or not PACKAGE:
        raise RuntimeError('no release to update to: the product says where its releases are (updates.configure)')
    import subprocess
    spec = f'{PACKAGE} @ git+https://github.com/{REPO}@{tag}' + (f'#subdirectory={SUBDIRECTORY}' if SUBDIRECTORY else '')
    r = subprocess.run([sys.executable, '-m', 'pip', 'install', '--upgrade', spec], capture_output=True, text=True, timeout=900)
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout).strip().splitlines()[-1] if (r.stderr or r.stdout).strip() else 'pip failed')


def restart(delay=1.0):
    """Start again as it was started (in a moment: the answer that said so goes out first)."""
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
