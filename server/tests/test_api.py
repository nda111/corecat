"""The server's API, without a browser: first account, signing in, accounts, sign-up modes, invitations, the admin's
limits, sync, shares, mail, backups; and two test apps on it as plugins (plugins/: like tabcat's open tabs and bibcat's
files). Copied from tabcat-server 1.x's tests/test_api.py, its paths under /api/core/ and /api/<app>/.
Run: uv run python tests/test_api.py"""
import os, sys, tempfile, time
os.environ.setdefault('CORECAT_NO_UPDATES', '1'); os.environ.setdefault('CORECAT_NO_DIALOG', '1'); os.environ.setdefault('CORECAT_NO_TAILSCALE', '1'); os.environ.setdefault('CORECAT_NO_MDNS', '1')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from fastapi.testclient import TestClient
from corecat import config as C
from corecat.server import create_app
from plugins import bibcat_like, tabcat_like

APPS = [tabcat_like.app, bibcat_like.app]  # (test apps, as tabcat and bibcat will be: see plugins/)
failed = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: failed.append(msg)

app = create_app(C.load(tempfile.mkdtemp()), apps=APPS)
c = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))  # (on the server's own computer)
remote = TestClient(app, follow_redirects=False, client=('203.0.113.9', 50000))

# setting it up: only from the server's own computer (a forwarded address from elsewhere counts for nothing)
check(b'setupHereTitle' in remote.get('/setup').content, 'from elsewhere, /setup says the server is not set up yet')
check(remote.post('/api/core/setup', json={'username': 'evil', 'password': '12345678'}, headers={'X-Forwarded-For': '127.0.0.1'}).status_code == 403, 'and refuses it there, a forged X-Forwarded-For too')
J = lambda **kw: kw

# no account yet: / sends you to make the first one
check(c.get('/').headers.get('location') == '/setup', 'no account yet: / goes to /setup')
check(c.get('/_server/pages.js').headers.get('cache-control') == 'no-cache', "the pages' scripts: looked at again each time (not kept old after an update)")
check(c.get('/manifest.webmanifest').status_code == 404 and c.get('/index.html').status_code == 404, "no app's pages here: they are opened at <app>.ghyeok.com")
check(c.get('/api/core/server').json()['setup'] is True, '/api/core/server says it needs setting up')
check(c.post('/api/core/setup', data='x').status_code == 415, 'the API takes JSON only')
check(c.post('/api/core/logout', headers={'Sec-Fetch-Site': 'same-site'}).status_code == 403 and c.post('/api/core/logout', headers={'Sec-Fetch-Site': 'cross-site', 'Origin': 'http://localhost:3000'}).status_code == 403,
      "a change asked from another site, or another port of this one: refused")
check(c.post('/api/core/setup', json=J(username='a', password='12345678'), headers={'Sec-Fetch-Site': 'cross-site', 'Origin': 'chrome-extension://abc'}).status_code == 400, "the extension's own: let through")
check(c.post('/api/core/setup', json=J(username='a', password='12345678')).status_code == 400, 'a one-letter username is refused')
r = c.post('/api/core/setup', json=J(username='boss', password='correct horse'))
check(r.status_code == 200 and 'corecat_session' in r.cookies, 'the first account is made, and signed in')
check('httponly' in r.headers['set-cookie'].lower() and 'samesite=lax' in r.headers['set-cookie'].lower(), '(its cookie: HttpOnly, SameSite=Lax)')
check(c.get('/api/core/me').json()['admin'] is True, 'it is an admin')
check(c.post('/api/core/setup', json=J(username='x2', password='12345678')).status_code == 409, 'a second "first" account is refused')
check(c.get('/').headers.get('location') == '/account' and b'<title>corecat</title>' in c.get('/account').content, 'signed in: / goes to the account page, the product named')
check(c.get('/admin').status_code == 200, 'and the admin page')

# accounts
r = c.post('/api/core/admin/users', json=J(username='kid', password='kidpass99'))
check(r.status_code == 200 and r.json()['admin'] is False, 'an admin adds a user')
kid = r.json()['id']
check(c.post('/api/core/admin/users', json=J(username='KID', password='kidpass99')).status_code == 409, 'usernames are unique, whatever the case')
boss = c.get('/api/core/me').json()['id']
check(c.patch(f'/api/core/admin/users/{boss}', json=J(admin=False)).status_code == 409, 'the last admin stays an admin')
check(c.delete(f'/api/core/admin/users/{boss}').status_code == 409, "you can't delete yourself")
check(c.patch(f'/api/core/admin/users/{boss}', json=J(password='random-one-1')).status_code == 409 and c.get('/api/core/me').status_code == 200, 'an admin can’t reset their own password there (it signed them out): their account page changes it')

# signing in as someone else
k = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50001))
check(k.get('/').headers.get('location') == '/login', 'signed out: / goes to /login')
check(k.post('/api/core/login', json=J(username='kid', password='wrong one')).status_code == 401, 'a wrong password is refused')
check(k.post('/api/core/login', json=J(username='kid', password='kidpass99')).status_code == 200, 'the right one signs in')
check(k.get('/api/core/admin/users').status_code == 403 and k.get('/admin').headers.get('location') == '/', "a user can't use the admin page")
c.patch(f'/api/core/admin/users/{kid}', json=J(disabled=True))
check(k.get('/api/core/me').status_code == 401, 'turned off: signed out at once')
check(k.post('/api/core/login', json=J(username='kid', password='kidpass99')).status_code == 403, 'and can’t sign in')
c.patch(f'/api/core/admin/users/{kid}', json=J(disabled=False, password='newpass123'))
check(k.post('/api/core/login', json=J(username='kid', password='newpass123')).status_code == 200, 'turned on with a new password: signs in with it')
check(k.post('/api/core/me/password', json={'current': 'newpass123', 'new': 'mine-now-1'}).status_code == 200, 'a user changes their password')

# sign-up modes and invitations
n = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50002))
check(n.post('/api/core/signup', json=J(username='new1', password='12345678')).status_code == 403, 'sign-up closed: refused')
c.put('/api/core/admin/settings', json=J(signup='open'))
check(n.post('/api/core/signup', json=J(username='new1', password='12345678')).status_code == 200, 'open: anyone signs up')
c.put('/api/core/admin/settings', json=J(signup='invite'))
c.put('/api/core/admin/settings', json=J(signup='closed'))
code0 = c.post('/api/core/admin/invites', json=J(days=7)).json()['code']
n0 = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50002))
check(n0.post('/api/core/signup', json=J(username='sneak', password='12345678', invite=code0)).status_code == 403, 'closed: an invitation link does not work either')
c.put('/api/core/admin/settings', json=J(signup='invite'))
n2 = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50002))
check(n2.post('/api/core/signup', json=J(username='new2', password='12345678')).status_code == 403, 'by invitation: none, refused')
code = c.post('/api/core/admin/invites', json=J(days=7)).json()['code']
r = n2.post('/api/core/signup', json=J(username='new2', password='12345678', invite=code))
check(r.status_code == 200 and 'set-cookie' not in r.headers and n2.get('/api/core/me').status_code == 401, 'with one, signs up (not signed in: the sign-in page follows)')
n2.post('/api/core/login', json=J(username='new2', password='12345678'))
space2 = n2.get('/api/core/me').json()['space']
n3 = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50002))
check(n3.post('/api/core/signup', json=J(username='new3', password='12345678', invite=code)).status_code == 403, 'an invitation is used once')
check('new2' in [i['used_by'] for i in c.get('/api/core/admin/invites').json()['invites']], 'the admin sees who used it')

# deleting your own account (the last admin can't)
check(n2.request('DELETE', '/api/core/me', json={'confirm': True}).status_code == 403, 'deleting your account: not without your password')
check(n2.request('DELETE', '/api/core/me', json={'confirm': True, 'password': '12345678'}).status_code == 200 and n2.get('/api/core/me').status_code == 401, 'a user deletes their own account, and is signed out')
check(n2.post('/api/core/login', json=J(username='new2', password='12345678')).status_code == 401, 'it is gone')
c.put('/api/core/admin/settings', json=J(signup='open'))
n4 = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50007))
n4.post('/api/core/signup', json=J(username='new2', password='12345678')); n4.post('/api/core/login', json=J(username='new2', password='12345678'))
me4 = n4.get('/api/core/me').json()
check(me4['space'] != space2 and len(me4['space']) == 24, f'made again under the same name: a data key of its own, not the deleted one\'s ({space2} → {me4["space"]})')
c.put('/api/core/admin/settings', json=J(signup='invite'))
# a tabcat-server 1.x database isn't opened (no 1.x compatibility: hubcat's migration tool moves one over), nor any other
import sqlite3, pathlib
from corecat.db import DB, NotOurs, SCHEMA_VERSION, TooNew
old_dir = pathlib.Path(tempfile.mkdtemp())
con = sqlite3.connect(old_dir / 'tabcat.db')
con.executescript("create table users (id integer primary key, username text); create table sync_ops (user_id integer); pragma user_version = 2;")
con.commit(); con.close()
try:
    DB(old_dir / 'tabcat.db'); check(False, 'a tabcat-server 1.x database is refused')
except NotOurs as e:
    check('1.x' in str(e) and not list(old_dir.glob('*.bak')), f'a tabcat-server 1.x database is refused, saying what it is, nothing changed ({e})')
new_dir = pathlib.Path(tempfile.mkdtemp())
fresh = DB(new_dir / 'corecat.db')
check(fresh.one('pragma user_version')[0] == SCHEMA_VERSION and not list(new_dir.glob('*.bak')), 'a new file: numbered, no copy')
fresh.run(f'pragma user_version = {SCHEMA_VERSION + 1}'); fresh.conn.close()
try:
    DB(new_dir / 'corecat.db'); check(False, 'a file from a newer server is refused')
except TooNew as e:
    check('newer' in str(e), 'a file from a newer server is refused, saying why')
import subprocess
r = subprocess.run([sys.executable, '-m', 'corecat', 'make-admin', 'x', '--data-dir', str(new_dir)], capture_output=True, text=True,
                   cwd=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
check(r.returncode != 0 and 'newer server' in r.stderr and 'Traceback' not in r.stderr, f'the command line says so, not a traceback ({r.stderr.strip()[:80]})')
check(c.request('DELETE', '/api/core/me', json={'confirm': True, 'password': 'correct horse'}).status_code == 409, 'the last admin can’t delete themselves')

# throttling
t = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50002))
codes = [t.post('/api/core/login', json=J(username='boss', password='nope nope')).status_code for _ in range(9)]
check(codes[-1] == 429, f'many wrong passwords: it waits ({codes[-2:]})')

# security settings: the login limit as set; staying signed in off; signing everyone out
check(c.put('/api/core/admin/settings', json=J(login_tries=2)).status_code == 400 and c.put('/api/core/admin/settings', json=J(session_days=-1)).status_code == 400, 'settings out of range are refused')
check(c.put('/api/core/admin/settings', json=J(login_tries=3, login_lock_minutes=5)).json()['login_tries'] == 3, 'the login limit is set')
t3 = TestClient(app, follow_redirects=False, client=('192.0.2.5', 1))
codes = [t3.post('/api/core/login', json=J(username='boss', password='nope nope')).status_code for _ in range(4)]
check(codes == [401, 401, 401, 429], f'…and counts: three wrong, then a wait ({codes})')
c.put('/api/core/admin/settings', json=J(session_days=0))
s0 = TestClient(app, follow_redirects=False, client=('192.0.2.6', 1))
cookie = s0.post('/api/core/login', json=J(username='kid', password='mine-now-1')).headers['set-cookie'].lower()
check('max-age' not in cookie and 'expires' not in cookie and s0.get('/api/core/me').status_code == 200, 'staying signed in off: a cookie for as long as the browser is open')
c.put('/api/core/admin/settings', json=J(session_days=30))
check(c.get('/api/core/admin/info').json()['sessions'] >= 2 and c.get('/api/core/admin/info').json()['setup_from'] == ['127.0.0.1/32', '::1/128'], 'info tells the sessions and the addresses set at start')
check(c.post('/api/core/admin/logout-all').status_code == 200 and s0.get('/api/core/me').status_code == 401 and c.get('/api/core/me').status_code == 200, 'signing everyone out: all but you')

# the admin page from an address it isn't open to
app2 = create_app(C.load(tempfile.mkdtemp(), admin_from='10.0.0.0/8'), apps=APPS)
a2 = TestClient(app2, follow_redirects=False, client=('127.0.0.1', 50003))
a2.post('/api/core/setup', json=J(username='root', password='12345678'))
check(a2.get('/api/core/admin/users').status_code == 403 and b'adminHereTitle' in a2.get('/admin').content, 'admin_from: from elsewhere, no admin page')
a3 = TestClient(app2, follow_redirects=False, client=('10.1.2.3', 50004))
a3.post('/api/core/login', json=J(username='root', password='12345678'))
check(a3.get('/api/core/admin/users').status_code == 200, 'and from an address it is open to, the admin page')

# attacks: SQL in what's sent changes nothing; big bodies and floods are turned away; framing refused
check(t.post('/api/core/login', json=J(username="boss' OR '1'='1' --", password="x' OR '1'='1")).status_code in (401, 429), 'SQL in a username or password signs no one in')
check(c.get('/api/core/username', params={'name': "x' OR 1=1 --"}).json() == {'valid': False, 'free': False}, '…nor reads anything')
check(c.post('/api/core/admin/users', content=b'{"username": "' + b'a' * 70000 + b'"}', headers={'Content-Type': 'application/json'}).status_code == 413, 'a body over 64 KB is turned away')
r = c.get('/login?add=1')  # (signed in: the form only to add another account)
check(r.headers.get('x-frame-options') == 'DENY' and r.headers.get('x-content-type-options') == 'nosniff', 'pages may not be framed by other sites, nor their types guessed')
flood = TestClient(create_app(C.load(tempfile.mkdtemp()), apps=APPS), follow_redirects=False, client=('198.51.100.7', 1))
codes = [flood.get('/api/core/server').status_code for _ in range(245)]
check(codes.count(429) >= 5 and codes[0] == 200, f'a flood from one address is turned away after 240 calls a minute ({codes.count(429)} refused)')
fl = [e for e in flood.app.state.db.q("select * from events where kind = 'rate_limited'")]
check(len(fl) == 1 and fl[0]['ip'] == '198.51.100.7', f'and kept in the security record once (not once a call): {len(fl)}')
check(c.get('/api/core/username', params={'name': 'boss'}).json() == {'valid': True, 'free': False} and c.get('/api/core/username', params={'name': 'nobody9'}).json()['free'] is True, 'the username check: taken, or free')

# moving the database: only on the server's own computer; nothing may be there already; kept for the next start
a3.post('/api/core/login', json=J(username='root', password='12345678'))
check(a3.post('/api/core/admin/database', json={'path': tempfile.mkdtemp()}).status_code == 403, 'moving the database from another computer: refused')
info0 = c.get('/api/core/admin/info').json()
check(info0['here'] is True and info0['db_path'].endswith('corecat.db'), 'info tells where the database is, and that this is the server computer')
check(c.post('/api/core/admin/database', json={'path': 'relative/place'}).status_code == 400, 'a relative path: refused')
taken = tempfile.mkdtemp(); open(os.path.join(taken, 'corecat.db'), 'w').close()
check(c.post('/api/core/admin/database', json={'path': taken}).status_code == 409, 'a file there already: refused')
dest_dir = tempfile.mkdtemp()
r = c.post('/api/core/admin/database', json={'path': dest_dir})
moved = os.path.join(os.path.realpath(dest_dir), 'corecat.db')
check(r.status_code == 200 and r.json()['db_path'] == moved and os.path.exists(moved) and not os.path.exists(info0['db_path']), f'moved to a folder: hubcat.db there, the old file gone ({r.json()})')
check(c.get('/api/core/me').status_code == 200 and c.get('/api/core/admin/users').status_code == 200, 'and the server goes on with it, signed in as before')
check(C.load(app.state.config.data_dir).db_path == pathlib.Path(moved), 'the next start finds it there (config.toml)')

# the Save dialog on the server's computer (stood in for here): its path, or none there (501: the page asks for one)
from corecat import dialogs
dialogs.save_file = lambda title, start: '/picked/tabcat.db'
check(c.post('/api/core/admin/database/pick', json={'title': 'x'}).json() == {'path': '/picked/tabcat.db'}, 'picking a place: the dialog’s path')
dialogs.save_file = lambda title, start: False
check(c.post('/api/core/admin/database/pick', json={}).status_code == 501, 'no dialog on the server computer: 501')
check(a3.post('/api/core/admin/database/pick', json={}).status_code == 403, 'and from elsewhere: refused')

# profile photos: a small image as a data: URL; shown to who's signed in; removed again
PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
check(c.put('/api/core/me/avatar', json={'image': 'data:text/html;base64,PHNjcmlwdD4='}).status_code == 400 and c.put('/api/core/me/avatar', json={'image': 'data:image/png;base64,' + 'A' * 70000}).status_code in (400, 413), 'a profile photo that is not a small image: refused')
r = c.put('/api/core/me/avatar', json={'image': PNG})
url = r.json()['avatar']
check(r.status_code == 200 and url.startswith('/api/core/users/') and c.get(url).headers['content-type'] == 'image/png' and c.get(url).content[:4] == b'\x89PNG', f'a photo is set and served as an image ({url})')
check(TestClient(app, client=('192.0.2.9', 1)).get(url).status_code == 401, 'not to anyone signed out')
check(c.delete('/api/core/me/avatar').json()['avatar'] is None and c.get(url).status_code == 404, 'removed: gone')
# the account's vault (corecat 1.1.0): its salt and check only, made once, for every app of the account
VAULT = {'v': 1, 'salt': 'c2FsdHNhbHRzYWx0c2FsdA==', 'check': {'iv': 'aXZpdml2aXZpdml2', 'data': 'bG9ja2VkIGNoZWNrIHRleHQ='}}
check(c.get('/api/core/vault').json() == {'vault': None}, 'no vault at first')
check(TestClient(app, client=('192.0.2.40', 1)).get('/api/core/vault').status_code == 401, "signed out: no one's vault")
bad = [{'v': 2, 'salt': 'YQ==', 'check': VAULT['check']}, {**VAULT, 'key': 'c2VjcmV0'}, {**VAULT, 'salt': '<script>'}, {**VAULT, 'check': {'iv': 'YQ==', 'data': 'A' * 400}}, 'x', None]
check(all(c.put('/api/core/vault', json={'vault': b}).status_code == 400 for b in bad), "what isn't a vault's salt and check alone: refused (nothing else kept, a key least of all)")
r = c.put('/api/core/vault', json={'vault': VAULT})
check(r.status_code == 200 and c.get('/api/core/vault').json() == {'vault': VAULT}, 'made: kept as it came, and given back')
r = c.put('/api/core/vault', json={'vault': {**VAULT, 'salt': 'b3RoZXI='}})
check(r.status_code == 409 and r.json()['vault'] == VAULT and c.get('/api/core/vault').json()['vault'] == VAULT, "made again (another browser, meanwhile): refused, the one there given back, unchanged")
other = TestClient(app, follow_redirects=False, client=('198.51.100.41', 1))
c.post('/api/core/admin/users', json=J(username='vaultless', password='vaultless1')); other.post('/api/core/login', json=J(username='vaultless', password='vaultless1'))
check(other.get('/api/core/vault').json() == {'vault': None}, "another account's: its own (none)")
# (its vault password forgotten: started anew, with the account's own password; from elsewhere, as this computer's tries are held off)
other.put('/api/core/vault', json={'vault': VAULT})
check(other.post('/api/core/vault/reset', json={'password': 'wrong one'}).status_code == 403 and other.get('/api/core/vault').json()['vault'] == VAULT, "forgotten, started anew: not without the account's own password")
check(other.post('/api/core/vault/reset', json={'password': 'vaultless1'}).json() == {'vault': None} and other.get('/api/core/vault').json() == {'vault': None}, 'with it: gone')
V2 = {**VAULT, 'v': 2, 'salt': 'bmV3', 'key': {'iv': 'aXZpdml2aXZpdml2', 'data': 'bG9ja2VkIGtleQ=='}}
check(other.put('/api/core/vault', json={'vault': V2}).status_code == 200 and other.get('/api/core/vault').json()['vault'] == V2, 'and made anew (a vault of 1.2.0: its key locked in it too)')
check(other.put('/api/core/vault', json={'vault': {**V2, 'v': 1}}).status_code in (400, 409) and c.put('/api/core/vault', json={'vault': {**VAULT, 'v': 2}}).status_code == 400, 'a v 1 with a key, a v 2 without: not vaults')
check(any(e['kind'] == 'vault_reset' for e in other.get('/api/core/me/events?limit=100').json()['events']), 'its starting anew: in the security record')
# (its vault password changed, on the account page: the key locked anew in the browser, sent with the sign-in password)
MOVED = {**V2, 'salt': 'bW92ZWQ=', 'key': {'iv': 'bmV3aXZuZXdpdg==', 'data': 'a2V5IGFnYWlu'}}
ch = lambda **kw: other.post('/api/core/vault/change', json={'password': 'vaultless1', 'from': 'bmV3', 'vault': MOVED, **kw})
check(ch(password='wrong one').status_code == 403 and other.get('/api/core/vault').json()['vault'] == V2, "changing it: not without the account's own sign-in password")
r = ch(**{'from': 'b2xk'})
check(r.status_code == 409 and r.json()['vault'] == V2, 'changed elsewhere meanwhile (another salt): refused, the one there given back')
check(ch(vault={**MOVED, 'v': 1}).status_code == 400 and ch(vault={**MOVED, 'check': {'iv': 'eA==', 'data': 'eQ=='}}).status_code == 400, 'only to a v 2, of the same key (its check the same)')
check(ch().json() == {'vault': MOVED} and other.get('/api/core/vault').json()['vault'] == MOVED, 'changed')
check(ch().status_code == 409, 'and again from the old one: changed meanwhile')
check(any(e['kind'] == 'vault_changed' for e in other.get('/api/core/me/events?limit=100').json()['events']), 'its change: in the security record')
check(any(e['kind'] == 'vault_made' for e in c.get('/api/core/me/events?limit=100').json()['events']), 'its making: in the security record')


# several accounts in one browser: signing in again adds one; switching; signing out goes to the next
m = TestClient(app, follow_redirects=False, client=('192.0.2.20', 1))
c.post('/api/core/admin/users', json=J(username='ann', password='annpass99')); c.post('/api/core/admin/users', json=J(username='ben', password='benpass99'))
m.post('/api/core/login', json=J(username='ann', password='annpass99'))
m.post('/api/core/login', json=J(username='ben', password='benpass99'))
acc = m.get('/api/core/accounts').json()['accounts']
check([a['username'] for a in acc] == ['ben', 'ann'] and acc[0]['current'] and not acc[1]['current'], f'signed in twice: both accounts, the newest in use ({[a["username"] for a in acc]})')
m.post('/api/core/login', json=J(username='ann', password='annpass99'))
check([a['username'] for a in m.get('/api/core/accounts').json()['accounts']] == ['ann', 'ben'] and m.get('/api/core/accounts').json()['max'] == 5, 'the same one again: still one each, it in use')
ann_id = next(a['id'] for a in acc if a['username'] == 'ann'); ben_id = next(a['id'] for a in acc if a['username'] == 'ben')
check(m.post('/api/core/accounts/switch', json={'id': ben_id}).status_code == 200 and m.get('/api/core/me').json()['username'] == 'ben', 'switching: ben in use')
check(m.post('/api/core/accounts/switch', json={'id': 99999}).status_code == 404, 'an account not signed in here: no switching to it')
c.post('/api/core/admin/users', json=J(username='cal', password='calpass99'))
m.post('/api/core/login', json=J(username='cal', password='calpass99'))
cal_id = m.get('/api/core/me').json()['id']
check(m.post('/api/core/accounts/logout', json={'id': ann_id}).status_code == 200 and [a['username'] for a in m.get('/api/core/accounts').json()['accounts']] == ['cal', 'ben'], 'signing out of another account: it goes, the one in use stays')
m.post('/api/core/accounts/switch', json={'id': ben_id}); m.post('/api/core/accounts/logout', json={'id': cal_id})
m.post('/api/core/login', json=J(username='ann', password='annpass99')); m.post('/api/core/accounts/switch', json={'id': ben_id})
r = m.post('/api/core/logout')
check(r.json()['next'] == 'ann' and m.get('/api/core/me').json()['username'] == 'ann', 'signing out of ben: ann takes over')
check(m.post('/api/core/logout').json()['next'] is None and m.get('/api/core/me').status_code == 401, 'and signing out of ann: signed out')

# the account in use gone (its sign-in ended): another signed in here takes over; at the limit, the sign-in
# page can sign out of any of them (no account in use needed)
x = TestClient(app, follow_redirects=False, client=('192.0.2.30', 1))
x.post('/api/core/login', json=J(username='ben', password='benpass99')); x.post('/api/core/login', json=J(username='ann', password='annpass99'))
import sqlite3 as _sq
db_ = app.state.db
from corecat import auth as _auth
db_.run('delete from sessions where token = ?', _auth.token_hash(x.cookies.get('corecat_session')))
r = x.get('/')
r = x.get('/account')
check(r.status_code in (302, 307) and r.headers['location'] == '/account', f'ann’s sign-in ended: the account page goes on as ben ({r.headers.get("location")})')
check(x.get('/api/core/me').json()['username'] == 'ben', 'ben in use now')
db_.run('delete from sessions where token = ?', _auth.token_hash(x.cookies.get('corecat_session')))
check(x.get('/api/core/me').status_code == 401, 'and none left: signed out')
y = TestClient(app, follow_redirects=False, client=('192.0.2.31', 1))
y.post('/api/core/login', json=J(username='ben', password='benpass99')); y.post('/api/core/login', json=J(username='ann', password='annpass99'))
here = y.get('/api/core/accounts/here').json()
check(sorted(a['username'] for a in here['accounts']) == ['ann', 'ben'] and here['max'] == 5, 'the sign-in page sees the accounts signed in here')
check(y.post('/api/core/accounts/logout', json={'id': ben_id}).status_code == 200 and [a['username'] for a in y.get('/api/core/accounts/here').json()['accounts']] == ['ann'], 'and signs out of one of them')

# a name to go by, beside the username
check(c.put('/api/core/me/name', json={'name': '  The   Boss '}).json()['name'] == 'The Boss', 'a name is set (its spaces tidied)')
check(c.put('/api/core/me/name', json={'name': 'x' * 41}).status_code == 400, 'too long: refused')
check(c.put('/api/core/me/name', json={'name': ''}).json()['name'] == '', 'and cleared again')
r = c.post('/api/core/admin/users', json=J(username='named1', password='named1pass', name='Named One'))
check(r.json()['name'] == 'Named One', 'an admin adds a user with a name')

# where this account is signed in: each device, its address, since when; signing out of one from here
d1 = TestClient(app, follow_redirects=False, client=('192.0.2.40', 1), headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36'})
d2 = TestClient(app, follow_redirects=False, client=('192.0.2.41', 1), headers={'User-Agent': 'Mozilla/5.0 (iPhone) Version/18 Mobile Safari/604.1'})
d1.post('/api/core/login', json=J(username='ann', password='annpass99')); d2.post('/api/core/login', json=J(username='ann', password='annpass99'))
ss = d1.get('/api/core/me/sessions').json()['sessions']
mine = [x for x in ss if x['current']]
other = next(x for x in ss if x['ip'] == '192.0.2.41')
check(len(mine) == 1 and mine[0]['ip'] == '192.0.2.40' and 'Windows' in mine[0]['agent'] and other['created_at'] > 0, f'the sessions: this one, the other device, with their addresses ({len(ss)})')
check(d1.delete(f"/api/core/me/sessions/{mine[0]['id']}").status_code == 400, 'this one is signed out of by signing out, not from the list')
check(d1.delete(f"/api/core/me/sessions/{other['id']}").status_code == 200 and d2.get('/api/core/me').status_code == 401, 'the other device signed out of from here')
check(d1.get('/api/core/me').status_code == 200, 'this one still signed in')
n_before = len(d1.get('/api/core/me/sessions').json()['sessions'])
d1.post('/api/core/login', json=J(username='ann', password='annpass99'))
check(len(d1.get('/api/core/me/sessions').json()['sessions']) == n_before, 'signing in again in the same browser: still one sign-in for it, not another device')

# ended sign-ins are cleared away (on each new one), not kept for ever
app.state.db.run("insert into sessions (token, user_id, created_at, expires_at) values ('oldone', ?, 0, 1)", boss)
TestClient(app, client=('192.0.2.50', 1)).post('/api/core/login', json=J(username='ann', password='annpass99'))
check(app.state.db.one("select count(*) n from sessions where token = 'oldone'")['n'] == 0, 'an ended sign-in is cleared away when another is made')

# two-step sign-in: optional, per account
from corecat import totp as T2
import time as _t
z = TestClient(app, follow_redirects=False, client=('192.0.2.60', 1))
c.post('/api/core/admin/users', json=J(username='zed', password='zedpass99'))
z.post('/api/core/login', json=J(username='zed', password='zedpass99'))
check(z.get('/api/core/me').json()['twofa'] is False, 'two-step sign-in: off unless turned on')
check(z.post('/api/core/me/2fa/start', json={}).status_code == 403, 'turning 2FA on: not without the password')
st = z.post('/api/core/me/2fa/start', json={'password': 'zedpass99'}).json()
check(st['uri'].startswith('otpauth://totp/') and '<svg' in st['qr'], 'turning it on: a secret, its link and QR code')
check(z.post('/api/core/me/2fa/confirm', json={'code': '000000'}).status_code == 400, 'a wrong code: not on')
now = int(_t.time()) // 30
rc = z.post('/api/core/me/2fa/confirm', json={'code': T2._code(st['secret'], now)}).json()['recovery']
check(len(rc) == 10 and z.get('/api/core/me').json()['twofa'] is True, 'the right code: on, with ten recovery codes')
z.post('/api/core/logout')
r = z.post('/api/core/login', json=J(username='zed', password='zedpass99'))
check(r.json().get('need') == 'code' and 'set-cookie' not in r.headers, 'signing in: the password alone is not enough')
tk = r.json()['ticket']
check(z.post('/api/core/login/code', json={'ticket': tk, 'code': T2._code(st['secret'], now)}).status_code == 401, 'a code already used: refused')
check(z.post('/api/core/login/code', json={'ticket': tk, 'code': T2._code(st['secret'], now + 1)}).status_code == 200 and z.get('/api/core/me').json()['username'] == 'zed', 'the next code: signed in')
z.post('/api/core/logout')
tk = z.post('/api/core/login', json=J(username='zed', password='zedpass99')).json()['ticket']
check(z.post('/api/core/login/code', json={'ticket': tk, 'code': rc[0].upper()}).status_code == 200, 'a recovery code signs in too')
# wrong codes, from wherever: five, and the sign-in starts again from the password
tk = z.post('/api/core/login', json=J(username='zed', password='zedpass99')).json()['ticket']
codes = [TestClient(app, follow_redirects=False, client=(f'198.51.100.{i}', 1)).post('/api/core/login/code', json={'ticket': tk, 'code': '000000'}).json()['detail'] for i in range(6)]
check(codes[:5] == ['wrong code'] * 5 and codes[5].startswith('start again'), f'five wrong 2FA codes: the sign-in starts again ({codes})')
z.post('/api/core/logout')
tk = z.post('/api/core/login', json=J(username='zed', password='zedpass99')).json()['ticket']
check(z.post('/api/core/login/code', json={'ticket': tk, 'code': rc[0]}).status_code == 401, 'but only once')
check(z.post('/api/core/login/code', json={'ticket': 'made-up', 'code': rc[1]}).status_code == 401, 'no ticket: no signing in')
z.post('/api/core/login/code', json={'ticket': tk, 'code': rc[1]})
check(z.post('/api/core/me/2fa/off', json={'password': 'nope'}).status_code == 403, 'turning it off needs the password')
check(len(z.post('/api/core/me/2fa/recovery', json={'password': 'zedpass99'}).json()['recovery']) == 10, 'new recovery codes (with the password)')
zid = z.get('/api/core/me').json()['id']
c.patch(f'/api/core/admin/users/{zid}', json={'twofa': False})
check(z.get('/api/core/me').json()['twofa'] is False, 'an admin turns it off for someone locked out')

# keeping up to date: told of the product's newer releases (hubcat's: tagged vX.Y.Z; see updates.configure)
from corecat import updates as U
U.configure(version='1.2.0')
U._cache.update(release='v9.9.9', checked=10**12)
rel = c.get('/api/core/admin/info').json()['release']
check(rel['latest'] == 'v9.9.9' and rel['newer'] is True and rel['install'] in ('pip', 'checkout', 'docker'), f'info says a newer release is out, and how this server was installed ({rel})')
check(U.newer('v1.2.1') and U.newer('v1.3.0') and not U.newer('v1.2.0') and not U.newer('v1.1.9'), 'a release after this one (1.2.0) is newer; 1.2.0 itself and before are not')
rels = [{'tag_name': 'v1.0.10'}, {'tag_name': 'v1.1.0', 'draft': True}, {'tag_name': 'v2.0.0', 'prerelease': True}, {'tag_name': 'v1.0.9'}, {'tag_name': 'vx'}]
check(U.newest_tag(rels, U.TAG) == 'v1.0.10', "the newest release found by its tag (not a draft or a prerelease; 1.0.10 after 1.0.9)")
check(U.newest_tag([], U.TAG) is None and U.shown('v1.0.10') == 'v1.0.10', 'none: none; said as v1.0.10')
U.configure(version=__import__('corecat').__version__)
check(c.post('/api/core/admin/server/update').status_code in (409, 502) and a3.post('/api/core/admin/server/update').status_code == 403, 'updating the server: only on its computer, and not a working copy (this one)')
# (installing a release: its own list of wheels, never git, never a name from PyPI; pip, or as a uv tool)
import types as _t
ran = []
_run0, _kind0, _uv0, _open0, _os0 = U._run, U.install_kind, U.find_uv, U.urllib.request.urlopen, U.os
U._run = lambda cmd, what: ran.append(cmd)
U.configure(repo='nda111/hubcat', package='hubcat-server')
U.install_kind = lambda: 'pip'
U.upgrade('v1.0.1')
check(ran[-1][1:] == ['-m', 'pip', 'install', '--upgrade', '-r', 'https://github.com/nda111/hubcat/releases/download/v1.0.1/requirements.txt'] and not any('git+' in x for x in ran[-1]),
      'pip: the release\'s requirements.txt, not git')
listed = []
class _R:
    def __init__(self, req): listed.append(req.full_url)
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def read(self): return b'hubcat-server @ https://github.com/nda111/hubcat/releases/download/v1.0.1/hubcat_server-1.0.1-py3-none-any.whl\n'
U.urllib.request.urlopen = lambda req, timeout=0: _R(req)
U.install_kind = lambda: 'uv-tool'; U.find_uv = lambda: '/home/x/.local/bin/uv'
U.upgrade('v1.0.1')
cmd = ran[-1]
check(listed[-1].endswith('/v1.0.1/requirements.txt') and cmd[:4] == ['/home/x/.local/bin/uv', 'tool', 'install', '--force'] and cmd[-1] == 'hubcat-server' and '--with-requirements' in cmd,
      f'uv tool: the list downloaded, then uv tool install --with-requirements it ({cmd})')
U.find_uv = lambda: None
try: U.upgrade('v1.0.1'); ok = False
except RuntimeError as e: ok = 'uv' in str(e)
check(ok, 'uv tool, no uv found: says so')
U.os = _t.SimpleNamespace(name='nt'); win = U.updatable(); U.os = _t.SimpleNamespace(name='posix'); nix = U.updatable(); U.os = _os0
check(not win and nix, 'a uv tool updates itself, but not on Windows (the installer, run again)')
U.configure(reinstall='irm https://example.invalid/install.ps1 | iex')
rel = c.get('/api/core/admin/info').json()['release']
check(rel['install'] == 'uv-tool' and rel['reinstall'].startswith('irm ') and 'updatable' in rel, f'info says how it updates ({rel})')
U._run, U.install_kind, U.find_uv, U.urllib.request.urlopen = _run0, _kind0, _uv0, _open0
U.REPO = U.PACKAGE = U.REINSTALL = ''

# "stay signed in" unticked: a cookie for as long as the browser's open, a day at most on the server
k1 = TestClient(app, follow_redirects=False, client=('192.0.2.70', 1))
r = k1.post('/api/core/login', json=J(username='ann', password='annpass99', keep=False))
sc = r.headers.get('set-cookie', '').lower()
check(r.status_code == 200 and 'corecat_session=' in sc and 'max-age' not in sc.split('corecat_session=')[1].split(',')[0], 'not staying signed in: the sign-in cookie lasts as long as the browser')
row = app.state.db.one('select expires_at - created_at d from sessions order by created_at desc limit 1')
check(row['d'] <= 86400 + 1, 'and a day at most on the server')
check(c.get('/api/core/server').json()['keep'] is True, 'the sign-in page is told it may offer staying signed in')

# Tailscale on the server's computer (none here: the tests don't touch it); serving only from there
check(c.get('/api/core/admin/tailscale').json() == {'installed': False, 'here': True}, 'Tailscale: what the server computer has (none here)')
from corecat import tailscale as TS
calls = []
TS.serve = lambda on, port, https_port=443: calls.append((on, port)); TS.status = lambda port, https_port=443: {'installed': True, 'serving': bool(calls and calls[-1][0])}
check(c.post('/api/core/admin/tailscale/serve', json={'on': True}).json()['serving'] is True and calls[-1][0] is True, 'serving at its HTTPS address, turned on')
check(a3.post('/api/core/admin/tailscale/serve', json={'on': False}).status_code == 403, 'and only from the server computer')
def _needs(on, port, https_port=443): raise TS.NeedsEnabling('https://login.tailscale.com/admin/dns')
TS.serve = _needs
r = c.post('/api/core/admin/tailscale/serve', json={'on': True})
check(r.status_code == 409 and r.json()['enable'].endswith('/admin/dns'), 'the tailnet’s HTTPS off: it says where to turn it on')

# the security record: sign-ins and failures, changes, an admin's doings; each account sees its own
e1 = TestClient(app, follow_redirects=False, client=('192.0.2.80', 1), headers={'User-Agent': 'TestAgent/1'})
e1.post('/api/core/login', json=J(username='ann', password='nope nope'))
e1.post('/api/core/login', json=J(username='ghost', password='nope nope'))
e1.post('/api/core/login', json=J(username='ann', password='annpass99'))
ev = c.get('/api/core/admin/events').json()
kinds = [(e['kind'], e['username'], e['tried']) for e in ev['events'][:3]]
check(kinds == [('login_ok', 'ann', None), ('login_fail', None, 'ghost'), ('login_fail', 'ann', 'ann')] and ev['events'][0]['ip'] == '192.0.2.80' and ev['events'][0]['agent'] == 'TestAgent/1', f'signing in and failing are kept, with where from ({kinds})')
check(any(f['ip'] == '192.0.2.80' and f['count'] >= 2 for f in ev['failures_24h']), 'failures in the last day, by address')
ann_ev = c.get('/api/core/admin/events', params={'user': ann_id}).json()['events']
check(ann_ev and all(e['user_id'] == ann_id for e in ann_ev), "one account's record only")
c.patch(f'/api/core/admin/users/{ann_id}', json={'disabled': True}); c.patch(f'/api/core/admin/users/{ann_id}', json={'disabled': False})
top = c.get('/api/core/admin/events').json()['events'][:2]
check([e['kind'] for e in top] == ['unsuspended', 'suspended'] and top[0]['actor'] == 'boss', "an admin's doings, and whose")
check(top[0]['category'] == 'admin' and top[0]['result'] == 'ok' and top[0]['who']['username'] == 'ann' and top[0]['by']['username'] == 'boss', f"each: its kind, how it went, whom it's about and who did it ({top[0]})")
bad = c.get('/api/core/admin/events', params={'show': 'bad'}).json()
check(bad['events'] and all(e['result'] in ('bad', 'warn') for e in bad['events']) and bad['total'] == len([1 for e in c.get('/api/core/admin/events', params={'limit': 200}).json()['events'] if e['result'] != 'ok']), 'only what went wrong')
sign = c.get('/api/core/admin/events', params={'show': 'signin'}).json()['events']
check(sign and all(e['category'] == 'signin' for e in sign), 'only signing in and out')
mine = e1.post('/api/core/login', json=J(username='ann', password='annpass99')) and e1.get('/api/core/me/events').json()['events']
check(mine and all(e['user_id'] == ann_id for e in mine) and mine[0]['kind'] == 'login_ok', 'each account sees its own record')
check(mine[0]['here'] is True and mine[0]['category'] == 'signin', f"from this browser, marked so ({mine[0].get('here')})")
# guessing the current password (a session borrowed): counted as failed sign-ins, held off as they are
gs = TestClient(app, follow_redirects=False, client=('192.0.2.81', 1))
gs.post('/api/core/login', json=J(username='ben', password='benpass99'))
codes = [gs.post('/api/core/me/password', json={'current': f'guess{i}xx', 'new': 'whatever99'}).status_code for i in range(6)]
n = c.get('/api/core/admin/settings').json()['login_tries']
check(codes[:n] == [403] * n and set(codes[n:]) == {429}, f'guessing the current password: held off after as many as signing in allows ({n}: {codes})')
check(c.get('/api/core/admin/events', params={'user': ben_id}).json()['events'][0]['kind'] == 'password_wrong', 'and kept in the record')
check(c.put('/api/core/admin/settings', json={'log_days': 3}).status_code == 400 and c.put('/api/core/admin/settings', json={'log_days': 30}).json()['log_days'] == 30, 'kept 7 to 365 days')

# sync: changes kept in the order they came, each once; a whole copy now and then; each account its own
sa = TestClient(app, follow_redirects=False, client=('192.0.2.90', 1)); sb = TestClient(app, follow_redirects=False, client=('192.0.2.91', 1))
sa.post('/api/core/login', json=J(username='ann', password='annpass99')); sb.post('/api/core/login', json=J(username='ben', password='benpass99'))
st0 = sa.get('/api/tabcat/sync/state').json()
check(st0 == {'snapshot': None, 'ops': [], 'head': 0}, 'sync: nothing kept yet for a new account')
check(sa.put('/api/tabcat/sync/snapshot', json={'seq': 0, 'first': True, 'body': {'state': {'workspaces': []}}}).json()['seq'] == 0, 'the first copy (the browser’s own data to start from)')
check(sa.put('/api/tabcat/sync/snapshot', json={'seq': 0, 'first': True, 'body': {}}).status_code == 409, "another browser's first copy, after it: refused (it takes this one's)")
ann_key = sa.get('/api/core/me').json()['space']
check(sa.get('/api/tabcat/sync/state', headers={'X-Corecat-Account': ann_key}).status_code == 200 and sa.get('/api/tabcat/sync/state', headers={'X-Corecat-Account': 'someone-else'}).status_code == 409, "the data asked for as another account than the one signed in: refused")
r = sa.post('/api/tabcat/sync/ops', json={'device': 'd1', 'ops': [{'id': 'a1', 'body': {'op': 'patch'}}, {'id': 'a2', 'body': {'op': 'move'}}]}).json()
check([a['seq'] for a in r['acked']] == [1, 2] and r['head'] == 2, 'changes numbered in the order they came')
r = sa.post('/api/tabcat/sync/ops', json={'device': 'd1', 'ops': [{'id': 'a2', 'body': {'op': 'move'}}, {'id': 'a3', 'body': {'op': 'remove'}}]}).json()
check([a['seq'] for a in r['acked']] == [2, 3], 'sent again (an answer lost): kept once, its number as before')
since = sa.get('/api/tabcat/sync/ops', params={'after': 1}).json()
check([o['id'] for o in since['ops']] == ['a2', 'a3'] and since['ops'][0]['device'] == 'd1' and since['ops'][1]['body'] == {'op': 'remove'}, 'changes after a number, as sent')
check(sb.get('/api/tabcat/sync/state').json()['head'] == 0 and sb.get('/api/tabcat/sync/ops', params={'after': 0}).json()['ops'] == [], "another account doesn't see them")
check(sa.put('/api/tabcat/sync/snapshot', json={'seq': 3, 'body': {'state': {'workspaces': [1]}}}).json()['seq'] == 3 and sa.put('/api/tabcat/sync/snapshot', json={'seq': 2, 'body': {}}).status_code == 409, 'a newer copy kept; an older one refused')
check(sa.put('/api/tabcat/sync/snapshot', json={'seq': 99, 'body': {}}).status_code == 400, 'a copy past the changes kept: refused')
full = sa.get('/api/tabcat/sync/state').json()
check(full['snapshot']['seq'] == 3 and full['snapshot']['body'] == {'state': {'workspaces': [1]}} and full['ops'] == [], 'starting again: the copy, and the changes after it (none)')
# saved: the account's data as it was, before something that could lose it (a browser's put in its place, say)
sv = sa.post('/api/tabcat/sync/saved', json={'why': 'replace'}).json()
lst = sa.get('/api/tabcat/sync/saved').json()['saved']
one = sa.get(f"/api/tabcat/sync/saved/{sv['id']}").json()
check(sv['seq'] == 3 and lst[0]['id'] == sv['id'] and lst[0]['why'] == 'replace' and one['snapshot']['body'] == {'state': {'workspaces': [1]}} and one['ops'] == [],
      f"saved before a change that could lose it: listed, and as /state had it then ({lst[0]})")
check(sb.get(f"/api/tabcat/sync/saved/{sv['id']}").status_code == 404 and sb.get('/api/tabcat/sync/saved').json()['saved'] == []
      and sa.get(f"/api/bibcat/sync/saved/{sv['id']}").status_code == 404, "another account's, or another app's: not there")
for i in range(12):
    sa.post('/api/tabcat/sync/saved', json={'why': f'n{i}'})
kept = sa.get('/api/tabcat/sync/saved').json()['saved']
check(len(kept) == 10 and kept[0]['why'] == 'n11' and all(k['id'] != sv['id'] for k in kept), f'so many at most (10): the oldest go first ({len(kept)})')
check(sa.delete(f"/api/tabcat/sync/saved/{kept[0]['id']}").json() == {'ok': True} and sa.delete(f"/api/tabcat/sync/saved/{kept[0]['id']}").status_code == 404, 'deleted; once')
big = {'id': 'big', 'body': {'x': 'y' * 200000}}
check(sa.post('/api/tabcat/sync/ops', json={'device': 'd1', 'ops': [big]}).status_code == 200, 'sync takes bigger bodies than the rest of the API (a whole tabcat)')
check(TestClient(app).get('/api/tabcat/sync/state').status_code == 401, 'and only signed in')
# (JSON as a browser has it, 1.12.0: NaN, Infinity or a number past a float's (1e400, inf in Python) refused, as JSON.parse would refuse
# them given back, and the account's sync would stop for good)
head0 = sa.get('/api/tabcat/sync/state').json()['head']
nans = [sa.post('/api/tabcat/sync/ops', content='{"device": "d1", "ops": [{"id": "n%d", "body": {"x": %s}}]}' % (i, v), headers={'Content-Type': 'application/json'}).status_code
        for i, v in enumerate(('NaN', 'Infinity', '-Infinity', '1e400', '-1e400'))]
check(nans == [400] * 5 and sa.get('/api/tabcat/sync/state').json()['head'] == head0, f'a change with NaN, Infinity or 1e400: 400, nothing kept ({nans})')
r = sa.post('/api/tabcat/sync/ops', content='{"device": "d1", "ops": [{"id": "fin", "body": {"x": 1e308, "y": -0.5, "z": 12345678901234567890}}]}', headers={'Content-Type': 'application/json'})
check(r.status_code == 200 and sa.get('/api/tabcat/sync/ops', params={'after': head0}).json()['ops'][-1]['body'] == {'x': 1e308, 'y': -0.5, 'z': 12345678901234567890},
      'numbers a browser has (big, small, whole): kept as they came')
check(c.put('/api/core/vault', content='{"vault": NaN}', headers={'Content-Type': 'application/json'}).status_code == 400, 'any other JSON body too: 400')
import gzip as _gz, json as _js
packed = _gz.compress(_js.dumps({'device': 'd1', 'ops': [{'id': 'gz1', 'body': {'note': 'z' * 50000}}]}).encode())
r = sa.post('/api/tabcat/sync/ops', content=packed, headers={'Content-Type': 'application/json', 'Content-Encoding': 'gzip'})
check(r.status_code == 200 and r.json()['acked'][0]['id'] == 'gz1' and len(packed) < 2000, f'sent gzipped (as the extension does with what is big): taken ({len(packed)} bytes for 50 KB)')
bomb = _gz.compress(b'{"device":"x","ops":[{"id":"b","body":"' + b'0' * (33 * 1024 * 1024) + b'"}]}')
check(sa.post('/api/tabcat/sync/ops', content=bomb, headers={'Content-Type': 'application/json', 'Content-Encoding': 'gzip'}).status_code == 413, f'a "zip bomb" ({len(bomb)} bytes unpacking past 32 MB): refused')
r = sa.get('/api/tabcat/sync/state', headers={'Accept-Encoding': 'gzip'})
check(r.headers.get('content-encoding') == 'gzip', 'answers worth it come back gzipped')

# each browser's open tabs, for the account's others
win = {'focused': True, 'tabs': [{'url': 'https://a.example/', 'title': 'A', 'icon': 'javascript:alert(1)', 'group': 3}, {'url': 'https://b.example/', 'title': 'B' * 999}, {'title': 'no url'}], 'groups': [{'id': 3, 'title': 'G', 'color': 'blue'}]}
check(sa.put('/api/tabcat/tabs', json={'device': 'pc1', 'name': 'Chrome on Windows', 'windows': [win, {'tabs': []}]}).status_code == 200, "a browser's open tabs: taken")
sa2 = TestClient(app, follow_redirects=False, client=('192.0.2.92', 1)); sa2.post('/api/core/login', json=J(username='ann', password='annpass99'))  # (ann's other browser: its own sign-in)
sa2.put('/api/tabcat/tabs', json={'device': 'pc2', 'name': 'Edge on macOS', 'windows': []})
got = sa.get('/api/tabcat/tabs').json()['devices']
pc1 = next(d for d in got if d['device'] == 'pc1')
check([d['device'] for d in got] == ['pc1', 'pc2'] and pc1['name'] == 'Chrome on Windows', f"each browser of the account, as they came (not reshuffled by which spoke last) ({[d['device'] for d in got]})")
sa.put('/api/tabcat/tabs', json={'device': 'pc1', 'name': 'Chrome on Windows', 'windows': [win]})
check([d['device'] for d in sa.get('/api/tabcat/tabs').json()['devices']] == ['pc1', 'pc2'], 'one speaking again: still in its place')
sa.put('/api/tabcat/tabs/order', json={'devices': ['pc2', 'pc1']})
check([d['device'] for d in sa.get('/api/tabcat/tabs').json()['devices']] == ['pc2', 'pc1'], 'put in order by the user: kept so')
sess = [x for x in sa.get('/api/core/me/sessions').json()['sessions'] if x['current']][0]['id']
check(pc1['session'] == sess, f"each with the sign-in it sends from, to sign it out ({pc1['session']} {sess})")
t = pc1['windows'][0]['tabs']
check(len(pc1['windows']) == 1 and len(t) == 2 and t[0]['icon'] == '' and t[0]['group'] == 3 and len(t[1]['title']) == 300, 'kept tidy: a window with no tabs, a tab with no address, an icon not on the web: left out; a long title cut')
check(sb.get('/api/tabcat/tabs').json()['devices'] == [], "another account doesn't see them")
check(sa.put('/api/tabcat/tabs', json={'windows': []}).status_code == 400 and sa.put('/api/tabcat/tabs', headers={'X-Corecat-Account': 'someone-else'}, json={'device': 'x'}).status_code == 409, 'no browser named, or as another account: refused')
other = {'X-Corecat-Account': 'someone-else'}
check(all(r.status_code == 409 for r in (sa.get('/api/tabcat/tabs', headers=other), sa.put('/api/tabcat/tabs/order', headers=other, json={'order': []}),
                                         sa.put('/api/tabcat/tabs/pc1/name', headers=other, json={'name': 'x'}), sa.put('/api/tabcat/tabs/pc1/hidden', headers=other, json={'hidden': True}))),
      "the other browsers' list, its order, a name or hiding one, as another account: refused too")
check(all(sa.post('/api/tabcat/sync/ops', json={'device': 'd1', 'ops': bad}).status_code == 400 for bad in (['x'], [5], [None], 'x', {'id': 1})), 'changes that are not a list of objects: refused, not a server error')
check(sa.post('/api/tabcat/sync/ops', json={'device': 'd1'}).status_code == 200, 'no changes at all: nothing to do')
sa.put('/api/tabcat/tabs/pc2/name', json={'name': '  Work   laptop  '})
pc2 = next(d for d in sa.get('/api/tabcat/tabs').json()['devices'] if d['device'] == 'pc2')
check(pc2['name'] == 'Work laptop' and pc2['own'] == 'Edge on macOS', f"a browser named: that name, its own kept beside ({pc2['name']!r})")
sa2.put('/api/tabcat/tabs', json={'device': 'pc2', 'name': 'Edge on macOS', 'windows': []})
check(next(d for d in sa.get('/api/tabcat/tabs').json()['devices'] if d['device'] == 'pc2')['name'] == 'Work laptop', 'and kept as it goes on sending')
sa.put('/api/tabcat/tabs/pc2/hidden', json={'hidden': True})
dv = {d['device']: d for d in sa.get('/api/tabcat/tabs').json()['devices']}
check(dv['pc2']['hidden'] and not dv['pc1']['hidden'], 'a browser hidden: still listed, marked hidden (for the list of them to show it again)')
sa2.put('/api/tabcat/tabs', json={'device': 'pc2', 'name': 'Edge on macOS', 'windows': [win]})
dv = {d['device']: d for d in sa.get('/api/tabcat/tabs').json()['devices']}
check(dv['pc2']['hidden'] and len(dv['pc2']['windows']) == 1, 'it goes on sending: kept up to date, still hidden')
sa.put('/api/tabcat/tabs/pc2/hidden', json={'hidden': False})
check(not {d['device']: d for d in sa.get('/api/tabcat/tabs').json()['devices']}['pc2']['hidden'], 'shown again by hand')
sa.put('/api/tabcat/tabs/pc2/hidden', json={'hidden': True})
time.sleep(.01); sa2.post('/api/core/login', json=J(username='ann', password='annpass99'))
sa2.put('/api/tabcat/tabs', json={'device': 'pc2', 'name': 'Edge on macOS', 'windows': [win]})
check(not {d['device']: d for d in sa.get('/api/tabcat/tabs').json()['devices']}['pc2']['hidden'], 'hidden, then signed in again there: shown again by itself')
# the same browser under a new id (its data lost, as after a crash: the same sign-in): the one it was goes, its
# name, place and hidden or not carried over (not left over as another browser that can't be signed out there)
sa.put('/api/tabcat/tabs/pc1/name', json={'name': 'Desk'})
sa.put('/api/tabcat/tabs', json={'device': 'pc1new', 'name': 'Chrome on Windows', 'windows': [win]})
got = [(d['device'], d['name']) for d in sa.get('/api/tabcat/tabs').json()['devices']]
check([d for d, _ in got].count('pc1') == 0 and ('pc1new', 'Desk') in got, f'the same sign-in under a new id: one browser, named as before ({got})')
order = [d for d, _ in got]
check(order.index('pc1new') > order.index('pc2'), f'in its place in the list ({order})')
# a browser unheard from for a week: out of the list (still signed in); heard from again, back
app.state.db.run('update device_tabs set at = ? where device = ?', time.time() - 8 * 86400, 'pc2')
check('pc2' not in [d['device'] for d in sa.get('/api/tabcat/tabs').json()['devices']], 'unheard from for a week: out of the list')
sa2.put('/api/tabcat/tabs', json={'device': 'pc2', 'name': 'Edge on macOS', 'windows': [win]})
check('pc2' in [d['device'] for d in sa.get('/api/tabcat/tabs').json()['devices']], 'heard from again: back in it')
# removed from the list by the user (gone for good, signed in or not): out; heard from again, back as new
check(sa.delete('/api/tabcat/tabs/pc2').status_code == 200 and 'pc2' not in [d['device'] for d in sa.get('/api/tabcat/tabs').json()['devices']], 'removed from the list: out of it')
sa2.put('/api/tabcat/tabs', json={'device': 'pc2', 'name': 'Edge on macOS', 'windows': [win]})
pc2 = next((d for d in sa.get('/api/tabcat/tabs').json()['devices'] if d['device'] == 'pc2'), None)
check(pc2 and pc2['name'] == 'Edge on macOS' and not pc2['hidden'], f'heard from again: back, as new (its own name) ({pc2})')
check(sa.delete('/api/tabcat/tabs/pc2', headers={'X-Corecat-Account': 'someone-else'}).status_code == 409, '(as another account: refused)')
# a browser signed out, or signed in to another account: its tabs no longer the account's to see
sx = TestClient(app, follow_redirects=False, client=('192.0.2.93', 1)); sx.post('/api/core/login', json=J(username='ann', password='annpass99'))
sx.put('/api/tabcat/tabs', json={'device': 'pcx', 'name': 'Firefox', 'windows': [win]})
check('pcx' in [d['device'] for d in sa.get('/api/tabcat/tabs').json()['devices']], 'another browser of ann: listed')
sx.post('/api/core/logout')
check('pcx' not in [d['device'] for d in sa.get('/api/tabcat/tabs').json()['devices']], 'signed out there: gone from the list at once')
# one browser, signed in to ann and then to ben as well (in use now): its tabs ben's, gone from ann's list; back to
# ann: there again, with the name ann gave it
sw = TestClient(app, follow_redirects=False, client=('192.0.2.94', 1)); sw.post('/api/core/login', json=J(username='ann', password='annpass99'))
sw.put('/api/tabcat/tabs', json={'device': 'pc9', 'name': 'Chrome on Windows', 'windows': [win]}); sw.put('/api/tabcat/tabs/pc9/name', json={'name': 'Ann desk'})
sw.post('/api/core/login', json=J(username='ben', password='benpass99'))
sw.put('/api/tabcat/tabs', json={'device': 'pc9', 'name': 'Chrome on Windows', 'windows': [win]})
check('pc9' not in [d['device'] for d in sa.get('/api/tabcat/tabs').json()['devices']] and 'pc9' in [d['device'] for d in sb.get('/api/tabcat/tabs').json()['devices']],
      "the same browser, signed in to ben now: ben's, no longer among ann's")
sw.put('/api/tabcat/tabs/pc9/name', json={'name': 'Ben desk'})
sw.post('/api/core/accounts/switch', json={'id': ann_id})
sw.put('/api/tabcat/tabs', json={'device': 'pc9', 'name': 'Chrome on Windows', 'windows': [win]})
got = {d['device']: d['name'] for d in sa.get('/api/tabcat/tabs').json()['devices']}
check(got.get('pc9') == 'Ann desk' and 'pc9' not in [d['device'] for d in sb.get('/api/tabcat/tabs').json()['devices']], f"back to ann: the name ann gave it, not ben's ({got})")
# another browser using the same browser id (seen by someone sharing a workspace): blanks no one's
sb.put('/api/tabcat/tabs', json={'device': 'pc9', 'name': 'x', 'windows': []})
check('pc9' in [d['device'] for d in sa.get('/api/tabcat/tabs').json()['devices']], "another browser with the same id: ann's stays")

# shared workspaces and the mailbox
ws = {'id': 'w1', 'type': 'workspace', 'name': 'Research', 'categories': []}
r = sa.post('/api/tabcat/sync/shares', json={'root': 'w1', 'body': {'workspaces': [ws]}})
check(r.status_code == 200 and r.json()['created'], 'a workspace shared: data of its own, its owner the account')
sid = r.json()['id']
check(sa.post('/api/tabcat/sync/shares', json={'root': 'w1', 'body': {'workspaces': [ws]}}).json() == {'id': sid, 'created': False}, 'asked again for the same workspace: the same one')
check(sa.post('/api/tabcat/sync/shares', json={'root': 'w2', 'body': {'workspaces': [ws]}}).status_code == 400, "a copy that isn't the workspace named: refused")
check(sb.get(f'/api/tabcat/sync/shares/{sid}/state').status_code == 404 and sb.get(f'/api/tabcat/shares/{sid}').status_code == 404, "someone not in it doesn't see it")
check(sa.post(f'/api/tabcat/shares/{sid}/invites', json={'username': 'nobody-here', 'role': 'editor'}).status_code == 404, 'asking no account: refused')
check(sa.post(f'/api/tabcat/shares/{sid}/invites', json={'username': 'ann', 'role': 'editor'}).status_code == 409, 'asking yourself: refused')
check(sa.post(f'/api/tabcat/shares/{sid}/invites', json={'username': 'ben', 'role': 'owner'}).status_code == 400, 'asked as an owner: refused (handed on later)')
info = sa.post(f'/api/tabcat/shares/{sid}/invites', json={'username': 'ben', 'role': 'viewer', 'name': 'Research', 'symbol': '🔬'}).json()
check([i['user']['username'] for i in info['invites']] == ['ben'] and [m['role'] for m in info['members']] == ['owner'], 'ben asked: listed as asked, not in it yet')
check(info['invites'][0]['user']['id'] == ben_id, f"the one asked: their account's id, not the invite's ({info['invites'][0]})")
check(sa.post(f'/api/tabcat/shares/{sid}/invites', json={'username': 'ben', 'role': 'viewer'}).status_code == 409, 'asked twice: refused')
box = sb.get('/api/tabcat/mail').json()
inv = box['mail'][0]
check(box['asking'] == 1 and inv['kind'] == 'invite' and inv['from']['username'] == 'ann' and inv['workspace'] == {'name': 'Research', 'symbol': ''} and inv['role'] == 'viewer', f"in ben's mailbox: the invite, from ann, for Research as a viewer (named as the share is, not as asked: {inv['workspace']})")
check(sb.post('/api/tabcat/mail/delete', json={'ids': [inv['id']]}).json()['ids'] == [], 'an invite not answered yet: not put away')
check(sb.get(f'/api/tabcat/sync/shares/{sid}/state').status_code == 404, 'not in it before accepting')
check(sb.post(f'/api/tabcat/mail/{inv["id"]}/answer', json={'accept': True}).json()['answer'] == 'accepted', 'ben accepts')
check(sb.post(f'/api/tabcat/mail/{inv["id"]}/answer', json={'accept': True}).status_code == 409, 'answered once only')
mine = sb.get('/api/tabcat/sync/shares').json()['shares']
check(mine == [{'id': sid, 'root': 'w1', 'role': 'viewer', 'head': 0}], 'in it now, as a viewer')
check(sb.get(f'/api/tabcat/sync/shares/{sid}/state').json()['snapshot']['body']['workspaces'][0]['name'] == 'Research', 'and sees it')
check(sb.post(f'/api/tabcat/sync/shares/{sid}/ops', json={'device': 'b', 'ops': [{'id': 'x1', 'body': {}}]}).status_code == 403, "a viewer's changes: refused")
reply = sa.get('/api/tabcat/mail').json()
check(reply['asking'] == 1 and reply['mail'][0]['kind'] == 'reply' and reply['mail'][0]['answer'] == 'accepted' and reply['mail'][0]['from']['username'] == 'ben' and reply['mail'][0]['seen'] is None, 'ann gets the answer by mail (counted, not read yet)')
sa.post('/api/tabcat/mail/seen', json={'ids': [m['id'] for m in reply['mail']]})
reply = sa.get('/api/tabcat/mail').json()
check(reply['asking'] == 0 and reply['mail'][0]['seen'], 'read: not counted any more')
sb.post('/api/tabcat/mail/seen', json={'ids': [inv['id']]})
check(sb.get('/api/tabcat/mail').json()['asking'] == 0, "an answered invite, read: not counted")
r = sa.post(f'/api/tabcat/sync/shares/{sid}/ops', json={'device': 'a', 'ops': [{'id': 's1', 'body': {'v': 1, 'ops': []}}]}).json()
check(r['head'] == 1 and sb.get(f'/api/tabcat/sync/shares/{sid}/ops', params={'after': 0}).json()['ops'][0]['id'] == 's1', "the owner's changes reach the others")
check(sa.put(f'/api/tabcat/shares/{sid}/members/{ann_id}', json={'role': 'viewer'}).status_code == 409, "the owner can't change their own role (hands it on instead)")
ben_id = sb.get('/api/core/me').json()['id']
sa.put(f'/api/tabcat/shares/{sid}/members/{ben_id}', json={'role': 'editor'})
check(sb.post(f'/api/tabcat/sync/shares/{sid}/ops', json={'device': 'b', 'ops': [{'id': 'x2', 'body': {}}]}).status_code == 200, 'made an editor: changes it')
check(sb.put(f'/api/tabcat/shares/{sid}/members/{ann_id}', json={'role': 'viewer'}).status_code == 403, "an editor can't change others")
check(sa.delete(f'/api/tabcat/shares/{sid}/members/{ann_id}').status_code == 409, "the owner can't leave without handing it on")
info = sa.put(f'/api/tabcat/shares/{sid}/members/{ben_id}', json={'role': 'owner'}).json()
check({m['username']: m['role'] for m in info['members']} == {'ben': 'owner', 'ann': 'manager'}, 'handed on: ben the owner, ann a manager')
check(sb.post('/api/tabcat/mail/delete', json={'ids': [inv['id']]}).json()['ids'] == [inv['id']] and sb.get('/api/tabcat/mail').json()['mail'] == [], 'answered: put away')
check(sb.post('/api/tabcat/mail/restore', json={'ids': [inv['id']]}).json()['ids'] == [inv['id']] and len(sb.get('/api/tabcat/mail').json()['mail']) == 1, 'and back again (undo)')
check(sa.delete(f'/api/tabcat/shares/{sid}/members/{ann_id}').json() == {'ok': True} and sa.get('/api/tabcat/sync/shares').json()['shares'] == [], 'ann leaves')
info = sb.post(f'/api/tabcat/shares/{sid}/invites', json={'username': 'ann', 'role': 'editor', 'name': 'Research'}).json()
mid = info['invites'][0]['mail']
sb.delete(f'/api/tabcat/shares/{sid}/invites/{mid}')
check(sa.get('/api/tabcat/mail').json()['asking'] == 0, 'an invite taken back: gone from the mailbox')
sb.post(f'/api/tabcat/shares/{sid}/invites', json={'username': 'ann', 'role': 'editor', 'name': 'Research'})
decl = sa.get('/api/tabcat/mail').json()['mail'][0]
sa.post(f'/api/tabcat/mail/{decl["id"]}/answer', json={'accept': False})
check(sa.get('/api/tabcat/sync/shares').json()['shares'] == [] and sb.get('/api/tabcat/mail').json()['mail'][0]['answer'] == 'declined', 'declined: not in it, and the owner told')
sb.post(f'/api/tabcat/shares/{sid}/invites', json={'username': 'ann', 'role': 'editor', 'name': 'Research'})
late = sa.get('/api/tabcat/mail').json()['mail'][0]
check(sb.delete(f'/api/tabcat/sync/shares/{sid}').status_code == 200 and sb.get('/api/tabcat/sync/shares').json()['shares'] == [], 'the owner deletes it: gone')
check(all(m['id'] != late['id'] for m in sa.get('/api/tabcat/mail').json()['mail']), 'its invites not answered yet go with it')
check(len(sb.get('/api/tabcat/mail').json()['mail']) >= 2, 'answered mail stays')

# letting go, leaving, stopping: told by mail; finding whom to invite
ws = {'id': 'w9', 'type': 'workspace', 'name': 'Plans', 'symbol': '', 'categories': []}
s9 = sa.post('/api/tabcat/sync/shares', json={'root': 'w9', 'body': {'workspaces': [ws]}}).json()['id']
check([x['username'] for x in sa.get('/api/core/users/search', params={'q': 'be'}).json()['users']] == ['ben'] and sa.get('/api/core/users/search', params={'q': 'ann'}).json()['users'] == [], 'search: by username, not oneself')
check([x['username'] for x in sa.get('/api/core/users/search', params={'q': 'bn'}).json()['users']] == ['ben'], "search: its letters in order, others between ('bn': ben)")
check(all(x['twofa'] is False for x in sa.get('/api/core/users/search', params={'q': 'b'}).json()['users']), 'search: whether someone has 2FA, not said')
check(sa.put(f'/api/tabcat/sync/shares/{s9}/snapshot', json={'seq': 0, 'body': {'workspaces': [{'id': 'other', 'type': 'workspace', 'name': 'X', 'categories': []}]}}).status_code == 400
      and sa.put(f'/api/tabcat/sync/shares/{s9}/snapshot', json={'seq': 0, 'body': {'workspaces': []}}).status_code == 400, "a share's copy: its own workspace only, nothing else")
sa.post('/api/tabcat/sync/ops', json={'device': 'a', 'ops': []})
sa.post(f'/api/tabcat/shares/{s9}/invites', json={'username': 'ben', 'role': 'editor', 'name': 'Plans'})
sb.post(f"/api/tabcat/mail/{sb.get('/api/tabcat/mail').json()['mail'][0]['id']}/answer", json={'accept': True})
sa.post(f'/api/tabcat/sync/shares/{s9}/ops', json={'device': 'a', 'ops': [{'id': 'n1', 'body': {'v': 1, 'ops': [{'o': 'set', 'id': 'w9', 'f': {'name': 'Big plans'}}]}}]})
sa.delete(f'/api/tabcat/shares/{s9}/members/{ben_id}')
m = sb.get('/api/tabcat/mail').json()['mail'][0]
check(m['kind'] == 'removed' and m['from']['username'] == 'ann' and m['workspace']['name'] == 'Big plans', f"let go: ben told by mail, the workspace as it's called now ({m['kind']}, {m['workspace']})")
sa.post(f'/api/tabcat/shares/{s9}/invites', json={'username': 'ben', 'role': 'viewer', 'name': 'Big plans'})
sb.post(f"/api/tabcat/mail/{sb.get('/api/tabcat/mail').json()['mail'][0]['id']}/answer", json={'accept': True})
sb.delete(f'/api/tabcat/sync/shares/{s9}')
m = sa.get('/api/tabcat/mail').json()['mail'][0]
check(m['kind'] == 'left' and m['from']['username'] == 'ben', f'ben leaves: the owner told ({m["kind"]})')
sa.post(f'/api/tabcat/shares/{s9}/invites', json={'username': 'ben', 'role': 'viewer', 'name': 'Big plans'})
sb.post(f"/api/tabcat/mail/{sb.get('/api/tabcat/mail').json()['mail'][0]['id']}/answer", json={'accept': True})
info = sa.post(f'/api/tabcat/shares/{s9}/end').json()
check([x['username'] for x in info['members']] == ['ann'] and sb.get('/api/tabcat/sync/shares').json()['shares'] == [] and sb.get('/api/tabcat/mail').json()['mail'][0]['kind'] == 'removed', 'shared with no one any more: the owner alone, the rest told')
check([x['id'] for x in sa.get('/api/tabcat/sync/shares').json()['shares']] == [s9], "the owner's still there")
check(sa.get('/api/tabcat/shares').json()['shares'][-1]['owner'] == {'name': '', 'username': 'ann'}, "each share's owner listed (for the sidebar's tooltip)")
row = sa.get('/api/tabcat/shares').json()['shares'][-1]
check(row['name'] == 'Big plans' and 'symbol' in row, f"and its name and symbol, without its data (for the mailbox and tooltips) ({row['name']!r})")
found = {x['username']: x.get('in') for x in sa.get(f'/api/core/users/search?q=b&share={s9}').json()['users']}
plain = {x['username']: x.get('in') for x in sa.get('/api/core/users/search?q=b').json()['users']}
check('ben' in found and found['ben'] is None and plain['ben'] is None, f"searched for a share: ben not in it, said so by nothing ({found})")
sa.post(f'/api/tabcat/shares/{s9}/invites', json={'username': 'ben', 'role': 'viewer', 'name': 'Big plans'})
check(sa.get(f'/api/core/users/search?q=ben&share={s9}').json()['users'][0].get('in') == 'invited', 'asked and not answered yet: invited')
sb.post(f"/api/tabcat/mail/{sb.get('/api/tabcat/mail').json()['mail'][0]['id']}/answer", json={'accept': True})
check(sa.get(f'/api/core/users/search?q=ben&share={s9}').json()['users'][0].get('in') == 'viewer', 'in it: as what (viewer)')
check(sb.get(f'/api/core/users/search?q=ann&share=nosuch').json()['users'][0].get('in') is None, "a share one isn't in: nothing said of it")
sa.delete(f'/api/tabcat/shares/{s9}/members/{sb.get("/api/core/me").json()["id"]}')

# managers: change it, and what the others may do (not the owner, and never to an owner); their own, down only
s9u = lambda cl: cl.get('/api/tabcat/mail').json()['mail'][0]['id']
sa.post(f'/api/tabcat/shares/{s9}/invites', json={'username': 'ben', 'role': 'manager', 'name': 'Big plans'})
sb.post(f'/api/tabcat/mail/{s9u(sb)}/answer', json={'accept': True})
sc = TestClient(app, follow_redirects=False, client=('192.0.2.92', 1)); sc.post('/api/core/login', json=J(username='cal', password='calpass99'))
sa.post(f'/api/tabcat/shares/{s9}/invites', json={'username': 'cal', 'role': 'viewer', 'name': 'Big plans'})
sc.post(f'/api/tabcat/mail/{s9u(sc)}/answer', json={'accept': True})
check(sb.post(f'/api/tabcat/sync/shares/{s9}/ops', json={'device': 'b', 'ops': [{'id': 'm1', 'body': {}}]}).status_code == 200, 'a manager changes it')
info = sb.put(f'/api/tabcat/shares/{s9}/members/{cal_id}', json={'role': 'editor'}).json()
check({x['username']: x['role'] for x in info['members']} == {'ann': 'owner', 'ben': 'manager', 'cal': 'editor'} and [x['username'] for x in info['members']] == ['ann', 'ben', 'cal'], f"a manager makes cal an editor (listed owner, manager, editor) ({info.get('members')})")
check(sb.put(f'/api/tabcat/shares/{s9}/members/{cal_id}', json={'role': 'owner'}).status_code == 403, 'but not the owner')
check(sb.put(f'/api/tabcat/shares/{s9}/members/{ann_id}', json={'role': 'editor'}).status_code == 403, "nor changes the owner's role")
check(sb.put(f'/api/tabcat/shares/{s9}/members/{ben_id}', json={'role': 'owner'}).status_code == 403, 'nor makes themselves the owner')
check(sc.put(f'/api/tabcat/shares/{s9}/members/{ben_id}', json={'role': 'viewer'}).status_code == 403, "an editor changes no one's role")
info = sb.put(f'/api/tabcat/shares/{s9}/members/{ben_id}', json={'role': 'editor'}).json()
check({x['username']: x['role'] for x in info['members']}['ben'] == 'editor' and sb.put(f'/api/tabcat/shares/{s9}/members/{cal_id}', json={'role': 'viewer'}).status_code == 403, 'down to an editor by their own choice: no longer changes roles')


# any app's shares (1.3.0): its data as the app has it (not tabcat's form), its root's name said by the app
flat = {'items': [{'id': 'r1', 'collections': ['c1']}], 'collections': [{'id': 'c1', 'name': 'Papers', 'parent': None}]}
r = sb.post('/api/bibcat/sync/shares', json={'root': 'c1', 'name': 'Papers', 'symbol': '📚', 'body': flat})
check(r.status_code == 200 and r.json()['created'], f"a share in another app's form: taken as it is ({r.status_code})")
fs = r.json()['id']
row = next(x for x in sb.get('/api/bibcat/shares').json()['shares'] if x['id'] == fs)
check(row['name'] == 'Papers' and row['symbol'] == '📚' and row['root'] == 'c1', f'its name and symbol, as the app said ({row})')
check(sb.post('/api/bibcat/sync/shares', json={'root': 'c1', 'body': 'text'}).status_code == 400 and sb.post('/api/bibcat/sync/shares', json={'root': '', 'body': flat}).status_code == 400,
      'no root, or data that is no object nor list: refused')
check(sb.put(f'/api/bibcat/sync/shares/{fs}/snapshot', json={'seq': 0, 'body': {**flat, 'items': []}}).status_code == 200, "a whole copy in the app's form: kept")
check(sb.put(f'/api/bibcat/sync/shares/{fs}/about', json={'name': 'Papers 2'}).json() == {'ok': True}, 'renamed, as the app says it')
check(sa.put(f'/api/bibcat/sync/shares/{fs}/about', json={'name': 'x'}).status_code == 404 and sb.put(f'/api/bibcat/sync/shares/{fs}/about', json={'name': 3}).status_code == 400,
      "renamed by someone not in it, or not as text: refused")
sb.post(f'/api/bibcat/shares/{fs}/invites', json={'username': 'ann', 'role': 'editor'})
inv = next(m for m in sa.get('/api/bibcat/mail').json()['mail'] if m['share'] == fs)
check(inv['root'] == {'name': 'Papers 2', 'symbol': '📚'} and inv['workspace'] == inv['root'], f"the invite names it as it's called now ({inv['root']})")

# an app's own mail (1.3.0): what it carries is the app's; answered in the app's word
r = sb.post('/api/bibcat/mail/send', json={'to': 'ann', 'body': {'works': [{'title': 'Cats'}]}, 'note': 'for you'})
check(r.status_code == 200 and r.json()['to']['username'] == 'ann', f'sent to ann ({r.status_code})')
m = next(x for x in sa.get('/api/bibcat/mail').json()['mail'] if x['kind'] == 'app')
check(m['body'] == {'works': [{'title': 'Cats'}]} and m['note'] == 'for you' and m['from']['username'] == 'ben' and m['answer'] is None and m['seen'] is None,
      f"in ann's mailbox: what it carries, the note, from ben ({m})")
check('app' not in [x['kind'] for x in sa.get('/api/tabcat/mail').json()['mail']], "only in that app's mailbox")
check(sb.post('/api/bibcat/mail/send', json={'to': 'ben', 'body': {}}).status_code == 409 and sb.post('/api/bibcat/mail/send', json={'to': 'nobody-here', 'body': {}}).status_code == 404
      and sb.post('/api/bibcat/mail/send', json={'to': 'ann'}).status_code == 400, 'to oneself, to no account, or carrying nothing: refused')
got = sa.post(f"/api/bibcat/mail/{m['id']}/answer", json={'answer': 'added'}).json()
check(got['answer'] == 'added' and got['answered_at'] and got['seen'], f"answered in the app's word: kept, and read ({got['answer']})")
check(sa.post(f"/api/bibcat/mail/{m['id']}/answer", json={'answer': ''}).status_code == 400, 'an answer with no word: refused')
check(sa.post('/api/bibcat/mail/delete', json={'ids': [m['id']]}).json()['ids'] == [m['id']], 'put away as other mail is')

# the rest
check([(a['name'], a['on']) for a in c.get('/api/core/admin/info').json()['apps']] == [('tabcat', True), ('bibcat', True)], 'info tells the apps here')
# (a product's version, hubcat's, apart from corecat's: shown on the admin page, and what an update is waited for by)
from corecat import updates as U, __version__ as CV
was = U.VERSION
U.configure(version='9.9.9')
got = c.get('/api/core/admin/info').json()
check(got['version'] == '9.9.9' and got['corecat'] == CV, f"the admin's info: the product's version, corecat's beside it ({got['version']}, {got['corecat']})")
got = c.get('/api/core/server').json()
check(got['product'] == '9.9.9' and got['version'] == CV, f"/api/core/server: corecat's version as before, the product's too ({got})")
U.VERSION = was
check(c.get('/api/core/admin/backup').content[:15] == b'SQLite format 3', 'the backup is the database')
check(c.get('/../config.toml').status_code == 404 and c.get('/%2e%2e/corecat.db').status_code == 404 and c.get('/_server/..%2Fdb.py').status_code == 404,
      "no files of the data folder, nor of the server's own, but its pages'")
# The fixes from the docs' review: bad input refused as such (400), not a server error; deleting no invitation said so
check(all(c.post('/api/core/admin/invites', json=J(days=d)).status_code == 400 for d in ('abc', -1, True, 99999)), 'an invitation for a bad number of days: refused')
check(c.post('/api/core/admin/invites', json=J(days=0)).status_code == 200 and c.post('/api/core/admin/invites', json=J()).status_code == 200, 'for 0 days or none: one that never ends')
n_log = len(c.get('/api/core/admin/events').json()['events'])
check(c.delete('/api/core/admin/invites/no-such-code').status_code == 404 and len(c.get('/api/core/admin/events').json()['events']) == n_log, 'deleting an invitation there is none of: 404, nothing recorded')
check(all(c.post(f'/api/tabcat/mail/{w}', json={'ids': bad}).status_code == 400 for w in ('seen', 'delete', 'restore') for bad in (5, 'x', [1, 'x'], [True])), 'mail ids not a list of numbers: refused')
check(c.post('/api/tabcat/mail/seen', json={'ids': []}).status_code == 200, 'an empty list: fine')
# lists answered as objects, as the others are
check(isinstance(c.get('/api/core/admin/users').json().get('users'), list) and isinstance(c.get('/api/core/admin/invites').json().get('invites'), list)
      and isinstance(c.get('/api/core/me/sessions').json().get('sessions'), list), 'the users, invitations and sign-ins: each in its own field')
# the database at version 2 (corecat 1.0.0: tabcat-server 1.x's two in one; then an account's other password, moving 1.x in):
# one at 1 brought up, a copy kept first; its indexes there, and used where looked up by them
from corecat.db import SCHEMA_VERSION as V, MIGRATIONS
check(V == 10, f'the database at version 10 ({V})')
one = pathlib.Path(tempfile.mkdtemp()) / 'corecat.db'
with sqlite3.connect(one) as raw:
    MIGRATIONS[0](raw); raw.execute('pragma user_version = 1')
raw.close()
up = DB(one)
check(up.conn.execute('pragma user_version').fetchone()[0] == 10 and 'store_quota' in {r[1] for r in up.conn.execute('pragma table_info(users)')}
      and {'store_blocks', 'store_nodes', 'store_objects', 'store_stars', 'store_recent', 'store_object_blocks'} <= {r[0] for r in up.conn.execute("select name from sqlite_master where type = 'table'")} and {'merged_passwords', 'vault'} <= {r[1] for r in up.conn.execute('pragma table_info(users)')}
      and {'body', 'note'} <= {r[1] for r in up.conn.execute('pragma table_info(mail)')}
      and one.with_name('corecat.db.v1.bak').exists(), 'one at version 1: brought up to 10 (the store\'s tables too), a copy of it kept first')
idx_db = DB(pathlib.Path(tempfile.mkdtemp()) / 'corecat.db')
idx = {r['name'] for r in idx_db.q("select name from sqlite_master where type = 'index'")}
check({'sessions_user', 'sessions_short', 'mail_deleted', 'invites_created_by', 'invites_used_by'} <= idx and not any('device_tabs' in i for i in idx), f'its indexes, none of an app\'s ({sorted(idx)})')
uses = ' '.join(r[3] for r in idx_db.q("explain query plan select 1 from sessions where substr(token, 1, 16) = ? and expires_at > ?", 'x', 0))
check('sessions_short' in uses, f'a sign-in found by its short id through its index ({uses})')
# invitations long used or ended: let go
now = time.time()
idx_db.run("insert into users (username, password, created_at) values ('u', 'x', 0)")
for code, used, ends in (('old-used', now - 200 * 86400, None), ('old-ended', None, now - 200 * 86400), ('fresh', now - 86400, None), ('open', None, None)):
    idx_db.run('insert into invites (code, created_at, used_at, expires_at) values (?, ?, ?, ?)', code, now - 300 * 86400, used, ends)
idx_db.purge_invites()
check({r['code'] for r in idx_db.q('select code from invites')} == {'fresh', 'open'}, 'invitations used or ended longer ago than the record keeps: let go; the rest kept')
check(c.post('/api/core/logout').status_code == 200 and c.get('/api/core/me').status_code == 401, 'signing out ends the session')
# Started with no console (pythonw, as Windows' Task Scheduler does): it runs all the same, saying what it says in
# <name>-server.log in the data folder
import json, socket, subprocess, urllib.request
quiet_dir = tempfile.mkdtemp()
with socket.socket() as s_:
    s_.bind(('127.0.0.1', 0)); quiet_port = s_.getsockname()[1]
code = (f"import sys; sys.stdout = sys.stderr = None; sys.argv = ['hubcat-server', '--data-dir', {quiet_dir!r}, '--port', '{quiet_port}'];"
        "from corecat.cli import main; main()")
quiet = subprocess.Popen([sys.executable, '-c', code], cwd=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'), env={**os.environ, 'CORECAT_NO_UPDATES': '1'})
answered = None
for _ in range(60):
    try: answered = json.loads(urllib.request.urlopen(f'http://127.0.0.1:{quiet_port}/api/core/server', timeout=1).read()); break
    except Exception: time.sleep(.25)
quiet.terminate(); quiet.wait(10)
check(answered and answered.get('corecat') and os.path.exists(os.path.join(quiet_dir, 'corecat-server.log')), f'started with no console: it answers, its words in corecat-server.log ({answered})')

# backups: one made on starting (every 24 hours by default), in backups/ beside the database, gzipped; made by hand,
# listed, downloaded, put back (a copy of how it was first), deleted; only the last backup_keep automatic ones kept
bapp = create_app(C.load(tempfile.mkdtemp()), apps=APPS)  # (a server of its own: put back, its data goes back)
c = TestClient(bapp, follow_redirects=False, client=('127.0.0.1', 50002)); c.post('/api/core/setup', json=J(username='boss', password='correct horse'))
remote = TestClient(bapp, follow_redirects=False, client=('203.0.113.9', 50000))
c.post('/api/core/admin/users', json=J(username='plain', password='plainpass9'))
sp = TestClient(bapp, follow_redirects=False, client=('192.0.2.99', 1)); sp.post('/api/core/login', json=J(username='plain', password='plainpass9'))
bk = c.get('/api/core/admin/backups').json()
check([b['kind'] for b in bk['backups']] == ['auto'] and bk['folder'].endswith('backups') and bk['backups'][0]['name'].endswith('-auto.db.gz'), f"a backup made on starting, beside the database, gzipped ({bk})")
check(remote.get('/api/core/admin/backups').status_code in (401, 403) and sp.get('/api/core/admin/backups').status_code == 403, 'backups: admins only')
c.put('/api/core/me/name', json={'name': 'Before'})
made = c.post('/api/core/admin/backups').json()
check(made['name'].endswith('-manual.db.gz') and made['backups'][0]['name'] == made['name'], f"made by hand: listed first ({made['name']})")
r = c.get(f"/api/core/admin/backups/{made['name']}")
check(r.status_code == 200 and r.content[:2] == b'\x1f\x8b' and _gz.decompress(r.content)[:15] == b'SQLite format 3', 'downloaded: the database file, gzipped')
check(all(c.get(f'/api/core/admin/backups/{x}').status_code == 404 for x in ('..%2Ftabcat.db', 'tabcat.db', 'tabcat-20260101-000000-auto.db')), 'only a backup of the list: nothing else of the folder or beyond')
c.put('/api/core/me/name', json={'name': 'After'})
rs = c.post(f"/api/core/admin/backups/{made['name']}/restore")
check(rs.status_code == 200 and rs.json()['before'].endswith('-before.db.gz'), f'put back: a copy of how it was kept first ({rs.json().get("before")})')
check(c.get('/api/core/me').json()['name'] == 'Before', 'and the data as it was then')
check(c.post('/api/core/admin/backups/nope.db/restore').status_code == 404, 'a backup not there: refused')
c.put('/api/core/admin/settings', json={'backup_keep': 1})
for _ in range(2): c.post('/api/core/admin/backups')
check(c.put('/api/core/admin/settings', json={'backup_hours': 999}).status_code == 400 and c.get('/api/core/admin/settings').json()['backup_hours'] == 24, 'how often: 0 to 168 hours')
gone = c.delete(f"/api/core/admin/backups/{made['name']}").json()
check(made['name'] not in [b['name'] for b in gone['backups']], 'deleted: gone from the list')
kinds = [e['kind'] for e in c.get('/api/core/admin/events').json()['events']]
check({'backup_made', 'backup_restored', 'backup_deleted'} <= set(kinds), 'each in the security record')
# one from before backups were gzipped (a plain .db): listed, and put back
plain_name = 'backup-20260101-000000-manual.db'
with open(os.path.join(bk['folder'], plain_name), 'wb') as f: f.write(c.get('/api/core/admin/backup').content)
c.put('/api/core/me/name', json={'name': 'Later'})
check(plain_name in [b['name'] for b in c.get('/api/core/admin/backups').json()['backups']], 'a backup from before (not gzipped): listed')
check(c.post(f'/api/core/admin/backups/{plain_name}/restore').status_code == 200 and c.get('/api/core/me').json()['name'] == 'Before', 'and put back')
# an automatic backup due with nothing new since the newest (sign-ins aside): not made, and said so, by the one it's the
# same as (skipped, not missed); something changed, one is made again
sdir = tempfile.mkdtemp()
def started():  # (the server started again: a backup due is looked at as it starts)
    return TestClient(create_app(C.load(sdir), apps=APPS), follow_redirects=False, client=('127.0.0.1', 50003))
def aged():  # (the backups made, and the last look, two days earlier, in the order they were: one due again)
    folder = os.path.join(sdir, 'backups'); back = 2 * 86400
    for f in os.listdir(folder):
        if f.startswith('backup-'): at = os.path.getmtime(os.path.join(folder, f)) - back; os.utime(os.path.join(folder, f), (at, at))
    st = os.path.join(folder, 'state.json'); state = _js.load(open(st))
    if state.get('skipped'): state['skipped']['at'] -= back
    _js.dump(state, open(st, 'w'))
s1 = started(); s1.post('/api/core/setup', json=J(username='boss', password='correct horse'))
aged(); s2 = started()
autos = lambda cl: [b for b in cl.get('/api/core/admin/backups').json()['backups'] if b['kind'] == 'auto']
s2.post('/api/core/login', json=J(username='boss', password='correct horse'))
check(len(autos(s2)) == 2 and not any('unchanged' in b for b in autos(s2)), 'due, the data changed since (an account made): one made')
aged(); s3 = started(); s3.post('/api/core/login', json=J(username='boss', password='correct horse'))
got = autos(s3)
check(len(got) == 2 and got[0].get('unchanged', 0) > time.time() - 60 and 'unchanged' not in got[1],
      f"due again, nothing new (signed in, that aside): none made; the newest says nothing changed since, looked at now ({got})")
s3.put('/api/core/me/name', json={'name': 'Changed'})
aged(); s4 = started(); s4.post('/api/core/login', json=J(username='boss', password='correct horse'))
got = autos(s4)
check(len(got) == 3 and not any('unchanged' in b for b in got), 'something changed: one made again, nothing said skipped')

# being found: /api/core/hello says it's a corecat server to any page (the hub is another site), the local network's
# browsers allowed to ask; the tailnet's other servers listed to asks from nearby only
r = remote.get('/api/core/hello', headers={'Origin': 'https://hubcat.ghyeok.com'})
check(r.status_code == 200 and r.json()['corecat'] and r.json()['version'] and r.headers.get('access-control-allow-origin') == '*', f'/api/core/hello: corecat, its version, to any site ({r.json()})')
pf = remote.options('/api/core/hello', headers={'Origin': 'https://hubcat.ghyeok.com', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Private-Network': 'true'})
check(pf.status_code == 204 and pf.headers.get('access-control-allow-private-network') == 'true', 'asked first (a public page reaching the local network): allowed')
check(set(r.json()) == {'corecat', 'name', 'version', 'apps'} and r.json()['apps'] == {'tabcat': ['open'], 'bibcat': ['add', 'search']}, f"its apps and what each answers; nothing else said ({r.json()})")
t = remote.get('/api/core/explore/tailnet')
check(t.status_code == 200 and t.json() == {'servers': []} and t.headers.get('access-control-allow-origin') == '*', f"the tailnet's servers: listed (none, with no Tailscale) ({t.json()})")
# itself in the tailnet's list: at its tailnet address only if it listens there (on 127.0.0.1 alone, refused from
# there); Tailscale serving it over HTTPS, at that address
from corecat import tailscale as TS
real = (TS.status, TS.peers)
TS.peers = lambda: []
TS.status = lambda port, https_port=443: {'installed': True, 'ips': ['100.64.0.2'], 'serving': False, 'url': None, 'name': 'desk'}
for host, want in (('127.0.0.1', []), ('0.0.0.0', ['http://100.64.0.2:8090'])):
    tapp = create_app(C.load(tempfile.mkdtemp(), host=host, port=8090), apps=APPS)
    got = [x['url'] for x in TestClient(tapp, client=('127.0.0.1', 1)).get('/api/core/explore/tailnet').json()['servers']]
    check(got == want, f'listening on {host}: itself in the tailnet list at {want or "no address"} ({got})')
TS.status = lambda port, https_port=443: {'installed': True, 'ips': ['100.64.0.2'], 'serving': True, 'url': 'https://desk.example.ts.net', 'name': 'desk'}
tapp = create_app(C.load(tempfile.mkdtemp(), host='127.0.0.1', port=8090), apps=APPS)
got = [x['url'] for x in TestClient(tapp, client=('127.0.0.1', 1)).get('/api/core/explore/tailnet').json()['servers']]
check(got == ['https://desk.example.ts.net'], f'served over HTTPS by Tailscale: at that address ({got})')
TS.status, TS.peers = real
# another computer of the tailnet with its server at its HTTPS port 10000 (other apps at 443), or its usual port
import io, urllib.request as UR
def fake_web(answers):
    def urlopen(url, timeout=0):
        if url not in answers: raise OSError('refused')
        return io.BytesIO(json.dumps(answers[url]).encode())
    return urlopen
real_open = UR.urlopen
TS.peers = lambda: [{'name': 'lab', 'dns': 'lab.example.ts.net', 'ips': ['100.64.0.9']}]
TS.status = lambda port, https_port=443: {'installed': False}
for answers, want, what in (
        ({'https://lab.example.ts.net:10000/api/core/hello': {'corecat': True, 'name': 'lab', 'version': '1.1.0'}}, 'https://lab.example.ts.net:10000', 'at 10000'),
        ({'https://lab.example.ts.net/api/core/hello': {'tabcat': True, 'name': 'lab', 'version': '1.1.0'},  # (a 1.x tabcat server there: not one)
          'http://100.64.0.9:8091/api/core/hello': {'corecat': True, 'name': 'lab', 'version': '1.1.0'}}, 'http://100.64.0.9:8091', 'at its address and the usual port')):
    UR.urlopen = fake_web(answers)
    tapp = create_app(C.load(tempfile.mkdtemp(), port=8091), apps=APPS)
    got = [x['url'] for x in TestClient(tapp, client=('127.0.0.1', 1)).get('/api/core/explore/tailnet').json()['servers']]
    check(got == [want], f"another computer's server {what} ({got})")
UR.urlopen = real_open
TS.status, TS.peers = real
# the Tailscale HTTPS port (tailscale_port: 443 unless set or the product says (hubcat: 10000)): served
# there, turned off where it's served, and its address read from what Tailscale serves (any port, with none for 443)
ran = []
def fake_ts(serving):
    def run(*args, timeout=8):
        ran.append(args)
        out = {('status', '--json'): {'BackendState': 'Running', 'Self': {'DNSName': 'desk.example.ts.net.', 'TailscaleIPs': ['100.64.0.1']}, 'CertDomains': ['desk.example.ts.net']},
               ('serve', 'status', '--json'): {'Web': {f'desk.example.ts.net:{p}': {'Handlers': {'/': {'Proxy': f'http://127.0.0.1:{port}'}}} for p, port in serving.items()}}}.get(args, {})
        return type('R', (), {'stdout': json.dumps(out), 'stderr': '', 'returncode': 0})()
    return run
import importlib; TS = importlib.reload(TS)  # (the real ones: those above were stood in for)
real_run, real_cli = TS._run, TS.cli
TS.cli = lambda: 'tailscale'
TS._run = fake_ts({10000: 8090, 443: 8080})
check(TS.status(8080, 10000)['url'] == 'https://desk.example.ts.net' and TS.status(8090)['url'] == 'https://desk.example.ts.net:10000', 'the address it is served at, whatever the port (443: none said)')
st = TS.status(8091, 10001)
check(st['serving'] is False and st['url'] == 'https://desk.example.ts.net:10001', f'not served: where it would be ({st})')
TS.serve(True, 8091, 10001)
check(('serve', '--bg', '--https=10001', 'http://127.0.0.1:8091') in ran, f'served at the port set ({ran[-1]})')
ran.clear(); TS.serve(False, 8080, 10000)
check([a for a in ran if 'off' in a] == [('serve', '--https=443', 'off')], f'turned off where it is served, not where it would be ({ran})')
TS._run, TS.cli = real_run, real_cli
check(C.load(tempfile.mkdtemp()).tailscale_port == 443 and C.load(tempfile.mkdtemp(), tailscale_port=10000).tailscale_port == 10000, 'tailscale_port: 10000 unless set')
# hello_from: kept to some networks (a campus's public ones, say); to others, no such thing here
import pathlib
camp = tempfile.mkdtemp(); pathlib.Path(camp, 'config.toml').write_text('hello_from = "163.160.0.0/16, 163.180.0.0/16"\n')
capp = create_app(C.load(camp), apps=APPS)
inside, outside = TestClient(capp, client=('163.180.12.34', 1)), TestClient(capp, client=('203.0.113.9', 1))
check(inside.get('/api/core/hello').status_code == 200 and inside.get('/api/core/explore/tailnet').status_code == 200, 'hello_from set: answered within those networks')
check(outside.get('/api/core/hello').status_code == 404 and outside.get('/api/core/explore/tailnet').status_code == 404
      and outside.options('/api/core/hello').status_code == 404, f'and to others, as if there were none ({outside.get("/api/core/hello").json()})')
nobody = tempfile.mkdtemp(); pathlib.Path(nobody, 'config.toml').write_text('hello_from = ""\n')
check(TestClient(create_app(C.load(nobody), apps=APPS), client=('127.0.0.1', 1)).get('/api/core/hello').status_code == 404, 'empty: to no one')
check(C.load(camp).hello_from == ('163.160.0.0/16', '163.180.0.0/16') and C.load(tempfile.mkdtemp()).hello_from == ('0.0.0.0/0', '::/0'), 'read from config.toml; anyone by default')
# the apps' fonts (Archivo, Pretendard), kept on the server: nothing fetched from another site
fp = TestClient(create_app(C.load(tempfile.mkdtemp()), apps=APPS), follow_redirects=False, client=('127.0.0.1', 1))
page_ = fp.get('/setup')
csp = page_.headers['content-security-policy']
check(b'/_server/fonts/fonts.css' in page_.content and b'googleapis' not in page_.content and b'jsdelivr' not in page_.content
      and "font-src 'self' data:;" in csp and 'googleapis' not in csp, "the pages' fonts from the server only (and the CSP says so)")
css = fp.get('/_server/fonts/fonts.css')
check(css.status_code == 200 and "'Pretendard Adjusted'" in css.text and "'Archivo'" in css.text, 'fonts.css: Archivo and Pretendard')
w = fp.get('/_server/fonts/archivo/archivo-latin-wght-normal.woff2')
check(w.status_code == 200 and w.content[:4] == b'wOF2' and 'max-age' in w.headers['cache-control'], 'a font file, kept a while')
check(fp.get('/_server/fonts/pretendard/OFL.txt').status_code == 200 and 'Open Font License' in fp.get('/_server/fonts/archivo/OFL.txt').text, 'their licences, beside them')
check(all(fp.get(x).status_code == 404 for x in ('/_server/fonts/%2e%2e/pages.js', '/_server/fonts/%2e%2e/%2e%2e/db.py', '/_server/fonts/archivo/nothing.woff2')), 'nothing else from there')
# an account's colour (its letter's circle, where it has no photo): none to choose (each app has its own); one of the
# palette, at random as it's made
from corecat.db import PALETTE
pal = TestClient(create_app(C.load(tempfile.mkdtemp()), apps=APPS), follow_redirects=False, client=('127.0.0.1', 1))
pal.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
for i in range(30):
    pal.post('/api/core/admin/users', json={'username': f'u{i}', 'password': 'password99'})
colors = [u['color'] for u in pal.get('/api/core/admin/users').json()['users']]
check(all(x in PALETTE for x in colors) and len(set(colors)) >= 4 and 'accent' not in pal.get('/api/core/me').json(), f'each account a colour of the palette, at random; no accent of its own ({sorted(set(colors))})')
# the product's logo and tab icon: its own (config.logo, config.icon: hubcat's), never corecat's; none, the name alone
plain = TestClient(create_app(C.load(tempfile.mkdtemp()), apps=APPS), follow_redirects=False, client=('127.0.0.1', 1))
r = plain.get('/setup')
check(b'<html data-nologo ' in r.content and b'rel="icon"' not in r.content and plain.get('/_server/logo.svg').status_code == 404 and plain.get('/_server/icon32.png').status_code == 404,
      "no logo given: the pages show the product's name alone, and the browser's own icon (corecat has none of its own)")
brand_dir = pathlib.Path(tempfile.mkdtemp())
(brand_dir / 'logo.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5" fill="#000"/></svg>')
(brand_dir / 'icon.png').write_bytes(b'\x89PNG\r\n\x1a\n' + b'0' * 20)
branded = TestClient(create_app(C.load(tempfile.mkdtemp(), logo=str(brand_dir / 'logo.svg'), icon=str(brand_dir / 'icon.png')), apps=APPS), follow_redirects=False, client=('127.0.0.1', 1))
r = branded.get('/setup')
lg, ic = branded.get('/_server/logo.svg'), branded.get('/_server/icon32.png')
check(b'data-nologo' not in r.content and b'rel="icon" href="/_server/icon32.png"' in r.content and lg.headers['content-type'].startswith('image/svg+xml') and b'circle' in lg.content
      and ic.headers['content-type'] == 'image/png', "the product's logo and icon given (config): shown, from where it said")
check(C.load(tempfile.mkdtemp(), logo='/x/logo.svg').logo == '/x/logo.svg' and C.load(tempfile.mkdtemp()).logo == '', 'logo and icon: from the config (config.toml, CORECAT_LOGO, --logo), none by default')
# a link to the pages sent in a chat app (KakaoTalk): its preview, the name, and the product's picture (config.preview) in full
check(b'og:title' in r.content and b'og:image' not in plain.get('/setup').content and plain.get('/_server/preview.png').status_code == 404,
      'no preview given: a link shows the name alone')
(brand_dir / 'preview.png').write_bytes(b'\x89PNG\r\n\x1a\n' + b'1' * 20)
shown = TestClient(create_app(C.load(tempfile.mkdtemp(), preview=str(brand_dir / 'preview.png')), apps=APPS), follow_redirects=False, client=('127.0.0.1', 1))
pv, lp = shown.get('/_server/preview.png'), shown.get('/setup', headers={'host': 'cat.example.org', 'x-forwarded-proto': 'https'})
check(pv.headers['content-type'] == 'image/png' and pv.content.endswith(b'1' * 20)
      and b'<meta property="og:image" content="https://cat.example.org/_server/preview.png">' in lp.content and b'summary_large_image' in lp.content,
      "the preview given (config): a link shows it, its address in full as the asker reached the server")
lp = TestClient(create_app(C.load(tempfile.mkdtemp(), preview=str(brand_dir / 'preview.png'), public_url='https://cats.example.net/'), apps=APPS),
                follow_redirects=False, client=('127.0.0.1', 1)).get('/setup', headers={'host': '"><script>'})
check(b'content="https://cats.example.net/_server/preview.png"' in lp.content and b'"><script>' not in lp.content,
      "its address the public one, when said (public_url); nothing the asker sent written into the page as it is")
# a product's own defaults (hubcat's), before corecat's (which belong to no product), after config.toml, the environment and arguments
pd = tempfile.mkdtemp()
cfg = C.load(pd, defaults={'port': 8123, 'tailscale_port': 10000, 'hub_origins': ('https://hub.example.org',)})
check(cfg.name == 'corecat' and cfg.port == 8123 and cfg.tailscale_port == 10000 and cfg.hub_origins == ('https://hub.example.org',) and cfg.db_path.name == 'corecat.db',
      "the product's defaults over corecat's own")
check(C.load(pd, name='hubcat', defaults={'port': 8123}).db_path.name == 'hubcat.db' and C.load(pd, port=9001, defaults={'port': 8123}).port == 9001,
      'its name (its database, its folder); an argument over its default')
pathlib.Path(pd, 'config.toml').write_text('port = 9002\n')
check(C.load(pd, defaults={'port': 8123}).port == 9002, "config.toml over the product's default")
try:
    C.load(pd, defaults={'prot': 1}); check(False, 'a default for no such setting: refused')
except ValueError:
    check(True, 'a default for no such setting: refused (a typo would be lost)')
check(C.load(tempfile.mkdtemp()).port == 8000 and C.NAME == 'corecat', "corecat's own: no product's (port 8000, named corecat)")
U._cache.update(release=None, checked=0)
check(U.REPO == '' and U.latest_release(max_age=0) is None and U._cache['checked'] == 0, 'no product said where its releases are: none looked up (GitHub not asked)')
from corecat import mdns
check(mdns.lan_addresses('127.0.0.1') == [] and mdns.announce('0.0.0.0', 1) is None, 'mDNS: nothing said for a server on 127.0.0.1, nor in tests')
check(all(not a.startswith(('127.', '169.254.', '100.')) for a in mdns.lan_addresses('0.0.0.0')), f"the addresses said: the local network's only ({mdns.lan_addresses('0.0.0.0')})")
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
