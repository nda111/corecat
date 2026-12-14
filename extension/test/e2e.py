"""@corecat/extension in Chromium, with a test extension (test/) built from it and loaded unpacked, against a corecat server:
  - family protocol 1: an app's page (localhost, as a test build allows) asks it hello and a cap; a page elsewhere can't ask it
  - a server's own site (another domain): the extension installed but not allowed there ('needs-allow'); allowed from its
    allow.html, its connection script put in the site's pages, @corecat/client's family reaching it through that; another port of
    that host not allowed; taken back
  - connecting the server from the extension's page: the sign-in in the browser's own window (chrome.identity), back to
    https://<its id>.chromiumapp.org, a token of its own for its app only; then its API, another app's refused; disconnecting
Run from corecat/: npm run test:extension"""
import json, os, pathlib, subprocess, sys, tempfile, time, urllib.parse, urllib.request
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
CORECAT = HERE.parents[1]
SERVER = 8779
SRV = f'http://127.0.0.1:{SERVER}'
SITE_PORT = 8781
SITE = f'http://127.0.0.1:{SITE_PORT}'  # (an app's page at a server's own site: another domain than *.ghyeok.com)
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
tabcat_like.app.caps = ('open', 'focus')  # ('focus': no plugin answer: the extensions answer it, on the bus)
from corecat.server import create_app
import uvicorn
uvicorn.run(create_app(C.load({DATA!r}, port={SERVER}), apps=[tabcat_like.app, bibcat_like.app]), port={SERVER}, log_level='warning')
"""
server = subprocess.Popen(['uv', 'run', 'python', '-c', SERVE], cwd=CORECAT / 'server', env={**os.environ, 'CORECAT_NO_UPDATES': '1', 'CORECAT_NO_MDNS': '1', 'CORECAT_NO_TAILSCALE': '1'})
try:
    until(lambda: urllib.request.urlopen(f'{SRV}/api/core/server').status == 200, 30)
    urllib.request.urlopen(urllib.request.Request(f'{SRV}/api/core/setup', data=json.dumps({'username': 'boss', 'password': 'correct horse'}).encode(), headers={'Content-Type': 'application/json'}))
    with sync_playwright() as p:
        ext = str(HERE / 'dist')
        ctx = p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path=str(CHROME), headless=False,
                                                   args=['--headless=new', f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
        worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=10000)
        eid = worker.url.split('/')[2]
        print(f'  (the test extension: {eid})', flush=True)

        # ---------- family protocol 1 ----------
        page = ctx.new_page()
        page.goto(f'http://localhost:{SERVER}/login')  # (an app's page, as a test build lets localhost be one)
        got = page.evaluate(f"new Promise((r) => chrome.runtime.sendMessage('{eid}', {{ type: 'hello' }}, r))")
        check(got == {'app': 'tabcat', 'version': '1.0.0', 'protocol': 1, 'caps': ['hello', 'open'], 'test': True}, f'hello: the app, its version, protocol 1, its caps (and what it adds) ({got})')
        got = page.evaluate(f"new Promise((r) => chrome.runtime.sendMessage('{eid}', {{ type: 'open', url: 'https://a.example/' }}, r))")
        check(got == {'ok': True, 'type': 'open', 'opened': 'https://a.example/'}, f'a cap of its own, answered ({got})')
        got = page.evaluate(f"new Promise((r) => chrome.runtime.sendMessage('{eid}', {{ type: 'delete' }}, r))")
        check(got == {'ok': False, 'reason': 'unknown'}, f'not among its caps: refused ({got})')
        page.goto(f'{SRV}/login')  # (127.0.0.1: not one of the apps' addresses)
        check(page.evaluate('!(globalThis.chrome && chrome.runtime && chrome.runtime.sendMessage)'), "a page elsewhere: can't send it anything (not in externally_connectable)")
        page.goto(f'chrome-extension://{eid}/hello.json')
        check(json.loads(page.inner_text('body'))['app'] == 'tabcat', 'hello.json, for a page anywhere to know it is there')

        # ---------- a server's own site: the extension through its connection script, once the user allows the site ----------
        site = subprocess.Popen([sys.executable, '-m', 'http.server', str(SITE_PORT), '--bind', '127.0.0.1', '-d', str(HERE / 'dist')],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            until(lambda: urllib.request.urlopen(f'{SITE}/site.html').status == 200, 10)
            sp = ctx.new_page()
            sp.on('pageerror', lambda e: print(f'  [site page error] {e}', flush=True))
            sp.goto(f'{SITE}/site.html'); sp.wait_for_function('!!window.state')
            sp.evaluate(f"localStorage.setItem('corecat:ext:tabcat', '{eid}')")  # (the test build's id: as an app's page tries a stand-in)
            check(sp.evaluate('state()') == 'needs-allow', "a server's own site: the extension installed, but not allowed here: 'needs-allow'")
            s = sp.evaluate('hub.ready()')
            check(s['hub'] is False, "(no site.json there: no hub, \"web only\")")
            check(sp.evaluate("ask('open', { url: 'https://a.example/' })") is None, '(so not found: the family has no way to it)')
            ap = ctx.new_page()
            ap.goto(f'chrome-extension://{eid}/allow.html?site=' + urllib.parse.quote(SITE))
            check(ap.inner_text('#site') == SITE, f'its allow page, for the site asked ({ap.inner_text("#site")})')
            ap.click('#allow')
            out = until(lambda: json.loads(ap.inner_text('#out') or 'null'), 10)
            check(out == {'ok': True, 'sites': [SITE]}, f'allowed (from a click): kept ({out})')
            sp.reload(); sp.wait_for_function('!!window.state')
            check(sp.evaluate('state()') == 'ready', "the site's page loaded again: the extension reached ('ready')")
            got = sp.evaluate("ask('open', { url: 'https://a.example/' })")
            check(got == {'via': 'extension', 'caps': ['hello', 'open'], 'got': {'ok': True, 'type': 'open', 'opened': 'https://a.example/'}},
                  f"@corecat/client's family: found, asked, answered, as from *.ghyeok.com ({got})")
            # (the extension updated or reloaded: its registered script gone, the site still allowed; keepSites puts it back, in the
            # open tab too)
            ap.click('#lose')
            check(until(lambda: json.loads(ap.inner_text('#out') or 'null').get('left') == 0, 10), '(its scripts lost, as an update does)')
            sp.reload(); sp.wait_for_function('!!window.state')
            check(sp.evaluate('state()') == 'needs-allow', "lost: the site's page doesn't reach it, though it's still allowed")
            ap.click('#keep')
            out = until(lambda: json.loads(ap.inner_text('#out') or 'null').get('kept'), 10) and json.loads(ap.inner_text('#out'))
            check(out and out['kept'] == [SITE] and out['registered'] == 1, f'keepSites: the site kept, its script registered again ({out})')
            check(until(lambda: sp.evaluate('state()') == 'ready', 5), "and put in its tab open now: reached without loading it again ('ready')")
            sp.reload(); sp.wait_for_function('!!window.state')
            check(sp.evaluate('state()') == 'ready', "loaded again: reached ('ready')")
            other = ctx.new_page(); other.goto(f'{SRV}/login')  # (127.0.0.1 too, another port: its script there, but not allowed)
            got = other.evaluate("""new Promise((done) => {
                addEventListener('message', (e) => { if (e.data?.corecat === 'family-answer') done(e.data.answer) })
                postMessage({ corecat: 'family-ask', app: 'tabcat', id: 'x', message: { type: 'hello' } }, location.origin)
                setTimeout(() => done('no answer'), 1500) })""")
            check(got == {'ok': False, 'reason': 'origin'}, f'another port of that host, not allowed: refused ({got})')
            other.close()
            ap.click('#disallow')
            until(lambda: json.loads(ap.inner_text('#out') or 'null').get('sites') == [], 10)
            sp.reload(); sp.wait_for_function('!!window.state')
            check(sp.evaluate('state()') == 'needs-allow', "taken back: not reached any more ('needs-allow')")
            ap.close(); sp.close()
        finally:
            site.terminate()

        # ---------- connecting the server from the extension ----------
        page.goto(f'{SRV}/login'); page.wait_for_selector('#username', state='visible')
        page.fill('#username', 'boss'); page.fill('#password', 'correct horse'); page.keyboard.press('Enter'); page.wait_for_url(f'{SRV}/account')
        page.evaluate(f"fetch('/api/core/admin/settings', {{ method: 'PUT', headers: {{ 'Content-Type': 'application/json' }}, body: JSON.stringify({{ extensions: ['{eid}=tabcat'] }}) }})")  # (a build to be tried: its id, added by the admin)
        ep = ctx.new_page()
        ep.goto(f'chrome-extension://{eid}/page.html')
        ep.fill('#server', SRV)
        with ctx.expect_page(timeout=15000) as flow:
            ep.click('#connect')
        signin = flow.value
        signin.wait_for_load_state()
        check(f'{SRV}/connect' in signin.url, f"the server's sign-in in a window of the browser's: signed in already, its asking only ({signin.url[:60]}...)")
        # (signed in here already: which account first, the one signed in picked; then the asking)
        signin.locator('#choose .pick-row[aria-pressed=true]').click()
        signin.wait_for_selector('#go', state='visible')
        check("tabcat's extension" in signin.inner_text('#text'), f"asked as tabcat's extension ({signin.inner_text('#text')!r})")
        signin.click('#go')
        out = until(lambda: json.loads(ep.inner_text('#out') or 'null'), 15)
        check(out == {'connected': SRV, 'user': 'boss', 'app': 'tabcat'}, f'connected: a token of its own ({out})')
        c = ep.evaluate('serverConnection()')
        check(c['app'] == 'tabcat' and c['token'] and c['server'] == SRV, 'kept in the extension (storage.local)')
        r = ep.evaluate("serverApi('GET', '/api/tabcat/tabs')")
        check(r == {'status': 200, 'body': {'devices': []}}, f"its app's API, straight from the extension ({r})")
        check(ep.evaluate("serverApi('GET', '/api/bibcat/files')")['status'] == 403, "another app's: refused (the token is for tabcat only)")
        toks = page.evaluate("fetch('/api/core/admin/tokens').then((r) => r.json())")['tokens']
        check(len(toks) == 1 and toks[0]['client'] == f'https://{eid}.chromiumapp.org' and toks[0]['apps'] == ['tabcat'], f"the admin sees it, by where it came back to ({toks[0]['client'] if toks else None})")
        # ---------- a file up and down, from the extension, with how far it's got ----------
        SIZE = 16 * 1024 * 1024
        f = ep.evaluate(f'upDown({SIZE})')
        check(f['up'] == {'status': 200, 'body': {'bytes': SIZE, 'sha256': f['sha']}}, f"a 16 MB file up, as it is (the server's count and hash) ({f['up']})")
        check(f['upSeen'] and f['upSeen'][-1] == [SIZE, SIZE] and all(a[0] <= b[0] for a, b in zip(f['upSeen'], f['upSeen'][1:])), f"how far, going up, to the whole of it ({len(f['upSeen'])} times)")
        check(f['downStatus'] == 200 and f['downSha'] == f['sha'] and f['downSeen'] and f['downSeen'][-1] == [SIZE, SIZE], f"and down, the same bytes, its size known as it comes ({len(f['downSeen'])} times, last {f['downSeen'][-1] if f['downSeen'] else None})")
        check(f['other'] == 403, "another app's files: refused (the token is tabcat's)")

        # ---------- the bus: the server's news, asking another app, and asked as one browser's extension ----------
        ep.evaluate('startBuses()')
        check(until(lambda: ep.evaluate("Object.values(buses).every((b) => b.state === 'open')"), 10), "three of the extension's connections on the bus (pc1, pc2, pc3)")
        got = ep.evaluate("ask('pc3', 'tabcat', 'focus', { tab: 1 }, { at: 'extension', device: 'pc2' })")
        check(got == {'got': {'by': 'pc2', 'body': {'tab': 1}}}, f"to tabcat's extension on pc2: that one answered ({got})")
        got = ep.evaluate("ask('pc3', 'tabcat', 'focus', {}, { at: 'extension', device: 'pc1' })")
        check(got['got']['by'] == 'pc1', f'on pc1: that one ({got})')
        got = ep.evaluate("ask('pc3', 'tabcat', 'focus', {}, { at: 'page', wait: 1500 })")
        check(got == {'error': 'timeout'}, f"to tabcat's pages: none open, no answer (the extensions didn't take it) ({got})")
        got = ep.evaluate("ask('pc1', 'bibcat', 'add', { works: [{ title: 'From the extension' }] }, {})")
        check(got == {'got': {'added': 1}}, f"asking another app: its plugin's answer ({got})")
        got = ep.evaluate("ask('pc1', 'bibcat', 'delete', {}, {})")
        check(got == {'error': 'refused'}, f'not among its caps: refused ({got})')
        ep.evaluate("serverApi('POST', '/api/tabcat/sync/ops', { device: 'pc9', ops: [{ id: 'n1', body: { a: 1 } }] })")
        check(until(lambda: ep.evaluate("news.filter((n) => n.kind === 'head').map((n) => n.device).sort().join()") == 'pc1,pc2,pc3', 5),
              "the server's news: tabcat's data moved on, told to each of its connections (head)")
        ep.click('#disconnect')
        until(lambda: 'disconnected' in ep.inner_text('#out'))
        check(ep.evaluate('serverConnection()') is None and page.evaluate("fetch('/api/core/admin/tokens').then((r) => r.json())")['tokens'] == [], 'disconnected: forgotten, and its token ended on the server')
        ctx.close()
finally:
    server.terminate()

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
