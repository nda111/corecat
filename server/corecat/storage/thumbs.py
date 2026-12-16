"""Small pictures of what's in the storage, for a files app's grid (dbcat's): an image made small, a PDF's first page. Made by the
server in the background (after an upload, and by the hourly upkeep for any missed), one per object (a file's content: never
changed, so never made again), kept beside the store as WebP, 512 px at most each way. None for a locked file (the server can't read
it), nor for videos (that would take ffmpeg) or anything else.

What's read is anyone's upload: a picture or a PDF may be made to break what reads it. So each is read in a process of its own (this
module, run as `python -m corecat.storage.thumbs`), with a time limit and, where the system has it, a memory limit; only the formats
named are read (JPEG, PNG, GIF, WebP; PDF), a picture too big (more than 50 megapixels) isn't, and one that fails is marked, not
tried again. The server only ever sees the small WebP it wrote, or nothing."""
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

SIDE = 512
IMAGES = {'image/jpeg', 'image/png', 'image/gif', 'image/webp'}
MOST = 300 * 1024 * 1024          # (bigger: no picture)
PIXELS = 50_000_000
SECONDS = 20
MEMORY = 1024 * 1024 * 1024
EXT = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf'}


def kind_of(o: dict, name: str = '') -> str | None:
    """'image', 'pdf', or None: what kind of picture an object gets"""
    if o['locked'] or o['size'] > MOST or o['size'] == 0:
        return None
    t = (o['type'] or '').split(';')[0].strip().lower() or EXT.get(Path(name or '').suffix.lower(), '')
    return 'image' if t in IMAGES else 'pdf' if t == 'application/pdf' else None


def folder(store) -> Path:
    return Path(store.thumbs)


def path_of(store, account: int, oid: str) -> Path:
    return folder(store) / str(int(account)) / f'{oid}.webp'


def has(store, account: int, oid: str) -> bool:
    return path_of(store, account, oid).is_file()


def make(store, o: dict, name: str = '') -> bool:
    """The object's picture, made (if it gets one and hasn't one, nor failed before): whether there's one now"""
    kind = kind_of(o, name)
    out = path_of(store, o['account'], o['id'])
    failed = out.with_suffix('.none')
    if kind is None or out.is_file() or failed.is_file():
        return out.is_file()
    out.parent.mkdir(parents=True, exist_ok=True)
    import json
    with tempfile.TemporaryDirectory(prefix='corecat-thumb-') as tmp:
        src, dst = Path(tmp) / 'in', Path(tmp) / 'out.webp'
        with open(src, 'wb') as f:
            for h, _ in json.loads(o['blocks']):
                f.write(store.blocks.get(o['account'], h))
        ok = _run(kind, src, dst)
        if ok is None:
            return False  # (no reader here at all: nothing marked, tried again once there is)
        if ok and dst.is_file() and 0 < dst.stat().st_size < 2 * 1024 * 1024:
            os.replace(dst, out)
            return True
    failed.write_bytes(b'')
    return False


def tidy():
    """At start: what a server stopped in the middle of one left in the temporary folder (copies of people's files), if it's this user's
    and over an hour old"""
    for d in Path(tempfile.gettempdir()).glob('corecat-thumb-*'):
        try:
            st = d.lstat()
            if d.is_dir() and not d.is_symlink() and time.time() - st.st_mtime > 3600 and (not hasattr(os, 'getuid') or st.st_uid == os.getuid()):
                shutil.rmtree(d, ignore_errors=True)
        except OSError:
            pass


def _limits():
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (MEMORY, MEMORY))
        resource.setrlimit(resource.RLIMIT_CPU, (SECONDS, SECONDS + 1))
    except Exception:
        pass


_said = set()


def _run(kind: str, src: Path, dst: Path) -> bool | None:
    """Made (True), or this file can't be (False); None: what reads it isn't installed (Pillow, pypdfium2), said once in the log"""
    try:
        r = subprocess.run([sys.executable, '-m', 'corecat.storage.thumbs', kind, str(src), str(dst)], timeout=SECONDS,
                           capture_output=True, preexec_fn=_limits if os.name == 'posix' else None,
                           env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'})
    except (subprocess.TimeoutExpired, OSError):
        return False
    if r.returncode == 3:
        if kind not in _said:
            _said.add(kind)
            print(f'corecat: no small pictures of {kind}s: {r.stderr.decode(errors="replace").strip()[-200:]} (pillow and pypdfium2 are corecat-server\'s: uv sync)')
        return None
    return r.returncode == 0


def missing(store, limit: int = 200) -> dict:
    """The upkeep's part: pictures not made yet, made (`limit` at most); those of objects gone, gone"""
    made = failed = 0
    rows = store.db.q('select o.*, n.name from store_objects o join store_nodes n on n.object = o.id where o.locked = 0 and n.trashed is null '
                      'group by o.id order by o.at desc limit ?', limit * 5)
    for r in rows:
        if made + failed >= limit:
            break
        if kind_of(r, r['name']) is None or has(store, r['account'], r['id']) or path_of(store, r['account'], r['id']).with_suffix('.none').is_file():
            continue
        if make(store, r, r['name']):
            made += 1
        else:
            failed += 1
    gone = 0
    root = folder(store)
    if root.is_dir():
        live = {r['id'] for r in store.db.q('select id from store_objects')}
        for f in root.glob('*/*'):
            if f.stem not in live and time.time() - f.stat().st_mtime > 3600:
                f.unlink(missing_ok=True)
                gone += 1
    return {'made': made, 'failed': failed, 'gone': gone}


# ---------- the process that reads one: python -m corecat.storage.thumbs <image|pdf> <in> <out> ----------
def _main(kind: str, src: str, dst: str):
    try:
        from PIL import Image, ImageOps
        if kind == 'pdf':
            import pypdfium2  # noqa: F401
    except ImportError as e:
        print(f'not installed: {e.name}', file=sys.stderr)
        raise SystemExit(3)
    Image.MAX_IMAGE_PIXELS = PIXELS
    if kind == 'image':
        with Image.open(src, formats=['JPEG', 'PNG', 'GIF', 'WEBP']) as im:
            if im.width * im.height > PIXELS:  # (Pillow itself only warns, up to twice that)
                raise SystemExit(4)
            if im.format == 'JPEG':
                im.draft('RGB', (SIDE * 2, SIDE * 2))
            im.seek(0)
            pic = ImageOps.exif_transpose(im)
            pic.thumbnail((SIDE, SIDE))
            pic = pic.convert('RGBA' if pic.mode in ('RGBA', 'LA', 'P') else 'RGB')
            pic.save(dst, 'WEBP', quality=80, method=4)
    elif kind == 'pdf':
        import pypdfium2 as pdfium
        doc = pdfium.PdfDocument(src)
        try:
            page = doc[0]
            w, h = page.get_size()
            pic = page.render(scale=SIDE / max(w, h, 1)).to_pil()
            pic.thumbnail((SIDE, SIDE))
            pic.convert('RGB').save(dst, 'WEBP', quality=80, method=4)
        finally:
            doc.close()
    else:
        raise SystemExit(2)


if __name__ == '__main__':
    _main(*sys.argv[1:4])
