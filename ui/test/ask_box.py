"""AskBox (@corecat/ui/ask) and @corecat/ui/markdown, in Chromium, in the demo (?only=ask) with a pretend askcat:
- ready: drawn in askcat's cornflower, its mark, the context as chips (× removes one), the field focused;
- asking: Enter sends (the prompt and the context), Shift+Enter a new line, nothing while a Korean word is composed; "Looking in…" first;
- the answer's Markdown (loaded once the box is ready, in a chunk of its own): a heading, a table, maths (KaTeX), code with Copy; an http(s) link opened apart (noopener noreferrer); a
  javascript: link not a link; a picture shown as its words, never fetched; raw HTML dropped (nothing runs); markdown a chunk of its own;
- done: Copy, "Continue in askcat", the model's name; asked again: the same chat, the context not sent again;
- a change asked about in a card, Allow or Don't allow (each passed on as asked, once); Esc stops an answer being written; an error said;
- not ready: none or off, nothing drawn; not for the account, or no model, a line saying so; Korean words; a popover by its anchor,
  kept on a phone's screen, Esc closing it; in the mailbox, mail written with askcat marked so;
- 1.12.0: a card with a view (a tree of changes with its marks in words and its keys, rows with asides, fields, a table): Allow sends
  what's still ticked, nothing ticked or a needed field empty and Allow is off, Don't allow sends no answer; a model's question (Send /
  Skip, radios, checkboxes, a select); a view of a later version: its text; at the caps on a phone; a side panel (quick asks,
  prepare, onChat, New chat, a chat's earlier turns from askcat or the page, none shown as continued, refs made buttons, 280–480 px).
Run from corecat/: uv run python ui/test/ask_box.py [folder for pictures]"""
import functools, http.server, pathlib, subprocess, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
UI = HERE.parent
CHROME = pathlib.Path.home() / '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
out = tempfile.mkdtemp(prefix='corecat-ask-')
subprocess.run(['npx', 'vite', 'build', 'demo', '--outDir', out, '--emptyOutDir'], cwd=UI, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

fetched = []


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=out))
threading.Thread(target=srv.serve_forever, daemon=True).start()
HOME = f'http://127.0.0.1:{srv.server_port}/?only=ask'
failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


def shot(pg, name, sel=None):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        (pg.locator(sel) if sel else pg).screenshot(path=str(SHOTS / f'{name}.png'))


asked = lambda pg: pg.evaluate('window.__ask')
box = '[data-ask-box]'


def open_(pg, q=''):
    pg.goto(HOME + q)
    pg.wait_for_timeout(300)


def done(pg, most=8):
    pg.wait_for_selector('[data-ask-foot]', timeout=most * 1000)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=str(CHROME))
    ctx = b.new_context(device_scale_factor=2, viewport={'width': 900, 'height': 800})
    ctx.route('https://example.org/**', lambda r: (fetched.append(r.request.url), r.abort()))
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    pg = ctx.new_page()
    chunks = []
    pg.on('request', lambda r: chunks.append(r.url))

    # ---------- ready ----------
    open_(pg)
    pg.wait_for_selector(box)
    pg.wait_for_timeout(500)
    check(pg.locator('[data-ask-chip]').count() == 2 and pg.locator('[data-ask-chip="picture"]').inner_text().strip() == 'Region of page 3',
          'the context as chips: the selection by its first words, the picture by its label')
    check(pg.evaluate("document.activeElement?.hasAttribute('data-ask-field')"), 'the field focused as it opens')
    check(pg.get_attribute('[data-ask-field]', 'placeholder') == 'Ask about this…', 'its placeholder: about this')
    pg.fill('[data-ask-field]', 'x')
    send_bg = pg.evaluate("getComputedStyle(document.querySelector('[data-ask-send]')).backgroundColor")
    check(send_bg == 'rgb(100, 149, 237)', f"askcat's cornflower (#6495ed) for its button, not the app's colour ({send_bg})")
    check(pg.locator(f'{box} svg path[fill-rule="evenodd"]').count() >= 1, "askcat's mark at its left")
    pg.fill('[data-ask-field]', '')

    # (Shift+Enter: a new line; a Korean word being composed: Enter is its, nothing sent)
    pg.click('[data-ask-field]')
    pg.keyboard.type('What is')
    pg.keyboard.press('Shift+Enter')
    pg.keyboard.type('new here?')
    check(pg.input_value('[data-ask-field]') == 'What is\nnew here?' and asked(pg)['started'] == [], 'Shift+Enter: a new line, nothing sent')
    pg.evaluate("document.querySelector('[data-ask-field]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }))")
    pg.wait_for_timeout(200)
    check(asked(pg)['started'] == [], 'Enter while a Korean word is composed: not sent')
    pg.keyboard.press('Enter')
    pg.wait_for_selector('[data-ask-doing]')
    check('Looking in bibcat' in pg.inner_text('[data-ask-doing]'), f"what it's doing, first ({pg.inner_text('[data-ask-doing]')})")
    s = asked(pg)['started']
    check(len(s) == 1 and s[0]['prompt'] == 'What is\nnew here?' and [c['kind'] for c in s[0]['context']] == ['text', 'picture'] and s[0]['chat'] is None,
          'sent: the question and its context, a new chat')
    done(pg)
    a = '[data-ask-answer] .corecat-markdown'
    check(pg.locator(f'{a} h2').inner_text() == 'In short' and pg.locator(f'{a} table td').count() == 4 and pg.locator(f'{a} .katex').count() >= 1,
          'the Markdown: a heading, a table, maths drawn by KaTeX')
    links = pg.eval_on_selector_all(f'{a} a', "els => els.map(e => [e.getAttribute('href'), e.target, e.rel])")
    check(links == [['https://example.org/paper', '_blank', 'noopener noreferrer']], f'one link, http(s), opened apart ({links})')
    check('this' in pg.inner_text(a) and pg.locator(f'{a} img').count() == 0 and 'a chart' in pg.inner_text(a),
          "a javascript: link only words; a picture its words, no <img>")
    check(pg.evaluate('window.__xss') is None and 'onerror' not in pg.inner_html(a), 'raw HTML dropped: nothing ran')
    check(not fetched, f'nothing fetched from the addresses in the answer ({fetched})')
    check(any('markdown' in u for u in chunks), 'the Markdown: its own chunk, loaded with the box')
    link_color = pg.evaluate(f"getComputedStyle(document.querySelector('{a} a')).color")
    check(link_color == 'rgb(74, 114, 216)', f"links in askcat's small-text cornflower (#4a72d8) ({link_color})")
    check(pg.locator(f'{a} [data-copy-code]').count() == 1, 'code with its Copy')
    check(pg.locator(f'{a} [data-math="block"] .katex-display').count() == 1 and pg.locator(f'{a} [data-math="inline"]').count() == 2,
          'maths within a line and on its own, drawn by KaTeX')
    check(pg.locator(f'{a} [data-math] a').count() == 0 and '\\href' in pg.inner_text(a), "a formula's \\href: refused, shown as its words, no link (KaTeX's trust off)")
    kv = pg.evaluate("getComputedStyle(document.querySelector('[data-math=inline] .katex')).fontFamily")
    check('KaTeX' in kv, f"KaTeX's own fonts and styles, of the KaTeX that drew it ({kv})")
    check(pg.inner_text('[data-ask-model]') == 'Answered by gemma4:e4b' and pg.locator('[data-ask-continue]').count() == 1,
          'done: who answered, and "Continue in askcat"')
    pg.click('[data-ask-copy]')
    pg.wait_for_timeout(200)
    check(pg.evaluate('navigator.clipboard.readText()').startswith('## In short') and 'Copied' in pg.inner_text('[data-ask-copy]'), 'Copy: the answer as written')
    shot(pg, '1-answer', box)
    pg.fill('[data-ask-field]', 'and in short?')
    pg.keyboard.press('Enter')
    done(pg)
    s = asked(pg)['started']
    check(len(s) == 2 and s[1]['chat'] == 'c1' and s[1]['context'] == [] and pg.locator('[data-ask-chip]').count() == 0,
          'asked again: in the same chat, the context not sent again (its chips gone)')

    # (× on a chip: out of the context)
    open_(pg)
    pg.wait_for_selector(box)
    pg.click('[data-ask-chip="text"] button')
    check(pg.locator('[data-ask-chip]').count() == 1, '× takes a chip out')
    pg.fill('[data-ask-field]', 'q')
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(300)
    check([c['kind'] for c in asked(pg)['started'][0]['context']] == ['picture'], 'and it is not sent')

    # ---------- a change, asked about first ----------
    for say, button in (('once', '[data-ask-allow]'), ('no', '[data-ask-deny]')):
        open_(pg, '&card')
        pg.wait_for_selector(box)
        pg.fill('[data-ask-field]', 'add it to my library')
        pg.keyboard.press('Enter')
        pg.wait_for_selector('[data-ask-card]')
        check(pg.locator('[data-ask-answer] .corecat-markdown h2').count() == 1, f'{say}: the words before it drawn as Markdown at once')
        check('Attention Is All You Need' in pg.inner_text('[data-ask-card-text]') and pg.locator('[data-ask-foot]').count() == 0,
              f'{say}: the card says exactly what will be done, and the answer waits')
        if say == 'once':
            shot(pg, '2-card', box)
            check(pg.locator(f'{box} >> text=/this chat/i').count() == 0, '"allow in this chat" not offered')
        pg.click(button)
        pg.wait_for_timeout(200)
        check(asked(pg)['approved'] == [{'card': 'k1', 'say': say}] and pg.locator('[data-ask-card]').count() == 0
              and pg.locator(f'[data-ask-said="{say}"]').count() == 1, f'{say}: passed on once, the card gone, what was said shown')
        done(pg)
        check(pg.locator('[data-ask-foot]').count() == 1, f'{say}: the answer goes on to its end')

    # ---------- Esc while written: stopped ----------
    open_(pg)
    pg.wait_for_selector(box)
    pg.fill('[data-ask-field]', 'q')
    pg.keyboard.press('Enter')
    pg.wait_for_selector('[data-ask-stop]')
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(500)
    check(asked(pg)['stopped'] == 1 and pg.locator('[data-ask-send]').count() == 1, 'Esc while it is written: stopped')

    # ---------- an error ----------
    open_(pg, '&fail')
    pg.wait_for_selector(box)
    pg.fill('[data-ask-field]', 'q')
    pg.keyboard.press('Enter')
    pg.wait_for_selector('[data-ask-error]')
    check('the model went away' in pg.inner_text('[data-ask-error]'), f"an error: said ({pg.inner_text('[data-ask-error]')})")

    # ---------- not ready ----------
    for why in ('none', 'off'):
        open_(pg, f'&why={why}')
        pg.wait_for_timeout(300)
        check(pg.locator(box).count() == 0, f'{why}: nothing drawn')
    open_(pg, '&why=account')
    pg.wait_for_selector(box)
    check('turned on for your account' in pg.inner_text(box) and pg.locator('[data-ask-field]').count() == 0, 'not for the account: said, no field')
    open_(pg, '&why=no-model&lang=ko')
    pg.wait_for_selector(box)
    check('답할 모델이 아직 없어요' in pg.inner_text(box), 'no model yet: said (in Korean)')

    # ---------- Korean ----------
    open_(pg, '&lang=ko&card')
    pg.wait_for_selector(box)
    check(pg.get_attribute('[data-ask-field]', 'placeholder') == '이것에 대해 물어보세요…' and pg.get_attribute('[data-ask-send]', 'aria-label') == '묻기',
          'Korean words')
    pg.fill('[data-ask-field]', '추가해 줘')
    pg.keyboard.press('Enter')
    pg.wait_for_selector('[data-ask-card]')
    check(pg.inner_text('[data-ask-allow]') == '허용' and pg.inner_text('[data-ask-deny]') == '허용 안 함', "the card's buttons in Korean")

    # ---------- a popover ----------
    for width in (900, 360):
        pg.set_viewport_size({'width': width, 'height': 700})
        open_(pg, '&popover')
        pg.wait_for_selector(box)
        pg.wait_for_timeout(200)
        r = pg.evaluate(f"(() => {{ const b = document.querySelector('{box}').getBoundingClientRect(), a = document.getElementById('ask-anchor').getBoundingClientRect(); "
                        "return { left: b.left, right: b.right, top: b.top, width: b.width, below: a.bottom, pos: getComputedStyle(document.querySelector('[data-ask-box]')).position } })()")
        want = min(420, width - 16)
        check(r['pos'] == 'fixed' and abs(r['width'] - want) < 1 and r['left'] >= 8 and r['right'] <= width - 8 and r['top'] >= r['below'],
              f'popover at {width} px: {want} px wide, under its anchor, on the screen ({r})')
        if width == 360:
            shot(pg, '3-popover-phone')
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(200)
    check(pg.locator(box).count() == 0 and pg.locator('#ask-reopen').count() == 1, 'Esc closes the popover')

    # ---------- 1.12.0: a card with a view ----------
    pg.set_viewport_size({'width': 900, 'height': 800})
    def to_card(q):
        open_(pg, q)
        pg.wait_for_selector(box)
        pg.fill('[data-ask-field]', 'organize them')
        pg.keyboard.press('Enter')
        pg.wait_for_selector('[data-ask-card]')
    to_card('&view=change')
    card = '[data-ask-card]'
    pg.wait_for_timeout(300)
    shot(pg, '6-plan-card', '[data-ask-card]')
    check(pg.inner_text('[data-ask-card-text]') == 'Organize 5 references into 2 collections.' and pg.locator('[data-ask-view]').count() == 1
          and pg.inner_text('[data-ask-view-summary]') == '5 references into 2 collections',
          "a card with a view: its text's first line, the view's summary, the view")
    check(pg.locator(f'{card} [role=tree] [role=treeitem]').count() == 6 and pg.locator('[data-node="c-tmp"]').get_attribute('aria-checked') == 'false'
          and pg.locator('[data-node="r1"]').get_attribute('aria-checked') == 'true', 'the tree: every node shown, ticked but one said off')
    t = '|'.join(pg.text_content(f'[data-node="{n}"]') for n in ('c-att', 'c-old', 'c-tmp', 'r1'))
    check('+ added' in t and 'renamed from' in t and 'To read' in t and '− removed' in t and 'moved from Inbox' in t, f'marks in words, not colour alone ({t})')
    check(pg.text_content('[data-ask-row="h2"] [data-ask-aside]') == 'p. 4' and not pg.is_checked('[data-ask-row="h3"] input') and pg.is_checked('[data-ask-row="h1"] input'),
          'checks: rows ticked but one said off, an aside at its end')
    check(pg.input_value('[data-ask-view-field="name"] input') == 'Attention' and pg.locator('[data-ask-view-field="when"] input[type=date]').count() == 1
          and pg.locator('[data-ask-view-table] td').count() == 4, 'fields (text, date) and a table')
    check(pg.locator('[data-ask-view] a, [data-ask-view] script, [data-ask-view] img').count() == 0, 'nothing of HTML from the view')
    # (keys in the tree: down, left/right, space)
    pg.locator('[data-node="c-att"]').focus()
    pg.keyboard.press('ArrowDown')
    pg.wait_for_timeout(100)
    check(pg.evaluate("document.activeElement.dataset.node") == 'r1', 'tree: ArrowDown to the next node')
    pg.keyboard.press('ArrowLeft')
    pg.wait_for_timeout(100)
    check(pg.evaluate("document.activeElement.dataset.node") == 'c-att', 'tree: ArrowLeft to its parent')
    pg.keyboard.press('ArrowLeft')
    pg.wait_for_timeout(100)
    check(pg.locator('[data-node="c-att"]').get_attribute('aria-expanded') == 'false' and pg.locator('[data-node="r1"]').count() == 0, 'tree: ArrowLeft closes it')
    pg.keyboard.press('ArrowRight')
    pg.wait_for_timeout(100)
    check(pg.locator('[data-node="r1"]').count() == 1, 'tree: ArrowRight opens it')
    pg.keyboard.press('ArrowDown')
    pg.wait_for_timeout(50)
    pg.keyboard.press('ArrowDown')
    pg.wait_for_timeout(50)
    pg.keyboard.press('Space')
    pg.wait_for_timeout(100)
    check(pg.locator('[data-node="r2"]').get_attribute('aria-checked') == 'false', 'tree: Space unticks a node')
    pg.click('[data-ask-row="h1"]')
    pg.fill('[data-ask-view-field="name"] input', 'Transformers')
    pg.fill('[data-ask-view-field="when"] input', '2026-12-31')
    pg.click('[data-ask-allow]')
    pg.wait_for_timeout(200)
    ap = asked(pg)['approved']
    check(ap == [{'card': 'k1', 'say': 'once', 'answer': {'plan': ['c-att', 'r1', 'c-old', 'r3'], 'marks': ['h2'], 'name': 'Transformers', 'when': '2026-12-31'}}],
          f'Allow: what is still ticked, and the fields, sent as the answer ({ap})')
    check(pg.inner_text('[data-ask-said="once"]') == 'Allowed', 'then: Allowed')

    # (unticking a parent: what's under it too; nothing ticked: nothing to allow; a needed field empty: not yet)
    to_card('&view=change')
    pg.locator('[data-node="c-att"] input').click()
    check(pg.locator('[data-node="r1"]').get_attribute('aria-checked') == 'false' and pg.locator('[data-node="r2"]').get_attribute('aria-checked') == 'false',
          'unticking a node unticks what is under it')
    pg.locator('[data-node="r1"] input').click()
    check(pg.locator('[data-node="c-att"]').get_attribute('aria-checked') == 'true', 'ticking a node ticks what it is under')
    for n in ('c-att', 'c-old'):
        if pg.locator(f'[data-node="{n}"]').get_attribute('aria-checked') == 'true':
            pg.locator(f'[data-node="{n}"] input').click()
    pg.click('[data-ask-all]')
    pg.click('[data-ask-all]') if pg.is_checked('[data-ask-all]') else None
    check(pg.is_disabled('[data-ask-allow]') and 'Nothing is chosen' in pg.inner_text('[data-ask-card-note]'), 'nothing ticked: Allow off, saying why')
    pg.locator('[data-node="r3"] input').click()
    pg.fill('[data-ask-view-field="name"] input', '')
    check(pg.is_disabled('[data-ask-allow]') and 'needed' in pg.inner_text('[data-ask-card-note]'), 'a needed field left empty: Allow off')
    pg.click('[data-ask-deny]')
    pg.wait_for_timeout(200)
    check(asked(pg)['approved'] == [{'card': 'k1', 'say': 'no'}], "Don't allow: a no, no answer sent")

    # ---------- a question from the model ----------
    to_card('&view=question&lang=ko')
    shot(pg, '7-question-ko', '[data-ask-card]')
    check(pg.get_attribute('[data-ask-card]', 'data-ask-kind') == 'question' and '물어봐요' in pg.inner_text('[data-ask-card]')
          and pg.inner_text('[data-ask-allow]') == '보내기' and pg.inner_text('[data-ask-deny]') == '건너뛰기', 'a question: askcat asks, Send / Skip (in Korean)')
    check(pg.is_disabled('[data-ask-allow]'), 'a needed choice not made: Send off')
    check(pg.locator('[data-ask-view-choice="style"] input[type=radio]').count() == 2 and pg.locator('[data-ask-view-choice="parts"] input[type=checkbox]').count() == 2
          and pg.locator('[data-ask-view-field="pick"] select').count() == 1 and pg.locator('[data-ask-view-field="note"] textarea').count() == 1,
          'one-of as radios, some-of as checkboxes, a pick as a select, a long field as a textarea')
    pg.click('[data-ask-option="ieee"]')
    pg.click('[data-ask-option="url"]')
    pg.fill('[data-ask-view-field="n"] input', '3')
    pg.select_option('[data-ask-view-field="pick"] select', 'lab')
    pg.click('[data-ask-allow]')
    pg.wait_for_timeout(200)
    ap = asked(pg)['approved']
    check(ap == [{'card': 'k1', 'say': 'once', 'answer': {'style': 'ieee', 'parts': ['doi', 'url'], 'n': 3, 'pick': 'lab', 'note': None}}]
          and pg.inner_text('[data-ask-said="once"]') == '보냈어요', f'Send: the answer, typed; then Sent ({ap})')

    # ---------- a view this page can't draw: its text ----------
    to_card('&view=future')
    check(pg.locator('[data-ask-view]').count() == 0 and pg.inner_text('[data-ask-card-text]') == 'Do the future thing.', "a view of a later version: the card's text, as before")

    # ---------- at the caps, on a phone ----------
    pg.set_viewport_size({'width': 360, 'height': 740})
    to_card('&view=cap&popover')
    r = pg.evaluate("(() => ({ sw: document.documentElement.scrollWidth, rows: document.querySelectorAll('[data-ask-row]').length, "
                    "items: document.querySelectorAll('[role=treeitem]').length, h: document.querySelector('[data-ask-rows]').getBoundingClientRect().height }))()")
    check(r['sw'] <= 360 and r['rows'] == 500 and r['items'] == 50 and r['h'] <= 740 * 0.4 + 1,
          f"at the caps at 360 px: no sideways scroll, rows scroll inside the card (40vh), a tree past 100 nodes starts closed below its first level ({r})")
    check(pg.text_content('[data-ask-more]') == 'and 120 more', '"and 120 more" said')
    t0 = time.monotonic()
    pg.click('[data-ask-all]')
    pg.wait_for_function("document.querySelectorAll('[data-ask-row] input:checked').length === 0")
    check(time.monotonic() - t0 < 1.5, f'unticking 500 rows: quick ({time.monotonic() - t0:.2f}s)')
    shot(pg, '4-cap-phone')

    # ---------- a tall card in a popover on a laptop (1400 x 860, Korean): the box on the screen, Allow in sight (1.12.0) ----------
    pg.set_viewport_size({'width': 1400, 'height': 860})
    for q in ('&view=cap&popover', '&view=change&popover'):
        to_card(q)
        pg.wait_for_timeout(400)
        def seen():
            return pg.evaluate("""(() => { const b = document.querySelector('[data-ask-box]').getBoundingClientRect(), a = document.querySelector('[data-ask-allow]').getBoundingClientRect();
              const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
              return { top: Math.round(b.top), bottom: Math.round(b.bottom), allow: Math.round(a.bottom), hit: !!hit && !!hit.closest('[data-ask-allow]') } })()""")
        end = seen()
        pg.evaluate("document.querySelector('[data-ask-answer]').scrollTop = 0"); pg.wait_for_timeout(150)
        top = seen()
        check(end['top'] >= 8 and end['bottom'] <= 852 and end['hit'] and top['hit'] and top['allow'] <= 852,
              f"a tall card in a popover at 1400x860 ({q}): the box on the screen, Allow in sight and pressable, the card scrolled to its end or its top ({end}, {top})")
    # (a change's mark on one line beside a long name: the name shortened, never the mark)
    to_card('&view=change')
    pg.wait_for_timeout(300)
    h = pg.evaluate("""(() => { const li = document.querySelector('[role=treeitem][data-change=added]'); li.querySelector('span.truncate').textContent = 'A very long collection name '.repeat(8);
      const m = [...li.children].at(-1), r = m.getBoundingClientRect(), lh = parseFloat(getComputedStyle(m).lineHeight);
      const mv = document.querySelector('[role=treeitem][data-change=moved]'); mv.lastElementChild.textContent = '옮김, 원래 ' + 'A long folder '.repeat(10);
      const rm = mv.lastElementChild.getBoundingClientRect(), ri = mv.getBoundingClientRect();
      return { h: r.height, lh, mh: rm.height, mr: rm.right, ir: ri.right } })()""")
    check(h['h'] <= h['lh'] + 1 and h['mh'] <= h['lh'] + 1 and h['mr'] <= h['ir'] + 1, f"a change's mark beside a long name: one line, inside its row ({h})")

    # ---------- a side panel ----------
    pg.set_viewport_size({'width': 900, 'height': 800})
    open_(pg, '&panel')
    pg.wait_for_selector(box)
    r = pg.evaluate("(() => { const b = document.querySelector('[data-ask-box]').getBoundingClientRect(), f = document.querySelector('[data-ask-field]').getBoundingClientRect(); return { h: b.height, w: b.width, fb: b.bottom - f.bottom } })()")
    check(abs(r['h'] - 560) < 1 and abs(r['w'] - 360) < 1 and r['fb'] < 20, f"panel: its parent's height and width, the field at the bottom ({r})")
    check(pg.locator('[data-ask-quick-item]').count() == 2, 'quick asks as chips')
    pg.click('[data-ask-quick-item="0"]')
    pg.wait_for_selector('[data-ask-doing]')
    s = asked(pg)['started']
    check(len(s) == 1 and s[0]['prompt'] == 'Summarize this paper.' and s[0]['context'] == [{'kind': 'file', 'node': 'n-pdf', 'label': 'paper.pdf'}],
          f"a quick ask: sent at once; prepare added the file on the chat's first ({s})")
    done(pg)
    check(asked(pg)['chats'] == ['c1'] and pg.locator('[data-ask-head] [data-ask-continue]').count() == 1 and pg.locator('[data-ask-new]').count() == 1,
          'onChat told the new chat; New chat and Continue in askcat at its top')
    pg.fill('[data-ask-field]', 'more?')
    pg.keyboard.press('Enter')
    done(pg)
    s = asked(pg)['started']
    check(s[1]['chat'] == 'c1' and s[1]['context'] == [] and pg.locator('[data-ask-turn]').count() == 1, 'asked again: the turn before kept above, the file not sent again')
    pg.click('[data-ask-new]')
    check(asked(pg)['chats'] == ['c1', ''] and pg.locator('[data-ask-turn]').count() == 0 and pg.locator('[data-ask-asked]').count() == 0, "New chat: cleared, onChat('')")
    # (go on in a chat: its earlier turns from askcat; refs made buttons)
    open_(pg, '&panel&chat=c7')
    pg.wait_for_selector('[data-ask-turn="1"]')
    check(pg.locator('[data-ask-turn]').count() == 2 and 'method' in pg.inner_text('[data-ask-turn="0"]'), "go on in a chat: its earlier turns, from askcat")
    refs = pg.eval_on_selector_all('[data-ask-turn] button[data-ref]', 'els => els.map(e => [e.dataset.ref, e.textContent])')
    check(refs == [['page:3', 'p. 3'], ['page:4', 'p. 4'], ['page:6', 'p. 6']] and pg.locator('[data-ask-asked] button').count() == 0,
          f'refs: "p. N" in the answers made buttons; in what was asked, not ({refs})')
    pg.click('[data-ask-turn="1"] button[data-ref]')
    check(asked(pg)['picked'] == ['page:6'], 'a ref pressed: pick(key)')
    pg.fill('[data-ask-field]', 'go on')
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(300)
    s = asked(pg)['started']
    check(s[0]['chat'] == 'c7' and s[0]['context'] == [], 'asked in that chat: not its first (prepare added nothing)')
    open_(pg, '&panel&chat=c7&noturns&said')
    pg.wait_for_selector('[data-ask-turn]')
    check(pg.locator('[data-ask-turn]').count() == 1 and 'Kept by the page' in pg.inner_text('[data-ask-turn]'), "askcat gives no turns: the page's own")
    open_(pg, '&panel&chat=c7&noturns')
    pg.wait_for_timeout(400)
    check(pg.locator('[data-ask-turn]').count() == 0 and pg.locator('[data-ask-error]').count() == 0 and pg.locator('[data-ask-new]').count() == 1,
          'no turns at all: shown as continued, not an error')
    for wd in (280, 480):
        pg.evaluate(f"document.getElementById('ask-panel').style.width = '{wd}px'")
        pg.wait_for_timeout(100)
        r = pg.evaluate("(() => { const b = document.querySelector('[data-ask-box]'); return { w: b.getBoundingClientRect().width, sw: b.scrollWidth, cw: b.clientWidth } })()")
        check(abs(r['w'] - wd) < 1 and r['sw'] <= r['cw'], f'panel at {wd} px: fits ({r})')
    shot(pg, '5-panel', '#ask-panel')

    # ---------- 1.12.0-dev.2: a run's step, undone and redone ----------
    pg.set_viewport_size({'width': 900, 'height': 800})
    open_(pg, '&steps')
    pg.fill('[data-ask-field]', 'tidy them')
    pg.keyboard.press('Enter')
    done(pg)
    pg.wait_for_selector('[data-ask-step]')
    check(pg.locator('[data-ask-step]').count() == 1 and pg.get_attribute('[data-ask-step]', 'data-ask-step') == 's1'
          and 'Organize 5 references' in pg.text_content('[data-ask-undo]'), "a run's step: Undo with its label; another app's step not this box's")
    pg.click('[data-ask-undo]')
    pg.wait_for_selector('[data-ask-step-state="undone"]')
    said = pg.text_content('[data-ask-step-said]')
    check(asked(pg)['undos'] == ['s1:undo'] and 'Undone' in said and '2 changed since' in said, f'Undo pressed: undone, saying what was left ({said})')
    check('Redo' in pg.text_content('[data-ask-undo]'), 'then: Redo')
    shot(pg, '8-undone', box)
    pg.click('[data-ask-undo]')
    pg.wait_for_selector('[data-ask-step-state="done"]')
    check(asked(pg)['undos'] == ['s1:undo', 's1:redo'] and 'Done again' in pg.text_content('[data-ask-step-said]'), 'Redo pressed: done again')
    open_(pg, '&steps&stepsgone&lang=ko')
    pg.fill('[data-ask-field]', '정리')
    pg.keyboard.press('Enter')
    done(pg)
    pg.wait_for_selector('[data-ask-undo]')
    check('참고문헌 5개 정리' in pg.text_content('[data-ask-undo]'), 'its label in the page\'s language')
    pg.click('[data-ask-undo]')
    pg.wait_for_selector('[data-ask-step-state="undone"]')
    check(pg.locator('[data-ask-error]').count() == 0 and '되돌렸어요' in pg.text_content('[data-ask-step-said]'), 'undone already elsewhere (409): shown undone, not an error')
    open_(pg)
    pg.fill('[data-ask-field]', 'plain')
    pg.keyboard.press('Enter')
    done(pg)
    check(pg.locator('[data-ask-steps]').count() == 0, 'a run with no steps: no Undo')

    # ---------- the mailbox: mail written with askcat, marked so ----------
    pg.set_viewport_size({'width': 900, 'height': 800})
    pg.goto(HOME.replace('?only=ask', ''))
    pg.click('#open-mail')
    pg.wait_for_selector('.mail-row[data-id="99"]')
    check(pg.inner_text('.mail-row[data-id="99"] .mail-via') == 'Sent with askcat' and pg.locator('.mail-row[data-id="1"] .mail-via').count() == 0,
          'in the mailbox: mail askcat wrote says so; the rest not')
    b.close()

print(f'\n{len(failed)} failed' if failed else '\nall passed')
sys.exit(1 if failed else 0)
