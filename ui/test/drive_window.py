"""What moves in the window on My files (@corecat/ui/drive), filmed frame by frame in the demo, and what it does (corecat's task 98): a folder
gone into and out of, a search, Recent, the order turned, icons, a delete and its Undo; where a save goes, the files there, a slow server and
a folder that can't be read, Back, files dropped, a phone. Run from corecat/: npm run test -w @corecat/ui
DRIVE_FILM=<folder>: strips of frames of a few of them."""
import functools, http.server, os, pathlib, subprocess, sys, tempfile, threading
from playwright.sync_api import sync_playwright

UI = pathlib.Path(__file__).resolve().parent.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
out = tempfile.mkdtemp(prefix='corecat-window-')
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


# (each frame from now: the card's place, and each row in sight: its name, place, how much it's seen, its height, and whether it's on its way out)
REC = """(sel) => { const mine = window.__turn = {}; window.__r = []; window.__stop = false; const go = performance.now(); let last = go
 const op = (e, top) => { let o = 1; for (; e && e !== top.parentElement; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o }
 const f = () => { const v = document.querySelector(sel), t = performance.now(); if (v) { const card = v.querySelector('[data-drive-card]'), b = card.getBoundingClientRect()
   const rows = [...v.querySelectorAll('[data-drive-node]:not(.corecat-lifted)')].flatMap((e) => { const r = e.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom ? [[e.dataset.driveNode, r.top - b.top, r.left - b.left, op(e, card), r.height, !!e.closest('[data-drive-place=left]') || e.hasAttribute('data-leaving')]] : [] })
   window.__r.push({ t: t - go, dt: t - last, top: b.top, rows, words: op(v.querySelector('[data-drive-message]') ?? card, card) }) } last = t; if (!window.__stop && window.__turn === mine) requestAnimationFrame(f) }; requestAnimationFrame(f) }"""
here = lambda f: {x[0]: x for x in f['rows'] if not x[5]}


def moved(r):
    """(frames with nothing to see, the list's top moved, the furthest one row went in a frame as a part of its way, those that came or went at once)"""
    blank = [f for f in r if not any(x[3] > .12 for x in f['rows'])]
    jumps = []
    for k in {k for f in r for k in here(f)}:
        at = [here(f).get(k) for f in r]
        steps = [abs(a[1] - b[1]) + abs(a[2] - b[2]) for a, b in zip(at, at[1:]) if a and b and min(a[3], b[3]) > .3]
        way = max([abs(a[1] - b[1]) + abs(a[2] - b[2]) for a in at if a for b in [at[-1]] if b] or [0])
        if steps and max(steps) > max(24, .5 * way): jumps.append((k, round(max(steps)), round(way)))
    first, last = here(r[0]), here(r[-1])
    came = [k for k in last.keys() - first.keys() if next(here(f)[k][3] for f in r if k in here(f)) > .9 and next(here(f)[k][4] for f in r if k in here(f)) > 30 and not any(k in {x[0] for x in f['rows']} and here(f).get(k, [0, 99])[1] < 0 for f in r)]
    # (one that glides in from out of sight doesn't come at once: it's still on its way when first seen)
    came = [k for k in came if abs(next(here(f)[k][1] for f in r if k in here(f)) - last[k][1]) < 2]
    return len(blank), len({round(f['top'], 1) for f in r}) > 1, jumps, came


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(CHROME))
    V, P = '[data-drive-view]', '#drive-pick'

    def page(query='?', **how):
        pg = b.new_context(**{'viewport': {'width': 1000, 'height': 900}, **how}).new_page(); pg.set_default_timeout(8000); pg.errs = []
        pg.on('pageerror', lambda e: pg.errs.append(str(e))); pg.on('console', lambda m: m.type in ('error', 'warning') and pg.errs.append(m.text))
        pg.goto(HOME + query); pg.wait_for_selector(f'{V} [data-drive-node]', state='attached'); pg.wait_for_timeout(600); pg.locator(V).first.scroll_into_view_if_needed()
        return pg

    def film(pg, name, act, sel=V, wait=700):
        pg.evaluate(REC, sel); pg.wait_for_timeout(50); act(); pg.wait_for_timeout(wait); pg.evaluate('window.__stop = true'); return pg.evaluate('window.__r')

    def smooth(pg, name, act, blank=0, **kw):
        r = film(pg, name, act, **kw); n, top, jumps, came = moved(r)
        check(n <= blank and not top and not jumps and not came, f"{name}: moves, nothing jumps or comes at once ({len(r)} frames; blank {n}, the list's top moved: {top}, jumps {jumps[:2]}, at once {came[:2]})")
        return r
    node = lambda pg, n, at=V: pg.locator(f'{at} [data-drive-place=here] [data-drive-node="{n}"]').first
    names = lambda pg, at=V: pg.locator(f'{at} [data-drive-place=here] [data-drive-node]:not([data-leaving], [data-drive-aside])').evaluate_all('(a) => a.map((x) => x.dataset.driveNode)')
    picked = lambda pg, at=V: pg.locator(f'{at} [data-drive-place=here] [data-picked]:not([data-leaving])').evaluate_all('(a) => a.map((x) => x.dataset.driveNode)')
    path = lambda pg, at=V: pg.locator(f'{at} [data-drive-path]').first.inner_text().split('\n')
    up = lambda pg, at=V: pg.locator(at).get_by_role('button', name='Up one folder').click()
    said = lambda pg: pg.evaluate('__drive')

    # ---------- what moves: a few files, then two thousand
    for q, how in (('?', 'a few'), ('?many=2000', '2,000')):
        pg = page(q)
        smooth(pg, f'{how}: into a folder', lambda: node(pg, 'Papers').dblclick()); check(path(pg) == ['My files', 'Papers'], '...there')
        smooth(pg, f'{how}: up again', lambda: up(pg)); check(picked(pg) == ['Papers'] and pg.evaluate("document.activeElement.matches('[data-drive-place=here] [data-list]')"), '...the one come out of picked, the keys in the list')
        smooth(pg, f'{how}: a search', lambda: (pg.locator(f'{V} input').first.click(), pg.keyboard.type('paper', delay=30)))
        check('Search results' in pg.locator('[data-drive-finding]').inner_text() and names(pg) == ['Paper 1.pdf', 'Paper 2.pdf', 'Paper 10.pdf'] and pg.locator(f'{V} mark').count() == 3, f'...what was found, marked ({names(pg)})')
        smooth(pg, f'{how}: cleared', lambda: pg.keyboard.press('Escape'))
        smooth(pg, f'{how}: Recent', lambda: pg.get_by_role('button', name='Recent').first.click()); smooth(pg, f'{how}: and off', lambda: pg.get_by_role('button', name='Recent').first.click())
        was = names(pg); smooth(pg, f'{how}: by size', lambda: pg.locator('[data-drive-heads] button', has_text='Size').click()); big = names(pg)
        smooth(pg, f'{how}: turned round', lambda: pg.locator('[data-drive-heads] button', has_text='Size').click()); small = names(pg)
        check(sorted(big) == sorted(was) and [x for x in big if x.endswith('.pdf')] == [x for x in small if x.endswith('.pdf')][::-1] and small[:2] == big[:2], '...the biggest first, then the smallest, the folders first both ways')
        smooth(pg, f'{how}: as icons', lambda: pg.get_by_role('radio', name='Icons').click()); smooth(pg, f'{how}: as a list', lambda: pg.get_by_role('radio', name='List').click())
        check(not pg.errs, f'no errors ({pg.errs[:2]})'); pg.context.close()

    # ---------- another list altogether, in the same place: both cross where they are, nothing slides; where most stay, they glide
    pg = page(); still = lambda r: all(len({round(x[1]) for f in r for x in f['rows'] if x[0] == k and x[5] == out and x[3] > .02}) == 1 for k, out in {(x[0], x[5]) for f in r for x in f['rows']})
    both = lambda r: [f for f in r if any(x[5] and x[3] > .1 for x in f['rows']) and any(not x[5] and x[3] > .1 for x in f['rows'])]
    lasts = lambda r: (lambda at: at[-1] - at[0] if at else 0)([f['t'] for f in r if any(x[5] for x in f['rows'])])
    for name, act, wait in (('a search with nothing the same', lambda: (pg.locator(f'{V} input').first.click(), pg.keyboard.type('paper')), 900), ('cleared', lambda: pg.keyboard.press('Escape'), 700)):
        r = film(pg, name, act, wait=wait); check(still(r) and len(both(r)) >= 4 and 120 <= lasts(r) <= 320, f'{name}: each row in its own place, both seen together ({len(both(r))} frames, {lasts(r):.0f} ms)')
    pg.locator(f'{V} input').first.click(); pg.keyboard.type('paper'); pg.wait_for_timeout(900); r = film(pg, 'refined', lambda: pg.keyboard.type(' 1'), wait=900)
    check(names(pg) == ['Paper 1.pdf', 'Paper 10.pdf'] and not any(x[0] == 'Paper 1.pdf' and x[5] for f in r for x in f['rows']) and len({round(x[1]) for f in r for x in f['rows'] if x[0] == 'Paper 10.pdf'}) > 3, 'the words refined, most of them staying: those glide, the others go'); pg.context.close()

    # ---------- deleted, brought back
    pg = page(); node(pg, 'Papers').dblclick(); node(pg, 'Paper 1.pdf').wait_for(); pg.wait_for_timeout(500); node(pg, 'Paper 1.pdf').click()
    smooth(pg, 'a delete', lambda: pg.keyboard.press('Delete')); check(picked(pg) == ['Paper 2.pdf'] and pg.evaluate("document.activeElement.matches('[data-list]')"), 'the next one picked, the keys in the list')
    smooth(pg, 'Undo', lambda: pg.get_by_role('button', name='Undo', exact=True).click(), wait=1000); check(picked(pg) == ['Paper 1.pdf'] and names(pg)[1] == 'Paper 1.pdf', 'back in its place, and picked')
    node(pg, 'Paper 10.pdf').click(); pg.keyboard.press('Delete'); pg.wait_for_timeout(700); check(picked(pg) == ['Paper 2.pdf'], 'the last one deleted: the one before picked')
    check(node(pg, 'Paper 2.pdf').get_attribute('title') in (None, ''), "a name that's seen whole: no tooltip of it")
    pg.context.close()

    # ---------- where a save goes
    pg = page(); d = pg.locator(P); ok = lambda: d.locator('#drive-pick-ok').inner_text().split('\n')[0]; name = d.locator('#drive-pick-name')
    pg.click('#drive-save'); d.locator(V).wait_for(); pg.wait_for_timeout(700)
    check(name.evaluate('(e) => e === document.activeElement && e.value.slice(e.selectionStart, e.selectionEnd)') == 'Paper 1' and ok() == 'Save in “PDFs”', f'the name to save under, but for its ending, written over; the button says where ({ok()})')
    d.locator('[data-drive-path] button', has_text='My files').click(); pg.wait_for_timeout(600); check(ok() == 'Save in “My files”', f'another folder: said ({ok()})')
    node(pg, 'Papers', P).click(); pg.wait_for_timeout(400); check(ok() == 'Save in “Papers”', 'one picked in the list: said'); node(pg, 'Papers', P).dblclick(); pg.wait_for_timeout(600)
    check(d.locator('[data-drive-aside]').count() == 3 and names(pg, P) == ['A rather long name for a folder of old things'], 'the files there are seen, faint'); d.locator('[data-drive-aside]').nth(2).click(); pg.wait_for_timeout(150)
    check(name.input_value() == 'Paper 10.pdf' and picked(pg, P) == [], 'one pressed: its name is taken, nothing picked')
    name.fill('Paper 2'); high = d.bounding_box()['height']; smooth(pg, 'a name taken', lambda: d.locator('#drive-pick-ok').click(), sel=f'{P} {V}', blank=99)
    check(d.locator('#drive-pick-clash').count() == 1 and name.input_value() == 'Paper 2.pdf' and d.bounding_box()['height'] == high, "asked in the footer's place, the window as high; the name has its ending again")
    pg.keyboard.press('Escape'); pg.wait_for_timeout(400); check(d.locator('#drive-pick-clash').count() == 0 and d.count() == 1, 'Escape: back from that first')
    name.fill('a/b'); pg.wait_for_timeout(250); check('A name can' in d.locator('[role=alert]').inner_text() and d.locator('#drive-pick-ok').is_disabled(), "a name that can't be: said as it's written")
    name.fill('New one'); d.locator('#drive-pick-ok').click(); d.wait_for(state='detached'); check(pg.locator('#drive-said').text_content().startswith('Papers/New one.pdf'), f"saved there, with its ending ({pg.locator('#drive-said').text_content()})")
    # (slow: the button says it's at work, a press beside it doesn't close the window; Cancel does)
    pg.click('#drive-save'); d.locator(V).wait_for(); pg.wait_for_timeout(600); pg.evaluate('__slow = 900'); d.locator('#drive-pick-ok').click(); pg.wait_for_timeout(350); pg.mouse.click(5, 5); pg.wait_for_timeout(300)
    check(d.count() == 1 and d.locator('#drive-pick-ok [data-spinner]').count() == 1, 'at work: said, and not closed by a press beside it'); d.locator('#drive-pick-cancel').click(); d.wait_for(state='detached'); pg.evaluate('__slow = 60'); check(pg.locator('#drive-said').text_content() == 'called off', '...Cancel: closed')
    pg.context.close()

    # ---------- Back, up, Escape
    pg = page(); d = pg.locator(P); pg.click('#drive-file'); node(pg, 'Papers', P).wait_for(); pg.wait_for_timeout(500); deep = 'A rather long name for a folder of old things'
    node(pg, 'Papers', P).dblclick(); pg.wait_for_timeout(500); node(pg, deep, P).dblclick(); pg.wait_for_timeout(500); d.locator('[data-drive-path] button').first.click(); pg.wait_for_timeout(500)
    pg.keyboard.press('Alt+ArrowLeft'); pg.wait_for_timeout(500); check(path(pg, P)[-1] == deep, 'Alt+←: back the way one went'); pg.keyboard.press('Alt+ArrowLeft'); pg.wait_for_timeout(500); check(path(pg, P) == ['My files', 'Papers'], '...and again')
    pg.keyboard.press('Backspace'); pg.wait_for_timeout(500); check(path(pg, P) == ['My files'], 'Backspace: up')
    d.locator('input').first.click(); pg.keyboard.type('old'); pg.wait_for_timeout(900); pg.keyboard.press('Enter'); pg.wait_for_timeout(100); check(picked(pg, P) == ['oldest.pdf'] and pg.evaluate("document.activeElement.matches('[data-list]')"), 'a search, Enter: to the first one')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(500); check(d.count() == 1 and d.locator('input').first.input_value() == '', 'Escape: the search cleared first')
    d.locator('input').first.click(); pg.keyboard.type('old'); pg.wait_for_timeout(900); d.locator('[data-drive-where]').click(); pg.wait_for_timeout(600); check(path(pg, P)[-1] == deep and picked(pg, P) == ['oldest.pdf'], 'where one is, pressed: there, and it picked')
    for _ in range(9):
        if d.count(): pg.keyboard.press('Alt+ArrowLeft'); pg.wait_for_timeout(450)
    check(d.count() == 0, 'Back with nowhere left to go back to: closed'); pg.context.close()

    # ---------- a slow server, a folder that can't be read
    pg = page(); pg.evaluate('__slow = 900'); node(pg, 'Papers').dblclick(); pg.wait_for_timeout(120); check(pg.locator('[data-drive-slow]').count() == 0, 'a folder pressed: nothing said at once'); pg.wait_for_timeout(400)
    check(pg.locator('[data-drive-slow]').count() == 1 and path(pg) == ['My files'], '...slow: said on it, the list as it was'); node(pg, 'AppData').dblclick(); pg.wait_for_timeout(1500); check(path(pg) == ['My files', 'AppData'], 'another pressed meanwhile: there')
    pg.evaluate('__slow = 60'); up(pg); pg.wait_for_timeout(500); pg.evaluate("__bad = document.querySelector('[data-drive-node=Papers]').dataset.key"); node(pg, 'Papers').dblclick(); pg.wait_for_timeout(500)
    check(path(pg) == ['My files'] and 'Papers' in names(pg) and pg.get_by_text('couldn’t be opened').count() > 0, "one that can't be read: as it was, and said"); pg.evaluate("__bad = ''"); pg.get_by_role('button', name='Try again').click(); pg.wait_for_timeout(500); check(path(pg) == ['My files', 'Papers'], '...again: there')

    # ---------- dropped
    DROP = """([files, kinds]) => { const t = document.querySelector('[data-drive-view] [data-drive-card]'), d = new DataTransfer(); for (const [n, k] of files) d.items.add(new File(['xxxx'], n, { type: k })); for (const k of kinds) t.dispatchEvent(new DragEvent(k, { dataTransfer: d, bubbles: true, cancelable: true })) }"""
    PDF = 'application/pdf'; over = pg.locator('[data-drive-drop]')
    pg.evaluate(DROP, [[['a.pdf', PDF]], ['dragover']]); pg.wait_for_timeout(250); check('“Papers”' in over.inner_text() and over.get_attribute('data-drive-drop') == 'yes', f'held over it: where they would go ({over.inner_text()!r})')
    pg.evaluate(DROP, [[['a.txt', 'text/plain']], ['dragover']]); pg.wait_for_timeout(100); check(over.get_attribute('data-drive-drop') == 'no' and 'PDF' in over.inner_text(), "what can't be put there: said"); pg.evaluate('__slow = 150')
    r = smooth(pg, 'dropped', lambda: pg.evaluate(DROP, [[['Paper 3.pdf', PDF], ['a.txt', 'text/plain'], ['bad.pdf', PDF], ['Paper 4.pdf', PDF]], ['drop']]), wait=300); pg.evaluate(DROP, [[['Paper 5.pdf', PDF]], ['drop']]); pg.wait_for_timeout(200)
    check('of 4' in pg.locator('[data-drive-sending]').inner_text(), f"more dropped meanwhile: after those ({pg.locator('[data-drive-sending]').inner_text()!r})"); pg.wait_for_timeout(3300)
    told = ' '.join(pg.locator('[data-sonner-toast]').all_inner_texts()); check({'Paper 3.pdf', 'Paper 4.pdf', 'Paper 5.pdf'} == set(picked(pg)) and 'a.txt' in told and 'bad.pdf' in told and pg.locator('[data-drive-sending]').count() == 0, f'all but the two that could not be, picked; those said ({picked(pg)})')
    pg.evaluate('__slow = 600'); pg.evaluate(DROP, [[['Late.pdf', PDF], ['Later.pdf', PDF]], ['drop']]); pg.wait_for_timeout(300); pg.get_by_role('button', name='Stop').click(); pg.wait_for_timeout(2500); check(not any(x.startswith('Late') for x in names(pg)) and pg.locator('[data-drive-sending]').count() == 0, 'called off: neither is there')
    check(pg.locator('[data-drive-heard]').first.inner_text() != '', f"what was done, for a screen reader ({pg.locator('[data-drive-heard]').first.inner_text()!r})"); check(not pg.errs, f'no errors ({pg.errs[:2]})'); pg.context.close()

    # ---------- as it's painted: what comes is seen whole on its way, its name too (a picture, at a tenth of the speed: places and opacity don't tell)
    import base64
    INK = """async ([png]) => { const i = new Image(); i.src = 'data:image/png;base64,' + png; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0)
      const d = g.getImageData(0, 0, i.width, i.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] < 560) n++; return n }"""
    ink = lambda pg, l: pg.evaluate(INK, [base64.b64encode(pg.screenshot(clip=l.bounding_box())).decode()])
    pg = page(); node(pg, 'Papers').dblclick(); pg.wait_for_timeout(700); node(pg, 'Paper 10.pdf').click(); pg.keyboard.press('Delete'); pg.wait_for_timeout(700); slow = pg.context.new_cdp_session(pg); slow.send('Animation.enable'); slow.send('Animation.setPlaybackRate', {'playbackRate': .1})
    pg.get_by_role('button', name='Undo', exact=True).click(); one = node(pg, 'Paper 10.pdf'); one.wait_for(); pg.wait_for_timeout(1300)
    on = one.evaluate('(e) => e.getAnimations().some((a) => a.playState === "running")'); parts = {k: ink(pg, one.locator(x).first) for k, x in (('kind', 'svg'), ('name', '[data-drive-name]'))}
    check(on and all(n > 15 for n in parts.values()), f'one brought back, as its room opens: its picture and its name are painted ({parts})'); pg.context.close()
    pg = page(); slow = pg.context.new_cdp_session(pg); slow.send('Animation.enable'); pg.locator(f'{V} input').first.click(); pg.keyboard.type('paper'); one = node(pg, 'Paper 10.pdf')
    pg.evaluate("() => { const look = () => { const el = document.querySelector('[data-drive-place=here] [data-drive-node=\"Paper 10.pdf\"]'); if (!el) return requestAnimationFrame(look); window.__box = el.getBoundingClientRect().top }; look() }"); one.wait_for(); pg.wait_for_timeout(90); parts = {k: ink(pg, one.locator(x).first) for k, x in (('kind', 'svg'), ('name', '[data-drive-name]'), ('where', '[data-drive-where]'))}
    check(all(n > 15 for n in parts.values()) and abs(one.bounding_box()['y'] - pg.evaluate('__box')) < 1, f'one found: whole, and in its own place from its first frame ({parts})'); pg.context.close()

    # ---------- a phone
    pg = page('?only=drive', viewport={'width': 360, 'height': 740}, is_mobile=True, has_touch=True); d = pg.locator(P); pg.evaluate("document.querySelector('#drive-file').click()"); node(pg, 'Papers', P).wait_for(); pg.wait_for_timeout(500)
    check(d.locator(f'{V} > div').first.bounding_box()['height'] <= 40 and node(pg, 'Papers', P).bounding_box()['height'] == 48 and pg.evaluate('document.documentElement.scrollWidth') <= 360, 'a phone: one row of tools, rows of 48, nothing wider than the screen')
    d.locator('[data-drive-tools]').tap(); pg.locator('[role=menuitem]').first.wait_for(); check([x.split(':')[0].strip() for x in pg.locator('[role=menuitem]').all_inner_texts()] == ['Recent', 'Upload', 'Icons', 'Sort by'], 'the others in its ⋯ (the sorts in "Sort by ▸", csw-studio task 07)'); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    check(not pg.errs, f'no errors ({pg.errs[:2]})'); pg.context.close()

    # ---------- less motion
    pg = page('?motion=system', reduced_motion='reduce'); r = film(pg, 'still', lambda: node(pg, 'Papers').dblclick()); check(len({round(x[2]) for f in r for x in f['rows']}) == 1, 'less motion asked for: nothing slides'); pg.context.close()

    # ---------- strips of frames, to look at
    if strips := os.environ.get('DRIVE_FILM'):
        for nm, start, act in (('folder', None, lambda: node(pg, 'Papers').dblclick()), ('search', None, lambda: (pg.locator(f'{V} input').first.click(), pg.keyboard.type('paper'))), ('delete', 'Papers', lambda: (node(pg, 'Paper 1.pdf').click(), pg.keyboard.press('Delete')))):
            pg = page(); cdp = pg.context.new_cdp_session(pg); shots = []
            if start: node(pg, start).dblclick(); pg.wait_for_timeout(700)
            cdp.on('Page.screencastFrame', lambda e: (shots.append(e['data']), cdp.send('Page.screencastFrameAck', {'sessionId': e['sessionId']})))
            cdp.send('Page.startScreencast', {'format': 'png', 'everyNthFrame': 1}); act(); pg.wait_for_timeout(900); cdp.send('Page.stopScreencast'); at = pg.locator(V).first.bounding_box()
            import base64
            folder = pathlib.Path(strips) / nm; folder.mkdir(parents=True, exist_ok=True)
            for i, s in enumerate(shots): (folder / f'{i:03}.png').write_bytes(base64.b64decode(s))
            (folder / 'at.txt').write_text(' '.join(str(round(at[k])) for k in ('x', 'y', 'width', 'height'))); pg.context.close()
    b.close()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
