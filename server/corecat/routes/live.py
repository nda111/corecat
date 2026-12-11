"""Live: open pages told at once when what they show changes (server-sent events)."""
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
    LISTENERS = c.LISTENERS
    STREAMS = c.STREAMS
    STREAMS_FROM = c.STREAMS_FROM
    accounts_of = c.accounts_of
    app = c.app
    client = c.client
    db = c.db
    listeners = c.listeners
    need_user = c.need_user
    notify = c.notify
    notify_admins = c.notify_admins
    related = c.related
    streams_from = c.streams_from
    sync_head = c.sync_head
    user_of = c.user_of

    @app.middleware('http')
    async def live(request: Request, call_next):
        response = await call_next(request)
        path = request.url.path
        if request.method in ('POST', 'PUT', 'PATCH', 'DELETE') and path.startswith('/api/core/') and not path.startswith('/api/core/sync/'):
            uids = set(getattr(request.state, 'touched', ()))
            if m := re.match(r'^/api/core/admin/users/(\d+)', path):
                uids.add(int(m.group(1)))
            if getattr(request.state, 'everyone', False):
                uids = set(listeners)
            notify(uids, 'me')
            notify_admins()
            c.bus_sweep()  # (a sign-in or a token ended, a password changed, an account turned off: off the bus at once)
            # (an account changed, its name, photo, 2FA...: whoever lists it, its shares' members and mail, told too)
            if path.startswith('/api/core/me') or path.startswith('/api/core/admin/users'):
                for uid in uids:
                    notify(related(uid), 'shares')
        return response

    async def live_events(request: Request):
        """The stream: `head` at once (and whenever it moves on), `me` and `admin` as they come; a comment now and
        then, so nothing on the way closes it for being quiet. Closed after a few minutes, or once signed out
        (the browser connects again by itself; signed out, it's refused, and the page finds out)."""
        import asyncio
        u = need_user(request)
        mine = listeners.setdefault(u['id'], set())
        who = client(request)
        if len(mine) >= LISTENERS or streams_from.get(who, 0) >= STREAMS_FROM or sum(streams_from.values()) >= STREAMS:
            raise HTTPException(429, 'too many listening')
        streams_from[who] = streams_from.get(who, 0) + 1
        q = asyncio.Queue(maxsize=50)
        q.loop = asyncio.get_running_loop()  # (for notify, from other threads)
        # (and the browser's other accounts, signed in beside it: one of them changed, `accounts`, for the list of them)
        uids = [u['id']] + [o['id'] for _, o in accounts_of(request)[1:] if o]
        for uid in uids:
            listeners.setdefault(uid, set()).add(q)

        def line(kind, data=None):
            return f'event: {kind}\ndata: {json.dumps(data if data is not None else {})}\n\n'

        async def stream():
            try:
                # (each sync app's latest change: {app, head}; and again whenever one moves on)
                yield 'retry: 3000\n' + ''.join(line('head', {'app': a.name, 'head': sync_head(u['id'], a.name)}) for a in c.plugins.apps.values() if a.sync)
                end = time.time() + 300
                while time.time() < end:
                    try:
                        items = [await asyncio.wait_for(q.get(), 20)]
                        while not q.empty():
                            items.append(q.get_nowait())
                        # (this sign-in ended meanwhile, signed out of from another device say: told at once,
                        # 'gone', for its pages to show the sign-in, rather than at the next look 20 seconds on)
                        if not auth.session_user(db, request.cookies.get(auth.COOKIE), touch=False):
                            yield line('gone')
                            break
                        # (several at once: each kind once, the latest (`head`: each app's))
                        latest = {}
                        for kind, data, uid in items:
                            if uid != u['id']:
                                if kind != 'me':
                                    continue  # (another's sync, or admin: not this one's)
                                kind = 'accounts'
                            latest[(kind, data['app']) if kind == 'head' else kind] = (kind, data)
                        for kind, data in latest.values():
                            if kind == 'admin' and not db.one('select admin from users where id = ?', u['id'])['admin']:
                                continue
                            yield line(kind, data if kind == 'head' else None)
                    except asyncio.TimeoutError:
                        if await request.is_disconnected() or not user_of(request):
                            break
                        yield ': still here\n\n'
            finally:
                for uid in uids:
                    listeners.get(uid, set()).discard(q)
                if streams_from.get(who, 0) <= 1:
                    streams_from.pop(who, None)
                else:
                    streams_from[who] -= 1

        return StreamingResponse(stream(), media_type='text/event-stream', headers={**NO_STORE, 'X-Accel-Buffering': 'no'})

    app.get('/api/core/live')(live_events)
