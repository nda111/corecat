"""One step (steps.py) and Agent Skills in an app's plugin (skills.py): a tool's changes recorded as one step, saved as its `with`
ends, undone and redone once each through /api/<app>/_steps and the app's <app>_undo tool, the bus told, kept 7 days; and skills read
from the app's package, checked, listed for an account and their files given. Run: uv run python tests/test_steps.py"""
import io, contextlib, json, os, sys, tempfile, threading, time
os.environ.setdefault('CORECAT_NO_UPDATES', '1'); os.environ.setdefault('CORECAT_NO_DIALOG', '1'); os.environ.setdefault('CORECAT_NO_TAILSCALE', '1'); os.environ.setdefault('CORECAT_NO_MDNS', '1')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from pathlib import Path
from fastapi.testclient import TestClient
from corecat import App, Result, ToolError, config as C, skills as SK, steps as ST
from corecat.tools import Spec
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

# ---------- skills on disk ----------
root = Path(tempfile.mkdtemp()) / 'skills'
def skill(name, md=None, more=None):
    d = root / name
    d.mkdir(parents=True)
    (d / 'SKILL.md').write_text(md if md is not None else f'---\nname: {name}\ndescription: Check citations.\n  On two lines.\n---\n\n# How\nDo it.\n')
    for p, data in (more or {}).items():
        (d / p).parent.mkdir(parents=True, exist_ok=True)
        (d / p).write_bytes(data if isinstance(data, bytes) else data.encode())
skill('cite-check', more={'references/styles.md': '# Styles\n', 'references/deep/apa.md': 'APA'})
skill('runs-code', more={'scripts/run.py': 'print(1)'})
skill('has-asset', more={'assets/logo.png': b'\x89PNG\0\0'})
skill('bad-name', md='---\nname: other\ndescription: x\n---\nbody')
skill('no-what', md='---\nname: no-what\n---\nbody')
skill('no-front', md='# just text')
skill('binary-ref', more={'references/x.md': b'a\0b'})
skill('too-big', md='---\nname: too-big\ndescription: big\n---\n' + 'x' * (SK.SKILL_MOST + 1))
skill('all-too-big', more={f'references/{i}.md': 'y' * (600 * 1024) for i in range(4)})
skill('quoted', md='---\nname: "quoted"\ndescription: \'Said: with a colon\'\nlicense: MIT\n---\nBody here')
skill('with-meta', md='---\nname: with-meta\ndescription: >\n  Folded\n  over lines.\nallowed-tools: Read Grep "bibcat_*"\ncompatibility: >\n  Needs bibcat\n  1.2 or later.\nlicense: Apache-2.0\nmetadata:\n  author: someone\n  version: "1.0"\nnotes: |\n  kept\n  as lines\n---\nB')
skill('zz-titled', md='---\nname: zz-titled\ndescription: Check the citations.\nmetadata:\n  title: Check citations\n  title-ko: "인용 확인"\n  description-ko: 인용을 확인합니다.\n---\nB')
skill('much-meta', md='---\nname: much-meta\ndescription: x\n' + ''.join(f'k{i}: v\n' for i in range(SK.META_MOST + 1)) + '---\nB')
skill('long-meta', md='---\nname: long-meta\ndescription: x\nlicense: ' + 'L' * (SK.META_VALUE_MOST + 1) + '\n---\nB')
(root / '__init__.py').write_text('')
(root / 'README.md').write_text('not a skill')
(root / 'Upper').mkdir()

lib = App(name='lib-app', version='1', skills=str(root))
log = io.StringIO()
with contextlib.redirect_stdout(log):
    got = SK.load(lib)
said = log.getvalue()
check(sorted(got) == ['cite-check', 'quoted', 'with-meta', 'zz-titled'], f'skills taken: only those as the spec has them ({sorted(got)})')
cc = got['cite-check']
check(cc['description'] == 'Check citations. On two lines.' and cc['body'].startswith('# How') and sorted(cc['files']) == ['references/deep/apa.md', 'references/styles.md'],
      "a skill: its frontmatter's description (folded lines joined), its body, its references/ files")
check(got['quoted']['description'] == 'Said: with a colon' and got['quoted']['body'] == 'Body here', 'quoted values, a colon in one, other keys: taken')
check(cc['meta'] == {} and got['quoted']['meta'] == {'license': 'MIT'}, "meta: the frontmatter's keys besides name and description")
wm = got['with-meta']
check(wm['description'] == 'Folded over lines.' and wm['meta'] == {'allowed-tools': 'Read Grep "bibcat_*"', 'compatibility': 'Needs bibcat 1.2 or later.',
      'license': 'Apache-2.0', 'metadata': 'author: someone\nversion: "1.0"', 'notes': 'kept\nas lines'},
      f"meta: each as written, folded (>) or as lines (|, a map), as text ({wm['meta']})")
check(got['zz-titled']['shown'] == {'title': {'en': 'Check citations', 'ko': '인용 확인'}, 'description': {'en': 'Check the citations.', 'ko': '인용을 확인합니다.'}, 'needs': None, 'everywhere': False},
      f"shown: title, title-ko and description-ko under metadata, for people ({got['zz-titled']['shown']})")
check(wm['shown'] == {'title': {'en': 'With meta', 'ko': 'With meta'}, 'description': {'en': 'Folded over lines.', 'ko': 'Folded over lines.'}, 'needs': None, 'everywhere': False},
      f"shown, none given: the name as a title, the description, in Korean too ({wm['shown']})")
for name, why in (('runs-code', 'no scripts'), ('has-asset', 'no scripts'), ('bad-name', "is not its folder's"), ('no-what', 'no description'),
                  ('no-front', 'frontmatter'), ('binary-ref', 'not text'), ('too-big', 'past'), ('all-too-big', 'in all'), ('Upper', "not a skill's name"),
                  ('README.md', 'not a skill'), ('much-meta', 'more than it may'), ('long-meta', 'more than it may')):
    check(f'{name}' in said and why in said.split(name, 1)[1].split('\n', 1)[0], f'refused and logged: {name} ({why})')
check('__init__' not in said, "the folder's __init__.py: passed over, not logged")
check(SK.load(App(name='zz', version='1')) == {} and SK.load(App(name='zy', version='1', skills=str(root / 'none'))) == {}, 'no skills, or no folder: none')
check(raises(lambda: App(name='zw', version='1', skills='../up'), ValueError) is not None, "skills: a folder of the package's, never above it")

# (a package's own, by name: the folder beside the module making the App)
pkg = Path(tempfile.mkdtemp())
(pkg / 'catpkg' / 'skills' / 'pkg-skill').mkdir(parents=True)
(pkg / 'catpkg' / '__init__.py').write_text('')
(pkg / 'catpkg' / 'plugin.py').write_text("from corecat import App\napp = App(name='pkg-app', version='1', skills='skills')\n")
(pkg / 'catpkg' / 'skills' / 'pkg-skill' / 'SKILL.md').write_text('---\nname: pkg-skill\ndescription: From a package.\n---\nHi')
sys.path.insert(0, str(pkg))
from catpkg.plugin import app as pkg_app
check(list(SK.load(pkg_app)) == ['pkg-skill'], "skills='skills': found in the app's own package (importlib.resources)")

# ---------- steps: declaring ----------
x = App(name='xx', version='1')
x.undo(lambda user, changes, direction: None)
check('undo' in x.tools and x.tools['undo'].kind == 'change' and x.tools['undo'].full == 'xx_undo', '@app.undo: the app gets <app>_undo, kind change')
check(raises(lambda: x.undo(lambda *a: None), ValueError) is not None and raises(lambda: x.tool('undo', 'Mine.')(lambda c: 1), ValueError) is not None,
      'one undo an app; no tool of its own named undo')
y = App(name='yy', version='1')
y.tool('undo', 'Mine.')(lambda c: 1)
check(raises(lambda: y.undo(lambda *a: None), ValueError) is not None, 'a tool named undo first: @app.undo refused')

# ---------- steps: the apps for the rest ----------
books = {}       # (uid -> {id: title}: the app's own data)
undo_calls = []

@lib.tool('organize', 'Rename books.', params={'names': {'type': 'array', 'items': {'type': 'string'}}, 'fail': {'type': 'boolean'}},
          optional=('fail',), kind='change', step=True)
def organize(call):
    mine = books.setdefault(call.user['id'], {})
    with call.core.step(call, label={'en': f'Rename {len(call.args["names"])} books', 'ko': f'책 {len(call.args["names"])}권 이름 바꾸기'}) as step:
        for i, n in enumerate(call.args['names']):
            step.undo({'kind': 'item', 'id': f'b{i}', 'before': mine.get(f'b{i}'), 'after': n})
            mine[f'b{i}'] = n
            if call.args.get('fail') and i == 1:
                raise RuntimeError('midway')
        return Result(text=f'Renamed {len(call.args["names"])}.', undo=step)

@lib.tool('nothing', 'Changes nothing.', kind='change')
def nothing(call):
    with call.core.step(call, label='Nothing') as step:
        return Result(text='none', undo=step)

@lib.tool('lots', 'Too many.', kind='change')
def lots(call):
    with call.core.step(call) as step:
        for i in range(ST.CHANGES_MOST + 5):
            step.undo({'id': i})
    return 'never'

slow = threading.Event()

@lib.undo
def lib_undo(user, changes, direction):
    undo_calls.append((user['id'], [c['id'] for c in changes], direction))
    if slow.is_set():
        time.sleep(0.5)
    mine = books.setdefault(user['id'], {})
    done, skipped = 0, []
    for ch in changes:
        want, now = (ch['before'], ch['after']) if direction == 'undo' else (ch['after'], ch['before'])
        if mine.get(ch['id']) != now:
            skipped.append({'id': ch['id'], 'why': 'changed since'})
            continue
        if want is None:
            mine.pop(ch['id'], None)
        else:
            mine[ch['id']] = want
        done += 1
    return {'done': done, 'skipped': skipped}

plain = App(name='plain', version='1')

@plain.tool('organize', 'Steps, no undo.', kind='change', step=True, label={'en': 'Organize', 'ko': '정리하기'})
def plain_org(call):
    with call.core.step(call, label='x') as step:
        step.undo({'id': 'a'})
        return Result(text='ok', undo=step)

data = tempfile.mkdtemp()
with contextlib.redirect_stdout(io.StringIO()):
    app = create_app(C.load(data), apps=[lib, plain])
c = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))
c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
core = app.state.core
db = core.db
boss = db.one("select * from users where username = 'boss'")
c.post('/api/core/admin/users', json={'username': 'ann', 'password': 'annpass99'})
ann = db.one("select * from users where username = 'ann'")
ac = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50001))
ac.post('/api/core/login', json={'username': 'ann', 'password': 'annpass99'})

told = []
core.told.append(lambda uids, kind, data: kind == 'step' and told.append((list(uids), data)))

# ---------- skills through the server ----------
sks = core.tools.skills(ann)
check([(s['app'], s['name']) for s in sks] == [('lib-app', 'cite-check'), ('lib-app', 'quoted'), ('lib-app', 'with-meta'), ('lib-app', 'zz-titled')], "core.tools.skills: the running apps' skills")
cs = sks[0]
check(cs['files'] == [{'path': 'references/deep/apa.md', 'size': 3}, {'path': 'references/styles.md', 'size': 9}] and cs['description'] and cs['body'],
      'a skill as listed: {app, name, description, body, files: [{path, size}]}')
check(cs['meta'] == {} and sks[2]['meta']['allowed-tools'] == 'Read Grep "bibcat_*"' and set(sks[2]) == {'app', 'name', 'description', 'body', 'files', 'meta', 'shown'},
      'a skill as listed: and its meta')
sks[2]['meta']['license'] = 'changed'
check(core.tools.skills(ann)[2]['meta']['license'] == 'Apache-2.0', "a listing's meta: a copy, the skill's own unchanged")
check(sks[3]['shown']['title']['ko'] == '인용 확인', "a skill as listed: how it's shown, in Korean too")
check(core.tools.skill_file(ann, 'lib-app', 'cite-check', 'references/styles.md') == '# Styles\n', 'skill_file: its text')
pub = {t.full: t.public() for t in core.tools.list(ann)}
check(pub['plain_organize']['label'] == 'Organize' and {t.full: t.public('ko') for t in core.tools.list(ann)}['plain_organize']['label'] == '정리하기'
      and pub['lib-app_organize']['label'] == '' and pub['lib-app_undo']['label'] == 'Undo a step',
      "a tool's label for people, in the language asked; '' when none is given; the app's undo tool has one")
for bad in ({'en': 'two\nlines'}, {'en': 'x' * 61}, {'en': ''}, ['list'], {'en': 3}):
    check(raises(lambda: Spec('lib-app', 'zz', 'Z.', lambda c: '', label=bad), ValueError) is not None, f'a label that is not a few words: refused ({bad!r})')
check(pub['lib-app_organize']['step'] is True and pub['plain_organize']['step'] is False and pub['lib-app_undo']['step'] is False,
      "a tool's listing says whether it makes a step (step=True), for its card: only of an app with @app.undo")
for bad in (('lib-app', 'cite-check', 'SKILL.md'), ('lib-app', 'cite-check', '../SKILL.md'), ('lib-app', 'runs-code', 'scripts/run.py'),
            ('plain', 'cite-check', 'references/styles.md'), ('lib-app', 'nope', 'references/styles.md')):
    e = raises(lambda: core.tools.skill_file(ann, *bad), ToolError)
    check(e is not None and e.code == 'not-found', f'skill_file: only a listed file of a skill taken ({bad[1]}/{bad[2]}): not-found')
core.plugins.turn('lib-app', False)
core.plugins._off_at = 0
check(core.tools.skills(ann) == [] and raises(lambda: core.tools.skill_file(ann, 'lib-app', 'cite-check', 'references/styles.md'), ToolError) is not None,
      "an app turned off by the admin: its skills not listed, nor read")
core.plugins.turn('lib-app', True)

# ---------- a step made ----------
uid = ann['id']
books[uid] = {'b0': 'old0', 'b1': 'old1'}
with contextlib.redirect_stdout(log := io.StringIO()):
    r = core.tools.call(ann, 'lib-app', 'organize', {'names': ['A', 'B', 'C']}, by='askcat', lang='ko')
step = r.public()['undo']
sid = step['id']
check(r.undo is not None and step['app'] == 'lib-app' and step['label'] == 'Rename 3 books' and step['labels']['ko'] == '책 3권 이름 바꾸기',
      f"Result(undo=step): given to the caller as public()['undo'] ({step})")
check(f'lib-app_undo(step="{sid}")' in r.for_model() and r.for_model().startswith('Renamed 3.'), 'the model is told the step and how to undo it')
row = db.one('select * from core_steps where id = ?', sid)
check(row and row['user_id'] == uid and row['state'] == 'done' and len(json.loads(row['changes'])) == 3, 'saved: the account, its app, done, its 3 changes')
check(told and told[-1][0] == [uid] and told[-1][1]['id'] == sid and told[-1][1]['state'] == 'done' and told[-1][1]['label']['en'] == 'Rename 3 books',
      "the bus told 'step' {app, id, label, at, state}, for that account only")
check("'A'" not in log.getvalue() and 'saved' in log.getvalue(), "the log: the step and how many changes, never what they are")
check(ac.get(f'/api/lib-app/_steps/{sid}').json()['state'] == 'done', 'GET a step: as it stands')

r0 = core.tools.call(ann, 'lib-app', 'nothing', {})
check(r0.undo is None and 'undo' not in r0.public() and 'lib-app_undo' not in r0.for_model(), 'a step with no changes: not saved, not told of')
rp = core.tools.call(ann, 'plain', 'organize', {})
check(rp.undo is None and ac.post(f'/api/plain/_steps/x/undo').status_code == 404
      and db.one("select count(*) n from core_steps where app = 'plain'")['n'] == 0, 'an app with no undo: no step saved or told of, no route')
with contextlib.redirect_stdout(io.StringIO()):
    e = raises(lambda: core.tools.call(ann, 'lib-app', 'lots', {}), ToolError)
check(e is not None and e.code == 'too-big' and str(ST.CHANGES_MOST) in e.message, 'past what a step holds: too-big, the plan stopped there')
check(db.one("select count(*) n from core_steps where user_id = ? and label like '%lib-app%'", uid)['n'] == 1, '... with what was done recorded as a step')

# ---------- undone and redone, once each ----------
check(c.post(f'/api/lib-app/_steps/{sid}/undo').status_code == 404 and ac.post(f'/api/plain/_steps/{sid}/undo').status_code == 404
      and ac.post('/api/lib-app/_steps/s000/undo').status_code == 404, "another account's step, another app's path, or none: 404")
books[uid]['b2'] = 'changed by hand'
u = ac.post(f'/api/lib-app/_steps/{sid}/undo')
check(u.status_code == 200 and u.json() == {'done': 2, 'skipped': [{'id': 'b2', 'why': 'changed since'}], 'state': 'partly'},
      f'undo: what the app did and left; part-way, so partly (1.13.0) ({u.json()})')
check(undo_calls[-1] == (uid, ['b2', 'b1', 'b0'], 'undo') and books[uid] == {'b0': 'old0', 'b1': 'old1', 'b2': 'changed by hand'},
      'the changes given the last first, as the account')
check(told[-1][1]['state'] == 'partly', "the bus told it's partly undone")
n, heard = len(undo_calls), len(told)
p2 = ac.post(f'/api/lib-app/_steps/{sid}/undo')
check(p2.status_code == 200 and p2.json()['done'] == 0 and p2.json()['state'] == 'partly' and undo_calls[-1][1] == ['b2'] and len(told) == heard,
      f'undone again, part-way: only what is left is tried; none done: as it was, not told ({p2.json()})')
books[uid]['b2'] = 'C'
p3 = ac.post(f'/api/lib-app/_steps/{sid}/undo')
check(p3.json() == {'done': 1, 'skipped': [], 'state': 'undone'} and undo_calls[-1][1] == ['b2'] and 'b2' not in books[uid] and told[-1][1]['state'] == 'undone',
      f'... and again, once it can be: the rest undone, the whole step now undone ({p3.json()})')
n = len(undo_calls)
again = ac.post(f'/api/lib-app/_steps/{sid}/undo')
check(again.status_code == 409 and again.json()['detail'] == 'already-undone' and len(undo_calls) == n, 'undone again: 409 already-undone, the app not called')
rd = ac.post(f'/api/lib-app/_steps/{sid}/redo')
check(rd.status_code == 200 and rd.json()['state'] == 'done' and undo_calls[-1][1] == ['b0', 'b1', 'b2'] and books[uid] == {'b0': 'A', 'b1': 'B', 'b2': 'C'},
      'redo: in order, each one made again')
check(ac.post(f'/api/lib-app/_steps/{sid}/redo').json()['detail'] == 'already-done', 'redone again: 409 already-done')
# (an undo that did none: the step as it was, to try again)
books[uid] = {'b0': 'mine', 'b1': 'mine', 'b2': 'mine'}
z = ac.post(f'/api/lib-app/_steps/{sid}/undo')
check(z.json()['done'] == 0 and z.json()['state'] == 'done' and db.one('select state from core_steps where id = ?', sid)['state'] == 'done',
      f'an undo that did none of it: still done, so it can be tried again, not 409 ({z.json()})')
books[uid] = {'b0': 'A', 'b1': 'B', 'b2': 'C'}
# (a redo part-way: those redone are undone again, the rest redone)
books[uid]['b1'] = 'x'
check(ac.post(f'/api/lib-app/_steps/{sid}/undo').json()['state'] == 'partly' and books[uid] == {'b0': 'old0', 'b1': 'x'}, 'part-way undone again')
check(ac.post(f'/api/lib-app/_steps/{sid}/redo').json()['state'] == 'done' and undo_calls[-1][1] == ['b0', 'b2'] and books[uid] == {'b0': 'A', 'b1': 'x', 'b2': 'C'},
      'a redo of a part-way step: only those undone, the one left as it is (done: none undone)')
books[uid]['b1'] = 'B'

# (two at once: done once)
slow.set()
outs, before = [], sum(1 for x in undo_calls if x[2] == 'undo')
ts = [threading.Thread(target=lambda: outs.append(ac.post(f'/api/lib-app/_steps/{sid}/undo').status_code)) for _ in range(3)]
[t.start() for t in ts]; [t.join() for t in ts]
slow.clear()
check(sorted(outs) == [200, 409, 409] and sum(1 for x in undo_calls if x[2] == 'undo') == before + 1, f'three undos at once: done once ({sorted(outs)})')

# ---------- the tool ----------
r2 = core.tools.call(ann, 'lib-app', 'organize', {'names': ['X']})
s2 = r2.undo.id
check(core.tools.card(ann, 'lib-app', 'undo', {'step': s2}, 'ko') == '되돌리기: 책 1권 이름 바꾸기'
      and core.tools.card(ann, 'lib-app', 'undo', {'step': 'nope'}) == 'Undo: nope', "<app>_undo's card: the step's label")
t1 = core.tools.call(ann, 'lib-app', 'undo', {'step': s2}, by='askcat')
check(t1.data['state'] == 'undone' and t1.data['done'] == 1, '<app>_undo: undone')
t2 = core.tools.call(ann, 'lib-app', 'undo', {'step': s2})
check(t2.data['done'] == 0 and 'already' in t2.data['note'], '<app>_undo again: nothing done, said so (not an error the model retries)')
e = raises(lambda: core.tools.call(boss, 'lib-app', 'undo', {'step': s2}), ToolError)
check(e is not None and e.code == 'not-found', "<app>_undo of another account's step: not-found")

# ---------- one that failed midway ----------
books[uid] = {}
with contextlib.redirect_stdout(io.StringIO()):
    e = raises(lambda: core.tools.call(ann, 'lib-app', 'organize', {'names': ['P', 'Q', 'R'], 'fail': True}), ToolError)
last = db.one("select * from core_steps where user_id = ? order by at desc limit 1", uid)
check(e is not None and e.code == 'failed' and len(json.loads(last['changes'])) == 2, 'a tool failing midway: what it did saved as a step')
check(ac.post(f'/api/lib-app/_steps/{last["id"]}/undo').json()['done'] == 2 and books[uid] == {}, '... and undone')

# ---------- the app's undo failing ----------
keep = lib.undo_fn
def broken(user, changes, direction):
    raise RuntimeError('no')
lib.undo_fn = broken
r3 = core.tools.call(ann, 'lib-app', 'organize', {'names': ['Z']})
with contextlib.redirect_stdout(io.StringIO()):
    b = ac.post(f'/api/lib-app/_steps/{r3.undo.id}/undo')
check(b.status_code == 500 and db.one('select state from core_steps where id = ?', r3.undo.id)['state'] == 'done', "the app's undo failing: 500, the step as it was")
lib.undo_fn = lambda user, changes, direction: 'odd'
with contextlib.redirect_stdout(io.StringIO()):
    check(ac.post(f'/api/lib-app/_steps/{r3.undo.id}/undo').status_code == 500, "an undo giving what isn't {done, skipped}: 500, as it was")
lib.undo_fn = keep

# ---------- kept a week; stopped midway put back ----------
db.run("update core_steps set state = 'busy:done' where id = ?", r3.undo.id)
ST.Steps(db, core.plugins, core.notify)
check(db.one('select state from core_steps where id = ?', r3.undo.id)['state'] == 'done', 'one under way as the server stopped: as it was, next start')
db.run('update core_steps set at = ? where id = ?', time.time() - 8 * 86400, r3.undo.id)
check(ac.post(f'/api/lib-app/_steps/{r3.undo.id}/undo').status_code == 404, 'a step past a week: 404')
core.tidy()
check(db.one('select 1 from core_steps where id = ?', r3.undo.id) is None, '... and deleted at the tidy')

# (an older server opens the database: the table is beside the numbered versions)
from corecat import db as D
check(D.SCHEMA_VERSION == 10, 'the database version unchanged (core_steps beside it: an older server still opens it)')

print(f'\n{len(failed)} failed' if failed else '\nall passed')
sys.exit(1 if failed else 0)
