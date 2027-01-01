"""core.fetch (1.13.0): only the public internet, checked after the name is looked up and on each redirect, the connection made to
the very address checked; a size cap and a time limit; corecat's own User-Agent and only some headers; the file's name.
Offline: a local server stands for the internet, with fetch.public told that 127.0.0.1 is public and nothing else on this machine.
Run: uv run python tests/test_fetch.py"""
import sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

fails = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond:
        fails.append(msg)


from corecat import config as C, fetch as F
from corecat.server import create_app

heard = []


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        heard.append((self.path, dict(self.headers)))
        p = self.path
        if p == '/ok':
            self._send(200, b'hello', 'text/plain; charset=utf-8')
        elif p == '/named':
            self._send(200, b'%PDF', 'application/pdf', {'Content-Disposition': "attachment; filename*=UTF-8''%EB%85%BC%EB%AC%B8.pdf"})
        elif p == '/plain-named':
            self._send(200, b'x', 'application/pdf', {'Content-Disposition': 'attachment; filename="../../etc/a b.pdf"'})
        elif p == '/papers/c.pdf':
            self._send(200, b'c', 'application/pdf')
        elif p == '/missing':
            self._send(429, b'no', 'text/plain', {'Retry-After': '120', 'Set-Cookie': 'a=b'})
        elif p == '/to-ok':
            self._send(302, b'', 'text/plain', {'Location': '/ok'})
        elif p == '/to-private':
            self._send(302, b'', 'text/plain', {'Location': f'http://127.0.0.2:{port}/ok'})
        elif p == '/loop':
            self._send(302, b'', 'text/plain', {'Location': '/loop'})
        elif p == '/big':
            self._send(200, b'x' * 5000, 'application/octet-stream')
        elif p == '/big-unsaid':
            self.send_response(200)
            self.send_header('Content-Type', 'application/octet-stream')
            self.end_headers()
            for _ in range(10):
                self.wfile.write(b'y' * 1000)
        elif p == '/slow':
            self.send_response(200)
            self.send_header('Content-Type', 'text/plain')
            self.end_headers()
            for _ in range(30):
                self.wfile.write(b'.')
                self.wfile.flush()
                time.sleep(0.1)
        else:
            self._send(404, b'', 'text/plain')

    def _send(self, status, body, type, more=None):
        self.send_response(status)
        self.send_header('Content-Type', type)
        self.send_header('Content-Length', str(len(body)))
        for k, v in (more or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)


srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{port}'

# ---------- what is never fetched (the real check) ----------
for ip in ('127.0.0.1', '10.0.0.1', '192.168.1.1', '172.16.0.1', '100.64.0.1', '169.254.169.254', '0.0.0.0', '224.0.0.1', '255.255.255.255',
           '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::1', '::'):
    check(not F.public(ip), f'not public: {ip}')
for ip in ('8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'):
    check(F.public(ip), f'public: {ip}')


def err(fn):
    try:
        fn()
    except F.FetchError as e:
        return e
    except ValueError as e:
        return e
    return None


for url in (f'{base}/ok', f'http://localhost:{port}/ok', f'http://[::1]:{port}/ok', f'http://127.1:{port}/ok'):
    e = err(lambda: F.fetch(url))
    check(isinstance(e, F.FetchError) and e.code == 'not-allowed', f'this machine: not fetched ({url}: {getattr(e, "code", e)})')
check(not heard, 'none of those reached the server')
for url in ('ftp://example.com/x', 'file:///etc/passwd', 'http://user:pw@example.com/', 'javascript:alert(1)', 'http:///x', 'http://example.com:99999/'):
    e = err(lambda: F.fetch(url))
    check(isinstance(e, F.FetchError) and e.code == 'bad-url', f'not an address it fetches: {url} ({getattr(e, "code", e)})')
for kw in ({'headers': {'Cookie': 'a=b'}}, {'headers': {'Host': 'x'}}, {'headers': {'User-Agent': 'me'}}, {'headers': {'Accept': 'a\r\nX: y'}},
           {'most': 0}, {'most': F.MOST_ASKED + 1}, {'seconds': 0}, {'seconds': 999}):
    check(isinstance(err(lambda: F.fetch('https://example.com/', **kw)), ValueError), f'refused before fetching: {kw}')

# ---------- this machine's 127.0.0.1 standing for the internet ----------
real = F.public
F.public = lambda ip: ip == '127.0.0.1'
got = F.fetch(f'{base}/ok', headers={'Accept': 'text/plain'}, app='bibcat')
hd = got.pop('headers')
check(got == {'status': 200, 'type': 'text/plain', 'bytes': b'hello', 'url': f'{base}/ok', 'name': 'ok'} and hd.get('content-length') == '5', f'fetched: {got}')
h = heard[-1][1]
check(h.get('User-Agent') == f'corecat/{F.__version__} (+bibcat)' and h.get('Accept') == 'text/plain' and h.get('Accept-Encoding') == 'identity'
      and h.get('Host') == f'127.0.0.1:{port}' and 'Cookie' not in h, f"corecat's own User-Agent, the app's name in it, the headers asked ({h})")
ms = F.fetch(f'{base}/missing')
check(ms['status'] == 429 and ms['headers'].get('retry-after') == '120' and 'set-cookie' not in ms['headers'],
      "a 429: given back, not raised, its headers with it (Retry-After), never a cookie")
check(F.fetch(f'{base}/named')['name'] == '논문.pdf', "the name: Content-Disposition's filename*")
check(F.fetch(f'{base}/plain-named')['name'] == 'a b.pdf', "... its filename, never a path")
check(F.fetch(f'{base}/papers/c.pdf')['name'] == 'c.pdf', "... else the address's last part")
r = F.fetch(f'{base}/to-ok')
check(r['url'] == f'{base}/ok' and r['bytes'] == b'hello', 'a redirect: followed, the last address said')
n = len(heard)
e = err(lambda: F.fetch(f'{base}/to-private'))
check(isinstance(e, F.FetchError) and e.code == 'not-allowed' and len(heard) == n + 1, 'a redirect to an address not public: checked again, not followed')
e = err(lambda: F.fetch(f'{base}/loop'))
check(isinstance(e, F.FetchError) and e.code == 'too-many-redirects', f'redirects without end: stopped ({getattr(e, "code", e)})')
e = err(lambda: F.fetch(f'{base}/big', most=1000))
check(isinstance(e, F.FetchError) and e.code == 'too-big', 'past most, said up front: too-big')
e = err(lambda: F.fetch(f'{base}/big-unsaid', most=4000))
check(isinstance(e, F.FetchError) and e.code == 'too-big', 'past most, as it is read: too-big')
t0 = time.monotonic()
e = err(lambda: F.fetch(f'{base}/slow', seconds=1))
check(isinstance(e, F.FetchError) and e.code == 'timeout' and time.monotonic() - t0 < 2.5, f'past seconds: timeout, in about that time ({time.monotonic() - t0:.1f}s)')
F.public = real

# ---------- on core, for the apps; a plain attribute ----------
app = create_app(C.load(tempfile.mkdtemp()), apps=[])
core = app.state.core
check(core.fetch is F.fetch and core.FetchError is F.FetchError, 'core.fetch: the same, for every app')
core.fetch = lambda url, **kw: {'status': 200, 'type': 'text/plain', 'bytes': b'test', 'url': url, 'name': 'x'}
check(core.fetch('https://example.com/')['bytes'] == b'test', 'core.fetch: a test may put its own in its place')

srv.shutdown()
print('\nall passed' if not fails else f'\n{len(fails)} failed')
sys.exit(1 if fails else 0)
