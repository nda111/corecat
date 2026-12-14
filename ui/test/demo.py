"""Parts of @corecat/ui in Chromium, in the demo (ui/demo, built here to a temporary folder):
- Back, with the drawer's own useBack and an app's beside it (one step of history between them): an app's panel open with the drawer
  shut keeps its step; Back closes the latest open first (the drawer over the panel), then the other, then leaves the page.
- A right-click menu whose choice takes away the row it was opened on (inside AnimatePresence, removed at once or a little later, as an
  answer from a server): nothing of the menu left in the page.
Run from corecat/: npm run test -w @corecat/ui"""
import functools, http.server, os, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
UI = HERE.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
out = tempfile.mkdtemp(prefix='corecat-demo-')
subprocess.run(['npx', 'vite', 'build', 'demo', '--outDir', out, '--emptyOutDir'], cwd=UI, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=out))
threading.Thread(target=srv.serve_forever, daemon=True).start()
HOME = f'http://127.0.0.1:{srv.server_port}/'
failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(CHROME))
    # ---------- Back ----------
    pg = b.new_page()
    pg.goto('about:blank'); pg.goto(HOME); pg.wait_for_selector('#panel-open')
    pg.click('#panel-open'); time.sleep(.6)
    check(pg.evaluate("history.state?.['corecat-over'] === true"), "an app's panel open, the drawer shut beside it: its step of history kept")
    pg.go_back(); time.sleep(.6)
    check(pg.locator('#panel').count() == 0 and pg.url.startswith(HOME), 'Back: the panel closed, the page still there')
    pg.click('#panel-open'); time.sleep(.4); pg.click('#drawer-open'); time.sleep(.6)
    pg.go_back(); time.sleep(.8)
    check(pg.locator('#panel').count() == 1 and pg.locator('[data-drawer]').count() == 0, 'the panel, then the drawer: Back closes the drawer (the latest) first')
    pg.go_back(); time.sleep(.6)
    check(pg.locator('#panel').count() == 0 and pg.url.startswith(HOME), '...then the panel, the page still there')
    pg.go_back(); time.sleep(.6)
    check(pg.url == 'about:blank', '...then Back leaves the page')
    # ---------- a menu taking away its own row ----------
    for wait in (0, 60, 250):
        pg = b.new_page(); pg.goto(f'{HOME}?wait={wait}'); pg.wait_for_selector('#demo-removable')
        for r in ('Second', 'First'):
            pg.click(f'[data-row={r}]', button='right'); pg.wait_for_selector('[role=menu][data-state=open]')
            pg.get_by_role('menuitem', name='Remove').click(); time.sleep(.4 + wait / 1000)
        left = pg.evaluate("[...document.querySelectorAll('[role=menu]')].length")
        check(left == 0 and pg.locator('#demo-removable [data-row]').all_text_contents() == ['Third'], f'a menu taking away its own row ({wait} ms later): nothing of it left ({left})')
        pg.close()
    b.close()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
