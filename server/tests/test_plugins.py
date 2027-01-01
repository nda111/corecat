"""Apps as plugins (plugin.py): loading them (by entry point, a corecat range, their names), their routes under
/api/<app>/ and what a handler is given, their body limits, their tables (schema steps), hooks, and answering each
other in the server (caps). The test apps are in plugins/. Run: uv run python tests/test_plugins.py"""
import os, sys, tempfile, time, hashlib, json, pathlib
os.environ.setdefault('CORECAT_NO_UPDATES', '1'); os.environ.setdefault('CORECAT_NO_DIALOG', '1'); os.environ.setdefault('CORECAT_NO_TAILSCALE', '1'); os.environ.setdefault('CORECAT_NO_MDNS', '1')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fastapi.testclient import TestClient
import corecat
from corecat import App, config as C, plugin as P

from corecat.server import create_app
from plugins import bibcat_like, tabcat_like

failed = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: failed.append(msg)

def raises(fn, kind=Exception):
    try:
        fn()
    except kind as e:
        return e
    return None

def server(apps, data=None):
    data = data or tempfile.mkdtemp()
    app = create_app(C.load(data), apps=apps)
    c = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))
    if c.get('/api/core/server').json()['setup']:
        c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
    else:
        c.post('/api/core/login', json={'username': 'boss', 'password': 'correct horse'})
    return app, c, data

# ---------- making an App ----------
check(raises(lambda: App(name='core', version='1')) is not None and raises(lambda: App(name='Big', version='1')) is not None
      and raises(lambda: App(name='a b', version='1')) is not None, "an app's name: a-z, 0-9, -; never 'core' (the server's own)")
x = App(name='xx', version='1', caps=['ping'])
check(raises(lambda: x.answer('pong')) is not None, 'an answer to a type not among its caps: refused as it is written')
check(raises(lambda: x.on('never')) is not None and raises(lambda: x.route.get('no-slash')) is not None, 'no such hook; a route path without its /: refused')
check(raises(lambda: x.schema(42), TypeError) is not None, 'a schema step: SQL or a function')

# ---------- which run: their corecat range ----------
check(P.fits('>=1,<2', '1.0.0.dev0') and P.fits('>=1,<2', '1.4.2') and not P.fits('>=2', '1.4.2') and not P.fits('>=1,<2', '2.0.0'),
      'a corecat range: a development version counts as its release (1.0.0.dev0 as 1.0.0)')
future = App(name='future', version='9.0.0', corecat='>=2,<3')
odd = App(name='odd', version='1', corecat='whenever')
twin1, twin2 = App(name='twin', version='1'), App(name='twin', version='2')
app, c, _ = server([tabcat_like.app, future, odd, twin1, twin2, ('broken', P.PluginError('could not load: boom'))])
info = {a['name']: a for a in c.get('/api/core/admin/info').json()['apps']}
check(info['tabcat']['on'] and info['tabcat']['caps'] == ['open'] and info['tabcat']['version'] == '2.0.0.dev0', 'an app that fits: on, said with its version and caps')
check(not info['future']['on'] and 'needs corecat >=2,<3' in info['future']['why'] and corecat.__version__ in info['future']['why'], f"one that needs another corecat: off, and why ({info['future']['why']})")
check(not info['odd']['on'] and not info['twin']['on'] and not info['broken']['on'] and 'boom' in info['broken']['why'],
      'a range that is no range, two of one name, one that could not load: each off, the rest running')
check(c.get('/api/tabcat/tabs').status_code == 200 and c.get('/api/future/anything').status_code == 404, "the one on: its API there; one off: none")

# found by its entry point (group corecat.apps), as hubcat's server finds the apps installed
class EP:
    def __init__(self, name, value, obj): self.name, self.value, self.obj = name, value, obj
    def load(self):
        if isinstance(self.obj, Exception): raise self.obj
        return self.obj
real_eps = P.entry_points
P.entry_points = lambda group: [EP('bibcat', 'plugins.bibcat_like:app', bibcat_like.app), EP('gone', 'nowhere:app', ImportError('no module named nowhere')),
                                EP('notone', 'json:dumps', json.dumps)] if group == 'corecat.apps' else []
found = P.discover()
P.entry_points = real_eps
check(found[0] is bibcat_like.app and [n for n, _ in found[1:]] == ['gone', 'notone'] and 'nowhere' in str(found[1][1]) and 'not a corecat App' in str(found[2][1]),
      'found by entry point: an App; one that fails to load, or is no App: said so, by name')

# ---------- routes: under /api/<app>/, what a handler names it is given ----------
app, c, data = server([tabcat_like.app, bibcat_like.app])
anon = TestClient(app, follow_redirects=False, client=('192.0.2.5', 1))
check(anon.get('/api/bibcat/files').status_code == 401, "`user`: signed out, 401 before the handler runs")
key = c.get('/api/core/me').json()['space']
check(c.get('/api/bibcat/files', headers={'X-Corecat-Account': key}).status_code == 200 and c.get('/api/bibcat/files', headers={'X-Corecat-Account': 'another'}).status_code == 409,
      "`user`: the browser's account named (X-Corecat-Account) must be the one signed in, as sync's")
check(c.post('/api/bibcat/added', content=b'works', headers={'Content-Type': 'text/plain'}).status_code == 415, '`body`: JSON only')
check(c.post('/api/bibcat/added', json={'works': [{'title': 'A'}]}).json() == {'added': 1}, '`body`: the JSON, as a dict')
big = json.dumps({'works': [{'title': 'x' * 70000}]})
check(c.post('/api/bibcat/added', content=big, headers={'Content-Type': 'application/json'}).status_code == 413, "a route that says no more: the server's own limit (64 KB)")
check(c.post('/api/bibcat/added', json={'works': [{'title': 'B'}]}, headers={'Sec-Fetch-Site': 'cross-site', 'Origin': 'https://evil.example'}).status_code == 403,
      "the guard in front of the apps' API too: a change from another site, refused")

# bibcat's files (bibcat-server 1.x's tests, its paths under /api/bibcat/): far past 64 KB, read as they come
sb = TestClient(app, follow_redirects=False, client=('192.0.2.6', 1))
c.post('/api/core/admin/users', json={'username': 'ben', 'password': 'benpass99'}); sb.post('/api/core/login', json={'username': 'ben', 'password': 'benpass99'})
pdf = b'%PDF-1.4\n' + os.urandom(300 * 1024)
h = hashlib.sha256(pdf).hexdigest()
check(c.put(f'/api/bibcat/files/{h}', content=pdf, headers={'Content-Type': 'application/octet-stream'}).json() == {'hash': h, 'bytes': len(pdf)}, 'a PDF (300 KB: past the 64 KB the rest takes): kept, under its hash')
check(c.get(f'/api/bibcat/files/{h}').content == pdf and c.get('/api/bibcat/files').json()['files'] == [{'hash': h, 'bytes': len(pdf)}], 'and handed back, and listed')
check(sb.get(f'/api/bibcat/files/{h}').status_code == 404 and sb.get('/api/bibcat/files').json()['files'] == [], "another account's: not there for it")
check(c.put(f'/api/bibcat/files/{"0" * 64}', content=pdf).status_code == 400 and c.put('/api/bibcat/files/notahash', content=pdf).status_code == 400, 'not what it is named for, or not a hash: refused')
check(c.get(f'/api/bibcat/files/{"0" * 64}').status_code == 404 and c.get('/api/bibcat/files/..%2F..%2Fcorecat.db').status_code in (400, 404), 'one not there, or a path out of the folder: not found')
check(c.put(f'/api/bibcat/files/{h}', content=b'x', headers={'Content-Length': str(600 * 1024 * 1024)}).status_code == 413, 'past its own limit (512 MB), as said: turned away before it is read')
check(c.delete(f'/api/bibcat/files/{h}').status_code == 200 and c.get(f'/api/bibcat/files/{h}').status_code == 404, 'deleted')

# ---------- an app turned off for a while by an admin, and on again (1.5.0) ----------
import time as _t
check(c.put('/api/core/admin/apps/bibcat', json={'on': False}).status_code == 200, 'an admin turns bibcat off')
st = c.get('/api/bibcat/files')
check(st.status_code == 503 and 'turned off' in st.json()['detail'], f"its API: 503, turned off on this server ({st.status_code})")
check(c.get('/api/tabcat/tabs').status_code == 200, "the others: as they were")
hello = c.get('/api/core/hello').json()['apps']
check('bibcat' not in hello and 'tabcat' in hello, f"not among the apps the server tells of ({hello})")
bib = {a['name']: a for a in c.get('/api/core/admin/info').json()['apps']}['bibcat']
check(bib['on'] is False and bib.get('admin_off') is True and 'why' not in bib, f"the admin page: turned off by an admin, not \"can't run\" ({bib})")
check(c.get(f'/api/bibcat/files/{h}').status_code == 503, '(its files too: nothing answers)')
check(anon.put('/api/core/admin/apps/bibcat', json={'on': True}).status_code in (401, 403), 'someone not an admin: refused')
check(c.put('/api/core/admin/apps/nothere', json={'on': False}).status_code == 404 and c.put('/api/core/admin/apps/bibcat', json={'on': 'no'}).status_code == 400,
      'no such app, or not on/off: refused')
c.put('/api/core/admin/apps/bibcat', json={'on': True})
check(c.post('/api/bibcat/added', json={'works': [{'title': 'C'}]}).status_code == 200 and 'bibcat' in c.get('/api/core/hello').json()['apps'], 'on again: as it was')
kinds = [e['kind'] for e in c.get('/api/core/admin/events').json()['events'][:4]]
check('app_off' in kinds and 'app_on' in kinds, f'both in the security record ({kinds})')
# (the command on the server's computer writes the database straight: the running server sees it within a second, no restart)
db_ = app.state.db
db_.set_setting('apps_off', '["bibcat"]'); _t.sleep(1.1)
check(c.get('/api/bibcat/files').status_code == 503, 'turned off in the database itself (the command): the server sees it within a second')
db_.set_setting('apps_off', '[]'); _t.sleep(1.1)
check(c.get('/api/bibcat/files').status_code == 200, 'and on again the same way')

# ---------- their tables: schema steps ----------
db = app.state.db
check({'device_tabs', 'added'} <= {r['name'] for r in db.q("select name from sqlite_master where type = 'table'")}, "each app's tables made as it first runs")
check({r['app']: r['steps'] for r in db.q('select * from app_schema')} == {'tabcat': 1, 'bibcat': 2}, 'and how many of its steps have run, kept')
check(db.one("select 1 from sqlite_master where name = 'added_user'"), "bibcat's second step (an index) run after its first")
before = db.fingerprint()
c.put('/api/tabcat/tabs', json={'device': 'pc1', 'name': 'Chrome', 'windows': [{'tabs': [{'url': 'https://a.example/'}]}]})
check(db.fingerprint() == before, "a table the app calls volatile (tabcat's open tabs): not what tells backups apart")
# a newer version of the app: one step more, run once, a copy of the file kept first
grown = App(name='bibcat', version='2.1.0', caps=['add', 'search'])
for s in bibcat_like.app.steps: grown.schema(s)
grown.schema('alter table added add column source text')
app.state.db.conn.close()
app2, c2, _ = server([tabcat_like.app, grown], data)
check('source' in [r['name'] for r in app2.state.db.q('pragma table_info(added)')] and pathlib.Path(data, 'corecat.db.bibcat.v2.bak').exists(),
      'an app with a step more: it runs, a copy of the file kept first (corecat.db.bibcat.v2.bak)')
app2.state.db.conn.close()
app3, c3, _ = server([tabcat_like.app, bibcat_like.app], data)  # (and back to the older one)
info = {a['name']: a for a in c3.get('/api/core/admin/info').json()['apps']}
check(not info['bibcat']['on'] and 'newer bibcat' in info['bibcat']['why'] and info['tabcat']['on'], f"its tables from a newer version of it: that app off, saying why; the rest on ({info['bibcat'].get('why')})")
check(c3.get('/api/bibcat/files').status_code == 404 and c3.get('/api/tabcat/tabs').status_code == 200, 'its API not there meanwhile')
app3.state.db.conn.close()
bad = App(name='bad', version='1')
bad.schema('create table ok_one (x)')
bad.schema('this is not sql')
app4, c4, _ = server([tabcat_like.app, bad])
info = {a['name']: a for a in c4.get('/api/core/admin/info').json()['apps']}
check(not info['bad']['on'] and app4.state.db.one('select steps from app_schema where app = ?', 'bad')['steps'] == 1, 'a step that fails: rolled back, the app off, the steps before it kept')

# ---------- hooks ----------
app, c, _ = server([tabcat_like.app, bibcat_like.app])
db = app.state.db
c.put('/api/tabcat/tabs', json={'device': 'old', 'name': 'x', 'windows': []})
db.run("update device_tabs set at = ? where device = 'old'", time.time() - 40 * 86400)
app.state.core.tidy()
check(not db.one("select 1 from device_tabs where device = 'old'"), "'tidy': the app's own tidying, as the server tidies up (a browser unheard from for 30 days let go)")
seen = []
watch = App(name='watch', version='1')
watch.on('signout')(lambda session: seen.append(('signout', session)))
watch.on('session_ended')(lambda uid: seen.append(('ended', uid)))
watch.on('tidy')(lambda: 1 / 0)  # (one failing: the rest go on)
app, c, _ = server([watch, tabcat_like.app])
other = TestClient(app, follow_redirects=False, client=('192.0.2.7', 1)); other.post('/api/core/login', json={'username': 'boss', 'password': 'correct horse'})
sid = next(s['id'] for s in c.get('/api/core/me/sessions').json()['sessions'] if not s['current'])
c.delete(f'/api/core/me/sessions/{sid}')
check(('ended', c.get('/api/core/me').json()['id']) in seen, "'session_ended': one of the account's sign-ins ended from its account page")
c.post('/api/core/logout')
check(any(k == 'signout' and len(v) == 16 for k, v in seen), "'signout': a browser signed out, by its sign-in's short id")
app.state.core.tidy()
check(True, "a hook that fails doesn't stop the server's tidying")

# ---------- sync, shares and mail: each app's apart (App(sync=True)) ----------
plain = App(name='plain', version='1')  # (no sync: as pdfcat, accounts and links only)
app, c, _ = server([tabcat_like.app, bibcat_like.app, plain])
c.post('/api/core/admin/users', json={'username': 'ben', 'password': 'benpass99'})
b = TestClient(app, follow_redirects=False, client=('192.0.2.8', 1)); b.post('/api/core/login', json={'username': 'ben', 'password': 'benpass99'})
r = c.post('/api/tabcat/sync/ops', json={'device': 'd', 'ops': [{'id': 't1', 'body': {'x': 1}}, {'id': 't2', 'body': {'x': 2}}]}).json()
check(r['head'] == 2 and c.get('/api/bibcat/sync/state').json() == {'snapshot': None, 'ops': [], 'head': 0}, "an account's tabcat data: not in its bibcat data")
r = c.post('/api/bibcat/sync/ops', json={'device': 'd', 'ops': [{'id': 't1', 'body': {'y': 1}}]}).json()
check(r['acked'] == [{'id': 't1', 'seq': 1}], "each app numbered on its own; the same change id in another app is another change")
c.put('/api/bibcat/sync/snapshot', json={'seq': 1, 'body': {'library': []}})
check(c.get('/api/tabcat/sync/state').json()['snapshot'] is None and c.get('/api/bibcat/sync/state').json()['snapshot']['body'] == {'library': []}, 'a copy: its app only')
check(c.get('/api/plain/sync/state').status_code == 404 and c.get('/api/plain/shares').status_code == 404 and c.get('/api/plain/mail').status_code == 404 and c.get('/api/core/sync/state').status_code == 404,
      'an app without sync: none of it; nor under /api/core')
ws = {'workspaces': [{'id': 'w1', 'name': 'Reading'}]}
sid = c.post('/api/tabcat/sync/shares', json={'root': 'w1', 'body': ws}).json()['id']
check([x['id'] for x in c.get('/api/tabcat/shares').json()['shares']] == [sid] and c.get('/api/bibcat/shares').json()['shares'] == [], "a share in tabcat: listed in tabcat, not in bibcat")
check(c.get(f'/api/bibcat/shares/{sid}').status_code == 404 and c.get(f'/api/bibcat/sync/shares/{sid}/state').status_code == 404, "and not reached through bibcat's paths")
sid2 = c.post('/api/bibcat/sync/shares', json={'root': 'w1', 'body': ws}).json()['id']
check(sid2 != sid, 'the same workspace id in another app: a share of its own')
c.post(f'/api/tabcat/shares/{sid}/invites', json={'username': 'ben', 'role': 'editor'})
check([m['share'] for m in b.get('/api/tabcat/mail').json()['mail']] == [sid] and b.get('/api/bibcat/mail').json()['mail'] == [], "the invite: in ben's tabcat mailbox, not his bibcat one")
mid = b.get('/api/tabcat/mail').json()['mail'][0]['id']
check(b.post(f'/api/bibcat/mail/{mid}/answer', json={'accept': True}).status_code == 404 and b.post(f'/api/tabcat/mail/{mid}/answer', json={'accept': True}).status_code == 200,
      "answered in its own app only")
check([m['kind'] for m in c.get('/api/tabcat/mail').json()['mail']] == ['reply'] and c.get('/api/bibcat/mail').json()['mail'] == [], 'the answer mailed back: in the same app')

# ---------- answering each other in the server (caps) ----------
app, c, _ = server([tabcat_like.app, bibcat_like.app])
plugins, me = app.state.plugins, app.state.db.one('select * from users')
check(plugins.ask('bibcat', 'add', me, {'works': [{'title': 'Cats'}, {'title': 'Dogs'}]}, frm='tabcat') == {'added': 2}, "one app asks another ('add'): its answer")
check(plugins.ask('bibcat', 'search', me, {'q': 'cat'}) == {'works': [{'title': 'Cats'}]}, "and asks again ('search'): what the first put there")
c.put('/api/tabcat/tabs', json={'device': 'pc1', 'name': 'x', 'windows': [{'tabs': [{'url': 'https://a.example/'}, {'url': 'https://b.example/'}]}]})
check(plugins.ask('tabcat', 'open', me) == {'tabs': 2}, "tabcat answers 'open'")
check(raises(lambda: plugins.ask('bibcat', 'delete', me), P.CapError) and raises(lambda: plugins.ask('nobody', 'add', me), P.CapError),
      'a type not among its caps, or no such app here: refused (CapError)')
check(plugins.caps() == {'tabcat': ['open'], 'bibcat': ['add', 'search']}, "each app's caps, for the server to say")

# ---------- an account's number: never another's (1.8.1), so nothing kept by it (a plugin's table not linked to users, a folder) is ----------
keeps = App(name='keeps', version='1'); keeps.schema('create table keeps_rows (user_id integer not null, v text)')
app, c, data = server([keeps]); db = app.state.db
def new(name, by=None): return (by or c).post('/api/core/admin/users', json={'username': name, 'password': 'annpass99'}).json()['id']
def drop(n, by=None): return (by or c).delete(f'/api/core/admin/users/{n}').status_code
def as_(app_, name): x = TestClient(app_, follow_redirects=False, client=('127.0.0.1', 50002)); x.post('/api/core/login', json={'username': name, 'password': 'annpass99'}); return x
ann = new('ann'); as_(app, 'ann'); drop(ann); eve = new('eve'); seen = as_(app, 'eve').get('/api/core/me/events').json()
check(ann == 2 and eve == 3, f'the newest account deleted, another made: a number of its own ({ann}, {eve})')
c.patch('/api/core/admin/settings', json={'signup': 'open'}); c.put('/api/core/admin/settings', json={'signup': 'open'})
drop(eve); out = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50003)).post('/api/core/signup', json={'username': 'sue', 'password': 'annpass99'})
sue = db.one("select id from users where username = 'sue'")['id']
check(out.status_code == 200 and sue == 4, f'one signing up itself: too ({out.status_code}, {sue})')
check(c.post('/api/core/admin/users', json={'username': 'sue', 'password': 'annpass99'}).status_code == 409 and raises(lambda: db.add_user(username='sue', password='x', created_at=0)) is not None
      and new('tom') == 5, 'one not made (the name taken): no number used, the next is made as ever')
# a server from before: only its rows and folders tell of the numbers given
def before(**left):
    """This server's database as 1.8.0 left it: no number kept; accounts past `boss` gone, with `left` still there"""
    db.run('delete from users where id > 1'); db.run('delete from settings where key = ?', db.HIGHEST); db.run('delete from events'); db.run('delete from keeps_rows')
before(); db.keep_highest(); check(new('a1') == 2, 'nothing left of any: the next after those there are')
before(); db.run("insert into events (at, user_id, kind) values (1, 7, 'login_ok')"); app2, c2, _ = server([keeps], data); check(new('a2', c2) == 8, "started again: past a number in the security record")
db = app2.state.db; before(); db.run("insert into keeps_rows values (11, 'x')"); app3, c3, _ = server([keeps], data); check(new('a3', c3) == 12, "past one in a plugin's table not linked to users")
db = app3.state.db; before(); root = pathlib.Path(data); (root / 'keeps' / 'files' / '20').mkdir(parents=True); (root / 'keeps' / '15').mkdir(); (root / 'store' / 'blocks' / '22' / 'ab').mkdir(parents=True); (root / 'store' / 'blocks' / '2025' / 'photos').mkdir(parents=True)
app4, c4, _ = server([keeps], data); check(new('a4', c4) == 23, "past a plugin's folder called by one, and the store's; not past another folder there called by a number")
# the security record: its own time only
db = app4.state.db; a5 = new('a5', c4); db.run("insert into events (at, user_id, username, kind) values (?, ?, 'long ago', 'login_ok')", time.time() - 3600, a5)
got = as_(app4, 'a5').get('/api/core/me/events').json(); kinds = [(e['username'], e['kind']) for e in got['events']]
check(('a5', 'login_ok') in kinds and ('a5', 'user_added') in kinds and 'long ago' not in dict(kinds) and got['total'] == len(kinds), f"an account's security record: from its own time, its making with it ({kinds}, {got['total']})")
check(any(e['username'] == 'long ago' for e in c4.get('/api/core/admin/events?limit=100').json()['events']), "the admin's: whole")
# a backup put back: the numbers given since aren't given again
copy = root / 'copy.db'; db.backup_to(copy); last = new('a6', c4); db.restore_from(copy)
check(not db.one('select 1 from users where id = ?', last) and new('a7', c4) == last + 1, 'a backup put back: a number given since it was made is not given again')
have = db.one('pragma user_version')[0]; from corecat.db import SCHEMA_VERSION
check(have == SCHEMA_VERSION == 10, f"the database's version is 1.8.0's: a server put back to it opens it ({have})")

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
