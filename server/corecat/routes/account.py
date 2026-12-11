"""An account's own settings: two-step sign-in, its name and photo, where it is signed in."""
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
    accounts_of = c.accounts_of
    app = c.app
    body = c.body
    clean_name = c.clean_name
    config = c.config
    db = c.db
    log = c.log
    need_user = c.need_user
    fire = c.fire
    public = c.public
    with_password = c.with_password

    # ---------- two-step sign-in (optional: each account turns it on, or not) ----------
    @app.post('/api/core/me/2fa/start')
    async def twofa_start(request: Request):
        u = await with_password(request)  # (the password first: a session left open can't lock its owner out with a phone of its own)
        secret = totp.new_secret()
        db.run('update users set totp_pending = ? where id = ?', secret, u['id'])
        issuer = f'{config.name} ({request.url.hostname})'
        link = totp.uri(secret, u['username'], issuer)
        return {'secret': secret, 'uri': link, 'qr': totp.qr_svg(link)}

    @app.post('/api/core/me/2fa/confirm')
    async def twofa_confirm(request: Request):
        u = need_user(request)
        step = totp.check(u['totp_pending'], (await body(request)).get('code', ''))
        if not u['totp_pending'] or not step:
            raise HTTPException(400, 'wrong code')
        codes = totp.new_recovery()
        db.run('update users set totp_secret = totp_pending, totp_pending = null, totp_step = ?, recovery = ? where id = ?',
               step, json.dumps([totp.hash_code(c) for c in codes]), u['id'])
        log('twofa_on', request, user=u)
        return {'recovery': codes}

    @app.post('/api/core/me/2fa/off')
    async def twofa_off(request: Request):
        u = await with_password(request)
        db.run('update users set totp_secret = null, totp_pending = null, totp_step = null, recovery = null where id = ?', u['id'])
        log('twofa_off', request, user=u)
        return {'ok': True}

    @app.post('/api/core/me/2fa/recovery')
    async def twofa_recovery(request: Request):
        u = await with_password(request)
        if not u['totp_secret']:
            raise HTTPException(409, 'two-step sign-in is off')
        codes = totp.new_recovery()
        db.run('update users set recovery = ? where id = ?', json.dumps([totp.hash_code(c) for c in codes]), u['id'])
        log('recovery_new', request, user=u)
        return {'recovery': codes}

    @app.put('/api/core/me/name')
    async def set_name(request: Request):
        u = need_user(request)
        db.run('update users set name = ? where id = ?', clean_name((await body(request)).get('name')), u['id'])
        return public(db.one('select * from users where id = ?', u['id']))

    # A profile photo: a small image (the page makes it 256 px square) as a data: URL; shown to who's signed in
    AVATAR = re.compile(r'^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$')

    @app.put('/api/core/me/avatar')
    async def set_avatar(request: Request):
        u = need_user(request)
        image = str((await body(request)).get('image', ''))
        if len(image) > 60000 or not AVATAR.match(image):
            raise HTTPException(400, 'not an image')
        db.run('update users set avatar = ?, avatar_at = ? where id = ?', image, time.time(), u['id'])
        return public(db.one('select * from users where id = ?', u['id']))

    @app.delete('/api/core/me/avatar')
    def remove_avatar(request: Request):
        u = need_user(request)
        db.run('update users set avatar = null, avatar_at = null where id = ?', u['id'])
        return public(db.one('select * from users where id = ?', u['id']))

    @app.get('/api/core/users/{uid}/avatar')
    def avatar(uid: int, request: Request):
        if not any(u for _, u in accounts_of(request)):  # (any account signed in here: the sign-in page shows them)
            raise HTTPException(401, 'not signed in')
        row = db.one('select avatar from users where id = ?', uid)
        if not row or not row['avatar']:
            raise HTTPException(404)
        head, data = row['avatar'].split(',', 1)
        import base64
        # (its address changes with it: kept a long while)
        return Response(base64.b64decode(data), media_type=head[5:].split(';')[0], headers={'Cache-Control': 'private, max-age=31536000, immutable'})

    # Where this account is signed in: each sign-in (device), from where, since when, last used; one can be
    # signed out of from here (this one: by signing out)
    @app.get('/api/core/me/sessions')
    def my_sessions(request: Request):
        u = need_user(request)
        mine = auth.token_hash(request.cookies.get(auth.COOKIE, ''))
        rows = db.q('select * from sessions where user_id = ? and expires_at > ? order by coalesce(last_seen, created_at) desc', u['id'], time.time())
        # (`kind`: a browser signed in here (cookie), or a token given to a hub (`client`: which; `apps`: for which, none: all))
        return {'sessions': [{'id': r['token'][:16], 'current': r['token'] == mine, 'kind': r['kind'], 'client': r['client'] or '',
                 'apps': json.loads(r['apps']) if r['apps'] else None, 'agent': r['agent'] or '', 'ip': r['ip'] or '',
                 'created_at': r['created_at'], 'last_seen': r['last_seen'] or r['created_at']} for r in rows]}

    @app.delete('/api/core/me/sessions/{sid}')
    def end_my_session(sid: str, request: Request):
        u = need_user(request)
        mine = auth.token_hash(request.cookies.get(auth.COOKIE, ''))
        if len(sid) != 16 or mine.startswith(sid):
            raise HTTPException(400, 'not that one')
        gone = db.one('select agent, ip from sessions where user_id = ? and substr(token, 1, 16) = ?', u['id'], sid)
        db.run('delete from sessions where user_id = ? and substr(token, 1, 16) = ?', u['id'], sid)
        if gone:
            log('session_ended', request, user=u, detail=f"{gone['ip'] or ''} {gone['agent'] or ''}".strip())
        fire('session_ended', u['id'])  # (the apps told: tabcat's list of browsers, say, everywhere at once)
        return {'ok': True}

    @app.post('/api/core/me/logout-others')
    def logout_others(request: Request):
        u = need_user(request)
        db.run('delete from sessions where user_id = ? and token != ?', u['id'], auth.token_hash(request.cookies.get(auth.COOKIE, '')))
        log('logout_others', request, user=u)
        return {'ok': True}
