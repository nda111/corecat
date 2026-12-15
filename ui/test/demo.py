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
    # ---------- Back on a touch screen: the topmost first, what's picked too, then the page ----------
    touch = b.new_context(viewport={'width': 1100, 'height': 800}, is_mobile=True, has_touch=True)
    pg = touch.new_page(); pg.goto('about:blank'); pg.goto(HOME); pg.wait_for_selector('#picked', state='attached')
    owl = pg.get_by_text('Owls', exact=True)
    owl.scroll_into_view_if_needed(); owl.tap(); time.sleep(.5)
    check('Owls' in pg.text_content('#picked'), 'a tap picks one in a list')
    pg.locator('#demo-node-share').evaluate('e => e.click()'); pg.wait_for_selector('#node-share'); time.sleep(.5)
    pg.go_back(); time.sleep(.8)
    check(pg.locator('#node-share').count() == 0 and 'Owls' in pg.text_content('#picked'), 'Back, a dialog over it: the dialog closed, the pick kept')
    pg.go_back(); time.sleep(.8)
    check(pg.text_content('#picked') == '' and pg.url.startswith(HOME), 'Back again: the pick let go of, the page still there')
    pg.go_back(); time.sleep(.6)
    check(pg.url == 'about:blank', '...and with nothing left, Back leaves')
    touch.close()
    # ---------- ↑/↓ in a list inside a scroller ----------
    pg = b.new_page(); pg.goto(HOME); pg.wait_for_selector('#arrow-list')
    pg.locator('#arrow-list').scroll_into_view_if_needed(); pg.focus('#arrow-list')
    scroller = "document.querySelector('#arrow-list').closest('[data-slot=scroll-area-viewport], .scroll-area-viewport') || document.querySelector('#arrow-list').parentElement"
    top = lambda: pg.evaluate(f"(() => {{ let e = document.querySelector('#arrow-list'); while (e && e.scrollHeight <= e.clientHeight + 1) e = e.parentElement; return e ? e.scrollTop : -1 }})()")
    pg.keyboard.press('ArrowDown'); pg.keyboard.press('ArrowDown'); time.sleep(.5)
    check(top() == 0, f'↓ within what is in sight: only the pick moves, the list stays ({top()})')
    for _ in range(8): pg.keyboard.press('ArrowDown')
    time.sleep(.6)
    t = top()
    check(0 < t < 200 and pg.evaluate("document.querySelector('#arrow-10').getAttribute('aria-selected')") == 'true', f'↓ past what is in sight: scrolled only as far as keeps it in sight ({t})')
    pg.close()
    # ---------- a dialog on a touch screen: no keyboard by itself ----------
    phone = b.new_context(viewport={'width': 390, 'height': 800}, is_mobile=True, has_touch=True)
    pg = phone.new_page(); pg.goto(HOME); pg.wait_for_selector('#demo-node-share')
    pg.locator('#demo-node-share').evaluate('e => e.click()'); pg.wait_for_selector('#node-share'); time.sleep(.5)
    tag = pg.evaluate("document.activeElement && (document.activeElement.tagName + (document.activeElement.id ? '#' + document.activeElement.id : ''))")
    check(not tag.startswith('INPUT') and pg.evaluate("document.querySelector('#node-share').contains(document.activeElement)"), f'on a phone, a dialog opened: no text field takes the focus (the keyboard stays down) ({tag})')
    pg.locator('#node-share-user').evaluate('e => e.focus()'); time.sleep(.2)
    check(pg.evaluate("document.activeElement.id") == 'node-share-user', '...the field, given the focus (a tap): it types')
    pg.keyboard.press('Escape'); time.sleep(.4)
    pg.locator('#demo-late-open').evaluate('e => e.click()'); pg.wait_for_selector('#late-field'); time.sleep(.5)
    tag = pg.evaluate("document.activeElement && (document.activeElement.tagName + '#' + document.activeElement.id)")
    check(not tag.startswith(('INPUT', 'TEXTAREA')), f"...a field's own autoFocus, at once or drawn a moment later: no keyboard either ({tag})")
    phone.close()
    desk = b.new_page(); desk.goto(HOME); desk.click('#demo-node-share'); desk.wait_for_selector('#node-share'); time.sleep(.4)
    check(desk.evaluate("document.activeElement.id") == 'node-share-user', 'with a mouse and keys: the first field, as before')
    # ---------- a grid 1 → 2 a row: those coming into the page glide too ----------
    pg = b.new_page(); pg.goto(HOME); pg.wait_for_selector('#glide-cols')
    pg.locator('#glide-cols').scroll_into_view_if_needed(); time.sleep(.3)
    check(pg.locator('[data-g=g20]').count() == 0, '(one row each: g20, far below, not in the page)')
    pg.click('#glide-cols')
    first = pg.evaluate("new Promise((done) => requestAnimationFrame(() => { const li = document.querySelector('[data-g=g20]')?.closest('li'); done(li ? li.getBoundingClientRect().top : null) }))")
    time.sleep(1)
    last = pg.evaluate("document.querySelector('[data-g=g20]').closest('li').getBoundingClientRect().top")
    check(first is not None and first - last > 50, f'two a row: g20, come into the page, glides up from where it was ({first} → {last})')
    pg.close()
    b.close()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
