"""The server's own pages (signing in, the first account, the account, the admin page), their files, and what went wrong said as a page."""
import asyncio
import gzip
import html as htmlesc
import json
import os
import re
import secrets
import shutil
import socket
import tempfile
import threading
import time
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response, StreamingResponse
from starlette.background import BackgroundTask
from starlette.exceptions import HTTPException as StarletteHTTPException

from .. import __version__, auth, hangul, tailscale, totp, updates  # noqa: F401
from ..limits import *  # noqa: F401,F403


def install(c):
    allowed = c.allowed
    app = c.app
    config = c.config
    no_users = c.no_users
    set_accounts = c.set_accounts
    takeover = c.takeover
    user_of = c.user_of

    # ---------- pages ----------

    # (the server's own pages: their scripts, styles and fonts from here only, nothing written into a
    # page run, nothing of theirs shown in another site's frame. The apps' pages are never served here: they are
    # always opened at <app>.ghyeok.com)
    PAGE_CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                "font-src 'self' data:; img-src 'self' data: blob: chrome-extension:; connect-src 'self'; "
                "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'")

    def brand(kind: str) -> Path | None:
        """The product's logo or tab icon (config.logo, config.icon: the product's, never corecat's), if it has one there."""
        f = Path(getattr(config, kind) or '').expanduser() if getattr(config, kind) else None
        return f if f and f.is_file() else None

    def html(name: str, request: Request | None = None) -> str:
        """A page's HTML, the product's name in it ({{name}}: its title and heading); with no logo of the product's, the name alone
        (data-nologo), and with no icon, the browser's own. Asked for (`request`), what a chat app's link preview shows (see share)."""
        text = (PAGES / name).read_text(encoding='utf-8').replace('{{name}}', config.name)
        if not brand('logo'):
            text = text.replace('<html ', '<html data-nologo ', 1)
        if not brand('icon'):
            text = text.replace('  <link rel="icon" href="/_server/icon32.png">\n', '')
        if request is not None:
            text = re.sub(r'(</title>\n)', lambda m: m.group(1) + share(request), text, count=1)
        return text

    def here(request: Request) -> str:
        """The address this server is reached at, as the one asking reached it (config.public_url, said, first)."""
        if config.public_url:
            return config.public_url
        secure = request.url.scheme == 'https' or request.headers.get('x-forwarded-proto') == 'https'
        return f"{'https' if secure else 'http'}://{request.headers.get('host') or request.url.netloc}"

    def share(request: Request) -> str:
        """A link to a page sent in a chat app (KakaoTalk, Slack, iMessage): its preview, the product's name and its picture
        (config.preview: a PNG, 1200 x 630, made by corecat's ui/icons/make.py --preview), the picture's address in full."""
        name = htmlesc.escape(config.name)
        tags = ['<meta property="og:type" content="website">', f'<meta property="og:site_name" content="{name}">',
                f'<meta property="og:title" content="{name}">']
        if brand('preview'):
            tags += [f'<meta property="og:image" content="{htmlesc.escape(here(request))}/_server/preview.png">',
                     '<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">',
                     '<meta name="twitter:card" content="summary_large_image">']
        return ''.join(f'  {t}\n' for t in tags)

    def page(name: str, request: Request | None = None) -> HTMLResponse:
        return HTMLResponse(html(name, request), headers={**NO_STORE, 'Content-Security-Policy': PAGE_CSP})
    c.page = page  # (for the other parts' pages: see connect.py)

    # (no app here: the account page, signed in; else signing in, or with no account yet, making the first one)
    @app.get('/')
    def home(request: Request):
        if no_users():
            return RedirectResponse('/setup')
        return RedirectResponse('/account' if user_of(request) or takeover(request) else '/login')

    @app.get('/login')
    def login_page(request: Request):
        # (a hub asking to connect: /login?return=...&state=...&challenge=..., as hubs ask: on to /connect, which signs
        # in here first if need be)
        if request.query_params.get('return'):
            return RedirectResponse('/connect?' + request.url.query)
        if no_users():
            return RedirectResponse('/setup')
        # (still signed in, come back to it (Back on a phone, a tab restored): on to where it was going, not the form
        # again, which would have it signed in anew. Adding another account (?add) is the form, as ever.)
        if user_of(request) and not request.query_params.get('add'):
            nxt = request.query_params.get('next') or '/'
            return RedirectResponse(nxt if nxt.startswith('/') and not nxt.startswith('//') and '\\' not in nxt else '/')
        return page('login.html', request)

    @app.get('/setup')
    async def setup_page(request: Request):
        if not no_users():
            return RedirectResponse('/login')
        if not allowed(request, config.setup_from):
            return page('setup-elsewhere.html', request)
        if not await c.setup_here(request):  # (this computer, but not at an address known for the server's: where to open it)
            # (the port as it was asked for: the one it listens on may be another, inside a container; behind a proxy there's none to tell)
            port = (request.headers.get('host') or '').rpartition(':')[2]
            r = html('setup-elsewhere.html', request).replace('data-text="setupHereText"', f'data-text="setupLocalText" data-local="http://localhost:{port}"' if port.isdigit() else 'data-text="setupProxyText"')
            return HTMLResponse(r, headers={**NO_STORE, 'Content-Security-Policy': PAGE_CSP})
        return page('setup.html', request)

    @app.get('/account')
    def account_page(request: Request):
        if not user_of(request) and (rest := takeover(request)):
            return set_accounts(RedirectResponse('/account'), request, rest)
        return page('account.html', request) if user_of(request) else RedirectResponse('/login')

    @app.get('/admin')
    def admin_page(request: Request):
        u = user_of(request)
        if not u and (rest := takeover(request)):
            return set_accounts(RedirectResponse('/admin'), request, rest)
        if not u:
            return RedirectResponse('/login?next=/admin')
        if not u['admin']:
            return RedirectResponse('/')
        return page('admin.html', request) if allowed(request, config.admin_from) else page('admin-elsewhere.html', request)

    # (what a link to files opens (storage: routes/files.py), for anyone with it: /link#<token>, the token after # so it's never sent
    # here with the page, nor kept in a log)
    @app.get('/link')
    def link_page(request: Request):
        return page('link.html', request)

    # (the product's logo and icon, from where its config says: see brand)
    @app.get('/_server/logo.svg')
    def logo():
        f = brand('logo')
        if not f:
            raise HTTPException(404)
        return FileResponse(f, media_type='image/svg+xml', headers={'Cache-Control': 'no-cache'})

    @app.get('/_server/preview.png')
    def preview():
        f = brand('preview')
        if not f:
            raise HTTPException(404)
        return FileResponse(f, media_type='image/png', headers={'Cache-Control': 'no-cache'})

    @app.get('/_server/icon32.png')
    def icon():
        f = brand('icon')
        if not f:
            raise HTTPException(404)
        return FileResponse(f, media_type='image/png', headers={'Cache-Control': 'no-cache'})

    # (the apps' fonts: pages/fonts/, as @corecat/ui has them; the same files for a long while)
    FONTS = (PAGES / 'fonts').resolve()

    @app.get('/_server/fonts/{rest:path}')
    def server_font(rest: str):
        f = (FONTS / rest).resolve()
        if FONTS not in f.parents or not f.is_file() or f.suffix not in ('.woff2', '.css', '.txt'):
            raise HTTPException(404)
        return FileResponse(f, headers={'Cache-Control': 'public, max-age=2592000'})

    @app.get('/_server/{name}')
    def server_asset(name: str):
        f = (PAGES / name).resolve()
        if f.parent != PAGES.resolve() or not f.is_file() or f.suffix == '.html':
            raise HTTPException(404)
        # (looked at again each time (kept, but asked whether it changed: its etag): with nothing said, a browser kept
        # them as long as it liked, and the pages ran old scripts after the server was updated)
        return FileResponse(f, headers={'Cache-Control': 'no-cache'})

    # ---------- what went wrong, said as a page ----------
    # A page asked for in the browser that can't be shown (no such page, not allowed, too many requests, the server's
    # own failing...): a page saying so, in the look and language of the others (error.html), with the way back. The
    # API, and anything not asking for a page, is answered as ever: JSON.
    ERROR_KEYS = {400: '400', 403: '403', 404: '404', 405: '405', 413: '413', 429: '429', 500: '500', 502: '503', 503: '503', 504: '503'}

    def error_page(request: Request, code: int):
        if request.url.path.startswith('/api/') or 'text/html' not in request.headers.get('accept', ''):
            return None
        text = html('error.html', request).replace('{{code}}', str(code)).replace('{{key}}', ERROR_KEYS.get(code, 'Other'))
        text = text.replace('{{retry}}', '' if code in (429, 502, 503, 504) else 'hidden')  # (what may pass: tried again)
        return HTMLResponse(text, code, headers={**NO_STORE, 'Content-Security-Policy': PAGE_CSP})

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, exc: StarletteHTTPException):
        return error_page(request, exc.status_code) or JSONResponse({'detail': exc.detail}, exc.status_code, headers=getattr(exc, 'headers', None))

    @app.exception_handler(Exception)
    async def server_error(request: Request, exc: Exception):
        # (the server's own failing: what happened, in its log for whoever runs it; to the browser, only that it did)
        import logging
        logging.getLogger('corecat').exception('unhandled error on %s %s', request.method, request.url.path)
        return error_page(request, 500) or JSONResponse({'detail': 'something went wrong on the server'}, 500)
