"""The window on My files (@corecat/ui/drive) in Chromium, in the demo: dbcat's colours in any app's page, a folder made in the list, a
name changed where it is, deleted by its menu and by keys. Run from corecat/: npm run test -w @corecat/ui
DRIVE_SHOTS=<folder>: pictures of it, in pdfcat's and bibcat's pages, light and dark."""
import functools, http.server, os, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

UI = pathlib.Path(__file__).resolve().parent.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
out = tempfile.mkdtemp(prefix='corecat-drive-')
subprocess.run(['npx', 'vite', 'build', 'demo', '--outDir', out, '--emptyOutDir'], cwd=UI, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=out))
threading.Thread(target=srv.serve_forever, daemon=True).start()
HOME = f'http://127.0.0.1:{srv.server_port}/'
failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: failed.append(msg)


css = lambda l, k: l.evaluate("(e, k) => getComputedStyle(e)[k]", k)
BLUE, WHITE = {'light': 'rgb(29, 95, 191)', 'dark': 'rgb(122, 169, 238)'}, {'light': 'rgb(255, 255, 255)', 'dark': 'rgb(44, 42, 48)'}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(CHROME))

    def page(query='?', **how):
        ctx = b.new_context(**{'viewport': {'width': 1000, 'height': 900}, **how}); pg = ctx.new_page(); pg.errs = []
        pg.on('pageerror', lambda e: pg.errs.append(str(e))); pg.on('console', lambda m: m.type in ('error', 'warning') and pg.errs.append(m.text))
        pg.goto(HOME + query); pg.wait_for_selector('[data-drive-view]')
        return pg

    said = lambda pg: pg.evaluate('__drive')
    names = lambda d: d.locator('[data-drive-node]:not(.corecat-lifted)').evaluate_all('(all) => all.map((x) => x.dataset.driveNode)')

    # ---------- colours: dbcat's, in any app's page; the app's behind as they were
    for app, theme in (('pdfcat', 'light'), ('bibcat', 'dark'), ('tabcat', 'light')):
        pg = page(f'?app={app}&mode={theme}'); mine = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--primary')")
        pg.click('#drive-save'); d = pg.locator('#drive-pick'); d.locator('.italic').wait_for(); time.sleep(.4)
        d.locator('[data-drive-path] button', has_text='My files').click(); d.locator('[data-drive-node=Papers]').wait_for(); time.sleep(.3)
        check(css(d.locator('h2 svg'), 'color') == BLUE[theme], f'{app}, {theme}: the window in dbcat\'s blue, its logo by the title')
        check(all(css(d.locator(x), 'backgroundColor') == WHITE[theme] for x in ('#drive-pick-name', 'label input[data-slot=input][placeholder]')), '...the boxes to write in white (dark: lighter)')
        d.locator('[data-drive-node=Papers]').click(button='right'); menu = pg.locator('[role=menu]'); menu.wait_for(); time.sleep(.3)
        check(css(menu, '--x') is None and menu.evaluate("(e) => { const s = document.createElement('i'); s.style.color = 'var(--primary)'; e.append(s); const c = getComputedStyle(s).color; s.remove(); return c }") == BLUE[theme], '...its menu too')
        shots = os.environ.get('DRIVE_SHOTS')
        if shots and app != 'tabcat': pg.screenshot(path=f'{shots}/{app}-{theme}-menu.png')
        menu.get_by_text('Rename').click(); box = d.locator('[data-drive-naming]'); box.wait_for(); time.sleep(.35)
        check(css(d.locator('[data-drive-name-box]'), 'backgroundColor') == WHITE[theme], '...and the box of a name being changed')
        if shots and app != 'tabcat': box.fill('Papers of 2026'); pg.screenshot(path=f'{shots}/{app}-{theme}-name.png')
        pg.keyboard.press('Escape'); time.sleep(.3)
        check(d.count() == 1 and box.count() == 0 and not any(x.startswith('rename') for x in said(pg)), '...Escape in it: as it was, the window still open')
        check(pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--primary')") == mine and 'rgb(29' not in css(pg.locator('#drive-said'), 'color'), '...nothing of the app behind in another colour')
        pg.context.close()

    # ---------- a new folder, in the list at once
    pg = page(); d = pg.locator('#drive-pick'); pg.click('#drive-move'); d.locator('[data-drive-node=AppData]').wait_for(); time.sleep(.4)
    new = d.get_by_role('button', name='New folder')
    new.click(); box = d.locator('[data-drive-naming]'); box.wait_for()
    check(names(d) == ['AppData', 'New folder'] and box.evaluate('(e) => e === document.activeElement && e.value.slice(e.selectionStart, e.selectionEnd)') == 'New folder', f'New folder: in the list at once, its name picked to type over ({names(d)})')
    pg.keyboard.press('Escape'); time.sleep(.4)
    check(names(d) == ['AppData'] and not any('mkdir' in x for x in said(pg)) and d.count() == 1, 'Escape: taken away, never on the server; the window still open')
    new.click(); box.wait_for(); pg.keyboard.type('A/b'); pg.keyboard.press('Enter'); time.sleep(.2)
    check(d.locator('[role=alert]').inner_text().startswith('A name can') and box.count() == 1, 'a name not allowed: said under it, the box still open')
    box.fill('appdata'); pg.keyboard.press('Enter'); time.sleep(.3)
    check('taken' in d.locator('[role=alert]').inner_text() and box.evaluate('(e) => e === document.activeElement'), 'one taken: the same')
    box.fill(''); pg.keyboard.press('Enter'); time.sleep(.2); check('Give it a name' in d.locator('[role=alert]').inner_text(), 'none: the same')
    box.fill('Zoo'); pg.keyboard.press('Enter'); box.wait_for(state='detached'); time.sleep(.6)
    check(names(d) == ['AppData', 'Zoo'] and 'mkdir Zoo' in said(pg) and d.locator('[data-drive-node=Zoo]').get_attribute('data-picked') == '', 'Enter: made, and picked')
    new.click(); box.wait_for(); box.fill('Bee'); d.locator('h2').click(); box.wait_for(state='detached'); time.sleep(.5)
    check(names(d) == ['AppData', 'Bee', 'Zoo'], f'pressed elsewhere: kept, where it belongs among them ({names(d)})')
    new.click(); box.wait_for(); pg.keyboard.press('Enter'); box.wait_for(state='detached'); time.sleep(.3); new.click(); box.wait_for()
    check(box.input_value() == 'New folder (2)', 'one of that name there: New folder (2)')
    pg.keyboard.press('Escape'); time.sleep(.3)
    # (its button pressed while a name's still being written: that folder, made first)
    d.locator('[data-drive-node=Zoo]').dblclick(); pg.wait_for_function("document.querySelector('#drive-pick [data-drive-path]').textContent.includes('Zoo')")
    new.click(); box.wait_for(); box.fill('Inner'); d.locator('#drive-pick-ok').click(); d.wait_for(state='detached')
    check(pg.locator('#drive-said').text_content() == 'Inner' and said(pg).count('mkdir Inner') == 1, "the window's button pressed as the name's written: into that folder")
    check(not pg.errs, f'no errors ({pg.errs[:2]})')
    pg.context.close()

    # ---------- renamed where it is
    pg = page(); shelf = pg.locator('[data-drive-view]').first; shelf.scroll_into_view_if_needed()
    row = shelf.locator('[data-drive-node="car check.pdf"]'); row.click(); at = row.locator('[data-drive-name]').bounding_box()
    pg.keyboard.press('F2'); box = shelf.locator('[data-drive-naming]'); box.wait_for(); early = float(css(shelf.locator('[data-drive-name-box]'), 'opacity')); now = box.bounding_box(); time.sleep(.3)
    check(box.evaluate('(e) => e.value.slice(e.selectionStart, e.selectionEnd)') == 'car check', "F2: its name, the ending not in what's picked")
    check(abs(now['x'] - at['x']) < .6 and abs(now['y'] - at['y']) < .6 and abs(now['height'] - at['height']) < .6, f'...the letters where they were ({at}, {now})')
    check(early < 1 and css(shelf.locator('[data-drive-name-box]'), 'opacity') == '1', f'...the box fades in ({early})')
    pg.keyboard.type('d'); pg.keyboard.press('Backspace'); pg.keyboard.type('cat check'); pg.keyboard.press('Enter')
    pg.wait_for_function("document.querySelector('[data-drive-view] [data-drive-node=\"cat check.pdf\"]')"); time.sleep(.06)
    row = shelf.locator('[data-drive-node="cat check.pdf"]')
    check(row.locator('[data-drive-name] .inline-block').count() > 10, '...Enter: its letters go from the one name to the other')
    time.sleep(.9)
    check(row.locator('[data-drive-name]').inner_text() == 'cat check.pdf' and row.locator('.inline-block').count() == 0 and shelf.locator('[data-drive-name-box]').count() == 0 and 'rename car check.pdf → cat check.pdf' in said(pg), '...then the new name, in one piece, the box gone')
    check('d' not in [x.split()[0] for x in said(pg)] and not any(x.startswith('trash') for x in said(pg)), "D typed in the box is a letter")
    pg.keyboard.press('F2'); box.wait_for(); pg.keyboard.press('Enter'); time.sleep(.3); check(box.count() == 0 and sum(x.startswith('rename') for x in said(pg)) == 1, 'Enter on the same name: nothing done')
    secret = shelf.locator('[data-drive-node="A secret.pdf"]'); secret.click(button='right'); item = pg.locator('[role=menuitem]', has_text='Rename'); item.wait_for()
    check(item.get_attribute('data-disabled') == '', 'a locked name, no key given: not renamed'); pg.keyboard.press('Escape'); time.sleep(.3)

    # ---------- deleted
    row = shelf.locator('[data-drive-node="cat check.pdf"]'); row.click(button='right'); items = [x.split('\n')[0].strip() for x in pg.locator('[role=menuitem]').all_inner_texts()]
    check([x.split()[0] for x in items] == ['Open', 'Rename', 'Delete'], f"a right click: the app's own, then Rename and Delete ({items})")
    pg.locator('[role=menuitem]', has_text='Delete').click(); time.sleep(.5)
    check('trash cat check.pdf' in said(pg) and row.count() == 0 and pg.get_by_text('is in the trash').count() >= 1, 'Delete: gone from the list, to the trash, said')
    pg.get_by_role('button', name='Undo', exact=True).click(); row.wait_for(); check('restore cat check.pdf' in said(pg), 'Undo: back')
    shelf.locator('[data-drive-node=AppData]').click(); pg.keyboard.press('Delete'); pg.keyboard.press('F2'); time.sleep(.3)
    check(not any('AppData' in x for x in said(pg)) and shelf.locator('[data-drive-naming]').count() == 0, 'AppData: neither deleted nor renamed')
    shelf.locator('[data-drive-node=Papers]').dblclick(); two = shelf.locator('[data-drive-node="Paper 2.pdf"]'); two.wait_for(); two.click(); pg.keyboard.press('d')
    q = pg.locator('#drive-used'); q.wait_for(); time.sleep(.3)
    check('pdfcat: Open in a tab' in q.inner_text() and 'bibcat: used in 2' in q.inner_text() and css(q.locator('h2'), 'color') and '“Paper 2.pdf” is used elsewhere' in q.inner_text(), f'D, on one used elsewhere: asked first ({q.inner_text()!r})')
    pg.keyboard.press('Escape'); q.wait_for(state='detached'); check(two.count() == 1 and 'trash Paper 2.pdf' not in said(pg), '...called off: there still')
    # (Escape right after the question is answered, while it still fades out: the window under it closes at that one press)
    for how in ('#drive-used-cancel', 'Escape'):
        pg.click('#drive-file'); win = pg.locator('[role=dialog]', has=pg.locator('[data-drive-view]')); win.locator('[data-drive-node=Papers]').wait_for(); time.sleep(.3)
        win.locator('[data-drive-node=Papers]').dblclick(); one = win.locator('[data-drive-node="Paper 2.pdf"]'); one.wait_for(); one.click(); pg.keyboard.press('Delete'); q.wait_for(); time.sleep(.3)
        pg.evaluate("""(how) => new Promise((done) => {
          const key = () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
          how === 'Escape' ? key() : document.querySelector(how).click()
          setTimeout(() => { window.__fading = document.querySelector('#drive-used')?.dataset.state; key(); done() }, 60)
        })""", how)
        time.sleep(.6); check(pg.evaluate('__fading') == 'closed' and win.count() == 0 and q.count() == 0 and 'trash Paper 2.pdf' not in said(pg), f'answered ({how}), then Escape at once: the window closed')
        for _ in range(3):
            if win.count(): pg.keyboard.press('Escape'); time.sleep(.4)
    shelf.locator('[data-drive-node=Papers]').wait_for(state='detached')
    two.click(); pg.keyboard.press('Delete'); q.wait_for(); pg.click('#drive-used-ok'); two.wait_for(state='detached'); check('trash Paper 2.pdf' in said(pg), '...yes: to the trash')
    shelf.locator('[data-drive-node="Paper 1.pdf"]').click(); shelf.locator('[data-drive-node="Paper 10.pdf"]').click(modifiers=['Control']); pg.keyboard.press('F2'); time.sleep(.2); check(shelf.locator('[data-drive-naming]').count() == 0, 'two picked: not renamed')
    pg.keyboard.press('d'); time.sleep(.5); check('trash Paper 1.pdf' in said(pg) and 'trash Paper 10.pdf' in said(pg), '...both deleted')
    # (empty room: a new folder)
    shelf.locator('[role=listbox]').click(button='right', position={'x': 200, 'y': 140}); pg.locator('[role=menuitem]').wait_for(); check(pg.locator('[role=menuitem]').all_inner_texts()[0].startswith('New folder'), 'a right click where there are none: New folder')
    pg.locator('[role=menuitem]').click(); shelf.locator('[data-drive-naming]').wait_for(); time.sleep(.2); check(shelf.locator('[data-drive-naming]').evaluate('(e) => e === document.activeElement'), '...its name to be written')
    pg.keyboard.press('Escape'); time.sleep(.3); pg.keyboard.press('Shift+N'); shelf.locator('[data-drive-naming]').wait_for(); pg.keyboard.press('Escape'); time.sleep(.3)
    # (icons)
    shelf.get_by_role('radio', name='Icons').click(); shelf.locator('[data-drive-path] button', has_text='My files').click(); row = shelf.locator('[data-drive-node="cat check.pdf"]'); row.wait_for(); time.sleep(.4); row.click()
    at = row.locator('[data-drive-name]').bounding_box(); pg.keyboard.press('F2'); box.wait_for(); now = box.bounding_box()
    check(abs(now['y'] - at['y']) < .6 and abs((now['x'] + now['width'] / 2) - (at['x'] + at['width'] / 2)) < 1, '...as icons: the name in its place too'); pg.keyboard.press('Escape'); time.sleep(.3)
    check(not pg.errs, f'no errors ({pg.errs[:2]})')
    pg.context.close()

    # ---------- a finger: the row's ⋮
    pg = page(is_mobile=True, has_touch=True); shelf = pg.locator('[data-drive-view]').first; row = shelf.locator('[data-drive-node="car check.pdf"]'); row.scroll_into_view_if_needed(); row.get_by_role('button', name='More').tap(); pg.locator('[role=menuitem]').first.wait_for()
    check([x.strip().split()[0] for x in pg.locator('[role=menuitem]').all_inner_texts()] == ['Open', 'Rename', 'Delete'], 'a finger: in the row\'s ⋮ the same')
    pg.locator('[role=menuitem]', has_text='Rename').tap(); box = shelf.locator('[data-drive-naming]'); box.wait_for(); time.sleep(.3); check(box.evaluate('(e) => e === document.activeElement'), '...its name to be written')
    box.fill('from a phone.pdf'); pg.keyboard.press('Enter'); shelf.locator('[data-drive-node="from a phone.pdf"]').wait_for(); check(not pg.errs, f'...and kept ({pg.errs[:2]})')
    b.close()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
