"""Moving 1.x servers (tabcat-server, bibcat-server 1.x: one app each) into one corecat server, as the product's command:

    <name>-server migrate --from tabcat ~/.tabcat --from bibcat ~/.bibcat [--dry-run]

Each --from is an app and its 1.x database (the file, or the data folder it's in). They are only read (a consistent copy
of each taken first, so a 1.x server may go on running meanwhile). The new server's database is made from them, in a file
of its own put in place at the end; one with accounts already isn't touched.

- Accounts: one username (case aside) on two servers is one account. Its password: either server's, until it signs in
  with one, which then is its password (users.merged_passwords holds the other). Two-step sign-in, its name, photo and the
  key for its data in the browser: from the first --from that has them. (Whether its two passwords are the same can't be
  told: each is kept only salted and hashed.) An admin if an admin on either; turned off if off
  on either. Sign-ins aren't moved: everyone signs in again (a hub or an extension connects again).
- Each app's synced data, shared workspaces and their mail: as they were, now that app's (the app column).
- Invitations, the security record, the settings corecat knows (the first --from's where they differ).
- An app's own tables and files (tabcat's browsers, bibcat's PDFs): its plugin's @app.from_1x, given a Move (below).
  Without one here, they are named in the report as not moved.
"""
import json
import shutil
import sqlite3
import tempfile
import time
from pathlib import Path

from .db import DB, DEFAULTS

V1_VERSION = 2   # (the newest 1.x database: tabcat-server and bibcat-server 1.x both at 2)
CORE_TABLES = {'users', 'sessions', 'invites', 'settings', 'sync_ops', 'sync_snapshots', 'shares', 'share_members',
               'share_ops', 'share_snapshots', 'mail', 'events'}
SETTINGS = set(DEFAULTS)  # (a 1.x one corecat has no use for, as tabcat's dashboard_auto: left)


class MoveError(RuntimeError):
    """Nothing was moved: why."""


class Move:
    """What an app's @from_1x hook is given, for its own tables and files:
    src (the 1.x database's copy: sqlite3, rows by name), db (the new one: run its statements on db.conn), user(old id) ->
    new id (None: none), has(table), columns(table), folder (the 1.x data folder), data_dir (the new one), dry (looking
    only: copy nothing; count), copy(from, to) (a file: not when dry), note(text) (for the report), moved(what, n)."""

    def __init__(self, app, src, db, ids, folder, data_dir, dry, report):
        self.app, self.src, self.db, self.folder, self.data_dir, self.dry = app, src, db, folder, data_dir, dry
        self._ids, self._report = ids, report

    def user(self, old):
        return self._ids.get(old)

    def has(self, table):
        return table in tables(self.src)

    def columns(self, table):
        return [r[1] for r in self.src.execute(f'pragma table_info({table})')]

    def copy(self, src, dst):
        src, dst = Path(src), Path(dst)
        if not self.dry:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
        self._report['moved'][f'{self.app}: bytes of files'] = self._report['moved'].get(f'{self.app}: bytes of files', 0) + src.stat().st_size

    def moved(self, what, n):
        key = f'{self.app}: {what}'
        self._report['moved'][key] = self._report['moved'].get(key, 0) + n

    def holds(self, what, n):
        """What the app's data holds, as its users know it (tabcat: links; bibcat: references): shown first, for each app"""
        h = self._report['holds'].setdefault(self.app, {})
        h[what] = h.get(what, 0) + n

    def synced(self):
        """Each account's synced data in this app, as (new id, its latest copy (None: none), the changes after it): for holds"""
        out = []
        for old, new in self._ids.items():
            snap = self.src.execute('select seq, body from sync_snapshots where user_id = ?', (old,)).fetchone()
            ops = self.src.execute('select body from sync_ops where user_id = ? and seq > ? order by seq', (old, snap['seq'] if snap else 0))
            out.append((new, json.loads(snap['body']) if snap else None, [json.loads(r['body']) for r in ops]))
        return out

    def note(self, text):
        self._report['notes'].append(('app', f'{self.app}: {text}'))


def tables(conn):
    return {r[0] for r in conn.execute("select name from sqlite_master where type = 'table'")}


def find(path) -> Path:
    """The 1.x database: the file given, or the one in the folder given (<app>.db, or its only *.db)."""
    p = Path(path).expanduser()
    if p.is_dir():
        found = [f for f in p.glob('*.db') if f.is_file()]
        if len(found) != 1:
            raise MoveError(f'{p}: ' + ('no database in it' if not found else f'more than one database in it ({", ".join(f.name for f in found)}): name the file'))
        p = found[0]
    if not p.is_file():
        raise MoveError(f'{p}: no such file')
    return p


def snapshot(path: Path) -> sqlite3.Connection:
    """A consistent copy of a 1.x database, in memory, the file only read (its server may go on running)."""
    try:
        live = sqlite3.connect(f'file:{path}?mode=ro', uri=True)
        copy = sqlite3.connect(':memory:')
        live.backup(copy)
        live.close()
    except sqlite3.DatabaseError as e:
        raise MoveError(f'{path}: not a database ({e})') from None
    copy.row_factory = sqlite3.Row
    have = tables(copy)
    if 'app_schema' in have:
        raise MoveError(f"{path} is a corecat server's already, not a 1.x one")
    if not {'users', 'sync_ops'} <= have:
        raise MoveError(f'{path} is not a tabcat-server or bibcat-server 1.x database')
    version = copy.execute('pragma user_version').fetchone()[0]
    if version > V1_VERSION:
        raise MoveError(f'{path} is from a newer 1.x server than this knows (database version {version})')
    return copy


def rows(conn, table, cols):
    """Each row of a table, as a dict of those columns (one the file doesn't have, from before it was added: None)."""
    if table not in tables(conn):
        return []
    have = {r[1] for r in conn.execute(f'pragma table_info({table})')}
    pick = ', '.join(c if c in have else f'null as {c}' for c in cols)
    return [dict(r) for r in conn.execute(f'select {pick} from {table}')]


def run(db_path, sources, apps=(), dry=False) -> dict:
    """Make db_path's database from the 1.x sources ([(app, path)], in order: the first wins where they differ). apps: the
    plugins here (their tables made, their @from_1x hooks run). dry: the report only, nothing written. Returns the report:
    {'accounts': n, 'merged': [usernames], 'moved': {'<app>: <what>': n}, 'holds': {app: {what: n}}, 'notes': [(kind, text)]}
    (kind: account | setting | left (not moved) | app (its plugin's))."""
    db_path = Path(db_path)
    names = [a for a, _ in sources]
    if not sources:
        raise MoveError('nothing to move: --from <app> <database or folder>, once for each 1.x server')
    if len(set(names)) != len(names):
        raise MoveError('one app named twice: each 1.x server is one app')
    if db_path.exists():
        with sqlite3.connect(f'file:{db_path}?mode=ro', uri=True) as there:
            if 'users' in tables(there) and there.execute('select count(*) from users').fetchone()[0]:
                raise MoveError(f'{db_path} has accounts already: move the 1.x servers into a new data folder')
    plugins = {a.name: a for a in apps}
    srcs = []
    for app, path in sources:
        f = find(path)
        srcs.append((app, f, snapshot(f)))

    work = Path(tempfile.mkdtemp(prefix='migrate-', dir=None if dry else db_path.parent if db_path.parent.exists() else None))
    try:
        db = DB(work / db_path.name)
        for a in apps:
            db.migrate_app(a.name, a.steps)
        report = {'accounts': 0, 'merged': [], 'moved': {}, 'holds': {}, 'notes': []}
        c = db.conn
        c.execute('begin immediate')
        try:
            _move(c, db, srcs, plugins, db_path.parent, dry, report)
            c.execute('commit')
        except BaseException:
            c.execute('rollback')
            raise
        report['accounts'] = c.execute('select count(*) from users').fetchone()[0]
        db.conn.execute('pragma wal_checkpoint(truncate)')
        db.conn.close()
        if not dry:
            db_path.parent.mkdir(parents=True, exist_ok=True)
            for suffix in ('-wal', '-shm'):
                db_path.with_name(db_path.name + suffix).unlink(missing_ok=True)
            shutil.move(str(work / db_path.name), db_path)
        return report
    finally:
        shutil.rmtree(work, ignore_errors=True)


USER_COLS = ['id', 'username', 'password', 'admin', 'disabled', 'created_at', 'last_seen', 'space', 'totp_secret', 'totp_step',
             'recovery', 'name', 'avatar', 'avatar_at']


def _move(c, db, srcs, plugins, data_dir, dry, report):
    now = time.time()
    by_name = {}  # username (lower) -> new id
    first_settings = {}
    for app, path, src in srcs:
        ids = {}
        n_new = 0
        # ---- accounts ----
        for u in rows(src, 'users', USER_COLS):
            key = u['username'].lower()
            if key in by_name:
                uid = ids[u['id']] = by_name[key]
                e = dict(c.execute('select * from users where id = ?', (uid,)).fetchone())
                more = json.loads(e['merged_passwords'] or '[]')
                if u['password'] != e['password'] and u['password'] not in more:
                    more.append(u['password'])
                    # (the same password or not, its hashes differ (each salted): either is good, whichever it is)
                    report['notes'].append(('account', f"{u['username']}: its password on {app}'s server works too, until it signs in with one of them"))
                totp = {}
                if u['totp_secret'] and not e['totp_secret']:
                    totp = {'totp_secret': u['totp_secret'], 'totp_step': u['totp_step'], 'recovery': u['recovery']}
                elif u['totp_secret'] and u['totp_secret'] != e['totp_secret']:
                    report['notes'].append(('account', f"{u['username']}: two-step sign-in on both: the first server's kept ({app}'s entry in the authenticator app no longer works)"))
                upd = {'merged_passwords': json.dumps(more) if more else None,
                       'admin': max(e['admin'], u['admin'] or 0), 'disabled': max(e['disabled'], u['disabled'] or 0),
                       'created_at': min(e['created_at'], u['created_at'] or e['created_at']),
                       'last_seen': max(e['last_seen'] or 0, u['last_seen'] or 0) or None, **totp}
                if not e['name'] and u['name']:
                    upd['name'] = u['name']
                if not e['avatar'] and u['avatar']:
                    upd.update(avatar=u['avatar'], avatar_at=u['avatar_at'])
                c.execute(f"update users set {', '.join(f'{k} = ?' for k in upd)} where id = ?", (*upd.values(), uid))
                if e['username'] not in report['merged']:
                    report['merged'].append(e['username'])
                continue
            space = u['space'] if u['space'] and not c.execute('select 1 from users where space = ?', (u['space'],)).fetchone() else None
            uid = c.execute('insert into users (username, password, admin, disabled, created_at, last_seen, space, totp_secret, totp_step, recovery, name, avatar, avatar_at) '
                            'values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                            (u['username'], u['password'], u['admin'] or 0, u['disabled'] or 0, u['created_at'] or now, u['last_seen'], space,
                             u['totp_secret'], u['totp_step'], u['recovery'], u['name'], u['avatar'], u['avatar_at'])).lastrowid
            ids[u['id']] = by_name[key] = uid
            n_new += 1
        report['moved'][f'{app}: accounts'] = len(ids)

        def user(old):
            return ids.get(old)

        # ---- invitations ----
        n = 0
        for i in rows(src, 'invites', ['code', 'created_by', 'created_at', 'expires_at', 'used_by', 'used_at']):
            n += c.execute('insert or ignore into invites (code, created_by, created_at, expires_at, used_by, used_at) values (?, ?, ?, ?, ?, ?)',
                           (i['code'], user(i['created_by']), i['created_at'], i['expires_at'], user(i['used_by']), i['used_at'])).rowcount
        report['moved'][f'{app}: invitations'] = n
        # ---- settings: the first server's, then what the others have that it doesn't ----
        for s in rows(src, 'settings', ['key', 'value']):
            if s['key'] not in SETTINGS:
                continue
            if s['key'] in first_settings:
                if first_settings[s['key']] != s['value']:
                    report['notes'].append(('setting', f"{s['key']}: {first_settings[s['key']]} kept ({app}'s server had {s['value']})"))
                continue
            first_settings[s['key']] = s['value']
            c.execute('insert or replace into settings (key, value) values (?, ?)', (s['key'], s['value']))
        # ---- synced data ----
        n = 0
        for o in rows(src, 'sync_ops', ['user_id', 'seq', 'op_id', 'device', 'at', 'body']):
            if user(o['user_id']):
                c.execute('insert into sync_ops (user_id, app, seq, op_id, device, at, body) values (?, ?, ?, ?, ?, ?, ?)',
                          (user(o['user_id']), app, o['seq'], o['op_id'], o['device'], o['at'], o['body']))
                n += 1
        report['moved'][f'{app}: sync changes'] = n
        n = 0
        for s in rows(src, 'sync_snapshots', ['user_id', 'seq', 'at', 'body']):
            if user(s['user_id']):
                c.execute('insert into sync_snapshots (user_id, app, seq, at, body) values (?, ?, ?, ?, ?)', (user(s['user_id']), app, s['seq'], s['at'], s['body']))
                n += 1
        report['moved'][f'{app}: sync copies'] = n
        # ---- shared workspaces ----
        shares = set()
        for s in rows(src, 'shares', ['id', 'root', 'created_at', 'name', 'symbol']):
            if c.execute('select 1 from shares where id = ?', (s['id'],)).fetchone():
                report['notes'].append(('left', f"{app}: the shared workspace {s['name'] or s['id']}: one by its id moved already"))
                continue
            c.execute('insert into shares (id, app, root, created_at, name, symbol) values (?, ?, ?, ?, ?, ?)',
                      (s['id'], app, s['root'], s['created_at'], s['name'] or '', s['symbol'] or ''))
            shares.add(s['id'])
        report['moved'][f'{app}: shared workspaces'] = len(shares)
        for m in rows(src, 'share_members', ['share_id', 'user_id', 'role', 'at']):
            if m['share_id'] in shares and user(m['user_id']):
                c.execute('insert or ignore into share_members (share_id, user_id, role, at) values (?, ?, ?, ?)', (m['share_id'], user(m['user_id']), m['role'], m['at']))
        for o in rows(src, 'share_ops', ['share_id', 'seq', 'op_id', 'user_id', 'device', 'at', 'body']):
            if o['share_id'] in shares:
                c.execute('insert into share_ops (share_id, seq, op_id, user_id, device, at, body) values (?, ?, ?, ?, ?, ?, ?)',
                          (o['share_id'], o['seq'], o['op_id'], user(o['user_id']), o['device'], o['at'], o['body']))
        for s in rows(src, 'share_snapshots', ['share_id', 'seq', 'at', 'body']):
            if s['share_id'] in shares:
                c.execute('insert into share_snapshots (share_id, seq, at, body) values (?, ?, ?, ?)', (s['share_id'], s['seq'], s['at'], s['body']))
        # ---- mail (numbered anew: a reply's invitation by its new number) ----
        mail_ids = {}
        kept = []
        for m in sorted(rows(src, 'mail', ['id', 'to_id', 'from_id', 'from_name', 'kind', 'share_id', 'ws_name', 'ws_symbol', 'role', 'answer',
                                           'invite_id', 'at', 'answered_at', 'deleted', 'seen']), key=lambda m: m['id']):
            if not user(m['to_id']):
                continue
            mail_ids[m['id']] = c.execute(
                'insert into mail (app, to_id, from_id, from_name, kind, share_id, ws_name, ws_symbol, role, answer, at, answered_at, deleted, seen) '
                'values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                (app, user(m['to_id']), user(m['from_id']), m['from_name'] or '', m['kind'], m['share_id'], m['ws_name'] or '', m['ws_symbol'] or '',
                 m['role'], m['answer'], m['at'], m['answered_at'], m['deleted'], m['seen'])).lastrowid
            kept.append(m)
        for m in kept:
            if m['invite_id'] is not None:
                c.execute('update mail set invite_id = ? where id = ?', (mail_ids.get(m['invite_id']), mail_ids[m['id']]))
        report['moved'][f'{app}: mail'] = len(kept)
        # ---- the security record ----
        n = 0
        for e in rows(src, 'events', ['at', 'user_id', 'username', 'kind', 'ip', 'agent', 'actor', 'detail', 'tried']):
            c.execute('insert into events (at, user_id, username, kind, ip, agent, actor, detail, tried) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                      (e['at'], user(e['user_id']), e['username'], e['kind'], e['ip'], e['agent'], e['actor'], e['detail'], e['tried']))
            n += 1
        report['moved'][f'{app}: security record'] = n
        c.execute("insert into events (at, kind, detail) values (?, 'migrated', ?)", (now, f'from {app}-server 1.x ({path.name}): {len(ids)} accounts'))

        # ---- the app's own tables and files: its plugin's ----
        plugin = plugins.get(app)
        hooks = getattr(plugin, 'importers', []) if plugin else []
        if hooks:
            move = Move(app, src, db, ids, path.parent, Path(data_dir), dry, report)
            for fn in hooks:
                fn(move)
        else:
            left = sorted(t for t in tables(src) - CORE_TABLES if not t.startswith('sqlite_'))
            for t in left:
                k = src.execute(f'select count(*) from {t}').fetchone()[0]
                if k:
                    report['notes'].append(('left', f'{app}: its table {t} ({k} rows): no {app} plugin here that takes it'))
            folders = sorted(f.name for f in path.parent.iterdir() if f.is_dir() and f.name not in ('backups',))
            for f in folders:
                report['notes'].append(('left', f'{app}: the folder {f}/ beside its database: no {app} plugin here that takes it'))


ORDER = ['accounts', 'sync changes', 'sync copies', 'shared workspaces', 'mail', 'invitations', 'security record']
NOTES = {'account': ('Accounts made one', 'cyan'), 'left': ('Not moved', 'yellow'), 'setting': ('Settings that differed: the first kept', 'magenta'),
         'app': ("The apps' own", 'blue')}


def show(report, dry, console=None):
    """The report, as the command prints it: what moved, app by app, and what to know (rich: plain where it's no terminal)."""
    from rich import box
    from rich.console import Console, Group
    from rich.panel import Panel
    from rich.table import Table
    from rich.text import Text
    console = console or Console()
    apps = list(dict.fromkeys(k.split(': ', 1)[0] for k in report['moved']))
    whats = list(dict.fromkeys(k.split(': ', 1)[1] for k in report['moved']))
    whats = [w for w in ORDER if w in whats] + [w for w in whats if w not in ORDER and w != 'bytes of files']
    table = Table(box=box.SIMPLE_HEAD, pad_edge=False, header_style='bold')
    table.add_column('')
    for a in apps:
        table.add_column(a, justify='right')
    # (first what each app's data holds, as its plugin tells (its links, its references), then how it's kept)
    held = list(dict.fromkeys(w for a in apps for w in report['holds'].get(a, {})))
    for w in held:
        table.add_row(Text(w, style='bold'), *[Text('–', style='dim') if w not in report['holds'].get(a, {}) else Text(f"{report['holds'][a][w]:,}", style='bold') for a in apps])
    if held:
        table.add_section()
    for w in whats:
        cells = []
        for a in apps:
            n = report['moved'].get(f'{a}: {w}')
            size = report['moved'].get(f'{a}: bytes of files') if w == 'files' else None
            cells.append(Text('–', style='dim') if n is None else Text(f'{n:,}' + (f' ({size / 1e6:,.1f} MB)' if size else ''), style='dim' if n == 0 else ''))
        table.add_row(w, *cells)
    head = Text.assemble(('Would move' if dry else 'Moved', 'bold green' if not dry else 'bold'), f" {report['accounts']} account{'' if report['accounts'] == 1 else 's'}")
    if report['merged']:
        head.append(f" ({len(report['merged'])} on more than one server, made one: {', '.join(report['merged'])})", style='dim')
    parts = [head, table]
    for kind, (title, colour) in NOTES.items():
        texts = [t for k, t in report['notes'] if k == kind]
        if texts:
            parts.append(Text(title, style=f'bold {colour}'))
            parts += [Text.assemble(('  • ', colour), t) for t in texts]
    foot = ('A dry run: nothing changed. Run it again without --dry-run to move it.' if dry
            else 'Everyone signs in again; a hub or an extension connects again.')
    parts.append(Text(foot, style='dim'))
    console.print(Panel(Group(*parts), title="[bold]Moving 1.x servers in[/]", title_align='left', border_style='dim', expand=False))
