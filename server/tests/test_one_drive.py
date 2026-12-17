"""One drive, the apps pointing into it (storage/uses.py, .claude/tasks/74), on a server started twice: first as 1.6.0's dev builds had
it (each app's files in a space of its own), then with plugins whose files are the person's (App(picks=True)).
- gather: as on the live server: a PDF in My files already (both apps then point at it), one there twice (the oldest), one only two
  apps have (one file at AppData's top), one app's alone (AppData/<app>, folders, stars, shares, trash and all); ids still find their
  files; a third start changes nothing; a plugin that doesn't say picks keeps its space.
- an app looks through My files, and reads only what's picked; a small picture's address opens nothing but the picture.
- a file used: said to the files app, for a folder too; in the trash, seen so and restored by the app; gone for good, told once.
- an app deletes only what it made and nobody else uses.
- ingest: the same content is the file already there; a new version into a node; what a locked file was locked as.

Run: uv run python tests/test_one_drive.py"""
import hashlib
import io
import os
import sys
import tempfile
import time

from fastapi.testclient import TestClient
from PIL import Image

from corecat import App, config as C
from corecat.server import create_app
from corecat.storage.store import StoreError

failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


os.environ['CORECAT_NO_UPDATES'] = '1'
DATA = tempfile.mkdtemp()


def start(picks: bool, old: bool = False):
    apps = [App(name='dbcat', version='1', drive=True), App(name='pdfcat', version='2', picks=picks), App(name='bibcat', version='2', picks=picks and not old)]
    app = create_app(C.load(DATA), apps=apps)
    c = TestClient(app, client=('127.0.0.1', 50000))
    if c.get('/api/core/server').json()['setup']:
        c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
        c.post('/api/core/login', json={'username': 'boss', 'password': 'correct horse'})
        c.post('/api/core/admin/users', json={'username': 'ann', 'password': 'annpass99'})
    c.post('/api/core/login', json={'username': 'boss', 'password': 'correct horse'})
    return c, app.state.core.store


def put(c, app, data, name, **kw):
    h = hashlib.sha256(data).hexdigest()
    u = c.post(f'/api/{app}/store/uploads', json={'name': name, 'size': len(data), 'type': 'application/pdf', 'blocks': [[h, len(data)]],
                                                 **({} if kw.get('locked') else {'sha256': h}), **kw})
    if u.status_code != 200:
        return u
    u = u.json()
    for m in u['missing']:
        c.put(f"/api/{app}/store/uploads/{u['upload']}/blocks/{m}", content=data, headers={'Content-Type': 'application/octet-stream'})
    return c.post(f"/api/{app}/store/uploads/{u['upload']}/done", json={})


read = lambda c, app, n: c.get(f'/api/{app}/store/{n}/content')
get = lambda c, app, n: c.get(f'/api/{app}/store/{n}').json()
A2, CAR, BOTH, ONLY, PAPER, OLD = (os.urandom(3000 + i) for i in range(6))

# ---------- as it was: each app's own space ----------
c, st = start(False)
test = c.post('/api/dbcat/store/folders', json={'name': 'test'}).json()
mine_a2 = put(c, 'dbcat', A2, 'A2XP.pdf', parent=test['id']).json()
car1 = put(c, 'dbcat', CAR, 'car.pdf').json()
car2 = put(c, 'dbcat', CAR, 'car again.pdf', parent=test['id']).json()
p_a2, p_car, p_both, p_only = (put(c, 'pdfcat', d, n).json() for d, n in ((A2, 'A2XP.pdf'), (CAR, 'inspection.pdf'), (BOTH, 'both.pdf'), (ONLY, 'A2XP (2).pdf')))
pdfs = c.post('/api/bibcat/store/folders', json={'name': 'PDFs'}).json()
b_a2 = put(c, 'bibcat', A2, 'Towards Private.pdf', parent=pdfs['id']).json()
b_both = put(c, 'bibcat', BOTH, 'both, in bibcat.pdf', parent=pdfs['id']).json()
b_paper = put(c, 'bibcat', PAPER, 'paper.pdf', parent=pdfs['id']).json()
b_old = put(c, 'bibcat', OLD, 'thrown away.pdf', parent=pdfs['id']).json()
c.delete(f"/api/bibcat/store/{b_old['id']}")
c.put(f"/api/dbcat/store/{p_a2['id']}/star"); c.put(f"/api/dbcat/store/{b_paper['id']}/star")
c.put(f"/api/dbcat/store/{b_a2['id']}/shares/ann", json={'role': 'viewer'})
before = {'pdfcat': {p_a2['id']: A2, p_car['id']: CAR, p_both['id']: BOTH, p_only['id']: ONLY}, 'bibcat': {b_a2['id']: A2, b_both['id']: BOTH, b_paper['id']: PAPER}}

# ---------- the server updated, bibcat's plugin not yet ----------
c, st = start(True, old=True)
check(get(c, 'bibcat', b_paper['id'])['space'] == 'apps/bibcat' and get(c, 'dbcat', p_only['id'])['space'] == 'files', "a plugin not updated keeps its space; one that is has its files in My files")

# ---------- both ----------
c, st = start(True)
where = lambda n: [p['name'] for p in get(c, 'dbcat', n)['path']][1:] + [get(c, 'dbcat', n)['name']]
check(all(read(c, a, n).content == d for a, ns in before.items() for n, d in ns.items()), 'every id an app had still reads the same bytes')
check(get(c, 'pdfcat', p_a2['id'])['id'] == get(c, 'bibcat', b_a2['id'])['id'] == mine_a2['id'] and where(p_a2['id']) == ['test', 'A2XP.pdf'], f"in My files already: both apps point at that one, where it is ({where(p_a2['id'])})")
check(get(c, 'pdfcat', p_car['id'])['id'] == car1['id'], 'there twice: the oldest')
check(where(p_only['id']) == ['AppData', 'pdfcat', 'A2XP (2).pdf'] and get(c, 'dbcat', p_only['id'])['id'] == p_only['id'], f"one app's alone: AppData/pdfcat, its id as it was ({where(p_only['id'])})")
check(where(b_paper['id']) == ['AppData', 'bibcat', 'PDFs', 'paper.pdf'], f"...bibcat's, its folder with it ({where(b_paper['id'])})")
both = get(c, 'dbcat', b_both['id'])
check(both['id'] == get(c, 'dbcat', p_both['id'])['id'] and where(both['id']) == ['AppData', 'both.pdf'], f"what only the two apps had: one file ({where(both['id'])})")
stars = {n['id'] for n in c.get('/api/dbcat/store/starred').json()['nodes']}
check(stars == {mine_a2['id'], b_paper['id']}, 'stars kept, on the file merged into too')
check([s['username'] for s in c.get(f"/api/dbcat/store/{mine_a2['id']}/shares").json()['shares']] == ['ann'], '...and shares')
check(get(c, 'bibcat', b_old['id']).get('in_trash') is True and get(c, 'pdfcat', b_old['id']).get('in_trash') is True and c.get(f"/api/pdfcat/store/{b_old['id']}/content").status_code == 404,
      "one in the trash as it moved: its app sees it there")
trash = c.get('/api/dbcat/store/trash').json()['nodes']
check([n['id'] for n in trash] == [b_old['id']] and c.post(f"/api/bibcat/store/{b_old['id']}/restore").status_code == 200 and where(b_old['id']) == ['AppData', 'bibcat', 'PDFs', 'thrown away.pdf'],
      'what was in the trash: there still, and restored to its folder in AppData')
check([s['space'] for s in c.get('/api/dbcat/store/spaces').json()['spaces']] == ['files'], "the apps' spaces: gone")
snap = lambda s: sorted((r['id'], r['parent'] or '', r['name'], r['space'], r['object'] or '') for r in s.db.q('select * from store_nodes'))
a = snap(st)
c, st = start(True)
check(snap(st) == a, 'started again: nothing moves')

# ---------- looking, and picking ----------
other = put(c, 'dbcat', b'private notes', 'notes.txt').json()
pic = io.BytesIO(); Image.new('RGB', (900, 600), (9, 90, 190)).save(pic, 'PNG')
photo = put(c, 'dbcat', pic.getvalue(), 'photo.png', type='image/png').json()
ls = c.get('/api/pdfcat/store', params={'folder': c.get('/api/pdfcat/store/spaces').json()['spaces'][0]['root']['id']}).json()
check({'notes.txt', 'photo.png', 'AppData', 'test'} <= {n['name'] for n in ls['nodes']}, 'an app looks through My files: the names')
check(read(c, 'pdfcat', other['id']).status_code == 404 and c.post(f"/api/pdfcat/store/{other['id']}/url", json={}).status_code == 404, '...but what is in one not picked, no')
for _ in range(60):
    if get(c, 'dbcat', photo['id']).get('thumb'):
        break
    time.sleep(.2)
path = c.post(f"/api/pdfcat/store/{photo['id']}/url", json={'thumb': True}).json()['path']
check(c.get(path).headers['content-type'] == 'image/webp' and c.get(path.split('?')[0]).status_code == 404, "its small picture, yes; that address without ?thumb: not the file")
c.post(f"/api/pdfcat/store/{other['id']}/pick", json={})
check(read(c, 'pdfcat', other['id']).content == b'private notes' and read(c, 'bibcat', other['id']).status_code == 404, 'picked in pdfcat: pdfcat reads it, bibcat not')
check(put(c, 'pdfcat', b'x', 'notes.txt', replace=other['id']).status_code == 404, '...picked to read: not written')
c.post(f"/api/pdfcat/store/{other['id']}/pick", json={'mode': 'write'})
check(put(c, 'pdfcat', b'private notes, more', 'notes.txt', replace=other['id']).json()['id'] == other['id'] and len(c.get(f"/api/dbcat/store/{other['id']}/versions").json()['versions']) == 1,
      'picked to write: a new version of the same file, the old one kept')
new = put(c, 'bibcat', b'a new one', 'new.pdf').json()
check(where(new['id']) == ['AppData', 'bibcat', 'new.pdf'], 'a new file, no folder said: AppData/bibcat')
inn = put(c, 'bibcat', b'in test', 'in test.pdf', parent=test['id'])
check(inn.status_code == 200 and where(inn.json()['id']) == ['test', 'in test.pdf'], '...or in the folder the person picks')
found = c.get('/api/bibcat/store/find', params={'q': 'a2xp', 'type': 'application/pdf'}).json()['nodes']
check({n['name'] for n in found} == {'A2XP.pdf', 'A2XP (2).pdf'} and [p['name'] for p in found[0]['path']], f"found by name, each with where it is ({[n['name'] for n in found]})")

# ---------- using ----------
u = c.put(f"/api/bibcat/store/{mine_a2['id']}/uses", json={'ref': 'ref-1', 'label': 'Towards Private Domain Generalization'})
check(u.status_code == 200, 'bibcat says where it uses a file')
check(get(c, 'dbcat', mine_a2['id'])['uses'] == [{'app': 'bibcat', 'ref': 'ref-1', 'label': 'Towards Private Domain Generalization'}] and 'uses' not in get(c, 'pdfcat', mine_a2['id']), 'the files app: who uses it, and where; another app: not told')
f = c.get(f"/api/dbcat/store/{test['id']}/uses").json()
check(f['total'] == 1 and f['files'] == 1 and f['uses'][0]['name'] == 'A2XP.pdf', f"a folder: what in it is used ({f['uses']})")
c.delete(f"/api/dbcat/store/{test['id']}")  # (its folder to the trash)
mine = c.get('/api/bibcat/store/uses').json()['uses']
check([(x['ref'], x['state']) for x in mine] == [('ref-1', 'trash')] and get(c, 'bibcat', mine_a2['id'])['in_trash'] is True, 'in the trash (its folder was): bibcat sees it so')
check(mine[0]['file']['goes'] == get(c, 'bibcat', mine_a2['id'])['goes'] > time.time() + 29 * 86400, "...and is told when it goes for good, though only its folder was trashed")
check(c.post(f"/api/bibcat/store/{mine_a2['id']}/restore").status_code == 200 and read(c, 'bibcat', mine_a2['id']).content == A2 and get(c, 'dbcat', test['id'])['in_trash'] is True,
      'restored from bibcat: it alone, the folder left in the trash')
c.delete(f"/api/dbcat/store/{mine_a2['id']}"); c.delete(f"/api/dbcat/store/{mine_a2['id']}/forever")
check([(x['ref'], x['state']) for x in c.get('/api/bibcat/store/uses').json()['uses']] == [('ref-1', 'gone')], 'gone for good: told so, till bibcat lets go of it')
c.delete(f"/api/bibcat/store/{mine_a2['id']}/uses", params={'ref': 'ref-1'})
check(c.get('/api/bibcat/store/uses').json()['uses'] == [], '...then no more')
c.put(f"/api/bibcat/store/{car1['id']}/uses", json={'ref': 'r2', 'label': 'x'}); c.put(f"/api/bibcat/store/{car1['id']}/uses", json={'ref': 'r3', 'label': 'y'})
one = c.delete(f"/api/bibcat/store/{car1['id']}/uses", params={'ref': 'r2', 'trash': 1}).json()
check(one == {'left': 1, 'trashed': False}, f'taken off one place, used in another: not trashed, though asked ({one})')
two = c.delete(f"/api/bibcat/store/{car1['id']}/uses", params={'ref': 'r3', 'trash': 1}).json()
check(two == {'left': 0, 'trashed': True} and read(c, 'bibcat', car1['id']).status_code == 404, f'off the last, asked to trash it too: trashed ({two})')

# ---------- deleting: only its own ----------
c.post(f"/api/dbcat/store/{car1['id']}/restore")
check(c.delete(f"/api/pdfcat/store/{car1['id']}").status_code == 403, "an app can't trash a file of the person's it only uses (an old plugin's delete, after the merge)")
check(c.delete(f"/api/pdfcat/store/{both['id']}").status_code == 403, '...nor one another app uses too')
check([c.patch(f"/api/pdfcat/store/{car1['id']}", json=d).status_code for d in ({'name': 'mine now.pdf'}, {'parent': test['id']})] == [403, 403] and get(c, 'dbcat', car1['id'])['name'] == 'car.pdf', '...nor rename or move it')
own = put(c, 'bibcat', b'its own', 'own.pdf').json()
top_ = c.get('/api/bibcat/store/spaces').json()['spaces'][0]['root']['id']
check([c.patch(f"/api/bibcat/store/{own['id']}", json=d).status_code for d in ({'name': 'renamed.pdf'}, {'parent': top_})] == [200, 200] and where(own['id']) == ['renamed.pdf'], "what it made: renamed, and moved to a folder of the person's")
check(c.delete(f"/api/bibcat/store/{new['id']}").status_code == 200, "what it made and nobody else uses: it can")

# ---------- by the person's own hand, in corecat's window ----------
hand = lambda app, n, do, **kw: c.post(f"/api/{app}/store/{n['id']}/by-hand", json={'do': do, **kw})
asks = c.get(f"/api/pdfcat/store/{car1['id']}/by-hand").json()
check(asks['total'] == 0 and asks['others'] == {}, f'asked first who uses it: nobody ({asks})')
c.put(f"/api/bibcat/store/{car1['id']}/uses", json={'ref': 'r9', 'label': 'A secret title'}); c.put(f"/api/pdfcat/store/{car1['id']}/uses", json={'ref': 'p1', 'label': 'open here'})
asks = c.get(f"/api/pdfcat/store/{car1['id']}/by-hand").json()
check(asks['total'] == 2 and [u['label'] for u in asks['uses']] == ['open here'] and asks['others'] == {'bibcat': 1} and 'secret' not in str(asks), f"its own uses, and of another app's how many, not what it calls them ({asks})")
check(len(c.get(f"/api/dbcat/store/{car1['id']}/by-hand").json()['uses']) == 2, '...the files app: all of them')
seq = c.get('/api/dbcat/store/changes').json()['head']
r = hand('pdfcat', car1, 'rename', name='my car.pdf')
check(r.status_code == 200 and get(c, 'dbcat', car1['id'])['name'] == 'my car.pdf', "a file of the person's renamed by hand in pdfcat's window")
check(hand('pdfcat', car1, 'rename', name='a/b').status_code == 400 and hand('pdfcat', car1, 'rename', name=' ').status_code == 400, '...a name not allowed: refused')
beside = put(c, 'dbcat', b'beside it', 'beside.pdf', parent=get(c, 'dbcat', car1['id'])['parent']).json()
check(hand('pdfcat', car1, 'rename', name='BESIDE.pdf').status_code == 409, '...one taken: said so')
check(hand('pdfcat', car1, 'trash').status_code == 200 and get(c, 'dbcat', car1['id'])['in_trash'] is True, 'to the trash by hand, though other apps use it')
check(hand('pdfcat', car1, 'restore').status_code == 200 and get(c, 'dbcat', car1['id'])['in_trash'] is False and read(c, 'bibcat', car1['id']).status_code == 200, '...and back')
check([x['kind'] for x in c.get('/api/dbcat/store/changes', params={'after': seq}).json()['changes']] == ['renamed', 'made', 'trashed', 'restored'], '...each in the change feed')
check([c.delete(f"/api/pdfcat/store/{car1['id']}").status_code, c.patch(f"/api/pdfcat/store/{car1['id']}", json={'name': 'x.pdf'}).status_code, c.patch(f"/api/pdfcat/store/{car1['id']}", json={'parent': test['id']}).status_code] == [403, 403, 403],
      "...the app's other ways to: refused as ever")
check(read(c, 'pdfcat', beside['id']).status_code == 404 and hand('pdfcat', beside, 'rename', name='beside 2.pdf').status_code == 200 and read(c, 'pdfcat', beside['id']).status_code == 404, 'renamed by hand, a file pdfcat may not read stays so')
home = c.get('/api/pdfcat/store').json() and c.get('/api/dbcat/store').json()
appdata = next(n for n in home['nodes'] if n['name'] == 'AppData'); inside_ = c.get('/api/dbcat/store', params={'folder': appdata['id']}).json()['nodes']
bib = next(n for n in inside_ if n['name'] == 'bibcat')
check(appdata.get('fixed') is True and bib.get('fixed') is True and not any(n.get('fixed') for n in home['nodes'] + inside_ if n['name'] not in ('AppData', 'bibcat', 'pdfcat')), 'AppData and the apps\' folders in it: said to be fixed, no other')
check([hand(a, n, d, name='z').status_code for a in ('pdfcat', 'dbcat') for n in (appdata, bib) for d in ('rename', 'trash')] == [403] * 8, '...neither renamed nor trashed by hand')
check(hand('pdfcat', {'id': home['folder']['id']}, 'trash').status_code == 400 and hand('pdfcat', car1, 'purge').status_code == 400, "nor My files itself; nothing's deleted for good by hand")
c.post('/api/core/login', json={'username': 'ann', 'password': 'annpass99'})
check([hand('pdfcat', car1, d, name='z.pdf').status_code for d in ('rename', 'trash', 'restore')] + [c.get(f"/api/pdfcat/store/{car1['id']}/by-hand").status_code] == [404] * 4, "another account's: as if not there")
c.post('/api/core/login', json={'username': 'boss', 'password': 'correct horse'})
for role, want in (('viewer', [404, 404]), ('editor', [200, 403])):
    c.put(f"/api/dbcat/store/{own['id']}/shares/ann", json={'role': role})
    c.post('/api/core/login', json={'username': 'ann', 'password': 'annpass99'})
    got = [hand('dbcat', own, 'rename', name=f'by ann {role}.pdf').status_code, hand('dbcat', own, 'trash').status_code]
    check(got == want, f'shared with the account, as its {role}: {got}')
    c.post('/api/core/login', json={'username': 'boss', 'password': 'correct horse'})
c.delete(f"/api/pdfcat/store/{car1['id']}/uses", params={'ref': 'p1'}); c.delete(f"/api/bibcat/store/{car1['id']}/uses", params={'ref': 'r9'})

# ---------- the server's own side ----------
n = st.ingest(1, 'pdfcat', PAPER, 'from 2.0.pdf', type='application/pdf')
check(n['id'] == b_paper['id'] and where(n['id']) == ['AppData', 'paper.pdf'], f"a 2.0 file copied in, bibcat's alone before: that one, at AppData's top now ({where(n['id'])})")
v2 = os.urandom(500)
r = st.ingest(1, 'pdfcat', v2, 'A2XP (2).pdf', replace=p_only['id'])
check(r['id'] == p_only['id'] and read(c, 'pdfcat', p_only['id']).content == v2 and len(st.versions(type('W', (), {'uid': 1, 'drive': True, 'app': 'dbcat', 'picks': False})(), p_only['id'])) == 1,
      'a new version put in a file by the plugin')
sealed = b'CCVAULT1' + os.urandom(70)
r = st.ingest(1, 'pdfcat', sealed, 'v1.p.q', replace=p_only['id'], locked=True, name_locked=True, about='file 3')
vs = c.get(f"/api/dbcat/store/{p_only['id']}/versions").json()['versions']
now_ = get(c, 'dbcat', p_only['id'])
check(vs == [] and now_['locked'] and now_['name'] == 'v1.p.q' and now_['about'] == 'file 3' and read(c, 'pdfcat', p_only['id']).content == sealed,
      f'a locked version put in by the plugin: nothing readable of it left, neither its earlier versions nor its name ({vs})')
lk = st.ingest(1, 'pdfcat', b'CCVAULT1' + os.urandom(60), 'v1.a.b', locked=True, name_locked=True)
check('about' not in get(c, 'dbcat', lk['id']), '(a locked file, not said what as)')
st.tag(lk['id'], 'file 7')
check(get(c, 'dbcat', lk['id'])['about'] == 'file 7', 'the plugin says what it was locked as: every app sees it, to open it')
st.tag(lk['id'], 'other')
check(get(c, 'dbcat', lk['id'])['about'] == 'file 7', '...once')
up = put(c, 'dbcat', b'CCBLK001' + os.urandom(50), 'v1.x.y', locked=True, name_locked=True, about='drive').json()
check(get(c, 'pdfcat', up['id'])['about'] == 'drive', 'one locked by an upload: said with it')
# (a move that fails midway: all as it was)
st.db.run("insert into store_nodes (id, account, space, parent, kind, name, made, changed) values ('zroot', 1, 'apps/pdfcat', null, 'folder', 'apps/pdfcat', 0, 0)")
st.db.run("insert into store_nodes (id, account, space, parent, kind, name, object, made, changed) values ('zfile', 1, 'apps/pdfcat', 'zroot', 'file', 'z.pdf', (select object from store_nodes where id = ?), 0, 0)", up['id'])
b4, real = snap(st), st.merge
st.merge = lambda *a: (_ for _ in ()).throw(RuntimeError('stop'))
try:
    st.gather({'pdfcat', 'bibcat'})
except RuntimeError:
    pass
st.merge = real
check(snap(st) == b4, 'stopped midway: nothing half moved')
st.gather({'pdfcat', 'bibcat'})
check(st.node('zfile')['id'] == up['id'], '...and done the next time')
# ---------- both plugins updated at once, and only what the two apps have ----------
DATA = tempfile.mkdtemp()
c, st = start(False)
x, y = put(c, 'pdfcat', BOTH, 'one name.pdf').json(), put(c, 'bibcat', BOTH, 'another.pdf').json()
c, st = start(True)
check(get(c, 'dbcat', x['id'])['id'] == get(c, 'dbcat', y['id'])['id'] and where(x['id']) == ['AppData', 'one name.pdf'] and read(c, 'pdfcat', x['id']).content == read(c, 'bibcat', y['id']).content == BOTH,
      f"both at once: one file at AppData's top, both apps read it ({where(x['id'])})")
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
