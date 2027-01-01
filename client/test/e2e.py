"""@corecat/client in Chromium, against a corecat server: the hub's iframe in app pages at other origins of one site (as *.ghyeok.com),
connecting (PKCE), the app's own API only, family.find / ask the three ways (another tab, the server's plugin, a page through the bus),
the bus coming back after the server restarts (reset), and the token ended on the server. Storage partitioning as in a real Chrome
(Playwright turns it off: see hubcat's 01_hub_prototype_result.md).

Run from corecat/: npm run test:client   (builds client/test, then this; the server through server/'s uv environment)"""
import json, os, pathlib, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
CORECAT = HERE.parents[1]
STATIC, SERVER = 8774, 8775
SITE = 'csw.localhost'
HUB = f'http://hub.{SITE}:{STATIC}'
SRV = f'http://127.0.0.1:{SERVER}'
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
import uvicorn
pdfcat = App(name='pdfcat', version='2.0.0.dev0', caps=['open'])  # (no plugin answer: its pages answer, through the bus)
pdfcat.page_tool('shout', 'Shout it.', params={{'word': {{'type': 'string'}}}}, kind='read')  # (1.13.0: answered by its page)
@pdfcat.route.post('/try-tool')
def try_tool(user, body):
    try:
        return {{'text': pdfcat.core.tools.call(user, 'pdfcat', 'shout', {{'word': body.get('word', '')}}).text}}
    except Exception as e:
        return {{'error': getattr(e, 'code', type(e).__name__), 'message': str(e)}}
uvicorn.run(create_app(C.load({DATA!r}, port={SERVER}, hub_origins='{HUB}'), apps=[tabcat_like.app, bibcat_like.app, pdfcat]), port={SERVER}, log_level='warning')
"""


def start_server():
    p = subprocess.Popen(['uv', 'run', 'python', '-c', SERVE], cwd=CORECAT / 'server', env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1'})
    until(lambda: urllib.request.urlopen(f'{SRV}/api/core/server').status == 200, 30)
    return p


def post(path, body):
    return urllib.request.urlopen(urllib.request.Request(SRV + path, data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'}))


def launch(p):
    """Chromium with ThirdPartyStoragePartitioning as a real Chrome has it (Playwright's default list without that one)."""
    probe = p.chromium.launch(executable_path=str(CHROME))
    page = probe.new_page(); page.goto('chrome://version')
    flag = next(a for a in page.locator('#command_line').text_content().split() if a.startswith('--disable-features='))
    probe.close()
    kept = [f for f in flag.split('=', 1)[1].split(',') if f != 'ThirdPartyStoragePartitioning']
    return p.chromium.launch(executable_path=str(CHROME), ignore_default_args=[flag], args=['--disable-features=' + ','.join(kept)])


def app_page(ctx, app, site=SITE):
    page = ctx.new_page()
    page.on('pageerror', lambda e: print(f'  [{app} page error] {e}', flush=True))
    page.goto(f'http://{app}.{site}:{STATIC}/app/')
    page.wait_for_function('!!window.t')
    return page


def t(page, js, *args):
    return page.evaluate(f'(a) => {js}', list(args))


static = subprocess.Popen([sys.executable, '-m', 'http.server', str(STATIC), '--bind', '127.0.0.1'], cwd=HERE / 'dist', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
server = start_server()
try:
    post('/api/core/setup', {'username': 'boss', 'password': 'correct horse'})
    with sync_playwright() as p:
        browser = launch(p)
        ctx = browser.new_context()

        # ---------- the hub there, or not ----------
        A = app_page(ctx, 'tabcat')
        s = t(A, 't.ready()')
        check(s['hub'] is True and s['server'] is None and s['bus'] == 'none', f'an app page: the hub is there, not connected ({s})')
        evil = app_page(ctx, 'evil')
        s = t(evil, 't.ready()')
        check(s['hub'] is False, "a page that isn't one of the apps: the hub doesn't answer it (as if it weren't there)")
        nohub = ctx.new_page(); nohub.goto(f'http://tabcat.{SITE}:{STATIC}/app/'); nohub.wait_for_function('!!window.t')
        s = t(nohub, "window.t.hub.ready({ hub: 'http://127.0.0.1:9', wait: 1500 })")
        check(s['hub'] is False and s['server'] is None, 'the hub unreachable (offline, say): the app goes on "web only"')
        nohub.close()

        # ---------- family, no server: another tab, or none ----------
        check(t(A, "t.find('bibcat')") is None, 'no server, no tab of bibcat, no extension: find is null')
        B = app_page(ctx, 'bibcat')
        t(B, 't.ready()')
        got = t(A, "t.ask('bibcat', 'add', { works: [1, 2] })")
        check(got == {'via': 'browser', 'got': {'added': 2, 'by': 'bibcat'}}, f'a bibcat tab open: found in this browser, asked, it answered ({got})')
        check(t(B, 't.seen.asked')[-1] == {'type': 'add', 'body': {'works': [1, 2]}, 'from': 'tabcat'}, '(asked as from tabcat)')
        got = t(A, "t.ask('bibcat', 'nothing', {}, 800)")
        check(got.get('error') == 'timeout', f'a type it has no answer for: no answer (timeout), not an error from it ({got})')

        # ---------- connecting (PKCE): from the app, through the hub's /connect, the server's sign-in, back ----------
        A.evaluate('t.hub.connect()')
        A.wait_for_url(f'{HUB}/connect/**')
        A.fill('#server', SRV)
        A.click('button')
        A.wait_for_url(f'{SRV}/login**')
        A.wait_for_selector('#username', state='visible')
        A.fill('#username', 'boss'); A.fill('#password', 'correct horse'); A.keyboard.press('Enter')
        A.wait_for_url(f'{SRV}/connect?**')
        A.wait_for_selector('#go', state='visible'); A.click('#go')
        A.wait_for_url(f'http://tabcat.{SITE}:{STATIC}/app/**', timeout=15000)
        A.wait_for_function('!!window.t')
        s = t(A, 't.ready()')
        check(s['server'] == SRV and s['user']['username'] == 'boss' and set(s['apps']) == {'tabcat', 'bibcat', 'pdfcat'}, f'connected: back in the app, the server and who ({s["server"]}, {s["user"]})')
        check(until(lambda: t(A, 't.hub.state.bus') == 'open'), 'the bus open')
        check(until(lambda: t(B, 't.hub.state.server') == SRV), "the app's other tab (bibcat): connected at once, without asking (one connection, every app)")
        other = app_page(ctx, 'tabcat', 'other.localhost')
        s = t(other, "window.t.hub.ready({ hub: '" + HUB + "', wait: 2500 })")
        check(s['hub'] is True and s['server'] is None, 'in another site (tabcat.other.localhost): the hub there, but not its storage: not connected (as a page of another site would be)')
        other.close()
        check('token' not in json.dumps(t(A, 't.hub.state')), "the token: nowhere the app's page can see")
        # (an app tried out at another address (a tailnet port, say): the hub given it as pdfcat answers it as pdfcat, no other)
        X = app_page(ctx, 'extra')
        s = t(X, 't.ready()')
        check(s['hub'] is True and s['server'] == SRV, f'an address given to the hub for pdfcat (extra.csw.localhost): answered, connected ({s["server"]})')
        check(t(X, "t.api('GET', '/api/core/me')")['body']['username'] == 'boss' and t(X, "t.api('GET', '/api/tabcat/tabs')").get('error') == 'refused',
              "as pdfcat: who it is, but not tabcat's API")
        X.close()
        Y = app_page(ctx, 'extra2')
        check(t(Y, 't.ready()')['hub'] is False, 'an address not given (extra2.csw.localhost): not answered')
        Y.close()

        # ---------- the server's API: the app's own only ----------
        r = t(A, "t.api('GET', '/api/tabcat/tabs')")
        check(r.get('status') == 200 and r['body'] == {'devices': []}, f"tabcat's own API, through the hub ({r})")
        check(t(A, "t.api('GET', '/api/core/me')")['body']['username'] == 'boss', 'and who it is (/api/core/me)')
        r = t(A, "t.api('GET', '/api/bibcat/files')")
        check(r.get('error') == 'refused', f"bibcat's API from tabcat's page: refused by the hub ({r})")
        # (the account's vault: its salt and check, for every app; made once)
        v = "{ vault: { v: 1, salt: 'c2FsdA==', check: { iv: 'aXY=', data: 'ZGF0YQ==' } } }"
        r = t(A, "t.api('GET', '/api/core/vault')"); r2 = t(A, f"t.api('PUT', '/api/core/vault', {v})"); r3 = t(A, f"t.api('PUT', '/api/core/vault', {v})")
        check(r.get('body') == {'vault': None} and r2.get('status') == 200 and r3.get('status') == 409 and t(A, "t.api('GET', '/api/core/vault')")['body']['vault']['salt'] == 'c2FsdA==',
              f"the account's vault, through the hub: read, made once ({r}, {r2.get('status')}, {r3.get('status')})")
        check(t(A, "t.api('DELETE', '/api/core/vault')").get('error') == 'refused', 'but nothing else of it (no taking it away)')
        r = t(A, "t.api('POST', '/api/core/vault/reset', { password: 'nope' })"); r2 = t(A, "t.api('POST', '/api/core/vault/reset', { password: 'correct horse' })")
        check(r.get('status') == 403 and r2.get('status') == 200 and t(A, "t.api('GET', '/api/core/vault')")['body'] == {'vault': None},
              f"started anew through the hub: with the account's own password only ({r.get('status')}, {r2.get('status')})")
        check(t(A, "t.api('GET', '/api/core/admin/users')").get('error') == 'refused' and t(A, "t.api('GET', '/api/tabcat/../core/admin/users')").get('error') == 'refused',
              "the admin's API, or a way round to it: refused")
        r = t(A, "t.api('POST', '/api/tabcat/sync/ops', { device: 'd', ops: [{ id: 'x1', body: { a: 1 } }] })")
        check(r.get('status') == 200 and r['body']['head'] == 1, f"a change sent (POST, a body), as the app's sync will ({r.get('status')})")

        # ---------- files through the hub (bibcat's PDFs): as they are, not JSON ----------
        up = t(B, "t.upload('bibcat', 3 * 1024 * 1024)")
        check(up.get('status') == 200 and up['body'] == {'hash': up['hash'], 'bytes': 3 * 1024 * 1024}, f"a 3 MB file up, through the hub, as it is (the server checked its SHA-256) ({up.get('status')}, {up.get('body')})")
        down = t(B, f"t.download('/api/bibcat/files/{up['hash']}')")
        check(down.get('status') == 200 and down['size'] == 3 * 1024 * 1024 and down['sha'] == up['hash'] and down['type'] == 'application/pdf', f'and down again, the same bytes, as a Blob ({down})')
        SIZE = 24 * 1024 * 1024
        big = t(B, f"t.upload('bibcat', {SIZE})")
        seen = big.get('seen') or []
        check(big.get('status') == 200 and seen and seen[-1] == [SIZE, SIZE] and all(a[0] <= b[0] for a, b in zip(seen, seen[1:])),
              f'going up (24 MB): how far, told as it goes, to the whole of it ({len(seen)} times, last {seen[-1] if seen else None})')
        down = t(B, f"t.download('/api/bibcat/files/{big['hash']}')")
        dseen = down.get('seen') or []
        check(down.get('sha') == big['hash'] and dseen and dseen[-1] == [SIZE, SIZE], f'coming down: the same ({len(dseen)} times, last {dseen[-1] if dseen else None})')
        miss = t(B, f"t.download('/api/bibcat/files/{'0' * 64}')")
        check(miss.get('status') == 404, f"one not there: the server's 404, no Blob ({miss})")
        check(t(A, "t.upload('bibcat', 1000)").get('error') == 'refused', "tabcat's page: not bibcat's files (refused by the hub)")

        # ---------- family, with the server ----------
        got = t(A, "t.ask('bibcat', 'add', { works: [{ title: 'Cats' }] })")
        check(got == {'via': 'server', 'got': {'added': 1}}, f"bibcat on the server: its plugin answers, no page needed ({got})")
        check(len(t(B, 't.seen.asked')) == 1, "(the bibcat tab wasn't asked: the plugin answered)")
        C = app_page(ctx, 'pdfcat')
        t(C, 't.ready()')
        until(lambda: t(C, 't.hub.state.bus') == 'open')
        got = t(A, "t.ask('pdfcat', 'open', { url: 'https://a.example/x.pdf' })")
        check(got == {'via': 'server', 'got': {'opened': {'url': 'https://a.example/x.pdf'}, 'by': 'pdfcat'}}, f"pdfcat with no plugin answer: its page answered, through the bus ({got})")
        # (1.13.0: a page tool, asked of that open page over its hub's bus, answered by servePageTools)
        t(C, "t.servePageTools()")
        got = t(C, "t.hub.api('POST', '/api/pdfcat/try-tool', { word: 'meow' }).then((r) => r.body)")
        check(got == {'text': 'MEOW'}, f"a page tool: asked of pdfcat's open page through the bus, answered by servePageTools ({got})")
        # (one browser of the account: a page that said which it is gets what's asked of that device, no other)
        t(C, "t.hub.setDevice('pc1')")
        check(until(lambda: t(C, 't.hub.state.bus') == 'open'), '(the bus open again, as that browser)')
        to = lambda dev: t(A, f"t.family.find('pdfcat').then((p) => p.ask('open', {{ n: 1 }}, 2500, {{ device: '{dev}' }})).then((got) => got, (e) => e.reason)")
        got = to('pc1')
        check(isinstance(got, dict) and got.get('by') == 'pdfcat', f"asked of one device (pc1): the page that is that browser answered ({got})")
        got = to('pc2')
        check(got == 'nobody', f'asked of another (pc2): not that page; no page of it there, said at once (1.3.0) ({got})')
        got = t(A, "t.ask('pdfcat', 'delete', {})")
        check(got.get('error') == 'refused', f"a type not among pdfcat's caps: refused by the server ({got})")

        # ---------- the server started again: the bus back, what was missed can't be made up ----------
        resets = t(A, 't.seen.resets')
        server.terminate(); server.wait(10)
        check(until(lambda: t(A, 't.hub.state.bus') != 'open', 10), 'the server gone: the bus closed')
        server = start_server()
        check(until(lambda: t(A, 't.hub.state.bus') == 'open', 30), 'the server back: the bus open again by itself')
        check(until(lambda: t(A, 't.seen.resets') > resets, 5), 'and told to look at the data afresh (reset: the server started again)')
        got = t(A, "t.ask('bibcat', 'search', { q: 'cat' })")
        check(got == {'via': 'server', 'got': {'works': [{'title': 'Cats'}]}}, f'asked again after: answered ({got})')

        # ---------- another account, from the app's own menu: the server's page asks which, back here; the token before ended ----------
        admin = ctx.new_page(); admin.goto(f'{SRV}/admin'); admin.wait_for_load_state('networkidle')
        tokens = lambda: admin.evaluate("fetch('/api/core/admin/tokens').then((r) => r.json()).then((d) => d.tokens.map((t) => t.id))")
        before = tokens()
        # (a question of the other tab's, asked with the token before, its answer held till after the switch: the server's no to that token)
        held = []
        B.route('**/api/bibcat/sync/state?late', lambda r: held.append(r) if r.request.method != 'OPTIONS' else r.continue_())
        B.evaluate("() => { t.api('GET', '/api/bibcat/sync/state?late').then((r) => { window.__late = r }) }")
        until(lambda: t(B, '1') and held, 5)
        A.evaluate('t.hub.switchAccount()')
        A.wait_for_url(f'{SRV}/connect?**')
        A.locator('#choose .pick-row[aria-pressed=true]').click()  # (the accounts signed in there: which one)
        A.wait_for_selector('#go', state='visible'); A.click('#go')
        A.wait_for_url(f'http://tabcat.{SITE}:{STATIC}/app/**', timeout=15000); A.wait_for_function('!!window.t')
        s = t(A, 't.ready()')
        after = tokens()
        check(s['server'] == SRV and s['user']['username'] == 'boss' and len(after) == len(before) and set(after) != set(before),
              f"switching account from the app: the server's page asked which, back in the app connected; the token before ended ({before} -> {after})")
        check(until(lambda: t(B, 't.hub.state.server') == SRV), "(the app's other tabs: still connected, with the new one)")
        if held:
            held[0].fulfill(status=401, json={'detail': 'sign in first'}, headers={'Access-Control-Allow-Origin': HUB})
        late = until(lambda: t(B, 'window.__late'), 5); time.sleep(.5)
        check(bool(held) and (late or {}).get('error') == 'not-connected' and t(B, 't.hub.state.server') == SRV and t(A, 't.hub.state.server') == SRV,
              f"a late 401 for the token before: that question fails, the new connection stays ({late})")
        B.unroute('**/api/bibcat/sync/state?late')
        r = t(A, "t.hub.call({ op: 'reconnect', back: 'https://evil.example/' }).then(() => 'sent', (e) => e.reason)")
        check(r == 'refused', f"back to another site after: refused by the hub ({r})")
        admin.close()

        # ---------- the token ended on the server: every app not connected, at once ----------
        admin = ctx.new_page(); admin.goto(f'{SRV}/admin'); admin.wait_for_load_state('networkidle')
        tid = admin.evaluate("fetch('/api/core/admin/tokens').then((r) => r.json()).then((d) => d.tokens[0].id)")
        admin.evaluate(f"fetch('/api/core/admin/tokens/{tid}', {{ method: 'DELETE' }})")
        check(until(lambda: t(A, 't.hub.state.server') is None, 8), 'ended by the admin: the app not connected any more, at once (the bus closed, the hub let go)')
        check(until(lambda: t(B, 't.hub.state.server') is None, 5) and until(lambda: t(C, 't.hub.state.server') is None, 5), "the app's other tabs too")
        r = t(A, "t.api('GET', '/api/tabcat/tabs')")
        check(r.get('error') == 'not-connected', f'and asking: not connected ({r})')

        # ---------- letting go of the server from the app's own menu ----------
        A.evaluate('t.hub.connect()'); A.wait_for_url(f'{HUB}/connect/**')
        A.fill('#server', SRV); A.click('button')
        A.wait_for_url(f'{SRV}/connect?**')
        A.locator('#choose .pick-row[aria-pressed=true]').click()
        A.wait_for_selector('#go', state='visible'); A.click('#go')
        A.wait_for_url(f'http://tabcat.{SITE}:{STATIC}/app/**', timeout=15000); A.wait_for_function('!!window.t')
        check(t(A, 't.ready()')['server'] == SRV, '(connected again)')
        s = t(A, 't.hub.disconnect()')
        check(s['server'] is None and s['bus'] == 'none', f'disconnected from the app: not connected ({s})')
        check(until(lambda: t(B, 't.hub.state.server') is None, 5), "the app's other tabs too, at once")
        admin = ctx.new_page(); admin.goto(f'{SRV}/admin'); admin.wait_for_load_state('networkidle')
        left = admin.evaluate("fetch('/api/core/admin/tokens').then((r) => r.json()).then((d) => d.tokens.length)")
        check(left == 0, f'and its token ended on the server ({left} left)')
        browser.close()
finally:
    server.terminate(); static.terminate()

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
