"""The server's own site (site.py): the hub's and the apps' pages at addresses of the server's, told apart by the address asked
(Host, X-Forwarded-Host); site.json; the config's checks; the hub one of the hubs; the server's own address beside them.

Run: uv run python tests/test_site.py"""
import json
import os
import pathlib
import subprocess
import sys
import tempfile

os.environ.setdefault('CORECAT_NO_UPDATES', '1')
os.environ.setdefault('CORECAT_NO_MDNS', '1')
os.environ.setdefault('CORECAT_NO_TAILSCALE', '1')
sys.path.insert(0, str(pathlib.Path(__file__).parent))

from fastapi.testclient import TestClient  # noqa: E402

from corecat import App, config as C, site as S, tailscale  # noqa: E402
from corecat.server import create_app  # noqa: E402
from plugins import bibcat_like, tabcat_like  # noqa: E402

failed = []


def check(ok, what):
    print(('PASS ' if ok else 'FAIL ') + what, flush=True)
    if not ok:
        failed.append(what)


def build(files: dict) -> pathlib.Path:
    """A built site, its files"""
    root = pathlib.Path(tempfile.mkdtemp())
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(text if isinstance(text, bytes) else text.encode())
    return root


HUB_WEB = build({'index.html': '<!doctype html><title>front</title>', 'hub/index.html': '<!doctype html><title>hub iframe</title>',
                 'connect/index.html': '<title>connect</title>', 'assets/hub-1a2b.js': 'export const x = 1;\n' * 200, '404.html': '<title>gone</title>',
                 'site.webmanifest': '{}'})
TABCAT_WEB = build({'index.html': '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"><title>tabcat</title>',
                    'privacy.html': '<title>privacy</title>', 'assets/app-9z.css': 'body{}'})
secret = pathlib.Path(tempfile.mkdtemp()) / 'secret.txt'
secret.write_text('not for the web')
tabcat_like.app.web = TABCAT_WEB
pdfcat = App(name='pdfcat', version='2.0.0.dev0', caps=['open'])  # (its plugin carries no pages)
APPS = [tabcat_like.app, bibcat_like.app, pdfcat]

HUB, TAB, PDF = 'https://hub.example.com', 'https://tabcat.example.com', 'https://pdfcat.example.com'
SERVER = 'https://cats.example.com'


def server(**kw):
    cfg = C.load(tempfile.mkdtemp(), **kw)
    return TestClient(create_app(cfg, apps=APPS), follow_redirects=False, client=('127.0.0.1', 1))


def at(client, host, path, method='GET', **kw):
    return client.request(method, path, headers={'host': host, **kw.pop('headers', {})}, **kw)


# ---------- off: as before ----------
off = server()
check(off.get('/_corecat/site.json').status_code == 404 and at(off, 'hub.example.com', '/api/core/server').status_code == 200,
      'no site said: no site.json, and any address is the server (its API)')

# ---------- on ----------
on = server(site_hub=HUB + '/', site_apps=(f'tabcat={TAB}', f'pdfcat={PDF}'), hub_web=str(HUB_WEB), public_url=SERVER)
r = at(on, 'hub.example.com', '/')
check(r.status_code == 200 and b'<title>front</title>' in r.content and r.headers['cache-control'] == 'no-cache', "the hub's address: the hub's front page")
r = at(on, 'hub.example.com', '/hub/')
csp = r.headers.get('content-security-policy', '')
check(b'hub iframe' in r.content and csp == f"frame-ancestors 'self' {TAB} {PDF}" and 'x-frame-options' not in r.headers,
      f"its iframe page (/hub/), framed by the site's apps only ({csp})")
r = at(on, 'hub.example.com', '/connect?back=x')
check(r.status_code == 308 and r.headers['location'] == '/connect/?back=x', 'a folder asked without its last /: sent there, the query kept')
r = at(on, 'hub.example.com', '/assets/hub-1a2b.js', headers={'accept-encoding': 'gzip'})
check(r.status_code == 200 and r.headers['content-type'].startswith('text/javascript') and 'immutable' in r.headers['cache-control']
      and r.headers.get('content-encoding') == 'gzip' and r.headers.get('x-content-type-options') == 'nosniff',
      "a build's file named by its content: kept a year, as JavaScript, gzipped")
check(at(on, 'hub.example.com', '/site.webmanifest').headers['content-type'].startswith('application/manifest+json'), 'a manifest, as one')
r = at(on, 'hub.example.com', '/no/such/page')
check(r.status_code == 404 and b'gone' in r.content, "a page that isn't there: the build's own 404.html")
for bad in ('/../' + secret.name, '/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fetc/passwd'):
    r = at(on, 'hub.example.com', bad)
    check(r.status_code == 404 and b'not for the web' not in r.content and b'root:' not in r.content, f'nothing outside the build ({bad})')
check(at(on, 'hub.example.com', '/', 'POST').status_code == 405, 'only GET (and HEAD) at a site address')
check(at(on, 'hub.example.com', '/', 'HEAD').status_code == 200, '(HEAD too)')
r = at(on, 'hub.example.com', '/api/core/server')
check(r.status_code == 404 and b'"version"' not in r.content, "the server's API: not at the hub's address")
check(at(on, 'hub.example.com', '/login').status_code == 404, "nor the server's own pages")

r = at(on, 'tabcat.example.com', '/')
check(r.status_code == 200 and b'<title>tabcat</title>' in r.content and b'Content-Security-Policy' in r.content
      and r.headers.get('content-security-policy') == "frame-ancestors 'self'", "an app's address: its plugin's build, its own CSP as built, framed by none")
check(at(on, 'tabcat.example.com', '/privacy').content == b'<title>privacy</title>', '/privacy for privacy.html, as static hosts have it')
r = at(on, 'tabcat.example.com', '/no-such')
check(r.status_code == 404 and r.content == b'not here', 'no 404.html in the build: a plain 404')
r = at(on, 'pdfcat.example.com', '/')
check(r.status_code == 404 and b"can't be opened at this address" in r.content and b'pdfcat.ghyeok.com' in r.content,
      "an app of the site whose plugin has no pages: said so, and where it opens")

# an app whose pages may be framed anywhere (pdfcat's viewer, in a PDF's own tab, file: ones too): no frame-ancestors for them; the
# hub's and the other apps' as they were, its API as ever
pdfcat.web, pdfcat.framed = build({'index.html': '<!doctype html><title>pdfcat</title>'}), True
framed = server(site_hub=HUB + '/', site_apps=(f'tabcat={TAB}', f'pdfcat={PDF}'), hub_web=str(HUB_WEB), public_url=SERVER)
r = at(framed, 'pdfcat.example.com', '/')
check(r.status_code == 200 and b'<title>pdfcat</title>' in r.content and 'content-security-policy' not in r.headers and 'x-frame-options' not in r.headers
      and r.headers.get('x-content-type-options') == 'nosniff', "an app framed anywhere (App(framed=True)): its pages with no frame-ancestors")
check(at(framed, 'tabcat.example.com', '/').headers.get('content-security-policy') == "frame-ancestors 'self'"
      and at(framed, 'pdfcat.example.com', '/api/core/server').status_code == 404 and at(framed, 'hub.example.com', '/hub/').headers.get('content-security-policy') == f"frame-ancestors 'self' {TAB} {PDF}", "the others' as they were")
pdfcat.web, pdfcat.framed = None, False

described = {'hub': HUB, 'apps': {'tabcat': TAB, 'pdfcat': PDF}, 'server': SERVER}
for host in ('hub.example.com', 'tabcat.example.com', 'pdfcat.example.com', 'cats.example.com', '127.0.0.1:8000'):
    r = at(on, host, '/_corecat/site.json')
    check(r.status_code == 200 and r.json() == described, f'site.json at {host}: where each is')

r = at(on, 'cats.example.com', '/api/core/server')
check(r.status_code == 200 and 'version' in r.json(), "the server's own address: its API, as ever")
r = at(on, 'proxy.local', '/', headers={'x-forwarded-host': 'tabcat.example.com'})
check(b'<title>tabcat</title>' in r.content, 'behind a proxy: the address it was asked at (X-Forwarded-Host)')
r = at(on, 'tabcat.example.com:443', '/')
check(b'<title>tabcat</title>' in r.content, 'the usual port said: the same address')
r = at(on, 'cats.example.com', '/api/core/server', 'OPTIONS', headers={'origin': HUB, 'access-control-request-method': 'GET'})
check(r.status_code == 204 and r.headers.get('access-control-allow-origin') == HUB, "the site's hub: one of the server's hubs (CORS), without the admin adding it")
r = at(on, 'cats.example.com', '/api/core/server', 'OPTIONS', headers={'origin': 'https://evil.example.com', 'access-control-request-method': 'GET'})
check(r.headers.get('access-control-allow-origin') is None, '(another address: not)')
nohub = server(site_hub=HUB, site_apps=(f'tabcat={TAB}',))
r = at(nohub, 'hub.example.com', '/')
check(r.status_code == 404 and b'hubcat.ghyeok.com' in r.content and at(nohub, 'x', '/_corecat/site.json').json()['server'] is None,
      "no hub pages given (hub_web): said so; the server's address unknown (no public_url, not on the tailnet): null")

# ---------- ports of one host (a tailnet's, say) ----------
ports = server(site_hub='https://gh.example.ts.net:10000', site_apps=('tabcat=https://gh.example.ts.net:10011',), hub_web=str(HUB_WEB))
check(b'hub iframe' in at(ports, 'gh.example.ts.net:10000', '/hub/').content and b'<title>tabcat</title>' in at(ports, 'gh.example.ts.net:10011', '/').content
      and at(ports, 'gh.example.ts.net:10010', '/api/core/server').status_code == 200,
      'ports of one host: the hub, an app, and the server at a port of its own')

# ---------- what the config may say ----------
def refused(why, **kw):
    try:
        S.read(C.load(tempfile.mkdtemp(), **kw), {'tabcat', 'pdfcat', 'bibcat'})
    except S.SiteError as e:
        return why in str(e)
    return False


check(refused('not its hub', site_apps=(f'tabcat={TAB}',)), 'apps but no hub: refused')
check(refused('no path', site_hub=HUB + '/hub'), 'an address with a path: refused')
check(refused('no path', site_hub='ftp://hub.example.com'), 'not http(s): refused')
check(refused('no such app', site_hub=HUB, site_apps=('nosuch=https://x.example.com',)), "an app that isn't one: refused")
check(refused('<app>=', site_hub=HUB, site_apps=(TAB,)), 'an app without its name: refused')
check(refused('of their own', site_hub=HUB, site_apps=(f'tabcat={HUB}',)), 'the hub and an app at one address: refused')
check(refused('one site', site_hub=HUB, site_apps=('tabcat=https://tabcat.other.org',)), 'another domain: refused (the connection not seen from there)')
check(refused('one site', site_hub=HUB, site_apps=('tabcat=http://tabcat.example.com',)), 'http beside https: refused')
check(refused('public_url', site_hub=HUB, public_url=HUB), "the server's own address the hub's: refused")
check(S.read(C.load(tempfile.mkdtemp())).on is False, 'nothing said: off')
try:
    server(site_hub=HUB, site_apps=('tabcat=https://tabcat.other.org',))
    check(False, 'a server with a site that cannot be: does not start')
except S.SiteError:
    check(True, 'a server with a site that cannot be: does not start (said why)')

d = pathlib.Path(tempfile.mkdtemp())
(d / 'config.toml').write_text(f'[site]\nhub = "{HUB}"\nweb = "{HUB_WEB}"\napps = {{ tabcat = "{TAB}" }}\n')
cfg = C.load(d)
check(cfg.site_hub == HUB and cfg.site_apps == (f'tabcat={TAB}',) and cfg.hub_web == str(HUB_WEB), 'config.toml: the site as a table of its own ([site])')
os.environ['CORECAT_SITE_APPS'] = f'tabcat={TAB}/,pdfcat={PDF}'
check(C.load(d).site_apps == (f'tabcat={TAB}', f'pdfcat={PDF}'), 'the environment over it (CORECAT_SITE_APPS)')
del os.environ['CORECAT_SITE_APPS']
check(C.load(tempfile.mkdtemp(), defaults={'site_hub': HUB, 'hub_web': '/x'}).hub_web == '/x', "a product's defaults may say it (hubcat's hub pages)")

# ---------- the command line: a site that can't be, said before it starts ----------
r = subprocess.run([sys.executable, '-c', 'from corecat import cli; cli.main()', '--data-dir', tempfile.mkdtemp(), '--port', '8796',
                    '--site-hub', HUB, '--site-app', 'tabcat=https://tabcat.other.org'], capture_output=True, text=True, timeout=60,
                   env={**os.environ, 'CORECAT_NO_TAILSCALE': '1'})
check(r.returncode != 0 and 'one site' in r.stderr, f'the command line: a site that cannot be, said, not started ({r.stderr.strip()[-90:]})')

# ---------- the server's own address on the tailnet, its site's ports sent to it too ----------
fake = {'status': {'BackendState': 'Running', 'Self': {'DNSName': 'gh.example.ts.net.', 'TailscaleIPs': []}, 'CertDomains': ['gh.example.ts.net']},
        'serve': {'Web': {f'gh.example.ts.net:{p}': {'Handlers': {'/': {'Proxy': 'http://127.0.0.1:8070'}}} for p in (10000, 10010, 10011)}}}
tailscale.cli, tailscale._run = (lambda: 'tailscale'), (lambda *a, **k: type('R', (), {'stdout': json.dumps(fake['serve' if a[0] == 'serve' else 'status'])})())
st = tailscale.status(8070, 10010, skip={'https://gh.example.ts.net:10000', 'https://gh.example.ts.net:10011'})
check(st['serving'] and st['url'] == 'https://gh.example.ts.net:10010', f"the tailnet: the server's own port, not its site's ({st['url']})")
st = tailscale.status(8070, 443, skip={'https://gh.example.ts.net:10000'})
check(st['url'] == 'https://gh.example.ts.net:10010', f"(its port not the one said: the first not of the site) ({st['url']})")

# ---------- an app turned off by an admin (1.5.0): its pages say so; the hub's and the others' as they were ----------
import time as _t
on.app.state.plugins.turn('tabcat', False)
r = at(on, 'tabcat.example.com', '/')
check(r.status_code == 503 and b'turned off' in r.content and r.headers.get('content-security-policy'), f"tabcat turned off: its page says so (503), its frame rule kept ({r.status_code})")
check(at(on, 'hub.example.com', '/').status_code == 200, "the hub's pages: as they were")
on.app.state.plugins.turn('tabcat', True)
check(at(on, 'tabcat.example.com', '/').status_code == 200, 'on again: its pages')

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
