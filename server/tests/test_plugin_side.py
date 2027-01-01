"""corecat 1.11.0: shares and mail from an app's plugin (its tools), as the account: core.mail_send (with `via`), core.share_start,
core.share_invite, core.share_read, core.share_put; and the mark kept beside the numbered database versions (mail_via)."""
import os, sqlite3, sys, tempfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from fastapi import HTTPException
from fastapi.testclient import TestClient
from corecat import App, config as C, db as D, tools as T
from corecat.server import create_app

failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


def status(fn):
    try:
        fn()
    except HTTPException as e:
        return e.status_code
    return None


lib = App(name='lib', version='1', sync=True)


@lib.tool('send', 'Sends.', params={'to': {'type': 'string'}}, kind='lasting')
def send_tool(call):
    return call.core.mail_send(call.user['id'], 'lib', call.args['to'], {'from': 'tool'}, via='')


@lib.tool('send_later', 'Sends, from its event loop.', params={'to': {'type': 'string'}}, kind='lasting')
async def send_async(call):
    return call.core.mail_send(call.user['id'], 'lib', call.args['to'], {'from': 'async tool'})

plain = App(name='plain', version='1')  # (no synced data: no mailbox, no shares)
data = tempfile.mkdtemp()
app = create_app(C.load(data), apps=[lib, plain])
core = app.state.core
db = core.db
boss = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))
boss.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
for name in ('ann', 'bob', 'cat'):
    boss.post('/api/core/admin/users', json={'username': name, 'password': name + 'pass99'})
uid = {r['username']: r['id'] for r in db.q('select id, username from users')}


def client(name):
    k = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50001))
    k.post('/api/core/login', json={'username': name, 'password': name + 'pass99'})
    return k


ann, bob, cat = client('ann'), client('bob'), client('cat')

# ---------- mail ----------
m = core.mail_send(uid['ann'], 'lib', 'bob', {'refs': ['a']}, note='for you', via='askcat')
check(m['ok'] and m['to']['username'] == 'bob', 'mail_send: sent, to whom')
box = bob.get('/api/lib/mail').json()['mail']
check(box[0]['from']['username'] == 'ann' and box[0]['body'] == {'refs': ['a']} and box[0]['note'] == 'for you' and box[0]['via'] == 'askcat',
      "in bob's mailbox, marked as written with askcat")
ann.post('/api/lib/mail/send', json={'to': 'bob', 'body': {'refs': ['b']}})
box = bob.get('/api/lib/mail').json()['mail']
check('via' not in box[0], "mail the person sent from the page: no mark")
check(status(lambda: core.mail_send(uid['ann'], 'lib', 'nobody', {})) == 404, 'no such account: 404')
check(status(lambda: core.mail_send(uid['ann'], 'lib', 'ann', {})) == 409, 'oneself: 409')
check(status(lambda: core.mail_send(uid['ann'], 'lib', 'bob', None)) == 400, 'no body: 400')
check(status(lambda: core.mail_send(uid['ann'], 'lib', 'bob', {'x': 'y' * (8 * 1024 * 1024)})) == 413, 'past 8 MB: 413')
check(status(lambda: core.mail_send(uid['ann'], 'plain', 'bob', {})) == 404, 'an app with no mailbox: 404')
check(status(lambda: core.mail_send(10 ** 6, 'lib', 'bob', {})) == 404, 'no such sender: 404')
db.run("update users set disabled = 1 where username = 'cat'")
check(status(lambda: core.mail_send(uid['cat'], 'lib', 'bob', {})) == 404 and status(lambda: core.mail_send(uid['ann'], 'lib', 'cat', {})) == 404,
      'a turned-off account: neither sends nor is sent to')
db.run("update users set disabled = 0 where username = 'cat'")
for _ in range(200 - db.one("select count(*) n from mail where from_id = ? and kind = 'app' and deleted is null", uid['ann'])['n']):
    db.run("insert into mail (app, to_id, from_id, from_name, kind, body, note, at) values ('lib', ?, ?, 'ann', 'app', '{}', '', 0)", uid['bob'], uid['ann'])
check(status(lambda: core.mail_send(uid['ann'], 'lib', 'bob', {})) == 429, '200 waiting already: 429, as from the page')
db.run("delete from mail where from_id = ? and at = 0", uid['ann'])
gone = m['id']
db.run('delete from mail where id = ?', gone)
check(db.one('select count(*) n from mail_via where mail_id = ?', gone)['n'] == 0, 'the mark goes with its mail')

# (sent by a tool askcat ran: marked with it, whatever the tool said; by nobody: not marked)
import contextlib, io
with contextlib.redirect_stdout(io.StringIO()):
    annu = db.one("select * from users where username = 'ann'")
    core.tools.call(annu, 'lib', 'send', {'to': 'bob'}, by='askcat')
    core.tools.call(annu, 'lib', 'send_later', {'to': 'bob'}, by='askcat')
    core.tools.call(annu, 'lib', 'send', {'to': 'cat'})
box = {x['body'].get('from'): x for x in bob.get('/api/lib/mail').json()['mail'] if isinstance(x.get('body'), dict) and 'from' in x['body']}
check(box['tool'].get('via') == 'askcat' and box['async tool'].get('via') == 'askcat',
      "mail a tool sends while askcat runs it: marked so, even with via='' (and from an async tool)")
check('via' not in [x for x in cat.get('/api/lib/mail').json()['mail'] if x['body'] == {'from': 'tool'}][0], 'a tool run by no other app: not marked')
check(T.current_call() is None, 'outside a tool: no call')

# ---------- shares ----------
s = core.share_start(uid['ann'], 'lib', 'c1', {'refs': ['a', 'b']}, name='Reading', symbol='book')
check(s['created'] and core.share_start(uid['ann'], 'lib', 'c1', {'refs': []}) == {'id': s['id'], 'created': False},
      'share_start: shared; the same root again, the same share')
sid = s['id']
mine = ann.get('/api/lib/shares').json()['shares']
check(mine[0]['id'] == sid and mine[0]['role'] == 'owner' and mine[0]['name'] == 'Reading', "the page sees it: ann's, its name")
check(status(lambda: core.share_start(uid['ann'], 'lib', '', {})) == 400 and status(lambda: core.share_start(uid['ann'], 'lib', 'c2', 'text')) == 400,
      'no root, or data that is not an object or a list: 400')
info = core.share_invite(uid['ann'], 'lib', sid, 'bob', 'editor')
check(info['invites'][0]['user']['username'] == 'bob', 'share_invite: bob asked')
check(status(lambda: core.share_invite(uid['ann'], 'lib', sid, 'bob', 'editor')) == 409, 'asked twice: 409')
check(status(lambda: core.share_invite(uid['bob'], 'lib', sid, 'cat', 'viewer')) == 404, "not in it (bob, only asked): not found")
check(status(lambda: core.share_invite(uid['ann'], 'lib', sid, 'cat', 'owner')) == 400, 'as the owner: no')
invite = [x for x in bob.get('/api/lib/mail').json()['mail'] if x['kind'] == 'invite'][0]
bob.post(f"/api/lib/mail/{invite['id']}/answer", json={'accept': True})
core.share_invite(uid['ann'], 'lib', sid, 'cat', 'viewer')
inv = [x for x in cat.get('/api/lib/mail').json()['mail'] if x['kind'] == 'invite'][0]
cat.post(f"/api/lib/mail/{inv['id']}/answer", json={'accept': True})
check(status(lambda: core.share_invite(uid['bob'], 'lib', sid, 'boss', 'viewer')) == 403, 'an editor may not ask others: 403')

seq = core.share_put(uid['bob'], 'lib', sid, {'add': 'c'}, id='op1')
check(seq == 1 and core.share_put(uid['bob'], 'lib', sid, {'add': 'c'}, id='op1') == 1, 'share_put by an editor: numbered; the same id, made once')
ops = ann.get(f'/api/lib/sync/shares/{sid}/ops?after=0').json()
check([o['body'] for o in ops['ops']] == [{'add': 'c'}] and ops['ops'][0]['device'] == 'lib-server', "the owner's page gets it, from the server")
check(status(lambda: core.share_put(uid['cat'], 'lib', sid, {'add': 'd'})) == 403, 'a viewer: 403')
check(status(lambda: core.share_put(uid['boss'], 'lib', sid, {'add': 'd'})) == 404, 'not in it: 404')
check(status(lambda: core.share_put(uid['ann'], 'lib', sid, ['x'])) == 400, 'not a dict: 400')
ann.post(f'/api/lib/sync/shares/{sid}/ops', json={'device': 'web', 'ops': [{'id': 'op2', 'body': {'add': 'e'}}]})

one = core.share_read(uid['cat'], 'lib', sid)
check(one['id'] == sid and one['role'] == 'viewer' and one['copy']['body'] == {'refs': ['a', 'b']} and one['name'] == 'Reading',
      'share_read of one: a viewer reads it, its copy as shared')
check([(o['id'], o['user'], o['body']) for o in one['ops']] == [('op1', uid['bob'], {'add': 'c'}), ('op2', uid['ann'], {'add': 'e'})],
      'its changes after the copy, by whom')
check([x['id'] for x in core.share_read(uid['bob'], 'lib')] == [sid] and core.share_read(uid['boss'], 'lib') == [], 'share_read of all: the shares the account is in')
check(status(lambda: core.share_read(uid['boss'], 'lib', sid)) == 404, 'not in it: 404')
check(status(lambda: core.share_read(uid['ann'], 'plain', sid)) == 404, "another app's: not found")
check(status(lambda: core.share_start(uid['ann'], 'plain', 'c1', {})) == 404, 'an app with no shares: 404')

# ---------- the rest of sharing, for a plugin's tools (1.13.0): the same checks of who may as the pages' ----------
r = core.share_role(uid['ann'], 'lib', sid, uid['cat'], 'editor')
check(r == {'role': 'editor', 'was': 'viewer'} and core.share_read(uid['cat'], 'lib', sid)['role'] == 'editor', f'share_role: changed, the role it replaced said ({r})')
check(status(lambda: core.share_role(uid['bob'], 'lib', sid, uid['cat'], 'viewer')) == 403, 'an editor may not: 403')
check(status(lambda: core.share_role(uid['ann'], 'lib', sid, uid['boss'], 'viewer')) == 404 and status(lambda: core.share_role(uid['ann'], 'lib', sid, uid['cat'], 'king')) == 400,
      'not in it: 404; no such role: 400')
core.share_role(uid['ann'], 'lib', sid, uid['cat'], 'viewer')
core.share_invite(uid['ann'], 'lib', sid, 'boss', 'viewer')
inv_b = [x for x in boss.get('/api/lib/mail').json()['mail'] if x['kind'] == 'invite'][0]
check(status(lambda: core.share_cancel_invite(uid['bob'], 'lib', sid, inv_b['id'])) == 403, "cancel_invite: only the owner (403)")
core.share_cancel_invite(uid['ann'], 'lib', sid, inv_b['id'])
check(not [x for x in boss.get('/api/lib/mail').json()['mail'] if x['kind'] == 'invite'], 'share_cancel_invite: gone from their mailbox')
core.share_invite(uid['ann'], 'lib', sid, 'boss', 'viewer')
inv_b = [x for x in boss.get('/api/lib/mail').json()['mail'] if x['kind'] == 'invite'][0]
a = core.mail_answer(uid['boss'], 'lib', inv_b['id'], accept=False)
check(a['answer'] == 'declined' and core.share_read(uid['boss'], 'lib') == [] and status(lambda: core.mail_answer(uid['boss'], 'lib', inv_b['id'], accept=True)) == 409,
      'mail_answer: declined; answered again: 409')
check(status(lambda: core.share_remove(uid['bob'], 'lib', sid, uid['cat'])) == 403, 'share_remove: someone else, only by the owner (403)')
core.share_remove(uid['cat'], 'lib', sid, uid['cat'])
check(core.share_read(uid['cat'], 'lib') == [], 'share_remove of oneself: left it')
check(status(lambda: core.share_remove(uid['ann'], 'lib', sid, uid['ann'])) == 409, 'the owner leaving: hand it on first (409)')
pp = core.share_people(uid['bob'], 'lib', sid)
check(sorted(m['username'] for m in pp['members']) == ['ann', 'bob'] and all({'id', 'username', 'role'} <= set(m) for m in pp['members'])
      and status(lambda: core.share_people(uid['cat'], 'lib', sid)) == 404, f"share_people: who's in it, as its page has it; not in it: 404")
core.share_invite(uid['ann'], 'lib', sid, 'cat', 'viewer')
waiting = core.mail_read(uid['cat'], 'lib', unanswered_invites=True)
check(len(waiting) == 1 and waiting[0]['kind'] == 'invite' and waiting[0].get('answer') in (None, '') and core.share_people(uid['ann'], 'lib', sid)['invites'][0]['user']['username'] == 'cat',
      "mail_read: an account's invites still waiting; share_people: the invite, by whom")
check(len(core.mail_read(uid['cat'], 'lib')) > len(waiting), 'mail_read: all its mail, newest first')
check(status(lambda: core.share_end(uid['bob'], 'lib', sid)) == 403, 'share_end: only the owner (403)')
core.share_end(uid['ann'], 'lib', sid)
check(core.share_read(uid['bob'], 'lib') == [] and [x['id'] for x in core.share_read(uid['ann'], 'lib')] == [sid], "share_end: the others let go, the owner's kept")

# ---------- the mark beside the numbered versions ----------
v = db.one('pragma user_version')['user_version']
check(v == D.SCHEMA_VERSION, f'the database version unchanged by it ({v})')
copy = tempfile.mktemp(suffix='.db')
db.backup_to(copy)
k = sqlite3.connect(copy)
k.execute('drop table mail_via')
k.commit()
k.close()
db.restore_from(copy)
check(db.one("select count(*) n from sqlite_master where name = 'mail_via'")['n'] == 1, 'a backup from before it, put back: the table made again')
m2 = core.mail_send(uid['ann'], 'lib', 'bob', {'x': 1}, via='askcat')
check([x for x in bob.get('/api/lib/mail').json()['mail'] if x['id'] == m2['id']][0]['via'] == 'askcat', 'and marks kept again')

print(f'\n{len(failed)} failed' if failed else '\nall passed')
sys.exit(1 if failed else 0)
