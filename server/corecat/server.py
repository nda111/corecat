"""The server put together: the shared parts (core.py), the server's own routes (routes/), and the apps (plugin.py).

    https://server/login, /setup, /account, /admin   the server's own pages
    https://server/api/core/...                      accounts, admin, sync, shares, mail, live, backups
    https://server/api/<app>/...                     each app's own (see plugin.App)

It serves no app's pages: those are always opened at <app>.ghyeok.com."""
from fastapi import FastAPI, HTTPException
from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware

from . import __version__, core
from .db import DB
from .plugin import Plugins
from .routes import account, admin, backups, bus, connect, find, live, pages, shares, signin, sync


def create_app(config, apps=None) -> FastAPI:
    """The server for this config. `apps`: the apps to run (App objects); None: those installed (their entry points)."""
    plugins = Plugins(apps)
    db = DB(config.db_path)
    plugins.migrate(db)
    app = FastAPI(title=f'{config.name} server', version=__version__, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.db, app.state.config, app.state.plugins = db, config, plugins
    # Answers gzipped when worth it (over 1 KB) and the browser says it takes them (every browser does): JSON shrinks
    # to a fifth or less, for a millisecond's work
    # Not files already packed or not text (a PDF, an app's bytes, fonts, pictures): nothing gained, and their size, which a page's
    # progress goes by, unknown on the way
    app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6, exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, 'application/pdf', 'application/octet-stream'))
    c = core.make(app, config, db, plugins)
    app.state.core = c
    plugins.mount(c)  # (first: their hooks are there as the server first tidies up, in backups.install)
    for part in (pages, signin, account, connect, bus, find, admin, live, sync, shares, backups):
        part.install(c)

    @app.api_route('/api/{rest:path}', methods=['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
    def api_missing(rest: str):
        raise HTTPException(404, 'no such API')

    return app


def from_env() -> FastAPI:
    """The app as --reload starts it (in a process of its own: the settings come through the environment)."""
    from . import config
    return create_app(config.load())
