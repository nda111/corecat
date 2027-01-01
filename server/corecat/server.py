"""The server put together: the shared parts (core.py), the server's own routes (routes/), and the apps (plugin.py).

    https://server/login, /setup, /account, /admin   the server's own pages
    https://server/api/core/...                      accounts, admin, sync, shares, mail, live, backups
    https://server/api/<app>/...                     each app's own (see plugin.App)

It serves no app's pages, unless its own site is on (see site.py): then also the hub's and the apps' at addresses of its own
(the apps open at <app>.ghyeok.com as ever)."""
from fastapi import FastAPI, HTTPException
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware

import time

from . import on_pages, __version__, core, private, site, steps, tailscale
from .db import DB
from .plugin import Plugins
from .routes import account, admin, ask, backups, bus, connect, files, find, live, pages, shares, signin, sync


def create_app(config, apps=None) -> FastAPI:
    """The server for this config. `apps`: the apps to run (App objects); None: those installed (their entry points)."""
    plugins = Plugins(apps)
    db = DB(config.db_path)
    private.narrow(config, plugins.apps, db.setting('store_backup') or '', [r['id'] for r in db.q('select id from users')])
    plugins.migrate(db)
    db.keep_highest(private.numbers(config, plugins.apps, db.setting('store_backup') or ''))
    app = FastAPI(title=f'{config.name} server', version=__version__, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.db, app.state.config, app.state.plugins = db, config, plugins
    # Answers gzipped when worth it (over 1 KB) and the browser says it takes them (every browser does): JSON shrinks
    # to a fifth or less, for a millisecond's work
    # Not files already packed or not text (a PDF, an app's bytes, fonts, pictures): nothing gained, and their size, which a page's
    # progress goes by, unknown on the way
    app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6, exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, 'application/pdf', 'application/octet-stream'))
    c = core.make(app, config, db, plugins)
    app.state.core = c
    c.tools = plugins.tools  # (the apps' tools: see tools.py)
    c.steps = steps.Steps(db, plugins, c.notify)  # (a tool's changes as one step, to undo at once: see steps.py)
    c.step = c.steps.open
    plugins.mount(c)  # (first: their hooks are there as the server first tidies up, in backups.install)
    for part in (pages, signin, account, connect, bus, on_pages, find, admin, live, sync, shares, files, ask, steps, backups):
        part.install(c)

    @app.api_route('/api/{rest:path}', methods=['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
    def api_missing(rest: str):
        raise HTTPException(404, 'no such API')

    # (its own site, if on: the hub and the apps at addresses of the server's; site.json says where the server itself is)
    seen = {'at': 0.0, 'url': ''}

    def server_url() -> str:
        if config.public_url:
            return config.public_url
        if time.time() - seen['at'] > 60:  # (Tailscale asked at most once a minute)
            others = ({site.origin_of(config.site_hub, 'hub')} if config.site_hub else set()) \
                | {site.origin_of(x.partition('=')[2], 'app') for x in config.site_apps if x.partition('=')[2]}
            st = tailscale.status(config.port, config.tailscale_port, skip=others)
            seen.update(at=time.time(), url=st.get('url') if st.get('serving') else '')
        return seen['url'] or ''
    c.server_url = server_url  # (the server's own address, for the apps' plugins and tools: public_url, or its tailnet one, or '')
    app.state.site = site.install(app, config, plugins, server_url)
    return app


def from_env() -> FastAPI:
    """The app as --reload starts it (in a process of its own: the settings come through the environment)."""
    from . import config
    return create_app(config.load())
