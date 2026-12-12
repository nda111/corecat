"""@corecat/client at a server's own site (corecat-server's site.py): the server gives the hub's pages and an app's at addresses of
its own (one site: own.localhost, as *.ghyeok.com is one), told apart by the address asked. The app page finds its hub from
site.json, not from what it was built with; the hub takes the app there for the app site.json says (cats.own.localhost is tabcat,
which no other rule would take it for); connecting and the app's API go as at *.ghyeok.com.

Run from corecat/: npm run test:client (after e2e.py)"""
import json, os, pathlib, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
CORECAT = HERE.parents[1]
PORT = 8776
SRV = f'http://127.0.0.1:{PORT}'
HUB, CATS = f'http://hub.own.localhost:{PORT}', f'http://cats.own.localhost:{PORT}'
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


DATA, DIST = tempfile.mkdtemp(), HERE / 'dist'
SERVE = f"""
import sys; sys.path.insert(0, 'tests')
from plugins import tabcat_like, bibcat_like
from corecat import config as C
from corecat.server import create_app
import uvicorn
tabcat_like.app.web = {str(DIST)!r}  # (the test's pages: /app/ is an app's)
cfg = C.load({DATA!r}, port={PORT}, public_url={SRV!r}, site_hub={HUB!r}, site_apps=('tabcat={CATS}',), hub_web={str(DIST)!r})
uvicorn.run(create_app(cfg, apps=[tabcat_like.app, bibcat_like.app]), port={PORT}, log_level='warning')
"""


def launch(p):
    """Chromium with ThirdPartyStoragePartitioning as a real Chrome has it (as e2e.py)"""
    probe = p.chromium.launch(executable_path=str(CHROME))
    page = probe.new_page(); page.goto('chrome://version')
    flag = next(a for a in page.locator('#command_line').text_content().split() if a.startswith('--disable-features='))
    probe.close()
    kept = [f for f in flag.split('=', 1)[1].split(',') if f != 'ThirdPartyStoragePartitioning']
    return p.chromium.launch(executable_path=str(CHROME), ignore_default_args=[flag], args=['--disable-features=' + ','.join(kept)])


server = subprocess.Popen(['uv', 'run', 'python', '-c', SERVE], cwd=CORECAT / 'server', env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1'})
try:
    until(lambda: urllib.request.urlopen(f'{SRV}/api/core/server').status == 200, 30)
    urllib.request.urlopen(urllib.request.Request(f'{SRV}/api/core/setup', data=json.dumps({'username': 'boss', 'password': 'correct horse'}).encode(), headers={'Content-Type': 'application/json'}))
    with sync_playwright() as p:
        browser = launch(p)
        ctx = browser.new_context()
        A = ctx.new_page()
        A.on('pageerror', lambda e: print(f'  [page error] {e}', flush=True))
        A.goto(f'{CATS}/app/'); A.wait_for_function('!!window.t')
        got = A.evaluate('t.site()')
        check(got['hub'] == HUB and got['tabcat'] == CATS and got['bibcat'] == 'https://bibcat.ghyeok.com' and got['site']['server'] == SRV,
              f"the app page at the server's site: its hub, its own address and the server's, from site.json; an app not there at *.ghyeok.com ({got})")
        s = A.evaluate('t.ready()')
        check(s['hub'] is True and s['server'] is None, f"its hub put in, from site.json, and answering it as tabcat (cats.own.localhost: site.json's word only) ({s})")
        A.evaluate('t.hub.connect()')
        A.wait_for_url(f'{HUB}/connect/**')
        A.fill('#server', SRV); A.click('button')
        A.wait_for_url(f'{SRV}/login**'); A.wait_for_selector('#username', state='visible')
        A.fill('#username', 'boss'); A.fill('#password', 'correct horse'); A.keyboard.press('Enter')
        A.wait_for_url(f'{SRV}/connect?**'); A.wait_for_selector('#go', state='visible'); A.click('#go')
        A.wait_for_url(f'{CATS}/app/**', timeout=15000); A.wait_for_function('!!window.t')
        s = A.evaluate('t.ready()')
        check(s['server'] == SRV and s['user']['username'] == 'boss', f"connected through the site's own hub (one of the server's hubs without the admin adding it), back in the app ({s.get('server')})")
        r = A.evaluate("t.api('GET', '/api/tabcat/tabs')")
        check(r.get('status') == 200, f"tabcat's own API, through the hub ({r})")
        check(A.evaluate("t.api('GET', '/api/bibcat/files')").get('error') == 'refused', "bibcat's: refused, as at *.ghyeok.com")
        check(until(lambda: A.evaluate('t.hub.state.bus') == 'open'), 'the bus open')
        frame = next((f for f in A.frames if f.url.startswith(f'{HUB}/hub/')), None)
        check(frame is not None, 'the hub in the page: the site\'s own (framed: its frame-ancestors take the site\'s apps)')
        browser.close()
finally:
    server.terminate()

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
