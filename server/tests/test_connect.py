"""Connecting a hub (routes/connect.py): the confirm page, the code, PKCE, the token as Authorization: Bearer (its apps,
what of the server's own it may use), ending it, and CORS for the hub's origin only.
Run: uv run python tests/test_connect.py"""
import os, sys, tempfile, base64, hashlib, secrets
from urllib.parse import parse_qs, urlsplit
os.environ.setdefault('CORECAT_NO_UPDATES', '1'); os.environ.setdefault('CORECAT_NO_DIALOG', '1'); os.environ.setdefault('CORECAT_NO_TAILSCALE', '1'); os.environ.setdefault('CORECAT_NO_MDNS', '1')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fastapi.testclient import TestClient
from corecat import config as C
from corecat.server import create_app
from plugins import bibcat_like, tabcat_like

failed = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: failed.append(msg)

HUB = 'https://hubcat.ghyeok.com'
EVIL = 'https://evil.example'
app = create_app(C.load(tempfile.mkdtemp()), apps=[tabcat_like.app, bibcat_like.app])
c = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))
c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
c.post('/api/core/admin/users', json={'username': 'ann', 'password': 'annpass99'})
a = TestClient(app, follow_redirects=False, client=('192.0.2.10', 1))  # (ann's browser, on the server's pages)
hub = TestClient(app, follow_redirects=False, client=('192.0.2.10', 2), headers={'Origin': HUB, 'Sec-Fetch-Site': 'cross-site'})  # (the hub's page, another site)

def pkce():
    v = secrets.token_urlsafe(48)
    return v, base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).rstrip(b'=').decode()

def ask(**kw):
    v, ch = pkce()
    q = {'return': f'{HUB}/connected', 'state': 'st8', 'challenge': ch, **kw}
    return v, q

def code_for(client, q):
    r = client.post('/api/core/connect', json=q)
    return r, (parse_qs(urlsplit(r.json()['url']).query) if r.status_code == 200 else {})

# ---------- the hub asks: /login?return=... ----------
v, q = ask()
r = a.get('/login', params=q)
check(r.status_code in (302, 307) and r.headers['location'].startswith('/connect?'), f'/login?return=...: on to /connect ({r.headers.get("location")})')
r = a.get('/connect', params=q)
check(r.status_code in (302, 307) and r.headers['location'].startswith('/login?next=%2Fconnect%3F'), 'signed out: signs in here first, then back to it')
a.post('/api/core/login', json={'username': 'ann', 'password': 'annpass99'})
r = a.get('/connect', params=q)
check(r.status_code == 200 and b'/_server/connect.js' in r.content and b'hubcat' in r.content, 'signed in: "Connect hubcat.ghyeok.com?"')
check(a.get('/connect', params={**q, 'return': f'{EVIL}/connected'}).status_code == 400, 'to a hub this server does not know: refused')
check(a.get('/connect', params={**q, 'challenge': 'short'}).status_code == 400 and a.get('/connect', params={**q, 'apps': 'nothere'}).status_code == 400,
      'a challenge that is no SHA-256, an app not here: refused')

# ---------- yes: a code; the hub's token ----------
check(a.post('/api/core/connect', json=q, headers={'Sec-Fetch-Site': 'cross-site', 'Origin': EVIL}).status_code == 403, "saying yes from another site: refused (the guard)")
check(TestClient(app, client=('192.0.2.11', 1)).post('/api/core/connect', json=q).status_code == 401, 'not signed in: no code')
r, back = code_for(a, q)
check(r.status_code == 200 and r.json()['url'].startswith(f'{HUB}/connected?') and back['state'] == ['st8'] and back['code'], f"back to the hub with a code and its state ({r.json()})")
code = back['code'][0]
r = hub.post('/api/core/token', json={'code': code, 'verifier': 'x' * 43})
check(r.status_code == 400 and hub.post('/api/core/token', json={'code': code, 'verifier': v}).status_code == 400, 'a wrong verifier: refused, and the code gone with it')
v, q = ask()
_, back = code_for(a, q)
check(TestClient(app, client=('192.0.2.12', 1), headers={'Origin': EVIL}).post('/api/core/token', json={'code': back['code'][0], 'verifier': v}).status_code == 400,
      'a code taken to another site: refused')
v, q = ask()
_, back = code_for(a, q)
r = hub.post('/api/core/token', json={'code': back['code'][0], 'verifier': v})
got = r.json()
check(r.status_code == 200 and got['user']['username'] == 'ann' and got['apps'] is None and got['server']['apps'] == {'tabcat': ['open'], 'bibcat': ['add', 'search']},
      'the right verifier: a token, for all the apps; who it is, and what the server has')
check(r.headers.get('access-control-allow-origin') == HUB and 'cookie' not in r.headers.get('set-cookie', ''), 'readable by the hub (CORS), no cookie set')
check(hub.post('/api/core/token', json={'code': back['code'][0], 'verifier': v}).status_code == 400, 'a code: good once')
T = {'Authorization': f"Bearer {got['token']}"}

# ---------- the token, as Authorization: Bearer ----------
t = TestClient(app, client=('192.0.2.13', 1), headers={'Origin': HUB, 'Sec-Fetch-Site': 'cross-site', **T})  # (the hub's iframe, no cookies)
check(t.get('/api/core/me').json()['username'] == 'ann', 'its account: /api/core/me')
check(t.get('/api/core/vault').json() == {'vault': None} and t.put('/api/core/vault', json={'vault': {'v': 1, 'salt': 'YWJj', 'check': {'iv': 'YWJj', 'data': 'YWJj'}}}).status_code == 200
      and t.get('/api/core/vault').json()['vault']['salt'] == 'YWJj', "the account's vault (salt and check): read, and made once, with the token")
check(t.post('/api/core/vault/change', json={'password': 'x', 'from': 'YWJj', 'vault': {}}).status_code == 403, "but its vault password changed only on the account page, not with a token")
r = t.post('/api/tabcat/sync/ops', json={'device': 'hub', 'ops': [{'id': 'h1', 'body': {'x': 1}}]})
check(r.status_code == 200 and a.get('/api/tabcat/sync/state').json()['head'] == 1, "an app's API, from another site, with it: the account's data, the same as its browsers'")
check(t.get('/api/bibcat/files').status_code == 200 and t.put('/api/tabcat/tabs', json={'device': 'hubtab', 'name': 'hub', 'windows': [{'tabs': [{'url': 'https://a.example/'}]}]}).status_code == 200,
      'every app it was given for (all, here)')
check(any(d['device'] == 'hubtab' for d in a.get('/api/tabcat/tabs').json()['devices']), "an app keeping things by sign-in (tabcat's tabs): the token counts as one (core.session_of)")
check(all(t.get(p).status_code == 403 for p in ('/api/core/admin/users', '/api/core/me/sessions', '/api/core/me/events', '/api/core/accounts')) and t.post('/api/core/me/password', json={}).status_code == 403,
      "the server's own settings and the admin's: not with a token (403)")
check(t.request('DELETE', '/api/core/me', json={'confirm': True}).status_code == 403 and t.post('/api/core/connect', json=q).status_code == 403, 'nor deleting the account, nor saying yes to another hub')
check(TestClient(app, client=('192.0.2.14', 1), headers={'Authorization': 'Bearer nonsense'}).get('/api/tabcat/sync/state').status_code == 401, 'a token there is none of: 401')
check(TestClient(app, client=('192.0.2.15', 1), cookies={'corecat_session': got['token']}).get('/api/core/me').status_code == 401, 'a token put in a cookie: no sign-in')
cookie_tok = a.cookies.get('corecat_session')
check(TestClient(app, client=('192.0.2.16', 1), headers={'Authorization': f'Bearer {cookie_tok}'}).get('/api/core/me').status_code == 401, "a browser's sign-in sent as a token: no use")

# its time: 30 days from when it was last used
import time
from corecat import auth as A
db = app.state.db
row = db.one('select * from sessions where token = ?', A.token_hash(got['token']))
check(abs(row['expires_at'] - (row['created_at'] + 30 * 86400)) < 60, 'a token: 30 days')
db.run('update sessions set last_seen = ?, expires_at = ? where token = ?', time.time() - 20 * 86400, time.time() + 10 * 86400, A.token_hash(got['token']))
check(t.get('/api/core/me').status_code == 200 and db.one('select expires_at from sessions where token = ?', A.token_hash(got['token']))['expires_at'] > time.time() + 29 * 86400,
      'used again after 20 days: 30 days from now again')
db.run('update sessions set expires_at = ? where token = ?', time.time() - 1, A.token_hash(got['token']))
check(t.get('/api/core/me').status_code == 401, 'unused for 30 days: no use')
db.run('update sessions set expires_at = ? where token = ?', time.time() + 30 * 86400, A.token_hash(got['token']))

# a token for some apps only
v, q = ask(apps='bibcat')
_, back = code_for(a, q)
got2 = hub.post('/api/core/token', json={'code': back['code'][0], 'verifier': v}).json()
t2 = TestClient(app, client=('192.0.2.17', 1), headers={'Authorization': f"Bearer {got2['token']}"})
check(got2['apps'] == ['bibcat'] and t2.get('/api/bibcat/files').status_code == 200 and t2.get('/api/tabcat/sync/state').status_code == 403, "a token for bibcat: bibcat's API, not tabcat's")
vault_codes = [t2.get('/api/core/vault').status_code, t2.put('/api/core/vault', json={'vault': {'v': 1, 'salt': 'eHl6', 'check': {'iv': 'eHl6', 'data': 'eHl6'}}}).status_code,
               t2.post('/api/core/vault/reset', json={'password': 'x'}).status_code]
check(all(s in (401, 403) for s in vault_codes) and t2.get('/api/core/me').status_code == 200 and t.get('/api/core/vault').json()['vault']['salt'] == 'YWJj',
      f"a token for some apps only: never the vault (read, made or started anew), the rest of a hub's core as before ({vault_codes})")

# what an app's own tokens may do on corecat's routes under its path (1.13.0): its token_allows; /_ask only if it says so
bib = bibcat_like.app
check(t2.get('/api/bibcat/store').status_code not in (401, 403) and t2.post('/api/bibcat/store/folders', json={'name': 'A'}).status_code not in (401, 403),
      "no token_allows: an app's token may do all there, as before")
seen = []
def only_reads(user, action):
    seen.append(action)
    return action['read']
bib.token_fn = only_reads
fr = t2.post('/api/bibcat/store/folders', json={'name': 'B'})
check(t2.get('/api/bibcat/store').status_code not in (401, 403) and fr.status_code in (401, 403),
      f"token_allows: what it allows (a read) goes on, what it doesn't (a write) is refused ({fr.status_code})")
w = next(a for a in seen if a['method'] == 'POST')
check(w['part'] == 'store' and w['method'] == 'POST' and w['route'] == '/api/bibcat/store/folders' and w['read'] is False
      and 'authorization' not in w['headers'] and w['headers'].get('content-type') == 'application/json',
      f"the action as corecat found it: its part, method, route as declared, read or not, the headers but the token ({ {k: w[k] for k in ('part', 'method', 'route', 'read')} })")
n = len(seen)
check(t.post('/api/bibcat/store/folders', json={'name': 'C'}).status_code not in (401, 403) and len(seen) == n,
      "a hub's token (for every app): token_allows not asked, as a browser's sign-in")
check(t2.get('/api/bibcat/files').status_code == 200 and len(seen) == n, "the app's own routes: not asked (the app checks its own)")
bib.token_fn = lambda user, action: 1 / 0
import contextlib, io
with contextlib.redirect_stdout(io.StringIO()):
    check(t2.get('/api/bibcat/store').status_code in (401, 403), 'a token_allows that fails: refused')
bib.token_fn = None
check(t2.get('/api/bibcat/_ask').status_code in (401, 403) and t.get('/api/bibcat/_ask').status_code not in (401, 403),
      "/_ask: not with an app's token unless the app says so; a hub's token as ever")
bib.ask_tokens = True
check(t2.get('/api/bibcat/_ask').status_code not in (401, 403), '... App(ask_tokens=True): its tokens may ask')
bib.ask_tokens = False

# ---------- seen, and ended: the account page, the admin's, the hub itself ----------
mine = a.get('/api/core/me/sessions').json()['sessions']
toks = [s for s in mine if s['kind'] == 'token']
check(len(toks) == 2 and all(s['client'] == HUB for s in toks) and sorted(str(s['apps']) for s in toks) == ["None", "['bibcat']"], f"listed on the account page with the sign-ins: the hub's, for which apps ({toks})")
kinds = [e['kind'] for e in a.get('/api/core/me/events').json()['events']]
check('connected' in kinds, 'connecting: in the security record')
tid = next(s['id'] for s in toks if s['apps'] == ['bibcat'])
check(a.delete(f'/api/core/me/sessions/{tid}').status_code == 200 and t2.get('/api/bibcat/files').status_code == 401, 'ended from the account page: no use any more')
admin_list = c.get('/api/core/admin/tokens').json()['tokens']
check([x['user']['username'] for x in admin_list] == ['ann'] and admin_list[0]['client'] == HUB, "the admin sees each account's tokens")
check(t.get('/api/core/admin/tokens').status_code == 403, '(not with a token)')
check(t.delete('/api/core/token').status_code == 200 and t.get('/api/core/me').status_code == 401, 'the hub lets go of it (disconnect): ended')
check('disconnected' in [e['kind'] for e in a.get('/api/core/me/events').json()['events']], 'in the record too')
v, q = ask()
_, back = code_for(a, q)
t3 = TestClient(app, client=('192.0.2.18', 1), headers={'Authorization': 'Bearer ' + hub.post('/api/core/token', json={'code': back['code'][0], 'verifier': v}).json()['token']})
tid3 = c.get('/api/core/admin/tokens').json()['tokens'][0]['id']
check(c.delete(f'/api/core/admin/tokens/{tid3}').status_code == 200 and t3.get('/api/core/me').status_code == 401, 'ended by the admin: no use')
v, q = ask()
_, back = code_for(a, q)
t4 = TestClient(app, client=('192.0.2.19', 1), headers={'Authorization': 'Bearer ' + hub.post('/api/core/token', json={'code': back['code'][0], 'verifier': v}).json()['token']})
a.post('/api/core/me/password', json={'current': 'annpass99', 'new': 'annpass100'})
check(t4.get('/api/core/me').status_code == 401, 'the password changed: the tokens ended with the other sign-ins')
c.patch('/api/core/admin/users/' + str(a.get('/api/core/me').json()['id']), json={'disabled': True})
check(a.get('/api/core/me').status_code == 401, '(turned off: signed out)')
c.patch('/api/core/admin/users/' + str(c.get('/api/core/admin/users').json()['users'][1]['id']), json={'disabled': False})
a.post('/api/core/login', json={'username': 'ann', 'password': 'annpass100'})

# ---------- CORS: the hub's origin only ----------
pre = TestClient(app, client=('192.0.2.20', 1)).options('/api/tabcat/sync/ops', headers={'Origin': HUB, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type',
                                                                                           'Access-Control-Request-Private-Network': 'true'})
check(pre.status_code == 204 and pre.headers.get('access-control-allow-origin') == HUB and 'Authorization' in pre.headers.get('access-control-allow-headers', '')
      and pre.headers.get('access-control-allow-private-network') == 'true' and not pre.headers.get('access-control-allow-credentials'),
      f'asked first by the browser, from the hub: allowed (its headers, a private address too), no credentials ({dict(pre.headers)})')
own = TestClient(app, client=('192.0.2.24', 1)).options('/api/tabcat/sync/ops', headers={'Origin': HUB, 'Access-Control-Request-Method': 'GET',
                                                                                           'Access-Control-Request-Headers': 'authorization, x-tabcat-secret, x-nocat-secret, x-other'})
allowed = [x.strip().lower() for x in own.headers.get('access-control-allow-headers', '').split(',')]
check('x-tabcat-secret' in allowed and 'x-nocat-secret' not in allowed and 'x-other' not in allowed and 'authorization' in allowed,
      f"an app's own header (X-<app>-…, an app that runs here) allowed; another's, or any other, not ({allowed})")
bad = TestClient(app, client=('192.0.2.21', 1)).options('/api/tabcat/sync/ops', headers={'Origin': EVIL, 'Access-Control-Request-Method': 'POST'})
check('access-control-allow-origin' not in bad.headers, 'from another site: not allowed')
check('access-control-allow-origin' not in TestClient(app, client=('192.0.2.22', 1)).get('/api/core/server', headers={'Origin': EVIL}).headers, '(its answers not readable there either)')
r = c.put('/api/core/admin/settings', json={'hub_origins': ['https://hub.example.org', 'https://lab.example.ts.net:10000/']})
check(r.status_code == 200 and r.json()['hub_origins'] == ['https://hub.example.org', 'https://lab.example.ts.net:10000'] and r.json()['config_hubs'] == [HUB], 'the admin adds hubs, beside the configured one')
check(c.put('/api/core/admin/settings', json={'hub_origins': ['javascript:alert(1)']}).status_code == 400 and c.put('/api/core/admin/settings', json={'hub_origins': 'x'}).status_code == 400, 'only origins')
pre2 = TestClient(app, client=('192.0.2.23', 1)).options('/api/core/me', headers={'Origin': 'https://hub.example.org', 'Access-Control-Request-Method': 'GET'})
check(pre2.headers.get('access-control-allow-origin') == 'https://hub.example.org', 'an added hub: allowed')
v, q = ask(**{'return': 'https://hub.example.org/connected'})
check(code_for(a, q)[0].status_code == 200, 'and may be connected')
check(C.load(tempfile.mkdtemp(), hub_origins='https://a.example, https://b.example/').hub_origins == ('https://a.example', 'https://b.example'), 'the configured hubs: config.toml, the environment, the command line')

# ---------- an app's extension connecting itself (chrome.identity: back to https://<its id>.chromiumapp.org) ----------
TABCAT_EXT = 'ojkddimicblompbmfelkfocpgmeflaib'  # (tabcat's, in the Chrome Web Store: known by default)
ext_back = f'https://{TABCAT_EXT}.chromiumapp.org/connected'
v, q = ask(**{'return': ext_back})
r = a.get('/connect', params=q)
check(r.status_code == 200 and b"tabcat&#x27;s extension" in r.content, "a known extension: asked as the app's extension, not by its id")
r, back = code_for(a, q)
check(r.status_code == 200 and r.json()['url'].startswith(ext_back + '?code='), 'back to the extension with a code')
ext = TestClient(app, client=('192.0.2.50', 1), headers={'Origin': f'chrome-extension://{TABCAT_EXT}'})
got_e = ext.post('/api/core/token', json={'code': back['code'][0], 'verifier': v}).json()
check(got_e.get('apps') == ['tabcat'] and got_e.get('token'), f"its token: for its own app only, whatever it asked ({got_e.get('apps')})")
te = TestClient(app, client=('192.0.2.51', 1), headers={'Authorization': f"Bearer {got_e['token']}"})
check(te.get('/api/tabcat/tabs').status_code == 200 and te.get('/api/bibcat/files').status_code == 403, "its app's API, not another's")
v, q = ask(**{'return': ext_back, 'apps': 'bibcat'})
check(a.get('/connect', params=q).status_code == 400, "an extension asking for another app: refused")
other_ext = 'a' * 32
v, q = ask(**{'return': f'https://{other_ext}.chromiumapp.org/connected'})
check(a.get('/connect', params=q).status_code == 400, 'an extension this server does not know: refused')
r = c.put('/api/core/admin/settings', json={'extensions': [f'{other_ext}=bibcat']})
check(r.status_code == 200 and r.json()['extensions'] == [f'{other_ext}=bibcat'] and f'{TABCAT_EXT}=tabcat' in r.json()['config_extensions'], 'the admin adds one (a build to be tried)')
check(a.get('/connect', params=q).status_code == 200, 'then it may connect')
check(c.put('/api/core/admin/settings', json={'extensions': ['nonsense']}).status_code == 400, 'only "<id>=<app>"')
v, q = ask(**{'return': ext_back})
_, back = code_for(a, q)
check(TestClient(app, client=('192.0.2.52', 1), headers={'Origin': f'chrome-extension://{other_ext}'}).post('/api/core/token', json={'code': back['code'][0], 'verifier': v}).status_code == 400,
      "a code taken by another extension: refused")

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
