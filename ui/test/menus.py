"""Submenus in corecat's menus (components/menu-rows.tsx: ActionMenu's right-click menu, ButtonMenu's), in Chromium, in the demo
(?only=menus), and only that, as csw-studio task 07 asks:
- the rows and groups as given, a submenu with nothing in it not shown;
- by the mouse: a submenu opens on hover beside its row, a row in it runs;
- by the keys: → opens it, ← and Esc go back to its row (the menu still open), Enter runs; a submenu row's own key runs it, the
  submenu shut;
- by a finger (a long press, a tap on the button): the submenu opens in place, a Back row at its top, which goes back.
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
    "m => [...m.children[0]?.matches?.('[data-menu-level]') ? m.children[0].children : m.children].map(e => e.getAttribute('role') === 'separator' ? '—' : e.textContent.trim().replace(/\\s+/g, ' '))")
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
    ctx.close()
    b.close()

srv.shutdown()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
