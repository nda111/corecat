"""The bus (routes/bus.py): a hub's WebSocket with its token; messages between apps (a plugin's answer, or passed on
to the account's other hubs), caps, the token's apps, and coming back after a drop (what was missed, or reset).
Run: uv run python tests/test_bus.py"""
import os, sys, tempfile, base64, hashlib, secrets
from urllib.parse import parse_qs, urlsplit
os.environ.setdefault('CORECAT_NO_UPDATES', '1'); os.environ.setdefault('CORECAT_NO_DIALOG', '1'); os.environ.setdefault('CORECAT_NO_TAILSCALE', '1'); os.environ.setdefault('CORECAT_NO_MDNS', '1')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from corecat import config as C
from corecat.server import create_app
from plugins import bibcat_like, tabcat_like

failed = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: failed.append(msg)

HUB = 'https://hubcat.ghyeok.com'
app = create_app(C.load(tempfile.mkdtemp()), apps=[tabcat_like.app, bibcat_like.app])
c = TestClient(app, follow_redirects=False, client=('127.0.0.1', 50000))
c.post('/api/core/setup', json={'username': 'boss', 'password': 'correct horse'})
c.post('/api/core/admin/users', json={'username': 'ann', 'password': 'annpass99'})

def token_for(username, password, apps=''):
    b = TestClient(app, follow_redirects=False, client=('192.0.2.30', secrets.randbelow(60000)))
    b.post('/api/core/login', json={'username': username, 'password': password})
    v = secrets.token_urlsafe(48)
    ch = base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).rstrip(b'=').decode()
    url = b.post('/api/core/connect', json={'return': f'{HUB}/connected', 'state': '', 'challenge': ch, 'apps': apps}).json()['url']
    code = parse_qs(urlsplit(url).query)['code'][0]
    return TestClient(app).post('/api/core/token', json={'code': code, 'verifier': v}, headers={'Origin': HUB}).json()['token'], b

boss_tok, _ = token_for('boss', 'correct horse')
boss_tok2, _ = token_for('boss', 'correct horse')
bib_tok, _ = token_for('boss', 'correct horse', apps='bibcat')
ann_tok, _ = token_for('ann', 'annpass99')

def connect(tok, **kw):
    ws = c.websocket_connect('/api/core/bus', headers={'origin': HUB}).__enter__()
    ws.send_json({'op': 'auth', 'token': tok, **kw})
    return ws, ws.receive_json()

def closed_with(fn):
    try:
        fn()
    except WebSocketDisconnect as e:
        return e.code
    return None

# ---------- getting on ----------
def evil():
    with c.websocket_connect('/api/core/bus', headers={'origin': 'https://evil.example'}) as ws:
        ws.receive_json()
check(closed_with(evil) == 4403, 'from a page of another site: closed (4403)')
def no_token():
    with c.websocket_connect('/api/core/bus', headers={'origin': HUB}) as ws:
        ws.send_json({'op': 'auth', 'token': 'nonsense'}); ws.receive_json()
check(closed_with(no_token) == 4401, 'a token there is none of: closed (4401)')
def cookie_as_token():
    b = TestClient(app, client=('192.0.2.31', 1)); b.post('/api/core/login', json={'username': 'ann', 'password': 'annpass99'})
    with c.websocket_connect('/api/core/bus', headers={'origin': HUB}) as ws:
        ws.send_json({'op': 'auth', 'token': b.cookies.get('corecat_session')}); ws.receive_json()
check(closed_with(cookie_as_token) == 4401, "a browser's sign-in as the token: closed")
def not_auth():
    with c.websocket_connect('/api/core/bus', headers={'origin': HUB}) as ws:
        ws.send_json({'op': 'send'}); ws.receive_json()
check(closed_with(not_auth) == 4400, 'not auth first: closed (4400)')

a1, hello = connect(boss_tok)
check(hello['op'] == 'hello' and hello['user'] == 'boss' and hello['seq'] == 0 and hello['apps'] == {'tabcat': ['open'], 'bibcat': ['add', 'search']} and hello['boot'],
      f'on: hello, who, the last number, the apps and what each answers ({hello})')
a1.send_json({'op': 'ping'})
check(a1.receive_json() == {'op': 'pong'}, 'ping: pong (a hub back on screen, making sure)')
a1.send_text('{"op": "ping", "x": NaN}')
said = a1.receive_json()
a1.send_text('{"op": "ping", "x": 1e400}')
said2 = a1.receive_json()
a1.send_json({'op': 'ping'})
check(said['op'] == 'error' and said2['op'] == 'error' and a1.receive_json() == {'op': 'pong'}, 'a frame with NaN or 1e400: not a frame (JSON as a browser has it), the bus still on')
a2, _ = connect(boss_tok2)   # (the account's other hub: another browser, say)
b1, _ = connect(bib_tok)     # (a hub with a token for bibcat only)
n1, _ = connect(ann_tok)     # (another account's)

# ---------- a plugin's answer ----------
a1.send_json({'op': 'send', 'msg': {'from': 'tabcat', 'to': 'bibcat', 'type': 'add', 'id': 'm1', 'body': {'works': [{'title': 'Cats'}]}}})
r = a1.receive_json()
check(r == {'op': 'answer', 'id': 'm1', 'body': {'added': 1}}, f"tabcat asks bibcat 'add': bibcat's plugin answers at once ({r})")
a1.send_json({'op': 'send', 'msg': {'from': 'tabcat', 'to': 'bibcat', 'type': 'search', 'id': 'm2', 'body': {'q': 'cat'}}})
check(a1.receive_json()['body'] == {'works': [{'title': 'Cats'}]}, "and 'search' finds it: the account's own")
n1.send_json({'op': 'send', 'msg': {'from': 'tabcat', 'to': 'bibcat', 'type': 'search', 'id': 'm3', 'body': {'q': 'cat'}}})
check(n1.receive_json()['body'] == {'works': []}, "another account's search: not boss's")
a1.send_json({'op': 'send', 'msg': {'from': 'tabcat', 'to': 'bibcat', 'type': 'add', 'id': 'm4', 'body': {'works': 'x'}}})
r = a1.receive_json()
check(r['op'] == 'error' and r['id'] == 'm4' and 'works' in r['error'], 'the plugin turning it down: said so')

# ---------- passed on: to the account's other hubs ----------
a1.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'open', 'id': 'm5', 'body': {'url': 'https://a.example/'}}})
r = a1.receive_json()
check(r['op'] == 'answer', "tabcat's plugin answers 'open' itself (no page needed)")
# (a cap with no plugin answer: passed on to pages, through the hubs)
tabcat_like.app.caps = ('open', 'focus')
a1.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'm6', 'body': {'tab': 3}}})
sent = a1.receive_json()
got = a2.receive_json()
check(sent == {'op': 'sent', 'id': 'm6', 'seq': 1, 'got': 1} and got == {'op': 'msg', 'seq': 1, 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'm6', 'body': {'tab': 3}}},
      f"no plugin answer: passed on, numbered, to the account's other hub ({sent}, {got})")
a2.send_json({'op': 'send', 'msg': {'from': 'tabcat', 'to': 'bibcat', 'type': 'reply', 'id': 'r6', 're': 'm6', 'body': {'ok': True}}})
check(a2.receive_json() == {'op': 'sent', 'id': 'r6', 'seq': 2, 'got': 2}, "a page's reply: passed on as well (to the hub that asked, and the bibcat-only one)")
got = a1.receive_json()
check(got['msg']['type'] == 'reply' and got['msg']['re'] == 'm6' and got['seq'] == 2, 'back to the hub that asked')
b_got = b1.receive_json()
check(b_got['seq'] == 2 and b_got['msg']['to'] == 'bibcat', "the bibcat-only hub: the reply to bibcat, not the message to tabcat before it")

# ---------- refused ----------
for msg, why, what in (({'from': 'tabcat', 'to': 'bibcat', 'type': 'delete', 'id': 'e1'}, 'does not answer', 'a type not among its caps'),
                       ({'from': 'tabcat', 'to': 'nobody', 'type': 'add', 'id': 'e2'}, 'no app', 'no such app'),
                       ({'from': 'tabcat', 'to': 'bibcat', 'type': 'reply', 'id': 'e3'}, 're', 'a reply without re'),
                       ({'from': 'tabcat', 'to': 'bibcat', 'id': 'e4'}, 'short string', 'no type')):
    a1.send_json({'op': 'send', 'msg': msg})
    r = a1.receive_json()
    check(r['op'] == 'error' and why in r['error'], f'{what}: refused ({r})')
b1.send_json({'op': 'send', 'msg': {'from': 'tabcat', 'to': 'bibcat', 'type': 'add', 'id': 'e5', 'body': {'works': []}}})
r = b1.receive_json()
check(r['op'] == 'error' and 'not for it' in r['error'], 'from an app its token is not for: refused')
a1.send_json({'op': 'dance'})
check(a1.receive_json()['op'] == 'error', 'no such op: said so')
a1.send_text('x' * (300 * 1024))
check(a1.receive_json()['op'] == 'error', 'a frame too large: refused, the connection kept')

# ---------- coming back ----------
boot = hello['boot']
a1.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'm7', 'body': {}}}); a1.receive_json()   # seq 3
a2.close()
a1.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'm8', 'body': {}}}); a1.receive_json()   # seq 4 (a2 away)
a1.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'm9', 'body': {}}}); a1.receive_json()   # seq 5
a3, h3 = connect(boss_tok2, boot=boot, after=3)
missed = [a3.receive_json(), a3.receive_json()]
check(h3['seq'] == 5 and [(m['seq'], m['msg']['id']) for m in missed] == [(4, 'm8'), (5, 'm9')], f'back, having had up to 3: sent 4 and 5, what it missed ({missed})')
a4, h4 = connect(boss_tok2, boot='another-run', after=3)
check(a4.receive_json() == {'op': 'reset'}, 'back from before the server started again: reset (its numbers mean nothing now)')
import corecat.routes.bus as B
a1.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'm10', 'body': {}}}); a1.receive_json()
a5, _ = connect(boss_tok2, boot=boot, after=5)
check(a5.receive_json()['msg']['id'] == 'm10', '(sent what came since)')
# (too long away: older than kept)
kept = app.state.core.bus['kept']
uid = next(iter(kept))
kept[uid] = B.deque([(n, at - 2 * B.BUS_SECONDS, m) for n, at, m in kept[uid]], maxlen=B.BUS_KEEP)
a6, _ = connect(boss_tok2, boot=boot, after=2)
check(a6.receive_json() == {'op': 'reset'}, 'back after longer than kept: reset')
a7, h7 = connect(boss_tok2, boot=boot, after=h3['seq'] + 1)
a7.send_json({'op': 'ping'})
check(a7.receive_json() == {'op': 'pong'}, 'back having missed nothing: nothing sent but what it asks')

# ---------- the token ended: off the bus ----------
tid = next(s['id'] for s in TestClient(app, client=('127.0.0.1', 50000), cookies=c.cookies).get('/api/core/me/sessions').json()['sessions'] if s['kind'] == 'token')
c.delete(f'/api/core/me/sessions/{tid}')
victims = []
for ws, tok in ((a1, boss_tok), (a3, boss_tok2), (b1, bib_tok)):
    from corecat import auth as A
    if A.token_hash(tok)[:16] == tid:
        victims.append(ws)
v = victims[0]
def drain(ws):  # (what's told on the bus meanwhile (tabs, say), then the close)
    while True:
        ws.receive_json()
check(closed_with(lambda: drain(v)) == 4401, 'its token ended (from the account page): closed at once, nothing sent by it (4401)')
# (a new password: every token of the account ended, its connections closed with them)
ann_ws, _ = connect(ann_tok)
ann_b = TestClient(app, follow_redirects=False, client=('192.0.2.40', 1)); ann_b.post('/api/core/login', json={'username': 'ann', 'password': 'annpass99'})
ann_b.post('/api/core/me/password', json={'current': 'annpass99', 'new': 'annpass100'})
check(closed_with(lambda: drain(ann_ws)) == 4401, 'a new password: closed at once')
# (the account turned off by the admin: closed too)
ben_tok, _ = token_for('boss', 'correct horse')
c.post('/api/core/admin/users', json={'username': 'cal', 'password': 'calpass99'})
cal_tok, _ = token_for('cal', 'calpass99')
cal_ws, _ = connect(cal_tok)
cal_id = next(u['id'] for u in c.get('/api/core/admin/users').json()['users'] if u['username'] == 'cal')
c.patch(f'/api/core/admin/users/{cal_id}', json={'disabled': True})
check(closed_with(lambda: drain(cal_ws)) == 4401, 'the account turned off: closed at once')
tabcat_like.app.caps = ('open',)

# ---------- what the server tells its pages live, told on the bus too (an app's data moved on: head) ----------
dan_tok, dan_b = token_for('boss', 'correct horse')
dan_bib, _ = token_for('boss', 'correct horse', apps='bibcat')
w1, h1 = connect(dan_tok)
w2, _ = connect(dan_bib)
def next_core(ws, kind, wait=5):
    import threading
    out = []
    def read():
        while True:
            f = ws.receive_json()
            if f.get('op') == 'msg' and f['msg']['from'] == 'core' and f['msg']['type'] == kind:
                out.append(f); return
    th = threading.Thread(target=read, daemon=True); th.start(); th.join(wait)
    return out[0] if out else None
dan_b.post('/api/tabcat/sync/ops', json={'device': 'd', 'ops': [{'id': 'h-1', 'body': {'a': 1}}]})
got = next_core(w1, 'head')
check(got and got['msg']['to'] == 'tabcat' and got['msg']['body']['app'] == 'tabcat' and got['msg']['body']['head'] >= 1 and got['seq'] > 0,
      f"a change to tabcat's data: told on the bus, from core, to tabcat, numbered ({got and got['msg']})")
dan_b.post('/api/bibcat/sync/ops', json={'device': 'd', 'ops': [{'id': 'h-2', 'body': {'b': 1}}]})
got2 = next_core(w2, 'head')
check(got2 and got2['msg']['body']['app'] == 'bibcat', "the bibcat-only hub: bibcat's, not tabcat's before it")
ws_ = dan_b.post('/api/bibcat/sync/shares', json={'root': 'w9', 'body': {'workspaces': [{'id': 'w9'}]}})
got3 = next_core(w2, 'shares')
check(ws_.status_code == 200 and got3 and got3['msg']['to'] == 'bibcat' and got3['msg']['body'] == {'app': 'bibcat', 'share': ws_.json()['id'], 'head': 0},
      f"shares changed: told to that app's hub, which share and how far ({got3 and got3['msg']})")
dan_b.put('/api/core/me/name', json={'name': 'Dan'})
check(next_core(w1, 'me', 1.5) is None, "what's only for the server's pages (me, admin): not on the bus")

# ---------- to an app's extension, or to one browser (at, device) ----------
TABCAT_EXT = 'ojkddimicblompbmfelkfocpgmeflaib'  # (tabcat's extension, known by default)
def ext_token():
    b = TestClient(app, follow_redirects=False, client=('192.0.2.60', secrets.randbelow(60000)))
    b.post('/api/core/login', json={'username': 'boss', 'password': 'correct horse'})
    v = secrets.token_urlsafe(48)
    ch = base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).rstrip(b'=').decode()
    url = b.post('/api/core/connect', json={'return': f'https://{TABCAT_EXT}.chromiumapp.org/connected', 'state': '', 'challenge': ch}).json()['url']
    code = parse_qs(urlsplit(url).query)['code'][0]
    return TestClient(app).post('/api/core/token', json={'code': code, 'verifier': v}, headers={'Origin': f'chrome-extension://{TABCAT_EXT}'}).json()['token']
def ext_connect(tok, device):
    ws = c.websocket_connect('/api/core/bus', headers={'origin': f'chrome-extension://{TABCAT_EXT}'}).__enter__()
    ws.send_json({'op': 'auth', 'token': tok, 'device': device})
    return ws, ws.receive_json()
import queue, threading, time
readers = {}
def frames(ws):
    """One reader per connection, its frames into a queue (a reader left waiting would swallow the next one)."""
    if id(ws) not in readers:
        q = queue.Queue()
        def read():
            try:
                while True: q.put(ws.receive_json())
            except Exception:
                q.put(None)
        threading.Thread(target=read, daemon=True).start()
        readers[id(ws)] = q
    return readers[id(ws)]
def next_frame(ws, op, wait=2.0, test=lambda f: True):
    q, end = frames(ws), time.time() + wait
    while time.time() < end:
        try:
            f = q.get(timeout=max(.05, end - time.time()))
        except queue.Empty:
            return None
        if f is None:
            return None
        if f.get('op') == op and test(f):
            return f
    return None
def next_msg(ws, wait=2.0):
    f = next_frame(ws, 'msg', wait, lambda f: f['msg']['from'] != 'core')
    return f and f['msg']
tabcat_like.app.caps = ('open', 'focus')
etok = ext_token()
e1, he1 = ext_connect(etok, 'pc1')
e2, he2 = ext_connect(etok, 'pc2')
pg, hpg = connect(token_for('boss', 'correct horse')[0], device='pc1')
asker, _ = connect(token_for('boss', 'correct horse', apps='bibcat')[0])  # (bibcat's page)
check(he1['kind'] == 'extension' and he1['device'] == 'pc1' and hpg['kind'] == 'page', f"the server knows which is the extension (by its token), and each says its browser ({he1['kind']}, {hpg['kind']})")
# (which of them a message reaches (at, device): in extension/test/e2e.py, against a real server, one event loop; the test client
# here runs each WebSocket on a loop of its own)
asker.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 't4', 'at': 'robot'}})
r = next_frame(asker, 'error')
check(r and 'at:' in r['error'], f'at: only page or extension ({r})')
e1.send_json({'op': 'send', 'msg': {'from': 'tabcat', 'to': 'bibcat', 'type': 'add', 'id': 't5', 'body': {'works': [{'title': 'From the extension'}]}}})
r = next_frame(e1, 'answer')
check(r == {'op': 'answer', 'id': 't5', 'body': {'added': 1}}, f'the extension asks another app (its plugin answers) ({r})')

# ---------- a hub says whose page it's in (1.3.0): only that app's messages; none there: said at once ----------
c.post('/api/core/admin/users', json={'username': 'dee', 'password': 'deepass99'})
dee_tok, _ = token_for('dee', 'deepass99')
d_bib, _ = connect(dee_tok, app='bibcat')   # (the hub in a bibcat page: not tabcat's)
d_ask, _ = connect(dee_tok, app='bibcat')   # (another bibcat page, asking)
d_ask.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'd1', 'body': {}}})
r = next_frame(d_ask, 'sent')
check(r and r['got'] == 0, f"no page of tabcat open (the account's other hub is in bibcat's page): sent to no one, said so ({r})")
check(next_msg(d_bib, .5) is None, "the hub in bibcat's page isn't sent tabcat's message")
d_tab, _ = connect(dee_tok, app='tabcat')   # (a tabcat page opened)
d_ask.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'd2', 'body': {}}})
r = next_frame(d_ask, 'sent')
m = next_msg(d_tab)
check(r and r['got'] == 1 and m and m['id'] == 'd2', f"a tabcat page open: sent to it ({r}, {m})")
d_old, _ = connect(dee_tok)   # (an older hub, not saying: every app's it may)
d_ask.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'd3', 'body': {}}})
r = next_frame(d_ask, 'sent')
check(r and r['got'] == 2, f'an older hub, which says no app: still sent it ({r})')
# ---------- an app turned off by an admin (1.5.0): not among the apps, and the bus doesn't route to it ----------
c.put('/api/core/admin/apps/bibcat', json={'on': False})
d_ask.send_json({'op': 'send', 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'd4', 'body': {}}})
r = next_frame(d_ask, 'error')
check(r and 'turned off' in r['error'], f'from an app turned off: refused ({r})')
d_tab.send_json({'op': 'send', 'msg': {'from': 'tabcat', 'to': 'bibcat', 'type': 'add', 'id': 'd5', 'body': {'works': []}}})
r = next_frame(d_tab, 'error')
check(r and 'turned off' in r['error'], f'to an app turned off: refused ({r})')
c.put('/api/core/admin/apps/bibcat', json={'on': True})
tabcat_like.app.caps = ('open',)

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
