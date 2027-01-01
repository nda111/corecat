"""Parts of @corecat/ui in Chromium, in the demo (ui/demo, built here to a temporary folder):
- Back, with the drawer's own useBack and an app's beside it (one step of history between them): an app's panel open with the drawer
  shut keeps its step; Back closes the latest open first (the drawer over the panel), then the other, then leaves the page.
- A right-click menu whose choice takes away the row it was opened on (inside AnimatePresence, removed at once or a little later, as an
  answer from a server): nothing of the menu left in the page.
- A choice's marks (ChoiceMenu): small signs at its end, in one column, each said and told; a disabled one keeps them.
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
    check(pg.evaluate("history.state?.['corecat-over'] > 0"), "an app's panel open, the drawer shut beside it: its step of history kept")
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
    check(pg.evaluate('location.href') == 'about:blank', '...and with nothing left, Back leaves')  # (pg.url isn't told of a history.go to another page)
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
    # ---------- a ScrollArea both ways ----------
    pg = b.new_page(); pg.goto(HOME); pg.locator('#both-ways').scroll_into_view_if_needed(); time.sleep(.3)
    pg.locator('#both-ways').hover(position={'x': 60, 'y': 60}); time.sleep(.4)
    bars = lambda: pg.evaluate("""(() => { const s = document.querySelector('#both-ways').closest('[data-scroller]'); return [...s.parentElement.querySelectorAll(':scope > [data-scroll-thumb]')].map((t) => [t.dataset.axis || 'y', t.hidden, t.dataset.shown, t.offsetLeft]).concat([[s.scrollLeft, s.scrollTop, getComputedStyle(s).scrollbarWidth]]) })()""")
    was = bars()
    check([x[:3] for x in was[:2]] == [['y', False, 'true'], ['x', False, 'true']] and was[2][2] == 'none', f"a ScrollArea sideways: our slim bars both ways, not the browser's ({was})")
    pg.mouse.wheel(60, 0); time.sleep(.5); now = bars()
    check(now[2][0] > 0 and now[2][1] == 0 and now[1][3] > was[1][3], f'...turned sideways it goes, its bar with it ({now})')
    pg.mouse.wheel(0, 60); time.sleep(.5)
    check(bars()[2][1] > 0 and bars()[2][0] == now[2][0], '...and up and down as before')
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
    # ---------- before the account leaves: the app's own, waited for (no hub here: its page is opened instead) ----------
    for leave in ('no', 'yes'):
        pg = b.new_page(viewport={'width': 1100, 'height': 900})
        pg.add_init_script("window.__opened = 0; window.open = () => { window.__opened++; return null }")
        pg.goto(f'{HOME}?leave={leave}'); gone = []
        pg.route(lambda u: '/connect' in u, lambda r: (gone.append(r.request.url), r.fulfill(status=204)))  # (no hub here: to its /connect; 204: the page stays)
        pg.click('#btn-account'); pg.wait_for_selector('#account-switch')
        pg.click('#account-switch'); time.sleep(.15)
        check(pg.locator('#account-switch').is_disabled() and not gone, 'switching account: the app asked first, and waited for')
        pg.wait_for_function("window.__left?.includes('done')"); pg.wait_for_timeout(800)
        check(len(gone) == (leave == 'yes'), f'...it says {leave}: {"off to switch" if gone else "the account stays"}')
        if leave == 'no':
            pg.click('#account-disconnect'); pg.click('#confirm-ok'); time.sleep(1)
            check(pg.locator('#account-switch').count() == 1 and pg.evaluate('__opened') == 0 and pg.evaluate('__left').count('done') == 2, 'disconnecting: the same')
        pg.close()
    # ---------- how see-through what's carried is: the app's say, kept as it lands ----------
    for want, css in ((.6, ''), (.3, ':root { --lifted-opacity: .3 }')):
        pg = b.new_page(viewport={'width': 1100, 'height': 900}); pg.goto(HOME)
        if css: pg.add_style_tag(content=css)
        pg.click('#list-dialog-open'); pg.wait_for_selector('#list-in-dialog'); time.sleep(.4)
        r = pg.locator('#list-in-dialog [data-key=One]').bounding_box()
        # (as motion leaves its elements: an opacity of their own, which isn't the copy's)
        pg.evaluate("document.querySelector('#list-in-dialog [data-key=One]').style.opacity = '1'")
        pg.mouse.move(r['x'] + 40, r['y'] + 8); pg.mouse.down()
        pg.mouse.move(r['x'] + 50, r['y'] + 60, steps=8); time.sleep(.3)
        held = pg.evaluate("+getComputedStyle(document.querySelector('.corecat-lifted')).opacity")
        pg.evaluate("() => { const a = Element.prototype.animate; window.__from = []; Element.prototype.animate = function (k, o) { if (this.classList.contains('corecat-lifted')) window.__from.push(k[0].opacity); return a.call(this, k, o) } }")
        pg.mouse.up(); time.sleep(.5)
        starts = pg.evaluate('__from')
        check(abs(held - want) < .01 and starts and all(abs(x - want) < .01 for x in starts), f'carried at {want}, and lands from there ({held}, {starts})')
        pg.close()
    # ---------- a box drawn, wandering over none, one and many: only it and what it covers change ----------
    pg = b.new_page(viewport={'width': 1200, 'height': 900}); pg.goto(HOME)
    first = pg.locator('[data-pick=words]').first; ul = first.locator('xpath=..'); ul.scroll_into_view_if_needed(); time.sleep(.3)
    lb = ul.bounding_box(); rows = [r.bounding_box() for r in ul.locator('[data-pick=words]').all()]
    first.click(); time.sleep(.3)
    pg.evaluate('''() => { window.__seen = []; window.__marks = []; new MutationObserver((l) => l.forEach((m) => __seen.push(document.querySelector('#picked-bar').dataset.n))).observe(document.querySelector('#picked-bar'), { attributes: true, childList: true, characterData: true, subtree: true })
      new MutationObserver(() => __marks.push(document.documentElement.hasAttribute('data-boxing'))).observe(document.documentElement, { attributes: true, attributeFilter: ['data-boxing'] }) }''')
    x0, y0 = lb['x'] + 60, lb['y'] + lb['height'] - 3
    empty = y0 > rows[-1]['y'] + rows[-1]['height']
    pg.mouse.move(x0, y0); pg.mouse.down(); sizes, over = [], []
    for y in (rows[-1]['y'] + 10, y0 - 5, rows[0]['y'] + 4, rows[-1]['y'] + 10, y0 + 40, rows[0]['y'] + 4):
        pg.mouse.move(x0 + 30, y, steps=3)
        r = pg.locator('.corecat-marquee').bounding_box(); over.append(abs(r['height'] - abs(y - y0)) < 1.5)
        sizes.append(ul.locator('[data-picked]').count())
    mid = pg.evaluate("[__seen.length, __marks.length, document.documentElement.hasAttribute('data-boxing'), document.querySelector('#picked-bar').dataset.n, document.querySelectorAll('[data-pick=words]:hover').length, getComputedStyle(document.querySelector('[data-pick=words]')).transitionDuration]")
    check(empty and min(sizes) == 0 and 1 in sizes and max(sizes) > 1 and all(over), f'a box wandering: none, one and many covered, always from the press to the pointer ({sizes})')
    check(mid[:5] == [0, 1, True, '1', 0] and set(mid[5].replace(' ', '').split(',')) == {'0s'}, f'...what hangs on the count stays as at the press, nothing is hovered, what is covered shows at once ({mid})')
    pg.mouse.up(); time.sleep(.3)
    check(pg.evaluate("[__marks, document.querySelector('#picked-bar').dataset.n]") == [[True, False], str(len(rows))], '...let go: the sign gone, and it settles once')
    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x0 + 30, rows[-1]['y'] + 5, steps=4); part = ul.locator('[data-picked]').count()
    pg.keyboard.press('Escape'); time.sleep(.2)
    after = [ul.locator('[data-picked]').count(), pg.locator('.corecat-marquee').count(), pg.evaluate("document.documentElement.hasAttribute('data-boxing')")]
    pg.mouse.move(x0 + 40, rows[0]['y'] + 4, steps=3); pg.mouse.up(); time.sleep(.2)
    check(part == 1 and after == [len(rows), 0, False] and ul.locator('[data-picked]').count() == len(rows), f'Escape while drawing: what was picked before, put back, and it stays so ({part}, {after})')
    first.click(); time.sleep(.2)
    check(ul.locator('[data-picked]').count() == 1, '...and the next click is a click')
    pg.close()
    # ---------- My files in an app: the shelf, and picking from it ----------
    pg = b.new_page(viewport={'width': 1100, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(HOME); shelf = pg.locator('[data-drive-view]').first; shelf.scroll_into_view_if_needed()
    names = lambda at: [x.get_attribute('data-drive-node') for x in at.locator('[data-drive-place=here] [data-drive-node]:not([data-leaving])').all()]
    where = lambda at: at.locator('[data-drive-path] button, [data-drive-path] .italic').all_text_contents()
    shelf.locator('[data-drive-node]').first.wait_for()
    check(names(shelf) == ['AppData', 'Papers', 'A secret.pdf', 'car check.pdf'], f'the shelf: folders first, only the PDFs, a locked name opened ({names(shelf)})')
    shelf.locator('[data-drive-node=Papers]').dblclick(); shelf.locator('[data-drive-node="Paper 1.pdf"]').wait_for(); time.sleep(.5)  # (the one gone from, gone)
    check(where(shelf) == ['My files', 'Papers'] and names(shelf)[1:] == ['Paper 1.pdf', 'Paper 2.pdf', 'Paper 10.pdf'], f'gone into, by name as numbers go ({names(shelf)})')
    shelf.locator('[data-drive-node="Paper 2.pdf"]').dblclick(); time.sleep(.1)
    check(pg.locator('#drive-said').text_content() == 'open Paper 2.pdf', 'a file opened by a double click')
    shelf.get_by_role('radio', name='Icons').click(); pg.wait_for_function("document.querySelectorAll('[data-drive-thumb]').length === 3")
    check(True, 'as icons: their small pictures')
    shelf.get_by_role('radio', name='List').click()
    shelf.locator('input').fill('paper'); shelf.locator('[data-drive-node="Paper 1.pdf"]', has_text='My files / Papers').wait_for(); time.sleep(.5)
    check(len(names(shelf)) == 3 and 'My files / Papers' in shelf.inner_text(), 'searched: what is found, with where it is')
    shelf.locator('input').fill(''); shelf.locator('[data-drive-path]').wait_for()
    pg.click('#drive-file'); d = pg.locator('#drive-pick'); d.locator('[data-drive-node="car check.pdf"]').wait_for(); time.sleep(.3)
    check(d.locator('#drive-pick-ok').is_disabled(), 'choosing: nothing picked, its button off')
    d.locator('[data-drive-node="car check.pdf"]').click(); d.locator('[data-drive-node="A secret.pdf"]').click(modifiers=['Control'])
    d.locator('#drive-pick-ok').click(); d.wait_for(state='detached')
    check(pg.evaluate('__drive').count('pick car check.pdf read') == 1 and 'car check.pdf' in pg.locator('#drive-said').text_content(), '...two picked, both the app\'s to read now')
    # (a place not there yet: said, and made as it's saved)
    pg.click('#drive-save'); d.locator('.italic').wait_for(); time.sleep(.3)
    check(where(d) == ['My files', 'AppData', 'bibcat', 'PDFs'] and 'mkdir PDFs' not in pg.evaluate('__drive'), f'saving: starts at its folder, not made yet ({where(d)})')
    d.locator('#drive-pick-ok').click(); d.wait_for(state='detached')
    check(pg.locator('#drive-said').text_content() == 'PDFs/Paper 1.pdf parent name' and 'mkdir PDFs' in pg.evaluate('__drive'), '...made as it is saved')
    pg.click('#drive-save'); d.locator('[data-drive-path] button', has_text='My files').wait_for(); time.sleep(.3)
    d.locator('[data-drive-path] button', has_text='My files').click(); d.locator('[data-drive-node=Papers]').dblclick()
    pg.wait_for_function("document.querySelector('#drive-pick [data-drive-path]').textContent.includes('Papers')")
    d.locator('#drive-pick-lock').click()
    d.locator('#drive-pick-ok').click(); d.locator('#drive-pick-clash').wait_for()
    check('earlier versions are deleted' in d.locator('#drive-pick-clash').inner_text(), 'to be locked, a name taken: what a new version would delete, said')
    pg.screenshot(path=os.environ.get('DRIVE_SHOT', out + '/clash.png'))
    d.locator('#drive-pick-version').click(); d.wait_for(state='detached')
    check(pg.locator('#drive-said').text_content() == 'Papers/Paper 1.pdf (version) locked replace base' and 'pick Paper 1.pdf write' in pg.evaluate('__drive'), 'a name taken: asked, and a new version of that file')
    pg.click('#drive-move'); d.locator('[data-drive-node=AppData]').wait_for(); time.sleep(.3)
    check(names(d) == ['AppData'] and d.locator('#drive-pick-ok').is_disabled(), 'moving: not into itself, nor where it is already')
    d.locator('[data-drive-node=AppData]').click(); d.locator('#drive-pick-ok').click(); d.wait_for(state='detached')
    check(d.locator('#drive-pick-lock').count() == 0 and pg.locator('#drive-said').text_content() == 'AppData', '...into the folder picked, not gone into')
    pg.click('#drive-move'); d.wait_for(); time.sleep(.4); pg.keyboard.press('Escape'); d.wait_for(state='detached')
    check(pg.locator('#drive-said').text_content() == 'called off' and not errs, f'Escape: called off ({errs})')
    pg.close()
    # (a finger: a tap goes in, and opens; in the dialog it picks; Back goes up a folder)
    ctx = b.new_context(viewport={'width': 1100, 'height': 900}, is_mobile=True, has_touch=True); pg = ctx.new_page(); pg.goto(HOME)
    shelf = pg.locator('[data-drive-view]').first; shelf.locator('[data-drive-node=Papers]').tap(); shelf.locator('[data-drive-node="Paper 1.pdf"]').tap(); time.sleep(.2)
    check(pg.locator('#drive-said').text_content() == 'open Paper 1.pdf', 'a tap: into a folder, and a file opened')
    pg.go_back(); shelf.locator('[data-drive-node="car check.pdf"]').wait_for(); time.sleep(.5)
    check(where(shelf) == ['My files'] and pg.url.startswith(HOME), 'Back: up a folder, the page still there')
    pg.locator('#drive-file').tap(); d = pg.locator('#drive-pick'); d.locator('[data-drive-node="car check.pdf"]').tap(); time.sleep(.2)
    check(d.locator('[data-picked]').count() == 1 and d.locator('#drive-pick-ok').is_enabled(), '...in the dialog, a tap picks')
    ctx.close()
    # ---------- a choice's marks ----------
    pg = b.new_page(); pg.goto(HOME); pg.wait_for_selector('#choice-open')
    pg.click('#choice-open'); pg.wait_for_selector('[role=menuitemradio]'); time.sleep(.3)
    rows = pg.locator('[role=menuitemradio]')
    said = rows.nth(1).locator('[data-mark]').evaluate_all("ms => ms.map(m => [m.getAttribute('role'), m.getAttribute('aria-label'), m.title])")
    check(said == [['img', 'Sees pictures', 'Sees pictures'], ['img', 'Makes pictures', 'Makes pictures']], f"a choice's marks: in their order, each said and told ({said})")
    ends = rows.evaluate_all("rs => rs.map(r => { const m = r.querySelector('[data-marks]').getBoundingClientRect(), b = r.getBoundingClientRect(); return [Math.round(m.left), Math.round(b.right - m.right)] })")
    check(len({e[0] for e in ends}) == 1 and all(e[1] < 40 for e in ends), f'at the rows\' end, in one column, the chosen one too, an empty place kept ({ends})')
    img = rows.evaluate_all("rs => rs.slice(0, 2).map(r => Math.round([...r.querySelectorAll('[data-mark]')].find(m => m.ariaLabel === 'Makes pictures').getBoundingClientRect().left))")
    check(img[0] == img[1], f'the same sign in the same place in each ({img})')
    off = rows.nth(2)
    cut = off.locator('span').first.evaluate("e => e.scrollWidth > e.clientWidth")
    check(off.get_attribute('data-disabled') == '' and off.locator('[data-mark]').count() == 1 and off.locator('[data-mark]').is_visible(), 'a disabled one: its marks shown')
    off.click(force=True); time.sleep(.3)
    check(pg.inner_text('#choice-open').strip().endswith('date'), 'a disabled one: not chosen by a click')
    off.locator('[data-mark]').hover(); time.sleep(.6)
    tip = pg.evaluate("[...document.querySelectorAll('[data-tooltip]')].filter(t => t.matches(':popover-open')).map(t => t.textContent).join('|')")
    check('Sees pictures' in tip, f"a disabled one's mark: told as the pointer rests on it ({tip!r})")
    pg.keyboard.press('Escape'); pg.close()

    # ---------- changing text: in pieces while it changes, then the text itself (1.12.0) ----------
    pg = b.new_page(); pg.goto(HOME); pg.wait_for_selector('#changing-go')
    look = "(() => { const e = document.querySelector('#changing'); return { pieces: e.querySelectorAll('[aria-hidden] span').length, text: e.textContent } })()"
    still = pg.evaluate(look)
    pg.click('#changing-go'); time.sleep(.12)
    mid = pg.evaluate(look)
    time.sleep(1.2)
    after = pg.evaluate(look)
    found = pg.get_by_text('Notes on attention', exact=True).count()
    check(still == {'pieces': 0, 'text': 'New chat'} and mid['pieces'] > 0 and after == {'pieces': 0, 'text': 'Notes on attention'} and found == 1,
          f"changing text: one piece of text when still, letters gliding as it changes, then found by its text ({still}, {mid}, {after}, {found})")
    pg.close()

    # ---------- toasts clear of the app's own at the bottom (1.12.0: data-corecat-toasts-above) ----------
    pg = b.new_page(viewport={'width': 1400, 'height': 860})
    pg.goto(HOME); pg.wait_for_selector('#toast-undo')
    def toast_foot():
        pg.locator('button', has_text='Show a toast').click()
        pg.wait_for_selector('[data-sonner-toast]'); time.sleep(.6)
        return pg.evaluate("Math.round(Math.max(...[...document.querySelectorAll('[data-sonner-toast]')].map(t => t.getBoundingClientRect().bottom)))")
    plain = toast_foot()
    pg.evaluate("(() => { const d = document.createElement('div'); d.id = 'composer'; d.setAttribute('data-corecat-toasts-above', ''); "
                "Object.assign(d.style, { position: 'fixed', left: '0', right: '0', bottom: '0', height: '140px', pointerEvents: 'none' }); document.body.append(d) })()")
    time.sleep(.3)
    over = toast_foot()
    pg.evaluate("document.getElementById('composer').style.height = '220px'"); time.sleep(.4)
    grown = toast_foot()
    pg.evaluate("document.getElementById('composer').remove()"); time.sleep(.4)
    back = toast_foot()
    check(plain == 860 - 52 and over <= 860 - 140 - 8 and grown <= 860 - 220 - 8 and back == 860 - 52,
          f"toasts: 52px from the foot; above a field marked data-corecat-toasts-above, as it grows; back down once it's gone ({plain}, {over}, {grown}, {back})")
    pg.close()
    b.close()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
