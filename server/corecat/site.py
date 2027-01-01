"""The server's own site: the hub and the apps opened at addresses of the server's, for those who'd use their own domain.

Off unless the config says it (site_hub, site_apps, hub_web: see config.py). The apps open at <app>.ghyeok.com as ever; with
the site on, also here:

    https://hub.example.com/...      the hub's pages (the product's build of them: hub_web)
    https://tabcat.example.com/...   an app's pages (its plugin's build: App(web=...))
    https://server.example.com/...   the server itself, as ever: its API and its own pages
    <any of them>/_corecat/site.json  where each is: {hub, apps: {name: origin}, server}

Which is asked for goes by the address the browser asked (Host, or X-Forwarded-Host from a proxy): one server behind a
proxy taking several names (Caddy, nginx), or several ports of one host sent to it (tailscale serve, a port each).

The hub and the apps must be of one site (scheme and registrable domain: subdomains of one domain, or ports of one host):
the hub's iframe in an app's page keeps its storage, the connection, only when it's of the app's own site (Chrome
partitions a frame of another site's). The apps' pages are each at an origin of their own, so their storage stays apart;
the hub's may be framed by the apps here only. What the pages say of themselves (their Content-Security-Policy) is the
build's own, as at *.ghyeok.com."""
import mimetypes
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import quote, urlsplit

from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware
from starlette.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response

SITE_JSON = '/_corecat/site.json'
LONG = 'public, max-age=31536000, immutable'  # (a build's files named by their content: assets/<name>-<hash>.js)


class SiteError(ValueError):
    """The site, as the config says it, can't be: why."""


def origin_of(text: str, what: str) -> str:
    """https://host[:port] as the browser says it (lower case, no :443 or :80), or SiteError."""
    u = urlsplit(text.strip())
    try:
        port = u.port
    except ValueError:
        port = -1
    if u.scheme not in ('http', 'https') or not u.hostname or u.path not in ('', '/') or u.query or u.fragment or u.username or port == -1:
        raise SiteError(f'{what}: not an address of a site (https://host[:port], no path): {text!r}')
    default = {'http': 80, 'https': 443}[u.scheme]
    return f'{u.scheme}://{u.hostname.lower()}' + (f':{port}' if port and port != default else '')


def host_of(origin: str) -> str:
    """What a browser sends as Host for an origin: host[:port], the usual port left out"""
    return origin.split('://', 1)[1]


def parent(host: str) -> str:
    """A host's domain without its first name (tabcat.example.com -> example.com): for telling one site, roughly"""
    name = host.rsplit(':', 1)[0] if host.count(':') == 1 else host
    parts = name.split('.')
    return '.'.join(parts[1:]) if len(parts) > 2 else name


@dataclass
class Site:
    hub: str = ''                                   # (its origin; '' the site is off)
    apps: dict = field(default_factory=dict)        # name -> origin
    hub_web: Path | None = None                     # (the hub's pages)

    @property
    def on(self) -> bool:
        return bool(self.hub)


def read(config, known_apps=()) -> Site:
    """The site the config says, checked: SiteError if it can't be. `known_apps`: the apps' names (an app named that isn't one:
    said so)."""
    if not config.site_hub and not config.site_apps:
        return Site()
    if not config.site_hub:
        raise SiteError("the site's apps are given, but not its hub (site_hub): the apps need the hub at an address of the same site")
    hub = origin_of(config.site_hub, 'the hub (site_hub)')
    apps = {}
    for entry in config.site_apps:
        name, eq, at = entry.partition('=')
        name = name.strip()
        if not eq or not name:
            raise SiteError(f'an app of the site: "<app>=https://host[:port]", not {entry!r}')
        if known_apps and name not in known_apps:
            raise SiteError(f'an app of the site: no such app here: {name!r} (these are: {", ".join(sorted(known_apps))})')
        apps[name] = origin_of(at, f'the site\'s {name}')
    every = [hub, *apps.values()]
    if len(set(every)) != len(every):
        raise SiteError('the hub and each app need an address of their own')
    if config.public_url and origin_of(config.public_url, 'public_url') in every:
        raise SiteError("the server's own address (public_url) can't be the hub's or an app's too")
    schemes = {o.split('://')[0] for o in every}
    hosts = {host_of(o).rsplit(':', 1)[0] for o in every}
    if len(schemes) > 1 or (len(hosts) > 1 and len({parent(h) for h in hosts}) > 1):
        raise SiteError('the hub and the apps must be of one site (subdomains of one domain, or ports of one host): '
                        "the hub's connection isn't seen from another site's page")
    web = Path(config.hub_web).expanduser() if config.hub_web else None
    return Site(hub=hub, apps=apps, hub_web=web if web and web.is_dir() else None)


def install(app, config, plugins, server_url):
    """The site on the server (outermost: the hub's and the apps' addresses never reach the server's API). `server_url()`:
    the server's own address, for site.json ('' if unknown)."""
    site = read(config, set(plugins.apps) | set(plugins.off))
    if not site.on:
        return site
    folders = {host_of(site.hub): ('hub', site.hub_web)}
    for name, origin in site.apps.items():
        a = plugins.apps.get(name)
        web = Path(a.web) if a is not None and a.web else None
        folders[host_of(origin)] = (name, web if web and web.is_dir() else None)

    def described() -> dict:
        return {'hub': site.hub, 'apps': dict(site.apps), 'server': server_url() or None}

    def headers(who: str, path: str = '') -> dict:
        # (the hub's pages framed by the apps of this site only (its iframe in each); an app's by none but itself, unless the app says
        # its pages may be framed anywhere (App(framed=True)): then no frame-ancestors at all, as a CSP `*` doesn't take a file: page)
        out = {'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin'}
        a = plugins.apps.get(who) if who != 'hub' else None
        if a is not None and a.framed:
            return out
        # (an app's paths framed by the site's own pages (App(site_framed=...)): by the hub and every app here, as the hub is)
        shared = a is not None and any(path == p or (p.endswith('/') and path.startswith(p)) for p in a.site_framed)
        frames = ' '.join(["'self'", *site.apps.values()]) if who == 'hub' else ' '.join(["'self'", site.hub, *site.apps.values()]) if shared else "'self'"
        return {'Content-Security-Policy': f'frame-ancestors {frames}', **out}

    async def pages(scope, receive, send):
        """A request at the hub's or an app's address: a file of its build, site.json, or 'not here'."""
        who, root = scope['corecat.site']
        path = scope['path']
        if path == SITE_JSON:
            r = JSONResponse(described(), headers={'Cache-Control': 'no-cache', **headers(who)})
        elif scope['method'] not in ('GET', 'HEAD'):
            r = PlainTextResponse('only GET here', 405, headers={'Allow': 'GET, HEAD'})
        elif who != 'hub' and plugins.is_off(who):
            r = HTMLResponse(f'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>{who}</title>'
                             f'<p>{who} is turned off on this server for now, by its admin. Its data is kept as it was.</p>'
                             f'<p>{who}은(는) 관리자가 이 서버에서 잠시 꺼 두었습니다. 데이터는 그대로 있습니다.</p>',
                             503, headers={'Retry-After': '3600', 'Cache-Control': 'no-store', **headers(who)})
        elif root is None:
            what = 'the hub' if who == 'hub' else who
            r = HTMLResponse(f'<!doctype html><meta charset="utf-8"><title>{what}</title><p>{what} can\'t be opened at this address: '
                             f'this server has no pages of it. Open it at {"hubcat.ghyeok.com" if who == "hub" else who + ".ghyeok.com"}.</p>',
                             404, headers=headers(who))
        else:
            r = serve(root, path, scope.get('query_string', b'').decode('latin-1'), headers(who, path))
        await r(scope, receive, send)

    zipped = GZipMiddleware(pages, minimum_size=1024, exclude_content_types=DEFAULT_EXCLUDED_CONTENT_TYPES)
    inner = app.build_middleware_stack  # (the server as Starlette puts it together: wrapped, not replaced)

    def stack():
        server = inner()

        async def by_address(scope, receive, send):
            if scope['type'] in ('http', 'websocket'):
                hs = dict(scope.get('headers') or [])
                asked = (hs.get(b'x-forwarded-host') or hs.get(b'host') or b'').decode('latin-1').split(',')[0].strip().lower()
                for usual in (':443', ':80'):  # (as the origins have it)
                    if asked.endswith(usual):
                        asked = asked[:-len(usual)]
                if asked in folders:
                    if scope['type'] == 'websocket':
                        return await send({'type': 'websocket.close', 'code': 1008})
                    return await zipped({**scope, 'corecat.site': folders[asked]}, receive, send)
                if scope['type'] == 'http' and scope['path'] == SITE_JSON:
                    return await JSONResponse(described(), headers={'Cache-Control': 'no-cache'})(scope, receive, send)
            return await server(scope, receive, send)
        return by_address
    app.build_middleware_stack = stack
    return site


def serve(root: Path, path: str, query: str, extra: dict) -> Response:
    """A file of a built site: the file asked for, a folder's index.html (a folder asked without its last / sent there), or
    the build's 404.html (else a plain 404). Nothing outside the folder."""
    root = root.resolve()
    rel = path.lstrip('/')
    target = (root / rel).resolve()
    if target != root and root not in target.parents:
        return PlainTextResponse('not here', 404, headers=extra)
    if target.is_dir():
        if path and not path.endswith('/'):
            # (the folder found, not the path as asked: `//elsewhere%2f..` would be sent on to another site)
            at = '/' if target == root else '/' + quote(target.relative_to(root).as_posix()) + '/'
            return RedirectResponse(at + (f'?{query}' if query else ''), 308, headers=extra)
        target = target / 'index.html'
    elif not target.exists() and not Path(rel).suffix and (target.with_suffix('.html')).is_file():
        target = target.with_suffix('.html')  # (/privacy for privacy.html, as static hosts do)
    if not target.is_file():
        missing = root / '404.html'
        if missing.is_file():
            return HTMLResponse(missing.read_bytes(), 404, headers={'Cache-Control': 'no-cache', **extra})
        return PlainTextResponse('not here', 404, headers=extra)
    kind = mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
    if target.suffix in ('.js', '.mjs'):
        kind = 'text/javascript'
    elif target.suffix == '.webmanifest':
        kind = 'application/manifest+json'
    cache = LONG if rel.startswith('assets/') else 'no-cache'
    return FileResponse(target, media_type=kind, headers={'Cache-Control': cache, **extra})

