"""Connecting a hub (hubcat.ghyeok.com) to this server: the account says yes on the server's own page, and the hub
gets a token for it (OAuth's authorization code with PKCE, its shape kept small).

  1. the hub opens  /login?return=<hub page>&state=<its own>&challenge=<base64url(sha256(verifier))>[&apps=a,b]
     (or /connect?...): signed in here first if need be, then "Connect <hub>?" (connect.html)
  2. yes: POST /api/core/connect (this server's page, its cookie) -> a code, good once and for two minutes; the page
     goes back to <hub page>?code=...&state=...
  3. the hub: POST /api/core/token {code, verifier} -> {token, user, apps, server}: a token (a session of its own kind,
     see auth.new_token), used as Authorization: Bearer from then on (see core.user_of)
  4. DELETE /api/core/token with it: disconnected. The account page lists it with the sign-ins, to end it from there;
     the admin page too (/api/core/admin/tokens).

Only hubs this server knows may be returned to (core.hub_origins: the config's, and those the admin added). An app's Chrome
extension connects itself the same way (chrome.identity.launchWebAuthFlow: it comes back to https://<its id>.chromiumapp.org/...):
only one this server knows (core.extension_apps), and its token is for its own app only."""
import base64
import hashlib
import html
import json
import re
import secrets
import time
from urllib.parse import quote, urlencode, urlsplit

from fastapi import HTTPException, Request
from fastapi.responses import RedirectResponse

from .. import __version__, auth

CODE_SECONDS = 120
EXTENSION = re.compile(r'^https://([a-p]{32})\.chromiumapp\.org$')
CHALLENGE = re.compile(r'^[A-Za-z0-9_-]{43}$')   # (base64url of a SHA-256, unpadded)
VERIFIER = re.compile(r'^[A-Za-z0-9._~-]{43,128}$')  # (RFC 7636)


def install(c):
    app = c.app
    body = c.body
    client = c.client
    config = c.config
    db = c.db
    log = c.log
    need_admin = c.need_admin
    need_user = c.need_user
    public = c.public
    user_of = c.user_of
    codes: dict[str, dict] = {}  # (code -> who said yes, to where, with what challenge, until when)

    def origin_of(url: str) -> str | None:
        try:
            p = urlsplit(url)
        except ValueError:
            return None
        return f'{p.scheme}://{p.netloc}' if p.scheme in ('https', 'http') and p.netloc else None

    def asked(params) -> dict:
        """What a hub asks (return, state, challenge, apps), checked: 400 if it isn't a hub of this server's, or not
        as it should be."""
        ret = str(params.get('return') or '')
        origin = origin_of(ret)
        ext = EXTENSION.match(origin or '')
        if ext and ext.group(1) in c.extension_apps():
            pass  # (an app's extension, connecting itself: see below)
        elif not origin or origin not in c.hub_origins():
            raise HTTPException(400, 'not a hub this server knows')
        challenge = str(params.get('challenge') or '')
        if not CHALLENGE.match(challenge):
            raise HTTPException(400, 'bad challenge')
        state = str(params.get('state') or '')
        if len(state) > 200:
            raise HTTPException(400, 'bad state')
        apps = [a for a in str(params.get('apps') or '').split(',') if a]
        if ext:  # (an extension's token: its own app's, whatever it asks)
            own = c.extension_apps()[ext.group(1)]
            if own not in c.plugins.apps or any(a != own for a in apps):
                raise HTTPException(400, 'no such app here')
            return {'return': ret, 'origin': origin, 'challenge': challenge, 'state': state, 'apps': [own], 'extension': ext.group(1), 'asker': f"{own}'s extension"}
        if any(a not in c.plugins.apps for a in apps):
            raise HTTPException(400, 'no such app here')
        return {'return': ret, 'origin': origin, 'challenge': challenge, 'state': state, 'apps': sorted(set(apps)) or None, 'asker': urlsplit(origin).netloc}

    @app.get('/connect')
    def connect_page(request: Request):
        a = asked(request.query_params)
        if not user_of(request):  # (signed in here first; then back to this)
            here = request.url.path + '?' + request.url.query
            return RedirectResponse('/login?next=' + quote(here, safe=''))
        page = c.page('connect.html', request)  # (who's asking, as the page names it: a hub by its address, an app's extension by its app)
        page.body = page.body.replace(b'{{asker}}', html.escape(a['asker']).encode())
        page.headers['content-length'] = str(len(page.body))
        return page

    @app.post('/api/core/connect')
    async def connect(request: Request):
        """The account says yes (on this server's own page, with its cookie: the guard turns away any other site):
        a code for the hub, and where to go with it."""
        u = need_user(request)
        a = asked(await body(request))
        now = time.time()
        for k in [k for k, v in codes.items() if v['until'] < now]:
            codes.pop(k, None)
        if len(codes) > 1000:
            raise HTTPException(429, 'too many connections being made: wait a minute')
        code = secrets.token_urlsafe(24)
        codes[code] = {'user': u['id'], 'until': now + CODE_SECONDS, **a}
        sep = '&' if '?' in a['return'] else '?'
        return {'url': a['return'] + sep + urlencode({'code': code, 'state': a['state']})}

    @app.post('/api/core/token')
    async def token(request: Request):
        """The hub's code and its verifier (PKCE) for a token. A code is good once; wrong, or from another hub than
        it was given to, it's gone all the same."""
        data = await body(request)
        got = codes.pop(str(data.get('code') or ''), None)
        verifier = str(data.get('verifier') or '')
        if not got or got['until'] < time.time():
            raise HTTPException(400, 'bad code')
        sent_from = request.headers.get('origin', '').rstrip('/')
        if sent_from and sent_from != got['origin'] and sent_from != f"chrome-extension://{got.get('extension')}":
            raise HTTPException(400, 'bad code')
        digest = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
        if not VERIFIER.match(verifier) or digest != got['challenge']:
            raise HTTPException(400, 'bad verifier')
        u = db.one('select * from users where id = ? and disabled = 0', got['user'])
        if not u:
            raise HTTPException(400, 'bad code')
        tok = auth.new_token(db, u['id'], got['origin'], got['apps'], request.headers.get('user-agent', ''), client(request))
        log('connected', request, user=u, detail=got['origin'] + (f" ({','.join(got['apps'])})" if got['apps'] else ''))
        c.touched(request).add(u['id'])
        return {'token': tok, 'user': public(u), 'apps': got['apps'], 'server': {'name': config.name, 'version': __version__, 'apps': c.plugins.caps()}}

    @app.delete('/api/core/token')
    def disconnect(request: Request):
        """The hub lets go of its token: ended here too."""
        tok = c.bearer(request)
        u = need_user(request) if tok else None
        if not u:
            raise HTTPException(401, 'not connected')
        row = db.one('select client from sessions where token = ?', auth.token_hash(tok))
        auth.end_session(db, tok)
        log('disconnected', request, user=u, detail=row['client'] if row else '')
        c.fire('signout', auth.token_hash(tok)[:16])
        return {'ok': True}

    # ---------- the admin's: every account's tokens, to end one ----------
    def token_row(r) -> dict:
        return {'id': r['token'][:16], 'user': {'id': r['user_id'], 'username': r['username']}, 'client': r['client'] or '',
                'apps': json.loads(r['apps']) if r['apps'] else None, 'agent': r['agent'] or '', 'ip': r['ip'] or '',
                'created_at': r['created_at'], 'last_seen': r['last_seen'] or r['created_at'], 'expires_at': r['expires_at']}

    @app.get('/api/core/admin/tokens')
    def admin_tokens(request: Request):
        need_admin(request)
        rows = db.q("""select s.*, u.username from sessions s join users u on u.id = s.user_id where s.kind = 'token' and s.expires_at > ?
                       order by coalesce(s.last_seen, s.created_at) desc""", time.time())
        return {'tokens': [token_row(r) for r in rows]}

    @app.delete('/api/core/admin/tokens/{tid}')
    def admin_end_token(tid: str, request: Request):
        me_ = need_admin(request)
        r = db.one("select s.*, u.username from sessions s join users u on u.id = s.user_id where s.kind = 'token' and substr(s.token, 1, 16) = ?", tid) if len(tid) == 16 else None
        if not r:
            raise HTTPException(404, 'no such token')
        db.run('delete from sessions where token = ?', r['token'])
        log('session_ended', request, user=db.one('select * from users where id = ?', r['user_id']), actor=me_, detail=f"token {r['client'] or ''}".strip())
        c.fire('signout', r['token'][:16])
        c.notify([r['user_id']], 'me')
        return {'ok': True}
