"""The server's database: one SQLite file in the data folder (copy it to back up)."""
import hashlib
import re
import sqlite3
import threading
import time

SCHEMA = '''
create table if not exists users (
  id integer primary key,
  username text not null unique collate nocase,
  password text not null,          -- scrypt hash (see auth.py)
  admin integer not null default 0,
  disabled integer not null default 0,
  created_at real not null,
  last_seen real,
  space text,                      -- (the account's key for its data in the browser: random, its own; see _v1)
  totp_secret text,                -- (two-step sign-in, when turned on: see totp.py)
  totp_pending text,
  totp_step integer,
  recovery text,
  name text,                       -- (a name to go by, beside the username one signs in with; may be empty)
  avatar text,                     -- (a profile photo: a small image as a data: URL, and when it was set)
  avatar_at real,
  color text                       -- (its letter's circle where it has no photo: one of PALETTE, picked at random as it's made)
);
create table if not exists sessions (
  token text primary key,          -- (stored hashed: see auth.py)
  user_id integer not null references users(id) on delete cascade,
  created_at real not null,
  expires_at real not null,
  agent text,
  ip text,                         -- (where it was last used from, and when)
  last_seen real,
  kind text not null default 'cookie', -- cookie (a browser signed in here) | token (given to a hub or an extension: Authorization: Bearer)
  apps text,                       -- (a token: the apps it may be used for, JSON; none: all)
  client text                      -- (a token: where it was given: the hub's origin)
);
create table if not exists invites (
  code text primary key,
  created_by integer references users(id) on delete set null,
  created_at real not null,
  expires_at real,
  used_by integer references users(id) on delete set null,
  used_at real
);
create table if not exists settings (key text primary key, value text not null);
-- sync (each account's data in each app, kept here and passed between its browsers): changes in the order they came,
-- each numbered (seq) and applied once (its id); now and then a whole copy (a snapshot) the older changes fold into
create table if not exists sync_ops (
  user_id integer not null references users(id) on delete cascade,
  app text not null,               -- (whose data: each app its own, numbered on its own)
  seq integer not null,
  op_id text not null,
  device text,
  at real not null,
  body text not null,
  primary key (user_id, app, seq),
  unique (user_id, app, op_id)
);
create table if not exists sync_snapshots (
  user_id integer not null references users(id) on delete cascade,
  app text not null,
  seq integer not null,
  at real not null,
  body text not null,
  primary key (user_id, app)
);
-- workspaces shared between accounts: each its own data, kept in step like an account's (its changes numbered,
-- now and then a whole copy), for its members to see and (owner, editors) change. Asked by mail to join.
create table if not exists shares (
  id text primary key,
  app text not null,               -- (which app's data it is: its members see it in that app; its ops and copies go with it)
  root text not null,              -- (the workspace's id, the same in each member's data)
  created_at real not null,
  name text not null default '',   -- (the workspace's name and symbol as last changed, for mail about it)
  symbol text not null default ''
);
create table if not exists share_members (
  share_id text not null references shares(id) on delete cascade,
  user_id integer not null references users(id) on delete cascade,
  role text not null,              -- owner (one) | manager | editor | viewer
  at real not null,
  primary key (share_id, user_id)
);
create table if not exists share_ops (
  share_id text not null references shares(id) on delete cascade,
  seq integer not null,
  op_id text not null,
  user_id integer,
  device text,
  at real not null,
  body text not null,
  primary key (share_id, seq),
  unique (share_id, op_id)
);
create table if not exists share_snapshots (
  share_id text primary key references shares(id) on delete cascade,
  seq integer not null,
  at real not null,
  body text not null
);
create table if not exists mail (  -- each account's mailbox: asked to join a share, and the answers to its own asking
  id integer primary key,
  app text not null,               -- (the app it's about, as its share is: each app's mailbox its own)
  to_id integer not null references users(id) on delete cascade,
  from_id integer references users(id) on delete set null,
  from_name text not null default '', -- (who sent it, as they were then: kept after their account goes)
  kind text not null,              -- invite | reply | removed (let go by its owner) | left (someone left the owner's) | app (an app's own: body)
  share_id text,                   -- (the share it's about; kept, by name, after it goes)
  ws_name text not null default '',
  ws_symbol text not null default '',
  role text,                       -- (an invite: as what)
  answer text,                     -- (an invite: accepted | declined once answered; a reply: which)
  invite_id integer,               -- (a reply: to which invite)
  at real not null,
  answered_at real,
  deleted real,                    -- (put away by its owner: kept a while, to be undone)
  seen real                        -- (when its owner first had the Mailbox open with it in: read)
);
create index if not exists mail_to on mail(to_id, app, at);
create index if not exists mail_share on mail(share_id, kind);  -- (a share's invites: asked, taken back, ended with it)
create index if not exists mail_from on mail(from_id, kind);    -- (an account's invites waiting: how many)
create index if not exists share_members_user on share_members(user_id);
create table if not exists events (  -- the security record (see app.log): sign-ins, changes, an admin's doings
  id integer primary key,
  at real not null,
  user_id integer,                 -- (the account it's about; kept after the account goes, by name)
  username text,
  kind text not null,
  ip text,
  agent text,
  actor text,                      -- (an admin's doing: whose)
  detail text,
  tried text                       -- (signing in: the username typed, which may be no account's)
);
create index if not exists events_at on events(at);
create index if not exists events_user on events(user_id, at);
create unique index if not exists users_space on users(space);
create index if not exists sessions_user on sessions(user_id);
create index if not exists sessions_short on sessions(substr(token, 1, 16));
create index if not exists mail_deleted on mail(deleted) where deleted is not null;
create index if not exists invites_created_by on invites(created_by);
create index if not exists invites_used_by on invites(used_by);
-- the apps' own tables (see plugin.App.schema): how many of each app's steps have been run
create table if not exists app_schema (app text primary key, steps integer not null);
'''

DEFAULTS = {'signup': 'closed', 'session_days': '30', 'login_tries': '5', 'login_lock_minutes': '10', 'log_days': '90',
            'backup_hours': '24', 'backup_keep': '14'}  # (backups: one every backup_hours (0: none), the last backup_keep kept)  # signup: closed | invite | open


# The colours an account's letter in a circle may have (where it has no photo): the palette the apps had for their
# accent (see tint in pages/pages.js)
PALETTE = ('red', 'orange', 'yellow', 'lime', 'green', 'teal', 'sky', 'blue', 'purple', 'pink')


class TooNew(RuntimeError):
    """The database file (or an app's tables in it) is from a newer server than this one."""


class NotOurs(RuntimeError):
    """The database file isn't corecat's: a tabcat-server or bibcat-server 1.x one (moved in with the migrate command), or
    something else."""


def _statements(sql):
    """A script's statements one by one (executescript would end the migration's transaction): its comments left
    out, as they may hold a ';' (no string in it does)."""
    return [x.strip() for x in re.sub(r'--[^\n]*', '', sql).split(';') if x.strip()]


def _v1(conn):
    """corecat 1.0.0: the tables as SCHEMA has them (tabcat-server 1.x's, its device_tabs aside, now tabcat's own)."""
    for stmt in _statements(SCHEMA):
        conn.execute(stmt)
    # (each new account's key: random and its own, never another's (ids come round again once the newest account goes);
    # apart from SCHEMA, whose statements are split at each ';')
    conn.execute('create trigger if not exists users_space_new after insert on users when new.space is null '
                 'begin update users set space = lower(hex(randomblob(12))) where id = new.id; end')
    # (and its colour, at random from the palette: the apps' colours are their own, an account has none to choose)
    pick = ' '.join(f"when {i} then '{c}'" for i, c in enumerate(PALETTE))
    conn.execute('create trigger if not exists users_color_new after insert on users when new.color is null '
                 f'begin update users set color = case abs(random()) % {len(PALETTE)} {pick} end where id = new.id; end')


def _v2(conn):
    """An account made of two 1.x servers' (see migrate.py): the other server's password too, either good until it signs
    in with one (JSON: the hashes; none: just its own)."""
    conn.execute('alter table users add column merged_passwords text')


def _v3(conn):
    """An account's data in an app, saved as it was before something that could lose it (a browser's data put in its place, say): to
    look back at and put back (see routes/sync.py, saved). Kept a while, so many at most."""
    # (one statement at a time: executescript would end the step's transaction)
    conn.execute('''create table if not exists sync_saved (
  id integer primary key,
  user_id integer not null references users(id) on delete cascade,
  app text not null,
  at real not null,
  seq integer not null,            -- (how far it was: the change it was saved after)
  why text not null default '',    -- (the app's word for what was about to happen: 'replace', say)
  body text not null               -- (JSON: {snapshot, ops}, as /sync/state has it)
)''')
    conn.execute('create index if not exists sync_saved_user on sync_saved(user_id, app, at)')


def _v4(conn):
    """An account's vault (routes/account.py, vault): what its apps lock with a password of its own, in the browser, before it comes
    here. Only the vault's salt and its check are kept (JSON), no secret: the password never comes, nor the key."""
    conn.execute('alter table users add column vault text')


def _v5(conn):
    """Mail an app carries (kind 'app': routes/shares.py, mail): what it says, as the app has it (body, JSON), and the sender's note."""
    conn.execute('alter table mail add column body text')
    conn.execute("alter table mail add column note text not null default ''")


# Each version's step from the one before (index n takes version n to n + 1). Versions:
#   1  corecat 1.0.0
#   2  corecat 1.0.0: users.merged_passwords (moving 1.x servers in)
#   3  corecat 1.0.0: sync_saved (an account's data saved before something that could lose it)
#   4  corecat 1.1.0: users.vault (the account's vault: its salt and check)
#   5  corecat 1.3.0: mail.body, mail.note (mail an app carries)
MIGRATIONS = [_v1, _v2, _v3, _v4, _v5]
SCHEMA_VERSION = len(MIGRATIONS)


class DB:
    def __init__(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self.conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        with self.lock:
            self.conn.execute('pragma foreign_keys = on')
            self.conn.execute('pragma journal_mode = wal')
            # (WAL, as SQLite advises for it: a write waits for the disk only at checkpoints, not each time; never
            # corrupt, and a power cut may undo only the last writes. Each request notes when it was last used, so
            # waiting each time had every request take some 20 ms more)
            self.conn.execute('pragma synchronous = normal')
            self.migrate()
        self.app_steps = {}         # (app -> its schema steps, as last brought up: see migrate_app)
        self.volatile_more = set()  # (the apps' tables that change by themselves: see fingerprint)

    # The database's shape, by number (sqlite's user_version): 0 is a new file, or one made while 1.0.0 was being
    # written (before the number was kept); each step below takes it one further, in a transaction of its own, a copy
    # of the file kept first (<name>.v<n>.bak, beside it). A file from a newer server isn't opened: going back a
    # version would read what it doesn't know. New changes go at the end of MIGRATIONS (never edit one released).
    def migrate(self):
        have = self.conn.execute('pragma user_version').fetchone()[0]
        tables = {r[0] for r in self.conn.execute("select name from sqlite_master where type = 'table'")}
        if tables and 'app_schema' not in tables:
            raise NotOurs(f'{self.path} is not a corecat database' + (' (a tabcat-server or bibcat-server 1.x one: move it in with '
                          "the migrate command, not by opening it here)" if {'users', 'sync_ops'} <= tables else ''))
        if have > SCHEMA_VERSION:
            raise TooNew(f'{self.path} is from a newer server (database version {have}; this one knows up to '
                         f'{SCHEMA_VERSION}). Update the server, or use a copy made before.')
        if have == SCHEMA_VERSION:
            return
        if have > 0:
            self.backup_to(self.path.with_name(f'{self.path.name}.v{have}.bak'))  # (not for a new, empty file)
        for n in range(have, SCHEMA_VERSION):
            self.conn.execute('begin immediate')
            try:
                MIGRATIONS[n](self.conn)
                self.conn.execute(f'pragma user_version = {n + 1}')
                self.conn.execute('commit')
            except BaseException:
                self.conn.execute('rollback')
                raise

    # An app's tables (plugin.App.schema): its steps not yet run, each in a transaction of its own, a copy of the
    # file kept first (<name>.<app>.v<n>.bak) unless it's the app's first. One from a newer version of the app: TooNew.
    def migrate_app(self, app: str, steps: list):
        with self.lock:
            self.app_steps[app] = steps
            row = self.conn.execute('select steps from app_schema where app = ?', (app,)).fetchone()
            have = row[0] if row else 0
            if have > len(steps):
                raise TooNew(f'its tables are from a newer {app} (step {have}; this one knows up to {len(steps)})')
            if have == len(steps):
                return
            if have > 0:
                self.backup_to(self.path.with_name(f'{self.path.name}.{app}.v{have}.bak'))
            for n in range(have, len(steps)):
                self.conn.execute('begin immediate')
                try:
                    step = steps[n]
                    if callable(step):
                        step(self.conn)
                    else:
                        for stmt in _statements(step):
                            self.conn.execute(stmt)
                    self.conn.execute('insert into app_schema (app, steps) values (?, ?) on conflict(app) do update set steps = excluded.steps', (app, n + 1))
                    self.conn.execute('commit')
                except BaseException:
                    self.conn.execute('rollback')
                    raise

    def q(self, sql, *args):
        with self.lock:
            return self.conn.execute(sql, args).fetchall()

    def one(self, sql, *args):
        rows = self.q(sql, *args)
        return rows[0] if rows else None

    def run(self, sql, *args):
        with self.lock:
            cur = self.conn.execute(sql, args)
            return cur.lastrowid

    def setting(self, key):
        row = self.one('select value from settings where key = ?', key)
        return row['value'] if row else DEFAULTS.get(key)

    def set_setting(self, key, value):
        self.run('insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value', key, str(value))

    def backup_to(self, dest):
        with self.lock:
            target = sqlite3.connect(dest)
            self.conn.backup(target)
            target.close()

    # What the data says, as one hash: what a backup keeps that matters (every table but the sign-ins in use, the
    # security record and the tabs browsers have open now, which change by themselves; and when each account was
    # last seen), to tell a backup that would hold nothing new from the last one
    VOLATILE = {'sessions', 'events'}  # (and the apps': volatile_more)

    def fingerprint(self):
        h = hashlib.sha256()
        with self.lock:
            tables = [r[0] for r in self.conn.execute("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name")]
            for t in tables:
                if t in self.VOLATILE or t in self.volatile_more:
                    continue
                cols = [r[1] for r in self.conn.execute(f'pragma table_info("{t}")') if not (t == 'users' and r[1] == 'last_seen')]
                h.update(f'\0{t}\0'.encode())
                for row in self.conn.execute(f'select {", ".join(chr(34) + c + chr(34) for c in cols)} from "{t}" order by rowid'):
                    h.update(repr(tuple(row)).encode())
        return h.hexdigest()

    # Put back from a copy (a backup): its version checked first (a newer server's isn't taken, nor a file that isn't
    # the server's), then copied in whole over what's here, and brought up to this version
    def restore_from(self, src):
        check = sqlite3.connect(f'file:{src}?mode=ro', uri=True)
        try:
            have = check.execute('pragma user_version').fetchone()[0]
            tables = {r[0] for r in check.execute("select name from sqlite_master where type = 'table'")}
        finally:
            check.close()
        if have > SCHEMA_VERSION:
            raise TooNew(f'{src} is from a newer server (database version {have})')
        if not {'users', 'sync_ops', 'app_schema'} <= tables:
            raise ValueError(f'{src} is not a corecat database')
        with self.lock:
            source = sqlite3.connect(src)
            try:
                source.backup(self.conn)
            finally:
                source.close()
            self.migrate()
            for app, steps in self.app_steps.items():  # (the apps' tables too, as they were before)
                self.migrate_app(app, steps)

    # Move to another file: copied there whole, then used from there; the old file goes
    def move_to(self, dest):
        dest.parent.mkdir(parents=True, exist_ok=True)
        with self.lock:
            target = sqlite3.connect(dest)
            self.conn.backup(target)
            target.close()
            old, self.path = self.path, dest
            self.conn.close()
            self.conn = sqlite3.connect(dest, check_same_thread=False, isolation_level=None)
            self.conn.row_factory = sqlite3.Row
            self.conn.execute('pragma foreign_keys = on')
            self.conn.execute('pragma journal_mode = wal')
            self.conn.execute('pragma synchronous = normal')  # (as when opened: see __init__)
            for suffix in ('', '-wal', '-shm'):
                old.with_name(old.name + suffix).unlink(missing_ok=True)

    def purge_events(self):
        self.run('delete from events where at < ?', time.time() - float(self.setting('log_days') or 90) * 86400)

    def purge_invites(self):
        """Invitations used, or past their end, longer ago than the security record keeps its entries."""
        since = time.time() - float(self.setting('log_days') or 90) * 86400
        self.run('delete from invites where (used_at is not null and used_at < ?) or (expires_at is not null and expires_at < ?)', since, since)

    def purge_sessions(self):
        self.run('delete from sessions where expires_at < ?', time.time())
