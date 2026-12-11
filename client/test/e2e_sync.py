"""@corecat/client's sync engine in Chromium, against a corecat server: two browsers of one account (two contexts: storage of their own,
as two devices), a toy app's data (a list of words) kept the same in both through the hub.
  - a browser with data of its own before it was ever connected: its data goes to the server first (`first`)
  - the other takes it; a change in one reaches the other at once, told on the bus (no looking every minute)
  - a change made while the server is down waits, kept, and goes once it's back; the other has it then
  - a browser new to the account starts from the whole copy sent now and then (copyEvery), not from every change
Run from corecat/: npm run test:client (builds client/test, then e2e.py and this)."""
import json, os, pathlib, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
CORECAT = HERE.parents[1]
STATIC, SERVER = 8776, 8777
SITE = 'csw.localhost'
HUB = f'http://hub.{SITE}:{STATIC}'
SRV = f'http://127.0.0.1:{SERVER}'
APP = f'http://tabcat.{SITE}:{STATIC}/sync/'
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
    page.goto(APP); page.wait_for_function('!!window.s')
    page.evaluate('s.ready()')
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
    page.wait_for_function('!!window.s')
    return page.evaluate('s.ready()')


def s(page, js):
    return page.evaluate(js)


static = subprocess.Popen([sys.executable, '-m', 'http.server', str(STATIC), '--bind', '127.0.0.1'], cwd=HERE / 'dist', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
server = start_server()
try:
    urllib.request.urlopen(urllib.request.Request(f'{SRV}/api/core/setup', data=json.dumps({'username': 'boss', 'password': 'correct horse'}).encode(), headers={'Content-Type': 'application/json'}))
    with sync_playwright() as p:
        browser = launch(p)
        one, two = browser.new_context(), browser.new_context()

        # ---------- the first browser: data of its own, then connected: it goes to the server first ----------
        X = open_app(one)
        s(X, "s.add('apple'); s.add('bread')")
        check(s(X, 's.status()') == 'none' and s(X, 's.words()') == ['apple', 'bread'], 'a browser not connected: its data its own (web only)')
        st = connect(X)
        check(st['server'] == SRV, f'connected ({st["server"]})')
        check(s(X, 's.start(3)') in ('synced', 'sending'), 'sync started')
        there = until(lambda: s(X, 's.state()')['snapshot'], 5)
        check(there and there['body'] == {'words': ['apple', 'bread']}, f"its data, never synced before, went to the server first, as a whole copy ({there})")

        # ---------- the second browser: takes it; changes go both ways at once (told on the bus) ----------
        Y = open_app(two)
        s(Y, "s.add('cherry')")  # (data of its own too: the account has data already, so the server's wins, as in tabcat)
        connect(Y)
        s(Y, 's.start(3)')
        check(until(lambda: s(Y, 's.words()') == ['apple', 'bread'], 5), f"the other browser: the account's data in place of its own ({s(Y, 's.words()')})")
        check(until(lambda: s(Y, 's.status()') == 'synced', 5), 'synced')
        t0 = time.time()
        s(X, "s.add('date')")
        check(until(lambda: 'date' in s(Y, 's.words()'), 5), 'a change in one browser: in the other')
        check(time.time() - t0 < 4, f'at once, told on the bus ({time.time() - t0:.1f}s; not looking every minute: every is 10 minutes here)')
        s(Y, "s.add('egg')")
        check(until(lambda: s(X, 's.words()') == ['apple', 'bread', 'date', 'egg'], 5), f"and back ({s(X, 's.words()')})")

        # ---------- the server down: a change waits, kept; it goes once the server's back ----------
        server.terminate(); server.wait(10)
        s(X, "s.add('fig')")
        check(until(lambda: s(X, 's.status()') == 'offline', 5), 'the server down: offline')
        kept = s(X, 's.kept()')
        check([p['body'] for p in kept['pending']] == [{'add': 'fig'}], f'the change kept here, waiting ({kept["pending"]})')
        check(json.loads(s(X, "localStorage.getItem('toy:kept')"))['pending'][0]['body'] == {'add': 'fig'}, '(kept where the app keeps it: through a reload too)')
        server = start_server()
        check(until(lambda: s(X, 's.status()') == 'synced', 30), 'the server back: sent, synced (the bus back, not the next try)')
        check(until(lambda: 'fig' in s(Y, 's.words()'), 10), 'and the other browser has it')

        # ---------- a browser new to the account: from the whole copy (copyEvery 3), not every change ----------
        there = s(X, 's.state()')
        check(there['snapshot']['seq'] >= 3 and there['snapshot']['body']['words'][:3] == ['apple', 'bread', 'date'], f"a whole copy sent now and then (seq {there['snapshot']['seq']})")
        Z = open_app(browser.new_context())
        connect(Z)
        s(Z, 's.start(3)')
        check(until(lambda: sorted(s(Z, 's.words()')) == sorted(s(X, 's.words()')), 5), f"a third browser: the same data ({s(Z, 's.words()')})")
        check(s(Z, 's.kept()')['seq'] == s(X, 's.kept()')['seq'], 'caught up to the same change')
        browser.close()
finally:
    server.terminate(); static.terminate()

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
