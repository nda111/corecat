""""What's new" in the sidebar's foot (components/whats-new.tsx), in Chromium, in the demo (?only=sidebar):
- a first visit: the row there, not lit, the newest noted as seen; nothing opens by itself;
- news newer than what was seen: lit (the bulb's light breathing); opened, out, and out after a reload; opened again at any time;
  opened in another tab, out here too;
- the window, paged: the newest version's features a page each (a picture, an icon), then "Earlier" with the versions before and the
  releases' link; ‹ ›, the dots, ←/→ and a swipe; pages slide and cross-fade, all as tall; only "Earlier" scrolls, the head and the
  dots staying; it opens at the first page, fades in and out without growing; Escape closes it; one version alone: no "Earlier";
- folded to the rail: the bulb alone, lit the same; less motion asked: the light still; Korean words; no news given: no row.
Run from corecat/: uv run python ui/test/whats_new.py [folder for pictures]"""
import functools, http.server, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
UI = HERE.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
out = tempfile.mkdtemp(prefix='corecat-news-')
subprocess.run(['npx', 'vite', 'build', 'demo', '--outDir', out, '--emptyOutDir'], cwd=UI, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=out))
threading.Thread(target=srv.serve_forever, daemon=True).start()
HOME = f'http://127.0.0.1:{srv.server_port}/?only=sidebar&app=dbcat'
failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


def shot(pg, name, sel=None, **kw):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        (pg.locator(sel) if sel else pg).screenshot(path=str(SHOTS / f'{name}.png'), **kw)


lit = lambda pg: pg.evaluate("!!document.querySelector('#side-news .corecat-bulb[data-lit]')")
light = lambda pg: pg.evaluate("+getComputedStyle(document.querySelector('#side-news .corecat-bulb-light')).opacity")
seen = lambda pg: pg.evaluate("localStorage.getItem('corecat-news-seen:dbcat')")
dialog = '#corecat-news'
breathing = lambda pg: pg.evaluate("document.getAnimations().filter(a => a.animationName === 'corecat-bulb-breath' && a.playState === 'running').length")

with sync_playwright() as p:
    # (scrollbars drawn, as Chrome on Linux or Windows draws them: classic, not overlay. Playwright hides them by default)
    b = p.chromium.launch(executable_path=str(CHROME), ignore_default_args=['--hide-scrollbars'], args=['--disable-features=OverlayScrollbar'])
    ctx = b.new_context(device_scale_factor=2, viewport={'width': 760, 'height': 760})
    pg = ctx.new_page()
    # ---------- a first visit ----------
    pg.goto(HOME); pg.wait_for_selector('#side-news'); time.sleep(.8)
    check(not lit(pg) and seen(pg) == '1.2.0', f'a first visit: not lit, the newest noted as seen ({seen(pg)})')
    check(pg.locator(dialog).count() == 0, 'nothing opened by itself')
    names = pg.eval_on_selector_all('[data-side-foot] > button, [data-side-foot] > *', "els => els.map(e => e.textContent.trim())")
    check(names[:2] == ['Install the app', "What's new"], f'right under "Install the app" ({names[:3]})')
    shot(pg, '2-out-light', '#demo-sidebar')
    fresh = b.new_context(viewport={'width': 760, 'height': 760})
    fresh.add_init_script("if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); localStorage.setItem('corecat:device', 'new-one') }")
    fp = fresh.new_page(); fp.goto(HOME); fp.wait_for_selector('#side-news'); time.sleep(.8)
    check(not lit(fp) and seen(fp) == '1.2.0', "a first visit whose sync has already kept this browser's id: still a first visit")
    fresh.close()
    for _ in range(2):
        fresh = b.new_context(viewport={'width': 760, 'height': 760})
        fp = fresh.new_page(); fp.goto(HOME + '&writes'); fp.wait_for_selector('#side-news'); time.sleep(.8)
        ok = not lit(fp) and seen(fp) == '1.2.0' and fp.evaluate("localStorage.getItem('demo:settings') === '{}'")
        fresh.close()
        if not ok: break
    check(ok, "a first visit whose page keeps its settings and opens its database at once, as an app does: still a first visit (twice)")
    again = b.new_context(viewport={'width': 760, 'height': 760})
    ap = again.new_page(); ap.goto(HOME + '&news=none&writes'); ap.wait_for_selector('#side-install'); time.sleep(.5)
    ap.evaluate("localStorage.removeItem('demo:settings'); localStorage.removeItem('corecat-news-seen:dbcat')")  # (as 1.6 left it: no record of news)
    ap.goto(HOME + '&writes'); ap.wait_for_selector('#side-news'); time.sleep(.8)
    check(lit(ap), '...the next visit, its database there from before: lit')
    again.close()
    # ---------- someone who used the app before 1.7.0: no record of news, but the app's keys, or its data ----------
    old = b.new_context(viewport={'width': 760, 'height': 760})
    old.add_init_script("if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); localStorage.setItem('corecat:device', 'd-1'); localStorage.setItem('corecat-drive', '{\"view\":\"list\"}') }")
    op = old.new_page(); op.goto(HOME); op.wait_for_selector('#side-news'); time.sleep(.8)
    check(lit(op) and seen(op) is None, f"1.6's keys, no record of news: lit, nothing noted till it's opened ({seen(op)})")
    op.reload(); op.wait_for_selector('#side-news'); time.sleep(.6)
    check(lit(op), '...still lit after a refresh')
    op.click('#side-news'); op.wait_for_selector(dialog); time.sleep(.3)
    check(not lit(op) and seen(op) == '1.2.0', '...opened: out, noted')
    old.close()
    data = b.new_context(viewport={'width': 760, 'height': 760})
    dp = data.new_page(); dp.goto(HOME + '&news=none'); dp.wait_for_selector('#side-install')
    dp.evaluate("new Promise(r => { const q = indexedDB.open('an-app'); q.onsuccess = () => { q.result.close(); r() } })")
    dp.evaluate("localStorage.clear()")
    dp.goto(HOME); dp.wait_for_selector('#side-news'); time.sleep(.8)
    check(lit(dp) and seen(dp) is None, "only the app's data in IndexedDB, no keys: lit")
    data.close()
    known = b.new_context(viewport={'width': 760, 'height': 760})
    kp = known.new_page(); kp.goto(HOME + '&known=1'); kp.wait_for_selector('#side-news'); time.sleep(.8)
    check(lit(kp), "nothing corecat sees, but the app says it's known here: lit")
    known.close()
    # ---------- lit, then opened ----------
    pg.goto(HOME + '&seen=1.1.0'); pg.wait_for_selector('#side-news'); time.sleep(1)
    check(lit(pg) and light(pg) > .3, f'news newer than seen: lit, its light on ({light(pg):.2f})')
    check(breathing(pg) >= 1, '...breathing')
    check('(new)' in pg.inner_text('#side-news'), 'a screen reader is told it too')
    shot(pg, '1-lit-light', '#demo-sidebar')
    # (the glow's frames: one breath and back, 3.2s each way)
    frames = []
    if SHOTS:
        for i in range(14):
            f = SHOTS / f'frame-{i:02d}.png'
            pg.locator('#side-news').screenshot(path=str(f)); frames.append(f); time.sleep(.46)
    # (a second tab opens it: out here too, dimming over .6s: its frames)
    other = ctx.new_page(); other.goto(HOME); other.wait_for_selector('#side-news')
    other.click('#side-news'); other.wait_for_selector(dialog)
    dim = []
    for i in range(8):
        if SHOTS:
            f = SHOTS / f'dim-{i:02d}.png'; pg.locator('#side-news').screenshot(path=str(f)); dim.append(f)
        time.sleep(.09)
    time.sleep(.6)
    check(not lit(pg) and light(pg) < .01, 'opened in another tab: out here too')
    other.close()
    pg.goto(HOME + '&seen=1.1.0'); pg.wait_for_selector('#side-news'); time.sleep(.6)
    # (opening: faded, not grown)
    pg.click('#side-news')
    t = pg.evaluate("""() => new Promise(r => requestAnimationFrame(() => setTimeout(() => {
        const d = document.querySelector('#corecat-news'), s = getComputedStyle(d)
        r({ o: +s.opacity, t: s.transform })
    }, 60)))""")
    scale = 1.0 if t['t'] == 'none' else float(t['t'].split('(')[1].split(',')[0])
    check(t['o'] < 1 and abs(scale - 1) < .001, f'opening: fades in, no growing ({t})')
    time.sleep(.5)
    check(not lit(pg) and seen(pg) == '1.2.0', 'opened: out, the newest seen')
    page = lambda: pg.evaluate("+document.querySelector('#corecat-news').dataset.page")
    said = lambda: pg.inner_text('#corecat-news [data-slot=dialog-description]')
    height = lambda: pg.evaluate("document.querySelector('#corecat-news').getBoundingClientRect().height")
    dots = pg.locator('.corecat-news-dots > button').count()
    check(page() == 0 and '1.2.0' in said() and dots == 4, f"the first page of the newest, 1.2.0: 3 features and Earlier, 4 dots ({said()!r}, {dots})")
    check(pg.locator('#corecat-news .corecat-news-page[data-current] img').count() == 1, "...its picture")
    h0 = height()
    shot(pg, '5-page-1-picture')
    pg.click('#news-next')
    mid = pg.evaluate("""() => new Promise(r => setTimeout(() => { const d = document.querySelector('#corecat-news')
        r({ x: new DOMMatrix(getComputedStyle(d.querySelector('.corecat-news-track')).transform).e, w: d.querySelector('.corecat-news-stage').clientWidth,
            o: [...d.querySelectorAll('.corecat-news-page')].slice(0, 2).map(e => +getComputedStyle(e).opacity) }) }, 90))""")
    check(-mid['w'] < mid['x'] < 0 and all(0 < o < 1 for o in mid['o']), f'a page to the next: the two slide and cross-fade ({mid})')
    time.sleep(.5)
    check(page() == 1 and pg.locator('#corecat-news .corecat-news-page[data-current] .corecat-news-icon').count() == 1, 'the next: its icon, large')
    shot(pg, '6-page-2-icon')
    pg.keyboard.press('ArrowRight'); time.sleep(.45)
    check(page() == 2 and pg.locator('#corecat-news .corecat-news-page[data-current] .corecat-news-icon').count() == 1, '→: the next (no icon given: a lightbulb)')
    pg.keyboard.press('ArrowRight'); time.sleep(.45)
    vs = pg.eval_on_selector_all('#corecat-news [data-news-version]', 'els => els.map(e => e.dataset.newsVersion)')
    check(page() == 3 and said() == 'Earlier' and vs == ['1.1.0'], f'→: "Earlier", the versions before ({vs})')
    check(abs(height() - h0) < 1, f'every page as tall ({h0}, {height()})')
    check(pg.get_attribute('#corecat-news a', 'href') == 'https://github.com/nda111/dbcat/releases' and pg.get_attribute('#corecat-news a', 'target') == '_blank',
          "the releases' link at its end, in a new tab")
    pg.keyboard.press('ArrowRight'); time.sleep(.3)
    check(page() == 3 and pg.is_disabled('#news-next'), '→ at the last: stays')
    shot(pg, '7-earlier')
    pg.click('.corecat-news-dots > button >> nth=0'); time.sleep(.45)
    check(page() == 0 and pg.is_disabled('#news-back'), 'a dot: its page')
    pg.keyboard.press('ArrowLeft'); time.sleep(.3)
    check(page() == 0, '← at the first: stays')
    pg.keyboard.press('ArrowRight'); time.sleep(.45)
    pg.keyboard.press('Escape')
    o = pg.evaluate("() => new Promise(r => setTimeout(() => { const d = document.querySelector('#corecat-news'); r(d ? +getComputedStyle(d).opacity : 0) }, 70))")
    time.sleep(.5)
    check(0 < o < 1 and pg.locator(dialog).count() == 0, f'Escape: it fades out, and is gone ({o:.2f})')
    pg.goto(HOME); pg.wait_for_selector('#side-news'); time.sleep(.6)
    check(not lit(pg), 'reloaded: still out')
    pg.click('#side-news'); pg.wait_for_selector(dialog); time.sleep(.4)
    check(page() == 0, 'opened again, at any time: at the first page'); pg.keyboard.press('Escape'); time.sleep(.4)
    # ---------- by itself, with no sidebar (hubcat's site, in its header) ----------
    hp = b.new_context(viewport={'width': 760, 'height': 760}).new_page()
    hp.goto(HOME + '&seen=1.1.0'); hp.wait_for_selector('#head-news'); time.sleep(.8)
    m = hp.evaluate("() => { const s = document.querySelector('#head-news svg').getBoundingClientRect(); return { w: s.width, lit: !!document.querySelector('#head-news [data-lit]') } }")
    check(m['lit'] and m['w'] == 16, f'Bulb, useNews and NewsDialog by themselves: lit, the bulb 16px ({m})')
    hp.click('#head-news'); hp.wait_for_selector(dialog); time.sleep(.4)
    check(hp.evaluate("!document.querySelector('#head-news [data-lit]') && !document.querySelector('#side-news [data-lit]')"), '...opened: out, and the sidebar\'s too')
    hp.context.close()
    # ---------- a computer's screen: about 720 wide, the picture its full width ----------
    for wd, ht in ((1400, 900), (1920, 1080)):
        big = b.new_context(device_scale_factor=1, viewport={'width': wd, 'height': ht})
        bp = big.new_page(); bp.goto(HOME + '&news=long'); bp.wait_for_selector('#side-news'); bp.click('#side-news'); bp.wait_for_selector(dialog); time.sleep(.6)
        m = bp.evaluate("""() => { const d = document.querySelector('#corecat-news').getBoundingClientRect(), p = document.querySelector('#corecat-news [data-current] .corecat-news-picture').getBoundingClientRect()
            return { w: d.width, h: d.height, top: d.top, pw: p.width, ph: p.height } }""")
        check(abs(m['w'] - 720) < 1 and m['pw'] > 660 and abs(m['pw'] / m['ph'] - 1.6) < .01 and m['top'] > 0 and m['top'] + m['h'] < ht,
              f'{wd}×{ht}: the window 720 wide, its picture its width, within the screen ({m})')
        shot(bp, f'13-computer-{wd}')
        bp.click('.corecat-news-dots > button >> nth=-1'); time.sleep(.6)
        shot(bp, f'13-computer-{wd}-earlier')
        big.close()
    small = b.new_context(viewport={'width': 1400, 'height': 640}).new_page()
    small.goto(HOME); small.wait_for_selector('#side-news'); small.click('#side-news'); small.wait_for_selector(dialog); time.sleep(.6)
    m = small.evaluate("() => { const d = document.querySelector('#corecat-news').getBoundingClientRect(); return { top: d.top, bottom: d.bottom } }")
    check(m['top'] >= 0 and m['bottom'] <= 640, f'a low screen: the picture smaller, the window still within it ({m})')
    small.context.close()
    # ---------- the wheel, a trackpad, the keys (an input, on any screen) ----------
    wp = b.new_context(device_scale_factor=1, viewport={'width': 900, 'height': 800}).new_page()
    wp.goto(HOME + '&news=long'); wp.wait_for_selector('#side-news'); wp.click('#side-news'); wp.wait_for_selector(dialog); time.sleep(.5)
    wcdp = wp.context.new_cdp_session(wp)
    sb = wp.locator('#corecat-news .corecat-news-stage').bounding_box()
    mx, my = sb['x'] + sb['width'] / 2, sb['y'] + sb['height'] / 2
    wp.mouse.move(mx, my)
    wpage = lambda: wp.evaluate("+document.querySelector('#corecat-news').dataset.page")
    # (the give: a page with no ScrollArea, on the page; one with, on what scrolls in its ScrollArea, its own)
    given = lambda: wp.evaluate("""(() => { const y = (e) => parseFloat(((e && e.style.translate) || '0 0').split(' ')[1]) || 0
        const p = document.querySelector('#corecat-news .corecat-news-page[data-current]'); return y(p) + y(p.querySelector('[data-scroller]')) })()""")
    thumbAt = lambda: wp.evaluate("document.querySelector('#corecat-news [data-current] [data-scroll-thumb]').getBoundingClientRect().bottom")
    # (the most it gives over the next while, sampled each frame: it eases out and back, not a jump)
    peak = lambda ms=250: wp.evaluate(f"""new Promise(r => {{ const y = (e) => parseFloat(((e && e.style.translate) || '0 0').split(' ')[1]) || 0, t0 = performance.now(), seen = []
        const f = () => {{ const p = document.querySelector('#corecat-news .corecat-news-page[data-current]'); seen.push(y(p) + y(p.querySelector('[data-scroller]')))
          if (performance.now() - t0 < {ms}) requestAnimationFrame(f); else r(seen) }}; f() }})""")
    native = lambda: wp.evaluate("[...document.querySelectorAll('#corecat-news *')].filter(e => e.offsetWidth - e.clientWidth > 2 || e.offsetHeight - e.clientHeight > 2).map(e => e.className.toString().slice(0, 40))")
    top = lambda: wp.evaluate("document.querySelector('#corecat-news [data-current] [data-scroller]').scrollTop")
    room = lambda: wp.evaluate("(s => s.scrollHeight - s.clientHeight)(document.querySelector('#corecat-news [data-current] [data-scroller]'))")
    strips = {}

    def film(name, n=8, gap=.04):
        if not SHOTS:
            return
        fs = strips.setdefault(name, [])
        for _ in range(n):
            f = SHOTS / f'{name}-{len(fs):02d}.png'; wp.locator('#corecat-news').screenshot(path=str(f)); fs.append(f); time.sleep(gap)

    def pad(deltas, gap=.016):
        """A trackpad: a stream of small wheel events, close together"""
        for d in deltas:
            wcdp.send('Input.dispatchMouseEvent', {'type': 'mouseWheel', 'x': mx, 'y': my, 'deltaX': 0, 'deltaY': d}); time.sleep(gap)
    wp.mouse.wheel(0, 100); film('wheel-notch', 6)
    time.sleep(.5)
    check(wpage() == 1, f'a page that doesn\'t scroll: a notch down, the next page ({wpage()})')
    wp.mouse.wheel(0, -100); time.sleep(.5)
    check(wpage() == 0, 'a notch up: the one before')
    wp.mouse.wheel(0, -100); time.sleep(.05)
    g = given(); time.sleep(.6)
    check(wpage() == 0 and g > 5 and given() == 0, f'up at the first page: it gives, and comes back ({g:.1f} px)')
    flick = [3, 8, 16, 28, 36, 40, 38, 34, 30, 26, 22, 19, 16, 13, 11, 9, 7, 6, 5, 4, 3, 2, 2, 1, 1, 1]
    for i in range(0, len(flick), 3):  # (a frame every few events: Playwright's calls are one at a time)
        pad(flick[i:i + 3]); film('trackpad-flick', 1, 0)
    time.sleep(.5)
    check(wpage() == 1, f'a trackpad flick and its momentum: one page, never two ({wpage()})')
    time.sleep(.3)
    wp.keyboard.press('PageDown'); time.sleep(.45)
    check(wpage() == 2, f'PageDown: the next ({wpage()})')
    wp.mouse.wheel(0, 100); time.sleep(.6)
    check(wpage() == 3 and top() == 0, f'down into "Earlier": at its top ({wpage()}, {top()})')
    # (in its middle, every delta moves it, as in any ScrollArea: a real mouse's notches, steady and fast; a trackpad's stream)
    time.sleep(.3)
    for _ in range(5):
        wp.mouse.wheel(0, 100); time.sleep(.06)
    time.sleep(.6)
    t5 = top()
    check(abs(t5 - 500) < 3, f'five notches 60 ms apart in its middle: 500 px, none lost ({t5})')
    pad([-10] * 20)
    time.sleep(.4)
    check(abs(top() - (t5 - 200)) < 3, f'a trackpad stream up, 20 × 10 px: 200 px ({t5} → {top()})')
    for _ in range(3):
        wp.mouse.wheel(0, 120); time.sleep(.03)
    time.sleep(.6)
    check(abs(top() - (t5 - 200 + 360)) < 3 or abs(top() - room()) < 1, f'three notches of 120, 30 ms apart: 360 px, or its end ({top()})')
    # (a wheel spun on into the bottom: it stops there, held while it spins, nothing given; turned back, it scrolls at once)
    for _ in range(12):
        wp.mouse.wheel(0, 100); time.sleep(.06)
    gs = given(); time.sleep(.3)
    check(abs(top() - room()) < 1 and gs == 0 and wpage() == 3, f'a wheel spun on into the bottom: it stops there, held, nothing given ({top()}/{room()}, {gs})')
    wp.mouse.wheel(0, -100); time.sleep(.5)
    check(room() - top() > 90, f'turned back at once, with no pause: it scrolls ({top()}/{room()})')
    wp.evaluate("document.querySelector('#corecat-news [data-current] [data-scroller]').scrollTop = 0"); time.sleep(.4)
    # (scrolled to its bottom by a long trackpad stream: it stops there, its momentum held, nothing given)
    pad([40] * 30 + [30, 24, 18, 12, 8, 5, 3, 2, 1, 1], .016)
    gs = given(); time.sleep(.4)
    check(wpage() == 3 and abs(top() - room()) < 1 and gs == 0, f'scrolled into its bottom: it stops there, firm, the rest of the flick held ({top()}/{room()}, {gs})')
    time.sleep(.3)
    t0 = thumbAt()
    wp.mouse.wheel(0, 100); seen = peak(); t1 = thumbAt(); gb = min(seen)
    steps = [abs(a - b_) for a, b_ in zip(seen, seen[1:])]
    check(abs(t1 - t0) < .5, f'pushed past the bottom: its bar stays at the end (only shrinking against it, as any ScrollArea\'s), only what\'s in it gives ({t0} → {t1})')
    check(-61 < gb < -8 and len([x for x in seen if x]) >= 5 and max(steps) < abs(gb) * .85, f'...eased out and back over frames, never all at once (most {gb:.1f}, {len(seen)} frames, biggest step {max(steps):.1f})')
    wp.mouse.wheel(0, 100); film('earlier-push-bottom', 7, .04)
    check(native() == [], f'no scrollbar of the browser\'s own in the window, scrollbars drawn ({native()})')
    time.sleep(.8)
    check(given() == 0 and wpage() == 3, f'a fresh push past the bottom: it gives, then comes back ({gb:.1f})')
    seen = []
    for _ in range(4):
        wp.mouse.wheel(0, 100); seen += peak(50)
    seen += peak(200); g = min(seen); time.sleep(.6)
    check(wpage() == 3 and -61 < g < -8 and given() == 0, f'pushed hard past the bottom of the last page: it gives, never past 60, and comes back ({g:.1f})')
    # (to its top, then a fresh push up past it: on to the page before)
    pad([-40] * 60, .012)
    time.sleep(.4)
    check(top() == 0 and wpage() == 3, f'scrolled up into its top: it stops there ({top()})')
    time.sleep(.3)
    wp.mouse.wheel(0, -100); g1 = given()
    wp.mouse.wheel(0, -100); g2 = given()
    wp.mouse.wheel(0, -100); film('earlier-push-through', 8, .04)
    time.sleep(.5)
    check(0 < max(g1, g2) < 61 and wpage() == 2, f'a fresh push up past its top: it gives, and three notches turn back to the page before ({g1:.1f}, {g2:.1f}; {wpage()})')
    wp.keyboard.press('Space'); time.sleep(.6)
    check(wpage() == 3 and top() == 0, f'Space: the next ("Earlier", at its top) ({wpage()})')
    wp.keyboard.press('ArrowDown'); time.sleep(.5)
    check(top() > 20 and wpage() == 3, f'↓ on a page that scrolls: it scrolls ({top()})')
    wp.keyboard.press('PageUp'); time.sleep(.5)
    check(wpage() == 3, f'PageUp in "Earlier": it scrolls up first ({wpage()}, {top()})')
    if SHOTS and strips:
        from PIL import Image
        for name, fs in strips.items():
            ims = [Image.open(f_) for f_ in fs]
            w_, h_ = ims[0].size
            sc = .45
            out_ = Image.new('RGB', (int(w_ * sc) * len(ims), int(h_ * sc)), 'white')
            for i, im in enumerate(ims):
                out_.paste(im.resize((int(w_ * sc), int(h_ * sc))), (i * int(w_ * sc), 0))
            out_.save(SHOTS / f'{name}-strip.png')
            for f_ in fs: f_.unlink()
    still_ = b.new_context(viewport={'width': 900, 'height': 800}, reduced_motion='reduce').new_page()
    still_.goto(HOME + '&motion=system'); still_.wait_for_selector('#side-news')
    still_.click('#side-news'); still_.wait_for_selector(dialog); time.sleep(.4)
    sb2 = still_.locator('#corecat-news .corecat-news-stage').bounding_box(); still_.mouse.move(sb2['x'] + 50, sb2['y'] + 50)
    still_.mouse.wheel(0, -100); time.sleep(.03)
    g = still_.evaluate("document.querySelector('#corecat-news .corecat-news-page[data-current]').style.translate")
    still_.mouse.wheel(0, 100); time.sleep(.1)
    check(g == '' and still_.evaluate("+document.querySelector('#corecat-news').dataset.page") == 1, f'less motion: no give; a notch turns at once ({g!r})')
    still_.context.close()
    wp.context.close()
    # ---------- a swipe ----------
    tp = b.new_context(device_scale_factor=2, viewport={'width': 400, 'height': 760}, has_touch=True, is_mobile=True).new_page()
    tp.goto(HOME + '&news=long'); tp.wait_for_selector('#side-news'); tp.tap('#side-news'); tp.wait_for_selector(dialog); time.sleep(.5)
    cdp = tp.context.new_cdp_session(tp)
    box = tp.locator('#corecat-news .corecat-news-stage').bounding_box()
    y = box['y'] + box['height'] / 2

    W = tp.evaluate("document.querySelector('#corecat-news .corecat-news-stage').clientWidth")
    track = lambda: tp.evaluate("new DOMMatrix(getComputedStyle(document.querySelector('#corecat-news .corecat-news-track')).transform).e")
    pp = lambda: tp.evaluate("+document.querySelector('#corecat-news').dataset.page")
    touch = lambda kind, px=None, py=None: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if px is None else [{'x': px, 'y': py if py is not None else y}]})

    def drag(x0, x1, ms=300, steps=12, frames=None, dy=0):
        """A finger from x0 to x1 over ms; held there: the track's x as it is, then let go"""
        touch('touchStart', x0)
        for i in range(1, steps + 1):
            touch('touchMove', x0 + (x1 - x0) * i / steps, y + dy * i / steps); time.sleep(ms / 1000 / steps)
            if frames is not None and i % 3 == 0:
                f = SHOTS / f'swipe-{len(frames):02d}.png'; tp.locator('#corecat-news').screenshot(path=str(f)); frames.append(f)
        held = track()
        touch('touchEnd')
        return held
    left, right = box['x'] + box['width'] * .85, box['x'] + box['width'] * .15
    swipe_frames = [] if SHOTS else None
    held = drag(left, box['x'] + box['width'] * .45, ms=500, frames=swipe_frames)
    moved = box['width'] * .4
    check(abs(held + moved) < 3, f'held mid-swipe: the page follows the finger 1:1 ({held:.1f} for {-moved:.1f})')
    if SHOTS:
        for i in range(4):
            time.sleep(.07); f = SHOTS / f'swipe-{len(swipe_frames):02d}.png'; tp.locator('#corecat-news').screenshot(path=str(f)); swipe_frames.append(f)
    time.sleep(.6)
    check(pp() == 1 and abs(track() + W) < 1, f'let go past a third: on to the next page ({pp()}, {track():.1f})')
    drag(left, left - W * .2, ms=500); time.sleep(.6)
    check(pp() == 1 and abs(track() + W) < 1, f'let go short of a third, slowly: springs back ({pp()})')
    drag(left, left - W * .2, ms=40, steps=4); time.sleep(.6)
    check(pp() == 2, f'a quick flick, short: on to the next ({pp()})')
    drag(right, right + W * .2, ms=40, steps=4); time.sleep(.6)
    drag(right, right + W * .2, ms=40, steps=4); time.sleep(.6)
    check(pp() == 0, f'flicked back twice: the first page ({pp()})')
    held = drag(right, right + W * .6, ms=400); time.sleep(.6)
    check(0 < held < W * .6 / 2 and pp() == 0 and abs(track()) < 1, f'past the first page: it gives, with resistance, and comes back ({held:.1f} for {W * .6:.1f})')
    shares = []
    for d in (.15, .45, .9):
        start = box['x'] + 10
        shares.append(drag(start, start + W * d, ms=400) / (W * d)); time.sleep(.6)
    band = lambda d: 1 - 1 / (d * .55 + 1)
    check(shares[0] > shares[1] > shares[2] and all(abs(s_ - band(d) / d) < .02 for s_, d in zip(shares, (.15, .45, .9))) and abs(track()) < 1,
          f'pulled further past the first page: an ever smaller share, as a rubber band; back after ({[round(x_, 3) for x_ in shares]})')
    for _ in range(3):
        drag(left, right, ms=200); time.sleep(.6)
    check(pp() == 3, f'to "Earlier" ({pp()})')
    held = drag(left, right, ms=400); time.sleep(.6)
    check(-3 * W - W * .7 / 2 < held < -3 * W and pp() == 3, f'past the last page: it gives, with resistance, and comes back ({held + 3 * W:.1f})')
    st = tp.evaluate("document.querySelector('#corecat-news [data-current] [data-scroller]').scrollTop")
    held = drag(box['x'] + box['width'] * .5, box['x'] + box['width'] * .5 - 20, ms=300, dy=-160); time.sleep(.6)
    st2 = tp.evaluate("document.querySelector('#corecat-news [data-current] [data-scroller]').scrollTop")
    check(abs(held + 3 * W) < 1 and pp() == 3, f'a move up: the page stays, it is the scroll\'s ({held + 3 * W:.1f}; scrolled {st} → {st2})')
    if SHOTS and swipe_frames:
        from PIL import Image
        ims = [Image.open(f) for f in swipe_frames]
        w_, h_ = ims[0].size
        sc = 0.5
        out_ = Image.new('RGB', (int(w_ * sc) * len(ims), int(h_ * sc)), 'white')
        for i, im in enumerate(ims):
            out_.paste(im.resize((int(w_ * sc), int(h_ * sc))), (i * int(w_ * sc), 0))
        out_.save(SHOTS / 'swipe-strip.png')
        for f in swipe_frames: f.unlink()
    shot(tp, '11-phone')
    tp.context.close()
    # ---------- one version alone; a long "Earlier" ----------
    pg.goto(HOME + '&news=one'); pg.wait_for_selector('#side-news'); pg.click('#side-news'); pg.wait_for_selector(dialog); time.sleep(.4)
    n = pg.locator('.corecat-news-dots > button').count()
    for _ in range(3):
        pg.keyboard.press('ArrowRight'); time.sleep(.4)
    check(n == 3 and page() == 2 and pg.locator('#corecat-news a').count() == 1, f"one version alone: its pages, no Earlier, the releases' link on the last ({n})")
    pg.keyboard.press('Escape'); time.sleep(.4)
    pg.goto(HOME + '&news=long'); pg.wait_for_selector('#side-news'); pg.click('#side-news'); pg.wait_for_selector(dialog); time.sleep(.4)
    pg.click('.corecat-news-dots > button >> nth=-1'); time.sleep(.5)
    m = pg.evaluate("""() => {
        const d = document.querySelector('#corecat-news'), sc = d.querySelector('[data-scroller]')
        const top = (s) => d.querySelector(s).getBoundingClientRect().top
        return { dh: d.getBoundingClientRect().height, sh: sc.scrollHeight, ch: sc.clientHeight, head: top('[data-slot=dialog-title]'), foot: top('.corecat-news-dots') }
    }""")
    check(m['sh'] > m['ch'] + 100, f'a long "Earlier": it scrolls ({m})')
    shot(pg, '8-earlier-long-top')
    pg.hover('#corecat-news [data-scroller]'); pg.mouse.wheel(0, 700); time.sleep(.8)
    m2 = pg.evaluate("""() => { const d = document.querySelector('#corecat-news'), top = (s) => d.querySelector(s).getBoundingClientRect().top
        return { st: d.querySelector('[data-scroller]').scrollTop, head: top('[data-slot=dialog-title]'), foot: top('.corecat-news-dots'),
                 thumb: d.querySelector('[data-scroll-thumb]')?.dataset.shown } }""")
    check(m2['st'] > 100 and abs(m2['head'] - m['head']) < 1 and abs(m2['foot'] - m['foot']) < 1, f'scrolled: the head and the dots stay ({m2})')
    check(m2['thumb'] == 'true', "corecat's own scrollbar shows as it scrolls")
    shot(pg, '9-earlier-long-scrolled')
    pg.keyboard.press('Escape'); time.sleep(.4)
    # ---------- folded, dark, less motion, Korean, none ----------
    pg.goto(HOME + '&seen=1.1.0&folded=1'); pg.wait_for_selector('#side-news'); time.sleep(1.2)
    w = pg.evaluate("document.querySelector('#side-news [data-rail-label]').getBoundingClientRect().width")
    check(lit(pg) and w == 0, f'folded to the rail: the bulb alone, lit ({w})')
    shot(pg, '3-folded-lit', '[data-rail]')
    dark = ctx.new_page(); dark.emulate_media(color_scheme='dark'); dark.goto(HOME + '&seen=1.1.0&mode=dark'); dark.wait_for_selector('#side-news'); time.sleep(1.6)
    check(lit(dark), 'dark: lit')
    shot(dark, '4-lit-dark', '#demo-sidebar')
    dark.goto(HOME + '&seen=1.1.0&mode=dark&news=long'); dark.wait_for_selector('#side-news'); dark.click('#side-news'); time.sleep(.6)
    shot(dark, '10-page-1-dark')
    dark.click('.corecat-news-dots > button >> nth=-1'); time.sleep(.6)
    shot(dark, '10-earlier-dark')
    dark.close()
    still = ctx.new_page(); still.emulate_media(reduced_motion='reduce'); still.goto(HOME + '&seen=1.1.0'); still.wait_for_selector('#side-news')
    still.evaluate("document.documentElement.dataset.motion = 'system'"); time.sleep(.8)
    n = breathing(still)
    check(lit(still) and n == 0 and light(still) > .5, f'less motion asked (following the system): the light there, still ({n})')
    still.close()
    ko = ctx.new_page(); ko.goto(HOME + '&lang=ko&seen=1.0.0'); ko.wait_for_selector('#side-news')
    check(ko.inner_text('#side-news').startswith('새 소식'), 'Korean: 새 소식')
    ko.click('#side-news'); ko.wait_for_selector(dialog); time.sleep(.5)
    check('2026년 12월 20일' in ko.inner_text(dialog) and '폴더 색' in ko.inner_text(dialog), 'its window in Korean, the dates too')
    shot(ko, '12-page-1-ko')
    ko.click('.corecat-news-dots > button >> nth=-1'); time.sleep(.5)
    check('지난 소식' in ko.inner_text(dialog) and 'GitHub에서 모든 릴리스 보기' in ko.inner_text(dialog), '...and "지난 소식"')
    ko.goto(HOME + '&news=none'); ko.wait_for_selector('#side-install')
    check(ko.locator('#side-news').count() == 0, 'no news given: no row')
    ko.close()

    if SHOTS and frames:
        from PIL import Image
        def strip(files, name, label_every=None):
            ims = [Image.open(f) for f in files]
            w, h = ims[0].size
            s = Image.new('RGB', (w, h * len(ims)), 'white')
            for i, im in enumerate(ims):
                s.paste(im, (0, i * h))
            s.save(SHOTS / name)
            for f in files:
                f.unlink()
        strip(frames, 'glow-strip.png')
        strip(dim, 'dim-strip.png')
    b.close()

srv.shutdown()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
