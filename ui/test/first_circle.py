"""A page's first loading circle (index.html's, straight in #root), in Chromium, its scripts held back as on a slow connection:
in the middle of the screen, with corecatUi()'s own first style only (styles.css not come) and with styles.css; fading in as it's
drawn; when the app draws, fading out (turning on from where it was), then the app's drawing fading in, with no frame showing neither, in well under half a second;
none of it where motion is off.

Run from corecat/: npm run test -w @corecat/ui"""
import http.server, pathlib, threading, time
from functools import partial
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
DIST = HERE / 'dist'
PORT = 8793
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
W, H = 1280, 800
HOLD = 1.0  # (seconds the scripts are held back)
failed = []
how = {'css': True}


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


class Slow(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.endswith('.js'):
            time.sleep(HOLD)
        if self.path.endswith('.css') and not how['css']:
            self.send_error(404)
            return
        super().do_GET()

    def log_message(self, *a):
        pass


# every frame: where the circle's turn is, the page's circle's opacity, the kept one's (over the page, fading out), #root's, and whether the app has drawn
WATCH = """
window.__frames = []
const t0 = performance.now()
const op = (el) => el ? +getComputedStyle(el).opacity : null
const turn = (el) => el ? parseFloat(getComputedStyle(el).rotate) || 0 : null
const tick = () => {
  const root = document.getElementById('root')
  __frames.push({ t: performance.now() - t0, circle: op(document.querySelector('#root > .corecat-loading')),
    kept: op(document.querySelector('body > .corecat-loading')), root: op(root), app: !!document.getElementById('content'),
    turn: turn(document.querySelector('.corecat-loading .corecat-circle')) })
  requestAnimationFrame(tick)
}
requestAnimationFrame(tick)
"""


def centre(page):
    r = page.locator('#root > .corecat-loading .corecat-loading-mark').bounding_box()
    return r['x'] + r['width'] / 2, r['y'] + r['height'] / 2


def run(browser, name, css=True, still=False):
    how['css'] = css
    ctx = browser.new_context(viewport={'width': W, 'height': H}, reduced_motion='reduce' if still else 'no-preference')
    page = ctx.new_page()
    page.add_init_script(WATCH)
    page.goto(f'http://127.0.0.1:{PORT}/' + ('#still' if still else ''), wait_until='commit')
    page.wait_for_selector('#root > .corecat-loading', state='attached')
    time.sleep(.5)  # (scripts still held back)
    x, y = centre(page)
    check(abs(x - W / 2) < 2 and abs(y - H / 2) < 2, f'{name}: the circle in the middle of the screen while the scripts are held back ({x:.0f}, {y:.0f})')
    page.wait_for_selector('#content')
    time.sleep(.8)
    frames = page.evaluate('__frames')
    ctx.close()
    return frames


with sync_playwright() as p, http.server.ThreadingHTTPServer(('127.0.0.1', PORT), partial(Slow, directory=str(DIST))) as srv:
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    browser = p.chromium.launch(executable_path=str(CHROME))

    # corecatUi()'s first style alone
    f = run(browser, 'first style only', css=False)
    shown = [x for x in f if x['circle'] is not None]
    check(bool(shown) and shown[0]['circle'] < .6, f'first style only: the circle fades in (first seen at {shown[0]["circle"] if shown else None})')

    # with styles.css
    f = run(browser, 'styles.css')
    shown = [x for x in f if x['circle'] is not None and not x['app']]
    check(bool(shown) and shown[0]['circle'] < .6, f'styles.css: the circle fades in (first seen at {shown[0]["circle"] if shown else None})')
    check(bool(shown) and shown[0]['t'] < 300, f'styles.css: from the first frames, not held back ({shown[0]["t"] if shown else 0:.0f}ms)')
    check(bool(shown) and shown[-1]['circle'] == 1, 'styles.css: whole before the app draws')
    after = [x for x in f if x['app']]
    kept = [x['kept'] for x in after if x['kept'] is not None]
    check(len(kept) >= 3 and kept[0] > .8 and kept[-1] < .5, f'styles.css: the circle fades out as the app draws ({len(kept)} frames, {kept[:1]} → {kept[-1:]})')
    check(after and after[0]['root'] < .5, f'styles.css: the app fades in ({after[0]["root"] if after else None} at first)')
    seen = [max(x['kept'] or 0, x['root'] or 0) for x in after]
    check(seen and min(seen) > .2, f'styles.css: no frame with neither (the least seen {min(seen) if seen else None:.2f})')
    whole = next((x['t'] for x in after if x['root'] == 1 and x['kept'] is None), None)
    took = whole - after[0]['t'] if whole is not None else None
    check(took is not None and took < 450, f'styles.css: done in well under half a second ({took and round(took)}ms)')
    check(after[-1]['kept'] is None, 'styles.css: the kept circle gone after')
    i = next(k for k, x in enumerate(f) if x['app'])
    step = (f[i]['turn'] - f[i - 1]['turn']) % 360 if f[i]['turn'] is not None and f[i - 1]['turn'] is not None else None
    check(step is not None and step < 30, f'styles.css: the kept circle turns on from where it was ({step and round(step)}° in a frame)')

    # motion off (the app follows the system, which asks for less)
    f = run(browser, 'motion off', still=True)
    after = [x for x in f if x['app']]
    check(all(x['kept'] is None for x in after) and all(x['root'] == 1 for x in after), 'motion off: the app drawn at once, no circle kept')

    browser.close()
    srv.shutdown()

print('\n' + (f'{len(failed)} FAILED' if failed else 'all passed'))
raise SystemExit(1 if failed else 0)
