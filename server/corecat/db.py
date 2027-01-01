"""The server's database: one SQLite file in the data folder (copy it to back up)."""
import contextlib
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


def _v6(conn):
    """The storage service (storage/: see .claude/tasks/63). Three layers:
    - blocks: an account's bytes, cut into blocks and kept once per account under their SHA-256 (on disk, in the store's folder;
      here only what's there);
    - objects: a file's content, its blocks in order; never changed (a new version is a new object);
    - nodes: what people and apps see, a tree per space ('files': the person's; 'apps/<app>': an app's own), with the trash,
      versions, shares with accounts, links anyone may open, apps' grants, and a change feed.
    Also the uploads under way (resumable), and each account's quota (users.store_quota: null, the server's default; -1, none)."""
    # (one statement at a time: executescript would end the migration's transaction)
    for stmt in '''
create table store_blocks (        -- a block of an account's, on disk once (its SHA-256 is of the bytes as sent: plain or sealed)
  account integer not null references users(id) on delete cascade,
  hash text not null,
  size integer not null,
  at real not null,
  backed real,                     -- (copied to the backup target)
  checked real,                    -- (last read back and found whole: the scrub)
  bad integer not null default 0,  -- (found damaged)
  primary key (account, hash)
);
create table store_objects (       -- a file's content: never changed
  id text primary key,
  account integer not null references users(id) on delete cascade,
  size integer not null,
  type text not null default '',
  sha256 text,                     -- (of the whole, for an open file: checked as it's made)
  locked integer not null default 0, -- (sealed in the browser with the vault: the server can't read it)
  blocks text not null,            -- (JSON: [[hash, size], ...] in order)
  at real not null
);
create index store_objects_account on store_objects(account);
create table store_nodes (         -- a folder or a file
  id text primary key,
  account integer not null references users(id) on delete cascade,
  space text not null,             -- 'files' | 'apps/<app>'
  parent text references store_nodes(id) on delete cascade,  -- (null: the space's root)
  kind text not null,              -- 'folder' | 'file'
  name text not null,              -- (sealed text, if name_locked)
  name_locked integer not null default 0,
  object text references store_objects(id),
  made real not null,
  changed real not null,
  trashed real,                    -- (in the trash since; a node within a trashed folder isn't marked itself)
  trashed_from text                -- (its parent then, to put it back)
);
create index store_nodes_parent on store_nodes(parent, name);
create index store_nodes_account on store_nodes(account, space);
create index store_nodes_trashed on store_nodes(account, trashed);
create table store_versions (      -- a file's earlier contents
  node text not null references store_nodes(id) on delete cascade,
  object text not null references store_objects(id),
  at real not null,
  primary key (node, object)
);
create table store_grants (        -- an app given a node (and what's in it) outside its own space
  node text not null references store_nodes(id) on delete cascade,
  app text not null,
  mode text not null,              -- 'read' | 'write'
  at real not null,
  primary key (node, app)
);
create table store_shares (        -- a node shared with another account of the server
  node text not null references store_nodes(id) on delete cascade,
  user_id integer not null references users(id) on delete cascade,
  role text not null,              -- 'viewer' | 'editor'
  app text,                        -- (made by an app (bibcat's shared collection): that app of theirs may read it too; else the files app only)
  at real not null,
  primary key (node, user_id)
);
create table store_links (         -- a node anyone with the link may read
  id text primary key,
  token text not null unique,      -- (stored hashed)
  node text not null references store_nodes(id) on delete cascade,
  account integer not null references users(id) on delete cascade,
  password text,                   -- (hashed, if it has one)
  expires real,
  at real not null,
  opened integer not null default 0
);
create table store_uploads (       -- an upload under way: resumable until it's done or expires
  id text primary key,
  account integer not null references users(id) on delete cascade,
  app text not null,
  parent text,                     -- (where the new file goes) or
  replace text,                    -- (the file it's a new version of)
  base text,                       -- (the object it was made from, for a new version: a newer one meanwhile is a conflict)
  name text not null,
  size integer not null,
  type text not null default '',
  locked integer not null default 0,
  sha256 text,
  blocks text not null,            -- (JSON: [[hash, size], ...], as the client cut it)
  at real not null,
  expires real not null
);
create table store_changes (       -- each account's tree, changed: numbered, for others to follow (a cursor)
  account integer not null references users(id) on delete cascade,
  seq integer not null,
  at real not null,
  kind text not null,              -- 'made' | 'changed' | 'renamed' | 'moved' | 'trashed' | 'restored' | 'deleted' | 'shared'
  node text not null,
  primary key (account, seq)
)
'''.split(';\n'):
        conn.execute(stmt)
    conn.execute('alter table users add column store_quota integer')


def _v7(conn):
    """Stars: an account's own marks on nodes it reaches (its own, an app's, what's shared with it), as a drive's 'starred'"""
    conn.execute('''create table store_stars (
  account integer not null references users(id) on delete cascade,
  node text not null references store_nodes(id) on delete cascade,  -- (purged: its stars with it)
  at real not null,
  primary key (account, node)
)''')
    conn.execute('create index store_stars_node on store_stars(node)')


def _v8(conn):
    """Recent: what an account used lately (a file opened or read by any app, a node it made, changed, renamed or moved), the latest
    time each. Kept short: an account's oldest past 500 go (storage/store.py, used)"""
    conn.execute('''create table store_recent (
  account integer not null references users(id) on delete cascade,
  node text not null references store_nodes(id) on delete cascade,
  at real not null,
  primary key (account, node)
)''')
    conn.execute('create index store_recent_at on store_recent(account, at)')


def _v9(conn):
    """The storage's references, tidied for hard links (one content, several nodes: decided 2026-12-15; hubcat's review, corecat 72):
    1. the same content one object: an account's objects of the same plain content (the same sha256 and size), or of the same sealed
       blocks, merged into the oldest, its nodes and versions pointing there; the others gone (their blocks are the same ones, and
       stay). From now on the database holds it: one object per (account, sha256);
    2. which blocks an object uses, one row each (store_object_blocks), not only in its JSON: GC asks it of every object;
    3. indexes for finding references backwards (an object's nodes and versions, the shares of an account, a node's links, an
       account's uploads);
    4. one plain name per folder (case aside), held by the database too (two uploads of a name at once can't both land); a clash
       already there is renamed "name (2)" first. Sealed names can't be compared, and the trash isn't a folder."""
    import json

    def merge(groups):
        for keep, *rest in groups:
            for old in rest:
                # (a version of a node that's now the node's own content, or twice: once)
                conn.execute('delete from store_versions where object = ? and (node in (select id from store_nodes where object = ?) '
                             'or node in (select node from store_versions where object = ?))', (old, keep, keep))
                conn.execute('update store_nodes set object = ? where object = ?', (keep, old))
                conn.execute('update store_versions set object = ? where object = ?', (keep, old))
                conn.execute('delete from store_objects where id = ?', (old,))
    ids = lambda rows: [r[0].split(',') for r in rows]
    merge(ids(conn.execute("select group_concat(id) from (select id, account, sha256, size from store_objects where sha256 is not null "
                           "order by at, id) group by account, sha256, size having count(*) > 1").fetchall()))
    merge(ids(conn.execute("select group_concat(id) from (select id, account, blocks, size from store_objects where locked = 1 "
                           "order by at, id) group by account, size, blocks having count(*) > 1").fetchall()))
    conn.execute('create unique index store_objects_content on store_objects(account, sha256) where sha256 is not null')
    conn.execute('''create table store_object_blocks (
  object text not null references store_objects(id) on delete cascade,
  seq integer not null,
  account integer not null,
  hash text not null,
  size integer not null,
  primary key (object, seq)
)''')
    conn.execute('create index store_object_blocks_hash on store_object_blocks(account, hash)')
    for oid, account, blocks in conn.execute('select id, account, blocks from store_objects').fetchall():
        conn.executemany('insert into store_object_blocks (object, seq, account, hash, size) values (?, ?, ?, ?, ?)',
                         [(oid, i, account, h, n) for i, (h, n) in enumerate(json.loads(blocks))])
    for stmt in ('create index store_nodes_object on store_nodes(object)', 'create index store_versions_object on store_versions(object)',
                 'create index store_shares_user on store_shares(user_id)', 'create index store_links_node on store_links(node)',
                 'create index store_uploads_account on store_uploads(account)'):
        conn.execute(stmt)
    # (4: a clash already there renamed first, the oldest keeping its name)
    for parent, name in conn.execute("select parent, name from store_nodes where trashed is null and name_locked = 0 and parent is not null "
                                     "group by parent, name collate nocase having count(*) > 1").fetchall():
        rows = conn.execute("select id, name from store_nodes where parent = ? and name = ? collate nocase and trashed is null and name_locked = 0 "
                            "order by made, id", (parent, name)).fetchall()
        taken = {r[0].lower() for r in conn.execute('select name from store_nodes where parent = ? and trashed is null and name_locked = 0', (parent,))}
        for nid, nm in rows[1:]:
            stem, dot, ext = nm.rpartition('.') if '.' in nm.strip('.') else (nm, '', '')
            for i in range(2, 10000):
                x = f'{stem} ({i}).{ext}' if dot else f'{nm} ({i})'
                if x.lower() not in taken:
                    break
            taken.add(x.lower())
            conn.execute('update store_nodes set name = ? where id = ?', (x, nid))
    conn.execute('create unique index store_nodes_name on store_nodes(parent, name collate nocase) where trashed is null and name_locked = 0')


def _v10(conn):
    """One drive, the apps pointing into it (.claude/tasks/74): where in an app each file is used; a merged file's old id; a grant made
    by picking a file (not by making it); and what a locked file was locked as (its `about`: no secret, and without it no other app
    could open it with the same vault)"""
    conn.execute('''create table store_uses (
  node text not null,              -- (no foreign key: gone for good, the use stays, `gone` set, till its app has let go of it)
  account integer not null references users(id) on delete cascade,
  app text not null,
  ref text not null,               -- the place in the app (bibcat: the reference's id)
  label text not null default '',  -- what a person calls it
  at real not null,
  gone real,
  primary key (node, app, ref)
)''')
    conn.execute('create index store_uses_app on store_uses(account, app)')
    conn.execute('create table store_alias (old text primary key, new text not null)')
    conn.execute('create index store_alias_new on store_alias(new)')
    conn.execute('alter table store_grants add column picked integer not null default 0')
    conn.execute('alter table store_objects add column about text')


# Each version's step from the one before (index n takes version n to n + 1). Versions:
#   1  corecat 1.0.0
#   2  corecat 1.0.0: users.merged_passwords (moving 1.x servers in)
#   3  corecat 1.0.0: sync_saved (an account's data saved before something that could lose it)
#   4  corecat 1.1.0: users.vault (the account's vault: its salt and check)
#   5  corecat 1.3.0: mail.body, mail.note (mail an app carries)
#   6  corecat 1.6.0: the storage service (store_*: blocks, objects, nodes, versions, grants, shares, links, uploads, changes;
#      users.store_quota)
#   7  corecat 1.6.0: store_stars (an account's starred nodes; apart from 6, which a dev build was already tried on)
#   8  corecat 1.6.0: store_recent (what an account used lately: opened, read, made or changed)
#   9  corecat 1.6.0: the storage's references tidied for hard links (hubcat's review, corecat 72): the same content one object,
#      store_object_blocks, reverse indexes, one plain name per folder
#  10  corecat 1.6.0: one drive, the apps pointing into it (store_uses, store_alias, store_grants.picked, store_objects.about); what
#      the apps kept in spaces of their own is moved by the store itself, as the server starts (storage/uses.py, gather)
MIGRATIONS = [_v1, _v2, _v3, _v4, _v5, _v6, _v7, _v8, _v9, _v10]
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
        if have < SCHEMA_VERSION:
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
        self._besides()

    # Tables beside the numbered versions: ones an older server finds and leaves be, so adding them doesn't make the database too
    # new for it (a server put back a version still opens it). Made at every open, and after a backup is put back.
    #   mail_via    corecat 1.11.0: who wrote mail on its sender's word ('askcat', for mail a model wrote)
    #   core_steps  corecat 1.12.0: an app's tool's changes as one step, to undo and redo at once (steps.py), kept 7 days
    def _besides(self):
        self.conn.execute('create table if not exists mail_via (mail_id integer primary key references mail(id) on delete cascade, via text not null)')
        self.conn.execute('''create table if not exists core_steps (
            id text primary key, user_id integer not null references users(id) on delete cascade, app text not null,
            label text not null, at real not null, state text not null, moved real, changes text not null, undone text)''')
        self.conn.execute('create index if not exists core_steps_user on core_steps (user_id, at)')
        # (1.13.0: which of a part-way step's changes are undone, as JSON; added to a 1.12.0 dev server's table as it is)
        if 'undone' not in {r[1] for r in self.conn.execute('pragma table_info(core_steps)')}:
            self.conn.execute('alter table core_steps add column undone text')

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

    @contextlib.contextmanager
    def all_or_nothing(self):
        """Several writes as one: all of them kept, or (stopped or failed midway) none"""
        with self.lock:
            if self.conn.in_transaction:
                yield
                return
            self.conn.execute('begin immediate')
            try:
                yield
                self.conn.execute('commit')
            except BaseException:
                self.conn.execute('rollback')
                raise

    def run(self, sql, *args):
        with self.lock:
            cur = self.conn.execute(sql, args)
            return cur.lastrowid

    def setting(self, key):
        row = self.one('select value from settings where key = ?', key)
        return row['value'] if row else DEFAULTS.get(key)

    def set_setting(self, key, value):
        self.run('insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value', key, str(value))

    # ---------- accounts, each with a number of its own for good ----------
    # SQLite gives the highest number again once that account is deleted, and what's kept by the number (a plugin's table not linked to
    # `users`, a folder on the disk, the security record) would then be the next account's. So the highest ever given is kept (a setting:
    # a server put back to 1.8.0 still opens the database), and the next account takes the one after it.
    HIGHEST = 'users_highest'

    def add_user(self, **cols) -> int:
        """An account made: its number, never one another had"""
        with self.all_or_nothing():
            n = max(int(self.setting(self.HIGHEST) or 0), self.one('select max(id) n from users')['n'] or 0) + 1
            self.conn.execute(f"insert into users (id, {', '.join(cols)}) values (?{', ?' * len(cols)})", (n, *cols.values()))
            self.set_setting(self.HIGHEST, n)
        return n

    def keep_highest(self, more=()):
        """The highest number known to have been given, kept: by the accounts there are, whatever tables have rows of an account and aren't
        linked to it (so they outlive it: the security record, some plugins'), and `more` (the folders on the disk). Asked as the server
        starts, and as a backup is put back"""
        with self.all_or_nothing():
            high = [int(self.setting(self.HIGHEST) or 0), self.one('select max(id) n from users')['n'] or 0, *more]
            for t in [r['name'] for r in self.q("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'")]:
                linked = {r['from'] for r in self.q(f'pragma foreign_key_list("{t}")') if r['table'] == 'users'}
                for c in {r['name'] for r in self.q(f'pragma table_info("{t}")')} & {'user_id', 'account'} - linked:
                    high.append(self.one(f'select max("{c}") n from "{t}" where typeof("{c}") = \'integer\' and "{c}" < 1000000000')['n'] or 0)
            if max(high) > int(self.setting(self.HIGHEST) or 0):
                self.set_setting(self.HIGHEST, max(high))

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
            before = int(self.setting(self.HIGHEST) or 0)  # (numbers given since that copy was made: not given again either)
            source = sqlite3.connect(src)
            try:
                source.backup(self.conn)
            finally:
                source.close()
            self.migrate()
            for app, steps in self.app_steps.items():  # (the apps' tables too, as they were before)
                self.migrate_app(app, steps)
            self.keep_highest([before])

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
