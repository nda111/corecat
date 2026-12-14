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
            pg.click(f'[data-row={r}] button')  # (pressed first: it has the focus, as a row gone into)
            pg.click(f'[data-row={r}] button', button='right'); pg.wait_for_selector('[role=menu][data-state=open]')
            pg.get_by_role('menuitem', name='Remove').click(); time.sleep(.4 + wait / 1000)
        left = pg.evaluate("[...document.querySelectorAll('[role=menu]')].length")
        if left: print('  focus on:', pg.evaluate("document.activeElement?.outerHTML.slice(0, 120)"))
        check(left == 0 and pg.locator('#demo-removable [data-row]').all_text_contents() == ['Third'], f'a menu taking away its own row ({wait} ms later): nothing of it left ({left})')
        pg.close()
    # ---------- a dialog closing: its title as it was till it's gone ----------
    pg = b.new_page(); pg.goto(HOME)
    pg.click('#demo-node-share'); pg.wait_for_selector('#node-share-title'); time.sleep(.4)
    before = pg.text_content('#node-share-title')
    seen = pg.evaluate('''() => new Promise((done) => {
        const out = []; const t0 = performance.now()
        const tick = () => { const el = document.querySelector('#node-share-title'); out.push(el ? el.textContent : null); if (el && performance.now() - t0 < 800) requestAnimationFrame(tick); else done(out) }
        document.querySelector('#node-share-close').click(); requestAnimationFrame(tick)
    })''')
    shown = [x for x in seen if x is not None]
    check(len(shown) > 1 and set(shown) == {before}, f'the share dialog, closing (the app letting go of its name): its title as it was till gone ({len(shown)} frames, {set(shown)})')
    pg.click('#confirm-open') if pg.locator('#confirm-open').count() else pg.get_by_role('button', name='Ask').click()
    pg.wait_for_selector('#confirm'); time.sleep(.3)
    before = pg.text_content('#confirm h2')
    seen = pg.evaluate('''() => new Promise((done) => {
        const out = []; const t0 = performance.now()
        const tick = () => { const el = document.querySelector('#confirm h2'); out.push(el ? el.textContent : null); if (el && performance.now() - t0 < 800) requestAnimationFrame(tick); else done(out) }
        document.querySelector('#confirm-ok').click(); requestAnimationFrame(tick)
    })''')
    shown = [x for x in seen if x is not None]
    check(len(shown) > 1 and set(shown) == {before}, f'a confirm, answered: it fades out as it was, not gone at once ({len(shown)} frames)')
    b.close()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
