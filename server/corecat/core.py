"""What every part of the server shares: the database, who is asking, the security record, reading a request's body,
the guard in front of the API, and telling open pages what changed. Made once per server (see make), handed to each
part of it (routes/*.py) and to the apps (plugin.py)."""
import asyncio
import contextlib
import ipaddress
import json
import re
import secrets
import shutil
import time
import traceback
from collections import deque
from pathlib import Path
from types import SimpleNamespace

from urllib.parse import urlsplit

from fastapi import HTTPException, Request
from fastapi.concurrency import iterate_in_threadpool, run_in_threadpool
from fastapi.responses import JSONResponse, Response, StreamingResponse

from . import auth, strict_json, tailscale
from . import fetch as fetching
from .limits import *  # noqa: F401,F403
from .steps import KEEP_DAYS as STEPS_KEEP_DAYS
from .storage.blocks import MAX_BLOCK


def make(app, config, db, plugins) -> SimpleNamespace:
    hooks = plugins.hooks  # (the apps' hooks: tidy, signout, session_ended; see plugin.App.on)

    def fire(kind, *args):
        """The apps' hooks for kind, each in turn; one failing doesn't stop the rest."""
        for f in hooks[kind]:
            try:
                f(*args)
            except Exception as e:
                print(f'{config.name}: an app failed on {kind}: {e}')

    def signed_out(token):
        """A browser signed out of an account (or gone over to another): the apps told (tabcat: its tabs no longer shown)."""
        if token:
            fire('signout', auth.token_hash(token)[:16])

    def tidy():
        db.purge_sessions()
        db.purge_events()
        db.purge_invites()
        db.run('delete from mail where deleted is not null and deleted < ?', time.time() - MAIL_KEEP_DAYS * 86400)
        db.run('delete from sync_saved where at < ?', time.time() - SYNC_SAVED_DAYS * 86400)
        db.run('delete from core_steps where at < ?', time.time() - STEPS_KEEP_DAYS * 86400)  # (steps.py's)
        fire('tidy')  # (the apps' own: see plugin.App.on; one failing, the rest go on)

    tickets: dict[str, tuple] = {}  # (two-step sign-ins half done: ticket -> (user id, until when, kept signed in, wrong codes); see login)
    TICKET_TRIES = 5
    throttle = auth.Throttle(lambda: (int(db.setting('login_tries')), int(db.setting('login_lock_minutes')) * 60))

    # (and by the account asked for, from however many addresses: past 20 wrong in a day, one try every 5 seconds from an address the
    # account isn't known to have signed in from)
    pace = auth.Pace(each=1000, window=600, free=20)

    def pace_of(request, username) -> bool:
        """May this account's password be tried from here now?"""
        who = client(request)
        if db.one('select 1 from sessions s join users u on u.id = s.user_id where u.username = ? and s.ip = ?', username, who) or \
                db.one("select 1 from events where username = ? and ip = ? and kind = 'login_ok'", username, who):
            return not throttle.blocked(who)
        return pace.may(username.lower(), who)

    # ---------- who is asking ----------

    # ---------- tokens: a hub's (or an extension's) Authorization: Bearer, as a browser's cookie ----------
    # A token is a session of its own kind (see auth.new_token). It's taken for the apps it was given for
    # (/api/<app>/...), and, of the server's own API, only what a hub needs (TOKEN_CORE): never the admin's, nor
    # the account's settings, which the server's own pages are for. A cookie never stands for a token, nor a token
    # for a cookie.
    TOKEN_CORE = (('GET', '/api/core/me'), ('DELETE', '/api/core/token'), ('GET', '/api/core/users/search'),
                  ('GET', '/api/core/vault'), ('PUT', '/api/core/vault'), ('POST', '/api/core/vault/reset'))  # (and the bus: routes/bus.py)
    # (the vault's: a hub's token only, one for every app (no app list). A token for some apps only (an extension's, an agent's) never
    # opens the vault, and its salt, check and locked key would let a stolen one guess the vault's password away from here: 1.12.0)
    # (corecat's own routes under an app's path, /api/<app>/<part>/...: what an app's token_allows decides on for its tokens)
    APP_PARTS = {'store', 'sync', 'shares', 'mail', '_ask', '_steps'}
    TOKEN_VAULT = {('GET', '/api/core/vault'), ('PUT', '/api/core/vault'), ('POST', '/api/core/vault/reset')}
    AVATAR_PATH = re.compile(r'^/api/core/users/\d+/avatar$')

    def bearer(request) -> str | None:
        """The token a request carries in Authorization: Bearer, if any."""
        h = request.headers.get('authorization', '')
        return h[7:].strip() or None if h[:7].lower() == 'bearer ' else None

    def token_allows(u, request) -> bool:
        """May this token (its user row, as session_user gives it) be used for this request?"""
        path = request.url.path
        m = re.match(r'^/api/([^/]+)/', path)
        if not m:
            return False
        if m.group(1) == 'core':
            method = 'GET' if request.method == 'HEAD' else request.method
            if (method, path) in TOKEN_VAULT and u['session_apps']:
                return False
            return (method, path) in TOKEN_CORE or (method == 'GET' and bool(AVATAR_PATH.match(path)))
        apps = json.loads(u['session_apps']) if u['session_apps'] else None
        name = m.group(1)
        if not (name in plugins.apps and (apps is None or name in apps)):
            return False
        # (corecat's own routes under the app's path (1.13.0): the app may limit what its tokens do there)
        part = path[len(name) + 6:].split('/', 1)[0]
        if part not in APP_PARTS:
            return True
        a = plugins.apps[name]
        if apps is None:  # (a hub's token, for every app: as a browser's sign-in)
            return True
        if part == '_ask' and not a.ask_tokens:
            return False
        if a.token_fn is None:
            return True
        route = request.scope.get('route')
        action = {'part': part, 'method': 'GET' if request.method == 'HEAD' else request.method, 'path': path,
                  'route': getattr(route, 'path', path), 'read': request.method in ('GET', 'HEAD'),
                  'params': dict(request.path_params or {}), 'headers': {k: request.headers.get(k) for k in request.headers.keys() if k not in ('authorization', 'cookie')}}
        try:
            return a.token_fn(u, action) is True
        except Exception:
            print(f'{name}: its token_allows failed on {request.method} {path}:\n{traceback.format_exc()}', flush=True)
            return False

    def session_of(request) -> str:
        """The request's sign-in (a browser's cookie, or a token) by its short id, as sessions are listed: the first
        16 characters of its hash ('' if none). For an app keeping something by sign-in (tabcat: each browser's tabs)."""
        tok = bearer(request) or request.cookies.get(auth.COOKIE, '')
        return auth.token_hash(tok)[:16] if tok else ''

    def user_of(request: Request):
        tok = bearer(request)
        if tok:
            u = auth.session_user(db, tok, ip=client(request))
            if not u or u['session_kind'] != 'token' or not token_allows(u, request):
                return None
        else:
            u = auth.session_user(db, request.cookies.get(auth.COOKIE), ip=client(request))
            if u and u['session_kind'] != 'cookie':
                return None
        if u:
            touched(request).add(u['id'])  # (live: see notify)
        return u

    def touched(request: Request) -> set:
        """The accounts a request has to do with (whoever asks, whoever signs in or is changed), whose open pages
        are told once it's done (see notify)."""
        if not hasattr(request.state, 'touched'):
            request.state.touched = set()
        return request.state.touched

    def need_user(request: Request):
        u = user_of(request)
        if not u:
            tok = bearer(request)
            if tok and (t := auth.session_user(db, tok, touch=False)) and t['session_kind'] == 'token':
                raise HTTPException(403, 'not with this token')  # (a good token, for something else: its app, or the admin's)
            raise HTTPException(401, 'not signed in')
        return u

    def extension_apps() -> dict:
        """The apps' extensions that may connect themselves: their id -> their app (the config's, and the admin page's)."""
        pairs = [*config.extensions, *(db.setting('extensions') or '').split()]
        return {i: a for i, _, a in (p.partition('=') for p in pairs) if re.fullmatch(r'[a-p]{32}', i) and a}

    # (the server's own site's hub, when it has one (see site.py): one of the hubs, without the admin adding it)
    try:
        from .site import origin_of
        own_hub = (origin_of(config.site_hub, 'site_hub'),) if getattr(config, 'site_hub', '') else ()
    except ValueError:
        own_hub = ()

    def hub_origins() -> set:
        """The hubs' origins: the config's, and those the admin page added (the setting hub_origins)."""
        more = (db.setting('hub_origins') or '').split()
        return {o.rstrip('/') for o in (*config.hub_origins, *more, *own_hub) if o}

    def need_admin(request: Request):
        u = need_user(request)
        if not u['admin']:
            raise HTTPException(403, 'admins only')
        if not allowed(request, config.admin_from):
            raise HTTPException(403, 'the admin page is not open to this address')
        return u

    # ---------- the security record ----------
    # What happened to whom, from where: signing in (and failing), changes to an account, an admin's doings. What
    # the apps hold for anyone (links, groups) is never in it. Kept log_days days (the admin page's).
    def log(kind, request=None, user=None, username=None, actor=None, detail='', tried=None):
        db.run('insert into events (at, user_id, username, kind, ip, agent, actor, detail, tried) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
               time.time(), user['id'] if user else None, user['username'] if user else username, kind,
               client(request) if request else None, (request.headers.get('user-agent', '') if request else '')[:200],
               actor['username'] if actor else None, str(detail)[:200], tried[:60] if tried else None)

    # (what kind of happening each is: signing in and out, a change to one's own account, an admin's doing; and how it
    # went: failed, a warning (held off), or fine)
    EVENT_KINDS = {
        'signin': ('login_ok', 'login_fail', 'login_locked', 'login_refused', 'twofa_fail', 'recovery_used', 'logout', 'logout_others', 'session_ended', 'rate_limited',
                   'connected', 'disconnected'),
        'account': ('signup', 'password_changed', 'password_wrong', 'account_deleted', 'twofa_on', 'twofa_off', 'recovery_new', 'vault_made', 'vault_reset', 'vault_changed'),
        'admin': ('setup', 'user_added', 'role_changed', 'suspended', 'unsuspended', 'twofa_reset', 'password_reset', 'user_deleted', 'settings_changed',
                  'logout_all', 'invite_created', 'invite_deleted', 'db_moved', 'server_updated', 'tailscale_serve', 'app_off', 'app_on',
                  'backup_made', 'backup_deleted', 'backup_restored'),
    }
    EVENT_BAD = ('login_fail', 'login_refused', 'twofa_fail', 'password_wrong')
    EVENT_WARN = ('login_locked', 'rate_limited')

    def event(r) -> dict:
        k = r['kind']
        return {'id': r['id'], 'at': r['at'], 'user_id': r['user_id'], 'username': r['username'], 'kind': k,
                'ip': r['ip'] or '', 'agent': r['agent'] or '', 'actor': r['actor'], 'detail': r['detail'] or '', 'tried': r['tried'],
                'category': next((c for c, ks in EVENT_KINDS.items() if k in ks), 'admin'),
                'result': 'bad' if k in EVENT_BAD else 'warn' if k in EVENT_WARN else 'ok'}

    def event_filter(show: str | None):
        """The record narrowed to one kind (signin, account, admin) or to what went wrong (bad: failed or held off)."""
        ks = EVENT_BAD + EVENT_WARN if show == 'bad' else EVENT_KINDS.get(show or '')
        return (f" and kind in ({','.join('?' * len(ks))})", list(ks)) if ks else ('', [])

    def clean_name(v) -> str:
        """A name to go by: up to auth.NAME_MAX characters (as many as show whole), spaces tidied; empty: none."""
        name = ' '.join(str(v or '').split())
        if len(name) > auth.NAME_MAX:
            raise HTTPException(400, 'the name is too long')
        return name

    def no_users() -> bool:
        return db.one('select count(*) n from users')['n'] == 0

    def public(u) -> dict:
        return {'id': u['id'], 'space': u['space'], 'username': u['username'], 'name': u['name'] or '', 'admin': bool(u['admin']), 'disabled': bool(u['disabled']),
                'avatar': f"/api/core/users/{u['id']}/avatar?v={int(u['avatar_at'] or 0)}" if u['avatar'] else None,
                'twofa': bool(u['totp_secret']), 'color': u['color'] or 'purple',
                'created_at': u['created_at'], 'last_seen': u['last_seen']}

    # Several accounts at once in one browser: the one in use (auth.COOKIE) and the others (auth.MORE), each a
    # session of its own. Signing in again adds an account (the one in use joins the others); switching swaps
    # one of them in; signing out ends the one in use, and the next takes over.
    def accounts_of(request: Request):
        """The browser's accounts: [(token, user)], the one in use first; ended sessions dropped."""
        out, seen = [], set()
        tokens = [request.cookies.get(auth.COOKIE, '')] + request.cookies.get(auth.MORE, '').split(',')
        for i, tok in enumerate(tokens):
            u = auth.session_user(db, tok, touch=False) if tok else None
            if u and u['session_kind'] != 'cookie':
                u = None  # (a token put in a cookie: not a sign-in)
            if u and u['id'] not in seen:
                seen.add(u['id'])
                out.append((tok, u))
            elif i == 0:
                out.append((None, None))  # (none in use)
        return out

    def set_accounts(r: Response, request: Request, tokens: list, keep: bool | None = None):
        """Cookies for these tokens, the first in use (none: signed out). `keep`: as signing in asked ("stay signed
        in"); left out, as the cookies were."""
        secure = request.url.scheme == 'https' or request.headers.get('x-forwarded-proto') == 'https'
        if keep is None:
            keep = request.cookies.get(auth.KEEP) != '0'
        # (staying signed in off, here or for the whole server: cookies for as long as the browser's open)
        persist = keep and int(db.setting('session_days')) > 0
        opts = dict(httponly=True, samesite='lax', secure=secure, max_age=int(auth.session_seconds(db)) if persist else None, path='/')
        r.set_cookie(auth.KEEP, '1' if keep else '0', **opts)
        tokens = [t for t in tokens if t]
        if tokens:
            r.set_cookie(auth.COOKIE, tokens[0], **opts)
        elif auth.COOKIE in request.cookies:
            r.delete_cookie(auth.COOKIE, path='/')
        if tokens[1:]:
            r.set_cookie(auth.MORE, ','.join(tokens[1:]), **opts)
        elif auth.MORE in request.cookies:  # (only when there was one to take away)
            r.delete_cookie(auth.MORE, path='/')
        return r

    def takeover(request: Request):
        """The account in use is gone (its sign-in ended, or it was turned off) but others are signed in here:
        their tokens, the next first, to set (see set_accounts); else None."""
        found = accounts_of(request)
        if found[0][1]:
            return None
        rest = [t for t, u in found[1:] if u]
        return rest or None

    def sign_in(request: Request, user_id: int, keep: bool = True) -> Response:
        db.purge_sessions()
        db.purge_events()
        found = accounts_of(request)
        # (signed in again here: this browser's old sign-in for the account ends, not left over as another device)
        for t, u in found:
            if u and u['id'] == user_id:
                auth.end_session(db, t)
        touched(request).add(user_id)
        token = auth.new_session(db, user_id, request.headers.get('user-agent', ''), client(request), keep)
        # (the accounts already here stay; the oldest go past the limit)
        rest = [(t, u) for t, u in found if u and u['id'] != user_id]
        for t, _ in rest[auth.MAX_ACCOUNTS - 1:]:
            auth.end_session(db, t)
        return set_accounts(JSONResponse({'ok': True}), request, [token] + [t for t, _ in rest[:auth.MAX_ACCOUNTS - 1]], keep)

    def limit_for(path: str) -> int:
        if re.match(r'^/api/[^/]+/sync/(shares/[^/]+/)?ops$', path):
            return MAX_SYNC_OPS
        if re.match(r'^/api/[^/]+/sync/', path):
            return MAX_SYNC_BODY
        if re.match(r'^/api/[^/]+/mail/send$', path):
            return MAX_MAIL_BODY
        if re.match(r'^/api/[^/]+/store/uploads$', path):
            return MAX_STORE_BEGIN
        if re.match(r'^/api/[^/]+/store/uploads/[^/]+/blocks/[^/]+$', path):
            return MAX_BLOCK
        return plugins.limit_for(path) or MAX_BODY  # (an app's route may take more: see plugin.Routes)

    def weight(raw) -> int:
        """About how much memory this JSON takes once read, at most: a short text can make millions of small things, each far larger than
        its few letters (32 MB of "[],[],..." takes 800)"""
        return 232 * raw.count(b'{') + 64 * raw.count(b'[') + 60 * raw.count(b',') + len(raw)

    SYNCED = re.compile(r'^/api/[^/]+/(sync|mail|shares?)(/|$)')
    turns: dict = {}  # (key -> its semaphore, and how many have or wait for a turn; kept while anyone does)

    @contextlib.asynccontextmanager
    async def turn(key, most: int):
        """So many at once for one key (what it's for, and whose), the rest waiting here, not on a thread"""
        sem, n = turns.get(key) or (asyncio.Semaphore(most), 0)
        turns[key] = (sem, n + 1)
        try:
            async with sem:
                yield
        finally:
            sem, n = turns[key]
            if n > 1:
                turns[key] = (sem, n - 1)
            else:
                turns.pop(key, None)

    async def chunks(request: Request):
        """A request's body as it comes; one that stops coming is given up on (408), so it holds no one's turn for good"""
        it, until = request.stream().__aiter__(), time.monotonic() + BODY_LONG
        while True:
            try:
                chunk = await asyncio.wait_for(it.__anext__(), min(BODY_IDLE, max(0.01, until - time.monotonic())))
            except StopAsyncIteration:
                return
            except asyncio.TimeoutError:
                raise HTTPException(408, 'the body stopped coming') from None
            yield chunk

    async def as_json(key, pieces):
        """An answer put together from JSON text (streamed.py), read on a thread: a small one, as nearly all are, whole and at once; a large
        one as it's sent, three at once for `key`"""
        pieces = iter(pieces)

        def begin():
            first, size = [], 0
            for piece in pieces:
                first.append(piece)
                size += len(piece)
                if size > LARGE:
                    return ''.join(first), True
            return ''.join(first), False
        async with turn(('reading', key), 3):
            first, more = await run_in_threadpool(begin)
        if not more:
            return Response(first, media_type='application/json', headers=NO_STORE)

        async def send():
            async with turn(('reading', key), 3):
                yield first
                async for piece in iterate_in_threadpool(pieces):
                    yield piece
        return StreamingResponse(send(), media_type='application/json', headers=NO_STORE)

    async def body(request: Request) -> dict:
        # (sync, shares and mail go into the database, which no quota holds: not onto a disk almost full)
        if SYNCED.match(request.url.path) and shutil.disk_usage(Path(db.path).parent).free < SYNC_FLOOR:
            raise HTTPException(507, 'the server is low on disk space')
        # (a large one waits its turn, the account's (known by now: its route asked) and the address's)
        mine = min(touched(request), default=None)
        async with contextlib.AsyncExitStack() as large:
            async def wait():
                if mine is not None:
                    await large.enter_async_context(turn(('body of', mine), 2))
                await large.enter_async_context(turn(('body from', client(request)), 2 if mine is None else 8))
            return await read_body(request, wait)

    async def read_body(request: Request, wait) -> dict:
        # (JSON only: a form posted from another site can't send it, nor the cookie's SameSite=Lax POST;
        # and small: read only up to MAX_BODY (sync: MAX_SYNC_BODY), however it's sent)
        if request.headers.get('content-type', '').split(';')[0] != 'application/json':
            raise HTTPException(415, 'JSON expected')
        if hasattr(request.state, 'body'):  # (read once already, by a check before: the same again)
            return request.state.body
        limit = limit_for(request.url.path)
        raw, waited = bytearray(), False
        async for chunk in chunks(request):
            raw += chunk
            if len(raw) > limit:
                raise HTTPException(413, 'too large')
            if len(raw) > LARGE and not waited:
                waited = True
                await wait()
        # (sent gzipped, as the extension does with what's big: unpacked, but never past the limit, however small
        # it came: a "zip bomb" stops there)
        if request.headers.get('content-encoding', '').strip().lower() == 'gzip':
            import zlib
            unzip = zlib.decompressobj(16 + zlib.MAX_WBITS)
            try:
                out = unzip.decompress(bytes(raw), limit + 1)
            except zlib.error:
                raise HTTPException(400, 'bad gzip')
            if len(out) > limit or unzip.unconsumed_tail or len(out) > max(LARGE, MAX_UNZIP * len(raw)):
                raise HTTPException(413, 'too large')
            raw = out
        if len(raw) > LARGE and weight(raw) > MAX_JSON:
            raise HTTPException(413, 'too many things in it')
        try:
            data = strict_json.loads(raw or b'{}')
        except Exception:
            raise HTTPException(400, 'bad JSON')
        request.state.body = data if isinstance(data, dict) else {}
        return request.state.body

    # (who's asking: the connection's address, or, from a trusted proxy, the one it says it's passing on:
    # uvicorn does that, believing only config.trusted_proxies)
    def client(request: Request) -> str:
        return request.client.host if request.client else '?'

    def allowed(request: Request, networks) -> bool:
        try:
            ip = ipaddress.ip_address(client(request))
            if ip.version == 6 and ip.ipv4_mapped:
                ip = ip.ipv4_mapped
            return any(ip in ipaddress.ip_network(n, strict=False) for n in networks)
        except ValueError:
            return False

    async def setup_here(request: Request) -> bool:
        """Is the first account being made at an address that's really this server's? A website may have its own name point to this computer
        (DNS rebinding), and a page of it, open in this computer's browser, would then be let in as the person. Such a name is a public one:
        localhost, an address in numbers, a name with no dot (a computer's on the local network, a container's), *.local, the server's
        public_url and its name on the tailnet are none of it"""
        host = request.headers.get('host', '').strip().lower()
        host = host[1:host.find(']')] if host.startswith('[') else host.rsplit(':', 1)[0] if host.rpartition(':')[2].isdigit() else host
        host = host.rstrip('.')
        try:
            ipaddress.ip_address(host)
            return True
        except ValueError:
            pass
        if host and '.' not in host or host.endswith(('.localhost', '.local')):
            return True
        if config.public_url and host == (urlsplit(config.public_url).hostname or '').lower():
            return True
        return host.endswith('.ts.net') and host == ((await run_in_threadpool(tailscale.status, config.port, config.tailscale_port)).get('name') or '').lower()

    # ---------- guarding it ----------
    # Against floods: each address gets so many API calls a minute (signing in has its own, stricter limit:
    # see auth.Throttle); bodies are small (see body). The database is only ever asked with parameters, never
    # text put together from what's sent, so nothing sent can change a query. And every answer says: no
    # framing by other sites, no guessing at content types, no full addresses passed on to other sites.
    # (A flood bigger than one computer: for what's in front of it, a proxy or Tailscale, to stop.)
    hits: dict[str, deque] = {}
    FILES_OPEN = re.compile(r'^/api/core/(files/blob/[^/]+|links/[^/]+(/content)?)$')
    FILES_BLOCK = re.compile(r'^/api/[^/]+/store/(uploads/[^/]+/blocks/[^/]+|[^/]+/thumb)$')  # (many at once by nature: blocks, a grid's pictures)
    APP_HEADER = re.compile(r'^x-([a-z0-9]+)-[a-z0-9-]+$')  # (an app's own request header: X-<app>-…)
    OPEN_CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, Content-Disposition, ETag'}
    held: dict[str, tuple] = {}  # (an address held off: how many since last kept in the record, and when)

    @app.middleware('http')
    async def guard(request: Request, call_next):
        # (the hub's pages (hubcat.ghyeok.com, another site) asking with a token: let read the answers (CORS), and
        # asked first by the browser (preflight) answered here; no cookies with them (credentials off: a token only).
        # Older Chrome asks too whether a public page may reach this private address (Private Network Access).)
        origin = request.headers.get('origin', '').rstrip('/')
        cors = request.url.path.startswith('/api/') and bool(origin) and origin in hub_origins()
        # (a file's bytes by a signed address, or what a link opens: any page may read them (the signature, or the link's token, is the
        # whole of the right to; no cookie is taken): a player or a PDF viewer on the app's site reads ranges from the server itself)
        open_ = bool(FILES_OPEN.match(request.url.path))

        def early(r):  # (refused here: still readable by the page that asked (its hub, or any for the open ones), not "not reached")
            if cors:
                r.headers['Access-Control-Allow-Origin'], r.headers['Vary'] = origin, 'Origin'
            elif open_:
                r.headers.update(OPEN_CORS)
            return r
        if open_ and request.method == 'OPTIONS':
            return Response(status_code=204, headers={**OPEN_CORS, 'Access-Control-Allow-Methods': 'GET, HEAD',
                                                      'Access-Control-Allow-Headers': 'Range, X-Link-Password', 'Access-Control-Max-Age': '600',
                                                      **({'Access-Control-Allow-Private-Network': 'true'} if request.headers.get('access-control-request-private-network') == 'true' else {})})
        if cors and request.method == 'OPTIONS' and request.headers.get('access-control-request-method'):
            # (and an app's own headers, X-<app>-…, of the apps that run here (askcat's X-Askcat-Secret): those asked for, by name)
            own = [n for n in (x.strip().lower() for x in request.headers.get('access-control-request-headers', '').split(','))
                   if (m := APP_HEADER.match(n)) and m.group(1) in plugins.apps]
            h = {'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE',
                 'Access-Control-Allow-Headers': ', '.join(['Authorization, Content-Type, Content-Encoding, X-Corecat-Account', *own]), 'Access-Control-Max-Age': '600'}
            if request.headers.get('access-control-request-private-network') == 'true':
                h['Access-Control-Allow-Private-Network'] = 'true'
            return Response(status_code=204, headers=h)
        if request.url.path.startswith('/api/'):
            # (a change asked from another site, or another port or subdomain of this one (the browser says which):
            # refused, the extension's own aside, and one with a token (a browser never adds one by itself, as it does a
            # cookie). SameSite cookies don't stop a page on localhost:3000 posting to localhost:8080, nor a request
            # with no body, which the JSON check (see body) doesn't see)
            if request.method not in ('GET', 'HEAD', 'OPTIONS') and request.headers.get('sec-fetch-site') in ('cross-site', 'same-site') \
                    and not request.headers.get('origin', '').startswith(('chrome-extension://', 'moz-extension://')) and not bearer(request) \
                    and not (request.method == 'POST' and request.url.path == '/api/core/token'):  # (a hub's code for a token: no cookie to it)
                return early(JSONResponse({'detail': 'not from another site'}, 403))
            # (an app turned off by an admin: its whole API, its sync and shares too, says so; nothing of it is touched)
            part = request.url.path.split('/', 3)[2] if request.url.path.count('/') >= 3 else ''
            if part in plugins.apps and plugins.is_off(part):
                return early(JSONResponse({'detail': f'{part} is turned off on this server'}, 503, headers={'Retry-After': '3600'}))
            try:
                length = int(request.headers.get('content-length') or 0)
            except ValueError:
                return early(JSONResponse({'detail': 'bad content-length'}, 400))
            if length > limit_for(request.url.path):
                return early(JSONResponse({'detail': 'too large'}, 413))
            now, who = time.time(), client(request)
            heavy = open_ or bool(FILES_BLOCK.match(request.url.path))
            q = hits.setdefault(who + ' files' if heavy else who, deque())
            while q and now - q[0] > 60:
                q.popleft()
            if len(q) >= (FILES_PER_MINUTE if heavy else API_PER_MINUTE):
                # (kept in the security record: the first time, then at most once a minute, with how many since)
                n, last = held.get(who, (0, 0))
                n += 1
                if now - last > 60:
                    log('rate_limited', request, detail=f'n:{n}')
                    held[who] = (0, now)
                else:
                    held[who] = (n, last)
                return early(JSONResponse({'detail': 'too many requests: wait a minute'}, 429, headers={'Retry-After': '60'}))
            q.append(now)
            if len(hits) > 10000:  # (forget addresses gone quiet)
                for k in [k for k, v in hits.items() if not v or now - v[-1] > 60]:
                    hits.pop(k, None)
        response = await call_next(request)
        if cors:
            response.headers.setdefault('Access-Control-Allow-Origin', origin)
            response.headers['Vary'] = 'Origin'
        elif open_:
            for k, v in OPEN_CORS.items():
                response.headers.setdefault(k, v)
        response.headers.setdefault('X-Content-Type-Options', 'nosniff')
        response.headers.setdefault('X-Frame-Options', 'DENY')
        response.headers.setdefault('Referrer-Policy', 'same-origin')
        return response

    async def with_password(request: Request):
        u = need_user(request)
        who = client(request)
        if throttle.blocked(who) or not pace_of(request, u['username']):
            raise HTTPException(429, 'too many tries: wait a few minutes')
        if not auth.check_password(str((await body(request)).get('password', '')), u['password']):
            pace.wrong(u['username'].lower(), who)
            throttle.failed(who)  # (as a failed sign-in: else a borrowed session could guess it fast)
            log('password_wrong', request, user=u)
            raise HTTPException(403, 'the current password is wrong')
        return u

    def admins() -> int:
        return db.one('select count(*) n from users where admin = 1 and disabled = 0')['n']

    # ---------- live: open pages told at once when what they show changes ----------
    # Server-sent events, one connection a page: `head` (the account's latest sync change, for the dashboard's
    # extension to take), `me` (the account itself: its name, photo, 2FA, devices, record: for its account page
    # and the dashboard's Account dialog) and, to admins, `admin` (accounts, invites, settings, the record).
    # After any change through the API (not sync's own), the accounts it had to do with hear `me`, and admins
    # `admin`. Each listener a queue; at most so many an account.
    listeners: dict[int, set] = {}
    LISTENERS = 20
    STREAMS_FROM = 40   # (from one address, at most: a few accounts can't hold every connection the server takes)
    STREAMS = 150       # (in all: room left for everything else (the server takes 200 at once))
    streams_from: dict[str, int] = {}

    told = []  # (others told too: the bus, see routes/bus.py)

    def notify(uids, kind, data=None):
        for f in told:
            try:
                f(uids, kind, data)
            except Exception as e:
                print(f'{config.name}: could not pass on {kind}: {e}')
        # (most changes are made in handlers on worker threads: a queue of the event loop's, put to from there, wouldn't
        # wake the stream waiting on it, which then heard only when something else woke the loop, up to 20 seconds on.
        # From another thread, handed to the loop to put.)
        try:
            here = asyncio.get_running_loop()
        except RuntimeError:
            here = None
        for uid in uids:
            for q in list(listeners.get(uid, ())):
                put = lambda q=q, item=(kind, data, uid): q.full() or q.put_nowait(item)  # (full: far behind anyway)
                loop = getattr(q, 'loop', None)
                try:
                    if loop is not None and loop is not here: loop.call_soon_threadsafe(put)
                    else: put()
                except Exception:
                    pass  # (the loop closed: the stream's gone)

    def notify_admins():
        admins = {r['id'] for r in db.q('select id from users where admin = 1')}
        notify([uid for uid in listeners if uid in admins], 'admin')

    def sync_head(uid, app) -> int:
        r = db.one('select max(seq) n from sync_ops where user_id = ? and app = ?', uid, app)
        snap = db.one('select seq from sync_snapshots where user_id = ? and app = ?', uid, app)
        return max(r['n'] or 0, snap['seq'] if snap else 0)

    def sync_read(uid, app) -> tuple:
        """An account's synced data in an app, as the server has it (for the app's own plugin, its tools say): (the latest whole copy,
        or None; the changes after it, in order). Each a dict: the copy {seq, at, body}, a change {seq, id, device, at, body}, the
        bodies as the app's pages wrote them (what they sealed with the vault, still sealed). The app folds them as its pages do."""
        with db.lock:
            snap = db.one('select seq, at, body from sync_snapshots where user_id = ? and app = ?', uid, app)
            after = snap['seq'] if snap else 0
            ops = db.q('select seq, op_id, device, at, body from sync_ops where user_id = ? and app = ? and seq > ? order by seq', uid, app, after)
        copy = {'seq': snap['seq'], 'at': snap['at'], 'body': json.loads(snap['body'])} if snap else None
        return copy, [{'seq': o['seq'], 'id': o['op_id'], 'device': o['device'], 'at': o['at'], 'body': json.loads(o['body'])} for o in ops]

    def sync_put(uid, app, body, id=None, device=None) -> int:
        """A change to an account's synced data in an app, made by the server (its plugin: a tool, an answer), numbered after the rest as
        a browser's is, and the account's pages told. `id`: the change's own, to make it once only (a change with that id kept before:
        its number then); `device`: whose it is, '<app>-server' if not said. Its number back."""
        if not isinstance(body, dict):
            raise ValueError('a change is a dict')
        text = strict_json.dumps(body)
        if len(text) > MAX_SYNC_OPS:
            raise ValueError('a change bigger than a browser may send')
        if shutil.disk_usage(Path(db.path).parent).free < SYNC_FLOOR:
            raise HTTPException(507, 'the server is low on disk space')
        oid = str(id or secrets.token_hex(12))[:64]
        with db.all_or_nothing():
            had = db.one('select seq from sync_ops where user_id = ? and app = ? and op_id = ?', uid, app, oid)
            if had:
                return had['seq']
            seq = sync_head(uid, app) + 1
            db.run('insert into sync_ops (user_id, app, seq, op_id, device, at, body) values (?, ?, ?, ?, ?, ?, ?)',
                   uid, app, seq, oid, str(device or f'{app}-server')[:64], time.time(), text)
        with contextlib.suppress(Exception):
            notify([uid], 'head', {'app': app, 'head': sync_head(uid, app)})
        return seq

    def sync_user(request: Request):
        """The account signed in, which must be the one the browser keeps the data for (X-Corecat-Account: its
        key): another signed in meanwhile (in the server's pages), and nothing of one goes into the other."""
        u = need_user(request)
        want = request.headers.get('x-corecat-account')
        if want is not None and want != str(u['space'] or u['id']):
            raise HTTPException(409, 'another account is signed in')
        return u

    def related(uid) -> set:
        """Whoever sees this account in a list of their own: its shares' members, and those it has mail with."""
        out = {r['user_id'] for r in db.q('select m2.user_id from share_members m1 join share_members m2 on m1.share_id = m2.share_id where m1.user_id = ?', uid)}
        out |= {r['u'] for r in db.q('select from_id u from mail where to_id = ? and deleted is null union select to_id u from mail where from_id = ? and deleted is null', uid, uid) if r['u']}
        out.discard(uid)
        return out

    def person(u) -> dict:
        """Someone as another account sees them: who, not what (no admin, last seen...)."""
        if not u:
            return None
        return {'id': u['id'], 'username': u['username'], 'name': u['name'] or '', 'twofa': bool(u['totp_secret']), 'color': u['color'] or 'purple',
                'avatar': f"/api/core/users/{u['id']}/avatar?v={int(u['avatar_at'] or 0)}" if u['avatar'] else None}

    # (an account as a person shows: what person() reads, not its photo itself)
    PERSON_COLS = 'id, username, name, totp_secret, avatar_at, color, avatar is not null as avatar'

    def people(ids) -> dict:
        """Several accounts at once, by id (one query, not one each: as for a mailbox's senders)."""
        ids = sorted({i for i in ids if i is not None})
        return {u['id']: u for u in db.q(f"select {PERSON_COLS} from users where id in ({','.join('?' * len(ids))})", *ids)} if ids else {}

    def ops_of(data) -> list:
        """A request's changes: a list of objects (each its id and body), so many at most; anything else is refused."""
        ops = data.get('ops', [])
        if not isinstance(ops, list) or not all(isinstance(o, dict) for o in ops):
            raise HTTPException(400, 'ops: a list of {id, body}')
        return ops[:2000]

    # (fetching from the web for an app's server side, safely: see fetch.py (1.13.0). A plain attribute, for a test to replace)
    fetch = fetching.fetch
    FetchError = fetching.FetchError

    return SimpleNamespace(**{k: v for k, v in locals().items() if not k.startswith('_')})
