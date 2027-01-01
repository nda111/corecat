"""A long list (components/long-list.tsx) of 2,000 in Chromium, in the demo (?long=2000): what a person can do with rows goes on with
those out of sight. Run from corecat/: npm run test -w @corecat/ui"""
import functools, http.server, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

UI = pathlib.Path(__file__).resolve().parent.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
out = tempfile.mkdtemp(prefix='corecat-long-')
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


KEY = lambda k: f'[data-key="{k}"]:not(.corecat-lifted)'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(CHROME))

    def page(query, **how):
        pg = b.new_page(viewport={'width': 900, 'height': 700}, **how)
        pg.errs = []
        pg.on('pageerror', lambda e: pg.errs.append(str(e)))
        pg.on('console', lambda m: m.type in ('error', 'warning') and pg.errs.append(m.text))
        pg.goto(HOME + query); pg.wait_for_selector('[data-item]'); time.sleep(.3)
        return pg

    scroll = lambda pg, y=None: pg.evaluate("(y) => { const s = document.querySelector('#long [data-scroller]'); if (y != null) s.scrollTop = y; return s.scrollTop }", y)
    near = lambda pg, k: pg.locator(KEY(k)).get_attribute('data-long-row') == 'near'
    top = lambda pg, k: pg.evaluate("(q) => document.querySelector(q).getBoundingClientRect().top", KEY(k))
    picked = lambda pg: pg.evaluate('__picked()')
    inside = lambda pg, k: pg.evaluate("(q) => { const r = document.querySelector(q).getBoundingClientRect(), s = document.querySelector('#long [data-scroller]').getBoundingClientRect(); return r.top >= s.top - 1 && r.bottom <= s.bottom + 1 }", KEY(k))
    # (in sight and empty, as it's drawn: none, ever. Looked at in each frame's own callback, after that frame's scroll events, which
    # fill what's come into sight, and before it's painted: not in a task between a jump of the scroll and the next frame, a moment
    # never drawn, which once in a while counted a row the list was about to fill)
    EMPTY = """() => { const s = document.querySelector('#long [data-scroller]').getBoundingClientRect(); window.__empty = 0; window.__frames = 0
      const look = () => { __frames++; for (const r of document.querySelectorAll('[data-long-row=far]')) { const b = r.getBoundingClientRect(); if (b.bottom > s.top && b.top < s.bottom) { __empty++; break } } requestAnimationFrame(look) }
      requestAnimationFrame(look) }"""

    for query, name in (('?long=2000', 'a list'), ('?long=2000&narrow', 'rows of one line or two'), ('?long=2000&grid', 'a grid')):
        grid, narrow = 'grid' in query, 'narrow' in query
        pg = page(query)
        check(pg.locator('[data-long-row]').count() == 2000 and pg.locator('[data-long-row=near]').count() < 300 and pg.locator('[data-item]').count() < 300, f'{name}: 2,000 in the page, only those near sight with what is in them')
        check(pg.get_by_role('option').count() == 2000 and pg.get_by_role('option', name='Thing 1999', exact=True).count() == 1, f'{name}: a screen reader is told of all of them, by name')
        # ---------- scrolling
        pg.evaluate(EMPTY)
        for y in (900, 5000, 30000, 12000, 12500, 100): scroll(pg, y); time.sleep(.06)
        pg.mouse.move(300, 300)
        for _ in range(20): pg.mouse.wheel(0, 900); time.sleep(.02)
        time.sleep(.3)
        check(pg.evaluate('__frames') > 20 and pg.evaluate('__empty') == 0, f"{name}: scrolled about, no frame with an empty row in sight ({pg.evaluate('__empty')} of {pg.evaluate('__frames')})")
        anims = pg.evaluate("document.getAnimations().filter((a) => a.effect?.target?.matches?.('[data-long-row]')).length")
        check(anims == 0, f'{name}: ...nothing plays for being scrolled into sight')
        # ---------- keys
        scroll(pg, 0); pg.locator(KEY('t0')).click(position={'x': 30, 'y': 10})
        pg.keyboard.press('End'); check(picked(pg) == ['t1999'] and near(pg, 't1999') and inside(pg, 't1999'), f'{name}: End: the last picked, in sight and whole at once')
        time.sleep(.2); check(inside(pg, 't1999'), f'{name}: ...and still in sight a moment after')
        pg.keyboard.press('Home'); check(picked(pg) == ['t0'] and near(pg, 't0') and inside(pg, 't0'), f'{name}: Home: the first')
        pg.keyboard.press('Shift+End'); check(len(picked(pg)) == 2000 and inside(pg, 't1999'), f'{name}: Shift+End: all')
        pg.keyboard.press('Home'); pg.keyboard.press('Control+a'); check(len(picked(pg)) == 2000, f'{name}: Ctrl+A: all')
        pg.locator(KEY('t2')).click(position={'x': 30, 'y': 10}); pg.evaluate("__long.current.show('t1500')")
        check(near(pg, 't1500') and inside(pg, 't1500'), f'{name}: show: far away, there at once')
        time.sleep(.4); check(not near(pg, 't2'), f'{name}: ...the one picked no longer whole')
        pg.locator(KEY('t1500')).click(modifiers=['Shift'], position={'x': 30, 'y': 10}); check(len(picked(pg)) == 1499, f'{name}: Shift+click over a long way: all between')
        was = scroll(pg); scroll(pg, 0); time.sleep(.1); scroll(pg, was); time.sleep(.1)
        check(inside(pg, 't1500') and pg.locator(KEY('t1500')).get_attribute('data-picked') == '', f'{name}: scrolled away and back: where it was, still picked')
        # ---------- opened and closed
        pg.keyboard.press('Enter'); pg.wait_for_selector('[role=dialog]'); drawn = pg.evaluate('__drawn()'); pg.keyboard.press('Escape'); pg.wait_for_selector('[role=dialog]', state='detached')
        check(scroll(pg) == was and pg.evaluate('__drawn()') == drawn, f'{name}: one opened and closed: the list where it was, no row drawn again')
        # ---------- kept whole: the focus, a menu
        field = pg.locator(KEY('t1500')).locator('input'); field.click(); pg.keyboard.type('hi')
        scroll(pg, 0); time.sleep(.1); pg.keyboard.type(' you')
        check(field.input_value() == 'hi you' and pg.evaluate("document.activeElement.ariaLabel") == 'Note 1500', f'{name}: a field written in, scrolled away: still written in')
        pg.evaluate('document.activeElement.blur()')
        # ---------- coming, going, moving
        scroll(pg, 20000); time.sleep(.2)
        seen = pg.evaluate("() => { const s = document.querySelector('#long [data-scroller]').getBoundingClientRect(); return [...document.querySelectorAll('[data-long-row]')].filter((r) => { const b = r.getBoundingClientRect(); return b.top >= s.top && b.bottom <= s.bottom }).map((r) => r.dataset.key) }")
        a = seen[len(seen) // 2]; at = top(pg, a)
        if not grid:
            pg.evaluate('__add(3, 5)'); d = abs(top(pg, a) - at); time.sleep(.5)
            check(d < 1.5 and abs(top(pg, a) - at) < 1.5, f'{name}: five new far above: what is seen stays where it is ({d:.1f}, {abs(top(pg, a) - at):.1f})')
            pg.evaluate("__remove(['t10', 't11', 't12'])"); d = abs(top(pg, a) - at); time.sleep(.5)
            check(d < 1.5 and abs(top(pg, a) - at) < 1.5, f'{name}: three gone far above: the same ({d:.1f}, {abs(top(pg, a) - at):.1f})')
        pg.evaluate("(k) => __remove([k])", seen[2]); time.sleep(.08)
        gone = pg.locator(KEY(seen[2]))
        check(gone.count() == 1 and gone.get_attribute('data-leaving') == '' and top(pg, a) != pg.evaluate("(q) => document.querySelector(q).offsetTop", KEY(a)), f'{name}: one gone in sight: seen going')
        time.sleep(.6); check(gone.count() == 0, f'{name}: ...then gone')
        i = pg.evaluate("(k) => __keys().indexOf(k)", a); pg.evaluate('(i) => __add(i, 1)', i); k = pg.evaluate('(i) => __keys()[i]', i); time.sleep(.05)
        new = pg.evaluate("(q) => { const e = document.querySelector(q); return [e.getBoundingClientRect().height, +getComputedStyle(e).opacity, e.dataset.longRow] }", KEY(k))
        check(new[2] == 'near' and new[1] < 1, f'{name}: one new in sight: whole, coming ({new})')
        time.sleep(.5); high = pg.locator(KEY(k)).bounding_box()['height']; check(high > 20 and (grid or new[0] < high), f'{name}: ...its room opened, and it is there ({high})')
        scroll(pg, 0); time.sleep(.1); y0 = top(pg, pg.evaluate('__keys()[0]')); k = pg.evaluate('__keys().at(-1)')
        pg.evaluate('__turn()'); time.sleep(.03); early = top(pg, k); time.sleep(.6)
        check(early > y0 + 5 and abs(top(pg, k) - y0) < 1.5 and near(pg, k) and scroll(pg) == 0, f'{name}: in the other order: the last glides in to the top ({early:.0f} → {top(pg, k):.0f})')
        pg.evaluate("() => { __remove([__keys()[1]]); }"); time.sleep(.05); pg.evaluate('__only(5)'); time.sleep(.6)
        check(pg.locator('[data-long-row]').count() == 5 and pg.locator('[data-long-row=near]').count() == 5, f'{name}: five left of them: five, whole, though more went as one was going')
        check(not pg.errs, f'{name}: no errors ({pg.errs[:2]})')
        pg.close()

    # ---------- a box, drawn past the edge as the list scrolls
    pg = page('?long=2000')
    pg.evaluate("document.querySelector('[data-list]').style.paddingRight = '80px'"); time.sleep(.1)
    pg.mouse.move(880, 200); pg.mouse.down(); pg.mouse.move(700, 260); pg.mouse.move(600, 300)
    for _ in range(30): pg.mouse.wheel(0, 300); time.sleep(.02)
    pg.mouse.move(500, 400); pg.mouse.move(490, 410); n = len(picked(pg)); pg.mouse.up()
    check(n > 3 and len(picked(pg)) == n, f'a box drawn, the list scrolled under it ({n} picked)')
    box = pg.evaluate("__long.current.meeting({ left: 0, right: 900, top: -2000, bottom: 400 })")
    rows = pg.evaluate("[...document.querySelectorAll('[data-long-row]')].filter((r) => { const b = r.getBoundingClientRect(); return b.bottom > -2000 && b.top < 400 }).map((r) => r.dataset.key)")
    check(len(box) > 60 and box == rows, f'meeting: those a box touches, out of sight too ({len(box)})')
    # ---------- dragging: many, some out of sight; on to a row reached by scrolling
    scroll(pg, 0); time.sleep(.1); pg.locator(KEY('t0')).click(position={'x': 30, 'y': 10}); pg.locator(KEY('t4')).click(position={'x': 30, 'y': 10}, modifiers=['Shift'])
    pg.evaluate("__long.current.show('t1000')"); pg.locator(KEY('t1000')).click(position={'x': 30, 'y': 10}, modifiers=['Control'])
    box = pg.locator(KEY('t1000')).bounding_box(); pg.mouse.move(60, box['y'] + 10); pg.mouse.down(); pg.mouse.move(64, box['y'] - 20, steps=4); time.sleep(.1)
    check(pg.locator('.corecat-carried-count').text_content() == '6', 'dragged: all six picked, five of them far out of sight')
    pg.mouse.move(100, 690, steps=5); time.sleep(1.5); pg.mouse.move(100, 300, steps=5); time.sleep(.4)
    at = pg.evaluate("[...document.querySelectorAll('[data-long-row]:not(.corecat-lifted)')].filter((r) => r.getBoundingClientRect().top > 300)[0].dataset.key")
    check(int(at[1:]) > 1015 and near(pg, 't1000'), f'...held near the edge, the list scrolls ({at}), the one pressed still whole')
    pg.mouse.up(); time.sleep(.8)
    keys = pg.evaluate('__keys()'); i = keys.index('t0')
    check(keys[i:i + 6] == ['t0', 't1', 't2', 't3', 't4', 't1000'] and abs(i - int(at[1:])) < 12 and inside(pg, 't1000') and inside(pg, 't0'), f'...dropped there, in order, in sight ({i})')
    check(pg.locator('.corecat-lifted, .corecat-carried, .corecat-carried-count').count() == 0, '...nothing of the drag left')
    pg.keyboard.press('Control+a'); t = time.time(); box = pg.locator(KEY('t1000')).bounding_box(); pg.mouse.move(60, box['y'] + 10); pg.mouse.down(); pg.mouse.move(64, box['y'] - 20, steps=4); pg.wait_for_selector('.corecat-carried-count')
    took = time.time() - t; pg.keyboard.press('Escape'); pg.mouse.up(); time.sleep(1)
    check(took < 1.5 and pg.locator('.corecat-lifted, .corecat-carried').count() == 0, f'all 2,000 dragged: picked up in {took:.2f} s; Escape: all back')
    # ---------- a menu open on one that's scrolled away
    scroll(pg, 0); time.sleep(.1); k = pg.evaluate('__keys()[2]'); pg.locator(KEY(k)).click(button='right', position={'x': 30, 'y': 10}); pg.get_by_role('menuitem').click(); time.sleep(.7)
    check(pg.locator(KEY(k)).count() == 0 and pg.locator('[role=menu]').count() == 0, 'deleted from its menu: gone, the menu too')
    # ---------- two things at once: one going is put back, one sorted as another goes
    k = pg.evaluate('__keys()[2]'); pg.evaluate("(k) => { const keep = __keys(); __remove([k]) }", k); time.sleep(.1)
    pg.evaluate('__turn()'); time.sleep(.7)
    check(pg.locator('[data-leaving]').count() == 0 and not pg.errs, f'one going as the rest are put in another order: gone ({pg.errs[:2]})')
    pg.close()
    # ---------- a short list, whole; made long and short again
    pg = page('?long=90')
    check(pg.locator('[data-long-row=near]').count() == 90, 'ninety: all whole')
    pg.evaluate('__add(90, 60)'); time.sleep(.5); check(pg.locator('[data-long-row]').count() == 150 and pg.locator('[data-long-row=far]').count() > 50, '...with sixty more: only those near sight')
    pg.evaluate('__only(50)'); time.sleep(.5); check(pg.locator('[data-long-row=near]').count() == 50, '...fifty left: all whole')
    pg.set_viewport_size({'width': 900, 'height': 300}); time.sleep(.2)
    check(not pg.errs, f'no errors ({pg.errs[:2]})')
    pg.close()
    # ---------- up through rows not seen yet, of other heights than thought: what's seen moves by as much as it's scrolled, no more
    for safari in (False, True):
        pg = b.new_page(viewport={'width': 900, 'height': 700})
        if safari: pg.add_init_script("const s = CSS.supports.bind(CSS); CSS.supports = (...a) => (a[0] === 'overflow-anchor' ? false : s(...a)); addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: '* { overflow-anchor: none !important }' })))")
        pg.goto(HOME + '?long=2000&narrow'); pg.wait_for_selector('[data-item]'); scroll(pg, 40000); time.sleep(.2)
        most = pg.evaluate('''async () => { const s = document.querySelector('#long [data-scroller]'); let most = 0
          const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
          for (let i = 0; i < 80; i++) { const v = s.getBoundingClientRect(), row = [...document.querySelectorAll('[data-long-row=near]')].find((r) => r.getBoundingClientRect().top > v.top + 200), at = row.getBoundingClientRect().top
            s.scrollTop -= 150; await frame(); most = Math.max(most, Math.abs(row.getBoundingClientRect().top - at - 150)) }
          return most }''')
        check(most < 2, f"up through rows not seen yet{', in a browser that keeps no place itself' if safari else ''}: no jump ({most:.1f} px)")
        pg.close()
    # ---------- cards, their bodies left out far from sight (NearList, useNear)
    pg = b.new_page(viewport={'width': 900, 'height': 700}); pg.goto(HOME + '?long=200&cards'); pg.wait_for_selector('[data-line]'); time.sleep(.2)
    lines = lambda k: pg.locator(f'[data-card={k}] [data-line]').count()
    check(pg.locator('[data-card]').count() == 200 and lines('c0') == 5 and lines('c150') == 0, 'cards: all there, the bodies of those near sight only')
    pg.locator('[data-card=c150]').scroll_into_view_if_needed(); time.sleep(.2); check(lines('c150') == 5 + 150 % 9 and lines('c0') == 0, '...scrolled to: its body there, the first one left out')
    scroll(pg, 0); time.sleep(.2); high = pg.evaluate("document.querySelector('[data-card=c150] > div').offsetHeight"); check(high == 24 * (5 + 150 % 9), f'...and left out again as high as it was ({high})')
    pg.evaluate("__long.current.bring('c190')"); n = lines('c190'); scroll(pg, 300); time.sleep(.1); check(n == 5 + 190 % 9 and lines('c190') == n, '...one brought: there though out of sight, scrolling or not'); scroll(pg, 0); time.sleep(.1)
    for k in ('c0', 'c1', 'c2'): pg.locator(f'[data-card={k}] button').click()
    time.sleep(.2); check(lines('c0') == 0 and pg.evaluate("[...document.querySelectorAll('[data-card]')].filter((c) => c.getBoundingClientRect().top < 700).every((c) => +c.dataset.card.slice(1) < 3 || c.querySelector('[data-line]'))"), '...some folded: those that come up have theirs')
    pg.close()
    # ---------- a phone: a finger's scrolling
    ctx = b.new_context(viewport={'width': 390, 'height': 760}, is_mobile=True, has_touch=True); pg = ctx.new_page(); pg.goto(HOME + '?long=2000&narrow'); pg.wait_for_selector('[data-item]')
    c = ctx.new_cdp_session(pg)
    for a, z in ((700, 60), (700, 60), (700, 60), (700, 60), (300, 500)):
        c.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': 150, 'y': a}]})
        for i in range(1, 13): c.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': 150, 'y': a + (z - a) * i / 12}]}); time.sleep(.008)
        c.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(.05)
    time.sleep(.3)
    check(scroll(pg) > 1500 and pg.evaluate("[...document.querySelectorAll('[data-long-row=far]')].every((r) => { const b = r.getBoundingClientRect(); return b.bottom < 0 || b.top > innerHeight })"), f"a finger's scrolling: what's in sight whole ({scroll(pg):.0f})")
    ctx.close(); b.close()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
