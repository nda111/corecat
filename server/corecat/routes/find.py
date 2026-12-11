"""Being found: what the server is, to anyone allowed (hello_from), and the tailnet's other servers."""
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

from .. import __version__, auth, hangul, tailscale, totp, updates  # noqa: F401
from ..limits import *  # noqa: F401,F403


def install(c):
    allowed = c.allowed
    app = c.app
    config = c.config

    # ---------- the API: being found ----------
    # The hub (hubcat.ghyeok.com, another site) finding servers to connect to: it asks an address /api/core/hello, which
    # says what's there to anyone (that it's a corecat server, the computer's name, the version, its apps: nothing of
    # anyone's), and lists the tailnet's other servers (/api/core/explore/tailnet), which a page can't look for itself.
    # Both only to the networks in hello_from (anyone, by default): to others, as if there were no such thing here.
    FOUND = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Private-Network': 'true', 'Cache-Control': 'no-store'}

    def may_find(request: Request):
        if not allowed(request, config.hello_from):
            raise HTTPException(404, 'no such API')

    @app.get('/api/core/hello')
    def hello(request: Request):
        may_find(request)
        return JSONResponse({'corecat': True, 'name': socket.gethostname()[:60], 'version': __version__, 'apps': c.plugins.caps()}, headers=FOUND)

    @app.options('/api/core/hello')
    @app.options('/api/core/explore/tailnet')
    def found_preflight(request: Request):  # (the browser asking first, for a page elsewhere reaching the local network)
        may_find(request)
        return Response(status_code=204, headers={**FOUND, 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '600'})

    tailnet_seen = {'at': 0.0, 'servers': []}
    tailnet_lock = threading.Lock()

    def tailnet_servers() -> list:
        """The tailnet's computers that answer as corecat servers, at their HTTPS address (tailscale serve: at 10000,
        as the admin page serves it, or with no port) or at their tailnet address and the usual port.
        Looked again a minute on at most."""
        import concurrent.futures
        import urllib.request
        with tailnet_lock:
            if time.time() - tailnet_seen['at'] < 60:
                return tailnet_seen['servers']
            def ask(base):
                try:
                    with urllib.request.urlopen(f'{base}/api/core/hello', timeout=2) as r:
                        got = json.loads(r.read(4096))
                    return {'url': base, 'name': str(got.get('name', ''))[:60], 'version': str(got.get('version', ''))[:20]} if got.get('corecat') else None
                except Exception:
                    return None
            def peer(p):
                ip4 = next((i for i in p['ips'] if ':' not in i), None)
                bases = ([f"https://{p['dns']}:10000", f"https://{p['dns']}"] if p['dns'] else []) + ([f'http://{ip4}:{config.port}'] if ip4 else [])
                for base in bases:
                    if found := ask(base):
                        return {**found, 'name': found['name'] or p['name'], 'host': p['name']}
                return None
            with concurrent.futures.ThreadPoolExecutor(16) as pool:
                servers = [x for x in pool.map(peer, tailscale.peers()[:100]) if x]
            tailnet_seen.update(at=time.time(), servers=servers)
            return servers

    @app.get('/api/core/explore/tailnet')
    async def explore_tailnet(request: Request):
        may_find(request)
        me = await asyncio.to_thread(tailscale.status, config.port, config.tailscale_port)
        # (itself, at an address it's reached at from the tailnet: its HTTPS one, Tailscale serving this port; else its
        # tailnet address, only if it listens there too (not on this computer alone, 127.0.0.1: refused from there))
        outward = config.host not in ('127.0.0.1', 'localhost', '::1')
        url = me.get('url') if me.get('serving') else f"http://{me['ips'][0]}:{config.port}" if outward and me.get('ips') else None
        here = [{'url': url, 'name': socket.gethostname()[:60], 'version': __version__, 'host': me.get('name') or ''}] if me.get('installed') and url else []
        return JSONResponse({'servers': here + await asyncio.to_thread(tailnet_servers)}, headers=FOUND)
