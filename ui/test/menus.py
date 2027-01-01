"""Submenus in corecat's menus (components/menu-rows.tsx: ActionMenu's right-click menu, ButtonMenu's), in Chromium, in the demo
(?only=menus), and only that, as csw-studio task 07 asks:
- the rows and groups as given, a submenu with nothing in it not shown;
- by the mouse: a submenu opens on hover beside its row, a row in it runs;
- by the keys: → opens it, ← and Esc go back to its row (the menu still open), Enter runs; a submenu row's own key runs it, the
  submenu shut;
- by a finger (a long press, a tap on the button): the submenu opens in place, a Back row at its top, which goes back;
- a button's menu (ButtonMenu, ChoiceMenu) opens as a short, still touch is let go of, not as it goes down, nor held or moved.
Run from corecat/: uv run python ui/test/menus.py [folder for pictures]"""
import functools, http.server, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

UI = pathlib.Path(__file__).resolve().parent.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
out = tempfile.mkdtemp(prefix='corecat-menus-')
subprocess.run(['npx', 'vite', 'build', 'demo', '--outDir', out, '--emptyOutDir'], cwd=UI, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=out))
threading.Thread(target=srv.serve_forever, daemon=True).start()
HOME = f'http://127.0.0.1:{srv.server_port}/?only=menus'
failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


def shot(pg, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        pg.screenshot(path=str(SHOTS / f'{name}.png'))


MENU = '[role=menu]'
rows = lambda pg, sel=MENU: pg.locator(f'{sel} >> nth=0').evaluate(
    "m => { m = m.querySelector(':scope > div > [data-scroller] > [data-scroll-content] > div') ?? m; return [...m.children[0]?.matches?.('[data-menu-level]') ? m.children[0].children : m.children].map(e => e.getAttribute('role') === 'separator' ? '—' : e.textContent.trim().replace(/\\s+/g, ' ')) }")
said = lambda pg: pg.inner_text('#menu-said')

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(CHROME))
    pg = b.new_page(viewport={'width': 900, 'height': 700})
    pg.goto(HOME); pg.wait_for_selector('#menu-box')
    # ---------- the mouse ----------
    pg.click('#menu-box', button='right'); pg.wait_for_selector(MENU); time.sleep(.3)
    r = rows(pg)
    check(r == ['Open', '—', 'Rename F2', '—', 'Copy', 'Export', '—', 'Delete'], f'its rows and groups as given; a submenu with nothing in it not shown ({r})')
    shot(pg, 'menu-1-right-click')
    pg.hover('[data-sub="Export"]'); pg.wait_for_selector(f'{MENU} >> nth=1', timeout=2000); time.sleep(.3)
    check(rows(pg, f'{MENU} >> nth=1') == ['As PDF Shift+P', 'As PNG'], 'hovered: its submenu beside it, its keys shown')
    shot(pg, 'menu-2-submenu-hover')
    pg.click(f'{MENU} >> nth=1 >> text=As PNG'); time.sleep(.3)
    check(said(pg) == 'As PNG' and pg.locator(MENU).count() == 0, 'a row in it clicked: run, the menu gone')
    # ---------- the keys ----------
    pg.click('#menu-box', button='right'); pg.wait_for_selector(MENU); time.sleep(.2)
    for _ in range(6):
        if pg.evaluate("document.activeElement.dataset.sub") == 'Export':
            break
        pg.keyboard.press('ArrowDown'); time.sleep(.05)
    check(pg.evaluate("document.activeElement.dataset.sub") == 'Export', f'the keys down to "Export" ({pg.evaluate("document.activeElement.outerHTML.slice(0, 90)")})')
    pg.keyboard.press('ArrowRight'); time.sleep(.3)
    check(pg.locator(MENU).count() == 2 and pg.evaluate("document.activeElement.textContent.trim()").startswith('As PDF'), '→: its submenu, its first row')
    pg.keyboard.press('ArrowLeft'); time.sleep(.3)
    check(pg.locator(MENU).count() == 1 and pg.evaluate("document.activeElement.dataset.sub") == 'Export', '←: back to its row')
    pg.keyboard.press('ArrowRight'); time.sleep(.3); pg.keyboard.press('Escape'); time.sleep(.3)
    check(pg.locator(MENU).count() == 1 and pg.evaluate("document.activeElement.dataset.sub") == 'Export', 'Esc in it: back to its row, the menu still open')
    pg.keyboard.press('Escape'); time.sleep(.4)
    for wait in (0, .05):
        pg.click('#menu-box', button='right'); pg.wait_for_selector(MENU); time.sleep(.3)
        pg.click('[data-sub="Export"]'); time.sleep(wait); pg.keyboard.press('Escape'); time.sleep(.4)
        n = pg.locator(MENU).count()
        pg.keyboard.press('Escape'); time.sleep(.4)
        check(n == 1 and pg.locator(MENU).count() == 0, f'its row clicked, Esc {int(wait * 1000)} ms after: the submenu shut, then the menu ({n})')
    pg.click('#menu-box', button='right'); pg.wait_for_selector(MENU); time.sleep(.2)
    for _ in range(6):
        if pg.evaluate("document.activeElement.dataset.sub") == 'Export':
            break
        pg.keyboard.press('ArrowDown'); time.sleep(.05)
    pg.keyboard.press('ArrowRight'); time.sleep(.3); pg.keyboard.press('ArrowDown'); pg.keyboard.press('Enter'); time.sleep(.3)
    check(said(pg) == 'As PNG', 'Enter: its row run')
    pg.click('#menu-box', button='right'); pg.wait_for_selector(MENU); time.sleep(.2)
    pg.keyboard.press('Shift+P'); time.sleep(.3)
    check(said(pg) == 'As PDF' and pg.locator(MENU).count() == 0, "a submenu row's own key, the submenu shut: run")
    # ---------- the button's menu, by the mouse ----------
    pg.click('#menu-button'); pg.wait_for_selector(MENU); time.sleep(.2)
    pg.hover('[data-sub="Export"]'); pg.wait_for_selector(f'{MENU} >> nth=1', timeout=2000); time.sleep(.2)
    pg.click(f'{MENU} >> nth=1 >> text=As PDF'); time.sleep(.3)
    check(said(pg) == 'As PDF', "the button's menu: its submenu too")
    pg.close()
    # (a mouse opens them as it goes down, as ever)
    pg = b.new_page(viewport={'width': 900, 'height': 700}); pg.goto(HOME); got = []
    for sel in ('#menu-button', '#menu-choice'):
        pg.hover(sel); pg.mouse.down(); time.sleep(.3); got.append(pg.locator(MENU).count()); pg.mouse.up(); time.sleep(.3); got.append(pg.locator(MENU).count())
        pg.keyboard.press('Escape'); pg.wait_for_selector(MENU, state='detached')
    check(got == [1, 1, 1, 1], f'the mouse on either button: open as it goes down, and still once it is let go ({got})')
    # (pressed again while the menu fades out after a choice: it opens, and stays. These buttons have ids of their own)
    for sel, row in (('#menu-button', '[role=menuitem] >> nth=0'), ('#menu-choice', '[role=menuitemradio] >> nth=1')):
        got = []
        for gap in (0, .05, .1):
            bx = pg.locator(sel).bounding_box(); pg.click(sel); pg.wait_for_selector(MENU); time.sleep(.3)
            pg.click(row); time.sleep(gap)
            pg.mouse.move(bx['x'] + 20, bx['y'] + bx['height'] / 2); pg.mouse.down(); pg.mouse.up(); time.sleep(.5)
            got.append((pg.get_attribute(sel, 'data-state'), pg.locator(MENU).count()))
            pg.keyboard.press('Escape'); pg.wait_for_selector(MENU, state='detached')
        check(got == [('open', 1)] * 3, f'{sel} pressed again right after a choice: open, and stays so ({got})')
    pg.close()
    # ---------- the focus, as a button's menu shuts: back on the button at once, and never taken from where the person is by then ----------
    pg = b.new_page(viewport={'width': 900, 'height': 700}); pg.goto(HOME); pg.wait_for_selector('#menu-box')
    pg.evaluate("() => { const i = document.createElement('input'); i.id = 'probe'; i.style = 'position:fixed;right:8px;bottom:8px;z-index:1'; document.body.append(i) }")
    at, gone = (lambda: pg.evaluate("document.activeElement.id || document.activeElement.tagName")), (lambda: pg.wait_for_selector(MENU, state='detached'))
    ROW = {'#menu-button': '[role=menuitem] >> nth=0', '#menu-choice': '[role=menuitemradio] >> nth=1'}
    def opened(sel): pg.click(sel); pg.wait_for_selector(MENU); pg.wait_for_function("() => document.querySelector('[role=menu]').getAnimations().every((a) => a.playState === 'finished')")
    for sel, row in ROW.items():
        for how in ('by the app', 'by a click'):
            pg.evaluate("document.getElementById('probe').value = ''"); opened(sel); pg.click(row)
            if how == 'by the app': pg.evaluate("document.getElementById('probe').focus()")
            else: pr = pg.locator('#probe').bounding_box(); pg.mouse.click(pr['x'] + pr['width'] / 2, pr['y'] + pr['height'] / 2)
            fading = pg.locator(MENU).count()
            for ch in 'hello world': pg.keyboard.type(ch); pg.wait_for_timeout(30)
            got = pg.input_value('#probe'), at(), pg.locator(MENU).count()
            check(fading == 1 and got == ('hello world', 'probe', 0), f'{sel}: a field gone to {how} as the menu fades: every letter there ({got})')
        for how in ('a row clicked', 'Enter on a row', 'Esc', 'a press outside'):
            opened(sel)
            if how == 'a row clicked': pg.click(row)
            elif how == 'a press outside': pg.mouse.click(700, 300)
            else:
                pg.keyboard.press('ArrowDown'); pg.keyboard.press('Enter' if how[0] == 'E' and how[1] == 'n' else 'Escape')
            pg.wait_for_function("(s) => document.querySelector(s).dataset.state === 'closed'", arg=sel); pg.evaluate('new Promise((r) => requestAnimationFrame(r))')
            soon, there = at(), pg.locator(MENU).count(); gone(); after = at()
            # (a press outside puts the focus nowhere by itself, as it goes down: the button has it once the menu is gone)
            check((soon == sel[1:] or how == 'a press outside') and after == sel[1:] and there == 1, f'{sel}, {how}: the focus on the button while it still fades, and after ({soon}, {after})')
        # (opened again while it fades: the keys are the menu's)
        bx = pg.locator(sel).bounding_box(); opened(sel); pg.click(row); pg.mouse.click(bx['x'] + 20, bx['y'] + bx['height'] / 2)
        pg.wait_for_function("(s) => document.querySelector(s).dataset.state === 'open'", arg=sel); pg.wait_for_timeout(300)
        inside = pg.evaluate("!!document.activeElement.closest('[role=menu]')"); pg.keyboard.press('ArrowDown'); first = pg.evaluate("document.activeElement.getAttribute('role') ?? ''")
        check(inside and first.startswith('menuitem'), f'{sel} pressed again as it fades: the focus in the menu, the arrows heard ({inside}, {first})')
        pg.keyboard.press('Escape'); gone()
    # (a row that puts the focus somewhere itself: the button doesn't take it)
    opened('#menu-focuses'); pg.click('[role=menuitem] >> nth=0'); gone(); check(at() == 'menu-field', f'a row with `focuses`: the focus where it put it ({at()})')
    opened('#menu-keeps'); pg.click('[role=menuitemradio] >> nth=1'); gone(); check(at() != 'menu-keeps', f'returnFocus false: not given back ({at()})')
    pg.close()
    # ---------- a finger ----------
    ctx = b.new_context(viewport={'width': 400, 'height': 760}, has_touch=True, is_mobile=True, device_scale_factor=2)
    tp = ctx.new_page(); tp.goto(HOME); tp.wait_for_selector('#menu-box')
    cdp = ctx.new_cdp_session(tp)
    bx = tp.locator('#menu-box').bounding_box(); x, y = bx['x'] + 60, bx['y'] + 40
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); time.sleep(.9)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(.4)
    check(tp.locator(MENU).count() == 1 and tp.get_attribute(MENU, 'data-by') == 'finger', 'a long press: the menu, opened by a finger')
    tp.locator('[data-sub="Export"]').tap(); time.sleep(.5)
    r = rows(tp)
    check(tp.locator(MENU).count() == 1 and r[0] == 'Export' and r[2:] == ['As PDF Shift+P', 'As PNG'], f'its submenu tapped: in place, a Back row at its top ({r})')
    shot(tp, 'menu-3-finger-in-place')
    tp.locator('[data-back]').tap(); time.sleep(.5)
    check(rows(tp)[:1] == ['Open'] and tp.locator(MENU).count() == 1 and tp.get_attribute('[data-sub="Export"]', 'aria-haspopup') == 'menu',
          'Back: the menu as it was, its submenu row still said to open one')
    tp.locator('[data-sub="Export"]').tap(); time.sleep(.5); tp.locator(f'{MENU} >> text=As PNG').tap(); time.sleep(.4)
    check(tp.inner_text('#menu-said') == 'As PNG' and tp.locator(MENU).count() == 0, 'a row in it tapped: run')
    tp.locator('#menu-button').tap(); tp.wait_for_selector(MENU); time.sleep(.3)
    tp.locator('[data-sub="Export"]').tap(); time.sleep(.5)
    check(rows(tp)[0] == 'Export', "the button's menu tapped open: its submenu in place too")
    # ---------- a finger on a button that opens a menu: as it's let go of, not as it goes down ----------
    send = lambda kind, *at: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': at[0], 'y': at[1]}] if at else []})
    for sel, what in (('#menu-button', 'ButtonMenu'), ('#menu-choice', 'ChoiceMenu')):
        tp.goto(HOME); tp.wait_for_selector(sel); time.sleep(.3)
        bx = tp.locator(sel).bounding_box(); x, y = bx['x'] + bx['width'] / 2, bx['y'] + bx['height'] / 2
        count = lambda: tp.locator(MENU).count()
        send('touchStart', x, y); time.sleep(.15); down = count()
        send('touchEnd'); time.sleep(.5)
        check(down == 0 and count() == 1, f'{what}, a short touch: nothing as it goes down ({down}), open as it is let go, and stays ({count()})')
        check(tp.inner_text('#menu-said') == '' and tp.inner_text('#menu-choice').endswith('en'), f'{what}: that touch chooses nothing in it')
        send('touchStart', x, y); time.sleep(.05); send('touchEnd'); time.sleep(.6)
        check(count() == 0, f'{what}, its button touched again: closed, and stays so')
        send('touchStart', x, y); time.sleep(.05); send('touchEnd'); time.sleep(.5)
        check(count() == 1, f'{what}, and again: open')
        tp.keyboard.press('Escape'); tp.wait_for_selector(MENU, state='detached')
        send('touchStart', x, y); time.sleep(.7); held = count(); send('touchEnd'); time.sleep(.5)
        check(held == 0 and count() == 0, f'{what}, held long: not opened, nor as it is let go')
        send('touchStart', x, y)
        for i in range(1, 7): send('touchMove', x, y + i * 5); time.sleep(.02)
        send('touchEnd'); time.sleep(.5)
        check(count() == 0, f'{what}, a touch that moved: not opened')
        tp.focus(sel); tp.keyboard.press('Enter'); time.sleep(.4)
        check(count() == 1 and tp.get_attribute(MENU, 'data-by') != 'finger', f'{what}, the keys after a finger: open, not as by a finger')
        tp.keyboard.press('Escape'); tp.wait_for_selector(MENU, state='detached')
    ctx.close()
    b.close()

srv.shutdown()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
