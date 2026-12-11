"""Sync: each account's data, kept here, passed between its browsers."""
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
    body = c.body
    db = c.db
    notify = c.notify
    ops_of = c.ops_of
    notify_admins = c.notify_admins
    related = c.related
    sync_head = c.sync_head
    sync_user = c.sync_user

    # ---------- sync: each account's data, kept here, passed between its browsers ----------
    # The server keeps what the browsers send in the order it came (numbered: seq) and hands it on; it doesn't
    # read it (the extension applies changes, the same way in every browser, in this order). A change is
    # known by its id: sent twice (an answer lost on the way), it's kept once. Now and then a browser sends a
    # whole copy (a snapshot) up to a number; changes long before it are let go.

    def sync_ops_after(uid, name, after, limit=1000):
        rows = db.q('select seq, op_id, device, body from sync_ops where user_id = ? and app = ? and seq > ? order by seq limit ?', uid, name, after, limit)
        return [{'seq': r['seq'], 'id': r['op_id'], 'device': r['device'], 'body': json.loads(r['body'])} for r in rows]

    # (each app with sync=True: its own copy of these, under /api/<app>/sync/, its data apart from the others')
    def mount(name):
        @app.get(f'/api/{name}/sync/state')
        def sync_state(request: Request):
            """Everything to start from: the latest copy (none yet: null) and the changes after it."""
            u = sync_user(request)
            snap = db.one('select seq, body, at from sync_snapshots where user_id = ? and app = ?', u['id'], name)
            after = snap['seq'] if snap else 0
            return {'snapshot': {'seq': snap['seq'], 'at': snap['at'], 'body': json.loads(snap['body'])} if snap else None,
                    'ops': sync_ops_after(u['id'], name, after, 100000), 'head': sync_head(u['id'], name)}

        @app.get(f'/api/{name}/sync/ops')
        def sync_since(request: Request, after: int = 0):
            """The changes after a number (`more`: there are yet more after these). Too far behind, before the
            oldest kept: `reload`, start again from the copy."""
            u = sync_user(request)
            oldest = db.one('select min(seq) n from sync_ops where user_id = ? and app = ?', u['id'], name)['n']
            snap = db.one('select seq from sync_snapshots where user_id = ? and app = ?', u['id'], name)
            if snap and after < snap['seq'] and (oldest is None or after < oldest - 1):
                return {'reload': True, 'head': sync_head(u['id'], name)}
            ops = sync_ops_after(u['id'], name, after)
            return {'ops': ops, 'head': sync_head(u['id'], name), 'more': len(ops) == 1000}

        @app.post(f'/api/{name}/sync/ops')
        async def sync_push(request: Request):
            """Changes from a browser, in its order: each kept once (its id), numbered after the rest. What came
            back: the numbers each got (a change kept before: its number then)."""
            u = sync_user(request)
            data = await body(request)
            device = str(data.get('device', ''))[:64]
            ops = ops_of(data)
            acked = []
            with db.lock:
                seq = sync_head(u['id'], name)
                for o in ops:
                    oid = str(o.get('id', ''))[:64]
                    if not oid or 'body' not in o:
                        continue
                    had = db.one('select seq from sync_ops where user_id = ? and app = ? and op_id = ?', u['id'], name, oid)
                    if had:
                        acked.append({'id': oid, 'seq': had['seq']})
                        continue
                    seq += 1
                    db.run('insert into sync_ops (user_id, app, seq, op_id, device, at, body) values (?, ?, ?, ?, ?, ?, ?)',
                           u['id'], name, seq, oid, device, time.time(), json.dumps(o['body'], separators=(',', ':')))
                    acked.append({'id': oid, 'seq': seq})
            notify([u['id']], 'head', {'app': name, 'head': sync_head(u['id'], name)})
            # (the look changed: its colour, where the account is shown)
            if any('"o":"look"' in json.dumps(o.get('body'), separators=(',', ':')) for o in ops):
                notify([u['id']], 'me')
                notify_admins()
                notify(related(u['id']), 'shares')
            return {'acked': acked, 'head': sync_head(u['id'], name)}

        @app.put(f'/api/{name}/sync/snapshot')
        async def sync_snapshot(request: Request):
            """A whole copy, as it stands after change number `seq` (the first, with nothing kept yet: seq 0, the
            browser's own data to start from). An older one than kept: refused. Changes long before it go."""
            u = sync_user(request)
            data = await body(request)
            seq = data.get('seq')
            if not isinstance(seq, int) or seq < 0 or seq > sync_head(u['id'], name) or not isinstance(data.get('body'), dict):
                raise HTTPException(400, 'bad snapshot')
            with db.lock:
                have = db.one('select seq from sync_snapshots where user_id = ? and app = ?', u['id'], name)
                if have and seq < have['seq']:
                    raise HTTPException(409, 'an older copy than kept')
                # (a browser's own data to start from, `first`: only while there's nothing here yet; two browsers
                # starting the same account at once, the other one takes this one's)
                if data.get('first') and (have or sync_head(u['id'], name)):
                    raise HTTPException(409, 'there is data here already')
                db.run('insert into sync_snapshots (user_id, app, seq, at, body) values (?, ?, ?, ?, ?) on conflict(user_id, app) do update set seq = excluded.seq, at = excluded.at, body = excluded.body',
                       u['id'], name, seq, time.time(), json.dumps(data['body'], separators=(',', ':')))
                db.run('delete from sync_ops where user_id = ? and app = ? and seq <= ?', u['id'], name, seq - SYNC_KEEP_OPS)
            if data.get('first'):
                notify([u['id']], 'head', {'app': name, 'head': sync_head(u['id'], name)})
            return {'ok': True, 'seq': seq}

    for a in c.plugins.apps.values():
        if a.sync:
            mount(a.name)
