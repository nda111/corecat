"""Signing in and out, signing up, the accounts signed in in a browser, the account itself."""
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
    TICKET_TRIES = c.TICKET_TRIES
    accounts_of = c.accounts_of
    admins = c.admins
    allowed = c.allowed
    app = c.app
    body = c.body
    clean_name = c.clean_name
    client = c.client
    config = c.config
    db = c.db
    log = c.log
    need_user = c.need_user
    no_users = c.no_users
    public = c.public
    set_accounts = c.set_accounts
    sign_in = c.sign_in
    signed_out = c.signed_out
    takeover = c.takeover
    throttle = c.throttle
    tickets = c.tickets
    user_of = c.user_of
    with_password = c.with_password
    pace, pace_of = c.pace, c.pace_of

    # ---------- the API: signing in ----------

    @app.get('/api/core/server')
    def server_info():
        # (`version`: corecat's, as it always was; `product`: the product's (hubcat's), which an update is waited for by)
        return {'corecat': True, 'version': __version__, 'product': updates.VERSION, 'signup': db.setting('signup'), 'setup': no_users(),
                'keep': int(db.setting('session_days')) > 0}  # (staying signed in possible: the sign-in page offers it)

    # Is a username free? (for signing up: 'valid' and 'free'; asked as often as the API's limit lets)
    @app.get('/api/core/username')
    def username_free(name: str = ''):
        valid = auth.valid_username(name)
        return {'valid': valid, 'free': valid and not db.one('select 1 from users where username = ?', name)}

    @app.post('/api/core/setup')
    async def setup(request: Request):
        data = await body(request)
        if not no_users():
            raise HTTPException(409, 'there are accounts already')
        if not allowed(request, config.setup_from):
            raise HTTPException(403, 'set the server up from the computer it runs on')
        if not await c.setup_here(request):
            raise HTTPException(403, "open it at localhost on the computer the server runs on (behind a proxy of your own: say public_url first)")
        name, pw = data.get('username', ''), data.get('password', '')
        if not auth.valid_username(name) or not auth.valid_password(pw):
            raise HTTPException(400, 'bad username or password')
        uid = db.run('insert into users (username, password, admin, created_at, name) values (?, ?, 1, ?, ?)', name, auth.hash_password(pw), time.time(), clean_name(data.get('name')))
        log('setup', request, user=db.one('select * from users where id = ?', uid))
        return sign_in(request, uid)

    @app.post('/api/core/login')
    async def login(request: Request):
        data = await body(request)
        who = client(request)
        tried = str(data.get('username', ''))[:40]
        u = db.one('select * from users where username = ?', tried)
        as_is = u['username'] if u else tried  # (the account's own name: found however it's spelt, capitals or not)
        if throttle.blocked(who) or not pace_of(request, as_is):
            log('login_locked', request, user=u, tried=tried)
            raise HTTPException(429, 'too many tries: wait a few minutes')
        pw = str(data.get('password', ''))
        # (an account made of two 1.x servers': either's password, until it signs in with one, which is then its own)
        if u and u['merged_passwords']:
            good = next((h for h in [u['password'], *json.loads(u['merged_passwords'])] if auth.check_password(pw, h)), None)
            if good:
                db.run('update users set password = ?, merged_passwords = null where id = ?', good, u['id'])
                u = db.one('select * from users where id = ?', u['id'])
        if not u or not auth.check_password(pw, u['password']):
            throttle.failed(who)
            pace.wrong(as_is.lower(), who)
            # (the username tried kept apart from the account: no account at all, the account stays empty)
            log('login_fail', request, user=u, tried=tried, detail='' if u else 'unknown')
            raise HTTPException(401, 'wrong username or password')
        if u['disabled']:
            log('login_refused', request, user=u, detail='suspended')
            raise HTTPException(403, 'this account is turned off')
        throttle.clear(who)
        keep = data.get('keep', True) is not False  # ("stay signed in": ticked unless said otherwise)
        # (two-step sign-in on: not yet; a ticket for a few minutes, to come back with a code)
        if u['totp_secret']:
            now = time.time()
            for k in [k for k, v in tickets.items() if v[1] < now]:
                tickets.pop(k, None)
            ticket = secrets.token_urlsafe(24)
            tickets[ticket] = (u['id'], now + 300, keep, 0)
            return {'need': 'code', 'ticket': ticket}
        log('login_ok', request, user=u)
        return sign_in(request, u['id'], keep)

    # The second step: the authenticator app's code, or one of the recovery codes (each good once)
    @app.post('/api/core/login/code')
    async def login_code(request: Request):
        data = await body(request)
        who = client(request)
        if throttle.blocked(who):
            raise HTTPException(429, 'too many tries: wait a few minutes')
        uid, exp, keep = tickets.get(str(data.get('ticket', '')), (None, 0, True))[:3]
        if not uid or exp < time.time():
            raise HTTPException(401, 'start again: the sign-in took too long')
        u = db.one('select * from users where id = ? and disabled = 0', uid)
        if not u or not u['totp_secret']:
            raise HTTPException(401, 'start again: the sign-in took too long')
        code = str(data.get('code', ''))
        step = totp.check(u['totp_secret'], code, u['totp_step'] or 0)
        if step:
            db.run('update users set totp_step = ? where id = ?', step, uid)
        else:
            hashes = json.loads(u['recovery'] or '[]')
            h = totp.hash_code(code)
            if h not in hashes:
                throttle.failed(who)
                log('twofa_fail', request, user=u)
                # (so many wrong codes: the sign-in starts again, from the password, whatever address they come from)
                t = str(data.get('ticket'))
                if t in tickets:
                    tid, texp, tkeep, wrong = tickets[t]
                    if wrong + 1 >= TICKET_TRIES:
                        tickets.pop(t, None)
                    else:
                        tickets[t] = (tid, texp, tkeep, wrong + 1)
                raise HTTPException(401, 'wrong code')
            hashes.remove(h)
            db.run('update users set recovery = ? where id = ?', json.dumps(hashes), uid)
            log('recovery_used', request, user=u, detail=f'left:{len(hashes)}')
        tickets.pop(str(data.get('ticket')), None)
        throttle.clear(who)
        log('login_ok', request, user=u, detail='2fa')
        return sign_in(request, uid, keep)

    @app.post('/api/core/signup')
    async def signup(request: Request):
        data = await body(request)
        mode = db.setting('signup')
        name, pw, code = data.get('username', ''), data.get('password', ''), data.get('invite') or ''
        invite = None
        if mode == 'closed':  # (closed: invitations too)
            raise HTTPException(403, 'sign-up is closed')
        if mode == 'invite':
            invite = db.one('select * from invites where code = ? and used_by is null and (expires_at is null or expires_at > ?)', code, time.time())
            if not invite:
                raise HTTPException(403, 'this invitation is not valid')
        if not auth.valid_username(name) or not auth.valid_password(pw):
            raise HTTPException(400, 'bad username or password')
        if db.one('select 1 from users where username = ?', name):
            raise HTTPException(409, 'that username is taken')
        uid = db.run('insert into users (username, password, created_at, name) values (?, ?, ?, ?)', name, auth.hash_password(pw), time.time(), clean_name(data.get('name')))
        if invite:
            db.run('update invites set used_by = ?, used_at = ? where code = ?', uid, time.time(), code)
        log('signup', request, user=db.one('select * from users where id = ?', uid), detail='invite' if invite else '')
        # (not signed in: the sign-in page takes it from here, the new username filled in)
        return {'ok': True, 'username': name}

    @app.post('/api/core/logout')
    def logout(request: Request):
        # (the account in use goes; the next one signed in here, if any, takes over)
        if gone := user_of(request):
            log('logout', request, user=gone)
        signed_out(request.cookies.get(auth.COOKIE))
        auth.end_session(db, request.cookies.get(auth.COOKIE))
        rest = [(t, u) for t, u in accounts_of(request)[1:] if u]
        return set_accounts(JSONResponse({'ok': True, 'next': rest[0][1]['username'] if rest else None}), request, [t for t, _ in rest])

    # The accounts signed in in this browser (the one in use first), and switching to another of them
    @app.get('/api/core/accounts')
    def accounts(request: Request):
        need_user(request)
        return {'max': auth.MAX_ACCOUNTS, 'accounts': [{**public(u), 'current': i == 0} for i, (_, u) in enumerate(accounts_of(request)) if u]}

    # Signing out of another of them (to make room, say: there are so many at most), the one in use staying
    # The accounts signed in here, for the sign-in page (no account in use needed): at the limit, it asks which
    # one to sign out of before signing in another
    @app.get('/api/core/accounts/here')
    def accounts_here(request: Request):
        return {'max': auth.MAX_ACCOUNTS, 'accounts': [public(u) for _, u in accounts_of(request) if u]}

    @app.post('/api/core/accounts/logout')
    async def logout_account(request: Request):
        uid = (await body(request)).get('id')
        found = accounts_of(request)
        tok = next((t for t, u in found if u and u['id'] == uid), None)
        if not tok:
            raise HTTPException(404, 'that account is not signed in here')
        log('logout', request, user=next(u for t, u in found if t == tok))
        signed_out(tok)
        auth.end_session(db, tok)
        return set_accounts(JSONResponse({'ok': True}), request, [t for t, u in found if u and t != tok])

    @app.post('/api/core/accounts/switch')
    async def switch_account(request: Request):
        need_user(request)
        uid = (await body(request)).get('id')
        found = accounts_of(request)
        pick = next((t for t, u in found[1:] if u and u['id'] == uid), None)
        if not pick:
            raise HTTPException(404, 'that account is not signed in here')
        signed_out(found[0][0])  # (this browser is the other account's now: no longer among the one before's)
        return set_accounts(JSONResponse({'ok': True}), request, [pick] + [t for t, u in found if u and t != pick])

    @app.get('/api/core/me')
    def me(request: Request):
        # (the account in use gone, another signed in here takes over: as the dashboard's extension asks)
        if not user_of(request) and (rest := takeover(request)):
            u = auth.session_user(db, rest[0])
            return set_accounts(JSONResponse({**public(u), 'switched': True}), request, rest)
        u = need_user(request)
        # (the server's only admin: their account can't be deleted, which its page says in place of the button)
        only = bool(u['admin']) and db.one('select count(*) n from users where admin = 1 and disabled = 0')['n'] <= 1
        return {**public(u), 'only_admin': only}

    @app.post('/api/core/me/password')
    async def change_password(request: Request):
        u = need_user(request)
        data = await body(request)
        who = client(request)
        if throttle.blocked(who):
            raise HTTPException(429, 'too many tries: wait a few minutes')
        if not auth.check_password(str(data.get('current', '')), u['password']):
            throttle.failed(who)
            log('password_wrong', request, user=u)
            raise HTTPException(403, 'the current password is wrong')
        if not auth.valid_password(data.get('new', '')):
            raise HTTPException(400, 'the new password is too short')
        db.run('update users set password = ?, merged_passwords = null where id = ?', auth.hash_password(data['new']), u['id'])
        log('password_changed', request, user=u)
        # (signed out everywhere else)
        db.run('delete from sessions where user_id = ? and token != ?', u['id'], auth.token_hash(request.cookies.get(auth.COOKIE, '')))
        return {'ok': True}

    # Deleting your own account: confirmed by typing the phrase the page shows (its words, checked there); the
    # last admin can't go
    @app.delete('/api/core/me')
    async def delete_me(request: Request):
        u = await with_password(request)  # (the password too: a session left open somewhere can't end the account)
        data = await body(request)
        if data.get('confirm') is not True:
            raise HTTPException(400, 'not confirmed')
        if u['admin'] and admins() == 1:
            raise HTTPException(409, 'the last admin stays')
        rest = [(t, x) for t, x in accounts_of(request)[1:] if x]
        log('account_deleted', request, user=u)
        db.run('delete from users where id = ?', u['id'])
        app.state.tidy_shares()  # (its shares: another owner, or gone)
        # (signed out of it; another account signed in here takes over)
        return set_accounts(JSONResponse({'ok': True, 'next': rest[0][1]['username'] if rest else None}), request, [t for t, _ in rest])
