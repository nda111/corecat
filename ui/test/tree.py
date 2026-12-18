"""corecat's SortableTree (components/sortable-tree.tsx, lib/tree.ts), in Chromium, in the demo (?only=tree: chats in groups, as askcat's
sidebar), and only that:
- the rows shown, a closed group's not; a click goes to one;
- dragged by the mouse: into a group (its row's middle), before a row (its top edge), after the last in a group as far out as the
  pointer (a level out), never into what's in it (not seen meanwhile); the others making room, and gliding as the order changes;
- picked with Ctrl (from the row shown) and Shift, a box drawn below the rows, Escape; several carried at once;
- the keys: ↑ ↓, → opens a group then goes into it, ← closes it then goes to its group, Enter goes to one.
Run from corecat/: uv run python ui/test/tree.py [folder for pictures]"""
import functools, http.server, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

UI = pathlib.Path(__file__).resolve().parent.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
out = tempfile.mkdtemp(prefix='corecat-tree-')
subprocess.run(['npx', 'vite', 'build', 'demo', '--outDir', out, '--emptyOutDir'], cwd=UI, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=out))
threading.Thread(target=srv.serve_forever, daemon=True).start()
HOME = f'http://127.0.0.1:{srv.server_port}/?only=tree'
failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


def shot(pg, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        pg.screenshot(path=str(SHOTS / f'{name}.png'))


ROW = lambda k: f'[data-tree-row="{k}"]'
shown = lambda pg: pg.evaluate("[...document.querySelectorAll('[data-tree-row]')].filter(r => !r.closest('[data-leaving]')).map(r => r.dataset.treeRow).join(' ')")
order = lambda pg: pg.inner_text('#tree-order')
picked = lambda pg: pg.evaluate("[...document.querySelectorAll('[data-tree-row][data-picked]')].map(r => r.dataset.treeRow).join(' ')")


def parent(pg, k):
    return dict(x.split('<') for x in order(pg).split())[k]


def drag(pg, k, to, fy, fx=None, hold=0.0, during=None):
    """Row `k` pressed and carried to row `to` (fy: how far down it, 0–1; fx: px from its left, else its middle), let go"""
    a = pg.locator(ROW(k)).bounding_box()
    pg.mouse.move(a['x'] + 40, a['y'] + a['height'] / 2); pg.mouse.down()
    pg.mouse.move(a['x'] + 44, a['y'] + a['height'] / 2 + 8, steps=4); time.sleep(.5)
    b = pg.locator(ROW(to)).bounding_box()  # (where it's seen once lifted: the others have closed up over it)
    x, y = b['x'] + (fx if fx is not None else b['width'] / 2), b['y'] + b['height'] * fy
    pg.mouse.move(x, y, steps=12); time.sleep(.15); pg.mouse.move(x + 1, y, steps=2); time.sleep(hold + .45)
    if during: during()
    pg.mouse.up()
    if during: time.sleep(.05); during(True)
    time.sleep(.6)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(CHROME))
    pg = b.new_page(viewport={'width': 900, 'height': 640})
    pg.goto(HOME); pg.wait_for_selector(ROW('d')); time.sleep(.4)
    check(shown(pg) == 'work a b old ideas d e', f'the rows shown: those in an open group, not in a closed one ({shown(pg)})')
    check(pg.get_attribute('[role=tree]', 'aria-label') == 'Chats' and pg.get_attribute(ROW('old'), 'aria-level') == '2' and pg.get_attribute(ROW('work'), 'aria-expanded') == 'true',
          "a tree for a screen reader: each row's level, a group open or not")
    pg.click(ROW('b')); time.sleep(.2)
    check(pg.inner_text('#tree-current') == 'b' and picked(pg) == '', 'a click: goes there, nothing picked')
    shot(pg, 'tree-1')
    # ---------- the mouse: into, before, out ----------
    drag(pg, 'd', 'ideas', .5)
    check(parent(pg, 'd') == 'ideas' and 'd' in shown(pg).split(), f"into a group, its row's middle: in it, the group opened ({order(pg)})")
    room = {}
    def look(dropped=False):
        if dropped:
            room['glides'] = pg.evaluate("document.getAnimations().filter(a => a.effect?.target?.matches?.('[data-tree-row]')).length")
            return
        room['a'] = pg.evaluate(f"parseFloat(getComputedStyle(document.querySelector('{ROW('a')}')).translate.split(' ')[1] ?? 0)")
        room['b'] = pg.evaluate(f"parseFloat(getComputedStyle(document.querySelector('{ROW('b')}')).translate.split(' ')[1] ?? 0)")
        room['work'] = pg.evaluate(f"parseFloat(getComputedStyle(document.querySelector('{ROW('work')}')).translate.split(' ')[1] || 0)")
        room['line'] = pg.evaluate("!!document.querySelector('[data-drop-line]')")
    drag(pg, 'e', 'a', .1, during=look)
    check(room['a'] > 20 and room['b'] > 20 and room['work'] == 0 and not room['line'], f"carried before a row: it and those after it make room, no line ({room})")
    check(room.get('glides', 0) > 0, f"dropped: what moved glides into its place ({room.get('glides')})")
    check(parent(pg, 'e') == 'work' and shown(pg).split()[:3] == ['work', 'e', 'a'], f"a row's top edge: before it, in its group ({shown(pg)})")
    drag(pg, 'b', 'old', .92, fx=4)
    check(parent(pg, 'b') == '' and shown(pg).split().index('b') == shown(pg).split().index('ideas') - 1,
          f'after the last in a group, the pointer at the left: a level out, after the group ({order(pg)})')
    drag(pg, 'a', 'old', .92, fx=60)
    check(parent(pg, 'a') == 'work' and order(pg).index('a<') > order(pg).index('old<'), f'the same, the pointer well in: in the group, after it ({order(pg)})')
    before = order(pg)
    w = pg.locator(ROW('work')).bounding_box(); pg.mouse.move(w['x'] + 40, w['y'] + 18); pg.mouse.down()
    pg.mouse.move(w['x'] + 44, w['y'] + 60, steps=6); time.sleep(.4)
    hidden = pg.evaluate("[...document.querySelectorAll('[data-tree-row][data-tree-hidden]')].map(r => r.dataset.treeRow).join(' ')")
    check(set(hidden.split()) == {'e', 'a', 'old'}, f"a group carried: what's in it isn't seen meanwhile, the others close up ({hidden})")
    pg.mouse.move(w['x'] + 44, pg.locator(ROW('old')).bounding_box()['y'] + 18, steps=4); time.sleep(.2)
    pg.keyboard.press('Escape'); pg.mouse.up(); time.sleep(.5)
    check(order(pg) == before and not pg.evaluate("document.querySelector('[data-tree-hidden]')"), 'a group into what is in it: not taken (Escape: all back as it was)')
    pg.click(f'[data-toggle="ideas"]'); time.sleep(.5)
    drag(pg, 'e', 'ideas', .5, hold=.9)
    check(parent(pg, 'e') == 'ideas' and 'd' in shown(pg).split(), f'held over a closed group: it opens, and takes it ({shown(pg)})')
    shot(pg, 'tree-2-moved')
    # ---------- picking ----------
    pg.click(ROW('a')); time.sleep(.2)
    pg.click(ROW('b'), modifiers=['Control']); time.sleep(.2)
    check(picked(pg) == 'a b', f'Ctrl: picks it, with the row shown ({picked(pg)})')
    pg.click(ROW('work')); time.sleep(.2); pg.click(ROW('b'), modifiers=['Shift']); time.sleep(.2)
    check(picked(pg).split() == [k for k in shown(pg).split() if k in picked(pg).split()] and picked(pg).split()[0] == 'work' and picked(pg).split()[-1] == 'b',
          f'Shift: those between, as shown ({picked(pg)} of {shown(pg)})')
    pg.keyboard.press('Escape'); time.sleep(.2)
    check(picked(pg) == '', 'Escape: none picked')
    pg.click(ROW('c') if 'c' in shown(pg).split() else ROW('old')); time.sleep(.2)
    pg.click(ROW('b'), modifiers=['Control']); time.sleep(.2)
    two = picked(pg).split()
    drag(pg, 'b', 'ideas', .5)
    check(all(parent(pg, k) == 'ideas' for k in two), f'two picked, dragged: both moved ({two}: {order(pg)})')
    tb = pg.locator('[role=tree]').bounding_box(); last = pg.locator(f'{ROW(shown(pg).split()[-1])}').bounding_box()
    pg.mouse.move(tb['x'] + tb['width'] - 6, last['y'] + last['height'] + 30); pg.mouse.down()
    pg.mouse.move(tb['x'] + 20, last['y'] - 10, steps=10); pg.mouse.up(); time.sleep(.3)
    check(picked(pg).split()[-1:] == [shown(pg).split()[-1]] and len(picked(pg).split()) >= 2, f'a box drawn up from below the rows: those it covers ({picked(pg)})')
    pg.keyboard.press('Escape'); time.sleep(.2)
    # ---------- the keys ----------
    pg.click(ROW('work')); time.sleep(.2)
    pg.keyboard.press('ArrowLeft'); time.sleep(.5)
    check(shown(pg).split()[0] == 'work' and 'a' not in shown(pg).split(), f'←, on an open group: closed ({shown(pg)})')
    pg.keyboard.press('ArrowRight'); time.sleep(.5)
    check('a' in shown(pg).split(), '→, on a closed one: opened')
    pg.keyboard.press('ArrowRight'); time.sleep(.2)
    first = shown(pg).split()[1]
    check(pg.get_attribute(ROW(first), 'data-cursor') == '', f'→ again: into it, its first ({first})')
    pg.keyboard.press('ArrowLeft'); time.sleep(.2)
    check(pg.get_attribute(ROW('work'), 'data-cursor') == '', '←, on one in a group: to the group')
    pg.keyboard.press('ArrowDown'); pg.keyboard.press('Enter'); time.sleep(.2)
    check(pg.inner_text('#tree-current') == first, f'↓ and Enter: goes there ({pg.inner_text("#tree-current")})')
    shot(pg, 'tree-3-keys')
    pg.close()
    # ---------- a finger: held, carried, let go into a group ----------
    ctx = b.new_context(viewport={'width': 400, 'height': 700}, has_touch=True, is_mobile=True, device_scale_factor=2)
    tp = ctx.new_page(); tp.goto(HOME); tp.wait_for_selector(ROW('d')); time.sleep(.4)
    cdp = ctx.new_cdp_session(tp)
    a = tp.locator(ROW('d')).bounding_box(); g = tp.locator(ROW('ideas')).bounding_box()
    x, y = a['x'] + 40, a['y'] + a['height'] / 2
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); time.sleep(.6)
    tx, ty = g['x'] + 40, g['y'] + g['height'] / 2
    for i in range(1, 16):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x + (tx - x) * i / 15, 'y': y + (ty - y) * i / 15}]}); time.sleep(.03)
    time.sleep(.2)
    moved = tp.locator(ROW('ideas')).bounding_box()['y'] - g['y']
    check(abs(moved) < 1, f'the list in its scroller stays still while a finger carries a row ({moved:+.1f}px)')
    lit = tp.get_attribute(ROW('ideas'), 'data-drop-into') == ''
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(.6)
    check(lit and parent(tp, 'd') == 'ideas', f'a finger held, carried over a group (lit: {lit}), let go: in it ({order(tp)})')
    ctx.close()
    b.close()

srv.shutdown()
print('all passed' if not failed else f'{len(failed)} failed')
