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
check(sent == {'op': 'sent', 'id': 'm6', 'seq': 1} and got == {'op': 'msg', 'seq': 1, 'msg': {'from': 'bibcat', 'to': 'tabcat', 'type': 'focus', 'id': 'm6', 'body': {'tab': 3}}},
      f"no plugin answer: passed on, numbered, to the account's other hub ({sent}, {got})")
a2.send_json({'op': 'send', 'msg': {'from': 'tabcat', 'to': 'bibcat', 'type': 'reply', 'id': 'r6', 're': 'm6', 'body': {'ok': True}}})
check(a2.receive_json() == {'op': 'sent', 'id': 'r6', 'seq': 2}, "a page's reply: passed on as well")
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
v.send_json({'op': 'ping'})
check(closed_with(lambda: v.receive_json()) == 4401, 'its token ended (from the account page): closed at its next frame (4401)')
tabcat_like.app.caps = ('open',)

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
