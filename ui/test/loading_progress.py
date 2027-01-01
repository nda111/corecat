"""Loading's progress version (components/loading.tsx, 1.9.0), in the demo, in Chromium:
- a ring over a see-through track, from the top, clockwise, round at both ends; none of it at 0; full at 1;
- it eases to each new value, never jumping; the per cent and the app's name under it; a progressbar for a screen reader;
- the per cent's digits as a dial's: each turns by itself; one added at the front comes in rolling, the others making room;
- where motion is still: there at once.
Run from corecat/: uv run python ui/test/loading_progress.py [folder for pictures]"""
import functools, http.server, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

UI = pathlib.Path(__file__).resolve().parent.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
out = tempfile.mkdtemp(prefix='corecat-progress-')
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


BOX = '#progress-box .corecat-loading'
# (each frame for a while: the bar's drawn length (0..100 of the ring), its opacity, the wheels' places and what each shows)
WATCH = """(ms) => new Promise((done) => {
  const bar = document.querySelector('#progress-box .corecat-ring-bar'), out = [], t0 = performance.now()
  const tick = () => {
    const s = getComputedStyle(bar), wheels = [...document.querySelectorAll('#progress-box [data-place]')]
    out.push({ t: performance.now() - t0, len: s.strokeDashoffset.endsWith('%') ? 100 - parseFloat(s.strokeDashoffset) : 100 - parseFloat(s.strokeDashoffset.replace(/^calc\(/, '')), op: +s.opacity,
      places: wheels.map((w) => +w.dataset.place), widths: wheels.map((w) => w.getBoundingClientRect().width),
      ys: wheels.map((w) => [...w.children].map((c) => [c.textContent, Math.round(new DOMMatrix(getComputedStyle(c).transform).m42 * 10) / 10])) })
    if (performance.now() - t0 < ms) requestAnimationFrame(tick); else done(out)
  }
  requestAnimationFrame(tick)
})"""
shown = lambda pg: pg.evaluate("[...document.querySelectorAll('#progress-box [data-place]')].map((w) => [...w.children].find((c) => Math.abs(new DOMMatrix(getComputedStyle(c).transform).m42) < 1)?.textContent).join('')")


def go(pg, p, ms=900):
    pg.evaluate(f'window.__progress({p})')
    return pg.evaluate(WATCH, ms)


with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=str(CHROME))
    pg = b.new_page(viewport={'width': 1200, 'height': 900}); pg.goto(HOME); pg.wait_for_selector(BOX)
    pg.locator('#progress-box').scroll_into_view_if_needed(); time.sleep(.6)
    f = pg.evaluate(WATCH, 100)[-1]
    role = pg.evaluate(f"(() => {{ const e = document.querySelector('{BOX}'); return [e.getAttribute('role'), e.getAttribute('aria-valuenow'), e.getAttribute('aria-label')] }})()")
    check(f['op'] == 0 and f['len'] < .5, f'at 0: none of the ring (no dot of a round end) ({f["op"]}, {f["len"]})')
    check(role == ['progressbar', '0', 'Opening the document'], f'a progressbar, as a screen reader hears it ({role})')
    words = pg.inner_text('#progress-box .corecat-loading-name')
    check(words.replace('\n', ' ').split()[0] == 'corecat' and shown(pg) == '0', f'the app\'s name below it, and 0% ({words!r})')
    cap = pg.evaluate("[getComputedStyle(document.querySelector('#progress-box .corecat-ring-bar')).strokeLinecap, getComputedStyle(document.querySelector('#progress-box .corecat-ring')).rotate]")
    check(cap == ['round', '-90deg'], f'round at both ends; from the top, clockwise (the circle turned back a quarter) ({cap})')
    # ---- eased, never a jump; the digits ----
    fr = go(pg, 0.07); lens = [x['len'] for x in fr]
    steps = [b_ - a for a, b_ in zip(lens, lens[1:])]
    check(lens[0] < 3 and abs(lens[-1] - 7) < .3 and all(s >= -.01 for s in steps) and max(steps) < 3.5, f'to 7%: up bit by bit, never a jump ({lens[0]:.1f} .. {lens[-1]:.1f}, the biggest step {max(steps):.2f})')
    mid = [x for x in fr if 2 < x['len'] < 6]
    check(len(mid) >= 3, f'and seen on the way ({len(mid)} frames between)')
    rolled = [x['ys'][0] for x in fr if len(x['ys'][0]) == 2]
    check(shown(pg) == '7' and len(rolled) >= 3 and pg.get_attribute(BOX, 'aria-valuenow') == '7', f'its digit turned as a dial: through the digits on the way, two of them seen at once ({len(rolled)} frames; {rolled[:1]})')
    shot = lambda n: SHOTS and (SHOTS.mkdir(parents=True, exist_ok=True), pg.locator('#progress-box').screenshot(path=str(SHOTS / f'{n}.png')))
    shot('progress-07')
    fr = go(pg, 0.42, 1000)
    first = next(x for x in fr if len(x['places']) == 2)
    tens = [x['ys'][0] for x in fr if len(x['ys']) == 2]
    check(first['widths'][0] < 3 and fr[-1]['places'] == [1, 0] and fr[-1]['widths'][0] > 6,
          f'a digit added at the front: it comes in narrow and widens, the other making room ({first["widths"]} .. {fr[-1]["widths"]})')
    blank = [y for y in tens if any(t.strip() == '' for t, _ in y)]
    check(shown(pg) == '42' and len(blank) >= 1, f'the new digit rolls up from nothing (seen blank, then 0 and on) ({len(blank)} frames with nothing in it; now {shown(pg)})')
    shot('progress-42')
    fr = go(pg, 1, 1100)
    check(abs(fr[-1]['len'] - 100) < .3 and shown(pg) == '100' and fr[-1]['places'] == [2, 1, 0], f'at 1: the ring full, 100% ({fr[-1]["len"]:.1f}, {shown(pg)})')
    shot('progress-100')
    fr = go(pg, 0.42, 1000)
    check(fr[-1]['places'] == [1, 0] and shown(pg) == '42' and fr[-1]['len'] < 42.5, f'back down: the digit not wanted goes, the ring back ({fr[-1]["places"]}, {shown(pg)})')
    # ---- no motion: at once ----
    pg.close(); ctx = b.new_context(reduced_motion='reduce', viewport={'width': 1200, 'height': 900}); pg = ctx.new_page(); pg.goto(HOME + '?motion=system'); pg.wait_for_selector(BOX)
    pg.locator('#progress-box').scroll_into_view_if_needed(); time.sleep(.4)
    fr = go(pg, 0.42, 300)
    check(len(fr) > 1 and abs(fr[1]['len'] - 42) < .5 and all(len(c) == 1 for x in fr[1:] for c in x['ys']) and shown(pg) == '42',
          f'motion still (the system asking, the app following it): the ring and the digits there at once ({[round(x["len"], 1) for x in fr[:3]]}, {shown(pg)})')
    ctx.close(); b.close()

srv.shutdown()
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
