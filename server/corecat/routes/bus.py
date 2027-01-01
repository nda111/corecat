"""The bus: apps talking to each other through the server (protocol 2), over one WebSocket a hub keeps open
(/api/core/bus), with the token it was given (see connect.py).

Frames, JSON, each with an `op`:
  hub -> server
    {op: 'auth', token, boot?, after?, device?, app?}
                                         first, within 10 s. Coming back after a drop: the `boot` and the last `seq`
                                         it had, to be sent what it missed. `device`: the browser's id (as the app's
                                         sync gives it), for messages to that one browser. `app`: the app whose page
                                         the hub is in (1.3.0): only that app's messages are passed to it (and
                                         every app's, '*'); without it (an older hub), every app's its token is for
    {op: 'send', msg: {from, to, type, id, body, at?, device?}}
                                         a message from one app (`from`: one the token is for) to another (`to`).
                                         `type`: one of `to`'s caps, or 'reply' (an answer from a page, with `re`:
                                         the id it answers). `at`: 'page' or 'extension' (the app's pages through
                                         the hub, or its extension: which a connection is, the server knows by its
                                         token); `device`: that browser's only. Without them: every one of the app's
    {op: 'ping'}                         are you there? (a hub coming back to the screen: see 01_plan.md 3.3)
    {op: 'used'}                         (1.13.0) its page is being used (on the screen, or asking askcat): the page used last
                                         is the one a page tool asks (on_pages.py)
  server -> hub
    {op: 'hello', conn, user, boot, seq, apps}
    {op: 'answer', id, body}             `to`'s plugin answered at once (plugin.App.answer)
    {op: 'sent', id, seq, got}           no plugin answer for it: passed on to the account's other hubs (with `to` in
                                         their token's apps), each as {op: 'msg', seq, msg}. `got`: how many it went
                                         to now (0: no page of `to` is open, nor its extension, so no answer is coming
                                         unless one opens soon: the asker needn't wait)
    {op: 'msg', seq, msg}
    {op: 'reset'}                        what it missed can't be made up (the server started again, or too long
                                         away): look at the apps' data afresh
    {op: 'error', id?, error}
    {op: 'pong'}
Close codes: 4400 not as above, 4401 no such token (or ended), 4403 not from a hub this server knows.

A connection whose token ends (ended from the account page or the admin's, a new password, the account turned off, or
run out) is closed at once (4401): see sweep.

Each account's messages are numbered (seq) and the last of them kept a while (BUS_KEEP, BUS_SECONDS), in memory:
a hub coming back sends the last it had and is sent the rest (a phone's screen off for long, another network: its
socket closed, see hubcat's 01_hub_prototype_result.md)."""
import asyncio
import json
import secrets
import threading
import time
from collections import deque

from fastapi import WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool

from .. import auth, strict_json
from ..plugin import CapError

BUS_KEEP = 500       # (messages kept per account, at most, for hubs coming back)
BUS_SECONDS = 600    # (and for so long at most)
BUS_CONNS = 20       # (an account's hubs connected at once, at most)
MAX_FRAME = 256 * 1024


def install(c):
    app = c.app
    db = c.db
    boot = secrets.token_hex(6)        # (this run of the server: numbers from before it mean nothing now)
    conns: dict[int, set] = {}         # (user id -> its connections)
    kept: dict[int, deque] = {}        # (user id -> (seq, at, msg) of late)
    last: dict[int, int] = {}          # (user id -> its last seq)
    loop_of = {}                       # (the event loop, for post from other threads)

    class Conn:
        def __init__(self, ws, user, apps, session, kind='page', device='', app=''):
            self.ws, self.user, self.apps, self.session, self.kind, self.device = ws, user, apps, session, kind, device
            self.app = app  # (the app whose page its hub is in; '': not said)
            self.id = secrets.token_hex(3)
            self.at = time.monotonic()  # (when it came)
            self.used = 0.0  # (when its page was last used, said by its hub: the page used last answers a page tool, on_pages.py)
            self.lock = asyncio.Lock()
            self.loop = asyncio.get_running_loop()  # (its own: closed from elsewhere through it, see sweep)

        def may(self, name) -> bool:
            return self.apps is None or name in self.apps

        async def send(self, frame):
            async with self.lock:
                await self.ws.send_json(frame)

    def keep(uid, msg) -> int:
        last[uid] = n = last.get(uid, 0) + 1
        q = kept.setdefault(uid, deque(maxlen=BUS_KEEP))
        q.append((n, time.time(), msg))
        return n

    def missed(uid, after):
        """What came after `after`: the messages, or None if some of it is no longer kept."""
        q = kept.get(uid, deque())
        now = time.time()
        while q and now - q[0][1] > BUS_SECONDS:
            q.popleft()
        if after >= last.get(uid, 0):
            return []
        if not q or q[0][0] > after + 1:
            return None
        return [(n, m) for n, _, m in q if n > after]

    def wants(x, msg) -> bool:
        """Is a message for this connection: its token for `to` (or to every app), and the kind (`at`) and browser (`device`)
        asked for, if any"""
        if msg['to'] != '*' and x.app and x.app != msg['to']:
            return False  # (a hub in another app's page)
        return (msg['to'] == '*' or x.may(msg['to'])) and (not msg.get('at') or msg['at'] == x.kind) and (not msg.get('device') or msg['device'] == x.device)

    async def deliver(uid, msg, but=None, got=None) -> int:
        """To the account's hubs and extensions (those it's for: see wants), numbered and kept for those away. `got` (a list):
        the connections it went to are put in it."""
        n = keep(uid, msg)
        for x in list(conns.get(uid, ())):
            if x is not but and wants(x, msg):
                try:
                    await x.send({'op': 'msg', 'seq': n, 'msg': msg})
                    if got is not None:
                        got.append(x)
                except Exception:
                    pass  # (gone: its own loop lets it go)
        return n

    def post(uid, msg):
        """A message from the server itself (an app's plugin, on a worker thread), to the account's hubs."""
        loop = loop_of.get('loop')
        if loop:
            loop.call_soon_threadsafe(lambda: asyncio.ensure_future(deliver(uid, msg)))

    c.bus_post = post
    c.bus_loop = lambda: loop_of.get('loop')  # (the bus's event loop, once a hub has connected: on_pages.py sends on it)

    # What the server tells its own pages live (core.notify), told to the hubs too, for the apps' pages: an app's data moved on
    # ('head', {app, head}), its shares or mailbox ('shares', 'mail'), an app's own ('tabs', say). From 'core', to that app or to
    # every app ('*'); numbered and kept as the rest, so a hub back after a drop has them too. Not what's only the server pages'.
    PAGES_ONLY = {'admin', 'me', 'accounts', 'gone'}

    def told(uids, kind, data):
        if kind in PAGES_ONLY or not conns:
            return
        to = data.get('app') if isinstance(data, dict) and isinstance(data.get('app'), str) else '*'
        for uid in uids:
            if uid in conns:
                post(uid, {'from': 'core', 'to': to, 'type': kind, 'id': secrets.token_hex(8), 'body': data if isinstance(data, dict) else {}})

    c.told.append(told)

    def sweep():
        """Each connection whose token is no more (ended, or run out): closed now, from wherever this is called (the
        end of a request that may have ended one, or the minute's look below)."""
        now = time.time()
        for uid, mine in list(conns.items()):
            for x in list(mine):
                if not db.one('select 1 from sessions where token = ? and expires_at > ? and user_id in (select id from users where disabled = 0)', x.session, now):
                    mine.discard(x)
                    try:
                        asyncio.run_coroutine_threadsafe(x.ws.close(code=4401), x.loop)
                    except RuntimeError:
                        pass  # (its loop gone: so is it)

    c.bus_sweep = sweep

    def minutely():
        while True:
            time.sleep(60)
            try:
                sweep()
            except Exception as e:
                print(f'{c.config.name}: could not look over the bus: {e}')
    threading.Thread(target=minutely, daemon=True).start()
    c.bus = {'boot': boot, 'conns': conns, 'kept': kept, 'last': last}  # (to look at: the admin page, tests)

    def checked(msg, conn) -> str | None:
        """What's wrong with a message from this connection, if anything."""
        if not isinstance(msg, dict):
            return 'msg: {from, to, type, id, body}'
        frm, to, kind, mid = msg.get('from'), msg.get('to'), msg.get('type'), msg.get('id')
        if not all(isinstance(x, str) and 0 < len(x) <= 64 for x in (frm, to, kind, mid)):
            return 'msg: from, to, type and id, each a short string'
        if frm not in c.plugins.apps or not conn.may(frm):
            return f'not from {frm}: this token is not for it'
        if to not in c.plugins.apps:
            return f'no app {to} here'
        if c.plugins.is_off(to) or c.plugins.is_off(frm):
            return f'{to if c.plugins.is_off(to) else frm} is turned off on this server'
        if msg.get('at') not in (None, 'page', 'extension') or not (msg.get('device') is None or (isinstance(msg['device'], str) and 0 < len(msg['device']) <= 64)):
            return "at: 'page' or 'extension'; device: a browser's id"
        if kind == 'reply':
            return None if isinstance(msg.get('re'), str) else 'a reply: re, the id it answers'
        if kind not in c.plugins.apps[to].caps:
            return f'{to} does not answer {kind}'
        return None

    @app.websocket('/api/core/bus')
    async def bus(ws: WebSocket):
        origin = ws.headers.get('origin', '').rstrip('/')
        if origin and origin not in c.hub_origins() and not origin.startswith(('chrome-extension://', 'moz-extension://')):
            await ws.close(code=4403)
            return
        await ws.accept()
        loop_of['loop'] = asyncio.get_running_loop()
        try:
            first = await asyncio.wait_for(ws.receive_json(), 10)
        except (asyncio.TimeoutError, WebSocketDisconnect, ValueError):
            await ws.close(code=4400)
            return
        if not isinstance(first, dict) or first.get('op') != 'auth':
            await ws.close(code=4400)
            return
        tok = str(first.get('token') or '')
        u = auth.session_user(db, tok, ip=ws.client.host if ws.client else None)  # (counts as using it: see auth.TOKEN_DAYS)
        if not u or u['session_kind'] != 'token':
            await ws.close(code=4401)
            return
        uid = u['id']
        mine = conns.setdefault(uid, set())
        if len(mine) >= BUS_CONNS:
            await ws.close(code=4429)
            return
        # (an app's extension, its token given back at <its id>.chromiumapp.org: see connect.py; else a hub's, for pages)
        given = (db.one('select client from sessions where token = ?', auth.token_hash(tok)) or {'client': ''})['client'] or ''
        kind = 'extension' if given.endswith('.chromiumapp.org') else 'page'
        device = first.get('device') if isinstance(first.get('device'), str) and 0 < len(first['device']) <= 64 else ''
        page_app = first.get('app') if kind == 'page' and isinstance(first.get('app'), str) and first['app'] in c.plugins.apps else ''
        conn = Conn(ws, u, json.loads(u['session_apps']) if u['session_apps'] else None, auth.token_hash(tok), kind, device, page_app)
        mine.add(conn)
        try:
            await conn.send({'op': 'hello', 'conn': conn.id, 'user': u['username'], 'boot': boot, 'seq': last.get(uid, 0), 'apps': c.plugins.caps(), 'kind': kind, 'device': device})
            # (coming back: what it missed, or that it can't be made up)
            if 'after' in first:
                after = first.get('after')
                back = missed(uid, after) if first.get('boot') == boot and isinstance(after, int) else None
                if back is None:
                    await conn.send({'op': 'reset'})
                for n, m in back or []:
                    if wants(conn, m):
                        await conn.send({'op': 'msg', 'seq': n, 'msg': m})
            while True:
                raw = await ws.receive_text()
                # (the token ended meanwhile (the account page, the admin's, a new password): closed)
                if not db.one('select 1 from sessions where token = ? and expires_at > ?', conn.session, time.time()):
                    await ws.close(code=4401)
                    return
                try:
                    frame = strict_json.loads(raw) if len(raw) <= MAX_FRAME else None
                except ValueError:
                    frame = None
                if not isinstance(frame, dict):
                    await conn.send({'op': 'error', 'error': 'not a frame (JSON, an op, 256 KB at most)'})
                    continue
                op = frame.get('op')
                if op == 'ping':
                    await conn.send({'op': 'pong'})
                    continue
                if op == 'used':
                    conn.used = time.monotonic()
                    continue
                if op != 'send':
                    await conn.send({'op': 'error', 'error': f'no such op: {op!r}'})
                    continue
                msg = frame.get('msg')
                why = checked(msg, conn)
                mid = msg.get('id') if isinstance(msg, dict) else None
                if why:
                    await conn.send({'op': 'error', 'id': mid, 'error': why})
                    continue
                msg = {k: msg[k] for k in ('from', 'to', 'type', 'id', 'body', 're', 'at', 'device') if k in msg}
                to = c.plugins.apps[msg['to']]
                if msg['type'] != 'reply' and msg['type'] in to.answers:  # (the app's plugin answers at once)
                    try:
                        user = db.one('select * from users where id = ?', uid)
                        got = await run_in_threadpool(c.plugins.ask, msg['to'], msg['type'], user, msg.get('body') or {}, msg['from'])
                        await conn.send({'op': 'answer', 'id': mid, 'body': got})
                    except (CapError, ValueError, TypeError) as e:
                        await conn.send({'op': 'error', 'id': mid, 'error': str(e)})
                    except Exception as e:
                        print(f'{c.config.name}: {msg["to"]} failed on {msg["type"]}: {e}')
                        await conn.send({'op': 'error', 'id': mid, 'error': f'{msg["to"]} failed on it'})
                    continue
                got = []
                n = await deliver(uid, msg, but=conn, got=got)
                await conn.send({'op': 'sent', 'id': mid, 'seq': n, 'got': len(got)})
        except WebSocketDisconnect:
            pass
        finally:
            mine.discard(conn)
            if not mine:
                conns.pop(uid, None)
