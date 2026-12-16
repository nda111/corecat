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
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from .. import __version__, auth, hangul, streamed, tailscale, totp, updates  # noqa: F401
from ..limits import *  # noqa: F401,F403


def install(c):
    app = c.app
    body = c.body
    db = c.db
    notify = c.notify
    ops_of = c.ops_of
    sync_head = c.sync_head
    sync_user = c.sync_user

    # ---------- sync: each account's data, kept here, passed between its browsers ----------
    # The server keeps what the browsers send in the order it came (numbered: seq) and hands it on; it doesn't
    # read it (the extension applies changes, the same way in every browser, in this order). A change is
    # known by its id: sent twice (an answer lost on the way), it's kept once. Now and then a browser sends a
    # whole copy (a snapshot) up to a number; changes long before it are let go.

    OPS = ('sync_ops', 'user_id = ? and app = ?')

    # (each app with sync=True: its own copy of these, under /api/<app>/sync/, its data apart from the others')
    def mount(name):
        @app.get(f'/api/{name}/sync/state')
        async def sync_state(request: Request):
            """Everything to start from: the latest copy (none yet: null) and the changes after it."""
            u = sync_user(request)
            return c.as_json(request, u['id'], state_now(u['id']))

        @app.get(f'/api/{name}/sync/ops')
        async def sync_since(request: Request, after: int = 0):
            """The changes after a number (`more`: there are yet more after these). Too far behind, before the
            oldest kept: `reload`, start again from the copy."""
            u = sync_user(request)
            oldest = db.one('select min(seq) n from sync_ops where user_id = ? and app = ?', u['id'], name)['n']
            snap = db.one('select seq from sync_snapshots where user_id = ? and app = ?', u['id'], name)
            if snap and after < snap['seq'] and (oldest is None or after < oldest - 1):
                return {'reload': True, 'head': sync_head(u['id'], name)}
            return c.as_json(request, u['id'], streamed.since(db, *OPS, (u['id'], name), after, sync_head(u['id'], name)))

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

        # ---------- saved: the account's data as it was, before something that could lose it ----------
        # Asked for by the app before a change it can't take back otherwise (a browser's data put in place of the account's, on every
        # device): the copy and the changes after it, as they are now, kept here (so many, so long: see limits.py). Listed, looked at
        # (as /state has it: the app takes it in, or picks from it), deleted. The server doesn't read it, as with the rest.

        def state_now(uid, told=True):
            """The copy and the changes after it, as they are now, as JSON text (`told`: with the head)"""
            snap, head = db.one('select seq, body, at from sync_snapshots where user_id = ? and app = ?', uid, name), sync_head(uid, name)
            yield from streamed.state(db, snap, *OPS, (uid, name), head, end=f',"head":{head}' if told else '')

        @app.post(f'/api/{name}/sync/saved')
        async def sync_save(request: Request):
            u = sync_user(request)
            why = str((await body(request)).get('why', ''))[:40]

            def save():
                with db.lock:
                    head, at, text, size = sync_head(u['id'], name), time.time(), [], 0
                    for piece in state_now(u['id'], told=False):
                        size += len(piece)
                        if size > MAX_SAVED:
                            raise HTTPException(413, 'more than one saved copy holds')
                        text.append(piece)
                    return head, at, db.run('insert into sync_saved (user_id, app, at, seq, why, body) values (?, ?, ?, ?, ?, ?)', u['id'], name, at, head, why, ''.join(text))
            async with c.turn(('saving', u['id']), 1):
                head, at, sid = await run_in_threadpool(save)
                db.run('delete from sync_saved where user_id = ? and app = ? and id not in (select id from sync_saved where user_id = ? and app = ? order by at desc, id desc limit ?)',
                       u['id'], name, u['id'], name, SYNC_SAVED_KEEP)
            return {'id': sid, 'at': at, 'seq': head, 'why': why}

        @app.get(f'/api/{name}/sync/saved')
        def sync_saved_list(request: Request):
            u = sync_user(request)
            rows = db.q('select id, at, seq, why, length(body) size from sync_saved where user_id = ? and app = ? order by at desc, id desc', u['id'], name)
            return {'saved': [dict(r) for r in rows]}

        @app.get(f'/api/{name}/sync/saved/{{sid}}')
        async def sync_saved_one(sid: int, request: Request):
            u = sync_user(request)
            r = db.one('select id, at, seq, why, body from sync_saved where id = ? and user_id = ? and app = ?', sid, u['id'], name)
            if not r:
                raise HTTPException(404, 'no such saved copy')
            said = json.dumps({'id': r['id'], 'at': r['at'], 'seq': r['seq'], 'why': r['why']})
            return c.as_json(request, u['id'], iter([said[:-1] + ',', r['body'][1:]]))

        @app.delete(f'/api/{name}/sync/saved/{{sid}}')
        def sync_saved_drop(sid: int, request: Request):
            u = sync_user(request)
            if not db.one('select 1 from sync_saved where id = ? and user_id = ? and app = ?', sid, u['id'], name):
                raise HTTPException(404, 'no such saved copy')
            db.run('delete from sync_saved where id = ?', sid)
            return {'ok': True}

    for a in c.plugins.apps.values():
        if a.sync:
            mount(a.name)
