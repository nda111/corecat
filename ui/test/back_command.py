"""The system's Back with the command window (@corecat/ui/ask, 1.13.0-dev.5, dev.6), as ui/test/back.py does it: Back through an extension's
tabs.goBack (as the real button: a step of history added with no press skipped), touches and typing through CDP with no user gesture.
On a phone (the sheet) and a tablet; pinned too (pdfcat's reader). Each Back closes the latest thing only, and the next leaves the page:
the attach menu, then the window; a card grown from the bubble is put back in the bubble (not answered), and a tap on the cat brings it
again. Back at once as the finger lifts, three rounds over.
Run from corecat/: uv run python ui/test/back_command.py"""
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
HOME = f'http://127.0.0.1:{srv.server_port}/?only=command'
failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


STATE = """(() => { if (!location.search.includes('here')) return 'left'
  const n = (q) => document.querySelectorAll(q).length, out = []
  if (n('[data-command-box]')) out.push('window')
  if (n('[data-command-attach-menu]')) out.push('menu')
  if (n('[role=menu][data-state=open]')) out.push('models')
  if (n('[data-drawer]')) out.push('drawer')
  if (n('[data-command-card]')) out.push('card')
  if (n('[data-command-tucked]')) out.push('tucked')
  return out.join('+') })()"""

with sync_playwright() as p:
    for w, h in ((390, 844), (820, 1180)):
        c = p.chromium.launch_persistent_context(tempfile.mkdtemp(), executable_path=str(CHROME), headless=True, has_touch=True, is_mobile=True, viewport={'width': w, 'height': h},
                                                 args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
        sw = c.service_workers[0] if c.service_workers else c.wait_for_event('serviceworker')
        pg = c.new_page()
        errors = []
        pg.on('pageerror', lambda e: errors.append(str(e)))
        cdp = c.new_cdp_session(pg)

        def ev(js):
            return cdp.send('Runtime.evaluate', {'expression': js, 'userGesture': False, 'returnByValue': True})['result'].get('value')

        def fresh(more=''):
            for q in ('&before', '&here' + more):
                cdp.send('Page.navigate', {'url': HOME + q}); time.sleep(1.4)

        def touch(sel, hold=.05, rest=.7):
            x, y = ev(f"""(() => {{ const e = document.querySelector({json.dumps(sel)}); const r = e.getBoundingClientRect(), v = visualViewport
                return [(r.x + r.width / 2 - v.offsetLeft) * v.scale, (r.y + r.height / 2 - v.offsetTop) * v.scale] }})()""")
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]}); time.sleep(hold)
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(rest)

        def back(wait=.9):
            sw.evaluate("async () => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); await chrome.tabs.goBack(t.id).catch(() => {}) }")
            time.sleep(wait)
            return ev(STATE)

        def typed(words, enter=False):  # (as the keyboard types: text into the focused field, Enter by key)
            cdp.send('Input.insertText', {'text': words}); time.sleep(.3)
            if enter:
                for t in ('rawKeyDown', 'char', 'keyUp'):
                    cdp.send('Input.dispatchKeyEvent', {'type': t, 'key': 'Enter', 'code': 'Enter', 'windowsVirtualKeyCode': 13, **({'text': '\r'} if t == 'char' else {})})
                time.sleep(.3)

        def until(js, most=8.0):
            end = time.time() + most
            while time.time() < end:
                if ev(js): return True
                time.sleep(.1)
            return False

        CAT = '[data-command-cat]'
        size = f'{w}x{h}'
        for pinned in ('', '&pinned'):
            name = f"{size}{' pinned' if pinned else ''}"
            # (opened by a tap on the cat: Back closes the window, three times over; then Back leaves)
            fresh(pinned); got = []
            for _ in range(3):
                touch(CAT); got.append(ev(STATE)); got.append(back())
            got.append(back())
            check(got == ['window', ''] * 3 + ['left'], f'{name}: the cat tapped, Back closes the window, three times; then Back leaves ({got})')
            # (Back at once as the finger lifts, three rounds)
            fresh(pinned); got = []
            for _ in range(3):
                touch(CAT, rest=0); got.append(back())
            got.append(back())
            check(got == ['', '', '', 'left'], f'{name}: Back as the finger lifts from the cat: the window closes, the page stays, three times ({got})')
            # (typed in: the keyboard up)
            # (opened on a touch screen: the box has the focus, not the field, so no keyboard comes up by itself (one Back then closes the
            # window, not only the keyboard: the user's finding, dev.5); the field tapped, it types)
            fresh(pinned); touch(CAT); f = ev("document.activeElement?.hasAttribute('data-command-box') && !document.querySelector('[data-command-field]').matches(':focus')")
            touch('[data-command-field]'); typed('hello there')
            got = [ev(STATE), ev("document.querySelector('[data-command-field]')?.value"), back(), back()]
            check(f and got == ['window', 'hello there', '', 'left'], f'{name}: opened, the box has the focus (no keyboard); the field tapped and typed in, Back closes the window, the next leaves ({f}, {got})')
            # (the attach menu in it: the menu first, then the window)
            fresh(pinned + '&drivehere'); touch(CAT); touch('[data-command-attach]')
            got = [ev(STATE), back(), back(), back()]
            check(got == ['window+menu', 'window', '', 'left'], f'{name}: the attach menu open in it: Back closes the menu, then the window, then leaves ({got})')
            # (the model menu in it (1.13.0): tapped, no keyboard (no field focused); Back closes the menu, then the window)
            fresh(pinned); touch(CAT); touch('[data-command-model]', rest=1)
            kb = ev("document.querySelector('[data-command-field]').matches(':focus')")
            got = [ev(STATE), back(), back(), back()]
            check(not kb and got == ['window+models', 'window', '', 'left'], f'{name}: the model menu: no keyboard; Back closes the menu, then the window, then leaves ({kb}, {got})')
            # (the attach menu open: a tap elsewhere in the window closes it only; a tap on the page closes it, and the window by its own
            # rule: a modal one closes, a pinned one on a phone (a sheet) too, through its scrim? no: pinned has none, it stays)
            fresh(pinned + '&drivehere'); touch(CAT); touch('[data-command-attach]')
            got = [ev(STATE)]; touch('[data-command-head]'); got.append(ev(STATE))
            check(got == ['window+menu', 'window'], f'{name}: the attach menu open, a tap elsewhere in the window: the menu closes, the window stays ({got})')
            touch('[data-command-attach]'); got = [ev(STATE)]
            if pinned: touch('h1')
            else:  # (the scrim where the sheet isn't: near the top)
                cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': w / 2, 'y': 30}]}); time.sleep(.05)
                cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(.7)
            if not pinned: until("!document.querySelector('[data-command-box]')", 3)  # (a modal one goes with its spring, some 0.6–1.2 s)
            got.append(ev(STATE))
            check(got == ['window+menu', 'window' if pinned else ''], f"{name}: the attach menu open, a tap on the page: the menu closes, the window by its own rule ({got})")
            # (the window open: a finger's drag from near the left edge, or a Back swiped in from it, never pulls the app's drawer out)
            fresh(pinned + '&drawer'); touch(CAT)
            def drag(x0, x1, end='touchEnd'):
                fire = lambda kind, at: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if at is None else [{'x': at, 'y': h * .45}]})
                fire('touchStart', x0)
                for i in range(1, 11): fire('touchMove', x0 + (x1 - x0) * i / 10); time.sleep(.015)
                fire(end, None); time.sleep(.6)
                return ev(STATE)
            # (pinned beside the page, not a phone's sheet (pdfcat's reader on a tablet): the drawer isn't under it, and may still come)
            beside = pinned and not ev("!!document.querySelector('[data-command-sheet]')")
            got = [drag(48, 280)]
            check(('drawer' in got[0]) if beside else ('drawer' not in got[0]),
                  f"{name}: the window open, a drag in from near the left edge: {'the drawer comes (pinned beside the page)' if beside else 'the drawer stays shut'} ({got})")
            fresh(pinned + '&drawer'); touch(CAT)
            got = [drag(4, 60, 'touchCancel'), back(), back()]
            check(got[1] == '' and 'drawer' not in got[0] and got[2] == 'left', f"{name}: Back swiped in from the left edge with the window open: one Back closes it, no drawer; the next leaves ({got})")
            fresh(pinned + '&drawer'); touch('h1')
            check(drag(48, 280) == 'drawer', f'{name}: (the window shut, the same drag pulls the drawer out, as ever)')
            # (a Back swiped in from the edge: its finger comes down in the page first. The window closes; the page stays)
            fresh(pinned); touch(CAT)
            fire = lambda kind, at: cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [] if at is None else [{'x': at, 'y': h * .6}]})
            fire('touchStart', 4)
            for i in range(1, 9): fire('touchMove', 4 + 56 * i / 8); time.sleep(.012)
            fire('touchCancel', None); time.sleep(.5)
            got = [back(), back()]
            check(got == ['', 'left'], f'{name}: Back swiped in from the edge: the window closed, the page stays; the next leaves ({got})')
        # (a card: grown from the bubble, Back puts it back in the bubble; a tap on the cat shows it again; Back leaves with it in the bubble)
        fresh('&card'); touch(CAT); touch('[data-command-field]'); typed('Fill these from their DOIs'); touch('[data-command-send]')
        ok = until("!!document.querySelector('[data-command-card]')")
        got = [ev(STATE), back()]
        touch(CAT); got.append(ev(STATE)); got.append(back())
        if not ev("!!document.querySelector('[data-command-show-card]')"): print('  no Open in the bubble:', got, ev("document.querySelector('[data-command]')?.outerHTML.slice(0, 600)"))
        touch('[data-command-show-card]'); got.append(ev(STATE)); got.append(back()); got.append(back())
        check(ok and got == ['card', 'tucked', 'card', 'tucked', 'card', 'tucked', 'left'] and ev('window.__ask?.approved?.length ?? 0') in (0, None),
              f'{size}: a card from the bubble: Back puts it in the bubble (not answered), the cat or Open shows it again, then Back leaves ({got})')
        # (pinned, a card in the window: Back closes the window, the card not answered)
        fresh('&pinned&card'); touch(CAT); touch('[data-command-field]'); typed('Fill these from their DOIs'); touch('[data-command-send]')
        ok = until("!!document.querySelector('[data-command-box] [data-ask-allow]')")
        got = [back(), ev('window.__ask?.approved?.length ?? 0'), back()]
        check(ok and got == ['', 0, 'left'], f'{size} pinned: a card in the window: Back closes the window (nothing answered), the next leaves ({got})')
        check(not errors, f'{size}: no page errors ({errors[:2]})')
        c.close()

srv.shutdown()
sys.exit(1 if failed else 0)
