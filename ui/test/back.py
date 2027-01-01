"""The system's Back on a touch screen, as a phone's Chrome does it: through an extension's tabs.goBack, which (as the real button)
skips a step of history added with no press in the page. Playwright's go_back skips none, and its evaluate and locators count as a
press, so once a page is open here it's only touched and read through CDP, with no user gesture.
One over another (a selection, a panel, the drawer, a menu, a dialog): each Back closes the latest only, and the next leaves the page.
Run from corecat/: uv run python ui/test/back.py"""
import functools, http.server, json, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

UI = pathlib.Path(__file__).resolve().parent.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
out = tempfile.mkdtemp(prefix='corecat-demo-')
subprocess.run(['npx', 'vite', 'build', 'demo', '--outDir', out, '--emptyOutDir'], cwd=UI, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
ext = pathlib.Path(tempfile.mkdtemp(prefix='corecat-back-'))
(ext / 'manifest.json').write_text(json.dumps({'manifest_version': 3, 'name': 'back', 'version': '1', 'permissions': ['tabs'], 'background': {'service_worker': 'w.js'}}))
(ext / 'w.js').write_text('')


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


STATE = """(() => { if (!location.search.includes('here')) return 'left'
  const n = (q) => document.querySelectorAll(q).length, out = []
  if (document.querySelector('#picked').textContent) out.push('picked')
  if (n('#panel')) out.push('panel')
  const deep = +document.querySelector('#deeper').dataset.deep
  if (deep) out.push('deep' + deep)
  if (n('#hold-me[data-held]')) out.push('held')
  if (n('#under-sheet, #late-sheet')) out.push('sheet')
  if (n('[data-drawer]')) out.push('drawer')
  if (n('[role=menu][data-state=open]')) out.push('menu')
  if (n('[role=dialog][data-state=open]')) out.push('dialog')
  return out.join('+') })()"""

with sync_playwright() as p:
    for w, h in ((820, 1180), (1180, 820)):
        c = p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path=str(CHROME), headless=True, has_touch=True, is_mobile=True, viewport={'width': w, 'height': h},
                                                 args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
        sw = c.service_workers[0] if c.service_workers else c.wait_for_event('serviceworker')
        pg = c.new_page()
        cdp = c.new_cdp_session(pg)

        def ev(js):
            return cdp.send('Runtime.evaluate', {'expression': js, 'userGesture': False, 'returnByValue': True})['result'].get('value')

        def fresh():
            for q in ('?before', '?here'):
                cdp.send('Page.navigate', {'url': HOME + q}); time.sleep(1.2)

        def touch(sel, hold=.05, end='touchEnd', rest=.6):  # (the demo may be wider than the screen, so shown smaller: its scale counted)
            x, y = ev(f"""(() => {{ const e = document.querySelector({json.dumps(sel)}); const r0 = e.getBoundingClientRect()
                if (r0.top < 0 || r0.bottom > innerHeight) e.scrollIntoView({{ block: 'center', behavior: 'instant' }})
                const r = e.getBoundingClientRect(), v = visualViewport
                return [(r.x + r.width / 2 - v.offsetLeft) * v.scale, (r.y + r.height / 2 - v.offsetTop) * v.scale] }})()""")
            time.sleep(.2)
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); time.sleep(hold)
            cdp.send('Input.dispatchTouchEvent', {'type': end, 'touchPoints': []}); time.sleep(rest)

        def back():
            sw.evaluate("async () => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.goBack(t.id).catch(() => {}) }")
            time.sleep(.9)
            return ev(STATE)

        def pick(): touch('[data-pick=words]')
        def panel(): touch('#panel-open')
        def deeper(): touch('#deeper')
        def drawer(): touch('#drawer-open')
        def menu(): touch('#demo-removable [data-row=Second] button', .8)
        def dialog(): touch('#list-dialog-open')

        for name, doing, want in (
            ('something picked', [pick], ['picked', '', 'left']),
            ('a panel', [panel], ['panel', '', 'left']),
            ('a menu by a long press', [menu], ['menu', '', 'left']),
            ('a panel, the drawer over it', [panel, drawer], ['panel+drawer', 'panel', '', 'left']),
            ('three folders deep', [deeper] * 3, ['deep3', 'deep2', 'deep1', '', 'left']),
            ('two deep, then a menu', [deeper, deeper, menu], ['deep2+menu', 'deep2', 'deep1', '', 'left']),
            ('something picked, a menu over it', [pick, menu], ['picked+menu', 'picked', '', 'left']),
            ('something picked, a panel, a dialog', [pick, panel, dialog], ['picked+panel+dialog', 'picked+panel', 'picked', '', 'left']),
        ):
            fresh()
            for d in doing: d()
            got = [ev(STATE)]
            while len(got) < len(want) and got[-1] != 'left': got.append(back())
            check(got == want, f'{w}x{h}: {name}, then Back each time ({" > ".join(x or "nothing open" for x in got)})')
        # (a dialog given a ref of the caller's own (React 19: a prop): the dialog's own kept too, so on a touch screen it has the focus as it
        # opens, and the caller's ref has it; Back closes it. askcat's finding, 1.13.0)
        fresh(); dialog()
        got = [ev("(() => { const d = document.querySelector('[role=dialog][data-state=open]'); return !!d && window.__dialogRef === d && d.contains(document.activeElement) })()"), back(), back()]
        check(got == [True, '', 'left'], f"{w}x{h}: a dialog with a ref of the caller's: that ref has it, the focus is in it, Back closes it, the next leaves ({got})")
        check(ev("!!window.__passwordRef?.matches('input') && !!window.__fadingRef?.matches('span[data-overflows]')"), f"{w}x{h}: PasswordInput's and Fading's refs of the caller's: theirs, and Fading still works")
        # (the window on My files: a folder gone into in it at a time, then the window)
        fresh(); ev("history.replaceState(history.state, '', '?here')"); touch('#drive-file', rest=1.2); PATH = "[...document.querySelectorAll('#drive-pick [data-drive-path] button')].at(-1)?.textContent ?? (location.search.includes('here') ? 'closed' : 'left')"
        touch('#drive-pick [data-drive-place=here] [data-drive-node=Papers]', rest=1); touch('#drive-pick [data-drive-place=here] [data-drive-node^="A rather"]', rest=1); got = [ev(PATH)]
        for _ in range(3): back(); time.sleep(.9); got.append(ev(PATH))
        check(got == ['A rather long name for a folder of old things', 'Papers', 'My files', 'closed'], f'{w}x{h}: folders gone into in the window on My files, then Back each time ({" > ".join(map(str, got))})')
        # (closed by itself, not by Back: nothing of it left in the history; and again after a Back)
        fresh(); pick(); back(); pick()
        got = [ev(STATE), back(), back()]
        check(got == ['picked', '', 'left'], f'{w}x{h}: picked again after a Back ({got})')
        fresh(); panel(); drawer(); cdp.send('Input.dispatchKeyEvent', {'type': 'keyDown', 'key': 'Escape', 'code': 'Escape', 'windowsVirtualKeyCode': 27}); time.sleep(.8)
        got = [ev(STATE), back(), back()]
        check(got == ['panel', '', 'left'], f'{w}x{h}: the drawer closed by Escape: its step is no Back of its own that does nothing ({got})')
        # (picked by a long press and let go of by Back, over and over: the touch ended by the finger, or by the phone (touchcancel: no
        # press at all for Chrome), after one tap anywhere)
        for end in ('touchEnd', 'touchCancel'):
            fresh(); touch('#said' if ev("!!document.querySelector('#said')") else 'h1')
            got = []
            for _ in range(5):
                touch('#hold-me', .7, end); got.append(ev(STATE)); got.append(back())
                if got[-1] == 'left': break
            got.append(back())
            check(got == ['held', ''] * 5 + ['left'], f'{w}x{h}: held and Back five times, the touch ended by {end}, then Back leaves at once ({got})')
        # (Android's Back swiped in: the page has the finger's first moves, then touchcancel. The drawer isn't taken for open by it. Short
        # from the edge: some 300 px is this browser's own Back)
        def swipe(x0, x1, end):
            fire = lambda kind, at: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if at is None else [{'x': at, 'y': 500}]})
            fire('touchStart', x0)
            for i in range(1, 9): fire('touchMove', x0 + (x1 - x0) * i / 8); time.sleep(.012)
            fire(end, None); time.sleep(.6)
            return ev(STATE)
        fresh(); touch('h1')
        got = [swipe(4, 130, 'touchCancel'), swipe(4, 130, 'touchEnd'), swipe(120, 420, 'touchCancel'), ev("[...document.querySelectorAll('[role=dialog][inert]')].map((d) => d.getBoundingClientRect().right <= 0).join()"), back()]
        check(got == ['', '', '', 'true', 'left'], f'{w}x{h}: a swipe from the edge, or one the system takes: the drawer stays shut, and Back leaves at once ({got})')
        # (that finger comes down in the page: a menu closes by it, as by a press outside. The Back it makes closes nothing more)
        for side, x0, x1 in (('left', 4, 60), ('right', w - 4, w - 60)):
            def edge(): swipe(x0, x1, 'touchCancel'); return back()
            for name, doing, want in (('a menu', [menu], ['', 'left']), ('something picked, a menu over it', [pick, menu], ['picked', '', 'left']), ('a panel, a dialog over it', [panel, dialog], ['panel', '', 'left'])):
                fresh(); touch('h1')
                for d in doing: d()
                got = []
                while len(got) < len(want) and 'left' not in got: got.append(edge())
                check(got == want, f'{w}x{h}: {name}, Back swiped in from the {side}: one thing at a time ({got})')
        fresh(); touch('h1'); pick(); menu(); swipe(4, 30, 'touchEnd'); got = [ev(STATE), back(), back()]
        check(got == ['picked', '', 'left'], f'{w}x{h}: a touch at the edge that was no Back closes the menu, and the next Back does its own work ({got})')
        fresh(); touch('h1'); got = [swipe(120, 420, 'touchEnd'), back(), back()]
        check(got == ['drawer', '', 'left'], f'{w}x{h}: a swipe from further in opens it, Back closes it ({got})')
        # (a tap that opens something: the click it makes isn't what's opened's; and Back at once, before it's drawn, closes it)
        fresh(); touch('#under-open'); got = [ev(STATE), ev("document.querySelector('#under-open').dataset.pressed"), back(), back()]
        check(got == ['sheet', '0', '', 'left'], f"{w}x{h}: opened under the finger: the tap's click doesn't press what's there ({got})")
        for which in ('under', 'late'):
            fresh(); touch('h1'); got = []
            for _ in range(3): touch(f'#{which}-open', rest=0); got.append(back())
            got.append(back())
            check(got == ['', '', '', 'left'], f'{w}x{h}: Back as the finger lifts ({which}): what opens closes, the page stays, three times over ({got})')
        # (the first page of a tab, with nowhere to go back to: the first Back goes to its first step, not nowhere over and over)
        with c.expect_page() as opened: sw.evaluate(f"() => chrome.tabs.create({{ url: '{HOME}?here', active: true }})")
        pg, was = opened.value, (pg, cdp); cdp = c.new_cdp_session(pg); time.sleep(1.5)
        touch('#panel-open'); got = [ev(STATE), back()]; back(); time.sleep(.8)
        check(got == ['panel', ''] and ev('[history.length > 1, history.state && history.state["corecat-over"] || 0].join()') == 'true,0', f'{w}x{h}: the first page of a tab: Back closes the panel, the next comes to its first step (the one after is the browser\'s)')
        pg.close(); pg, cdp = was; pg.bring_to_front()
        c.close()

srv.shutdown()
sys.exit(1 if failed else 0)
