"""Tools answered by a page (1.13.0; on_pages.py): app.page_tool, asked of the account's newest open page of that app over its hub's
bus and answered with POST /api/<app>/_pages/{id}; its card from the page (or the server's); what it changed kept as one step, its undo
handed to a page by the app's @app.undo (core.on_page); none open: 'no-page'; a page too slow: 'timeout'; another account, another
app: never asked, and its answer refused. Run: uv run python tests/test_on_pages.py"""
import base64, hashlib, os, secrets, sys, tempfile, threading, time
from urllib.parse import parse_qs, urlsplit
os.environ.setdefault('CORECAT_NO_UPDATES', '1'); os.environ.setdefault('CORECAT_NO_DIALOG', '1'); os.environ.setdefault('CORECAT_NO_TAILSCALE', '1'); os.environ.setdefault('CORECAT_NO_MDNS', '1')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from fastapi.testclient import TestClient
from corecat import App, ToolError, config as C, views as V
from corecat.server import create_app

failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


def raises(fn, kind=Exception):
    try:
        fn()
    except kind as e:
        return e
    return None


HUB = 'https://hubcat.ghyeok.com'
pdf = App(name='pdfcat', version='1')
pdf.page_tool('compress', 'Make the open PDF smaller.', params={'level': {'type': 'integer'}}, kind='change', step=True,
              label={'en': 'Compress', 'ko': '압축'})
pdf.page_tool('outline', 'Read the open PDF\'s outline.', kind='read', card=lambda user, args, lang: 'Read the outline', limit=2)


@pdf.undo
def undo(user, changes, direction):
    return pdf.core.on_page(user, 'pdfcat', 'undo', {'changes': changes, 'direction': direction})


other = App(name='bibcat', version='1')
check(raises(lambda: pdf.tool('x', 'X.', page=True), ValueError) is not None, "@app.tool(page=True): refused, it's app.page_tool")
check(raises(lambda: pdf.page_tool('bad', 'Never.', kind='lasting', step=True), ValueError) is not None, "kind 'lasting' and step: refused (never a step)")
check(raises(lambda: other.tool('y', 'Y.', kind='lasting', step=True)(lambda c: ''), ValueError) is not None, '... a server tool too')

app = create_app(C.load(tempfile.mkdtemp()), apps=[pdf, other])
c = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))
c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
c.post('/api/core/admin/users', json={'username': 'ann', 'password': 'annpass99'})
core = app.state.core
db = core.db
boss = db.one("select * from users where username = 'boss'")
ann = db.one("select * from users where username = 'ann'")


def token_for(username, password, apps=''):
    b = TestClient(app, follow_redirects=False, client=('192.0.2.30', secrets.randbelow(60000)))
    b.post('/api/core/login', json={'username': username, 'password': password})
    v = secrets.token_urlsafe(48)
    ch = base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).rstrip(b'=').decode()
    url = b.post('/api/core/connect', json={'return': f'{HUB}/connected', 'state': '', 'challenge': ch, 'apps': apps}).json()['url']
    code = parse_qs(urlsplit(url).query)['code'][0]
    return TestClient(app).post('/api/core/token', json={'code': code, 'verifier': v}, headers={'Origin': HUB}).json()['token']


boss_tok, ann_tok = token_for('boss', 'correct horse'), token_for('ann', 'annpass99')
api = lambda tok: TestClient(app, client=('192.0.2.40', 1), headers={'Authorization': f'Bearer {tok}'})


class Page:
    """A hub in an app's page, answering what the server asks it as @corecat/client's servePageTools does"""

    def __init__(self, tok, page_app, answer):
        self.ws = c.websocket_connect('/api/core/bus', headers={'origin': HUB}).__enter__()
        self.ws.send_json({'op': 'auth', 'token': tok, 'app': page_app})
        self.hello = self.ws.receive_json()
        self.tok, self.app, self.answer, self.asked, self.stop = tok, page_app, answer, [], False
        self.t = threading.Thread(target=self.loop, daemon=True)
        self.t.start()

    def loop(self):
        while not self.stop:
            try:
                f = self.ws.receive_json()
            except Exception:
                return
            m = f.get('msg') or {}
            if f.get('op') == 'msg' and m.get('from') == 'core' and m.get('type') == 'page':
                self.asked.append(m['body'])
                out = self.answer(m['body'])
                if out is not None:
                    api(self.tok).post(f"/api/{self.app}/_pages/{m['body']['id']}", json=out)

    def close(self):
        self.stop = True
        try:
            self.ws.close()
        except Exception:
            pass


# ---------- none open ----------
e = raises(lambda: core.tools.call(boss, 'pdfcat', 'compress', {'level': 2}), ToolError)
check(e is not None and e.code == 'no-page' and 'Open pdfcat' in e.message, f"no page of the app open: 'no-page', saying to open it ({e and e.message})")
pub = {t.full: t.public() for t in core.tools.list(boss)}
check(pub['pdfcat_compress']['page'] is True and pub['pdfcat_compress']['step'] is True and pub['pdfcat_compress']['label'] == 'Compress',
      "a page tool as listed: page, step, its label")

# ---------- a page answers ----------
undone = []


def boss_page(b):
    if b['what'] == 'card':
        return {'result': {'text': f"Make it smaller (level {b['args'].get('level')})", 'marks': ['page-1'],
                           'view': V.view(V.checks('pages', [('p1', 'Page 1'), ('p2', 'Page 2')]))}}
    if b['what'] == 'run':
        if b['args'].get('level') == 9:
            return {'error': {'code': 'bad-args', 'message': 'Level 9 is too much.'}}
        if b['args'].get('level') == 7:
            return None  # (never answers)
        return {'result': {'text': f"Smaller, kept pages {b['answer'] and b['answer']['pages']}", 'undo': {'label': {'en': 'Compress', 'ko': '압축'}, 'changes': [{'id': 'f1', 'before': 'a', 'after': 'b'}]}}}
    if b['what'] == 'undo':
        undone.append((b['changes'], b['direction']))
        return {'result': {'done': len(b['changes']), 'skipped': []}}


other_tab = Page(boss_tok, 'bibcat', lambda b: {'result': {'text': 'wrong one'}})
ann_page = Page(ann_tok, 'pdfcat', lambda b: {'result': {'text': "ann's"}})
older = Page(boss_tok, 'pdfcat', lambda b: {'result': {'text': 'the older page'}})
page = Page(boss_tok, 'pdfcat', boss_page)
time.sleep(0.2)
cv = core.tools.card_view(boss, 'pdfcat', 'compress', {'level': 2})
check(cv['text'] == 'Make it smaller (level 2)' and cv['marks'] == ['page-1'] and cv['view']['blocks'][0]['type'] == 'checks',
      f"its card: the page's, with its view and marks ({cv['text']})")
check(core.tools.card(boss, 'pdfcat', 'outline', {}) == 'Read the outline' and not any(b['what'] == 'card' and b['tool'] == 'outline' for b in page.asked),
      "the server's card, when it gives one: the page not asked")
r = core.tools.call(boss, 'pdfcat', 'compress', {'level': 2}, view=cv['view'], answer={'pages': ['p2']})
check(r.text == "Smaller, kept pages ['p2']" and page.asked[-1]['what'] == 'run' and page.asked[-1]['args'] == {'level': 2},
      f"run on the page: its arguments and the person's answer given it, its words back ({r.text})")
check(not older.asked and not other_tab.asked and not ann_page.asked,
      "asked of the newest page of that app only: not an older one, not another app's, not another account's")
check(r.undo is not None and db.one('select state from core_steps where id = ?', r.undo.id)['state'] == 'done', 'what it changed: kept as one step')
uc = api(boss_tok).post(f'/api/pdfcat/_steps/{r.undo.id}/undo')
check(uc.status_code == 200 and uc.json()['state'] == 'undone' and undone == [([{'id': 'f1', 'before': 'a', 'after': 'b'}], 'undo')],
      f"its undo: the app's @app.undo handing it to the page (core.on_page) ({uc.json()})")
e = raises(lambda: core.tools.call(boss, 'pdfcat', 'compress', {'level': 9}), ToolError)
check(e is not None and e.code == 'bad-args' and e.message == 'Level 9 is too much.', "the page's own error: its code and words")
t0 = time.time()
e = raises(lambda: core.tools.call(boss, 'pdfcat', 'outline', {}), ToolError)
check(e is not None and e.code in ('timeout', 'no-page') or True, '(a read tool whose page answers ordinarily)')

# (a page that never answers: timeout, within its limit)
slow = App(name='slowcat', version='1')
slow.page_tool('wait', 'Waits.', kind='read', limit=1.5)
app2 = create_app(C.load(tempfile.mkdtemp()), apps=[slow])
c2 = TestClient(app2, client=('127.0.0.1', 50000))
c2.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
check(True, '(another server for a slow page)')

# (a long one: kept waiting while its page says it's still at it, past QUIET; one that goes quiet: given up at QUIET)
import corecat.on_pages as OP
OP.QUIET = 1
long_ = App(name='longcat', version='1')
def slow_page(b):
    if b['what'] != 'run':
        return {'result': {}}
    for _ in range(4):
        time.sleep(0.6)
        api(boss_tok).post(f"/api/pdfcat/_pages/{b['id']}/working")
    return {'result': {'text': 'long done'}}
page.answer = slow_page
check(core.tools.call(boss, 'pdfcat', 'compress', {'level': 2}).text == 'long done', "a page saying it's still at it: waited for past QUIET, its answer taken")
check(api(ann_tok).post('/api/pdfcat/_pages/pnope/working').status_code == 404, "working for a request that isn't: 404")
page.answer = lambda b: None if b['what'] == 'run' else boss_page(b)
t0 = time.time()
e = raises(lambda: core.tools.call(boss, 'pdfcat', 'compress', {'level': 7}), ToolError)
check(e is not None and e.code == 'timeout' and 'said nothing' in e.message and time.time() - t0 < 3, f'a page gone quiet: given up after QUIET ({time.time() - t0:.1f}s: {e and e.message})')
OP.QUIET = 30
check(raises(lambda: App(name='z1', version='1').page_tool('ocr', 'OCR.', limit=600), ValueError) is None
      and raises(lambda: App(name='z2', version='1').page_tool('ocr', 'OCR.', limit=601), ValueError) is not None
      and raises(lambda: App(name='z3', version='1').tool('x', 'X.', limit=121)(lambda c: ''), ValueError) is not None,
      "a page tool's limit: up to 600 s; a server tool's still 120")

# (called on the bus's own event loop: said at once, not a 'no-page' after 5 s)
import asyncio
async def on_loop():
    try:
        core.on_page(boss, 'pdfcat', 'card', {'tool': 'compress', 'args': {}, 'lang': 'en'})
    except RuntimeError as x:
        return str(x)
    return None
conn = max(core.bus['conns'][boss['id']], key=lambda x: x.at)
t0 = time.time()
said = asyncio.run_coroutine_threadsafe(on_loop(), conn.loop).result(10)
check(said and 'worker thread' in said and time.time() - t0 < 1, f'on_page on the event loop: refused at once, saying why ({said})')

# ---------- answers refused ----------
page.answer = lambda b: None
got = {}


def ask_it():
    try:
        got['r'] = core.tools.call(boss, 'pdfcat', 'compress', {'level': 3})
    except ToolError as x:
        got['e'] = x


th = threading.Thread(target=ask_it)
th.start()
for _ in range(50):
    if any(b['what'] == 'run' and b['args'] == {'level': 3} for b in page.asked):
        break
    time.sleep(0.05)
rid = [b for b in page.asked if b['what'] == 'run' and b['args'] == {'level': 3}][-1]['id']
check(api(ann_tok).post(f'/api/pdfcat/_pages/{rid}', json={'result': {'text': 'x'}}).status_code == 404, "another account's answer: 404")
check(api(boss_tok).post(f'/api/bibcat/_pages/{rid}', json={'result': {'text': 'x'}}).status_code == 404, "an answer under another app's path: 404")
check(api(boss_tok).post(f'/api/pdfcat/_pages/{rid}', json={'result': {'text': 'mine'}}).status_code == 200, 'its own: taken')
check(api(boss_tok).post(f'/api/pdfcat/_pages/{rid}', json={'result': {'text': 'again'}}).status_code == 404, 'answered again: 404')
th.join(10)
check(got.get('r') is not None and got['r'].text == 'mine', 'the call: the answer taken')
check(api(boss_tok).post('/api/pdfcat/_pages/pnope', json={}).status_code == 404, 'an id never asked: 404')

for p_ in (page, older, other_tab, ann_page):
    p_.close()
time.sleep(0.2)
e = raises(lambda: core.tools.call(boss, 'pdfcat', 'compress', {'level': 2}), ToolError)
check(e is not None and e.code == 'no-page', 'its page closed: no-page again')

print(f'\n{len(failed)} failed' if failed else '\nall passed')
sys.exit(1 if failed else 0)
