"""A test app like tabcat: each browser's open tabs (tabcat-server 1.x's /api/sync/tabs*, its code as it was), as a
plugin: /api/tabcat/tabs*. Its table, its hooks (tidy, signout, session_ended), its body checks, live 'tabs'."""
import json
import re
import time

from fastapi import HTTPException

from corecat import App
from corecat import auth as _auth

DEVICE_TABS_DAYS = 30   # (a browser's open tabs, unheard from this long: let go)
DEVICE_QUIET_DAYS = 7   # (a browser unheard from this long: out of the list, its sign-in kept; it comes back as it's heard from)

app = App(name='tabcat', version='2.0.0.dev0', caps=['open'], volatile=['device_tabs'], sync=True)

app.schema('''
create table if not exists device_tabs (  -- each of an account's browsers: its windows and tabs open, as it last said
  user_id integer not null references users(id) on delete cascade,
  device text not null,
  name text not null default '',
  at real not null,
  body text not null,
  label text not null default '',
  forgotten real,
  position integer,
  session text,
  primary key (user_id, device)
);
create index if not exists device_tabs_session on device_tabs(session);
create index if not exists device_tabs_device on device_tabs(device);
''')


@app.from_1x
def from_1x(move):
    """tabcat-server 1.x's browsers: their names, order and hiding as the user gave them (what's open in each, sent again
    as each connects; its sign-in, gone with it)"""
    n = 0
    for r in move.src.execute('select * from device_tabs') if move.has('device_tabs') else []:
        r = dict(r)
        if move.user(r['user_id']):
            move.db.conn.execute('insert into device_tabs (user_id, device, name, at, body, label, forgotten, position) values (?, ?, ?, ?, ?, ?, ?, ?)',
                                 (move.user(r['user_id']), r['device'], r['name'], r['at'], r['body'], r.get('label') or '', r.get('forgotten'), r.get('position')))
            n += 1
    move.moved('browsers', n)
    # what each account's links come to: its latest copy, and the changes after it (only what's under what matters:
    # added, moved, deleted)
    kinds = {}
    for _, snap, ops in move.synced():
        for t, k in count(snap, ops).items():
            kinds[t] = kinds.get(t, 0) + k
    for what, t in (('workspaces', 'workspace'), ('categories', 'category'), ('groups', 'group'), ('folders', 'folder'), ('links', 'link')):
        move.holds(what, kinds.get(t, 0))


KIDS = ('categories', 'groups', 'items')


def count(snap, changes):
    """How many of each kind (workspace, category, group, folder, link) the data has: its copy, then its changes"""
    nodes = {}  # id -> [kind, its parent's id]

    def walk(items, parent):
        for n in items or []:
            if isinstance(n, dict) and n.get('id'):
                nodes[n['id']] = [n.get('type'), parent]
                for k in KIDS:
                    walk(n.get(k), n['id'])
    walk((snap or {}).get('workspaces'), None)
    for body in changes:
        for op in (body.get('ops') if isinstance(body, dict) and body.get('v') == 1 else None) or []:
            o, i, p = op.get('o'), op.get('id'), op.get('p')
            if o == 'add' and i not in nodes and (p is None or p in nodes):
                nodes[i] = [(op.get('f') or {}).get('type'), p]
            elif o in ('add', 'move') and i in nodes and (p is None or p in nodes):
                nodes[i][1] = p
            elif o == 'del' and i in nodes:
                gone, more = set(), {i}
                while more:
                    gone |= more
                    more = {k for k, (_, par) in nodes.items() if par in more} - gone
                for k in gone:
                    nodes.pop(k, None)
    out = {}
    for t, _ in nodes.values():
        out[t] = out.get(t, 0) + 1
    return out


@app.on('tidy')
def tidy():
    app.core.db.run('delete from device_tabs where at < ?', time.time() - DEVICE_TABS_DAYS * 86400)


@app.on('session_ended')
def session_ended(uid):
    app.core.notify([uid], 'tabs')  # (its browser out of the account's list of them, everywhere at once)


# (a file up and down, for the extension's tests: kept in memory, by account and name)
_files: dict = {}


@app.route.put('/upload/{name}', max_body=64 * 1024 * 1024)
async def upload(name: str, user, request):
    import hashlib
    data = b''.join([chunk async for chunk in request.stream()])
    _files[(user['id'], name)] = data
    return {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}


@app.route.get('/upload/{name}')
def download(name: str, user):
    from fastapi.responses import Response
    data = _files.get((user['id'], name))
    if data is None:
        raise HTTPException(404)
    return Response(data, media_type='application/octet-stream')


@app.answer('open')
def open_tabs(user, body):
    """Another app asks: the tabs this account has open, on its browsers (just how many, here)."""
    rows = app.core.db.q('select body from device_tabs where user_id = ?', user['id'])
    return {'tabs': sum(len(w['tabs']) for r in rows for w in json.loads(r['body'])['windows'])}


# Each browser's open windows and tabs, for the account's others to see (the open tabs panel, one part a device):
# sent as they change (the latest only, nothing kept of before), told live to the account's pages ('tabs'). A
# browser not heard from in DEVICE_TABS_DAYS is let go; one can be named, or hidden (until shown again, or it signs in again).
def clean_tabs(windows) -> list:
    text = lambda v, n: str(v or '')[:n]
    out = []
    for w in (windows if isinstance(windows, list) else [])[:50]:
        if not isinstance(w, dict):
            continue
        tabs = []
        for t in (w.get('tabs') if isinstance(w.get('tabs'), list) else [])[:500]:
            if not isinstance(t, dict) or not text(t.get('url'), 4000):
                continue
            icon = text(t.get('icon'), 1000)
            tabs.append({'url': text(t.get('url'), 4000), 'title': text(t.get('title'), 300), 'icon': icon if re.match(r'^https?://', icon) else '',
                         'pinned': bool(t.get('pinned')), 'active': bool(t.get('active')), 'group': t.get('group') if isinstance(t.get('group'), int) else -1})
        groups = [{'id': g.get('id'), 'title': text(g.get('title'), 100), 'color': text(g.get('color'), 20)}
                  for g in (w.get('groups') if isinstance(w.get('groups'), list) else [])[:100] if isinstance(g, dict) and isinstance(g.get('id'), int)]
        if tabs:
            out.append({'focused': bool(w.get('focused')), 'tabs': tabs, 'groups': groups})
    return out

@app.on('signout')
def drop_tabs(session):
    """A browser signed out of an account (or gone over to another): out of that account's open tabs panel at once
    (its tabs aren't the account's to see any more)."""
    core = app.core
    users = [r['user_id'] for r in core.db.q('select user_id from device_tabs where session = ?', session)]
    if users:  # (kept, with the name given it in that account, for when it signs in again: just no longer shown)
        core.db.run('''update device_tabs set session = null, body = '{"windows":[]}' where session = ?''', session)
        core.notify(users, 'tabs')


@app.route.put('/tabs')
def put_device_tabs(user, body, request, core):
    """This browser's tabs, the latest. Hidden from the list since it signed in: shown again once it signs in again
    (still kept meanwhile, for the list of them to show it again)."""
    u, db, notify = user, core.db, core.notify
    data = body
    device = str(data.get('device', ''))[:64]
    if not device:
        raise HTTPException(400, 'which browser?')
    db.run("""insert into device_tabs (user_id, device, name, at, body, session) values (?, ?, ?, ?, ?, ?) on conflict(user_id, device) do update set
              name = excluded.name, at = excluded.at, body = excluded.body, session = excluded.session,
              forgotten = case when device_tabs.forgotten is not null and device_tabs.forgotten < ? then null else device_tabs.forgotten end""",
           u['id'], device, str(data.get('name', ''))[:60], time.time(), json.dumps({'windows': clean_tabs(data.get('windows'))}, separators=(',', ':')),
           core.session_of(request), u['session_created'] or 0)
    # (the same browser under an id of its own made again (its data lost, as after a crash): one sign-in is one
    # browser, so the one it was is this one: its name, its place in the list and hidden or not carried over, it
    # goes (not left over as another browser, whose sign-in, this one's own, couldn't be ended from the list))
    session = core.session_of(request)  # (its sign-in: a browser's cookie, or a hub's token)
    old = db.q('select device, label, position, forgotten from device_tabs where user_id = ? and session = ? and device != ? order by at desc',
               u['id'], session, device)
    if old:
        o = old[0]
        db.run('''update device_tabs set label = case when coalesce(label, '') = '' then ? else label end, position = coalesce(position, ?),
                  forgotten = coalesce(forgotten, ?) where user_id = ? and device = ?''', o['label'] or '', o['position'], o['forgotten'], u['id'], device)
        for r in old:
            db.run('delete from device_tabs where user_id = ? and device = ?', u['id'], r['device'])
    # (the same browser, signed in to another account before: no longer shown to that one, its tabs gone; kept
    # there with the name given it in that account, for when it comes back)
    # (only this very browser's: one of its own sign-ins, or one ended since; a browser's id alone, which others in
    # a share can see, isn't enough to blank someone else's)
    mine = {_auth.token_hash(t)[:16] for t, _ in core.accounts_of(request) if t} | {session}
    live = lambda r: db.one('select 1 from sessions where substr(token, 1, 16) = ? and expires_at > ?', r['session'], time.time())
    before = [r for r in db.q('select user_id, session from device_tabs where device = ? and user_id != ? and session is not null', device, u['id'])
              if r['session'] in mine or not live(r)]
    for r in before:
        db.run('''update device_tabs set session = null, body = '{"windows":[]}' where device = ? and user_id = ?''', device, r['user_id'])
    if before:
        notify([r['user_id'] for r in before], 'tabs')
    notify([u['id']], 'tabs')
    return {'ok': True}

@app.route.get('/tabs')
def get_device_tabs(user, core):
    """The account's browsers and what each has open, in the order the user put them (the rest as they came;
    `name`: its own, or the one given; `hidden`: kept out of the open tabs panel, shown in its list of them to be
    shown again; `session`: its sign-in while it lasts, for the list of sign-ins to end)."""
    u, db, notify = user, core.db, core.notify
    db.run('delete from device_tabs where at < ?', time.time() - DEVICE_TABS_DAYS * 86400)
    rows = db.q('''select d.device, d.name, d.label, d.at, d.body, d.forgotten, d.session,
                          exists(select 1 from sessions s where s.user_id = d.user_id and substr(s.token, 1, 16) = d.session and s.expires_at > ?) signed_in
                   from device_tabs d where d.user_id = ? and d.at > ? order by coalesce(d.position, 1e18), d.rowid''',
                time.time(), u['id'], time.time() - DEVICE_QUIET_DAYS * 86400)
    # (only browsers still signed in to the account: one signed out, its sign-in run out or ended from the account
    # page, no longer shows what it has open)
    return {'devices': [{'device': r['device'], 'name': r['label'] or r['name'], 'own': r['name'], 'at': r['at'], 'hidden': r['forgotten'] is not None,
                         'session': r['session'], **json.loads(r['body'])} for r in rows if r['signed_in']]}

@app.route.put('/tabs/order')
def order_devices(user, body, core):
    """The account's browsers in the order given (the rest after them, as they were), for all of them to show."""
    u, db, notify = user, core.db, core.notify
    ids = [str(x)[:64] for x in (body.get('devices') or [])][:200]
    with db.lock:
        for i, device in enumerate(ids):
            db.run('update device_tabs set position = ? where user_id = ? and device = ?', i, u['id'], device)
    notify([u['id']], 'tabs')
    return {'ok': True}

@app.route.put('/tabs/{device}/name')
def name_device(device: str, user, body, core):
    """A name for one of the account's browsers (empty: its own again), for all of them to show."""
    u, db, notify = user, core.db, core.notify
    label = ' '.join(str(body.get('name') or '').split())[:30]
    db.run('update device_tabs set label = ? where user_id = ? and device = ?', label, u['id'], device[:64])
    notify([u['id']], 'tabs')
    return {'ok': True}

@app.route.delete('/tabs/{device}')
def forget_device(device: str, user, core):
    """Out of the account's list of browsers (one gone for good, say, whether or not still signed in): its name and
    place forgotten. Should it be heard from again, it comes back as new."""
    u, db, notify = user, core.db, core.notify
    db.run('delete from device_tabs where user_id = ? and device = ?', u['id'], device[:64])
    notify([u['id']], 'tabs')
    return {'ok': True}

@app.route.put('/tabs/{device}/hidden')
def hide_device(device: str, user, body, core):
    """Kept out of the open tabs panel (or shown again): for all of the account's browsers; one hidden is shown
    again by itself once it signs in again."""
    u, db, notify = user, core.db, core.notify
    hidden = body.get('hidden') is True
    db.run('update device_tabs set forgotten = ? where user_id = ? and device = ?', time.time() if hidden else None, u['id'], device[:64])
    notify([u['id']], 'tabs')
    return {'ok': True}
