"""@corecat/client/files in Chromium, against a corecat server, through the hub: a file cut and sent in blocks (with progress), an
upload cut off and begun again (only the rest sent), a signed address read straight from the server by a page of another origin
(CORS, ranges), and a file over 5 GB (offsets past 4 GB: one piece repeated, so the cut finds the same blocks and few are sent).
Run from corecat/: npm run test:client (builds client/test, then the e2e tests)."""
import json, os, pathlib, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
CORECAT = HERE.parents[1]
STATIC, SERVER = 8778, 8779
SITE = 'csw.localhost'
HUB = f'http://hub.{SITE}:{STATIC}'
SRV = f'http://127.0.0.1:{SERVER}'
APP = f'http://bibcat.{SITE}:{STATIC}/files/'
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


def until(fn, wait=10.0, every=.2):
    end = time.time() + wait
    while time.time() < end:
        try:
            got = fn()
            if got:
                return got
        except Exception:
            pass
        time.sleep(every)
    return fn()


DATA = tempfile.mkdtemp()
SERVE = f"""
import sys; sys.path.insert(0, 'tests')
from plugins import tabcat_like, bibcat_like
from corecat import App, config as C
from corecat.server import create_app
import os, uvicorn
bibcat_like.app.picks = 'PICKS' in os.environ
uvicorn.run(create_app(C.load({DATA!r}, port={SERVER}, hub_origins='{HUB}'), apps=[tabcat_like.app, bibcat_like.app, App(name='dbcat', version='1', drive=True)]), port={SERVER}, log_level='warning')
"""


def start_server(**env):
    p = subprocess.Popen(['uv', 'run', 'python', '-c', SERVE], cwd=CORECAT / 'server', env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1', **env})
    until(lambda: urllib.request.urlopen(f'{SRV}/api/core/server').status == 200, 30)
    return p


def launch(p):
    probe = p.chromium.launch(executable_path=str(CHROME))
    page = probe.new_page(); page.goto('chrome://version')
    flag = next(a for a in page.locator('#command_line').text_content().split() if a.startswith('--disable-features='))
    probe.close()
    kept = [f for f in flag.split('=', 1)[1].split(',') if f != 'ThirdPartyStoragePartitioning']
    return p.chromium.launch(executable_path=str(CHROME), ignore_default_args=[flag], args=['--disable-features=' + ','.join(kept)])


def open_app(ctx):
    page = ctx.new_page()
    page.on('pageerror', lambda e: print(f'  [page error] {e}', flush=True))
    page.goto(APP); page.wait_for_function('!!window.f')
    page.evaluate('f.ready()')
    return page


def connect(page):
    """The real way: the app → the hub's /connect → the server's sign-in → yes → back"""
    page.evaluate('location.href = `' + HUB + '/connect/?back=` + encodeURIComponent(location.href)')
    page.wait_for_url(f'{HUB}/connect/**')
    page.fill('#server', SRV); page.click('button')
    page.wait_for_url(f'{SRV}/login**')
    page.wait_for_selector('#username', state='visible')
    page.fill('#username', 'boss'); page.fill('#password', 'correct horse'); page.keyboard.press('Enter')
    page.wait_for_url(f'{SRV}/connect?**')
    page.wait_for_selector('#go', state='visible'); page.click('#go')
    page.wait_for_url(f'{APP}**', timeout=15000)
    page.wait_for_function('!!window.f')
    return page.evaluate('f.ready()')



f = lambda page, js: page.evaluate(js)
MB = 1 << 20
static = subprocess.Popen([sys.executable, '-m', 'http.server', str(STATIC), '--bind', '127.0.0.1'], cwd=HERE / 'dist', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
server = start_server()
try:
    made = urllib.request.urlopen(urllib.request.Request(f'{SRV}/api/core/setup', data=json.dumps({'username': 'boss', 'password': 'correct horse'}).encode(), headers={'Content-Type': 'application/json'}))
    # (room for the file over 5 GB below: one over the account's quota is refused as it begins, however little of it is new)
    urllib.request.urlopen(urllib.request.Request(f'{SRV}/api/core/admin/users/1/quota', method='PUT', data=json.dumps({'quota': 20 << 30}).encode(),
                                                  headers={'Content-Type': 'application/json', 'Cookie': '; '.join(c.split(';')[0] for c in made.headers.get_all('Set-Cookie'))}))
    with sync_playwright() as p:
        browser = launch(p)
        X = open_app(browser.new_context())
        st = connect(X)
        check(st['server'] == SRV, f'connected ({st["server"]})')

        # ---------- a file, cut and sent ----------
        f(X, f"f.make('a.bin', {40 * MB + 123})")
        r = f(X, "f.upload('a.bin')")
        n = r['node']
        check(n.get('name') == 'a.bin' and n.get('size') == 40 * MB + 123 and n.get('space') == 'apps/bibcat', f"sent: in bibcat's space ({n.get('error') or n.get('size')})")
        check(r['sent'][0] == r['sent'][1] == 40 * MB + 123 and r['steps'] >= 5, f"progress, block by block ({r['steps']} steps)")
        whole = f(X, f"f.sha('a.bin', 0, {40 * MB + 123})")
        got = f(X, f"f.readSigned('{n['id']}')")
        check(got['status'] == 200 and got['sha'] == whole and got['url'].startswith(SRV), 'read back by a signed address, from this page (another origin): the same bytes')
        got = f(X, f"f.readSigned('{n['id']}', 'bytes={10 * MB - 5}-{10 * MB + 4}')")
        check(got['status'] == 206 and got['size'] == 10 and got['sha'] == f(X, f"f.sha('a.bin', {10 * MB - 5}, {10 * MB + 5})"), f"a range (as a PDF viewer reads): those bytes ({got['range']})")
        r = f(X, "f.upload('a.bin')")
        check(r['sent'][1] == 0 and r['node'].get('name') == 'a (2).bin', f"the same again: nothing sent (the server has every block), beside it ({r['sent']})")

        # ---------- cut off, then begun again ----------
        f(X, f"f.make('b.bin', {60 * MB})")
        r = f(X, f"f.upload('b.bin', {{ stopAt: {20 * MB}, at: 1 }})")
        check('error' in r['node'] and 20 * MB <= r['sent'][0] < 60 * MB, f"cut off part way ({r['sent'][0] // MB} MB of {r['sent'][1] // MB})")
        r = f(X, "f.upload('b.bin')")
        check(r['node'].get('size') == 60 * MB and 0 < r['sent'][1] <= 60 * MB - 20 * MB, f"begun again: only the rest sent ({r['sent'][1] // MB} MB)")
        check(f(X, f"f.readSigned('{r['node']['id']}')")['sha'] == f(X, f"f.sha('b.bin', 0, {60 * MB})"), 'and whole')

        # ---------- locked in the browser ----------
        f(X, f"f.make('secret.bin', {12 * MB + 5})")
        r = f(X, f"f.sealed('secret.bin', {{ stopAt: {4 * MB}, at: 1 }})")
        check('error' in r['node'], 'a locked upload, cut off')
        r = f(X, "f.sealed('secret.bin')")
        n = r['node']
        check(n.get('locked') is True and n.get('name_locked') is True and n.get('name') == 'c2VhbGVkIG5hbWU', f"kept locked, its name sealed ({n.get('error') or n.get('name')})")
        check(0 < r['sent'][1] < 12 * MB, f"begun again: only the rest sent (sealed the same way each time) ({r['sent'][1] // MB} MB)")
        blocks = [b[1] for b in __import__('json').loads(__import__('sqlite3').connect(str(next(pathlib.Path(DATA).glob('*.db')))).execute('select blocks from store_objects where id = ?', (n['object'],)).fetchone()[0])]
        check(f(X, f"f.sealedCheck('{n['id']}', {blocks})") == f(X, f"f.sha('secret.bin', 0, {12 * MB + 5})"), 'read back and opened in the browser: the same bytes')
        check(f(X, f"f.linkTo('{n['id']}')") == 400, 'a link to a locked file: refused')

        # ---------- locked with the vault ----------
        f(X, f"f.make('vault.bin', {17 * MB + 3})")
        r = f(X, f"f.vaultLocked('vault.bin', {{ stopAt: {5 * MB}, at: 1 }})")
        check('error' in r['node'], 'locked with the vault: cut off part way')
        r = f(X, "f.vaultLocked('vault.bin')")
        n = r['node']
        check(n.get('locked') is True and n.get('name_locked') is True and n.get('name', '').startswith('v2.') and 'vault' not in n['name'], f"kept locked, its name too ({n.get('name', '')[:12]}…) {n.get('error', '')}")
        check(0 < r['sent'][1] < 17 * MB, f"begun again after the cut: only the rest sent ({r['sent'][1] // MB} MB): the same blocks locked the same way")
        o = f(X, f"f.openLocked('{n['id']}')")
        check(o['size'] == 17 * MB + 3 and o['sha'] == f(X, f"f.sha('vault.bin', 0, {17 * MB + 3})") and o['steps'] > 1, f"opened in the browser, block by block as it came: the same bytes ({o['steps']} steps)")
        check(f(X, f"f.openLockedWrong('{n['id']}')").startswith('Error:it does not open'), 'with another `about`: it does not open')
        nm = f(X, "f.names('Holiday photos 사진.jpg')")
        check(nm['back'] == 'Holiday photos 사진.jpg' and 'Holiday' not in nm['sealed'], 'a name locked and opened again')

        # (blocks as big as they're cut: nothing in it to cut at, so each is the 8 MB there may be, and locked, some bytes more)
        f(X, f"f.zeros('even.bin', {20 * MB})"); n = f(X, "f.vaultLocked('even.bin')")['node']; o = f(X, f"f.openLocked('{n.get('id')}')") if n.get('id') else {}
        check(n.get('locked') is True and o.get('sha') == f(X, f"f.sha('even.bin', 0, {20 * MB})"), f"a file cut into whole blocks of 8 MB, locked: sent, and opened the same ({n.get('error', n.get('size'))})")

        # ---------- a link, opened by anyone: its page ----------
        token = f(X, 'f.linked()')
        L = browser.new_context(accept_downloads=True).new_page()  # (no account, no hub: someone sent the link)
        L.on('pageerror', lambda e: print(f'  [page error] {e}', flush=True))
        L.goto(f'{SRV}/link#{token}')
        L.wait_for_selector('#ask:not([hidden])')
        check(True, 'a link with a password: asked first')
        L.fill('#pw', 'wrong'); L.click('#ask button[type=submit]')
        check(until(lambda: 'right' in L.text_content('#pw-msg') or '맞지' in L.text_content('#pw-msg'), 5), 'a wrong one: said so')
        L.fill('#pw', 'pass 1234'); L.click('#ask button[type=submit]')
        L.wait_for_selector('#shown:not([hidden])')
        names = L.locator('.link-item .link-name').all_text_contents()
        check(L.text_content('#title') == 'Shared stuff' and names == ['inner/', 'note.txt'], f'the folder, and what is in it ({names})')
        with L.expect_download() as dl:
            L.locator('.link-item', has_text='note.txt').locator('button.btn').click()
        got = pathlib.Path(dl.value.path()).read_bytes()
        check(got == b'hello from a link' and dl.value.suggested_filename == 'note.txt', 'a file in it: downloaded, with its name')
        check('pass' not in dl.value.url, '(the password never in an address)')
        L.click('text=inner/')
        L.wait_for_selector('#title:text-is("inner")')
        with L.expect_download() as dl:
            L.locator('.link-item', has_text='deep.txt').locator('button.btn').click()
        check(pathlib.Path(dl.value.path()).read_bytes() == b'deeper', 'a folder in it opened in place; a file there downloaded')
        L.click('#crumbs button')
        L.wait_for_selector('#title:text-is("Shared stuff")')
        check(True, 'back up by the path above')
        L = browser.new_context().new_page(); L.goto(f'{SRV}/link#nonsense')
        L.wait_for_selector('#gone:not([hidden])')
        check(True, 'no such link: said so')

        # ---------- over 5 GB ----------
        size = f(X, 'f.big(81)')
        t0 = time.time()
        r = f(X, "f.upload('big')")
        big = r['node']
        took = time.time() - t0
        check(big.get('size') == size and size > 5 * 1024 ** 3, f"a file of {size / 1024 ** 3:.2f} GB, sent ({took:.0f}s; {r['sent'][1] // MB} MB of blocks new) {big.get('error', '')}")
        for at in (4 * 1024 ** 3 - 3, size - 1000):  # (past 4 GB: where a 32-bit offset would break)
            got = f(X, f"f.readSigned('{big['id']}', 'bytes={at}-{at + 999}')")
            want = f(X, f"f.sha('big', {at}, {at + 1000})")
            check(got['status'] == 206 and got['sha'] == want, f'read at {at / 1024 ** 3:.2f} GB: the right bytes ({got["range"]})')
        use = f(X, 'f.usage()')
        check(use['used'] < 300 * MB, f"kept once: {use['used'] // MB} MB used for it and the rest")

        # ---------- one drive: the server started again, bibcat's files the person's now (storage/uses.py) ----------
        ctx = X.context
        for pg in ctx.pages: pg.close()  # (their open streams would keep the server from stopping)
        server.terminate(); server.wait(30)
        server = start_server(PICKS='1')
        X = open_app(ctx)
        up = f(X, "f.files.get('" + n['id'] + "')")
        check([x['name'] for x in up['path']][1:] == ['AppData', 'bibcat'] and up['space'] == 'files', f"its files in My files, by the ids it had ({[x['name'] for x in up['path']]})")
        check(f(X, f"f.files.find('b.bin')")[0]['name'] == 'b.bin', 'found by name')
        check(f(X, f"f.files.mkdir('Theses').then((d) => f.files.upload(new File(['pdf of mine'], 'mine.pdf', {{ type: 'application/pdf' }}), {{ parent: d.id }})).then((x) => f.files.get(x.id))")['path'][-1]['name'] == 'Theses', 'put in a folder the person picks')
        mine = f(X, "f.files.find('mine.pdf')")[0]['id']
        again = [f(X, f"f.files.upload(new File(['pdf of mine'], 'found.pdf', {{ type: 'application/pdf' }}), {{ join: {j} }})") for j in ('true', 'false')]
        check(again[0].get('joined') is True and (again[0]['id'], again[0]['name']) == (mine, 'mine.pdf') and 'joined' not in again[1] and again[1]['id'] != mine,
              'the same content again, to join: the file there is the answer; not asked to, a new one')
        f(X, f"f.files.remove('{again[1]['id']}')")
        f(X, f"f.files.use('{mine}', 'ref 1/2', 'My thesis')")
        u = f(X, "f.files.uses()")
        check([(x['ref'], x['state'], x['file']['name']) for x in u] == [('ref 1/2', 'ok', 'mine.pdf')], f'where it is used, said ({u})')
        f(X, f"f.files.remove('{mine}')")
        check(f(X, "f.files.uses()")[0]['state'] == 'trash' and f(X, f"f.files.restore('{mine}').then(() => f.files.uses())")[0]['state'] == 'ok', 'in the trash, then restored')
        check(f(X, f"f.files.unuse('{mine}', 'ref 1/2', true)") == {'left': 0, 'trashed': True} and f(X, "f.files.uses()") == [], 'used no more: to the trash, as asked')
        f(X, "(async () => { const c = new OffscreenCanvas(900, 600); c.getContext('2d').fillRect(0, 0, 900, 600); return f.files.upload(new File([await c.convertToBlob()], 'photo.png', { type: 'image/png' })) })()")
        ph = until(lambda: next((x for x in f(X, "f.files.find('photo.png')") if x.get('thumb')), None))
        check(f(X, f"f.files.thumb('{ph['id']}').then((b) => b.type)") == 'image/webp', 'its small picture, through the hub')
        key = "crypto.subtle.importKey('raw', new Uint8Array(32).fill(9), 'AES-GCM', false, ['encrypt', 'decrypt'])"
        got = f(X, f"{key}.then(async (key) => {{ const x = await f.files.upload(new File(['a secret'], 'diary.txt'), {{ lock: {{ key }} }}); return [(await f.files.get(x.id)).about, await (await f.files.openLocked(x.id, key)).text()] }})")
        check(got == ['drive', 'a secret'], f'locked, and opened with nothing but the key: what as is kept with it ({got})')
        browser.close()
finally:
    server.terminate(); static.terminate()

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
