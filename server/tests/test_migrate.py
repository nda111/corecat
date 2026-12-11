"""Moving 1.x servers in (migrate.py, `<name>-server migrate`): a tabcat-server and a bibcat-server 1.x, made from their
schema as it was (v1_schema.sql), with an account on both; what each had, seen through the new server's API after.
Run: uv run python tests/test_migrate.py"""
import os, sys, tempfile, json, hashlib, pathlib, sqlite3, io, contextlib
os.environ.setdefault('CORECAT_NO_UPDATES', '1'); os.environ.setdefault('CORECAT_NO_DIALOG', '1'); os.environ.setdefault('CORECAT_NO_TAILSCALE', '1'); os.environ.setdefault('CORECAT_NO_MDNS', '1')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fastapi.testclient import TestClient
from corecat import auth, cli, config as C, migrate as M
from corecat.db import DB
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

SCHEMA = pathlib.Path(__file__).with_name('v1_schema.sql').read_text()
import time
T0 = time.time() - 3 * 86400  # (lately: the server's own clearing out (its record after 90 days) leaves it)

def old_server(name, fill):
    """A 1.x server's data folder: <name>.db (the 1.x schema, version 2) and what fill puts in it"""
    folder = pathlib.Path(tempfile.mkdtemp()) / f'.{name}'
    folder.mkdir()
    conn = sqlite3.connect(folder / f'{name}.db')
    conn.executescript(SCHEMA)
    fill(conn, folder)
    conn.commit(); conn.close()
    return folder

def user(conn, id, username, pw, **more):
    cols = {'id': id, 'username': username, 'password': auth.hash_password(pw), 'admin': 0, 'disabled': 0, 'created_at': T0 + id, 'last_seen': T0 + 100 + id, **more}
    conn.execute(f"insert into users ({', '.join(cols)}) values ({', '.join('?' * len(cols))})", list(cols.values()))

TOTP = 'JBSWY3DPEHPK3PXP'
PDF = b'%PDF-1.4 a paper\n' * 1000
PDF_HASH = hashlib.sha256(PDF).hexdigest()

def tabcat(conn, folder):
    user(conn, 1, 'alice', 'alice on tabcat', admin=1, name='Alice', space='sp-alice')
    user(conn, 2, 'bob', 'bob password', totp_secret=TOTP, totp_step=0, recovery='[]', space='sp-bob')
    user(conn, 3, 'carol', 'carol password', space='1')  # (an account from before random keys: its id as its key)
    conn.execute("insert into sessions (token, user_id, created_at, expires_at) values ('h', 1, ?, ?)", (T0, T0 + 1e9))
    for k, v in (('signup', 'invite'), ('session_days', '30'), ('dashboard_auto', '1')):
        conn.execute('insert into settings values (?, ?)', (k, v))
    conn.execute("insert into invites (code, created_by, created_at) values ('INV-T', 1, ?)", (T0,))
    for seq in (1, 2, 3):
        conn.execute('insert into sync_ops values (1, ?, ?, ?, ?, ?)', (seq, f'op-t{seq}', 'dev1', T0 + seq, json.dumps({'t': 'tab', 'n': seq})))
    conn.execute('insert into sync_snapshots values (1, 2, ?, ?)', (T0 + 2, json.dumps({'state': 'tabcat at 2'})))
    conn.execute("insert into shares values ('sh1', 'root1', ?, 'Reading', 'book')", (T0,))
    conn.execute("insert into share_members values ('sh1', 1, 'owner', ?), ('sh1', 2, 'editor', ?)", (T0, T0))
    conn.execute("insert into share_ops values ('sh1', 1, 'sop1', 2, 'dev9', ?, '{\"x\": 1}')", (T0,))
    conn.execute("insert into share_snapshots values ('sh1', 1, ?, '{\"shared\": true}')", (T0,))
    conn.execute("insert into mail (id, to_id, from_id, from_name, kind, share_id, ws_name, role, answer, at, answered_at) values (40, 2, 1, 'Alice', 'invite', 'sh1', 'Reading', 'editor', 'accepted', ?, ?)", (T0, T0 + 5))
    conn.execute("insert into mail (id, to_id, from_id, from_name, kind, share_id, ws_name, answer, invite_id, at) values (41, 1, 2, 'bob', 'reply', 'sh1', 'Reading', 'accepted', 40, ?)", (T0 + 5,))
    conn.execute("insert into events (at, user_id, username, kind) values (?, 1, 'alice', 'login_ok'), (?, 3, 'carol', 'login_ok')", (T0, T0))
    conn.execute("insert into device_tabs (user_id, device, name, at, body, label, position, session) values (1, 'dev1', 'Chrome on Linux', ?, ?, 'Work laptop', 0, 'abc')",
                 (T0, json.dumps({'windows': [{'focused': True, 'tabs': [{'url': 'https://example.org', 'title': 'x'}]}]})))

def bibcat(conn, folder):
    user(conn, 1, 'dave', 'dave password', space='1')  # (the same key as carol's on tabcat's: dave gets a new one)
    user(conn, 2, 'Alice', 'alice on bibcat', space='sp-alice-b', name='')
    user(conn, 3, 'bob', 'bob password', space='sp-bob-b')  # (the same password as on tabcat's)
    conn.execute("insert into settings values ('signup', 'open')")
    for seq in (1, 2):
        conn.execute('insert into sync_ops values (2, ?, ?, ?, ?, ?)', (seq, f'op-b{seq}', 'dev2', T0 + seq, json.dumps({'t': 'ref', 'n': seq})))
    conn.execute("insert into events (at, user_id, username, kind) values (?, 2, 'Alice', 'login_ok')", (T0,))
    (folder / 'files' / '2').mkdir(parents=True)
    (folder / 'files' / '2' / PDF_HASH).write_bytes(PDF)
    (folder / 'backups').mkdir()

t_dir, b_dir = old_server('tabcat', tabcat), old_server('bibcat', bibcat)
def sha(p): return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
before = {p: sha(p) for p in (t_dir / 'tabcat.db', b_dir / 'bibcat.db')}
APPS = [tabcat_like.app, bibcat_like.app]
SOURCES = [('tabcat', t_dir), ('bibcat', b_dir / 'bibcat.db')]  # (a data folder, or the file itself)

# ---------- refused: nothing moved ----------
data = pathlib.Path(tempfile.mkdtemp())
target = C.load(data).db_path
check(isinstance(raises(lambda: M.run(target, [])), M.MoveError), 'no --from: refused')
check(isinstance(raises(lambda: M.run(target, [('tabcat', t_dir), ('tabcat', b_dir)])), M.MoveError), 'one app named twice: refused')
junk = pathlib.Path(tempfile.mkdtemp()); (junk / 'a.db').write_text('not a database')
check('not a database' in str(raises(lambda: M.run(target, [('tabcat', junk)]))), 'a file that is no database: refused')
(junk / 'b.db').write_text('')
check('more than one database' in str(raises(lambda: M.run(target, [('tabcat', junk)]))), 'a folder with two: refused (name the file)')
ours = pathlib.Path(tempfile.mkdtemp()) / 'corecat.db'; DB(ours).conn.close()
check("corecat server's already" in str(raises(lambda: M.run(target, [('tabcat', ours)]))), "a corecat server's database: refused")
used = pathlib.Path(tempfile.mkdtemp())
TestClient(create_app(C.load(used)), client=('127.0.0.1', 50000)).post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
check('has accounts already' in str(raises(lambda: M.run(C.load(used).db_path, SOURCES, APPS))), 'into a server with accounts: refused (into a new data folder)')
newer = old_server('tabcat', lambda c, f: c.execute('pragma user_version = 3'))
check('newer 1.x' in str(raises(lambda: M.run(target, [('tabcat', newer)]))), 'from a newer 1.x than this knows: refused')
check(not target.exists(), 'nothing made, each time')

# ---------- looking only ----------
dry = M.run(target, SOURCES, APPS, dry=True)
check(not target.exists() and not (data / 'files').exists(), 'a dry run: nothing written, no file copied')
check(dry['accounts'] == 4 and sorted(dry['merged']) == ['alice', 'bob'], f"it says what would be: 4 accounts, alice and bob made one ({dry['accounts']}, {dry['merged']})")
check(dry['moved'].get('bibcat: files') == 1 and dry['moved'].get('tabcat: browsers') == 1 and dry['moved'].get('tabcat: sync changes') == 3,
      f"the apps' own (the plugins' hooks) counted too ({dry['moved']})")
def shown(report, dry):
    from rich.console import Console
    out = io.StringIO(); M.show(report, dry, Console(file=out, width=140)); return out.getvalue()
text = shown(dry, True)
check('Would move 4 accounts' in text and 'Accounts made one' in text and 'nothing changed' in text and 'alice' in text and 'works too' in text and 'signup' in text,
      'the report: what would move, the two passwords, the settings that differed')

# ---------- what each app's data holds (its plugin's count: tabcat's links, bibcat's references) ----------
snap = {'workspaces': [{'id': 'w', 'type': 'workspace', 'categories': [{'id': 'c', 'type': 'category', 'groups': [
    {'id': 'g', 'type': 'group', 'items': [{'id': 'l1', 'type': 'link'}, {'id': 'f', 'type': 'folder', 'items': [{'id': 'l2', 'type': 'link'}]}]}]}]}]}
ops = [{'v': 1, 'ops': [{'o': 'add', 'id': 'g2', 'p': 'c', 'f': {'type': 'group'}}, {'o': 'add', 'id': 'l3', 'p': 'g2', 'f': {'type': 'link'}},
                        {'o': 'move', 'id': 'l1', 'p': 'g2'}, {'o': 'del', 'id': 'f'}, {'o': 'set', 'id': 'l3', 'f': {'name': 'x'}},
                        {'o': 'add', 'id': 'lost', 'p': 'nowhere', 'f': {'type': 'link'}}]}]
check(tabcat_like.count(snap, ops) == {'workspace': 1, 'category': 1, 'group': 2, 'link': 2},
      f"tabcat's: its copy, then added, moved, a folder deleted with what's in it, one added under nothing (skipped) ({tabcat_like.count(snap, ops)})")
check(set(dry['holds']['tabcat']) == {'workspaces', 'categories', 'groups', 'folders', 'links'} and set(dry['holds']['bibcat']) == {'references', 'in the trash', 'collections', 'attached PDFs'}
      and 'links' in text and 'references' in text, "each app's own words, at the top of the report")
lib = old_server('bibcat', lambda c, f: (
    user(c, 1, 'erin', 'erin password'),
    c.execute('insert into sync_snapshots values (1, 1, 0, ?)', (json.dumps({'items': [{'id': 'r1', 'files': [{}]}, {'id': 'r2', 'files': []}, {'id': 'r3', 'trashed': 5, 'files': [{}]}],
                                                                      'collections': [{'id': 'k1'}]}),)),
    c.execute('insert into sync_ops values (1, 2, ?, ?, 0, ?)', ('o2', 'd', json.dumps({'kind': 'item', 'id': 'r2', 'value': None}))),
    c.execute('insert into sync_ops values (1, 3, ?, ?, 0, ?)', ('o3', 'd', json.dumps({'kind': 'item', 'id': 'r4', 'value': {'id': 'r4', 'files': [{}, {}]}}))),
    c.execute('insert into sync_ops values (1, 4, ?, ?, 0, ?)', ('o4', 'd', json.dumps({'kind': 'collection', 'id': 'k2', 'value': {'id': 'k2'}})))))
h = M.run(pathlib.Path(tempfile.mkdtemp()) / 'x.db', [('bibcat', lib)], APPS, dry=True)['holds']['bibcat']
check(h == {'references': 2, 'in the trash': 1, 'collections': 2, 'attached PDFs': 3}, f"bibcat's: references in the library and in the trash, collections, PDFs, after the changes ({h})")

# ---------- moved ----------
rep = M.run(target, SOURCES, APPS)
check(target.exists() and {p: sha(p) for p in before} == before, 'moved; the 1.x files only read (the same bytes)')
check(not list(data.glob('migrate-*')), 'its working copy gone')
app = create_app(C.load(data), apps=APPS)

def signed_in(name, pw):
    c = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))
    r = c.post('/api/core/login', json={'username': name, 'password': pw})
    return c, r

db = app.state.db if hasattr(app.state, 'db') else DB(target)
users = {r['username'].lower(): dict(r) for r in db.q('select * from users')}
check(sorted(users) == ['alice', 'bob', 'carol', 'dave'], f'four accounts: the one on both, one ({sorted(users)})')
a = users['alice']
check(a['admin'] == 1 and a['name'] == 'Alice' and a['space'] == 'sp-alice' and a['username'] == 'alice' and a['color'],
      "alice: an admin (on tabcat's), its name and key from the first server, a colour given")
check(users['dave']['space'] not in ('1', None) and users['carol']['space'] == '1', "a key another account has already (dave's '1', carol's): a new one")
check(db.one('select count(*) n from sessions')['n'] == 0, 'no sign-ins moved: everyone signs in again')

c, r = signed_in('alice', 'alice on bibcat')
check(r.status_code == 200, f"alice signs in with bibcat's password ({r.status_code})")
check(signed_in('alice', 'alice on tabcat')[1].status_code == 401 and not db.one("select merged_passwords from users where username = 'alice'")['merged_passwords'],
      "and then it's her password: tabcat's no longer")
r2 = signed_in('bob', 'bob password')[1]
check(r2.status_code == 200 and r2.json().get('need') == 'code', "bob (the same password on both): asked for his code (tabcat's two-step sign-in kept)")
check(signed_in('carol', 'carol password')[1].status_code == 200 and signed_in('dave', 'dave password')[1].status_code == 200, 'the others: their passwords as they were')

s = c.get('/api/tabcat/sync/state').json()
check(s['snapshot']['body'] == {'state': 'tabcat at 2'} and [o['id'] for o in s['ops']] == ['op-t3'] and s['head'] == 3,
      f"alice's tabcat data: its copy and the change after, numbered as they were ({s.get('head')})")
s = c.get('/api/bibcat/sync/state').json()
check(s['snapshot'] is None and [o['body'] for o in s['ops']] == [{'t': 'ref', 'n': 1}, {'t': 'ref', 'n': 2}], "and her bibcat data, apart from it")
shares = c.get('/api/tabcat/shares').json()
check(any(x.get('id') == 'sh1' for x in (shares.get('shares') if isinstance(shares, dict) else shares)) and not c.get('/api/bibcat/shares').json().get('shares'),
      "the shared workspace: tabcat's, with its members")
mail = {m['kind']: m for m in c.get('/api/tabcat/mail').json()['mail']}
inv = db.one("select id from mail where kind = 'invite'")['id']
check('reply' in mail and db.one("select invite_id from mail where kind = 'reply'")['invite_id'] == inv,
      "the mail: bob's answer still to its invitation (numbered anew)")
tabs = [dict(r) for r in db.q('select * from device_tabs')]
check(len(tabs) == 1 and tabs[0]['user_id'] == a['id'] and tabs[0]['label'] == 'Work laptop' and tabs[0]['position'] == 0 and tabs[0]['session'] is None,
      f"tabcat's own (its plugin's hook): her browser, by the name and place she gave it, there when it connects again ({tabs})")
files = c.get('/api/bibcat/files').json()['files']
check(files == [{'hash': PDF_HASH, 'bytes': len(PDF)}] and c.get(f'/api/bibcat/files/{PDF_HASH}').content == PDF,
      "bibcat's own: her PDF, in her new account's folder")
check(db.setting('signup') == 'invite' and db.setting('session_days') == '30' and not db.one("select 1 from settings where key = 'dashboard_auto'"),
      "settings: the first server's (invite, not bibcat's open); one corecat doesn't use, left")
check(db.one("select count(*) n from invites")['n'] == 1 and db.one("select created_by from invites")['created_by'] == a['id'], 'the invitation, by its new number')
ev = db.q("select * from events where kind in ('login_ok', 'migrated') and at < ? or kind = 'migrated' order by id", T0 + 10)
check(sum(e['kind'] == 'migrated' for e in ev) == 2 and any(e['username'] == 'carol' and e['user_id'] == users['carol']['id'] for e in ev),
      'the security record: moved, by the new numbers, and the move itself in it')
check(rep['moved']['tabcat: accounts'] == 3 and rep['moved']['bibcat: accounts'] == 3 and rep['accounts'] == 4, f"the report: each server's accounts, and all ({rep['moved']})")

# ---------- no plugin here for an app: said what's left ----------
bare = pathlib.Path(tempfile.mkdtemp())
rep2 = M.run(C.load(bare).db_path, SOURCES, [])
notes = '\n'.join(t for k, t in rep2['notes'] if k == 'left')
check('its table device_tabs (1 rows)' in notes and 'the folder files/' in notes and 'backups' not in notes,
      "without the apps' plugins: their own tables and folders named as not moved (a backups folder aside)")

# ---------- a 1.x file from before its columns were added (version 0) ----------
early = pathlib.Path(tempfile.mkdtemp()) / 'tabcat.db'
with sqlite3.connect(early) as e:
    e.executescript('create table users (id integer primary key, username text, password text, admin integer, disabled integer, created_at real, last_seen real);'
                    'create table sync_ops (user_id integer, seq integer, op_id text, device text, at real, body text);')
    e.execute('insert into users values (1, ?, ?, 1, 0, ?, null)', ('early', auth.hash_password('early password'), T0))
    e.execute("insert into sync_ops values (1, 1, 'op1', 'd', ?, '{}')", (T0,))
rep3 = M.run(pathlib.Path(tempfile.mkdtemp()) / 'x.db', [('tabcat', early)])
check(rep3['accounts'] == 1 and rep3['moved']['tabcat: sync changes'] == 1, 'a 1.x file from before (columns and tables missing): moved all the same')

# ---------- the command ----------
cmd = pathlib.Path(tempfile.mkdtemp())
out = io.StringIO()
with contextlib.redirect_stdout(out):
    cli.main(['migrate', '--data-dir', str(cmd), '--from', 'tabcat', str(t_dir), '--from', 'bibcat', str(b_dir), '--dry-run'], name='hubcat')
check('Would move 4 accounts' in out.getvalue() and not (cmd / 'hubcat.db').exists(), f'hubcat-server migrate --dry-run: said, nothing made ({out.getvalue()[:40]!r})')
out = io.StringIO()
with contextlib.redirect_stdout(out):
    cli.main(['migrate', '--data-dir', str(cmd), '--from', 'tabcat', str(t_dir), '--from', 'bibcat', str(b_dir)], name='hubcat')
check('Moved 4 accounts' in out.getvalue() and (cmd / 'hubcat.db').exists() and 'start hubcat-server' in out.getvalue(), 'and for real: into hubcat.db, in its data folder')
err = raises(lambda: cli.main(['migrate', '--data-dir', str(cmd), '--from', 'tabcat', str(t_dir)], name='hubcat'), SystemExit)
check(err is not None and 'has accounts already' in str(err), 'again: refused, nothing moved')

# ---------- an account's other password goes when its password is set ----------
db2 = DB(cmd / 'hubcat.db')
db2.run("update users set merged_passwords = ? where username = 'carol'", json.dumps([auth.hash_password('carol other')]))
app2 = create_app(C.load(cmd, name='hubcat'))
cc = TestClient(app2, client=('127.0.0.1', 50001))
check(cc.post('/api/core/login', json={'username': 'carol', 'password': 'carol password'}).status_code == 200
      and not db2.one("select merged_passwords from users where username = 'carol'")['merged_passwords'],
      'signed in with its own password: the other one let go too')

print('\nall passed' if not failed else f'\n{len(failed)} failed')
sys.exit(1 if failed else 0)
