"""Tidying up and backups: made now and then, listed, downloaded, deleted, put back."""
import asyncio
import gzip
import json
import os
import re
import secrets
import shutil
import socket
import tempfile
import threading
import time
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from .. import __version__, auth, hangul, tailscale, totp, updates  # noqa: F401
from ..limits import *  # noqa: F401,F403


def install(c):
    app = c.app
    config = c.config
    db = c.db
    log = c.log
    need_admin = c.need_admin
    notify = c.notify
    sync_head = c.sync_head
    tidy = c.tidy

    # Backups: a copy of the database now and then (backup_hours, the admin page's; 0: none), in a folder beside it
    # (backups/), the last backup_keep of them kept; one made by hand, or before putting one back, kept until deleted.
    # Each gzipped (.db.gz; ones from before, plain .db, still listed and put back). An automatic one that would hold
    # nothing new (the data the same as in the newest backup there) isn't made: that it was looked at and skipped is
    # kept (backups/state.json, beside them: not in the database, which a restore replaces) and said on the admin
    # page, by the backup it's the same as, so a backup skipped is told from one missed. Listed on the admin page, to
    # download, delete, or put back.
    BACKUP_NAME = re.compile(r'^backup-\d{8}-\d{6}(?:-(?P<n>\d+))?-(auto|manual|before)\.db(?:\.gz)?$')
    backups_dir = lambda: Path(db.path).parent / 'backups'

    def backup_state() -> dict:
        try:
            return json.loads((backups_dir() / 'state.json').read_text())
        except (OSError, ValueError):
            return {}

    def save_backup_state(state: dict):
        f = backups_dir() / 'state.json'
        part = f.with_suffix('.part')
        part.write_text(json.dumps(state))
        part.replace(f)

    def backups() -> list:
        folder = backups_dir()
        out = []
        for f in folder.glob('backup-*.db*') if folder.is_dir() else []:
            m = BACKUP_NAME.match(f.name)
            if m:
                st = f.stat()
                out.append({'name': f.name, 'kind': m.group(2), 'bytes': st.st_size, 'at': st.st_mtime, 'n': int(m.group('n') or 1)})
        out.sort(key=lambda b: (b['at'], b['name'][:22], b.pop('n')), reverse=True)  # (made in the same second: by their number)
        skipped = backup_state().get('skipped')
        for b in out:  # (the one an automatic backup skipped was the same as: when that was)
            if skipped and skipped.get('same') == b['name']:
                b['unchanged'] = skipped['at']
        return out

    def make_backup(kind: str, fp: str | None = None) -> str:
        folder = backups_dir()
        folder.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime('%Y%m%d-%H%M%S')
        name, n = f'backup-{stamp}-{kind}.db.gz', 1
        while (folder / name).exists():
            n += 1
            name = f'backup-{stamp}-{n}-{kind}.db.gz'
        raw, part = folder / f'{name}.raw', folder / f'{name}.part'  # (whole, or not there: never listed half written)
        try:
            db.backup_to(raw)
            with open(raw, 'rb') as src, gzip.open(part, 'wb', compresslevel=6) as dst:
                shutil.copyfileobj(src, dst)
            part.replace(folder / name)
        finally:
            raw.unlink(missing_ok=True)
            part.unlink(missing_ok=True)
        state = backup_state()
        prints = state.get('prints', {})
        prints[name] = fp or db.fingerprint()
        keep = int(db.setting('backup_keep') or 14)
        for b in [b for b in backups() if b['kind'] == 'auto'][keep:]:
            (folder / b['name']).unlink(missing_ok=True)
        there = {b['name'] for b in backups()}
        state['prints'] = {k: v for k, v in prints.items() if k in there}
        state.pop('skipped', None)  # (a backup made: the newest, nothing skipped since)
        save_backup_state(state)
        return name

    def backup_due():
        hours = float(db.setting('backup_hours') or 0)
        if hours <= 0:
            return
        state = backup_state()
        listed = backups()
        last = max([next((b['at'] for b in listed if b['kind'] == 'auto'), 0), (state.get('skipped') or {}).get('at', 0)])
        if time.time() - last < hours * 3600 - 60:  # (a minute's leeway: the hourly look a little early)
            return
        fp = db.fingerprint()
        newest = listed[0]['name'] if listed else None
        if newest and state.get('prints', {}).get(newest) == fp:
            state['skipped'] = {'at': time.time(), 'same': newest}
            save_backup_state(state)
            return
        make_backup('auto', fp)

    def tidy_hourly():
        while True:
            time.sleep(3600)
            try:
                tidy()
            except Exception as e:  # (never the end of it: next hour again)
                print(f'{config.name}: could not tidy up: {e}')
            try:
                backup_due()
            except Exception as e:
                print(f'{config.name}: could not back up: {e}')
    tidy()
    try:
        backup_due()
    except Exception as e:
        print(f'{config.name}: could not back up: {e}')
    threading.Thread(target=tidy_hourly, daemon=True).start()
    if not os.environ.get('CORECAT_NO_UPDATES'):  # (tests: no looking things up on GitHub)
        updates.keep_up()

    @app.get('/api/core/admin/backup')
    def backup(request: Request):
        need_admin(request)
        tmp = Path(tempfile.mkdtemp()) / f'backup-{time.strftime("%Y%m%d-%H%M%S")}.db'
        db.backup_to(tmp)
        # (the copy gone once sent: no copies of everyone's data left lying in the temporary folder)
        return FileResponse(tmp, filename=tmp.name, media_type='application/octet-stream', background=BackgroundTask(shutil.rmtree, tmp.parent, ignore_errors=True))

    # The backups (see make_backup): listed, made now, downloaded, deleted, put back. Putting one back keeps a copy
    # of the database as it was first ('before'), then the account's browsers take the data as it is now
    def backup_file(name: str) -> Path:
        f = backups_dir() / name
        if not BACKUP_NAME.match(name) or not f.is_file():
            raise HTTPException(404, 'no such backup')
        return f

    @app.get('/api/core/admin/backups')
    def list_backups(request: Request):
        need_admin(request)
        return {'backups': backups(), 'folder': str(backups_dir())}

    @app.post('/api/core/admin/backups')
    def new_backup(request: Request):
        me_ = need_admin(request)
        name = make_backup('manual')
        log('backup_made', request, actor=me_, detail=name)
        return {'name': name, **list_backups(request)}

    @app.get('/api/core/admin/backups/{name}')
    def get_backup(name: str, request: Request):
        need_admin(request)
        return FileResponse(backup_file(name), filename=name, media_type='application/octet-stream')

    @app.delete('/api/core/admin/backups/{name}')
    def delete_backup(name: str, request: Request):
        me_ = need_admin(request)
        backup_file(name).unlink(missing_ok=True)
        log('backup_deleted', request, actor=me_, detail=name)
        return list_backups(request)

    @app.post('/api/core/admin/backups/{name}/restore')
    def restore_backup(name: str, request: Request):
        me_ = need_admin(request)
        f = backup_file(name)
        before = make_backup('before')
        tmp = None
        try:
            if f.name.endswith('.gz'):  # (gzipped: put back from it unpacked, in the temporary folder a moment)
                tmp = Path(tempfile.mkdtemp())
                with gzip.open(f, 'rb') as src, open(tmp / 'restore.db', 'wb') as dst:
                    shutil.copyfileobj(src, dst)
                f = tmp / 'restore.db'
            db.restore_from(f)
        except Exception as e:
            raise HTTPException(400, f'could not put it back: {e}')
        finally:
            if tmp:
                shutil.rmtree(tmp, ignore_errors=True)
        log('backup_restored', request, actor=me_, detail=f'{name} (before: {before})')
        # (every account's browsers: the data as it is now, at once (the server's head may be behind theirs: they
        # take the server's, see the extension's syncOnce); its pages, the sign-ins as they now are)
        for r in db.q('select id from users'):
            for x in c.plugins.apps.values():
                if x.sync:
                    notify([r['id']], 'head', {'app': x.name, 'head': sync_head(r['id'], x.name)})
        return {'before': before, **list_backups(request)}
