"""The storage service through its API (routes/files.py; /api/<app>/store: /api/<app>/files is the apps' own, bibcat's and pdfcat's PDFs), as pages reach it: each app's /api/<app>/store, a signed address fetched
with no sign-in, links anyone may open, the admin's view and settings, and the database's own backup with the store's tables in it.

Run: uv run python tests/test_files.py"""
import hashlib
import os
import sys
import tempfile
import time

from fastapi.testclient import TestClient

sys.path.insert(0, 'tests')
from plugins import bibcat_like, tabcat_like  # noqa: E402
from corecat import App, config as C  # noqa: E402
from corecat.server import create_app  # noqa: E402

failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


dbcat = App(name='dbcat', version='1.0.0.dev0', drive=True)
shelf = App(name='shelf', version='1.0.0')
readied = []


@shelf.on('store_ready')
def moved_in(store):
    readied.append(type(store).__name__)

os.environ['CORECAT_NO_UPDATES'] = '1'
DATA = tempfile.mkdtemp()
app = create_app(C.load(DATA), apps=[tabcat_like.app, bibcat_like.app, dbcat, shelf])
boss = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))
boss.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
boss.post('/api/core/login', json={'username': 'boss', 'password': 'correct horse'})
boss.post('/api/core/admin/users', json={'username': 'ann', 'password': 'annpass99'})
ann = TestClient(app, follow_redirects=False, client=('192.0.2.7', 1))
ann.post('/api/core/login', json={'username': 'ann', 'password': 'annpass99'})
anon = TestClient(app, follow_redirects=False, client=('192.0.2.8', 1))


def cut(data, size=1024 * 1024):
    parts = [data[i:i + size] for i in range(0, len(data), size)] or [b'']
    return [[hashlib.sha256(p).hexdigest(), len(p)] for p in parts], parts


def put(client, app_name, data, name, **extra):
    bl, parts = cut(data)
    r = client.post(f'/api/{app_name}/store/uploads', json={'name': name, 'size': len(data), 'type': 'application/pdf',
                                                          'sha256': hashlib.sha256(data).hexdigest(), 'blocks': bl, **extra})
    if r.status_code != 200:
        return r
    u = r.json()
    for (h, _), p in zip(bl, parts):
        if h in u['missing']:
            assert client.put(f"/api/{app_name}/store/uploads/{u['upload']}/blocks/{h}", content=p,
                              headers={'Content-Type': 'application/octet-stream'}).status_code == 200
    return client.post(f"/api/{app_name}/store/uploads/{u['upload']}/done", json={})


data = os.urandom(2 * 1024 * 1024 + 77)
r = put(boss, 'bibcat', data, 'paper.pdf')
check(r.status_code == 200 and r.json()['space'] == 'apps/bibcat', f'uploaded through bibcat, in blocks: in its space ({r.status_code})')
f = r.json()
got = boss.get(f"/api/bibcat/store/{f['id']}/content")
check(got.status_code == 200 and got.content == data and got.headers['accept-ranges'] == 'bytes' and 'paper.pdf' in got.headers.get('content-disposition', ''),
      'its content, whole, with its name')
part = boss.get(f"/api/bibcat/store/{f['id']}/content", headers={'Range': 'bytes=1048570-1048585'})
check(part.status_code == 206 and part.content == data[1048570:1048586] and part.headers['content-range'] == f'bytes 1048570-1048585/{len(data)}',
      'a range across blocks: 206, those bytes')
tail = boss.get(f"/api/bibcat/store/{f['id']}/content", headers={'Range': 'bytes=-10'})
check(tail.content == data[-10:], 'the last 10 bytes')
check(boss.get(f"/api/bibcat/store/{f['id']}/content", headers={'Range': f'bytes={len(data)}-'}).status_code == 416, 'past the end: 416')
check(boss.get(f"/api/tabcat/store/{f['id']}/content").status_code == 404, "through tabcat's API: not there (not tabcat's)")
check(ann.get(f"/api/dbcat/store/{f['id']}/content").status_code == 404, "another account, even its files app: not there")
check(anon.get(f"/api/bibcat/store/{f['id']}/content").status_code == 401, 'signed out: 401')
check(boss.get(f"/api/dbcat/store/{f['id']}").json()['name'] == 'paper.pdf', 'the files app: sees it')
big = os.urandom(10)
r = boss.post('/api/bibcat/store/uploads', json={'name': 'x', 'size': 9 * 1024 * 1024, 'blocks': [['a' * 64, 9 * 1024 * 1024]]})
check(r.status_code == 400, 'a block said to be over 8 MB: refused')
full = os.urandom(8 * 1024 * 1024 + 40)
fh = hashlib.sha256(full).hexdigest()
r = boss.post('/api/bibcat/store/uploads', json={'name': 'sealed', 'name_locked': True, 'size': len(full), 'locked': True, 'blocks': [[fh, len(full)]]})
ok = r.status_code == 200 and boss.put(f"/api/bibcat/store/uploads/{r.json()['upload']}/blocks/{fh}", content=full).status_code == 200 and boss.post(f"/api/bibcat/store/uploads/{r.json()['upload']}/done", json={}).status_code == 200
check(ok, 'a whole block of 8 MB, locked (some bytes longer): taken')
u = boss.post('/api/bibcat/store/uploads', json={'name': 'x', 'size': 10, 'blocks': cut(big)[0]}).json()
check(boss.put(f"/api/bibcat/store/uploads/{u['upload']}/blocks/{cut(big)[0][0][0]}", content=os.urandom(9 * 1024 * 1024),
               headers={'Content-Type': 'application/octet-stream'}).status_code == 413, 'a body over 8 MB: 413')

check(boss.get('/api/bibcat/files').status_code == 200 and isinstance(boss.get('/api/bibcat/files').json(), (list, dict)), "bibcat's own /files (its PDFs, as in 2.0.0): still its own")
many = [[hashlib.sha256(str(i).encode()).hexdigest(), 4 * 1024 * 1024] for i in range(30000)]
r = boss.post('/api/bibcat/store/uploads', json={'name': 'huge', 'size': 30000 * 4 * 1024 * 1024, 'blocks': many})
check(r.status_code in (200, 507), f'an upload of 30,000 blocks (a 120 GB file; its start ~2 MB) begun, or refused for room, not as too large ({r.status_code})')
time.sleep(.3)
check(readied == ['Store'], f"an app's store_ready: called once as the server started, with the storage ({readied})")
# ---------- the tree, through the files app ----------
folder = boss.post('/api/dbcat/store/folders', json={'name': 'Papers'}).json()
check(boss.patch(f"/api/dbcat/store/{f['id']}", json={'parent': folder['id']}).json()['space'] == 'files', 'moved into My files')
check(boss.get(f"/api/bibcat/store/{f['id']}/content").content == data, "bibcat still reads it (it made it)")
check(boss.patch(f"/api/dbcat/store/{f['id']}", json={'name': 'renamed.pdf'}).json()['name'] == 'renamed.pdf', 'renamed')
lst = boss.get('/api/dbcat/store', params={'folder': folder['id']}).json()
check([n['name'] for n in lst['nodes']] == ['renamed.pdf'], 'listed')
cp = boss.post(f"/api/dbcat/store/{f['id']}/copy", json={'to': folder['id']}).json()
check(cp['name'] == 'renamed (2).pdf' and cp['object'] == f['object'], f"a copy beside it: renamed, the same content ({cp['name']})")
check(boss.delete(f"/api/dbcat/store/{cp['id']}").json()['trashed'] is not None, 'deleted: to the trash')
check([n['id'] for n in boss.get('/api/dbcat/store/trash').json()['nodes']] == [cp['id']], 'in the trash')
check(boss.post(f"/api/dbcat/store/{cp['id']}/restore").json()['trashed'] is None, 'restored')
boss.delete(f"/api/dbcat/store/{cp['id']}")
check(boss.delete(f"/api/dbcat/store/{cp['id']}/forever").json() == {'ok': True}, 'deleted for good from the trash')

# ---------- versions ----------
new = os.urandom(5000)
bl, parts = cut(new)
u = boss.post('/api/dbcat/store/uploads', json={'replace': f['id'], 'base': f['object'], 'size': len(new), 'blocks': bl}).json()
boss.put(f"/api/dbcat/store/uploads/{u['upload']}/blocks/{bl[0][0]}", content=parts[0], headers={'Content-Type': 'application/octet-stream'})
v = boss.post(f"/api/dbcat/store/uploads/{u['upload']}/done", json={}).json()
check(v['versions'] == 1 and boss.get(f"/api/dbcat/store/{f['id']}/content").content == new, 'a new version')
old = boss.get(f"/api/dbcat/store/{f['id']}/content", params={'version': f['object']})
check(old.content == data, 'the old version, read')
r = boss.post('/api/dbcat/store/uploads', json={'replace': f['id'], 'base': f['object'], 'size': len(new), 'blocks': bl})
check(r.status_code == 409, 'made from an older version: 409')
dv = boss.delete(f"/api/dbcat/store/{f['id']}/versions/nope")
dv2 = boss.delete(f"/api/dbcat/store/{f['id']}/versions/{f['object']}")
check(dv.status_code == 404 and dv2.status_code == 200 and dv2.json() == {'deleted': 1, 'versions': []}
      and boss.get(f"/api/dbcat/store/{f['id']}/content").content == new, f'DELETE …/versions/{{obj}}: that version gone, the file as it is ({dv2.json()})')
check(boss.delete(f"/api/dbcat/store/{f['id']}/versions").json()['deleted'] == 0, 'DELETE …/versions: all (none left)')

# ---------- locked in the browser: the plain versions gone ----------
plain1 = put(boss, 'dbcat', b'plain one', 'to lock.txt').json()
bl, parts = cut(b'plain two')
u = boss.post('/api/dbcat/store/uploads', json={'replace': plain1['id'], 'size': 9, 'blocks': bl}).json()
boss.put(f"/api/dbcat/store/uploads/{u['upload']}/blocks/{bl[0][0]}", content=parts[0], headers={'Content-Type': 'application/octet-stream'})
boss.post(f"/api/dbcat/store/uploads/{u['upload']}/done", json={})
check(len(boss.get(f"/api/dbcat/store/{plain1['id']}/versions").json()['versions']) == 1, '(a plain file with a version before)')
sealed = b'CCBLK001' + os.urandom(40)
bl, parts = cut(sealed)
u = boss.post('/api/dbcat/store/uploads', json={'replace': plain1['id'], 'size': len(sealed), 'blocks': bl, 'locked': True, 'name': 'v1.SEALEDNAME', 'name_locked': True}).json()
boss.put(f"/api/dbcat/store/uploads/{u['upload']}/blocks/{bl[0][0]}", content=parts[0], headers={'Content-Type': 'application/octet-stream'})
done = boss.post(f"/api/dbcat/store/uploads/{u['upload']}/done", json={}).json()
check(done['locked'] is True and boss.get(f"/api/dbcat/store/{plain1['id']}/versions").json()['versions'] == [], 'locked: its plain versions gone, nothing readable left of it')
check(done['name_locked'] is True and done['name'] == 'v1.SEALEDNAME', 'its name locked with it, at once (no moment with the content locked and the name not)')
back = b'open again'
bl, parts = cut(back)
u = boss.post('/api/dbcat/store/uploads', json={'replace': plain1['id'], 'size': len(back), 'blocks': bl, 'name': 'to lock.txt'}).json()
boss.put(f"/api/dbcat/store/uploads/{u['upload']}/blocks/{bl[0][0]}", content=parts[0], headers={'Content-Type': 'application/octet-stream'})
done = boss.post(f"/api/dbcat/store/uploads/{u['upload']}/done", json={}).json()
check(done['locked'] is False and done['name_locked'] is False and done['name'] == 'to lock.txt', 'opened again: plain, its plain name back, at once')
u = boss.post('/api/dbcat/store/uploads', json={'replace': plain1['id'], 'size': len(back), 'blocks': bl, 'name': 'other name.txt'}).json()
boss.put(f"/api/dbcat/store/uploads/{u['upload']}/blocks/{bl[0][0]}", content=parts[0], headers={'Content-Type': 'application/octet-stream'})
check(boss.post(f"/api/dbcat/store/uploads/{u['upload']}/done", json={}).json()['name'] == 'to lock.txt', '(a plain new version of a plain file: its name as it was, whatever the upload says)')
boss.delete(f"/api/dbcat/store/{plain1['id']}")

# ---------- grants, shares ----------
check(boss.get(f"/api/tabcat/store/{f['id']}/content").status_code == 404, "(tabcat: not yet)")
boss.put(f"/api/bibcat/store/{f['id']}/grants/tabcat", json={'mode': 'read'})
check(boss.get(f"/api/tabcat/store/{f['id']}/content").content == new, 'handed to tabcat: it reads it')
check(boss.put(f"/api/bibcat/store/{f['id']}/grants/nothere", json={}).status_code == 404, 'to no such app: 404')
check(boss.put(f"/api/dbcat/store/{folder['id']}/shares/ann", json={'role': 'viewer'}).status_code == 200, 'shared with ann')
check(ann.get(f"/api/dbcat/store/{f['id']}/content").content == new, "ann's files app: reads it")
check([n['name'] for n in ann.get('/api/dbcat/store/shared').json()['nodes']] == ['Papers'], "ann's Shared: Papers")
check(ann.patch(f"/api/dbcat/store/{f['id']}", json={'name': 'mine.pdf'}).status_code == 404, 'a viewer: no renaming')
check(boss.put(f"/api/dbcat/store/{folder['id']}/shares/nobody", json={}).status_code == 404, 'with no such account: 404')
boss.delete(f"/api/dbcat/store/{folder['id']}/shares/ann")
check(ann.get(f"/api/dbcat/store/{f['id']}/content").status_code == 404, 'no longer shared: gone for ann')

# ---------- a signed address: straight from the server, no sign-in ----------
s = boss.post(f"/api/bibcat/store/{f['id']}/url", json={}).json()
got = anon.get(s['path'])
check(got.status_code == 200 and got.content == new, 'a signed address: fetched with no sign-in')
check(anon.get(s['path'], headers={'Range': 'bytes=0-9'}).content == new[:10], 'with a range (a player seeking, a PDF reading its pages)')
check(anon.head(s['path']).headers['content-length'] == str(len(new)), 'HEAD: its size')
hd = anon.head(s['path']).headers
check(hd['cache-control'] == 'private, no-store' and hd['referrer-policy'] == 'no-referrer' and hd['x-content-type-options'] == 'nosniff',
      "a file's bytes: kept by no cache, its address told to no other site, never sniffed")
check(anon.get(s['path'][:-1] + ('0' if s['path'][-1] != '0' else '1')).status_code == 404, 'changed: 404')
check(boss.post(f"/api/tabcat/store/{folder['id']}/url", json={}).status_code == 404, "for a node the app can't read: 404")
h = anon.get(s['path'], headers={'Origin': 'http://pdfcat.example', 'Range': 'bytes=0-1'}).headers
check(h.get('access-control-allow-origin') == '*' and 'Content-Range' in h.get('access-control-expose-headers', ''), 'any page may read it (CORS: *), its range told')
pre = anon.options(s['path'], headers={'Origin': 'http://pdfcat.example', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'range'})
check(pre.status_code == 204 and 'Range' in pre.headers.get('access-control-allow-headers', ''), 'asked first (preflight): Range allowed')
check(boss.get('/api/core/server', headers={'Origin': 'http://pdfcat.example'}).headers.get('access-control-allow-origin') is None, '(the rest of the API: not opened to any page)')
codes = {anon.get(s['path'], headers={'Range': 'bytes=0-0'}).status_code for _ in range(300)}
check(codes == {206}, f'300 ranges in a minute: not held (the files\' own limit, not the API\'s 240) ({codes})')


# ---------- links ----------
lk = boss.post(f"/api/dbcat/store/{folder['id']}/links", json={'password': 'open sesame'}).json()
check(anon.get(f"/api/core/links/{lk['token']}").status_code == 401, 'a link with a password: asked')
info = anon.get(f"/api/core/links/{lk['token']}", headers={'X-Link-Password': 'open sesame'}).json()
check(info['name'] == 'Papers' and [n['name'] for n in info['nodes']] == ['renamed.pdf'], 'the folder and what is in it')
got = anon.get(f"/api/core/links/{lk['token']}/content", params={'path': f['id']}, headers={'X-Link-Password': 'open sesame'})
check(got.content == new, 'a file in it, read')
check(boss.get(f"/api/dbcat/store/{folder['id']}/links").json()['links'][0]['opened'] >= 2, 'how often it was opened, for its owner')
boss.delete(f"/api/dbcat/store/links/{lk['id']}")
check(anon.get(f"/api/core/links/{lk['token']}", headers={'X-Link-Password': 'open sesame'}).status_code == 404, 'taken back: 404')

sp = boss.get('/api/dbcat/store/spaces').json()['spaces']
check([x['space'] for x in sp][:1] == ['files'] and 'apps/bibcat' in [x['space'] for x in sp], f"the files app: every space there is ({[x['space'] for x in sp]})")
check([x['space'] for x in boss.get('/api/bibcat/store/spaces').json()['spaces']] == ['apps/bibcat'], 'bibcat: its own')
ab = anon.get(f"/api/core/links/{lk['token']}/about")
check(ab.status_code == 404, "a link taken back: whose it was isn't said either")
lk3 = boss.post(f"/api/bibcat/store/{f['id']}/links", json={}).json()
ab = anon.get(f"/api/core/links/{lk3['token']}/about").json()
check(ab['app'] == 'dbcat' and ab['color'] == ['#1d5fbf', '#7aa9ee'], f"a link's page: in its app's look, before any password ({ab})")
# ---------- stars; what a list says of each node ----------
check(boss.put(f"/api/dbcat/store/{f['id']}/star").json()['starred'] is True, 'starred')
boss.put(f"/api/dbcat/store/{folder['id']}/star")
check([n['id'] for n in boss.get('/api/dbcat/store/starred').json()['nodes']] == [folder['id'], f['id']], 'the starred: the latest first')
row = next(n for n in boss.get('/api/dbcat/store', params={'folder': folder['id']}).json()['nodes'] if n['id'] == f['id'])
check(row['starred'] is True and row['linked'] is True and row['shared'] is False, f"in a list: starred, linked (lk3), not shared ({row['starred']}, {row['linked']}, {row['shared']})")
top = next(n for n in boss.get('/api/dbcat/store').json()['nodes'] if n['id'] == folder['id'])
check(top['shared'] is False and top['starred'] is True, 'the folder: starred, not shared now')
check(boss.get(f"/api/dbcat/store/{f['id']}").json()['starred'] is True, 'get: starred too')
check([n['id'] for n in boss.get('/api/tabcat/store/starred').json()['nodes']] == [f['id']], "tabcat's starred: only what tabcat reaches (the file handed to it)")
boss.put(f"/api/dbcat/store/{folder['id']}/shares/ann", json={'role': 'viewer'})
check(next(n for n in boss.get('/api/dbcat/store').json()['nodes'] if n['id'] == folder['id'])['shared'] is True, 'shared: said so')
check(ann.put(f"/api/dbcat/store/{f['id']}/star").status_code == 200 and [n['id'] for n in ann.get('/api/dbcat/store/starred').json()['nodes']] == [f['id']], "ann stars what's shared with her: her own star")
check(next(n for n in boss.get('/api/dbcat/store/starred').json()['nodes'] if n['id'] == f['id'])['starred'] is True and len(boss.get('/api/dbcat/store/starred').json()['nodes']) == 2, "(boss's are his)")
boss.delete(f"/api/dbcat/store/{folder['id']}/shares/ann")
check(ann.get('/api/dbcat/store/starred').json()['nodes'] == [], 'no longer shared: gone from her starred')
check(boss.delete(f"/api/dbcat/store/{folder['id']}/star").json()['starred'] is False and len(boss.get('/api/dbcat/store/starred').json()['nodes']) == 1, 'unstarred')
kinds = [c['kind'] for c in boss.get('/api/dbcat/store/changes', params={'after': 0}).json()['changes']]
check('starred' in kinds and 'unstarred' in kinds, 'stars in the change feed (other pages told)')
check(ann.put(f"/api/dbcat/store/{f['id']}/star").status_code == 404, "what she doesn't reach: no star")

# ---------- recent ----------
rec = [n['id'] for n in boss.get('/api/dbcat/store/recent').json()['nodes']]
check(rec and rec[0] == f['id'], f"recent: the latest used first (its new version, its link's file) ({rec[:3]})")
boss.post(f"/api/dbcat/store/{cp['id']}/restore") if False else None
other = put(boss, 'dbcat', b'opened later', 'later.txt').json()
check(boss.get('/api/dbcat/store/recent').json()['nodes'][0]['id'] == other['id'], 'an upload: first')
boss.get(f"/api/dbcat/store/{f['id']}/content", headers={'Range': 'bytes=10-20'})
check(boss.get('/api/dbcat/store/recent').json()['nodes'][0]['id'] == other['id'], "a later range (a viewer reading on): not counted again")
boss.get(f"/api/bibcat/store/{f['id']}/content")
check(boss.get('/api/dbcat/store/recent').json()['nodes'][0]['id'] == f['id'], 'opened through another app: first again (any app counts)')
check([n['id'] for n in boss.get('/api/tabcat/store/recent').json()['nodes']] == [f['id']], "tabcat's recent: only what tabcat reaches")
boss.delete(f"/api/dbcat/store/{other['id']}")
check(other['id'] not in [n['id'] for n in boss.get('/api/dbcat/store/recent').json()['nodes']], 'in the trash: not in recent')
check(ann.get('/api/dbcat/store/recent').json()['nodes'] == [] or all(n['owner'] != 0 for n in ann.get('/api/dbcat/store/recent').json()['nodes']), "another account's recent: its own")

# ---------- shared: mail for it ----------
before = len(ann.get('/api/dbcat/mail').json()['mail'])
boss.put(f"/api/dbcat/store/{folder['id']}/shares/ann", json={'role': 'viewer'})
box = ann.get('/api/dbcat/mail').json()['mail']
m = box[0] if box else {}
check(len(box) == before + 1 and m.get('kind') == 'app' and m.get('body', {}).get('kind') == 'store-share' and m['body']['node'] == folder['id']
      and m['body']['name'] == 'Papers' and m['body']['role'] == 'viewer' and m['from']['username'] == 'boss', f"shared: ann's mail says so, in dbcat's mailbox ({m.get('body')})")
boss.put(f"/api/dbcat/store/{folder['id']}/shares/ann", json={'role': 'editor'})
check(len(ann.get('/api/dbcat/mail').json()['mail']) == before + 1, 'a role changed: no more mail')
boss.delete(f"/api/dbcat/store/{folder['id']}/shares/ann")

# ---------- small pictures ----------
import io as _io  # noqa: E402
from PIL import Image  # noqa: E402
pic = _io.BytesIO(); Image.new('RGB', (1600, 900), (29, 95, 191)).save(pic, 'PNG')
doc = _io.BytesIO(); Image.new('RGB', (600, 800), (211, 21, 16)).save(doc, 'PDF')
img_node = put(boss, 'dbcat', pic.getvalue(), 'photo.png', type='image/png').json()
pdf_node = put(boss, 'dbcat', doc.getvalue(), 'paper.pdf', type='application/pdf').json()
bad_node = put(boss, 'dbcat', b'\x89PNG' + os.urandom(5000), 'broken.png', type='image/png').json()
for _ in range(100):
    if all(boss.get(f"/api/dbcat/store/{n['id']}").json().get('thumb') for n in (img_node, pdf_node)):
        break
    time.sleep(.2)
for n, what in ((img_node, 'a picture'), (pdf_node, "a PDF's first page")):
    info = boss.get(f"/api/dbcat/store/{n['id']}").json()
    path = boss.post(f"/api/dbcat/store/{n['id']}/url", json={'thumb': True}).json()['path']
    got = anon.get(path)
    small = Image.open(_io.BytesIO(got.content)) if got.status_code == 200 else None
    check(info.get('thumb') is True and got.headers.get('content-type') == 'image/webp' and small and max(small.size) <= 512,
          f"{what}: a small picture made, by a signed address ({small.size if small else got.status_code})")
check(abs(Image.open(_io.BytesIO(anon.get(boss.post(f"/api/dbcat/store/{img_node['id']}/url", json={'thumb': True}).json()['path']).content)).size[0] - 512) <= 1, '...512 px at most each way, its shape kept')
time.sleep(1)
check(boss.get(f"/api/dbcat/store/{bad_node['id']}").json().get('thumb') is False and boss.get('/api/core/server').status_code == 200,
      'something only claiming to be a picture: none made, the server fine (read in a process of its own)')
check(anon.get(boss.post(f"/api/dbcat/store/{bad_node['id']}/url", json={'thumb': True}).json()['path']).status_code == 404, '...and its picture: 404')
first = boss.get('/api/dbcat/store/recent').json()['nodes'][0]['id']
boss.post(f"/api/dbcat/store/{img_node['id']}/url", json={'thumb': True}); boss.post(f"/api/dbcat/store/{pdf_node['id']}/url", json={'preview': True})
check(boss.get('/api/dbcat/store/recent').json()['nodes'][0]['id'] == first, 'a picture, or a look (preview): not counted as a use')
boss.post(f"/api/dbcat/store/{pdf_node['id']}/url", json={})
check(boss.get('/api/dbcat/store/recent').json()['nodes'][0]['id'] == pdf_node['id'], 'opened: counted')

# ---------- hard links: one content, several nodes ----------
hl = os.urandom(70000)
one = put(boss, 'dbcat', hl, 'shared content.pdf').json()
two = put(boss, 'bibcat', hl, 'attached.pdf').json()
check(one['object'] == two['object'] and one['space'] == 'files' and two['space'] == 'apps/bibcat', 'the same content uploaded through two apps: one object, two nodes (hard links)')
info = boss.get(f"/api/dbcat/store/{one['id']}").json()
check(info['also'] == [{'node': two['id'], 'space': 'apps/bibcat'}], f"the files app: where else it is ({info['also']})")
check(boss.get(f"/api/bibcat/store/{two['id']}").json()['also'] == [], "bibcat: not told of the person's own files (what it doesn't reach)")
boss.delete(f"/api/dbcat/store/{one['id']}"); boss.delete(f"/api/dbcat/store/{one['id']}/forever")
check(boss.get(f"/api/bibcat/store/{two['id']}/content").content == hl, "one deleted for good: the other whole")
nv = os.urandom(500)
bl, parts = cut(nv)
u = boss.post('/api/bibcat/store/uploads', json={'replace': two['id'], 'size': len(nv), 'blocks': bl}).json()
boss.put(f"/api/bibcat/store/uploads/{u['upload']}/blocks/{bl[0][0]}", content=parts[0], headers={'Content-Type': 'application/octet-stream'})
three = put(boss, 'dbcat', hl, 'again.pdf').json()
boss.post(f"/api/bibcat/store/uploads/{u['upload']}/done", json={})
check(boss.get(f"/api/dbcat/store/{three['id']}/content").content == hl and boss.get(f"/api/bibcat/store/{two['id']}/content").content == nv,
      'changed through one node: that one alone (copy on write), the other as it was')
used_before = boss.get('/api/dbcat/store/usage').json()['used']
put(boss, 'dbcat', hl, 'and again.pdf')
check(boss.get('/api/dbcat/store/usage').json()['used'] == used_before, 'the same content once more: no more room used')

# ---------- usage, changes ----------
use = boss.get('/api/dbcat/store/usage').json()
check(use['quota'] == 5 * 1024 ** 3 and use['used'] >= len(data) + len(new), f"usage: used, and the 5 GB default ({use['used']})")
ch = boss.get('/api/dbcat/store/changes', params={'after': 0}).json()
check(ch['head'] > 5 and ch['changes'][0]['seq'] == 1, 'the change feed')

# ---------- the admin's ----------
adm = boss.get('/api/core/admin/storage').json()
check({'boss', 'ann'} <= {a['username'] for a in adm['accounts']} and adm['settings']['store_trash_days'] == 30, 'the admin: usage per account, the settings')
check(ann.get('/api/core/admin/storage').status_code in (401, 403), 'not an admin: refused')
box_ = boss.post('/api/dbcat/store/folders', json={'name': 'To go'}).json(); in_box = put(boss, 'dbcat', b'goes with it', 'in it.txt', parent=box_['id']).json()
check('goes' not in boss.get(f"/api/dbcat/store/{in_box['id']}").json(), 'not in the trash: no time it goes')
boss.delete(f"/api/dbcat/store/{box_['id']}")
goes = lambda: next((n['goes'] - n['trashed']) / 86400 for n in boss.get('/api/dbcat/store/trash').json()['nodes'] if n['id'] == box_['id'])
was = goes()
r = boss.put('/api/core/admin/storage', json={'store_quota': -1, 'store_trash_days': 7})
now_ = boss.get(f"/api/dbcat/store/{box_['id']}").json()
check(round(was, 6) == 30 and round(goes(), 6) == 7, f'the trash says when each goes, by the setting as it is now ({was}, {goes()} days)')
check(boss.get(f"/api/dbcat/store/{in_box['id']}").json()['goes'] == now_['goes'] == now_['trashed'] + 7 * 86400, "what's in the folder, got by itself: the folder's time")
check(r.status_code == 200 and r.json()['settings']['store_quota'] == -1, 'no quota by default now, the trash 7 days')
check(boss.put('/api/core/admin/storage', json={'store_floor': 'lots'}).status_code == 400 and boss.put('/api/core/admin/storage', json={'nope': 1}).status_code == 400,
      'not a number, or no such setting: refused')
ann_id = next(a['id'] for a in adm['accounts'] if a['username'] == 'ann')
check(boss.put(f'/api/core/admin/users/{ann_id}/quota', json={'quota': 100}).json()['quota'] == 100, "ann's quota: 100 bytes")
r = put(ann, 'dbcat', os.urandom(500), 'too big')
check(r.status_code == 507, f'over it: 507 ({r.status_code})')
boss.put(f'/api/core/admin/users/{ann_id}/quota', json={'quota': None})
check(put(ann, 'dbcat', os.urandom(500), 'fits').status_code == 200, "back to the server's default (none now): taken")
check(boss.post('/api/core/admin/storage/jobs').status_code == 200, 'the jobs, run from the admin page')

# ---------- the files app's search: everywhere the account reaches ----------
look = lambda c, q, app='dbcat', **kw: c.get(f'/api/{app}/store/find', params={'q': q, 'everywhere': 1, **kw})
got_ = lambda c, q, **kw: {n['name']: n for n in look(c, q, **kw).json()['nodes']}
mk = lambda name, parent=None, c=boss, app='dbcat': c.post(f'/api/{app}/store/folders', json={'name': name, **({'parent': parent} if parent else {})}).json()
secretly = mk('Owner only folder'); lent = mk('zq Lent', secretly['id']); deep = mk('zq Deep', lent['id'])
put(boss, 'dbcat', b'zq 1', 'zq in lent.pdf', parent=deep['id']); beside = put(boss, 'dbcat', b'zq 2', 'zq beside.pdf', parent=secretly['id']).json()
put(boss, 'bibcat', b'zq 3', 'zq of bibcat.pdf')
shut = put(boss, 'dbcat', b'CCBLK001' + os.urandom(40), 'zq locked but named.bin', parent=deep['id'], locked=True, sha256=None)
all_ = got_(boss, 'zq')
check({'zq Lent', 'zq Deep', 'zq in lent.pdf', 'zq beside.pdf', 'zq of bibcat.pdf'} <= set(all_), f'found in My files and in an app\'s space ({sorted(all_)})')
check([x['name'] for x in all_['zq of bibcat.pdf']['path']] == ['apps/bibcat'] and all_['zq of bibcat.pdf']['space'] == 'apps/bibcat' and [x['name'] for x in all_['zq in lent.pdf']['path']] == ['files', 'Owner only folder', 'zq Lent', 'zq Deep'] and 'role' not in all_['zq Lent'],
      '...each with its space and folders')
check(look(ann, 'zq').json() == {'nodes': [], 'more': False}, "another account: nothing of it")
boss.put(f"/api/dbcat/store/{lent['id']}/shares/ann", json={'role': 'viewer'}); boss.put(f"/api/dbcat/store/{deep['id']}/shares/ann", json={'role': 'editor'})
hers = got_(ann, 'zq'); listed_ = look(ann, 'zq').json()['nodes']
check(sorted(hers) == ['zq Deep', 'zq Lent', 'zq in lent.pdf'] and len(listed_) == 3, f'shared with her, and in it, each once though shared twice; not what lies beside it, nor what she can not open ({[n["name"] for n in listed_]})')
check([hers[k]['path'] and [x['name'] for x in hers[k]['path']] for k in ('zq Lent', 'zq Deep', 'zq in lent.pdf')] == [[], ['zq Lent'], ['zq Lent', 'zq Deep']] and 'Owner only' not in look(ann, 'zq').text, '...its path from what is shared down, nothing of the folders above')
check([(hers[k]['from'], hers[k]['role']) for k in ('zq Lent', 'zq Deep', 'zq in lent.pdf')] == [('boss', 'viewer'), ('boss', 'editor'), ('boss', 'editor')], '...from whom, and what she may do with it')
# (every other way to it: not a name of the owner's folders above what's shared, in any of them)
inside_ = hers['zq in lent.pdf']['id']; shown_ = {k: ann.get(f'/api/dbcat/store/{i}').json() for k, i in (('lent', lent['id']), ('deep', deep['id']), ('file', inside_))}
check([[x['name'] for x in shown_[k]['path']] for k in ('lent', 'deep', 'file')] == [[], ['zq Lent'], ['zq Lent', 'zq Deep']] and 'nodes' in shown_['lent'], f'opened by one it is shared with: its path from what is shared down ({shown_["file"]["path"]})')
check([x['name'] for x in boss.get(f'/api/dbcat/store/{inside_}').json()['path']] == ['files', 'Owner only folder', 'zq Lent', 'zq Deep'], '...by its owner: all of it')
check(ann.get(f"/api/dbcat/store/{secretly['id']}").status_code == 404 and ann.get('/api/dbcat/store', params={'folder': secretly['id']}).status_code == 404, '...the folder above: as if not there')
ann.put(f'/api/dbcat/store/{inside_}/star'); ann.post(f'/api/dbcat/store/{inside_}/url', json={})
ways = {w: ann.get(f'/api/dbcat/store{w}').text for w in ('/shared', '/changes', '/starred', '/recent', '/trash', '/spaces', f"?folder={lent['id']}", f'/{inside_}', f'/{inside_}/uses', f'/{inside_}/by-hand', f'/{inside_}/versions', f'/{inside_}/shares', f'/{inside_}/links')}
ways |= {'renamed': ann.patch(f'/api/dbcat/store/{inside_}', json={'name': 'zq in lent.pdf'}).text, 'made': ann.post('/api/dbcat/store/folders', json={'name': 'zq Hers', 'parent': deep['id']}).text,
         'copied': ann.post(f'/api/dbcat/store/{inside_}/copy', json={}).text, 'mail': ann.get('/api/dbcat/mail').text}
check('zq in lent.pdf' in ways['/starred'] and 'zq in lent.pdf' in ways['/recent'] and 'zq Lent' in ways['/shared'] and 'zq Lent' in ways['mail'] and not [w for w, t in ways.items() if 'Owner only' in t], f'...nor in her lists, feed, mail, or what a change gives back ({[w for w, t in ways.items() if "Owner only" in t]})')
token_ = boss.post(f"/api/dbcat/store/{lent['id']}/links", json={}).json()['token']; by_link = [anon.get(f'/api/core/links/{token_}{x}') for x in ('', f"?path={deep['id']}", '/about')]
check([r.status_code for r in by_link] == [200] * 3 and 'zq Lent' in by_link[0].text and not any('Owner only' in r.text or 'path' in r.json() or 'parent' in r.json() for r in by_link) and anon.get(f'/api/core/links/{token_}', params={'path': secretly['id']}).status_code == 404, '...nor by a link: from its own folder down')
boss.delete(f"/api/dbcat/store/{secretly['id']}"); gone_ = ann.get(f'/api/dbcat/store/{inside_}').json(); check(gone_['in_trash'] and 'Owner only' not in str(gone_), '...nor once the folder above is in the trash'); boss.post(f"/api/dbcat/store/{secretly['id']}/restore")
for n_ in ann.get('/api/dbcat/store').json()['nodes'] + [n for n in boss.get(f"/api/dbcat/store/{deep['id']}").json()['nodes'] if n['name'] == 'zq Hers']:
    if n_['name'].startswith('zq'): (boss if n_['owner'] == 1 else ann).delete(f"/api/dbcat/store/{n_['id']}")
boss.delete(f"/api/dbcat/store/{deep['id']}"); check(sorted(got_(ann, 'zq')) == ['zq Lent'] and 'zq in lent.pdf' not in got_(boss, 'zq'), "in its owner's trash: gone, and what was in it, for both")
boss.post(f"/api/dbcat/store/{deep['id']}/restore")
boss.delete(f"/api/dbcat/store/{secretly['id']}"); check(got_(ann, 'zq') == {}, '...a folder above the share in the trash: the same'); boss.post(f"/api/dbcat/store/{secretly['id']}/restore")
check(len(got_(ann, 'zq')) == 3, '...restored: found again')
boss.delete(f"/api/dbcat/store/{lent['id']}/shares/ann"); check(sorted(got_(ann, 'zq')) == ['zq Deep', 'zq in lent.pdf'], 'one share taken back: only what the other gives')
boss.delete(f"/api/dbcat/store/{deep['id']}/shares/ann"); check(got_(ann, 'zq') == {}, '...both: nothing, at once')
some, most = look(boss, 'zq', limit=2).json(), look(boss, 'zq').json()
check(len(some['nodes']) == 2 and some['more'] is True and most['more'] is False and look(boss, 'zq', limit=len(most['nodes'])).json()['more'] is False, 'more than it gives: said, and only then')
check(look(boss, '').json() == {'nodes': [], 'more': False} and look(boss, '%').json()['nodes'] == [] and look(boss, 'z_').json()['nodes'] == [], "nothing typed: nothing; % and _ are themselves")
check([look(boss, 'zq', app=a).status_code for a in ('bibcat', 'tabcat', 'shelf')] == [403] * 3 and 'zq beside.pdf' not in boss.get('/api/bibcat/store/find', params={'q': 'zq'}).text and anon.get('/api/dbcat/store/find', params={'q': 'zq', 'everywhere': 1}).status_code == 401,
      'another app: refused, its own find as ever; not signed in: refused')
st_ = app.state.core.store
big = mk('zq big'); now__ = time.time()
with st_.db.lock:
    for k in range(20000):
        st_.db.run("insert into store_objects (id, account, size, type, sha256, locked, blocks, at) values (?, 1, 1, 'application/pdf', ?, 0, '[]', ?)", f'zqobj{k}', f'zq{k}', now__)
        st_.db.run("insert into store_nodes (id, account, space, parent, kind, name, object, made, changed) values (?, 1, 'files', ?, 'file', ?, ?, ?, ?)", f'zqbig{k}', big['id'], f'heap {k}.pdf', f'zqobj{k}', now__, now__)
times = []
for q in ('heap', 'heap 19999', 'nowhere'):
    t = time.time(); r = look(boss, q).json(); times.append(round((time.time() - t) * 1000))
check(r['nodes'] == [] and max(times) < 1500, f'20,000 files more: {times} ms for many found, one, none')

# ---------- the database's own backup, with the store's tables ----------
b = boss.get('/api/core/admin/backup')
check(b.status_code == 200 and b.content[:15] == b'SQLite format 3', 'the database backup still made')

# (an upload that joins the same content in My files; the rest of it in test_store.py)
once = put(boss, 'dbcat', b'kept once', 'once.txt').json()
again = [put(boss, 'dbcat', b'kept once', 'again.txt', join=j).json() for j in (True, False, 'yes')]
check(again[0].get('joined') is True and again[0]['id'] == once['id'] and all('joined' not in x and x['id'] != once['id'] for x in again[1:]),
      'join: true, the file there is the answer; anything else, a new one')

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
