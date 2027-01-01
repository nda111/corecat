"""Apps' tools (tools.py) and asking askcat from an app's page (routes/ask.py), with sync_read and sync_put (core.py): declaring a tool,
the registry (who may use which, the arguments checked, the time limit, calls at once, long results cut, errors for the model, files
lent for one call, the log), the `/_ask` routes under every app (the provider, the context checked, approvals mid-run), and the
server's own changes to an account's synced data. Run: uv run python tests/test_tools.py"""
import asyncio, io, contextlib, os, sys, tempfile, threading, time
os.environ.setdefault('CORECAT_NO_UPDATES', '1'); os.environ.setdefault('CORECAT_NO_DIALOG', '1'); os.environ.setdefault('CORECAT_NO_TAILSCALE', '1'); os.environ.setdefault('CORECAT_NO_MDNS', '1')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from fastapi import HTTPException
from fastapi.testclient import TestClient
from corecat import App, File, Picture, Result, ToolError, config as C, tools as T
from corecat.server import create_app

failed = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: failed.append(msg)

def raises(fn, kind=Exception):
    try:
        fn()
    except kind as e:
        return e
    return None

# ---------- declaring ----------
x = App(name='xx', version='1')
ok = lambda call: 'ok'
check(raises(lambda: x.tool('Bad', 'Does.')(ok), ValueError) is not None and raises(lambda: x.tool('a', 'Does.')(ok), ValueError) is not None,
      "a tool's name: [a-z][a-z0-9_], 2 to 31")
check(raises(lambda: x.tool('two', 'One line.\nAnother.')(ok), ValueError) is not None and raises(lambda: x.tool('none', ' ')(ok), ValueError) is not None,
      'what it does: one line, not empty')
check(raises(lambda: x.tool('k', 'Does.', kind='maybe')(ok), ValueError) is not None, "kind: 'read', 'change' or 'lasting'")
check(raises(lambda: x.tool('nested', 'Does.', params={'a': {'type': 'object'}})(ok), ValueError) is not None
      and raises(lambda: x.tool('arr', 'Does.', params={'a': {'type': 'array', 'items': {'type': 'integer'}}})(ok), ValueError) is not None
      and raises(lambda: x.tool('en', 'Does.', params={'a': {'type': 'integer', 'enum': [1]}})(ok), ValueError) is not None,
      'arguments: flat (no objects), arrays of strings only, enums of strings only')
check(raises(lambda: x.tool('opt', 'Does.', params={'a': {'type': 'string'}}, optional=('b',))(ok), ValueError) is not None, 'optional names only its own arguments')
check(raises(lambda: x.tool('slow', 'Does.', limit=121)(ok), ValueError) is not None and raises(lambda: x.tool('slow', 'Does.', limit=0)(ok), ValueError) is not None,
      'its limit: more than 0, at most 120 seconds')
check(raises(lambda: x.tool('pg', 'Does.', page=True)(ok), ValueError) is not None, '`page` reserved: refused in this version')
x.tool('same', 'Does.')(ok)
check(raises(lambda: x.tool('same', 'Does.')(ok), ValueError) is not None, 'two tools of one name: refused')
check(x.tools['same'].kind == 'lasting', 'no kind said: lasting (as askcat takes one)')
check(raises(lambda: x.route.get('/_ask'), ValueError) is not None and raises(lambda: x.route.post('/_mine'), ValueError) is not None,
      "an app's own route under /_: refused (corecat's)")
check(raises(lambda: App(name='yy', version='1', provides=['coffee']), ValueError) is not None
      and raises(lambda: App(name='yy', version='1').provide('ask'), ValueError) is not None, "provides: only a service corecat knows, and provide() only what it said")

# ---------- the apps for the rest ----------
lib = App(name='lib-app', version='1', sync=True)
calls = []

@lib.tool('find', 'Find books by words of their titles.',
          params={'words': {'type': 'string', 'description': 'words'}, 'most': {'type': 'integer'}, 'shelf': {'type': 'string', 'enum': ['a', 'b']},
                  'tags': {'type': 'array', 'items': {'type': 'string'}}, 'new': {'type': 'boolean'}, 'score': {'type': 'number'}},
          optional=('most', 'shelf', 'tags', 'new', 'score'), kind='read', touches={'en': 'your library', 'ko': '서재'})
def find(call):
    calls.append(dict(call.args) | {'_lang': call.lang, '_by': call.by, '_app': call.who.app, '_uid': call.user['id']})
    copy, ops = call.core.sync_read(call.user['id'], 'lib-app')
    return {'books': [o['body']['title'] for o in ops if 'title' in o['body']], 'copy': copy['body'] if copy else None}

@lib.tool('add', 'Add a book.', params={'title': {'type': 'string'}}, kind='change', touches={'en': 'your library'},
          card=lambda user, args, lang: ('책 추가: ' if lang == 'ko' else 'Add the book: ') + args['title'])
def add(call):
    return {'seq': call.core.sync_put(call.user['id'], 'lib-app', {'title': call.args['title']}, id='add-' + call.args['title'])}

@lib.tool('wipe', 'Wipe everything.', admin=True, kind='lasting')
def wipe(call):
    return 'wiped'

@lib.tool('long', 'A long answer.', kind='read', params={'json': {'type': 'boolean'}}, optional=('json',))
def long_(call):
    return {'x': 'y' * 30_000} if call.args.get('json') else 'z' * 30_000

gate = threading.Event()

@lib.tool('wait', 'Waits.', kind='read', limit=0.5)
def wait(call):
    gate.wait(10)
    return 'late'

@lib.tool('wait_async', 'Waits, async.', kind='read', limit=0.5)
async def wait_async(call):
    await asyncio.sleep(4)
    return 'late'

@lib.tool('async_ok', 'Async and quick.', kind='read')
async def async_ok(call):
    return Result(text='quick')

@lib.tool('boom', 'Fails.', kind='read')
def boom(call):
    raise RuntimeError('secret detail: password=hunter2')

@lib.tool('gone', 'Not found.', kind='read')
def gone(call):
    raise ToolError('not-found', 'No book has that id. Use lib-app_find first.')

@lib.tool('http', 'An HTTPException.', kind='read')
def http(call):
    raise HTTPException(403, 'not yours')

@lib.tool('odd', 'Gives something odd.', kind='read')
def odd(call):
    return 42

files_seen = {}

@lib.tool('file', 'A file.', params={'node': {'type': 'string'}}, kind='read')
def file_(call):
    return Result(text='here', files=[File(call.args['node'], pages=[2])])

PNG = b'\x89PNG\r\n\x1a\n' + b'\0' * 24
JPEG = b'\xff\xd8\xff\xe0' + b'\0' * 24
WEBP = b'RIFF\0\0\0\0WEBPVP8 ' + b'\0' * 16
pictures_out = {}

@lib.tool('render', 'Renders.', params={'how': {'type': 'string'}}, kind='read')
def render(call):
    how = call.args['how']
    if how == 'one':
        return Picture(PNG, label='Page  3\nof a.pdf')
    if how == 'many':
        return Result(text='three', pictures=[Picture(PNG), Picture(bytearray(JPEG), 'image/jpeg'), Picture(WEBP, 'image/webp')])
    if how == 'five':
        return Result(pictures=[Picture(PNG)] * 5)
    if how == 'big':
        return Picture(PNG + b'\0' * (4 * 1024 * 1024))
    if how == 'lie':
        return Picture(JPEG, 'image/png')
    if how == 'gif':
        return Picture(b'GIF89a', 'image/gif')
    return Picture('not bytes')

from corecat import views as V
organized = []

def organize_card(user, args, lang):
    if args['how'] == 'badview':
        return V.Card('Do it, with a broken view.', {'v': 1, 'blocks': [{'type': 'html', 'html': '<script>'}]})
    return V.Card('Move 3 books.', V.view(V.checks('books', [('b1', 'One'), ('b2', 'Two'), ('b3', 'Three')]),
                                          V.field('shelf', 'Shelf', 'text'), summary='3 books'), marks=['b1', 'b2', 'b3', 'b2'])

@lib.tool('organize', 'Organize books.', params={'how': {'type': 'string'}}, kind='change', card=organize_card)
def organize(call):
    plan = ['b1', 'b2', 'b3']
    if call.answer:
        plan = [b for b in plan if b in call.answer.ticked('books')]
    organized.append((plan, call.answer.value('shelf') if call.answer else None))
    return f'moved {len(plan)}'

other = App(name='other', version='1')

@other.tool('peek', 'Peeks.', kind='read')
def peek(call):
    return 'peeked'

# the provider: askcat, much simplified
asker = App(name='asker', version='1', provides=['ask'])
runs = {}

class Provider:
    def __init__(self, core):
        self.core = core

    def ready(self, user):
        return {'ready': True, 'model': 'tiny'} if user['username'] != 'nomodel' else {'ready': False, 'why': 'no-model'}

    def start(self, asking):
        run = f'r{len(runs) + 1}'
        runs[run] = {'user': asking.user['id'], 'app': asking.app, 'prompt': asking.prompt, 'context': asking.context, 'keep': asking.keep,
                     'lang': asking.lang, 'chat': asking.chat, 'lent': asking.lent, 'said': None, 'can': asking.can, 'model': asking.model,
                     'bytes': [asking.lent.open(p['node']).read() for p in asking.context if p['kind'] == 'file']}
        asking.tell(run, 1)
        return {'run': run, 'chat': asking.chat or 'c1'}

    async def state(self, user, app, run, after, tafter):
        r = runs.get(run)
        if not r or r['user'] != user['id'] or r['app'] != app:
            raise HTTPException(404, 'no such run')
        return {'at': 1, 'text': 'hello'[after:], 'done': r['said'] is not None, 'card': None if r['said'] else {'id': 'k1', 'text': 'Add?'}}

    def stop(self, user, app, run):
        runs[run]['stopped'] = True

    def approve(self, user, app, run, card, say, words):
        if runs.get(run, {}).get('user') != user['id'] or runs[run]['app'] != app:
            raise HTTPException(404, 'no such run')
        runs[run]['said'] = (card, say, words)
        return True

    def picture(self, user, app, data, type):
        return {'file': f'p{len(data)}-{type}'}

    def models(self, user, app, lang='en'):
        runs['models_lang'] = lang
        if user['username'] == 'nomodel':
            raise HTTPException(501, 'none')
        return {'default': 'gone/x', 'models': [
            {'id': 'ollama/gemma4:e4b', 'name': ' Gemma 4 ', 'provider': 'This server', 'default': True},
            {'id': 'plan/fast', 'name': 'Fast', 'provider': 'A plan', 'extra': 'dropped'},
            {'id': 'plan/fast', 'name': 'Twice', 'provider': 'A plan'},
            {'id': '', 'name': 'No id'}, {'id': 'x' * 201, 'name': 'Too long'}, {'id': 'n/1', 'name': ''}, 'not a dict',
            *({'id': f'many/{i}', 'name': f'M{i}', 'provider': 'P'} for i in range(60))]}

asker.provide('ask')(Provider)

def server(apps):
    data = tempfile.mkdtemp()
    app = create_app(C.load(data), apps=apps)
    c = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))
    c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
    return app, c

app, c = server([lib, other, asker])
core = app.state.core
db = core.db
boss = db.one("select * from users where username = 'boss'")
c.post('/api/core/admin/users', json={'username': 'ann', 'password': 'annpass99'})
ann = db.one("select * from users where username = 'ann'")
ac = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50001))
ac.post('/api/core/login', json={'username': 'ann', 'password': 'annpass99'})

# ---------- the registry ----------
mine = core.tools.list(ann)
names = [s.full for s in mine]
check('lib-app_find' in names and 'other_peek' in names and 'lib-app_wipe' not in names, f"listed: the running apps' tools; an admin's not for others ({len(names)})")
check('lib-app_wipe' in [s.full for s in core.tools.list(boss)], "an admin's tool: listed for an admin")
check([s.full for s in core.tools.list(ann, apps=['other'])] == ['other_peek'], 'listed for some apps only')
f = next(s for s in mine if s.name == 'find')
check(f.schema['required'] == ['words'] and f.schema['additionalProperties'] is False and f.schema['properties']['shelf']['enum'] == ['a', 'b'],
      'its schema: JSON schema, the optional ones not required, nothing else taken')
check(f.hints == {'readOnlyHint': True, 'destructiveHint': False, 'openWorldHint': False}
      and next(s for s in mine if s.name == 'add').hints['destructiveHint'] is True, "MCP's hints, from its kind")
p = f.public('ko')
check(p['full'] == 'lib-app_find' and p['touches'] == '서재' and f.public('fr')['touches'] == 'your library', 'what it reaches: in the language asked, else English')

r = core.tools.call(ann, 'lib-app', 'find', {'words': 'cats', 'most': '3', 'tags': 'x', 'new': 'true', 'score': '1.5'}, by='asker', lang='ko')
check(calls[-1] == {'words': 'cats', 'most': 3, 'tags': ['x'], 'new': True, 'score': 1.5, '_lang': 'ko', '_by': 'asker', '_app': 'lib-app', '_uid': ann['id']},
      f'called as the account and as its own app, the arguments as it takes them (numbers as text, one string as a list) ({calls[-1]})')
check(r.data == {'books': [], 'copy': None} and r.text is None, 'a dict: its data')
r2 = core.tools.call(ann, 'lib-app', 'find', '{"words": "dogs"}')
check(calls[-1]['words'] == 'dogs', 'arguments given as JSON text: taken')
for bad, why in (({}, 'Missing: words'), ({'words': 'a', 'size': 1}, "No argument 'size'"), ({'words': 'a', 'most': 'many'}, 'most is an integer'),
                 ({'words': 'a', 'most': 1.5}, 'most is an integer'), ({'words': 'a', 'shelf': 'c'}, 'shelf is one of: a, b'),
                 ({'words': 'a', 'new': 'maybe'}, 'new is a boolean'), ({'words': ['a']}, 'words is a string'), ('[', 'not JSON'), ('{"words": "a", "score": NaN}', 'not JSON'), ('{"words": "a", "score": 1e400}', 'not JSON'), ([1], 'an object')):
    e = raises(lambda: core.tools.call(ann, 'lib-app', 'find', bad), ToolError)
    check(e is not None and e.code == 'bad-args' and why in e.message, f'bad arguments: bad-args, saying what ({why})')
check(raises(lambda: core.tools.call(ann, 'lib-app', 'nothing', {}), ToolError).code == 'no-tool'
      and raises(lambda: core.tools.call(ann, 'lib-app', 'wipe', {}), ToolError).code == 'no-tool'
      and core.tools.call(boss, 'lib-app', 'wipe', {}).text == 'wiped', "no such tool, or an admin's for another: no-tool; for an admin, it runs")

check(core.tools.card(ann, 'lib-app', 'add', {'title': 'Dune'}, 'ko') == '책 추가: Dune'
      and core.tools.card(ann, 'lib-app', 'find', {'words': 'dune', 'most': 2}) == 'lib-app_find(words: "dune", most: 2)',
      "the card: the tool's own words, in the language; else its name and arguments")

# sync_put and sync_read
told = []
core.told.append(lambda uids, kind, data: told.append((uids, kind, data)))
r = core.tools.call(ann, 'lib-app', 'add', {'title': 'Dune'})
again = core.tools.call(ann, 'lib-app', 'add', {'title': 'Dune'})
check(r.data['seq'] == 1 and again.data['seq'] == 1, 'sync_put: numbered after the rest; the same id again, made once (its number then)')
check(([ann['id']], 'head', {'app': 'lib-app', 'head': 1}) in told, "sync_put: the account's pages told the head moved on")
row = db.one("select device, body from sync_ops where user_id = ? and app = 'lib-app'", ann['id'])
check(row['device'] == 'lib-app-server' and row['body'] == '{"title":"Dune"}', f"sync_put: kept as a browser's change is, from '<app>-server' ({row['device']})")
key = ac.get('/api/core/me').json()['space']
pushed = ac.post('/api/lib-app/sync/ops', json={'device': 'd1', 'ops': [{'id': 'b1', 'body': {'title': 'Emma'}}]}, headers={'X-Corecat-Account': key}).json()
check(pushed['acked'] == [{'id': 'b1', 'seq': 2}], "a browser's change after the server's: numbered on from it")
check(core.tools.call(ann, 'lib-app', 'find', {'words': 'x'}).data['books'] == ['Dune', 'Emma'], "sync_read: the account's changes, in order")
ac.put('/api/lib-app/sync/snapshot', json={'seq': 2, 'body': {'books': ['Dune', 'Emma']}}, headers={'X-Corecat-Account': key})
copy, ops = core.sync_read(ann['id'], 'lib-app')
check(copy['seq'] == 2 and copy['body'] == {'books': ['Dune', 'Emma']} and ops == [], 'sync_read: the latest whole copy, and the changes after it only')
core.sync_put(ann['id'], 'lib-app', {'title': 'Ulysses'}, device='askcat-server')
check(raises(lambda: core.sync_put(ann['id'], 'lib-app', {'score': float('nan')}), ValueError) is not None, "sync_put: never NaN kept (a browser couldn't read it back)")
copy, ops = core.sync_read(ann['id'], 'lib-app')
check([o['body'] for o in ops] == [{'title': 'Ulysses'}] and ops[0]['seq'] == 3 and ops[0]['device'] == 'askcat-server', 'sync_read after a copy: the changes since')
check(core.sync_read(boss['id'], 'lib-app') == (None, []), "sync_read: another account's, apart")
check(raises(lambda: core.sync_put(ann['id'], 'lib-app', ['no']), ValueError) is not None, 'sync_put: a change is a dict')

# results: cut, odd, async
r = core.tools.call(ann, 'lib-app', 'long', {})
check(r.cut and len(r.text) < 24_200 and r.text.endswith("ask for less, with the tool's own arguments.]"), 'a long text: cut at 24,000 characters, saying so')
r = core.tools.call(ann, 'lib-app', 'long', {'json': True})
check(r.cut and r.data is None and r.text.startswith('{"x":"yyy'), 'long JSON: cut as text, saying so')
check(core.tools.call(ann, 'lib-app', 'async_ok', {}).text == 'quick', 'an async handler: runs')
check(asyncio.run(core.tools.acall(ann, 'lib-app', 'find', {'words': 'q'})).data['books'] == ['Ulysses'], 'acall: from the event loop')

# errors, and the log
out = io.StringIO()
with contextlib.redirect_stdout(out):
    e1 = raises(lambda: core.tools.call(ann, 'lib-app', 'boom', {}), ToolError)
    e2 = raises(lambda: core.tools.call(ann, 'lib-app', 'gone', {}), ToolError)
    e3 = raises(lambda: core.tools.call(ann, 'lib-app', 'http', {}), ToolError)
    e4 = raises(lambda: core.tools.call(ann, 'lib-app', 'odd', {}), ToolError)
    core.tools.call(ann, 'lib-app', 'find', {'words': 'very private words'}, by='asker')
log = out.getvalue()
check(e1.code == 'failed' and e1.message == 'The tool failed.' and 'hunter2' not in e1.message, "a handler's own failure: 'failed', nothing of it for the model")
check('hunter2' in log, "…and the exception in the server's log")
check(e2.code == 'not-found' and 'Use lib-app_find first' in e2.message and e3.code == 'not-allowed' and e4.code == 'failed',
      "a ToolError as it was raised; an HTTPException by its status; a result that's none of str, dict, list or Result: failed")
check('lib-app_find for account' in log and 'by asker: ok' in log and 'very private words' not in log, 'the log: the tool, the account, who called, how it went; never the arguments')

# the time limit, and calls at once
t0 = time.monotonic()
e = raises(lambda: core.tools.call(ann, 'lib-app', 'wait', {}), ToolError)
check(e.code == 'timeout' and time.monotonic() - t0 < 2, f'past its limit: timeout, at once ({time.monotonic() - t0:.2f}s)')
e = raises(lambda: asyncio.run(core.tools.acall(ann, 'lib-app', 'wait_async', {})), ToolError)
check(e.code == 'timeout', 'acall past its limit: timeout')
for _ in range(2):
    raises(lambda: core.tools.call(ann, 'lib-app', 'wait', {}), ToolError)
check(core.tools.running.get(ann['id']) == 4, f"handlers past their limit still count while they run ({core.tools.running.get(ann['id'])})")
e = raises(lambda: core.tools.call(ann, 'lib-app', 'find', {'words': 'x'}), ToolError)
check(e.code == 'busy' and core.tools.call(boss, 'lib-app', 'find', {'words': 'x'}).data is not None, "a 5th at once: busy, for that account only")
gate.set()
for _ in range(200):
    if not core.tools.running.get(ann['id']): break
    time.sleep(0.05)
check(core.tools.call(ann, 'lib-app', 'find', {'words': 'x'}).data is not None, 'once they end: calls again')

# turned off by the admin: no tools
core.plugins.turn('other', False)
core.plugins._off_at = 0
check('other_peek' not in [s.full for s in core.tools.list(ann)] and raises(lambda: core.tools.call(ann, 'other', 'peek', {}), ToolError).code == 'no-tool',
      'an app turned off by the admin: none of its tools')
core.plugins.turn('other', True)

# ---------- files, lent for one call ----------
store = core.store
n_plain = store.ingest(ann['id'], 'lib-app', b'%PDF plain', 'a.pdf', type='application/pdf')
n_locked = store.ingest(ann['id'], 'lib-app', b'sealed bytes', 'b.pdf', type='application/pdf', locked=True)
n_other = store.ingest(ann['id'], 'other', b'other app', 'c.txt', type='text/plain')
n_boss = store.ingest(boss['id'], 'lib-app', b'boss', 'd.txt', type='text/plain')
grants = db.one('select count(*) n from store_grants')['n']
with core.tools.call(ann, 'lib-app', 'file', {'node': n_plain['id']}) as r:
    check(r.files[0].name == 'a.pdf' and r.files[0].size == 10 and r.files[0].pages == [2] and r.files[0].type == 'application/pdf', 'a file in a result: its name, type and size filled in')
    check(r.open(r.files[0]).read() == b'%PDF plain', 'read through the result, while held')
    check(raises(lambda: r.open(n_other['id']), ToolError).code == 'not-allowed', "only the result's own files")
check(raises(lambda: r.open(r.files[0]), ToolError).code == 'not-allowed', 'once let go: no more read (no lasting grant)')
check(db.one('select count(*) n from store_grants')['n'] == grants, 'no grant made in the storage for it')
check(raises(lambda: core.tools.call(ann, 'lib-app', 'file', {'node': n_locked['id']}), ToolError).code == 'locked', 'a locked file: never offered (locked)')
check(raises(lambda: core.tools.call(ann, 'lib-app', 'file', {'node': n_other['id']}), ToolError).code == 'not-found'
      and raises(lambda: core.tools.call(ann, 'lib-app', 'file', {'node': n_boss['id']}), ToolError).code == 'not-found',
      "another app's file, or another account's: not found, as for that app's page")
with core.tools.call(ann, 'lib-app', 'file', {'node': n_plain['id']}) as r:
    reader = r.open(r.files[0])
    store.trash(T.Who(ann, 'lib-app'), n_plain['id'])
    check(raises(lambda: r.open(r.files[0]), ToolError).code == 'not-found', 'trashed meanwhile: not found at the next open')
store.restore(T.Who(ann, 'lib-app'), n_plain['id'])

# ---------- pictures in a result ----------
objects = db.one('select count(*) n from store_objects')['n']
out = io.StringIO()
with contextlib.redirect_stdout(out):
    r = core.tools.call(ann, 'lib-app', 'render', {'how': 'one'})
check(r.text is None and len(r.pictures) == 1 and r.pictures[0].data == PNG and r.pictures[0].label == 'Page 3 of a.pdf',
      'a Picture alone: a result of one picture (its label on one line)')
check(r.public() == {'pictures': [{'type': 'image/png', 'label': 'Page 3 of a.pdf', 'size': len(PNG)}]} and r.for_model() == '',
      'public: its type, label and size, never the bytes')
check(__import__('base64').b64decode(r.pictures[0].base64()) == PNG, 'base64: for the model as image input')
check(f'pictures of {len(PNG)} bytes' in out.getvalue(), f"the log: how big the pictures were ({out.getvalue().strip()[-60:]})")
r = core.tools.call(ann, 'lib-app', 'render', {'how': 'many'})
check(r.text == 'three' and [p.type for p in r.pictures] == ['image/png', 'image/jpeg', 'image/webp'] and isinstance(r.pictures[1].data, bytes),
      'text with pictures: PNG, JPEG and WebP')
check(raises(lambda: core.tools.call(ann, 'lib-app', 'render', {'how': 'five'}), ToolError).code == 'too-big', 'five pictures: too many (4 at most)')
check(raises(lambda: core.tools.call(ann, 'lib-app', 'render', {'how': 'big'}), ToolError).code == 'too-big', 'past 4 MB: too big, said to the model')
with contextlib.redirect_stdout(io.StringIO()):
    check(all(raises(lambda h=h: core.tools.call(ann, 'lib-app', 'render', {'how': h}), ToolError).code == 'failed' for h in ('lie', 'gif', 'str')),
          "bytes not of the type said, a GIF, or no bytes: the tool's fault (failed)")
check(db.one('select count(*) n from store_objects')['n'] == objects, 'no picture written to the storage')

# ---------- asking from an app's page ----------
key_b = c.get('/api/core/me').json()['space']
check(ac.get('/api/lib-app/_ask').json() == {'ready': True, 'model': 'tiny'} and ac.get('/api/other/_ask').status_code == 200,
      "/_ask under every app: the provider's answer")
anon = TestClient(app, client=('127.0.0.1', 50009))
check(anon.get('/api/lib-app/_ask').status_code == 401, 'signed out: 401')
s = ac.post('/api/lib-app/_ask', json={'prompt': ' What is this? ', 'lang': 'ko', 'keep': False, 'context': [
    {'kind': 'text', 'text': 'A selection', 'label': 'Selection', 'source': {'title': 'Doc', 'url': 'https://x.org'}},
    {'kind': 'file', 'node': n_plain['id'], 'pages': [1, 2], 'label': 'Page 1'},
    {'kind': 'tabs', 'tabs': [{'title': 'T', 'url': 'https://t.org'}]}]})
check(s.status_code == 200 and s.json() == {'run': 'r1', 'chat': 'c1'}, f'a question started: the run and the chat ({s.status_code} {s.text[:100]})')
r1 = runs['r1']
check(r1['app'] == 'lib-app' and r1['user'] == ann['id'] and r1['prompt'] == 'What is this?' and r1['keep'] is False and r1['lang'] == 'ko',
      'the provider told who asked, from which app (its path), and what')
fp = r1['context'][1]
check(fp == {'kind': 'file', 'label': 'Page 1', 'node': n_plain['id'], 'name': 'a.pdf', 'type': 'application/pdf', 'size': 10, 'pages': [1, 2]},
      f"a file part: checked, with its name, type and size ({fp})")
check(r1['bytes'] == [b'%PDF plain'] and r1['lent'].open_now, "its bytes read through what's lent, as the asking app reads it")
check(([ann['id']], 'ask', {'app': 'lib-app', 'run': 'r1', 'at': 1}) in told, "asking.tell: the asking app's pages told (live 'ask')")
check(r1['can'] == (), "a page saying nothing of what it draws: words and plain cards only (can: ())")
before = set(runs)
ac.post('/api/lib-app/_ask', json={'prompt': 'q', 'can': ['question', 'hologram', 'view', 'question']})
made = [runs[k] for k in set(runs) - before]
check(len(made) == 1 and made[0]['can'] == ('view', 'question'), f"can: what the page draws, of those known, once each, a later one passed over ({made and made[0]['can']})")
check(all(ac.post('/api/lib-app/_ask', json={'prompt': 'q', 'can': bad}).status_code == 400 for bad in ('question', [1], ['x'] * 21)), 'can: a list of words, or 400')

# (1.13.0: the command window's model picker. The list: well formed only, once each, 50 at most; the default one of them)
ms = ac.get('/api/lib-app/_ask/models')
mj = ms.json()
check(ms.status_code == 200 and len(mj['models']) == 50 and mj['models'][0] == {'id': 'ollama/gemma4:e4b', 'name': 'Gemma 4', 'provider': 'This server', 'default': True, 'external': False, 'group': 'server'}
      and mj['models'][1] == {'id': 'plan/fast', 'name': 'Fast', 'provider': 'A plan', 'default': False, 'external': False, 'group': 'server'} and mj['default'] == 'ollama/gemma4:e4b'
      and sum(m['default'] for m in mj['models']) == 1, f"_ask/models: well formed, once each, 50 at most; a default not listed: the one marked ({str(mj)[:160]})")
check(anon.get('/api/lib-app/_ask/models').status_code == 401, '_ask/models signed out: 401')
ac.get('/api/lib-app/_ask/models?lang=ko')
check(runs.pop('models_lang', None) == 'ko', "_ask/models?lang=: the page's language to a provider that takes it")
before = set(runs)
ac.post('/api/lib-app/_ask', json={'prompt': 'q', 'model': 'plan/fast'})
ac.post('/api/lib-app/_ask', json={'prompt': 'q'})
made = sorted((runs[k] for k in set(runs) - before), key=lambda r: r['prompt'])
check(sorted(str(r['model']) for r in made) == ['None', 'plan/fast'], f"model: the person's choice to the provider as asking.model, None when not said ({[r['model'] for r in made]})")
check(all(ac.post('/api/lib-app/_ask', json={'prompt': 'q', 'model': bad}).status_code == 400 for bad in ('', 'x' * 201, 3, ['a'])), 'model: an id, or 400')
had = Provider.models
del Provider.models
check(ac.get('/api/lib-app/_ask/models').json() == {'models': [], 'default': None}, 'a provider without models(): none (the window shows no chip)')
Provider.models = had
before = set(runs)
sc = ac.post('/api/lib-app/_ask', json={'prompt': 'q', 'context': [
    {'kind': 'scope', 'of': 'picked', 'label': '3 references', 'items': [{'id': 'r1', 'label': 'A'}, {'id': 'r2', 'label': 'B'}], 'more': 1, 'ref': 'Library / Picked'},
    {'kind': 'text', 'text': 'note', 'ref': 'My files/Papers/a.pdf (id 3f2c)'}]})
made = [runs[k] for k in set(runs) - before]
check(sc.status_code == 200 and made and made[0]['context'] == [
    {'kind': 'scope', 'label': '3 references', 'ref': 'Library / Picked', 'of': 'picked', 'items': [{'id': 'r1', 'label': 'A'}, {'id': 'r2', 'label': 'B'}], 'more': 1},
    {'kind': 'text', 'ref': 'My files/Papers/a.pdf (id 3f2c)', 'text': 'note'}],
      f"a scope part (1.13.0): what's looked at, by reference, given on as it is; a part's ref too ({made and made[0]['context']})")
for bad in ({'kind': 'scope', 'of': 'all'}, {'kind': 'scope', 'of': 'app', 'items': [{'id': 'x'}] * 51}, {'kind': 'scope', 'of': 'app', 'items': 'x'},
            {'kind': 'scope', 'of': 'app', 'more': -1}, {'kind': 'text', 'text': 'x', 'ref': 'r' * 301}):
    check(ac.post('/api/lib-app/_ask', json={'prompt': 'q', 'context': [bad]}).status_code in (400, 413), f'a scope or ref refused: {str(bad)[:60]}')
for ctx, code in (([{'kind': 'file', 'node': n_other['id']}], 404), ([{'kind': 'file', 'node': n_locked['id']}], 423),
                  ([{'kind': 'file', 'node': n_boss['id']}], 404), ([{'kind': 'text', 'text': 'x'}] * 9, 413),
                  ([{'kind': 'text', 'text': 'x' * 60_000}, {'kind': 'text', 'text': 'x' * 60_000}], 413),
                  ([{'kind': 'picture', 'file': 'p'}] * 5, 413), ([{'kind': 'video'}], 400),
                  ([{'kind': 'text', 'text': 'x', 'source': {'url': 'javascript:alert(1)'}}], 400), ('nope', 400)):
    st = ac.post('/api/lib-app/_ask', json={'prompt': 'q', 'context': ctx}).status_code
    check(st == code, f'context refused: {code} ({str(ctx)[:60]}… → {st})')
check(ac.post('/api/other/_ask', json={'prompt': 'q', 'context': [{'kind': 'file', 'node': n_plain['id']}]}).status_code == 404,
      "a file only as the asking app may read it: another app's page can't name lib-app's file")
check(ac.post('/api/lib-app/_ask', json={'prompt': '  '}).status_code == 400 and ac.post('/api/lib-app/_ask', json={'prompt': 'x' * 20_001}).status_code == 413,
      'a prompt: something, at most 20,000 characters')
check(ac.post('/api/lib-app/_ask', json={'prompt': 'q', 'keep': 'yes'}).status_code == 400, 'keep: true or false')

st = ac.get('/api/lib-app/_ask/r1?after=2').json()
check(st == {'at': 1, 'text': 'llo', 'done': False, 'card': {'id': 'k1', 'text': 'Add?'}}, f"the run read by offset, a card it's waiting on ({st})")
check(ac.get('/api/other/_ask/r1').status_code == 404 and c.get('/api/lib-app/_ask/r1').status_code == 404, "another app's page, or another account: not its run")
check(ac.post('/api/lib-app/_ask/r1/approve', json={'card': 'k1', 'say': 'chat'}).status_code == 400, "'allow for this chat': not from a page's box (each change asked)")
check(ac.post('/api/lib-app/_ask/r1/approve', json={'card': 'k1', 'say': 'once', 'words': 'go on'}).json() == {'ok': True}
      and runs['r1']['said'] == ('k1', 'once', 'go on') and ac.get('/api/lib-app/_ask/r1').json()['done'], 'an approval mid-run: passed on, the run goes on')
check(c.post('/api/lib-app/_ask/r1/approve', json={'card': 'k1', 'say': 'no'}).status_code == 404, "another account can't answer its card")
check(ac.post('/api/lib-app/_ask/r1/stop').json() == {'ok': True} and runs['r1'].get('stopped'), 'stopped')
pic = ac.put('/api/lib-app/_ask/files', content=b'\x89PNG....', headers={'Content-Type': 'image/png'})
check(pic.json() == {'file': 'p8-image/png'}, f'a picture for the context: to the provider ({pic.text[:80]})')
check(ac.put('/api/lib-app/_ask/files', content=b'GIF89a', headers={'Content-Type': 'image/gif'}).status_code == 415
      and ac.put('/api/lib-app/_ask/files', content=b'x' * (10 * 1024 * 1024 + 1), headers={'Content-Type': 'image/png'}).status_code == 413,
      'a picture: PNG, JPEG or WebP only, 10 MB at most')
check(ac.post('/api/lib-app/_ask', json={'prompt': 'q', 'context': [{'kind': 'text', 'text': 'x' * 90_000}]}).status_code == 200,
      "a question's body past the API's usual 64 KB: taken (to 1 MB)")

# askcat turned off, or none
core.plugins.turn('asker', False)
core.plugins._off_at = 0
check(ac.get('/api/lib-app/_ask').json() == {'ready': False, 'why': 'off'} and ac.post('/api/lib-app/_ask', json={'prompt': 'q'}).status_code == 503,
      "askcat turned off by the admin: not ready ('off'), nothing asked")
core.plugins.turn('asker', True)
app2, c2 = server([lib])
check(c2.get('/api/lib-app/_ask').json() == {'ready': False, 'why': 'none'} and c2.post('/api/lib-app/_ask', json={'prompt': 'q'}).status_code == 503,
      "no askcat on the server: not ready ('none')")
info = {a['name']: a for a in c.get('/api/core/admin/info').json()['apps']}
check(info['asker']['provides'] == [{'service': 'ask', 'used': True}] and 'find' in info['lib-app']['tools'], 'the admin page: who provides ask, and each app\'s tools')

# the server's own address, for a tool's whole links
@other.tool('link', 'Links.', kind='read')
def link(call):
    return call.core.server_url() + '/x'

app3 = create_app(C.load(tempfile.mkdtemp(), public_url='https://cats.example.org/'), apps=[other])
check(app3.state.core.server_url() == 'https://cats.example.org', 'core.server_url: public_url, said first')
u3 = app3.state.core.db
TestClient(app3, client=('127.0.0.1', 50000)).post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
with contextlib.redirect_stdout(io.StringIO()):
    check(app3.state.core.tools.call(u3.one("select * from users where username = 'boss'"), 'other', 'link').text == 'https://cats.example.org/x',
          "a tool makes a whole link with it (call.core.server_url())")
check(isinstance(core.server_url(), str), 'no public_url: its tailnet address, or none')

# ---------- cards with views (1.12.0) ----------
cv = core.tools.card_view(ann, 'lib-app', 'organize', {'how': 'ok'})
check(cv['text'] == 'Move 3 books.' and cv['view']['summary'] == '3 books' and core.tools.card(ann, 'lib-app', 'organize', {'how': 'ok'}) == 'Move 3 books.',
      "card_view: the text and the view; card(): still the text")
check(cv['marks'] == ['b1', 'b2', 'b3'], f"card_view: the card's marks (1.13.0), the ids of what it would change, once each ({cv['marks']})")
check(all(raises(lambda: V.Card('x', marks=bad), V.ViewError) is not None for bad in ('b1', [1], [''], ['x' * 201], ['m'] * 1001)), 'marks: ids, so many at most, or refused')
check(core.tools.card_view(ann, 'lib-app', 'add', {'title': 'Dune'}) == {'text': 'Add the book: Dune', 'view': None, 'marks': [], 'light': False}, 'a card of words only: no view, no marks')
with contextlib.redirect_stdout(io.StringIO()) as out:
    bad = core.tools.card_view(ann, 'lib-app', 'organize', {'how': 'badview'})
check(bad == {'text': 'Do it, with a broken view.', 'view': None, 'marks': [], 'light': False} and 'not one' in out.getvalue(), "a tool's view that isn't one: logged, left out, its text kept")
with contextlib.redirect_stdout(io.StringIO()):
    r = core.tools.call(ann, 'lib-app', 'organize', {'how': 'ok'}, view=cv['view'], answer={'books': ['b3', 'b1'], 'shelf': 'Top'})
    check(r.text == 'moved 2' and organized[-1] == (['b1', 'b3'], 'Top'), f'call.answer: the handler narrows its plan to the rows still ticked ({organized[-1]})')
    r = core.tools.call(ann, 'lib-app', 'organize', {'how': 'ok'})
    check(r.text == 'moved 3' and organized[-1] == (['b1', 'b2', 'b3'], None), 'no view shown (MCP, the terminal): call.answer None, done as the arguments say')
    n = len(organized)
    for kw, code, why in (({'view': cv['view'], 'answer': {'books': ['b9']}}, 'bad-answer', 'an id that was never shown'),
                          ({'view': cv['view'], 'answer': {'books': [], 'x': 1}}, 'bad-answer', 'a block not in the view'),
                          ({'answer': {'books': ['b1']}}, 'bad-answer', 'an answer with no view'),
                          ({'view': {'v': 9}, 'answer': {}}, 'bad-answer', 'a view that is not one'),
                          ({'view': cv['view'], 'answer': {'books': []}}, 'declined', 'nothing ticked: a no')):
        e = raises(lambda: core.tools.call(ann, 'lib-app', 'organize', {'how': 'ok'}, **kw), ToolError)
        check(e is not None and e.code == code, f'refused ({code}): {why}')
    check(len(organized) == n, 'none of those ran the handler')
    cutv = V.view(V.checks('books', [(f'b{i}', 'x') for i in range(1, 600)]))
    e = raises(lambda: core.tools.call(ann, 'lib-app', 'organize', {'how': 'ok'}, view=cutv, answer={'books': ['b1', 'b550']}), ToolError)
    check(e is not None and e.code == 'bad-answer', "a row past the cap ('and 99 more'): not shown, so not answerable")
    e = raises(lambda: asyncio.run(core.tools.acall(ann, 'lib-app', 'organize', {'how': 'ok'}, view=cv['view'], answer={'books': ['b2']})), ToolError)
    check(e is None and organized[-1] == (['b2'], None), 'acall: the same')

prov = core.plugins.service('ask')[1]
r1 = ac.post('/api/lib-app/_ask', json={'prompt': 'q'}).json()['run']
check(ac.post(f'/api/lib-app/_ask/{r1}/approve', json={'card': 'k1', 'say': 'once', 'answer': {'books': ['b1']}}).status_code == 501,
      "an answer, to an askcat whose approve takes none: refused (501), never passed on as a plain yes")
got = {}
def approve2(user, app, run, card, say, words, answer=None):
    got.update(card=card, say=say, answer=answer)
    return {'settled': True}
prov.approve = approve2
check(ac.post(f'/api/lib-app/_ask/{r1}/approve', json={'card': 'k1', 'say': 'once', 'answer': {'books': ['b1']}, 'view': {'v': 1}}).json() == {'settled': True}
      and got == {'card': 'k1', 'say': 'once', 'answer': {'books': ['b1']}}, "an answer passed on to askcat; a view from the page never is")
check(ac.post(f'/api/lib-app/_ask/{r1}/approve', json={'card': 'k1', 'say': 'once'}).status_code == 200 and got['answer'] is None, 'no answer: as before')
check(ac.post(f'/api/lib-app/_ask/{r1}/approve', json={'card': 'k1', 'say': 'once', 'answer': ['b1']}).status_code == 400
      and ac.post(f'/api/lib-app/_ask/{r1}/approve', json={'card': 'k1', 'say': 'once', 'answer': {'t': 'x' * 70_000}}).status_code == 413,
      'an answer: an object, 64 KB at most')
check(ac.get('/api/lib-app/_ask/chats/c1').status_code == 404, "earlier turns: 404 while askcat gives none (AskBox falls back to `said`)")
async def turns(user, app, chat):
    if chat != 'c1' or app != 'lib-app' or user['id'] != ann['id']:
        raise HTTPException(404, 'no such chat')
    return [{'asked': f'q{i}', 'answer': f'a{i}', 'at': i} for i in range(60)]
prov.turns = turns
t = ac.get('/api/lib-app/_ask/chats/c1').json()
check(len(t) == 50 and t[0]['asked'] == 'q10', 'earlier turns: from askcat, the last 50')
check(ac.get('/api/other/_ask/chats/c1').status_code == 404 and c.get('/api/lib-app/_ask/chats/c1').status_code == 404,
      "another app's page, or another account: not its chat")
check(ac.post('/api/lib-app/_ask/keep', json={'chat': 'c1'}).status_code == 404, "keep (1.13.0): 404 while askcat can't")
def keep(user, app, chat):
    if chat != 'c1' or app != 'lib-app' or user['id'] != ann['id']:
        raise HTTPException(404, 'no such chat')
    return {'chat': 'kept1'}
prov.keep = keep
check(ac.post('/api/lib-app/_ask/keep', json={'chat': 'c1'}).json() == {'chat': 'kept1'}, "keep: a chat not kept, kept after all, askcat's id for it")
check(ac.post('/api/other/_ask/keep', json={'chat': 'c1'}).status_code == 404 and ac.post('/api/lib-app/_ask/keep', json={'chat': 5}).status_code == 400,
      "keep: another app's page, 404; no chat id, 400")

print(f'\n{len(failed)} failed' if failed else '\nall passed')
sys.exit(1 if failed else 0)
