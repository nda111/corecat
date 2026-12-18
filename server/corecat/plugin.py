"""Apps as plugins: each CSW Studio app adds its own API, tables and answers to the one server.

An app's server package makes an App and names it in its entry points (group `corecat.apps`):

    # bibcat_server/plugin.py
    from corecat import App

    app = App(name='bibcat', version='2.0.0', caps=['add', 'search'], corecat='>=1,<2')
    app.schema('create table if not exists files (user_id integer not null, hash text not null, primary key (user_id, hash))')

    @app.route.put('/files/{name}', max_body=512 * 1024 * 1024)   # -> /api/bibcat/files/{name}
    async def put_file(user, name, request): ...

    @app.answer('add')                                               # another app asks bibcat to 'add'
    def add(user, body): ...

    # pyproject.toml
    [project.entry-points.'corecat.apps']
    bibcat = 'bibcat_server.plugin:app'

A route's handler names what it needs among its parameters, and gets it:
  user     the account signed in (401 if none; 409 if X-Corecat-Account names another, as sync's routes do)
  body     the request's JSON body, as a dict (415 if not JSON; limited to max_body)
  request  the request itself (a body that isn't JSON: request.stream())
  core     the server's shared parts (core.db, core.notify, core.log, ...: see core.make)
           (core.send_mail(app, to_id, from_user, body, note): the app's own mail, in the other account's mailbox)
  db       the database
Any other parameter is the path's, or the query's, as FastAPI has it.

An app that takes or serves files of a person's in routes of its own (since corecat 1.6.0):
  core.store.hold(user['id'], size, also=bytes)   room for them, held while they're written (StoreError 507: none; see storage/store.py)
  corecat.served.file_answer(type, name)          the type and headers to send them with, so nothing uploaded runs at the server's address

An app's plugin may carry its web app's build (App(..., web=Path(__file__).parent / 'web'); framed=True: those pages may be framed by
any page, a file: one too, as pdfcat's viewer is by its extension): its pages at the server's own
site, when the server's admin turns that on (see site.py). Without it, the app opens at <app>.ghyeok.com only.

An app made with sync=True gets the server's sync engine under its own path: /api/<name>/sync/state, /ops, /snapshot,
/sync/shares..., /shares..., /mail... (each account's data in that app, apart from its data in another).

The server checks each app's `corecat` range against its own version as it starts: an app that doesn't fit (or
whose tables are from a newer version of it) is turned off, the rest run, and the admin page says why."""
import inspect
import json
import time
import re
from importlib.metadata import entry_points
from pathlib import Path

from fastapi import Request
from fastapi.concurrency import run_in_threadpool

from . import __version__

GROUP = 'corecat.apps'
NAME = re.compile(r'^[a-z][a-z0-9-]{1,30}$')
RESERVED = {'core'}  # (the server's own: /api/core/)
HOOKS = ('tidy', 'signout', 'session_ended', 'store_ready')
GIVEN = ('user', 'body', 'request', 'core', 'db')  # (parameters the server fills in: see the module's doc)


class PluginError(Exception):
    """An app that can't be loaded: why, for the admin page."""


class CapError(LookupError):
    """Asked of an app something it doesn't answer (not among its caps)."""


class Routes:
    """app.route: .get/.post/.put/.patch/.delete(path, max_body=None) as decorators, the path under /api/<app>."""

    def __init__(self):
        self.items = []  # (method, path, handler, max_body)

    def _add(self, method, path, max_body=None):
        if not path.startswith('/'):
            raise ValueError(f'a route path starts with /: {path!r}')

        def deco(fn):
            self.items.append((method, path, fn, max_body))
            return fn
        return deco

    def get(self, path, **kw):
        return self._add('GET', path, **kw)

    def post(self, path, **kw):
        return self._add('POST', path, **kw)

    def put(self, path, **kw):
        return self._add('PUT', path, **kw)

    def patch(self, path, **kw):
        return self._add('PATCH', path, **kw)

    def delete(self, path, **kw):
        return self._add('DELETE', path, **kw)


class App:
    """One app's part of the server: its routes (/api/<name>/...), its tables, what it answers other apps (caps)."""

    def __init__(self, name: str, version: str, caps=(), corecat: str = '>=1,<2', volatile=(), sync: bool = False, web=None, framed: bool = False,
                 repo: str | None = None, drive: bool = False, picks: bool = False, color: tuple[str, str] | None = None):
        if not NAME.match(name or '') or name in RESERVED:
            raise ValueError(f'not a usable app name: {name!r} (a-z, 0-9, -; not {", ".join(sorted(RESERVED))})')
        self.name, self.version, self.corecat = name, version, corecat
        self.caps = tuple(caps)
        self.volatile = tuple(volatile)  # (its tables that change by themselves: left out of what tells backups apart)
        self.sync = sync     # (its data kept and passed between an account's browsers, and shared: /api/<name>/sync, shares, mail)
        self.route = Routes()
        self.steps = []      # (its tables: see schema)
        self.answers = {}    # (type -> handler: see answer)
        self.hooks = {k: [] for k in HOOKS}
        self.importers = []  # (its 1.x server's own tables and files, moved in: see from_1x)
        self.core = None     # (the server's shared parts, once it runs: see core.make)
        self.web = web       # (its web app's build, a folder: its pages at the server's own site, when that's on; see site.py)
        # (its pages there may be framed by any page, a file: one too (pdfcat's viewer over a PDF's own tab, put there by its
        # extension). Else framed by none but themselves. Its API is as ever: the hub's, never framed)
        self.framed = framed
        # (where its releases are, 'owner/name' on GitHub: the product's command tells of a newer one (manage.py). None: not looked up)
        self.repo = repo
        # (the files app: it sees all of an account's storage, the person's own view (storage/store.py); the other apps, their own space
        # and what's handed to them)
        self.drive = drive
        # (its files are the person's, in My files (storage/uses.py): it may look through them, reads the ones picked, and says where it
        # uses each. What it kept in a space of its own is moved there as the server starts. An app without it keeps its own space)
        self.picks = picks
        # (its colour, light and dark, for the server's pages shown as the app's (a link to its files): the family's are known
        # (routes/files.py's COLORS, as @corecat/ui's themes); another app gives its own)
        self.color = color

    def __repr__(self):
        return f'<App {self.name} {self.version}>'

    def schema(self, step):
        """One step of the app's tables, in order: SQL (one or more statements) or a function given the connection.
        Each is run once, in a transaction of its own; the database keeps how many of an app's steps it has run. New
        steps go at the end (never change one released)."""
        if not isinstance(step, str) and not callable(step):
            raise TypeError('a schema step is SQL or a function of the connection')
        self.steps.append(step)
        return step

    def answer(self, type: str):
        """The handler for a message another app sends this one (the bus): handler(user, body) -> answer. The type
        must be among the app's caps."""
        if type not in self.caps:
            raise ValueError(f'{self.name} answers {type!r}, which is not among its caps {self.caps}')

        def deco(fn):
            self.answers[type] = fn
            return fn
        return deco

    def on(self, kind: str):
        """A hook: 'tidy' () every hour; 'signout' (session) a browser signed out of an account (session: the first 16
        characters of its sign-in's hash, as sessions are listed); 'session_ended' (user_id) one of an account's
        sign-ins ended from its account page; 'store_ready' (store) the storage there, once, as the server starts, in a thread of
        its own (the server answering meanwhile): the time to move an app's own files in (store.ingest), each once (the app keeps
        what it has moved, and their nodes, in its own table)."""
        if kind not in HOOKS:
            raise ValueError(f'no such hook: {kind!r} (one of {", ".join(HOOKS)})')

        def deco(fn):
            self.hooks[kind].append(fn)
            return fn
        return deco


    def from_1x(self, fn):
        """Its 1.x server's own tables and files, moved in with the rest (see migrate.py): fn(move), move a migrate.Move
        (the 1.x database's copy, the new one, accounts' new ids, both data folders, whether it's only looking)."""
        self.importers.append(fn)
        return fn


def fits(spec: str, version: str = __version__) -> bool:
    """Does this corecat version fit an app's range ('>=1,<2')? A development version (1.0.0.dev0) counts as its
    release (1.0.0)."""
    from packaging.specifiers import SpecifierSet
    from packaging.version import Version
    return SpecifierSet(spec).contains(Version(Version(version).base_version), prereleases=True)


def discover() -> list:
    """The apps installed (their entry points); one that can't be loaded comes back as (name, PluginError)."""
    found = []
    for ep in entry_points(group=GROUP):
        try:
            app = ep.load()
            if not isinstance(app, App):
                raise PluginError(f'{ep.value} is not a corecat App')
            found.append(app)
        except Exception as e:
            found.append((ep.name, e if isinstance(e, PluginError) else PluginError(f'could not load: {e}')))
    return found


def _template(path: str) -> re.Pattern:
    """A route's path as a pattern ('/files/{name}' -> '/files/[^/]+'), for the body limit the guard checks first."""
    out = ''
    for part in re.split(r'(\{[^}]+\})', path):
        if part.startswith('{'):
            out += '.+' if part.endswith(':path}') else '[^/]+'
        else:
            out += re.escape(part)
    return re.compile(f'^{out}$')


class Plugins:
    """The apps on this server: those that run, those turned off (and why), and their hooks."""

    def __init__(self, apps=None):
        self.apps = {}       # name -> App (running)
        self.off = {}        # name -> why it's off
        self.hooks = {k: [] for k in HOOKS}
        self.limits = []     # (pattern, max_body)
        self.core = None
        self.db = None       # (the database, once migrated: where the apps turned off by an admin are kept)
        self._off_at, self._off = 0.0, frozenset()
        for a in (discover() if apps is None else apps):
            if isinstance(a, tuple):
                self.off[a[0]] = str(a[1])
                continue
            if a.name in self.apps or a.name in self.off:
                self.off[a.name] = 'two apps with the same name'
                self.apps.pop(a.name, None)
                continue
            try:
                ok = fits(a.corecat)
            except Exception:
                ok, why = False, f'its corecat range {a.corecat!r} is not one'
            else:
                why = f'it needs corecat {a.corecat}; this is {__version__}'
            if not ok:
                self.off[a.name] = why
                continue
            self.apps[a.name] = a

    def migrate(self, db):
        """Each app's tables brought up to its steps. An app whose tables are from a newer version of it is turned off."""
        for a in list(self.apps.values()):
            try:
                db.migrate_app(a.name, a.steps)
            except Exception as e:
                self.off[a.name] = str(e)
                del self.apps[a.name]
        db.volatile_more = {t for a in self.apps.values() for t in a.volatile}
        self.db = db

    # ---------- turned off by an admin (1.5.0) ----------
    # An app that runs may be turned off for a while, and on again: nothing of it deleted, its tables as they are. While off, its API
    # answers 503, it isn't among the apps the server tells of (hello, the bus), and its pages at the server's own site say so. Kept in
    # the settings ('apps_off', a JSON list), so the admin page and the product's command (manage.py, which writes the database
    # straight) both turn it, and the running server sees it within a second, with no restart.
    def admin_off(self) -> frozenset:
        now = time.monotonic()
        if self.db is not None and now - self._off_at > 1.0:
            self._off_at = now
            try:
                names = json.loads(self.db.setting('apps_off') or '[]')
                self._off = frozenset(n for n in names if isinstance(n, str))
            except Exception:
                self._off = frozenset()
        return self._off

    def is_off(self, name: str) -> bool:
        """Not running for people now: turned off by an admin (an app that can't run isn't in `apps` at all)"""
        return name in self.admin_off()

    def turn(self, name: str, on: bool) -> bool:
        """Turn an app on or off (an admin's choice): True if that changed anything. KeyError: no such app here"""
        if name not in self.apps and name not in self.off:
            raise KeyError(name)
        names = set(self.admin_off()) if self.db is not None else set()
        was = name in names
        (names.discard if on else names.add)(name)
        self.db.set_setting('apps_off', json.dumps(sorted(names)))
        self._off_at, self._off = time.monotonic(), frozenset(names)
        return was == on

    def mount(self, core):
        """Each app's routes on the server, under /api/<name>/, and its hooks."""
        self.core = core
        for a in self.apps.values():
            a.core = core
            for kind, fns in a.hooks.items():
                self.hooks[kind] += fns
            for method, path, fn, max_body in a.route.items:
                full = f'/api/{a.name}{path}'
                core.app.add_api_route(full, _endpoint(fn, core), methods=[method], name=f'{a.name}:{fn.__name__}')
                if max_body:
                    self.limits.append((_template(full), max_body))

    def limit_for(self, path: str):
        """The most an app's route takes in a body, if it says (else None: the server's own limit)."""
        return next((n for p, n in self.limits if p.match(path)), None)

    def info(self) -> list:
        """For the admin page: each app, running, turned off by an admin (`admin_off`), or off because it can't run (and why); with
        its colour (light, dark) and its logo's address, when known, for the page to show it as the app looks."""
        off = self.admin_off()
        on = [{'name': a.name, 'version': a.version, 'caps': list(a.caps), 'on': a.name not in off, **({'admin_off': True} if a.name in off else {}),
               'color': list(color_of(a) or ()) or None, 'logo': f'/_server/apps/{a.name}/logo.svg' if logo_of(a) else None}
              for a in self.apps.values()]
        return on + [{'name': n, 'on': False, 'why': why} for n, why in self.off.items()]

    def caps(self) -> dict:
        off = self.admin_off()
        return {a.name: list(a.caps) for a in self.apps.values() if a.name not in off}

    def ask(self, to: str, type: str, user, body=None, frm: str | None = None):
        """Another app's answer to a message, in the server itself (what the bus calls). CapError: no such app here,
        or not something it answers."""
        a = self.apps.get(to)
        if not a or self.is_off(to):
            raise CapError(f'no app {to!r} here' if not a else f'{to} is turned off on this server')
        if type not in a.caps or type not in a.answers:
            raise CapError(f'{to} does not answer {type!r}')
        fn = a.answers[type]
        kw = {}
        params = inspect.signature(fn).parameters
        if 'frm' in params:
            kw['frm'] = frm
        if 'core' in params:
            kw['core'] = self.core
        return fn(user, body if body is not None else {}, **kw)


def _endpoint(fn, core):
    """The FastAPI handler for an app's route: what fn names among GIVEN filled in (see the module's doc), the rest
    as FastAPI has it (path, query). A plain function runs on a worker thread, as FastAPI's own do."""
    sig = inspect.signature(fn)
    wants = [n for n in GIVEN if n in sig.parameters]
    rest = [p.replace(kind=inspect.Parameter.KEYWORD_ONLY) for p in sig.parameters.values() if p.name not in GIVEN]
    is_async = inspect.iscoroutinefunction(fn)

    async def endpoint(__request: Request, **kw):
        if 'user' in wants:
            kw['user'] = core.sync_user(__request)
        if 'body' in wants:
            kw['body'] = await core.body(__request)
        if 'request' in wants:
            kw['request'] = __request
        if 'core' in wants:
            kw['core'] = core
        if 'db' in wants:
            kw['db'] = core.db
        return await fn(**kw) if is_async else await run_in_threadpool(fn, **kw)

    endpoint.__signature__ = sig.replace(parameters=[inspect.Parameter('__request', inspect.Parameter.KEYWORD_ONLY, annotation=Request)] + rest,
                                         return_annotation=inspect.Signature.empty)
    endpoint.__name__ = fn.__name__
    endpoint.__doc__ = fn.__doc__
    return endpoint


# the family's colours, light and dark (as @corecat/ui's themes/*.css --primary): the server's pages showing an app as it looks
COLORS = {'tabcat': ('#7c3aed', '#a78bfa'), 'pdfcat': ('#d31510', '#ff6f61'), 'bibcat': ('#17703a', '#6cc98f'), 'dbcat': ('#1d5fbf', '#7aa9ee'),
          'askcat': ('#6495ed', '#8fb0f3')}


def color_of(a):
    """An app's colour (light, dark): its own (App(color=...)), else the family's, else none"""
    return getattr(a, 'color', None) or COLORS.get(getattr(a, 'name', ''))


def logo_of(a):
    """An app's logo, one colour (its build's icons/logo.svg, or logo.svg at its top, as pdfcat's), if it has one"""
    if a is None or not getattr(a, 'web', None):
        return None
    return next((f for f in (Path(a.web) / 'icons' / 'logo.svg', Path(a.web) / 'logo.svg') if f.is_file()), None)
