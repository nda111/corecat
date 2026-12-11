"""The server's own pages (signing in, the first account, the account, the admin page), their files, and what went wrong said as a page."""
import asyncio
import gzip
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

    # (the server's own pages: their scripts and styles from here only (Google's fonts aside), nothing written into a
    # page run, nothing of theirs shown in another site's frame. The apps' pages are never served here: they are
    # always opened at <app>.ghyeok.com)
    PAGE_CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
                "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net; img-src 'self' data: blob: chrome-extension:; connect-src 'self'; "
                "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'")

    def html(name: str) -> str:
        """A page's HTML, the product's name in it ({{name}}: its title and heading)."""
        return (PAGES / name).read_text(encoding='utf-8').replace('{{name}}', config.name)

    def page(name: str) -> HTMLResponse:
        return HTMLResponse(html(name), headers={**NO_STORE, 'Content-Security-Policy': PAGE_CSP})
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
        return page('login.html')

    @app.get('/setup')
    def setup_page(request: Request):
        if not no_users():
            return RedirectResponse('/login')
        return page('setup.html') if allowed(request, config.setup_from) else page('setup-elsewhere.html')

    @app.get('/account')
    def account_page(request: Request):
        if not user_of(request) and (rest := takeover(request)):
            return set_accounts(RedirectResponse('/account'), request, rest)
        return page('account.html') if user_of(request) else RedirectResponse('/login')

    @app.get('/admin')
    def admin_page(request: Request):
        u = user_of(request)
        if not u and (rest := takeover(request)):
            return set_accounts(RedirectResponse('/admin'), request, rest)
        if not u:
            return RedirectResponse('/login?next=/admin')
        if not u['admin']:
            return RedirectResponse('/')
        return page('admin.html') if allowed(request, config.admin_from) else page('admin-elsewhere.html')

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
        text = html('error.html').replace('{{code}}', str(code)).replace('{{key}}', ERROR_KEYS.get(code, 'Other'))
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
