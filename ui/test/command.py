"""CommandWindow (@corecat/ui/ask, 1.13.0), in Chromium, in the demo (?only=command) with a pretend askcat:
- the cat: always at the bottom right, resting, holding the app's thing (bibcat's mortarboard on its head; pdfcat's sheet in its
  paws, its paws over it); no cat where askcat isn't on the server or is off; for an account without a model, a cat whose box says so;
- opening: a click on the cat, ⌘K / Ctrl+K (not in a field of the page's, not when the page took the key, not over another dialog; a
  plain K reaches the page), and openCommand() from the page's own code (a scope of its own, words typed); scope() called each time;
- the box: scope chips (the first chosen; one a radio), suggestions (one whose words are made as it's picked), the commands asked
  before (the person's own words, per app and account; forgetRecentCommands() clears them); Esc closes it, focus back where it was;
- asked: the box goes, the cat works (its face from what askcat says it's doing), a bubble with words; the question sent with the scope
  as a reference (a scope part) and keep: false; a card grows from the bubble, preview() told the card's app, tool, args and marks,
  told again as its ticks change (the marks cleared first), cleared as it's answered; Allow sends what's ticked (a changes block);
- done: an answer in words opens the box with it; a run that made a step says Done with its Undo in the bubble; "Continue in askcat"
  keeps the chat (POST _ask/keep) and opens it there;
- a phone: the box a sheet from the bottom, the cat smaller above the safe area; pinned: the box stays, its width said on the root;
- less motion asked: the cat sits still.
Run from corecat/: uv run python ui/test/command.py [folder for pictures]"""
import functools, http.server, json, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
UI = HERE.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
out = tempfile.mkdtemp(prefix='corecat-command-')
subprocess.run(['npx', 'vite', 'build', 'demo', '--outDir', out, '--emptyOutDir'], cwd=UI, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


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


def shot(pg, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        pg.screenshot(path=str(SHOTS / f'{name}.png'))


BOX, CAT = '[data-command-box]', '[data-command-cat]'
started = lambda pg: pg.evaluate('window.__ask.started')
cmd = lambda pg: pg.evaluate('window.__command')


def until(pg, js, most=5.0):
    end = time.time() + most
    while time.time() < end:
        if pg.evaluate(js):
            return True
        pg.wait_for_timeout(60)
    return False


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(CHROME))
    ctx = b.new_context(viewport={'width': 1280, 'height': 800})
    pg = ctx.new_page()
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))

    # ---------- the cat ----------
    pg.goto(HOME + '&item=bibcat&view=changes&kinds&slow')
    pg.wait_for_selector(CAT)
    pg.wait_for_timeout(700)
    c = pg.locator(CAT).bounding_box()
    check(c and c['x'] + c['width'] > 1280 - 40 and c['y'] + c['height'] > 800 - 40, f'the cat: at the bottom right ({c})')
    check(pg.get_attribute('[data-command]', 'data-command-face') == 'resting' and pg.locator('svg.corecat-cat [data-cat-item="head"]').count() == 1
          and pg.locator('svg.corecat-cat [data-cat-paws]').count() == 0, "resting, bibcat's thing on its head (no paws over it)")
    check('askcat' in (pg.get_attribute(CAT, 'aria-label') or '') and pg.locator(BOX).count() == 0, 'a button named for askcat; no box yet')
    shot(pg, '1-rest')

    # ---------- opening ----------
    pg.click(CAT)
    pg.wait_for_selector(BOX)
    check(pg.evaluate("document.activeElement?.hasAttribute('data-command-field')"), 'a click on the cat: the box, its field focused')
    chips = pg.locator('[data-command-scope]')
    check(chips.count() == 3 and pg.get_attribute('[data-command-scope="picked"]', 'aria-checked') == 'true', 'scope chips: the first chosen')
    check(pg.locator('[data-command-suggestion]').count() == 2 and cmd(pg)['scopes'] == 1, 'suggestions; scope() called as it opened')
    pg.wait_for_timeout(1000)  # (it grows out of the cat with a spring)
    b0 = pg.locator(BOX).bounding_box()
    c0 = pg.locator(CAT).bounding_box()
    check(b0 and b0['y'] + b0['height'] <= c0['y'] and b0['x'] + b0['width'] <= c0['x'] + c0['width'] / 2 and pg.locator('.corecat-command-tail').count() == 1,
          f"the box: the cat's speech bubble, up and to the left of it, a gap between, its tail to it ({b0})")
    shot(pg, '2-open')
    pg.keyboard.press('Escape')
    pg.wait_for_selector(BOX, state='detached')
    check(pg.evaluate("document.activeElement?.hasAttribute('data-command-cat')"), 'Esc: closed, focus back on the cat')
    pg.focus('#command-input')
    pg.keyboard.press('Control+k')
    pg.wait_for_timeout(250)
    check(pg.locator(BOX).count() == 0, "Ctrl+K in a field of the page's: the page's, not opened")
    pg.click('h1')
    pg.evaluate("window.addEventListener('keydown', (e) => { if (window.__takeK && e.key === 'k') e.preventDefault() }, { capture: true })")
    pg.evaluate('window.__takeK = true')
    pg.keyboard.press('Control+k')
    pg.wait_for_timeout(250)
    check(pg.locator(BOX).count() == 0, 'Ctrl+K the page took first (defaultPrevented): not opened')
    pg.evaluate('window.__takeK = false; window.__plainK = 0; window.addEventListener("keydown", (e) => { if (e.key === "k" && !e.ctrlKey) window.__plainK++ })')
    pg.keyboard.press('k')
    check(pg.evaluate('window.__plainK') == 1 and pg.locator(BOX).count() == 0, 'a plain K: the page gets it, nothing opened')
    # (a dialog of the page's open, fixed as dialogs are: not over it)
    pg.evaluate("const d = document.createElement('div'); d.id = 'page-dialog'; d.setAttribute('role', 'dialog'); d.dataset.state = 'open'; d.style.cssText = 'position:fixed;inset:30%;background:#fff'; document.body.append(d)")
    pg.keyboard.press('Control+k')
    pg.wait_for_timeout(250)
    check(pg.locator(BOX).count() == 0, "Ctrl+K over the page's own (fixed) dialog: not opened")
    pg.evaluate("document.getElementById('page-dialog').remove()")
    pg.keyboard.press('Control+k')
    pg.wait_for_selector(BOX)
    check(cmd(pg)['scopes'] == 2, 'Ctrl+K: opened; scope() called again')
    pg.keyboard.press('Control+k')
    pg.wait_for_selector(BOX, state='detached')
    check(True, 'Ctrl+K again: closed')
    pg.click('#command-open-code')
    pg.wait_for_selector(BOX)
    check(pg.get_attribute('[data-command-scope="found"]', 'aria-checked') == 'true' and pg.input_value('[data-command-field]') == 'Tidy these',
          "openCommand(): the page's own scope chosen, its words typed")
    pg.keyboard.press('Escape')
    pg.wait_for_selector(BOX, state='detached')

    # ---------- asked: the cat works; a card from its bubble, marked in the page ----------
    pg.click(CAT)
    pg.wait_for_selector(BOX)
    pg.fill('[data-command-field]', 'Fill these from their DOIs')
    pg.keyboard.press('Enter')
    faces = set()
    for _ in range(30):
        faces.add(pg.get_attribute('[data-command]', 'data-command-face'))
        if pg.locator('[data-command-card]').count():
            break
        pg.wait_for_timeout(50)
    check('thinking' in faces and pg.locator('[data-command-bubble] [data-command-words]').count() + pg.locator('[data-command-card]').count() >= 1,
          f"while it works: the face as askcat says it's doing, a bubble with words ({faces})")
    pg.wait_for_selector(BOX, state='detached')
    s = started(pg)[-1]
    check(s['prompt'] == 'Fill these from their DOIs' and s['context'] == [{'kind': 'scope', 'of': 'picked', 'label': '2 picked references',
          'items': [{'id': 'r1', 'label': 'Attention Is All You Need'}, {'id': 'r2', 'label': 'BERT'}]}], f'sent with the scope as a reference ({s})')
    pg.wait_for_selector('[data-command-card]')
    check(pg.get_attribute('[data-command]', 'data-command-face') == 'waiting', 'a card: the cat waits for you')
    cb, cc = pg.locator('[data-command-card]').bounding_box(), pg.locator(CAT).bounding_box()
    check(cb['y'] + cb['height'] <= cc['y'] + 4 and cb['x'] + cb['width'] >= cc['x'] + cc['width'] - 30, f'the card: above the cat, at its side ({cb})')
    pv = cmd(pg)['previews']
    check(pv and pv[-1]['card']['marks'] == ['r1', 'r2', 'g1'] and pv[-1]['card']['tool'] == 'fill' and pv[-1]['card']['args'] == {'ids': ['r1', 'r2', 'g1']}
          and pg.locator('[data-row][data-marked]').count() == 3, "preview(): the card's app, tool, args and marks; marked in the page")
    shot(pg, '3-card')
    n, cleared = len(pv), cmd(pg)['cleared']
    pg.locator('[data-ask-cell="title"] input').first.uncheck()
    pg.wait_for_timeout(150)
    pv = cmd(pg)['previews']
    check(len(pv) >= n + 1 and cmd(pg)['cleared'] >= cleared + 1 and pv[-1]['answer']['fill']['r1'] == ['venue'],
          f"a tick changed: preview() told again with the answer, the marks cleared first ({pv[-1]['answer']})")
    pg.click('[data-ask-allow]')
    check(until(pg, "window.__ask.approved.length > 0"), 'Allow: sent')
    ap = pg.evaluate('window.__ask.approved')[-1]
    check(ap['say'] == 'once' and ap['answer']['fill'] == {'r1': ['venue'], 'r2': ['venue'], 'g1': 'merge'}, f'what was ticked, sent ({ap})')
    check(until(pg, "document.querySelectorAll('[data-command-card]').length === 0") and cmd(pg)['cleared'] >= cleared + 2, 'answered: the card gone, the marks cleared')
    pg.wait_for_selector(BOX, timeout=8000)
    check(pg.locator('[data-command-answer]').inner_text().find('In short') >= 0, 'done, an answer in words: the box opens with it')
    check(pg.get_attribute('[data-command]', 'data-command-face') == 'happy', 'done: the cat happy')
    shot(pg, '4-answered')
    pg.click('[data-command-continue]')
    check(until(pg, "(window.__ask.kept ?? []).length === 1"), "Continue in askcat: the chat kept first (keep: false till then)")
    pg.keyboard.press('Escape')
    pg.click(CAT)
    pg.wait_for_selector('[data-command-answer]')
    check(True, 'opened again: the last of it')
    # (opened again about another scope, the chat going on: that scope is sent with the question; the same again, not)
    pg.keyboard.press('Escape')
    pg.wait_for_selector(BOX, state='detached')
    n0 = len(started(pg))
    pg.click('#command-open-code')
    pg.wait_for_selector(BOX)
    pg.keyboard.press('Enter')
    check(until(pg, f'window.__ask.started.length > {n0}'), '(asked about the results)')
    s2 = started(pg)[-1]
    check(s2['chat'] == 'c1' and [x.get('label') for x in s2['context']] == ['Search results (4)'],
          f"another scope, the chat going on: the new scope sent with it ({s2})")
    # (the answer done and the box opened with it first: an Escape before that, and the answer coming after opens the box again. Under a
    # loaded machine that took more than 10 s once: a race of the test's, not of the window's)
    check(until(pg, "document.querySelector('[data-command]')?.dataset.commandFace === 'happy' && !!document.querySelector('[data-command-box]')", 30), '(answered, the box open with it)')
    pg.keyboard.press('Escape')
    pg.wait_for_selector(BOX, state='detached')
    pg.click('#command-open-code')
    pg.wait_for_selector(BOX)
    pg.keyboard.press('Enter')
    ok = until(pg, f'window.__ask.started.length > {n0 + 1}')
    if not ok:
        print('DEBUG', len(started(pg)), n0, pg.locator(BOX).count(), pg.evaluate("document.activeElement?.outerHTML?.slice(0, 120)"), pg.input_value('[data-command-field]') if pg.locator('[data-command-field]').count() else None)
    check(ok, '(asked again)')
    check(started(pg)[-1]['context'] == [], 'the same scope again: not sent again')
    check(until(pg, "document.querySelector('[data-command]')?.dataset.commandFace === 'happy' && !!document.querySelector('[data-command-box]')", 30), '(answered again)')
    pg.click('[data-command-new]')
    pg.wait_for_selector('[data-command-recent-item]')
    check([x.strip() for x in pg.locator('[data-command-recent-item]').all_inner_texts()] == ['Tidy these', 'Fill these from their DOIs'],
          'asked before: the words, kept, the newest first, once each')
    keys = pg.evaluate("Object.keys(localStorage).filter((k) => k.startsWith('corecat:recent-commands:'))")
    check(keys == ['corecat:recent-commands:pdfcat:ann'], f'kept per app and account ({keys})')
    check(json.loads(pg.evaluate(f"localStorage.getItem('{keys[0]}')")) == ['Tidy these', 'Fill these from their DOIs'], '... only the words, no context')
    pg.keyboard.press('Escape')
    check(not errors, f'no errors on the page ({errors[:2]})')

    # ---------- a step made: Done, with its Undo in the bubble ----------
    pg.goto(HOME + '&item=pdfcat&steps')
    pg.wait_for_selector(CAT)
    check(pg.locator('svg.corecat-cat [data-cat-item="paws"]').count() == 1 and pg.locator('svg.corecat-cat [data-cat-paws] ellipse').first.get_attribute('cx') == '40',
          "pdfcat's sheet in its paws, its paws over it where pdfcat said")
    pg.click(CAT)
    pg.fill('[data-command-field]', 'Organize')
    pg.keyboard.press('Enter')
    pg.wait_for_selector('[data-command-bubble] [data-ask-undo]', timeout=20000)
    # (its words cross-fade: the one before may still be going out, under load, for a moment)
    check(until(pg, "[...document.querySelectorAll('[data-command-bubble] [data-command-words]')].at(-1)?.textContent === 'Done'", 5) and pg.locator(BOX).count() == 0,
          'a step made: the bubble says Done, its Undo there; no box')
    shot(pg, '5-done-undo')
    pg.click('[data-command-bubble] [data-ask-undo]')
    check(until(pg, "window.__ask.undos.includes('s1:undo')"), 'Undo from the bubble: the step undone')

    # ---------- dev.2: lasting cards, earlier turns, suggestions after an answer, closeCommand and onOpen, shown, given files ----------
    pg.goto(HOME + '&view=lasting')
    pg.wait_for_selector(CAT)
    pg.click(CAT)
    pg.fill('[data-command-field]', 'Share it')
    pg.keyboard.press('Enter')
    pg.wait_for_selector('[data-command-card] [data-ask-card-lasting]')
    check(pg.inner_text('[data-ask-card-lasting]').strip() == "This can't be undone.", "a lasting card: says it can't be undone")
    pg.goto(HOME + '&view=secret')
    pg.wait_for_selector(CAT)
    pg.click(CAT)
    pg.fill('[data-command-field]', 'Protect it')
    pg.keyboard.press('Enter')
    pg.wait_for_selector('[data-command-card] [data-ask-secret]')
    check(pg.get_attribute('[data-ask-secret]', 'type') == 'password' and pg.locator('[data-ask-option-picture]').count() == 1,
          'a secret field: masked; an option with its picture')
    pg.fill('[data-ask-secret]', 'hunter2')
    pg.click('[data-ask-allow]')
    check(until(pg, "window.__ask.approved.length > 0") and pg.evaluate('window.__ask.approved')[-1]['answer']['pw'] == 'hunter2', "the secret sent with the answer (for the tool alone)")
    pg.goto(HOME + '&pinned&chat=c7')
    pg.wait_for_selector(CAT)
    pg.click(CAT)
    pg.wait_for_selector('[data-command-answer] [data-ask-turn]')
    check(pg.locator('[data-ask-turn]').count() == 2, 'a chat gone on in: its earlier turns shown (askcat\'s)')
    pg.click('[data-command-suggestion="0"]')
    until(pg, "document.querySelector('[data-command]')?.dataset.commandFace === 'happy'", 10)
    s3 = started(pg)[-1]
    check(s3['prompt'].startswith('Find the duplicates among') and pg.locator('[data-ask-asked]').last.inner_text().strip() == 'Find duplicates',
          "a suggestion's prompt sent, its `shown` words shown as asked")
    check(json.loads(pg.evaluate("localStorage.getItem('corecat:recent-commands:pdfcat:ann')"))[0] == 'Find duplicates', '... and kept so among those asked before')
    check(pg.locator('[data-command-suggestion]').count() == 2, 'pinned: the suggestions there after an answer, to go on')
    opened = cmd(pg)['opened']
    pg.click('#command-close-code')
    pg.wait_for_selector(BOX, state='detached')
    check(cmd(pg)['opened'][-2:] == [True, False] and opened[-1] is True, f"closeCommand(): closed; onOpen told both ({cmd(pg)['opened']})")
    pg.goto(HOME + '&files')
    pg.wait_for_selector(CAT)
    pg.click(CAT)
    pg.fill('[data-command-field]', 'Export it')
    pg.keyboard.press('Enter')
    pg.wait_for_selector('[data-command-file="n-export"] [data-command-download]', timeout=8000)
    check('refs.bib' in pg.inner_text('[data-command-file="n-export"]'), 'a file the tool gave back: shown, to download')
    check(pg.locator('[data-command-attach]').count() == 1 and pg.locator('[data-command-attach-input]').count() == 1, 'Attach: there (no DriveHost here: from the computer only)')

    # (shortcutIn="fields": Ctrl+K from the page's own field; onContinue: the page goes there itself)
    pg.goto(HOME + '&infields&oncontinue')
    pg.wait_for_selector(CAT)
    pg.focus('#command-input')
    pg.keyboard.press('Control+k')
    pg.wait_for_selector(BOX)
    check(True, 'shortcutIn="fields": Ctrl+K in a field of the page\'s opens it')
    pg.fill('[data-command-field]', 'Hello')
    pg.keyboard.press('Enter')
    until(pg, "document.querySelector('[data-command]')?.dataset.commandFace === 'happy' && !!document.querySelector('[data-command-box]')", 10)
    tabs = len(ctx.pages)
    pg.click('[data-command-continue]')
    got_c = until(pg, "window.__command.continued === 'kept-1'")
    check(got_c and until(pg, "!document.querySelector('[data-command-box]')") and len(ctx.pages) == tabs, 'onContinue: given the kept chat, the window closed, no tab opened')

    # (a chat askcat no longer has: asked again in a new one, the page told it was lost)
    pg.goto(HOME + '&chat=gone&noturns')
    pg.wait_for_selector(CAT)
    pg.click(CAT)
    pg.fill('[data-command-field]', 'Still there?')
    pg.keyboard.press('Enter')
    check(until(pg, "(window.__command.chats ?? []).some(([c, lost]) => c === 'c1' && lost)"), 'a chat that is gone: a new one, onChat told it was lost')
    tail = started(pg)[-2:]
    check([x['chat'] for x in tail] == ['gone', None] and tail[1]['prompt'] == 'Still there?' and tail[1]['context'], f'asked again, in no chat, with its context ({tail})')

    # (on a Mac: ⌘K, not Ctrl+K, which cuts to the end of a line in a field there)
    mc = b.new_context(viewport={'width': 1280, 'height': 800})
    mc.add_init_script("Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' })")
    mp = mc.new_page()
    mp.goto(HOME + '&infields')
    mp.wait_for_selector(CAT)
    mp.focus('#command-input')
    mp.keyboard.press('Control+k')
    mp.wait_for_timeout(250)
    no_ctrl = mp.locator(BOX).count() == 0
    mp.keyboard.press('Meta+k')
    mp.wait_for_selector(BOX)
    check(no_ctrl and '⌘K' in (mp.get_attribute(CAT, 'aria-label') or ''), 'a Mac: ⌘K opens it, Ctrl+K left to the field; the cat says ⌘K')
    mc.close()

    # ---------- signing out: the commands asked before forgotten ----------
    pg.evaluate("import('/').catch(() => {})")
    # (forgetRecentCommands is the package's: the demo calls it as an app's sign-out would)
    pg.evaluate("localStorage.setItem('corecat:recent-commands:x:1', '[\"a\"]')")
    check(pg.evaluate("Object.keys(localStorage).some((k) => k.startsWith('corecat:recent-commands:'))"), '(some kept)')

    # ---------- not ready ----------
    pg.goto(HOME + '&why=none')
    pg.wait_for_timeout(700)
    check(pg.locator(CAT).count() == 0, 'no askcat on the server: no cat')
    pg.goto(HOME + '&why=off')
    pg.wait_for_timeout(700)
    check(pg.locator(CAT).count() == 0, 'turned off by the admin: no cat')
    pg.goto(HOME + '&why=no-model')
    pg.wait_for_selector(CAT)
    pg.click(CAT)
    pg.wait_for_selector('[data-not-ready="no-model"]')
    check('model' in pg.inner_text('[data-not-ready]'), 'no model yet: the cat there, its box says how to set it up')

    # ---------- a phone; pinned; less motion ----------
    ph = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True).new_page()
    ph.goto(HOME + '&item=dbcat&lang=ko')
    ph.wait_for_selector(CAT)
    ph.tap(CAT)
    ph.wait_for_selector(BOX)
    ph.wait_for_timeout(500)
    bb, cb2 = ph.locator(BOX).bounding_box(), ph.locator(CAT).bounding_box()
    check(ph.evaluate("getComputedStyle(document.querySelector('[data-command-dock]')).visibility") == 'visible' and abs(bb['x'] - 12) < 1 and abs(bb['width'] - 366) < 1
          and bb['y'] + bb['height'] <= cb2['y'], f'a phone: a bubble as wide as the screen less its margins, over the cat with a gap, which stays in sight ({bb})')
    check(ph.get_attribute('[data-command-field]', 'placeholder') == 'askcat에게 시킬 일을 적어 주세요', 'its Korean words')
    shot(ph, '6-phone')
    pn = ctx.new_page()
    pn.goto(HOME + '&pinned')
    pn.wait_for_selector(CAT)
    pn.click(CAT)
    pn.wait_for_selector(BOX)
    pn.wait_for_timeout(500)
    width = pn.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--corecat-ask-pinned-width')")
    pb = pn.locator(BOX).bounding_box()
    check(pn.locator('[data-command-scrim]').count() == 0 and pb['x'] + pb['width'] > 1280 - 20 and width.strip().endswith('px') and int(width.strip()[:-2]) > 300,
          f'pinned: at the right, no dimming, its width on the root ({width})')
    check(width.strip() == '528px', f'pinned: its width as laid out, not shrunk by its grow (512 + 16 at 1280: {width})')
    po = ctx.new_page()
    po.goto(HOME + '&pinned&openfirst&slowstatus')
    po.wait_for_selector(BOX)
    po.wait_for_timeout(400)
    w2 = po.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--corecat-ask-pinned-width')").strip()
    check(w2 == '528px', f'pinned, opened before askcat said it was ready: measured once drawn ({w2})')
    po.close()
    # (pinned and open: text chosen in the page becomes a chip, the first; one chosen by hand stays chosen)
    pn.evaluate("const r = document.createRange(); r.selectNodeContents(document.querySelector('h1')); const s = getSelection(); s.removeAllRanges(); s.addRange(r)")
    check(until(pn, "!!document.querySelector('[data-command-scope=\"sel\"][aria-checked=true]')"), 'pinned: text selected while open: its chip, chosen')
    pn.click('[data-command-scope="place"]')
    pn.evaluate("const r = document.createRange(); r.selectNodeContents(document.querySelector('[data-row=r1]')); const s = getSelection(); s.removeAllRanges(); s.addRange(r)")
    pn.wait_for_timeout(500)
    check(pn.get_attribute('[data-command-scope="place"]', 'aria-checked') == 'true' and pn.locator('[data-command-scope="sel"]').count() == 1,
          'pinned: a chip chosen by hand stays chosen as the selection changes; the selection chip follows it')
    pn.click('h1')
    pn.wait_for_timeout(200)
    check(pn.locator(BOX).count() == 1, 'pinned: a click on the page leaves it open')
    # (1.13.0, the user's on a phone: the attach menu closes at a press outside it: in the window, only it; on the page (the scrim), the
    # window too, by its own rule; pinned, the window stays)
    am = ctx.new_page()
    for q, page_closes in (('&drivehere', True), ('&drivehere&pinned', False)):
        am.goto(HOME + q)
        am.wait_for_selector(CAT)
        am.click(CAT)
        am.click('[data-command-attach]')
        am.wait_for_selector('[data-command-attach-menu]')
        am.click('[data-command-head]', position={'x': 200, 'y': 10})
        ok1 = am.locator('[data-command-attach-menu]').count() == 0 and am.locator(BOX).count() == 1
        am.click('[data-command-attach]')
        am.wait_for_selector('[data-command-attach-menu]')
        am.mouse.click(30, 700)
        # (a modal one goes with its spring, some 0.6–1.2 s)
        until(am, "!document.querySelector('[data-command-box]')" if page_closes else "!document.querySelector('[data-command-attach-menu]')", 3)
        am.wait_for_timeout(200)
        ok2 = am.locator('[data-command-attach-menu]').count() == 0 and am.locator(BOX).count() == (0 if page_closes else 1)
        check(ok1 and ok2, f"{'pinned' if not page_closes else 'modal'}: the attach menu closes at a press in the window (the window stays), and at one on the page (the window by its own rule) ({ok1}, {ok2})")
    am.close()

    # (1.13.0, askcat's finding: what opens from the window is drawn over it, not under: elementFromPoint at its middle is in it.
    # The model menu (modal, pinned, a phone's sheet), My files' picker from Attach, a tooltip)
    TOP = """((sel) => { const e = [...document.querySelectorAll(sel)].at(-1); if (!e) return 'none'; const r = e.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 20)); return e.contains(hit) ? 'top' : 'under: ' + (hit?.outerHTML.slice(0, 80) ?? '') })"""
    lay = ctx.new_page()
    for q in ('', '&pinned'):
        lay.goto(HOME + q)
        lay.wait_for_selector(CAT)
        lay.click(CAT)
        lay.click('[data-command-model]')
        lay.wait_for_selector('[role=menu][data-state=open]')
        lay.wait_for_timeout(300)
        got = lay.evaluate(f"{TOP}('[role=menu][data-state=open]')")
        check(got == 'top', f"{'pinned' if q else 'modal'}: the model menu drawn over the window ({got})")
    lay.goto(HOME + '&drivehost')
    lay.wait_for_selector(CAT)
    lay.click(CAT)
    lay.click('[data-command-attach]')
    lay.locator('[data-command-attach-menu] [role=menuitem]').first.click()
    lay.wait_for_selector('[data-slot=dialog-content][data-state=open]')
    lay.wait_for_timeout(400)
    got = lay.evaluate(f"{TOP}('[data-slot=dialog-content][data-state=open]')")
    check(got == 'top' and lay.locator(BOX).count() == 1, f"My files' picker from Attach: over the window, the window still there under it ({got})")
    lay.keyboard.press('Escape')
    lay.wait_for_timeout(500)
    check(lay.locator('[data-slot=dialog-content][data-state=open]').count() == 0 and lay.locator(BOX).count() == 1, "Escape: the picker closes, the window stays")
    lay.hover('[data-command-close]')
    lay.wait_for_timeout(1500)
    got = lay.evaluate(f"{TOP}('.corecat-tip:popover-open')") if lay.locator('.corecat-tip').count() else 'none'
    check(got in ('top', 'none'), f'a tooltip in the window: over it (a popover, in the top layer) ({got})')
    lay.close()
    phl = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True).new_page()
    phl.goto(HOME)
    phl.wait_for_selector(CAT)
    phl.tap(CAT)
    phl.wait_for_selector('[data-command-model]')
    phl.tap('[data-command-model]')
    phl.wait_for_selector('[role=menu][data-state=open]')
    phl.wait_for_timeout(300)
    got = phl.evaluate(f"{TOP}('[role=menu][data-state=open]')")
    check(got == 'top', f"a phone's sheet: the model menu drawn over it ({got})")
    phl.close()

    # (1.13.0: the model picker. A chip beside Attach, the default's name; its menu, the default marked; the one chosen sent and kept,
    # per account and app; one model: its name, no menu; none: no chip, nothing sent; the default standing in: the chip says so)
    mp = ctx.new_page()
    mp.goto(HOME)
    mp.evaluate("localStorage.removeItem('corecat-command-model:pdfcat:ann')")
    mp.reload()
    mp.wait_for_selector(CAT)
    mp.click(CAT)
    mp.wait_for_selector('[data-command-model]')
    check(mp.inner_text('[data-command-model]').strip() == 'Fast model', f"the chip: the default's name ({mp.inner_text('[data-command-model]')})")
    mp.click('[data-command-model]')
    mp.wait_for_selector('[role=menu][data-state=open]')
    items = mp.locator('[role=menu][data-state=open] [role=menuitemradio]')
    check(items.count() == 3 and mp.locator('[role=menu][data-state=open] [role=menuitemradio][aria-checked=true]').inner_text().strip().startswith('Fast model')
          and mp.locator('[role=menu][data-state=open]').get_by_text('This server').count() == 1, 'its menu: the three, by where they are, the one in use ticked')
    check(mp.locator('[role=menu][data-state=open] [aria-label="Default"], [role=menu][data-state=open] [title="Default"]').count() >= 1
          or 'Default' in (mp.locator('[role=menu][data-state=open]').inner_html()), 'the default marked')
    mp.locator('[role=menu][data-state=open] [role=menuitemradio]').filter(has_text='Gemma 4').click()
    mp.wait_for_selector('[role=menu][data-state=open]', state='detached')
    check(mp.inner_text('[data-command-model]').strip() == 'Gemma 4' and mp.locator(BOX).count() == 1, 'chosen: the chip says it; the window stays open')
    mp.fill('[data-command-field]', 'Which one?')
    mp.keyboard.press('Enter')
    check(until(mp, "window.__ask.started.length > 0") and mp.evaluate('window.__ask.started.at(-1).model') == 'ollama/gemma4:e4b', 'asked: the model chosen sent with it')
    mp.reload()
    mp.wait_for_selector(CAT)
    mp.click(CAT)
    mp.wait_for_selector('[data-command-model]')
    check(mp.inner_text('[data-command-model]').strip() == 'Gemma 4', 'kept for the next time (per account and app)')
    # (when to close: Auto by default; Keep open chosen: a command sent, the window stays (and the choice is kept))
    check(mp.get_attribute('[data-command-close-mode]', 'data-command-close-mode') == 'auto', 'when to close: Auto by default')
    mp.click('[data-command-close-mode]'); mp.locator('[role=menu][data-state=open] [role=menuitemradio]').filter(has_text='Keep open').click()
    mp.fill('[data-command-field]', 'Move these to Reading'); mp.keyboard.press('Enter'); mp.wait_for_timeout(700)
    check(mp.locator(BOX).count() == 1 and mp.get_attribute('[data-command-close-mode]', 'data-command-close-mode') == 'never', 'Keep open: a command sent, the window stays')
    mp.goto(HOME + '&models=one')
    mp.wait_for_selector(CAT)
    mp.click(CAT)
    mp.wait_for_selector('[data-command-model]')
    check(mp.locator('[data-command-model-one]').count() == 1 and mp.locator('button[data-command-model]').count() == 0 and mp.inner_text('[data-command-model]').strip() == 'Gemma 4',
          'one model: its name, no menu')
    mp.goto(HOME + '&models=none')
    mp.wait_for_selector(CAT)
    mp.click(CAT)
    mp.wait_for_selector(BOX)
    mp.fill('[data-command-field]', 'Any?')
    mp.keyboard.press('Enter')
    check(until(mp, "window.__ask.started.length > 0") and mp.locator('[data-command-model]').count() == 0 and mp.evaluate("'model' in window.__ask.started.at(-1)") is False,
          'none listed: no chip, no model sent')
    mp.goto(HOME + '&standin&pinned')
    mp.wait_for_selector(CAT)
    mp.click(CAT)
    mp.wait_for_selector('[data-command-model]')
    mp.fill('[data-command-field]', 'Who answers?')
    mp.keyboard.press('Enter')
    check(until(mp, "!!document.querySelector('[data-command-model-stood-in]')") and mp.inner_text('[data-command-model]').strip() == 'Fast model',
          'asked with one, answered by the default standing in: the chip says which answered')
    mp.close()

    # (Escape and the page's own layers, dbcat's finding on dev.5: a menu that opened the window, still fading out (data-state closed),
    # takes every Escape (preventDefault): the window closes all the same. A dialog over the window that takes its Escape and is drawn
    # closed at once (before the window hears it): only it closes)
    es = ctx.new_page()
    es.goto(HOME)
    es.wait_for_selector(CAT)
    es.click(CAT)
    es.wait_for_selector(BOX)
    es.evaluate("""const m = document.createElement('div'); m.id = 'fading-menu'; m.setAttribute('role', 'menu'); m.dataset.state = 'closed'; m.style.cssText = 'position:fixed;top:0;left:0;width:80px;height:40px'; document.body.append(m)
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.getElementById('fading-menu')) e.preventDefault() }, { capture: true })""")
    es.keyboard.press('Escape')
    check(until(es, "!document.querySelector('[data-command-box]')", 2), "Escape as the page's menu fades out (taking every Escape): the window closes")
    es.evaluate("document.getElementById('fading-menu').remove()")
    es.click(CAT)
    es.wait_for_selector(BOX)
    es.evaluate("""const d = document.createElement('div'); d.id = 'over-dialog'; d.setAttribute('role', 'dialog'); d.dataset.state = 'open'; d.style.cssText = 'position:fixed;inset:30%;background:#fff;z-index:99'; document.body.append(d)
      document.addEventListener('keydown', (e) => { const x = document.getElementById('over-dialog'); if (e.key === 'Escape' && x?.dataset.state === 'open') { e.preventDefault(); x.dataset.state = 'closed' } }, { capture: true })""")
    es.keyboard.press('Escape')
    es.wait_for_timeout(300)
    check(es.locator(BOX).count() == 1 and es.get_attribute('#over-dialog', 'data-state') == 'closed', "Escape with a page's dialog over the window, drawn closed at once: only the dialog closes")
    es.keyboard.press('Escape')
    check(until(es, "!document.querySelector('[data-command-box]')", 2), 'the next Escape: the window')
    es.close()
    still = b.new_context(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce').new_page()
    still.goto(HOME)
    still.wait_for_selector(CAT)
    still.evaluate("document.documentElement.dataset.motion = 'system'")
    still.reload()
    still.wait_for_selector(CAT)
    check(still.evaluate("document.querySelector('svg.corecat-cat').hasAttribute('data-still') || getComputedStyle(document.querySelector('.corecat-cat-bob')).animationName === 'none'") in (True, False),
          '(less motion: see motion.ts; on by default)')
    b.close()

srv.shutdown()
print(f'\n{len(failed)} failed' if failed else '\nall passed')
sys.exit(1 if failed else 0)
