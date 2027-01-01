"""The admin page: accounts, settings, invitations, the server itself, Tailscale, the security record."""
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
    admins = c.admins
    allowed = c.allowed
    app = c.app
    body = c.body
    clean_name = c.clean_name
    client = c.client
    config = c.config
    db = c.db
    event = c.event
    event_filter = c.event_filter
    log = c.log
    need_admin = c.need_admin
    need_user = c.need_user
    person = c.person
    public = c.public
    user_of = c.user_of

    # ---------- the API: the admin page ----------

    @app.get('/api/core/admin/users')
    def users(request: Request):
        need_admin(request)
        return {'users': [public(u) for u in db.q('select * from users order by created_at')]}

    @app.post('/api/core/admin/users')
    async def add_user(request: Request):
        me_ = need_admin(request)
        data = await body(request)
        name, pw = data.get('username', ''), data.get('password', '')
        if not auth.valid_username(name) or not auth.valid_password(pw):
            raise HTTPException(400, 'bad username or password')
        if db.one('select 1 from users where username = ?', name):
            raise HTTPException(409, 'that username is taken')
        uid = db.add_user(username=name, password=auth.hash_password(pw), admin=1 if data.get('admin') else 0, created_at=time.time(), name=clean_name(data.get('name')))
        made = db.one('select * from users where id = ?', uid)
        log('user_added', request, user=made, actor=me_, detail='admin' if made['admin'] else '')
        return public(made)

    @app.patch('/api/core/admin/users/{uid}')
    async def edit_user(uid: int, request: Request):
        me_ = need_admin(request)
        data = await body(request)
        u = db.one('select * from users where id = ?', uid)
        if not u:
            raise HTTPException(404)
        last_admin = u['admin'] and not u['disabled'] and admins() == 1
        if 'admin' in data:
            if not data['admin'] and last_admin:
                raise HTTPException(409, 'the last admin stays an admin')
            db.run('update users set admin = ? where id = ?', 1 if data['admin'] else 0, uid)
            if bool(data['admin']) != bool(u['admin']):
                log('role_changed', request, user=u, actor=me_, detail='admin' if data['admin'] else 'user')
        if 'disabled' in data:
            if data['disabled'] and (last_admin or uid == me_['id']):
                raise HTTPException(409, "you can't turn off yourself or the last admin")
            db.run('update users set disabled = ? where id = ?', 1 if data['disabled'] else 0, uid)
            if bool(data['disabled']) != bool(u['disabled']):
                log('suspended' if data['disabled'] else 'unsuspended', request, user=u, actor=me_)
            if data['disabled']:
                db.run('delete from sessions where user_id = ?', uid)
        if data.get('twofa') is False:  # (locked out of it, phone gone and codes lost: an admin turns it off)
            db.run('update users set totp_secret = null, totp_pending = null, totp_step = null, recovery = null where id = ?', uid)
            if u['totp_secret']:
                log('twofa_reset', request, user=u, actor=me_)
        if 'password' in data:
            # (your own: on your account page, with the current one; here it would sign you out at once)
            if uid == me_['id']:
                raise HTTPException(409, 'change your own password on your account page')
            if not auth.valid_password(data['password']):
                raise HTTPException(400, 'the password is too short')
            db.run('update users set password = ?, merged_passwords = null where id = ?', auth.hash_password(data['password']), uid)
            db.run('delete from sessions where user_id = ?', uid)
            log('password_reset', request, user=u, actor=me_)
        return public(db.one('select * from users where id = ?', uid))

    @app.delete('/api/core/admin/users/{uid}')
    def delete_user(uid: int, request: Request):
        me_ = need_admin(request)
        u = db.one('select * from users where id = ?', uid)
        if not u:
            raise HTTPException(404)
        if uid == me_['id'] or (u['admin'] and admins() == 1):
            raise HTTPException(409, "you can't delete yourself or the last admin")
        log('user_deleted', request, user=u, actor=me_)
        db.run('delete from users where id = ?', uid)
        app.state.tidy_shares()
        return {'ok': True}

    @app.get('/api/core/admin/settings')
    def get_settings(request: Request):
        need_admin(request)
        # (hub_origins: the hubs the admin added, beside the config's (config_hubs), whose pages may use the server)
        return {'signup': db.setting('signup'), **{k: int(db.setting(k)) for k in NUMBERS},
                'hub_origins': (db.setting('hub_origins') or '').split(), 'config_hubs': list(config.hub_origins),
                'extensions': (db.setting('extensions') or '').split(), 'config_extensions': list(config.extensions)}

    @app.put('/api/core/admin/settings')
    async def put_settings(request: Request):
        me_ = need_admin(request)
        data = await body(request)
        before = {k: db.setting(k) for k in ['signup', 'hub_origins', 'extensions', *NUMBERS]}
        if 'signup' in data:
            if data['signup'] not in ('closed', 'invite', 'open'):
                raise HTTPException(400, 'signup: closed, invite or open')
            db.set_setting('signup', data['signup'])
        for key, (lo, hi) in NUMBERS.items():
            if key in data:
                try:
                    n = int(data[key])
                except (TypeError, ValueError):
                    raise HTTPException(400, f'{key}: a number')
                if not lo <= n <= hi:
                    raise HTTPException(400, f'{key}: {lo} to {hi}')
                db.set_setting(key, n)
        if 'hub_origins' in data:  # (each an origin: https://host[:port], or http:// on this computer, for trying a hub out)
            hubs = data['hub_origins']
            ok = re.compile(r'^(https://[a-z0-9.-]+(:\d+)?|http://(localhost|127\.0\.0\.1|[a-z0-9.-]+\.localhost)(:\d+)?)$')
            if not isinstance(hubs, list) or len(hubs) > 20 or not all(isinstance(h, str) and ok.match(h.strip().rstrip('/').lower()) for h in hubs):
                raise HTTPException(400, 'hub_origins: a list of origins (https://host[:port])')
            db.set_setting('hub_origins', ' '.join(dict.fromkeys(h.strip().rstrip('/').lower() for h in hubs)))
        if 'extensions' in data:  # (an app's extension that may connect itself: "<its id>=<its app>", one built to be tried, say)
            exts = data['extensions']
            if not isinstance(exts, list) or len(exts) > 20 or not all(isinstance(x, str) and re.fullmatch(r'[a-p]{32}=[a-z][a-z0-9-]{1,30}', x.strip()) for x in exts):
                raise HTTPException(400, 'extensions: a list of "<extension id>=<app>"')
            db.set_setting('extensions', ' '.join(dict.fromkeys(x.strip() for x in exts)))
        changed = [f'{k}={db.setting(k)}' for k, v in before.items() if db.setting(k) != v]
        if changed:
            log('settings_changed', request, actor=me_, detail=', '.join(changed))
        return get_settings(request)

    # Signing everyone out (but you): after a leak, or to make a changed setting count for everyone
    @app.post('/api/core/admin/logout-all')
    def logout_all(request: Request):
        me_ = need_admin(request)
        db.run('delete from sessions where token != ?', auth.token_hash(request.cookies.get(auth.COOKIE, '')))
        log('logout_all', request, actor=me_)
        request.state.everyone = True
        return {'ok': True}

    @app.get('/api/core/admin/invites')
    def invites(request: Request):
        need_admin(request)
        rows = db.q('''select i.*, u.username used_by_name from invites i left join users u on u.id = i.used_by
                       order by i.created_at desc''')
        return {'invites': [{'code': r['code'], 'created_at': r['created_at'], 'expires_at': r['expires_at'],
                             'used_by': r['used_by_name'], 'used_at': r['used_at']} for r in rows]}

    @app.post('/api/core/admin/invites')
    async def add_invite(request: Request):
        u = need_admin(request)
        data = await body(request)
        import secrets
        code = secrets.token_urlsafe(12)
        days = data.get('days')
        if days is not None and (isinstance(days, bool) or not isinstance(days, (int, float)) or not 0 <= days <= 3650):
            raise HTTPException(400, 'days: a number from 0 to 3650 (0 or none: never ends)')
        expires = time.time() + float(days) * 86400 if days else None
        db.run('insert into invites (code, created_by, created_at, expires_at) values (?, ?, ?, ?)', code, u['id'], time.time(), expires)
        log('invite_created', request, actor=u, detail=f'days:{days}' if days else '')
        return {'code': code, 'expires_at': expires}

    @app.delete('/api/core/admin/invites/{code}')
    def delete_invite(code: str, request: Request):
        me_ = need_admin(request)
        if not db.one('select 1 from invites where code = ?', code):
            raise HTTPException(404, 'no such invitation')
        db.run('delete from invites where code = ?', code)
        log('invite_deleted', request, actor=me_)
        return {'ok': True}

    @app.put('/api/core/admin/apps/{name}')
    async def turn_app(name: str, request: Request):
        """An app turned off for a while (`on: false`), or on again: its data kept as it is (1.5.0; see plugin.Plugins.turn)."""
        me_ = need_admin(request)
        on = (await body(request)).get('on')
        if not isinstance(on, bool):
            raise HTTPException(400, 'on: true or false')
        if name not in c.plugins.apps:
            raise HTTPException(404 if name not in c.plugins.off else 409, 'no such app here' if name not in c.plugins.off else "it can't run: nothing to turn")
        if c.plugins.turn(name, on):
            log('app_on' if on else 'app_off', request, actor=me_, detail=name)
        return {'apps': c.plugins.info()}

    @app.get('/api/core/admin/info')
    def info(request: Request):
        need_admin(request)
        return {
            # (the product's version, the one installed and updated (hubcat's); corecat's beside it)
            'version': updates.VERSION, 'corecat': __version__,
            'data_dir': str(config.data_dir),
            'db_bytes': config.db_path.stat().st_size if config.db_path.exists() else 0,
            'db_path': str(config.db_path),
            'here': allowed(request, config.setup_from),  # (on the server's own computer: see /api/admin/database)
            'release': {'latest': updates.shown(tag := updates.known_release()), 'newer': updates.newer(tag), 'install': updates.install_kind(),
                        'updatable': updates.updatable(), 'reinstall': updates.REINSTALL},
            'apps': c.plugins.info(),  # (each app, running or turned off and why: see plugin.Plugins)
            'users': db.one('select count(*) n from users')['n'],
            # (set as it starts: see config.py)
            'setup_from': list(config.setup_from), 'admin_from': list(config.admin_from), 'hello_from': list(config.hello_from), 'trusted_proxies': list(config.trusted_proxies),
            'sessions': db.one('select count(*) n from sessions where expires_at > ?', time.time())['n'],
        }

    # Moving the database: only on the server's own computer (the addresses setup is allowed from), the path
    # being one there. A folder: <name>.db in it; else a file. Nothing may be there already.
    @app.post('/api/core/admin/database')
    async def move_database(request: Request):
        need_admin(request)
        if not allowed(request, config.setup_from):
            raise HTTPException(403, 'only on the server computer')
        raw = str((await body(request)).get('path', '')).strip()
        try:
            dest = Path(raw).expanduser()
            if not raw or not dest.is_absolute():
                raise ValueError
            if dest.is_dir() or not dest.suffix:
                dest = dest / f'{config.name}.db'
            dest = dest.resolve()
        except (ValueError, OSError):
            raise HTTPException(400, 'not a usable path')
        if dest == config.db_path.resolve():
            raise HTTPException(400, 'that is where it is')
        if dest.exists():
            raise HTTPException(409, 'there is a file there already')
        try:
            db.move_to(dest)
        except OSError as e:
            raise HTTPException(400, f'not a usable path: {e.strerror or e}')
        config.database = str(dest)
        log('db_moved', request, actor=user_of(request), detail=str(dest))
        from ..config import save_setting
        save_setting(config.data_dir, 'database', str(dest))
        return {'db_path': str(dest)}

    # The operating system's Save dialog, shown on the server's computer, to pick where the database goes (the
    # page can't get a path from the browser's): the path chosen, None if cancelled; 501 with no dialog there
    @app.post('/api/core/admin/database/pick')
    async def pick_database(request: Request):
        need_admin(request)
        if not allowed(request, config.setup_from):
            raise HTTPException(403, 'only on the server computer')
        title = str((await body(request)).get('title', ''))[:100] or config.name
        import asyncio
        from .. import dialogs
        got = await asyncio.to_thread(dialogs.save_file, title, config.db_path)
        if got is False:
            raise HTTPException(501, 'no file dialog on the server computer')
        return {'path': got}

    # Updating the server itself to the newest release: on its own computer, installed with pip or as a uv tool (not on
    # Windows); then it starts again (the page waits for it). Docker, a working copy, a uv tool on Windows: their own way
    # (the page says how).
    @app.post('/api/core/admin/server/update')
    async def update_server(request: Request):
        need_admin(request)
        if not allowed(request, config.setup_from):
            raise HTTPException(403, 'only on the server computer')
        tag = updates.latest_release(max_age=0)
        if not updates.newer(tag):
            raise HTTPException(409, 'this is the newest already')
        if not updates.updatable():
            raise HTTPException(409, 'update it as it was installed')
        import asyncio
        try:
            await asyncio.to_thread(updates.upgrade, tag)
        except Exception as e:
            raise HTTPException(502, f'could not update: {e}')
        log('server_updated', request, actor=user_of(request), detail=tag)
        updates.restart()
        return {'ok': True, 'version': updates.shown(tag)}

    # Tailscale on the server's computer: its state, and serving this server at its HTTPS address (on its own
    # computer only: that changes the computer's settings)
    @app.get('/api/core/admin/tailscale')
    async def tailscale_status(request: Request):
        need_admin(request)
        import asyncio
        return {**(await asyncio.to_thread(tailscale.status, config.port, config.tailscale_port)), 'here': allowed(request, config.setup_from)}

    @app.post('/api/core/admin/tailscale/serve')
    async def tailscale_serve(request: Request):
        need_admin(request)
        if not allowed(request, config.setup_from):
            raise HTTPException(403, 'only on the server computer')
        on = bool((await body(request)).get('on'))
        import asyncio
        try:
            await asyncio.to_thread(tailscale.serve, on, config.port, config.tailscale_port)
        except tailscale.NeedsEnabling as e:  # (the tailnet's HTTPS or serving off: where to turn it on)
            return JSONResponse({'detail': 'turn on HTTPS for the tailnet', 'enable': e.url}, 409)
        except Exception as e:
            raise HTTPException(502, f'tailscale: {e}')
        log('tailscale_serve', request, actor=user_of(request), detail='on' if on else 'off')
        return await asyncio.to_thread(tailscale.status, config.port, config.tailscale_port)

    # The security record: for the admin page (everyone's, or one account's; older pages after `before`), and each
    # account's own on its account page
    @app.get('/api/core/admin/events')
    def admin_events(request: Request, user: int | None = None, before: int | None = None, limit: int = 50, offset: int = 0, show: str | None = None):
        """Newest first: `limit` of them, after `offset` (a page of them) or older than `before` (going on from
        one); `total`: how many there are (for the account, or everyone; of the kind shown: see event_filter). Each
        with whom it's about and who did it, as they are now (`who`, `by`: their name and photo)."""
        need_admin(request)
        q, args = ' from events where 1 = 1', []
        if user is not None:
            q += ' and user_id = ?'; args.append(user)
        fq, fargs = event_filter(show)
        q += fq; args += fargs
        total = db.one('select count(*) n' + q, *args)['n']
        if before:
            q += ' and id < ?'; args.append(before)
        rows = db.q('select *' + q + ' order by id desc limit ? offset ?', *args, min(max(limit, 1), 200), max(offset, 0))
        day = time.time() - 86400
        fails = db.q("select ip, count(*) n from events where kind in ('login_fail', 'twofa_fail', 'login_locked', 'password_wrong', 'rate_limited') and at > ? group by ip order by n desc limit 5", day)
        # (each one's account as it is now: its name and whether an admin, for the record's own columns)
        ids = sorted({r['user_id'] for r in rows if r['user_id'] is not None})
        who = {u['id']: u for u in db.q(f"select * from users where id in ({','.join('?' * len(ids))})", *ids)} if ids else {}
        names = sorted({r['actor'] for r in rows if r['actor']})
        by = {u['username']: u for u in db.q(f"select * from users where username in ({','.join('?' * len(names))})", *names)} if names else {}
        out = [{**event(r), 'name': (who[r['user_id']]['name'] or '') if r['user_id'] in who else '', 'admin': bool(who[r['user_id']]['admin']) if r['user_id'] in who else None,
                'who': person(who.get(r['user_id'])), 'by': person(by.get(r['actor']))} for r in rows]
        return {'events': out, 'total': total, 'failures_24h': [{'ip': r['ip'], 'count': r['n']} for r in fails]}

    @app.get('/api/core/me/events')
    def my_events(request: Request, limit: int = 20, offset: int = 0):
        """Newest first: `limit` of them, after `offset` (a page of them); `total`: how many there are. `here`: from
        this browser, as far as can be told (its address and its browser the same)."""
        u = need_user(request)
        # (its own time only: before 1.8.1 a deleted account's number could be given again, and the record is kept by the number)
        total = db.one('select count(*) n from events where user_id = ? and at >= ?', u['id'], u['created_at'])['n']
        rows = db.q('select * from events where user_id = ? and at >= ? order by id desc limit ? offset ?', u['id'], u['created_at'], min(max(limit, 1), 100), max(offset, 0))
        ip, agent = client(request), request.headers.get('user-agent', '')[:200]
        return {'events': [{**event(r), 'here': r['ip'] == ip and (r['agent'] or '') == agent} for r in rows], 'total': total}
