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
from corecat import config as C
from corecat.server import create_app
import uvicorn
uvicorn.run(create_app(C.load({DATA!r}, port={SERVER}, hub_origins='{HUB}'), apps=[tabcat_like.app, bibcat_like.app]), port={SERVER}, log_level='warning')
"""


def start_server():
    p = subprocess.Popen(['uv', 'run', 'python', '-c', SERVE], cwd=CORECAT / 'server', env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1'})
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
    urllib.request.urlopen(urllib.request.Request(f'{SRV}/api/core/setup', data=json.dumps({'username': 'boss', 'password': 'correct horse'}).encode(), headers={'Content-Type': 'application/json'}))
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
        browser.close()
finally:
    server.terminate(); static.terminate()

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
