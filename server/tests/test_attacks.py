"""What the security review before 1.6.0 found, tried again as it was found (2026-12-17; the fixes: served.py, private.py, storage/store.py,
core.py, auth.py): a file that runs as a page, another's file got by its hash, an owner's file locked by an editor, quotas passed, requests
that take the memory, passwords guessed, addresses kept after a share is taken back, the first account made by a website.

A real server (port 8872) and, where there's one, a real browser.

Run: uv run python tests/test_attacks.py"""
import concurrent.futures as cf
import gzip
import hashlib
import json
import os
import pathlib
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile
import time

import httpx

failed = []
PORT = 8872
SRV = f'http://127.0.0.1:{PORT}'
ROOT = pathlib.Path(tempfile.mkdtemp())
DATA = ROOT / 'data'


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


CODE = f"""
import sys; sys.path.insert(0, 'tests')
from plugins import tabcat_like, bibcat_like
from corecat import App, cli, core, plugin
core.BODY_IDLE = 3
plugin.discover = lambda: [tabcat_like.app, bibcat_like.app, App(name='dbcat', version='1', drive=True), App(name='shelf', version='1')]
cli.main(['run', '--data-dir', {str(DATA)!r}, '--port', '{PORT}'])
"""
ENV = {**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1'}

# (a data folder an earlier version left readable by all)
DATA.mkdir(mode=0o755)
os.umask(0o022)
(DATA / 'config.toml').write_text('')
(DATA / 'backups').mkdir()
(DATA / 'backups' / 'backup-20260101-000000-auto.db.gz').write_bytes(b'x')


def start():
    p = subprocess.Popen([sys.executable, '-c', CODE], env=ENV, stdout=open(ROOT / 'log', 'a'), stderr=subprocess.STDOUT)
    for _ in range(100):
        try:
            if httpx.get(f'{SRV}/api/core/server').status_code == 200:
                return p
        except httpx.HTTPError:
            time.sleep(.1)
    raise SystemExit('no server: ' + (ROOT / 'log').read_text()[-2000:])


def memory(p) -> int:
    return int(next(x for x in pathlib.Path(f'/proc/{p.pid}/status').read_text().splitlines() if x.startswith('VmHWM')).split()[1]) // 1024


asked = [0]


def spread(request):
    """(so many calls a minute an address: this test's come from more than one)"""
    asked[0] += 1
    request.headers.setdefault('X-Forwarded-For', f'192.0.2.{1 + asked[0] // 150}')


def client(name=None, pw='correct horse', **kw):
    c = httpx.Client(base_url=SRV, timeout=60, **kw) if kw else httpx.Client(base_url=SRV, timeout=60, event_hooks={'request': [spread]})
    if name:
        r = c.post('/api/core/login', json={'username': name, 'password': pw})
        assert r.status_code == 200, r.text
    return c


def blocks_of(data, size=1024 * 1024):
    parts = [data[i:i + size] for i in range(0, len(data), size)] or [b'']
    return [[hashlib.sha256(p).hexdigest(), len(p)] for p in parts], parts


def begin(c, data, app='dbcat', name='f', **kw):
    bl, _ = blocks_of(data)
    return c.post(f'/api/{app}/store/uploads', json={'name': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'blocks': bl, **kw})


def send(c, up, data, app='dbcat'):
    r = None
    for (h, _), p in zip(*blocks_of(data)):
        if h in up['missing']:
            r = c.put(f"/api/{app}/store/uploads/{up['upload']}/blocks/{h}", content=p)
            if r.status_code != 200:
                return r
    return r


def put(c, data, app='dbcat', name='f', **kw):
    up = begin(c, data, app, name, **kw).json()
    r = send(c, up, data, app)
    return r if r is not None and r.status_code != 200 else c.post(f"/api/{app}/store/uploads/{up['upload']}/done", json={})


def address(c, node, **kw):
    return c.post(f'/api/dbcat/store/{node}/url', json=kw).json()['path']


server = start()
try:
    # ---------- 6. the first account ----------
    evil = {'Host': f'evil.example:{PORT}', 'Origin': f'http://evil.example:{PORT}', 'Sec-Fetch-Site': 'same-origin'}
    first = {'username': 'boss', 'password': 'correct horse'}
    check(httpx.post(f'{SRV}/api/core/setup', json=first, headers=evil).status_code == 403, 'the first account, from a website whose name points here: refused')
    page = httpx.get(f'{SRV}/setup', headers={'Host': 'evil.example'})
    check('setupProxyText' in page.text and 'id="form"' not in page.text, 'its page there: to open it at localhost (no port known: none said)')
    page = httpx.get(f'{SRV}/setup', headers={'Host': 'evil.example:9999'})
    check('http://localhost:9999' in page.text, '...with the port it was asked by, which in a container is not the one it listens on')
    check(all(httpx.get(f'{SRV}/setup', headers={'Host': h}).text.count('data-local') == 0 for h in (f'localhost:{PORT}', f'127.0.0.1:{PORT}', f'[::1]:{PORT}', f'hub.localhost:{PORT}', 'desk', 'desk.local')),
          'at localhost, an address in numbers, a name of the local network: the page to make it')
    check(httpx.post(f'{SRV}/api/core/setup', json=first).status_code == 200, 'and made there')
    boss = client('boss')
    for n in ('ann', 'cal', 'ben', 'mal'):
        boss.post('/api/core/admin/users', json={'username': n, 'password': 'correct horse'})
    ids = {u['username']: u['id'] for u in boss.get('/api/core/admin/users').json()['users']}
    ann, cal, ben, mal = (client(n) for n in ('ann', 'cal', 'ben', 'mal'))
    anon = client()
    one_place = client(headers={'X-Forwarded-For': '198.18.0.1'})

    # ---------- 1. a file that runs as a page ----------
    script = b'<script>document.title="RAN"; fetch("/api/core/admin/users/%d", {method: "PATCH", headers: {"Content-Type": "application/json"}, body: "{\\"admin\\": true}"})</script>' % ids['mal']
    xhtml = b'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title>' + script.replace(b'"RAN"', b"'RAN'") + b'</head><body/></html>'
    svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="red"/>' + script + b'</svg>'
    types = {'Text/HTML': script, ' text/html': script, 'text/html;x=1': script, 'x/y, text/html': script, 'text/html,x/y': script, 'IMAGE/SVG+XML': svg, 'image/svg+xml': svg, 'text/xml': xhtml,
             'application/rss+xml': xhtml, 'application/vnd.x+xml': xhtml, 'application/xhtml+xml': xhtml, 'application/mathml+xml': xhtml, 'text/xsl': xhtml, 'multipart/x-mixed-replace; boundary=x': b'--x\r\nContent-Type: text/html\r\n\r\n' + script + b'\r\n--x--',
             'multipart/related': script, 'message/rfc822': script, 'text/html\tx': script, 'application/pdf, text/html': script, 'text/plain': script, 'text/markdown': script, 'image/png': script, 'application/pdf': script, '': script}
    open_, wrong, safe = [], [], True
    for i, (t, data) in enumerate(types.items()):
        data += b'\n' * (i + 1)
        n = put(mal, data, name=f'f{i}.html', type=t).json()
        tok = mal.post(f"/api/dbcat/store/{n['id']}/links", json={}).json()['token']
        for at in (address(mal, n['id']), f'/api/core/links/{tok}/content', f"/api/dbcat/store/{n['id']}/content"):
            for how in ({}, {'headers': {'Range': 'bytes=0-9'}}):
                r = mal.get(at, **how)
                h = r.headers
                if h['content-type'].split(';')[0] not in ('application/octet-stream', 'image/svg+xml', 'text/plain', 'image/png', 'application/pdf') \
                        or (h['content-disposition'].startswith('inline') and t not in ('text/plain', 'text/markdown', 'image/png', 'application/pdf')):
                    wrong.append((t, h['content-type'], h['content-disposition']))
                safe &= h['x-content-type-options'] == 'nosniff' and "default-src 'none'" in h['content-security-policy'] and \
                    ('sandbox' in h['content-security-policy'] or h['content-type'] == 'application/pdf') and h['cross-origin-resource-policy'] == ('same-origin' if '/store/' in at else 'cross-origin')
            hd = mal.head(at)
            safe &= hd.status_code == 200 and 'sandbox' in hd.headers['content-security-policy'] or hd.headers.get('content-type') == 'application/pdf' or '/store/' in at
        open_.append((t, address(mal, n['id']), tok))
    check(not wrong, f'{len(types)} types, by each way out, whole and a range: only as a picture, a PDF, a text or bytes, and only those shown {wrong[:3]}')
    check(safe, 'each with what keeps it from running: nosniff, a sandbox, nothing it may load')
    db = sqlite3.connect(DATA / 'corecat.db', timeout=10)
    db.execute("update store_objects set type = 'Text/html' where id = (select object from store_nodes where name = 'f0.html')")  # (kept by an earlier build, as it was sent)
    db.commit()
    db.close()
    chrome = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        sync_playwright = None
    if sync_playwright and chrome.exists():
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=str(chrome), args=['--headless=new'])
            ctx = b.new_context()
            ctx.add_cookies([{'name': k, 'value': v, 'url': SRV} for k, v in boss.cookies.items()])
            ran = []
            for t, at, tok in open_:
                for u in (at, f'/api/core/links/{tok}/content'):
                    pg = ctx.new_page()
                    try:
                        pg.goto(SRV + u, timeout=5000)
                    except Exception:
                        pass  # (a download)
                    pg.wait_for_timeout(150)
                    if pg.title() == 'RAN':
                        ran.append(t)
                    pg.close()
            check(not ran, f"opened by an admin signed in, in Chromium: none runs {ran}")
            # (17: names that are HTML, on the pages that say them)
            named = ann.put('/api/core/me/name', json={'name': '<img src=x onerror=a()>'}).status_code
            put(ann, b'n', name='<img src=x onerror=document.title="RAN">.txt')
            fo = ann.post('/api/dbcat/store/folders', json={'name': '<img src=x onerror=document.title="RAN">'}).json()
            put(ann, b'n2', name='<script>document.title="RAN"<script>', parent=fo['id'])
            tok = ann.post(f"/api/dbcat/store/{fo['id']}/links", json={}).json()['token']
            seen = []
            for u in ('/admin', f'/link#{tok}'):
                pg = ctx.new_page()
                pg.goto(SRV + u)
                pg.wait_for_timeout(1200)
                seen.append((u[:6], pg.title() == 'RAN', pg.locator('img[src="x"]').count(), '<img src=x' in pg.inner_text('body')))
                pg.close()
            check(all(not r and not n for _, r, n, _ in seen) and seen[1][3], f'names that are HTML, on the admin page and a link\'s: only words {named, seen}')
            b.close()
    else:
        print('(no browser here: the headers only)')
    check(not boss.get('/api/core/admin/users').json()['users'][[u['username'] for u in boss.get('/api/core/admin/users').json()['users']].index('mal')]['admin'], 'and no one was made an admin')
    for back in ('javascript:alert(1)//hubcat.ghyeok.com', 'javascript://hubcat.ghyeok.com/%0aalert(1)', 'https://hubcat.ghyeok.com@evil.example/', 'https://hubcat.ghyeok.com\\@evil.example/', 'data:text/html,x'):
        r = boss.get('/connect', params={'return': back, 'state': 's', 'challenge': 'a' * 43})
        if r.status_code != 400:
            check(False, f'connecting for {back}: {r.status_code}')

    # ---------- 11. another's file by its hash ----------
    diary = b'dear diary: ' + os.urandom(16)
    private = put(ann, diary, name='diary.txt').json()
    shared = ann.post('/api/dbcat/store/folders', json={'name': 'Shared'}).json()
    ann.put(f"/api/dbcat/store/{shared['id']}/shares/cal", json={'role': 'editor'})
    up = begin(cal, diary, parent=shared['id'], name='x').json()
    check(up['missing'] == [hashlib.sha256(diary).hexdigest()], "an editor naming a block the owner has: asked for it, not told it's there")
    up2 = begin(cal, b'nobody has this', parent=shared['id'], name='x').json()
    check(len(up2['missing']) == 1 and cal.post(f"/api/dbcat/store/uploads/{up['upload']}/done", json={}).status_code == 409, 'and no file made of it without its bytes')
    r = cal.get(f"/api/dbcat/store/uploads/{up['upload']}").json()
    check(r['missing'] == up['missing'], 'nor said so later')
    ok = send(cal, up, diary).status_code == 200 and cal.post(f"/api/dbcat/store/uploads/{up['upload']}/done", json={}).status_code == 200
    check(ok, 'with its bytes: taken')
    u = begin(ann, diary, app='shelf', name='y').json()
    check(len(u['missing']) == 1, "an app naming a block of a file it can't read: the same")
    put(ann, b'shown to cal', name='both.txt', parent=shared['id'])
    check(begin(cal, b'shown to cal', parent=shared['id'], name='z').json()['missing'] == [], 'what the editor can read there already: not sent again')

    # ---------- 12. an editor and the owner's file ----------
    doc = put(ann, b'first words', name='doc.txt', parent=shared['id']).json()
    check(begin(cal, b'sealed', replace=doc['id'], locked=True).status_code == 403 and begin(cal, b'sealed', parent=shared['id'], locked=True, name='new').status_code == 403,
          "locked by an editor, over the owner's file or a new one: refused")
    check(cal.patch(f"/api/dbcat/store/{doc['id']}", json={'name': 'sealedname', 'name_locked': True}).status_code == 403, 'its name locked: refused')
    put(cal, b'second words', replace=doc['id'])
    vs = ann.get(f"/api/dbcat/store/{doc['id']}/versions").json()['versions']
    check(len(vs) == 1 and ann.get(f"/api/dbcat/store/{doc['id']}/content", params={'version': vs[0]['object']}).content == b'first words', "an editor's new version: the one before is kept")

    # ---------- 16. moved by an editor ----------
    other = ann.post('/api/dbcat/store/folders', json={'name': 'ForBen', 'parent': shared['id']}).json()
    ann.put(f"/api/dbcat/store/{other['id']}/shares/ben", json={'role': 'viewer'})
    plain = ann.post('/api/dbcat/store/folders', json={'name': 'Plain', 'parent': shared['id']}).json()
    two = ann.post('/api/dbcat/store/folders', json={'name': 'Two'}).json()
    ann.put(f"/api/dbcat/store/{two['id']}/shares/cal", json={'role': 'editor'})
    mv = lambda n, to: cal.patch(f'/api/dbcat/store/{n}', json={'parent': to}).status_code
    check(mv(doc['id'], plain['id']) == 200, 'moved about within what they edit')
    check(mv(doc['id'], other['id']) == 403, 'not to where someone else it is shared with would see it')
    check(mv(doc['id'], two['id']) == 403 and mv(shared['id'], two['id']) == 403, 'nor out of it, nor the shared folder itself under another')

    # ---------- 15. an address after its share or link is taken back ----------
    at_cal = address(cal, doc['id'])
    tok = ann.post(f"/api/dbcat/store/{doc['id']}/links", json={}).json()
    at_link = anon.post(f"/api/core/links/{tok['token']}/url", json={}).json()['path']
    at_ann = address(ann, doc['id'])
    check([anon.get(x).status_code for x in (at_cal, at_link, at_ann)] == [200] * 3, 'addresses handed out: each opens')
    ann.delete(f"/api/dbcat/store/{shared['id']}/shares/cal")
    ann.delete(f"/api/dbcat/store/links/{tok['id']}")
    check([anon.get(x).status_code for x in (at_cal, at_link, at_ann)] == [404, 404, 200], 'the share and the link taken back: theirs end at once, the owner\'s opens')

    # ---------- 13, 16. links ----------
    ltok = ann.post(f"/api/dbcat/store/{doc['id']}/links", json={'password': 'abcd'}).json()['token']
    tries = [one_place.get(f'/api/core/links/{ltok}', headers={'X-Link-Password': f'no{i}'}).status_code for i in range(60)]
    check(tries.count(401) == 10 and tries[-1] == 429, f"60 wrong passwords for a link: {tries.count(401)} looked at, then told to wait")
    far = [httpx.get(f'{SRV}/api/core/links/{ltok}', headers={'X-Link-Password': 'abcd', 'X-Forwarded-For': '203.0.113.9'}).status_code]
    check(far == [200], 'someone else with the right one: in')
    many = [httpx.get(f'{SRV}/api/core/links/{ltok}', headers={'X-Link-Password': f'x{i}', 'X-Forwarded-For': f'203.0.113.{100 + i % 100}'}).status_code for i in range(80)]
    check(25 >= many.count(401) >= 10 and many.count(429) >= 50, f'guessed at from a hundred addresses: {many.count(401)} looked at of 80, then one at a time')
    check(httpx.get(f'{SRV}/api/core/links/{ltok}', headers={'X-Link-Password': 'abcd', 'X-Forwarded-For': '203.0.113.9'}).status_code == 200, 'who had it right before: in all the same')
    boss.patch(f"/api/core/admin/users/{ids['ann']}", json={'disabled': True})
    check(httpx.get(f'{SRV}/api/core/links/{ltok}', headers={'X-Link-Password': 'abcd', 'X-Forwarded-For': '203.0.113.9'}).status_code == 404 and anon.get(at_ann).status_code == 404, 'its account suspended: the link, and its addresses, open nothing')
    boss.patch(f"/api/core/admin/users/{ids['ann']}", json={'disabled': False})
    ann = client('ann')  # (its sign-ins ended with it)

    # ---------- 2, 4, 14. quotas, sizes, blocks ----------
    MB = 1024 * 1024
    boss.put(f"/api/core/admin/users/{ids['ben']}/quota", json={'quota': 3 * MB})
    files = [os.urandom(2 * MB) for _ in range(6)]
    ups = [begin(ben, f, name=f'q{i}') for i, f in enumerate(files)]
    check([u.status_code for u in ups] == [200] + [507] * 5, f'six uploads of 2 MB begun with room for one: {[u.status_code for u in ups]}')
    # (begun by an earlier count: their blocks asked again as they come)
    boss.put(f"/api/core/admin/users/{ids['ben']}/quota", json={'quota': 100 * MB})
    ups = [begin(ben, f, name=f'q{i}').json() for i, f in enumerate(files)]
    boss.put(f"/api/core/admin/users/{ids['ben']}/quota", json={'quota': 3 * MB})
    with cf.ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda x: send(ben, *x), zip(ups, files)))
    used = ben.get('/api/dbcat/store/usage').json()['used']
    check(used == 3 * MB, f'their blocks sent all at once: {used / MB:.0f} MB kept of the 3 allowed')
    big = hashlib.sha256(b'z').hexdigest()
    r = mal.post('/api/dbcat/store/uploads', json={'name': 'huge', 'size': 249_000 * 8 * MB, 'sha256': '0' * 64, 'blocks': [[big, 8 * MB]] * 249_000})
    check(r.status_code in (413, 507), f'one block said 249,000 times over, two terabytes: refused as it begins ({r.status_code})')
    r = mal.post('/api/dbcat/store/uploads', json={'name': 'many', 'size': 0, 'blocks': [[big, 0]] * 400_000})
    check(r.status_code == 413, f'400,000 empty blocks: refused, not a fault ({r.status_code})')
    one = b'\1' * MB
    up = mal.post('/api/dbcat/store/uploads', json={'name': 'lie', 'size': MB, 'sha256': '0' * 64, 'blocks': blocks_of(one)[0]}).json()
    send(mal, up, one)
    done = [mal.post(f"/api/dbcat/store/uploads/{up['upload']}/done", json={}).status_code for _ in range(2)]
    check(done == [400, 404], f'not what its hash says: refused, and the upload ended ({done})')
    codes = [mal.post('/api/dbcat/store/uploads', json={'name': 'n', 'size': 1, 'blocks': [[hashlib.sha256(str(i).encode()).hexdigest(), 1]]}, headers={'X-Forwarded-For': f'198.51.100.{i % 200}'}).status_code for i in range(310)]
    check(codes.count(200) in range(290, 301) and codes[-1] == 429, f"uploads begun and left: {codes.count(200)}, then no more")
    same = os.urandom(MB)
    up = begin(cal, same, name='twice').json()
    send(cal, up, same)
    with cf.ThreadPoolExecutor(4) as pool:
        codes = sorted(pool.map(lambda _: cal.post(f"/api/dbcat/store/uploads/{up['upload']}/done", json={}).status_code, range(4)))
    check(codes == [200, 404, 404, 404], f'finished four times at once: one file ({codes})')

    # ---------- 3. memory ----------
    was = memory(server)
    J = {'Content-Type': 'application/json', 'Content-Encoding': 'gzip'}
    for name, what in (('lists', b'[],'), ('objects', b'{},'), ('small objects', b'{"a":1},'), ('texts', b'"ab",')):
        raw = b'{"ops":[' + what * (31 * MB // len(what)) + b'{}]}'
        codes = [mal.post('/api/tabcat/sync/ops', content=gzip.compress(raw), headers=J).status_code,
                 mal.put('/api/tabcat/sync/snapshot', content=gzip.compress(raw), headers=J).status_code,
                 mal.put('/api/tabcat/sync/snapshot', content=raw, headers={'Content-Type': 'application/json'}).status_code]
        check(codes == [413] * 3, f'31 MB of {name}, a few KB gzipped: refused ({codes})')
    grew = memory(server) - was
    check(grew < 300 and memory(server) < 700, f'the server: {memory(server)} MB at its most, {grew} more for these')
    refs = [{'kind': 'item', 'id': f'{i:032x}', 'value': {'id': f'{i:032x}', 'type': 'article', 'title': f'A study, of things, number {i}', 'authors': [{'given': 'A', 'family': f'B{j}'} for j in range(6)],
            'abstract': 'We show, in this paper, that it holds. ' * 40, 'year': 2020, 'collections': ['a', 'b'], 'files': [], 'tags': ['x', 'y']}} for i in range(10_000)]
    snap = {'seq': 0, 'first': True, 'body': {'items': [r['value'] for r in refs]}}
    r = cal.put('/api/tabcat/sync/snapshot', json=snap)
    check(r.status_code == 200, f'a real library of 10,000 references, {len(json.dumps(snap)) // MB} MB: taken ({r.status_code})')
    r = cal.post('/api/tabcat/sync/ops', content=gzip.compress(json.dumps({'device': 'd', 'ops': [{'id': str(i), 'body': x} for i, x in enumerate(refs[:500])]}).encode()), headers=J)
    check(r.status_code == 200 and len(r.json()['acked']) == 500, f'and 500 of them changed at once ({r.status_code})')

    # ---------- 8. an account's password ----------
    codes = [httpx.post(f'{SRV}/api/core/login', json={'username': 'cal', 'password': f'no{i}'}, headers={'X-Forwarded-For': f'203.0.113.{i}'}).status_code for i in range(40)]
    check(codes.count(401) <= 22 and codes[-1] == 429, f"a password guessed at from forty addresses: {codes.count(401)} looked at, then one at a time")
    check(httpx.post(f'{SRV}/api/core/login', json={'username': 'cal', 'password': 'correct horse'}, headers={'X-Forwarded-For': '192.0.2.1'}).status_code == 200, 'from where the account signed in before: in all the same')

    codes = [httpx.post(f'{SRV}/api/core/login', json={'username': ''.join(c.upper() if i >> k & 1 else c for k, c in enumerate('ben')), 'password': 'no'}, headers={'X-Forwarded-For': f'203.0.113.{i}'}).status_code for i in range(8) for _ in range(5)]
    check(codes.count(401) <= 22 and codes[-1] == 429, f'the same, its name spelt eight ways: counted as one ({codes.count(401)} looked at of 40)')

    # ---------- a body left unfinished: nobody else's turn ----------
    import socket
    tok = cal.cookies.get('corecat_session')
    held = []
    for _ in range(2):
        x = socket.create_connection(('127.0.0.1', PORT))
        x.sendall(f'POST /api/tabcat/sync/ops HTTP/1.1\r\nHost: 127.0.0.1\r\nCookie: corecat_session={tok}\r\nContent-Type: application/json\r\nContent-Length: 3000000\r\n\r\n'.encode() + b' ' * 1_500_000)
        held.append(x)
    time.sleep(.5)
    t = time.time()
    r = httpx.post(f'{SRV}/api/tabcat/sync/ops', json={'ops': [{'id': 'b1', 'body': 'x' * 2_000_000}]}, cookies=dict(ben.cookies), timeout=20)
    check(r.status_code == 200 and time.time() - t < 2, f"another account's, from the same address: at once ({time.time() - t:.1f} s)")
    held[0].settimeout(10)
    check(b' 408 ' in held[0].recv(200), 'and those are given up on after a while (408)')
    for x in held:
        x.close()

    # ---------- what's synced, read back ----------
    texts = [json.dumps({'ops': [{'id': f'big{k}', 'body': ['ab'] * 2_000_000}]}) for k in range(8)]  # (10 MB each, two million short texts)
    for x in texts:
        assert mal.post('/api/tabcat/sync/ops', content=x, headers={'Content-Type': 'application/json'}).status_code == 200
    was = memory(server)
    with cf.ThreadPoolExecutor(5) as pool:
        got = list(pool.map(lambda path: mal.get(path), ['/api/tabcat/sync/state'] * 4 + ['/api/tabcat/sync/ops?after=0']))
    check(memory(server) - was < 250, f'eight changes of 10 MB, read back five times at once: the server grew by {memory(server) - was} MB, {memory(server)} at its most')
    st, since = got[0].json(), got[4].json()
    check(st['snapshot'] is None and [o['id'] for o in st['ops']] == [f'big{k}' for k in range(8)] and st['ops'][7]['body'] == ['ab'] * 2_000_000 and st['head'] == 8, 'all there, as they were sent')
    check(0 < len(since['ops']) < 8 and since['more'] is True, f"asked since a number: a part of them, and that there's more ({len(since['ops'])})")
    r = mal.post('/api/tabcat/sync/saved', json={'why': 'test'})
    one = mal.get(f"/api/tabcat/sync/saved/{r.json()['id']}").json()
    check(r.status_code == 200 and one['why'] == 'test' and len(one['ops']) == 8 and one['snapshot'] is None, 'a saved copy of it: the same')

    # ---------- 5. others on this computer ----------
    put(ann, b'a file', name='kept')
    boss.post('/api/core/admin/backups')
    loose = [str(p.relative_to(DATA)) for p in (DATA, *DATA.rglob('*')) if stat.S_IMODE(p.lstat().st_mode) & 0o077 and not p.name.startswith('backup-20260101')]
    check(not loose and stat.S_IMODE(DATA.stat().st_mode) == 0o700, f"the data folder, readable by all before: this user's only now {loose[:4]}")
finally:
    server.terminate()
    server.wait(20)

# ---------- 5. what's the server's, and what isn't ----------
from corecat import config as C, private  # noqa: E402
from corecat.storage import thumbs  # noqa: E402
mode = lambda p: stat.S_IMODE(p.stat().st_mode)
disk, moved, kept = ROOT / 'disk', ROOT / 'moved', ROOT / 'kept'
for p in (disk / '7' / 'ab', disk / '2025' / 'spring', disk / 'photos', moved / 'bibcat' / 'files' / '7', moved / 'pdfcat' / '7', moved / 'backups', moved / 'shelf' / 'mine', kept / '7' / 'cd', kept / '2024' / 'x', kept / 'backups'):
    p.mkdir(parents=True)
(moved / 'backups' / 'notes.txt').write_text('')  # (someone's, not the server's)
(moved / 'other.db').write_text('')
cfg = C.load(ROOT / 'other')
cfg.store, cfg.database = str(disk), str(moved / 'other.db')
cfg.data_dir.mkdir(mode=0o755)
(cfg.data_dir / 'config.toml').write_text('')
private.narrow(cfg, ['bibcat', 'pdfcat', 'shelf'], str(kept), [7])
check([mode(p) for p in (disk / '7', moved / 'bibcat', moved / 'pdfcat', moved / 'other.db', kept / '7', cfg.data_dir, cfg.data_dir / 'config.toml')] == [0o700] * 3 + [0o600, 0o700, 0o700, 0o600],
      "what the server made, wherever it is (a moved database and store, the apps' folders beside it, the backup): its user's only")
check([mode(p) for p in (disk, disk / '2025', disk / 'photos', moved, moved / 'backups', moved / 'shelf', kept, kept / '2024', kept / 'backups')] == [0o755] * 9, "what isn't its own (the folders chosen, years, someone's backups): as it was")
(cfg.data_dir).chmod(0o750)
private.narrow(cfg, ['bibcat'], str(kept), [7])
check(mode(cfg.data_dir) == 0o750, 'access given since, on purpose: left')

# ---------- 9. thumbnails ----------
class Two:  # (two servers on one computer)
    def __init__(self, name): self.thumbs = ROOT / name / 'store' / 'thumbs'
a, b_ = Two('a'), Two('b')
for x in (a, b_):
    (thumbs.making(x) / 'left').mkdir(parents=True)
thumbs.tidy(a)
check(not thumbs.making(a).exists() and (thumbs.making(b_) / 'left').exists(), "what a stopped server left of a picture: gone, another server's untouched")
from PIL import Image  # noqa: E402
Image.new('1', (9000, 9000)).save(ROOT / 'big.png')
Image.new('1', (7000, 7000)).save(ROOT / 'ok.png')
check(thumbs._run('image', ROOT / 'big.png', ROOT / 'o.webp') is False and thumbs._run('image', ROOT / 'ok.png', ROOT / 'o2.webp') is True, 'a picture of 81 megapixels: not read; one of 49: read')

# ---------- 7. the own site's redirect ----------
from corecat import site as S  # noqa: E402
web = ROOT / 'web'
(web / 'docs').mkdir(parents=True)
(web / 'index.html').write_text('x')
(web / 'docs' / 'index.html').write_text('x')
to = [S.serve(web, p, '', {}).headers.get('location') for p in ('//evil.example/..', '/\\evil.example/..', '//docs', '/docs', '/docs/../docs')]
check(all(x is None or (x.startswith('/') and x[1:2] not in ('/', '\\')) for x in to) and to[3] == '/docs/', f'asked with two slashes: never sent on to another site ({to})')

shutil.rmtree(ROOT, ignore_errors=True)
print('all passed' if not failed else f'{len(failed)} failed: ' + '; '.join(failed))
sys.exit(1 if failed else 0)
