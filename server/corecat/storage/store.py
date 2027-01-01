"""Objects and nodes over the blocks: what people and apps see (the design: .claude/tasks/63).

Who asks is always an account and an app (`Who`): the app is the one whose API the request came by (/api/<app>/files), so the
hub's rule (an app's page asks only its own API) says which app it is. An app reaches:
- its own space ('apps/<app>'), all of it, and what it made wherever the person has moved it since (a grant of its own);
- what's been granted to it outside that (a person's "open in", another app's "hand to"), and what's in a granted folder;
- everything of the account, if it's the files app (`App(drive=True)`): the person's own view;
- another account's nodes shared with this one: the files app always, an app only for shares it made (bibcat's shared collection),
  and never a locked file of theirs (its key is the owner's vault's).

Nothing here deletes a block: GC (gc.py) does, by marking what objects still refer to. Deleting a node moves it to the trash; the
trash and old versions are emptied by their rules (jobs), and only then do their objects go."""
from __future__ import annotations

import hashlib
import json
import re
import secrets
import time

from .. import served
from .blocks import BlockError, MAX_BLOCK, StoreAway
from .uses import Uses

GB = 1024 ** 3
DEFAULTS = {
    'store_quota': str(5 * GB),        # (each account's, unless the admin says otherwise for it; -1: none)
    'store_floor': str(2 * GB),        # (free disk kept: below it, uploads stop)
    'store_trash_days': '30',
    'store_versions_keep': '10',       # (versions kept: the last N, and those of the last N days, whichever keeps more)
    'store_versions_days': '30',
}
UPLOAD_HOURS = 24
MOST_FILE = 1 << 40                     # (one file: 1 TB, where the account has no quota to say less)
SMALL = 256 * 1024                      # (a file's blocks are this big at least, on the whole (browsers cut 1 to 8 MB), but for FREE_BLOCKS)
FREE_BLOCKS = 64
MOST_UPLOADS = 300                      # (begun and not done, an account: past it, those left an hour are let go of, else no more)
MOST_LISTS = 64 * 1024 * 1024           # (and what their lists of blocks take in the database, in all)
LIVELY = 600                            # (seconds: an upload with no block for so long no longer counts in what's promised)
NAME_MAX = 255
SEALED_MAX = 2048                       # (a sealed name: base64 text of the sealed bytes)
BAD_NAME = re.compile(r'[\x00-\x1f/\\]')


class StoreError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


class DiskFull(StoreError):
    """The server's disk is at its floor (store_floor): nothing more is put on it. Whoever moves files in stops there, and tries again later"""
    def __init__(self):
        super().__init__(507, 'the server is low on disk space')


class Who:
    """Who asks: the account (a users row) and the app the request came by; `drive`: that app is the files app"""
    __slots__ = ('user', 'app', 'drive', 'picks')

    def __init__(self, user, app: str, drive: bool = False, picks: bool = False):
        self.user, self.app, self.drive, self.picks = user, app, drive, picks

    @property
    def uid(self) -> int:
        return self.user['id']


def _id() -> str:
    return secrets.token_hex(12)


def check_name(name, locked: bool) -> str:
    if not isinstance(name, str) or not name.strip():
        raise StoreError(400, 'a name')
    if locked:
        if len(name) > SEALED_MAX:
            raise StoreError(400, 'a sealed name too long')
        return name
    name = name.strip()
    if len(name) > NAME_MAX or BAD_NAME.search(name) or name in ('.', '..'):
        raise StoreError(400, "not a name: no / or \\, nor control characters, 255 at most")
    return name


class Hold:
    """Room held for what's being written (Store.hold)"""
    STEP = 8 * 1024 * 1024

    def __init__(self, store, uid, size, also):
        self.store, self.uid, self.also, self.size = store, uid, also, 0
        self._more(max(0, size))

    def _more(self, n):
        s = self.store
        with s.db.lock:
            s._room(self.uid, n, self.also)
            s._holding[self.uid] = s._holding.get(self.uid, 0) + n
            self.size += n

    def upto(self, size: int):
        """`size` bytes in all now: held, if they aren't yet"""
        if size <= self.size:
            return
        try:
            self._more(size - self.size + self.STEP)  # (a step ahead: not asked anew at every few bytes)
        except StoreError:
            self._more(size - self.size)

    def let_go(self):
        s = self.store
        with s.db.lock:
            left = s._holding.get(self.uid, 0) - self.size
            self.size = 0
            if left > 0:
                s._holding[self.uid] = left
            else:
                s._holding.pop(self.uid, None)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.let_go()


class Store(Uses):
    def __init__(self, db, blocks, notify=None):
        self.db, self.blocks = db, blocks
        self.notify = notify or (lambda uids, kind, data=None: None)
        self.mail = None  # (mail an account is sent (app, to, from, body): routes/files.py gives core.send_mail)
        self.thumbs = None  # (where the small pictures are kept (storage/thumbs.py): routes/files.py says; none, none made)
        self.pickers = set()  # (the apps whose files are the person's (App(picks=True), storage/uses.py))
        self.apps = set()  # (the names of the apps here: their folders in AppData)
        self.made = None  # (told of each new object (its row, its name): routes/files.py makes its picture in the background)
        self.waiting = {}  # (app -> when a file of it last found no room on the disk: the admin page says so)
        self._holding = {}  # (account -> bytes held for what's being written now: see hold)
        # (wrong passwords of links: 10 in ten minutes from an address; past 30 in a day for one link, whoever asks, one try at a time)
        from ..auth import Pace
        self.link_pace = Pace(each=10, window=600, free=30, steps=((100, 5), (300, 20), (None, 60)))
        self._salt, self._right = secrets.token_bytes(16), {}
        self._going = {}  # (upload -> [account, bytes still to come, when last heard of]: what uploads under way are promised)
        self._sent = {}  # (who sent it, through which app, into whose account -> {hash: when}: see _known)
        for k, v in DEFAULTS.items():
            if db.one('select 1 from settings where key = ?', k) is None:
                db.set_setting(k, v)

    # ---------- settings, quota, usage ----------
    def setting(self, key: str) -> int:
        return int(self.db.setting(key) or DEFAULTS[key])

    def quota(self, uid: int) -> int:
        """The account's quota in bytes; -1: none"""
        r = self.db.one('select store_quota from users where id = ?', uid)
        q = r['store_quota'] if r else None
        return self.setting('store_quota') if q is None else int(q)

    def used(self, uid: int) -> int:
        """Bytes the account's blocks take (each once: dedup within the account), trash and versions with them"""
        return self.db.one('select coalesce(sum(size), 0) n from store_blocks where account = ?', uid)['n']

    def usage(self, uid: int) -> dict:
        q = self.quota(uid)
        spaces = {r['space']: r['n'] for r in self.db.q(
            "select n.space, coalesce(sum(o.size), 0) n from store_nodes n join store_objects o on o.id = n.object where n.account = ? and n.kind = 'file' group by n.space", uid)}
        trash = self.db.one("select count(*) n from store_nodes where account = ? and trashed is not null", uid)['n']
        return {'used': self.used(uid), 'quota': q, 'spaces': spaces, 'trashed': trash}

    def _room(self, uid: int, more: int, also: int = 0):
        """Room for `more` bytes: the account's quota, and the disk's floor, with what's held for what's being written now"""
        q, held = self.quota(uid), self._holding
        if q >= 0 and self.used(uid) + also + held.get(uid, 0) + more > q:
            raise StoreError(507, 'over the account\'s storage quota')
        if not self.fits(more):
            raise DiskFull()

    def fits(self, size: int) -> bool:
        """Is there disk for `size` bytes more, its floor left free? What a plugin moving files in asks before each (`ingest` refuses one
        that doesn't fit, DiskFull)"""
        return self.blocks.free() - sum(list(self._holding.values())) - size >= self.setting('store_floor')

    def hold(self, uid: int, size: int = 0, also: int = 0) -> 'Hold':
        """Room for `size` bytes about to be written for this account, held till the `with` ends, so several at once can't each take the
        same free room. StoreError 507: none. For the apps' plugins too, for files they keep themselves:

            with core.store.hold(uid, content_length, also=what_the_plugin_keeps) as room:
                ... room.upto(size_so_far)        (more than was said, or nothing was: asked again; 507 if there's none)

        `also`: bytes the account has outside the storage that aren't in it as well. A plugin that keeps a copy of its own beside the
        storage's leaves those out: they're counted in the storage already, and would be twice"""
        return Hold(self, int(uid), int(size), int(also))

    def _promised(self, uid: int) -> int:
        """What the account's uploads under way are still to send (those heard of lately)"""
        now = time.time()
        for k in [k for k, v in list(self._going.items()) if now - v[2] > LIVELY]:
            self._going.pop(k, None)
        return sum(v[1] for v in list(self._going.values()) if v[0] == uid)

    # ---------- the tree ----------
    def root(self, uid: int, space: str) -> dict:
        """A space's root folder (made the first time)"""
        with self.db.lock:
            r = self.db.one('select * from store_nodes where account = ? and space = ? and parent is null', uid, space)
            if r:
                return r
            now, nid = time.time(), _id()
            self.db.run("insert into store_nodes (id, account, space, parent, kind, name, made, changed) values (?, ?, ?, null, 'folder', ?, ?, ?)",
                        nid, uid, space, space, now, now)
            return self.db.one('select * from store_nodes where id = ?', nid)

    def node(self, nid: str) -> dict:
        r = self.db.one('select * from store_nodes where id = ?', str(nid)) or self.db.one('select * from store_nodes where id = ?', self._real(nid))
        if not r:
            raise StoreError(404, 'no such file or folder')
        return r

    def path(self, n: dict) -> list:
        """The node and its folders up to the space's root: [node, parent, ..., root]"""
        out, seen = [n], {n['id']}
        while out[-1]['parent']:
            p = self.node(out[-1]['parent'])
            if p['id'] in seen:  # (never: moves refuse cycles)
                break
            seen.add(p['id'])
            out.append(p)
        return out

    def in_trash(self, n: dict) -> bool:
        return any(x['trashed'] is not None for x in self.path(n))

    def trash_keeps(self) -> float:
        """How long the trash keeps a thing, in seconds, by the setting as it is now. The tidy job goes by this, and so does `goes`"""
        return self.setting('store_trash_days') * 86400

    def goes(self, n: dict) -> float | None:
        """When a thing in the trash is gone for good (the first tidying from then on takes it): with a folder around it that's in the
        trash, if that goes first. None: it isn't in the trash"""
        since = [x['trashed'] for x in self.path(n) if x['trashed'] is not None]
        return min(since) + self.trash_keeps() if since else None

    # ---------- who may ----------
    def may(self, who: Who, n: dict, need: str = 'read') -> bool:
        # (need: 'read', 'write'; 'look', its name and small picture; 'put', something new in it. An app that picks its files from the
        # person's looks through them all, and puts new ones where the person says)
        chain = self.path(n)
        if n['account'] == who.uid:
            if who.drive or n['space'] == f'apps/{who.app}':
                return True
            if who.picks and n['space'] == 'files' and need in ('look', 'put'):
                return True
            ids = [x['id'] for x in chain]
            marks = ','.join('?' * len(ids))
            for g in self.db.q(f'select mode from store_grants where app = ? and node in ({marks})', who.app, *ids):
                if need in ('read', 'look') or g['mode'] == 'write':
                    return True
            return False
        # (another account's: shared with this one)
        if n['kind'] == 'file' and n['object'] and self.db.one('select locked from store_objects where id = ?', n['object'])['locked']:
            return False
        ids = [x['id'] for x in chain]
        marks = ','.join('?' * len(ids))
        for s in self.db.q(f'select role, app from store_shares where user_id = ? and node in ({marks})', who.uid, *ids):
            if not who.drive and s['app'] != who.app:
                continue
            if need in ('read', 'look') or s['role'] == 'editor':
                return True
        return False

    def need(self, who: Who, nid: str, need: str = 'read', trashed_ok: bool = False) -> dict:
        n = self.node(nid)
        if not self.may(who, n, need):
            raise StoreError(404, 'no such file or folder')  # (as if not there: nothing said of others' files)
        if not trashed_ok and self.in_trash(n):
            raise StoreError(404, 'in the trash')
        return n

    def place(self, who: Who, parent: str | None) -> dict:
        """Where something new goes: the folder given (written to), or the app's own space (the files app: My files)"""
        if parent:
            p = self.need(who, parent, 'put')
            if p['kind'] != 'folder':
                raise StoreError(400, 'not a folder')
            return p
        if who.picks and not who.drive:
            return self.appdata(who.uid, who.app)
        return self.root(who.uid, 'files' if who.drive else f'apps/{who.app}')

    def _own(self, who: Who, nid: str):
        """What an app makes stays the app's wherever the person moves it (decision 1): a write grant of its own on the node, not
        only its space"""
        if not who.drive:
            self.db.run("insert or ignore into store_grants (node, app, mode, at) values (?, ?, 'write', ?)", nid, who.app, time.time())

    def _owners_lock(self, who: Who, account: int, *locked):
        """Locking is the owner's alone, with their vault: locked by an editor, the owner couldn't open it, and its plain versions go"""
        if account != who.uid and any(locked):
            raise StoreError(403, 'only its owner locks it')

    # ---------- changes ----------
    def changed(self, uid: int, kind: str, nid: str):
        with self.db.lock:
            seq = (self.db.one('select max(seq) n from store_changes where account = ?', uid)['n'] or 0) + 1
            self.db.run('insert into store_changes (account, seq, at, kind, node) values (?, ?, ?, ?, ?)', uid, seq, time.time(), kind, nid)
        self.notify([uid], 'files', {'seq': seq})
        # (those it's shared with: their Shared view moved on)
        n = self.db.one('select * from store_nodes where id = ?', nid)
        if n:
            self._tell_sharers(self._sharers(n))
        return seq

    def _sharers(self, n: dict) -> set:
        """The accounts it's shared with, itself or a folder it's in"""
        ids = [x['id'] for x in self.path(n)]
        marks = ','.join('?' * len(ids))
        return {r['user_id'] for r in self.db.q(f'select distinct user_id from store_shares where node in ({marks})', *ids)}

    def _tell_sharers(self, users: set):
        if users:
            self.notify(list(users), 'files', {'shared': True})

    def changes(self, uid: int, after: int, limit: int = 1000) -> dict:
        rows = self.db.q('select seq, at, kind, node from store_changes where account = ? and seq > ? order by seq limit ?', uid, int(after), limit)
        head = self.db.one('select max(seq) n from store_changes where account = ?', uid)['n'] or 0
        return {'changes': [dict(r) for r in rows], 'head': head, 'more': len(rows) == limit}

    # ---------- what a node is, said ----------
    def info(self, n: dict) -> dict:
        out = {'id': n['id'], 'kind': n['kind'], 'name': n['name'], 'name_locked': bool(n['name_locked']), 'parent': n['parent'],
               'space': n['space'], 'made': n['made'], 'changed': n['changed'], 'trashed': n['trashed'], 'owner': n['account']}
        if n['trashed'] is not None:  # (what's in a trashed folder isn't marked itself: `get` says its folder's)
            out['goes'] = self.goes(n)
        if n['kind'] == 'file' and n['object']:
            o = self.db.one('select size, type, locked, sha256, about from store_objects where id = ?', n['object'])
            out |= {'size': o['size'], 'type': o['type'], 'locked': bool(o['locked']), 'sha256': o['sha256'], 'object': n['object'],
                    'versions': self.db.one('select count(*) n from store_versions where node = ?', n['id'])['n']}
            if not o['locked'] and served.shown(o['type']):
                out['opens'] = True  # (the browser shows it, opened at its address: see served.py; else it's a download)
            if o['locked'] and o['about']:
                out['about'] = o['about']  # (what it was locked as: the vault opens it with that, in any app)
            if self.thumbs:
                from . import thumbs
                out['thumb'] = thumbs.has(self, n['account'], n['object'])
        return out

    def sizes(self, who: Who, folders: list) -> dict:
        """The bytes in each of these folders ({id: bytes}): the files in it at any depth, as they are now (not their versions, nor
        what's in the trash). One query for them all. A folder this app may not read what's in (it only looks through My files): left out"""
        ids = [f['id'] for f in folders if f['kind'] == 'folder' and
               ((who.drive and f['owner'] == who.uid) or self.may(who, self.node(f['id'])))]
        if not ids:
            return {}
        rows = self.db.q(f'''with recursive inside(top, id, object) as (
            select id, id, object from store_nodes where id in ({','.join('?' * len(ids))})
            union all select i.top, n.id, n.object from inside i join store_nodes n on n.parent = i.id where n.trashed is null)
            select i.top, sum(o.size) n from inside i join store_objects o on o.id = i.object group by i.top''', *ids)
        return dict.fromkeys(ids, 0) | {r['top']: r['n'] for r in rows}

    def spaces(self, who: Who) -> list:
        """The spaces this app reaches, each its root folder and the bytes in it: the files app, the person's own files and every app's
        that has one; another app, its own"""
        uid = who.uid
        names = ['files'] + sorted(r['space'] for r in self.db.q(
            "select distinct space from store_nodes where account = ? and parent is null and space like 'apps/%'", uid)) if who.drive else \
            ['files'] if who.picks else [f'apps/{who.app}']
        use = self.usage(uid)['spaces']
        return [{'space': s, 'root': self.info(self.root(uid, s)), 'bytes': use.get(s, 0)} for s in names]

    def list(self, who: Who, folder: str | None, offset: int = 0, limit: int = 500) -> dict:
        f = self.need(who, folder, 'look') if folder else self.place(who, None)
        if f['kind'] != 'folder':
            raise StoreError(400, 'not a folder')
        rows = self.db.q("select * from store_nodes where parent = ? and trashed is null order by kind desc, name collate nocase limit ? offset ?",
                         f['id'], min(int(limit), 2000), int(offset))
        total = self.db.one('select count(*) n from store_nodes where parent = ? and trashed is null', f['id'])['n']
        folder = self.info(f)
        if f['id'] in (size := self.sizes(who, [folder])):
            folder['size'] = size[f['id']]
        return {'folder': folder, 'nodes': [self.info(r) for r in rows], 'total': total}

    # ---------- making and changing ----------
    def _free_name(self, parent: str, name: str, locked: bool, conflict: str, but: str | None = None) -> str:
        """`name`, or (conflict 'rename') 'name (2).ext' if one's there; 409 if one's there (conflict 'fail'). Sealed names can't be
        compared (each sealing differs): never a clash"""
        if locked:
            return name
        taken = lambda x: self.db.one('select 1 from store_nodes where parent = ? and trashed is null and name_locked = 0 and name = ? collate nocase and id != ?',
                                      parent, x, but or '') is not None
        if not taken(name):
            return name
        if conflict != 'rename':
            raise StoreError(409, 'a file or folder of that name is there')
        stem, dot, ext = name.rpartition('.') if '.' in name.strip('.') else (name, '', '')
        for i in range(2, 10000):
            x = f'{stem} ({i}).{ext}' if dot else f'{name} ({i})'
            if not taken(x):
                return x
        raise StoreError(409, 'too many of that name')

    def mkdir(self, who: Who, parent: str | None, name: str, name_locked=False, conflict='fail') -> dict:
        p = self.place(who, parent)
        self._owners_lock(who, p['account'], name_locked)
        with self.db.lock:
            name = self._free_name(p['id'], check_name(name, name_locked), name_locked, conflict)
            now, nid = time.time(), _id()
            self.db.run("insert into store_nodes (id, account, space, parent, kind, name, name_locked, made, changed) values (?, ?, ?, ?, 'folder', ?, ?, ?, ?)",
                        nid, p['account'], p['space'], p['id'], name, int(bool(name_locked)), now, now)
            self._own(who, nid)
        self.changed(p['account'], 'made', nid)
        return self.info(self.node(nid))

    def rename(self, who: Who, nid: str, name: str, name_locked=False) -> dict:
        n = self.need(who, nid, 'write')
        if not n['parent']:
            raise StoreError(400, "a space's root keeps its name")
        self._only_its_own(who, n)
        self._owners_lock(who, n['account'], name_locked, n['name_locked'])
        with self.db.lock:
            name = self._free_name(n['parent'], check_name(name, name_locked), name_locked, 'fail', but=n['id'])
            self.db.run('update store_nodes set name = ?, name_locked = ?, changed = ? where id = ?', name, int(bool(name_locked)), time.time(), n['id'])
        self.changed(n['account'], 'renamed', n['id'])
        return self.info(self.node(n['id']))

    def move(self, who: Who, nid: str, to: str, conflict='fail') -> dict:
        n = self.need(who, nid, 'write')
        self._only_its_own(who, n)
        dest = self.need(who, to, 'put')
        if dest['kind'] != 'folder':
            raise StoreError(400, 'not a folder')
        if not n['parent']:
            raise StoreError(400, "a space's root stays where it is")
        if dest['account'] != n['account']:
            raise StoreError(400, "to another account's folder: copy it instead")
        if any(x['id'] == n['id'] for x in self.path(dest)):
            raise StoreError(400, 'not into itself')
        if n['account'] != who.uid:
            self._within_share(who, n, dest)
        before = self._sharers(n)
        with self.db.lock:
            name = self._free_name(dest['id'], n['name'], bool(n['name_locked']), conflict, but=n['id'])
            self.db.run('update store_nodes set parent = ?, space = ?, name = ?, changed = ? where id = ?', dest['id'], dest['space'], name, time.time(), n['id'])
            # (what's in a folder moved to another space: of that space now)
            self._respace(n['id'], dest['space'])
        self.changed(n['account'], 'moved', n['id'])
        # (those who had it through a folder it has left: that folder is smaller now)
        self._tell_sharers(before - self._sharers(self.node(n['id'])))
        return self.info(self.node(n['id']))

    def _within_share(self, who: Who, n: dict, dest: dict):
        """Another account's, moved by an editor: only about in the folder shared with them to edit, and never to where others (someone
        else it's shared with, anyone with a link) would come to see it: that's its owner's to do"""
        above, to = [x['id'] for x in self.path(n)[1:]], [x['id'] for x in self.path(dest)]
        both = [x for x in above if x in to]
        q = ','.join('?' * len(both))
        mine = both and self.db.q(f"select node from store_shares where user_id = ? and role = 'editor' and (? or app = ?) and node in ({q})",
                                  who.uid, int(who.drive), who.app, *both)
        new = [x for x in to if x not in above]
        q = ','.join('?' * len(new))
        seen = new and (self.db.one(f'select 1 from store_links where node in ({q}) and (expires is null or expires > ?)', *new, time.time())
                        or self._sharers(dest) - self._sharers(n))
        if not mine or seen:
            raise StoreError(403, 'only its owner moves it there')

    def _respace(self, nid: str, space: str):
        for c in self.db.q('select id from store_nodes where parent = ?', nid):
            self.db.run('update store_nodes set space = ? where id = ?', space, c['id'])
            self._respace(c['id'], space)

    def copy(self, who: Who, nid: str, to: str | None, conflict='rename') -> dict:
        """A copy of a file (its content shared: a new node on the same object, free) into a folder of the asker's"""
        n = self.need(who, nid, 'read')
        if n['kind'] != 'file':
            raise StoreError(400, 'files only (a folder: its files, one by one)')
        o = self.db.one('select * from store_objects where id = ?', n['object'])
        dest = self.place(who, to)
        if dest['account'] != n['account']:
            # (another account's file, copied into one's own: its blocks copied into this account's domain)
            return self._copy_across(who, n, o, dest, conflict)
        with self.db.lock:
            name = self._free_name(dest['id'], n['name'], bool(n['name_locked']), conflict)
            now, cid = time.time(), _id()
            self.db.run("insert into store_nodes (id, account, space, parent, kind, name, name_locked, object, made, changed) values (?, ?, ?, ?, 'file', ?, ?, ?, ?, ?)",
                        cid, dest['account'], dest['space'], dest['id'], name, n['name_locked'], o['id'], now, now)
            self._own(who, cid)
        self.changed(dest['account'], 'made', cid)
        return self.info(self.node(cid))

    def _copy_across(self, who: Who, n: dict, o: dict, dest: dict, conflict: str) -> dict:
        self._owners_lock(who, dest['account'], o['locked'], n['name_locked'])
        for h in dict(json.loads(o['blocks'])):
            if not self.db.one('select 1 from store_blocks where account = ? and hash = ?', dest['account'], h):
                self._keep(dest['account'], h, self.blocks.get(o['account'], h))
        with self.db.lock:
            cid, now = _id(), time.time()
            oid = self._object(dest['account'], o['size'], o['type'], o['sha256'], bool(o['locked']), o['blocks'], now, o['about'])
            name = self._free_name(dest['id'], n['name'], bool(n['name_locked']), conflict)
            self.db.run("insert into store_nodes (id, account, space, parent, kind, name, name_locked, object, made, changed) values (?, ?, ?, ?, 'file', ?, ?, ?, ?, ?)",
                        cid, dest['account'], dest['space'], dest['id'], name, n['name_locked'], oid, now, now)
            self._own(who, cid)
        self.changed(dest['account'], 'made', cid)
        return self.info(self.node(cid))

    def trash(self, who: Who, nid: str) -> dict:
        n = self.need(who, nid, 'write')
        if not n['parent']:
            raise StoreError(400, "a space's root isn't deleted")
        if n['account'] != who.uid:
            raise StoreError(403, "only its owner deletes it")
        self._only_its_own(who, n)
        self.db.run('update store_nodes set trashed = ?, trashed_from = parent where id = ?', time.time(), n['id'])
        self.changed(n['account'], 'trashed', n['id'])
        return self.info(self.node(n['id']))

    def _only_its_own(self, who: Who, n: dict):
        """In My files an app deletes, renames and moves only what it made and nobody else uses, whatever its plugin asks (one made before files were the
        person's, say): a file it only points at, or one another app points at too, isn't its to (a new version of it, picked to write, is). Its use of it is (`unuse`)"""
        if who.drive or n['space'] != 'files' or n['account'] != who.uid:
            return
        ids = self._within(n['id'])
        for i in range(0, len(ids), 500):
            q = ','.join('?' * len(ids[i:i + 500]))
            part = ids[i:i + 500]
            if self.db.one(f'select 1 from store_grants where node in ({q}) and (app != ? or picked = 1)', *part, who.app) \
                    or self.db.one(f'select 1 from store_uses where node in ({q}) and app != ? and gone is null', *part, who.app) \
                    or self.db.one(f"select 1 from store_nodes n where n.id in ({q}) and n.kind = 'file' and not exists "
                                   f"(select 1 from store_grants g where g.node = n.id and g.app = ?)", *part, who.app):
                raise StoreError(403, "not this app's to change: it only uses it, or another app uses it too")

    def restore(self, who: Who, nid: str) -> dict:
        n = self.node(nid)
        # (an app that uses a file may bring it back, though it may only read it)
        uses = self.db.one('select 1 from store_uses where node = ? and account = ? and app = ? and gone is null', n['id'], who.uid, who.app)
        n = self.need(who, nid, 'read' if uses else 'write', trashed_ok=True)
        above = next((x for x in self.path(n) if x['trashed'] is not None), None)
        if above is None:
            raise StoreError(409, 'not in the trash')
        with self.db.lock:
            # (in a folder that was trashed: it alone comes back, to where that folder was)
            parent = above['trashed_from']
            p = self.db.one('select * from store_nodes where id = ?', parent) if parent else None
            # (its folder gone, or in the trash itself: back to the space's root)
            if not p or self.in_trash(p):
                p = self.root(n['account'], n['space'])
            name = self._free_name(p['id'], n['name'], bool(n['name_locked']), 'rename', but=n['id'])
            self.db.run('update store_nodes set trashed = null, trashed_from = null, parent = ?, name = ?, changed = ? where id = ?', p['id'], name, time.time(), n['id'])
        self.changed(n['account'], 'restored', n['id'])
        return self.info(self.node(n['id']))

    def trashed(self, who: Who) -> list:
        rows = self.db.q('select * from store_nodes where account = ? and trashed is not null order by trashed desc', who.uid)
        return [self.info(r) for r in rows if self.may(who, r)]

    def purge(self, uid: int, nid: str):
        """Gone for good (the trash emptied, or by its rule): the node and what's in it; their objects left to GC"""
        nid = self._real(nid)
        with self.db.lock:
            n = self.db.one('select * from store_nodes where id = ? and account = ?', nid, uid)
            if not n or n['trashed'] is None:
                raise StoreError(404, 'not in the trash')
            self._gone(nid)
            self.db.run('delete from store_nodes where id = ?', nid)  # (what's in it: on delete cascade)
        self.changed(uid, 'deleted', nid)

    # ---------- versions ----------
    def versions(self, who: Who, nid: str) -> list:
        n = self.need(who, nid, 'read')
        rows = self.db.q('select v.object, v.at, o.size from store_versions v join store_objects o on o.id = v.object where v.node = ? order by v.at desc', n['id'])
        return [{'object': r['object'], 'at': r['at'], 'size': r['size']} for r in rows]

    def restore_version(self, who: Who, nid: str, object_id: str) -> dict:
        n = self.need(who, nid, 'write')
        with self.db.lock:
            if not self.db.one('select 1 from store_versions where node = ? and object = ?', n['id'], object_id):
                raise StoreError(404, 'no such version')
            self._owners_lock(who, n['account'], self.db.one('select locked from store_objects where id = ?', object_id)['locked'])
            self._new_version(n, object_id)
        self.changed(n['account'], 'changed', n['id'])
        return self.info(self.node(n['id']))

    def delete_versions(self, who: Who, nid: str, objects=None) -> dict:
        """A file's earlier versions deleted (1.13.0): those named (their objects, as versions() gives them), or all of them; never
        what it is now. Their content goes at the next tidy (GC), once nothing else uses it. -> {deleted, versions: those left}"""
        n = self.need(who, nid, 'write')
        if objects is not None:
            objects = [str(o) for o in objects]
            if not objects or len(objects) > 1000:
                raise StoreError(400, 'objects: one version at least, 1000 at most')
        with self.db.lock:
            have = {r['object'] for r in self.db.q('select object from store_versions where node = ?', n['id'])}
            if objects is not None and not set(objects) <= have:
                raise StoreError(404, 'no such version')
            going = have if objects is None else set(objects)
            for o in going:
                self.db.run('delete from store_versions where node = ? and object = ?', n['id'], o)
            gone = len(going)
        if gone:
            self.changed(n['account'], 'changed', n['id'])
        return {'deleted': gone, 'versions': self.versions(who, nid)}

    def _new_version(self, n: dict, object_id: str):
        now = time.time()
        locked = lambda oid: bool(oid) and bool(self.db.one('select locked from store_objects where id = ?', oid)['locked'])
        if n['object'] and locked(object_id) and not locked(n['object']):
            # (locked now, however it came: nothing of it readable may stay, so its plain versions go, the one it replaces too (decided
            # 2026-12-14); their blocks left to GC. Locked versions, from before, can stay: the server can't read them anyway)
            self.db.run('delete from store_versions where node = ? and object in (select id from store_objects where locked = 0)', n['id'])
            self.db.run('update store_nodes set object = ?, changed = ? where id = ?', object_id, now, n['id'])
            return
        if n['object'] and n['object'] != object_id:
            self.db.run('insert or replace into store_versions (node, object, at) values (?, ?, ?)', n['id'], n['object'], now)
        self.db.run('delete from store_versions where node = ? and object = ?', n['id'], object_id)
        self.db.run('update store_nodes set object = ?, changed = ? where id = ?', object_id, now, n['id'])

    # ---------- uploads ----------
    def begin(self, who: Who, *, parent=None, replace=None, base=None, name='', size=0, type='', locked=False, sha256=None, blocks=None,
              name_locked=False, conflict='rename', about=None, join=False) -> dict:
        """An upload, begun: which of its blocks the server still needs. `replace`: a new version of that file (`base`: the object
        it was made from; a newer one there meanwhile: 409, a conflict). `blocks`: [[hash, size], ...] as the client cut it.
        `join`: once it's all here, a file of My files with this content already is the answer, no second one made (see _joined).
        Whether there's one isn't looked at, nor said, before that"""
        if not isinstance(size, int) or size < 0:
            raise StoreError(400, 'size: bytes')
        if not isinstance(blocks, list) or not all(isinstance(b, list) and len(b) == 2 and isinstance(b[0], str) and isinstance(b[1], int)
                                                    and 0 <= b[1] <= MAX_BLOCK and re.match(r'^[0-9a-f]{64}$', b[0]) for b in blocks):
            raise StoreError(400, f'blocks: [[sha256, size], ...], each {MAX_BLOCK} bytes at most')
        if sum(b[1] for b in blocks) != size:
            raise StoreError(400, 'the blocks add up to another size')
        if sha256 is not None and not (isinstance(sha256, str) and re.match(r'^[0-9a-f]{64}$', sha256)):
            raise StoreError(400, 'sha256: of the whole, hex')
        if size > MOST_FILE or len(blocks) > FREE_BLOCKS + size // SMALL:
            raise StoreError(413, 'a file of 1 TB at most' if size > MOST_FILE else 'too many blocks for its size')
        if replace:
            n = self.need(who, replace, 'write')
            if n['kind'] != 'file':
                raise StoreError(400, 'not a file')
            if base and n['object'] != base:
                raise StoreError(409, 'changed meanwhile: a newer version is there')
            # (a new version keeps its name, but for one way: locked with a locked name (its content and its name locked together, at
            # once: no moment where the content is locked and the name not), or opened again with a plain one)
            relabel = bool(name) and ((locked and name_locked) or (not locked and n['name_locked'] and not name_locked))
            account, parent = n['account'], None
            name = check_name(name, name_locked) if relabel else n['name']
        else:
            p = self.place(who, parent)
            account, parent = p['account'], p['id']
            name = check_name(name, name_locked)
        self._owners_lock(who, account, locked, name_locked)
        # (as a whole, over the quota: refused whatever of it is here already, or it would be read through at `finish` for nothing)
        q = self.quota(account)
        if q >= 0 and size > q:
            raise StoreError(507, 'over the account\'s storage quota')
        self._not_too_many(account, 80 * len(blocks))
        sizes = {b[0]: b[1] for b in blocks}
        missing = sorted(set(sizes) - self._known(who, account, sizes))
        coming = sum(sizes[h] for h in missing)
        uid, now = _id(), time.time()
        with self.db.lock:
            self._room(account, self._promised(account) + coming)
            self._going[uid] = [account, coming, now]
        self.db.run('insert into store_uploads (id, account, app, parent, replace, base, name, size, type, locked, sha256, blocks, at, expires) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    uid, account, who.app, parent, replace, base, json.dumps({'name': name, 'name_locked': bool(name_locked), 'conflict': conflict, 'relabel': bool(replace) and relabel, 'about': str(about)[:300] if about and locked else None,
                                                                              'join': join is True and not replace}),
                    size, served.kind(type) if type else '', int(bool(locked)), None if locked else sha256, json.dumps(blocks), now, now + UPLOAD_HOURS * 3600)
        return {'upload': uid, 'missing': missing}

    def _not_too_many(self, account: int, more: int):
        """So many uploads at once, and what their lists take: past that, those left for an hour let go of; still too many: 429"""
        for again in (True, False):
            n = self.db.one('select count(*) n, coalesce(sum(length(blocks)), 0) bytes from store_uploads where account = ?', account)
            if n['n'] < MOST_UPLOADS and n['bytes'] + more <= MOST_LISTS:
                return
            if again:
                now = time.time()
                for u in self.db.q('select id from store_uploads where account = ? and at < ?', account, now - 3600):
                    if now - self._going.get(u['id'], (0, 0, 0))[2] > 3600:
                        self._drop(u['id'])
        raise StoreError(429, 'too many uploads under way: let some finish first')

    def _drop(self, upload_id: str):
        self._going.pop(upload_id, None)
        self.db.run('delete from store_uploads where id = ?', upload_id)

    def _known(self, who: Who, account: int, hashes) -> set:
        """Of these blocks, those the account has that the asker may count on: in a file it can read already, or sent by it (the bytes, and
        checked) since the server started. Any other is asked for, whether it's there or not: a hash isn't a file, and whoever names one
        must neither learn that the account has it nor get what it's of (an editor of a folder the owner's other files; an app another's)"""
        hashes = json.dumps(list(hashes))
        have = {r['hash'] for r in self.db.q('select hash from store_blocks where account = ? and hash in (select value from json_each(?))', account, hashes)}
        if account == who.uid and who.drive or not have:
            return have
        known = have & set(self._sent.get((who.uid, who.app, account), ()))
        left = have - known
        while left:
            part = list(left)[:500]
            left -= set(part)
            may: dict = {}
            for r in self.db.q("""select distinct b.hash, n.node from store_object_blocks b join (select object, id node from store_nodes where account = ? and object is not null
                                  union select v.object, v.node from store_versions v join store_nodes m on m.id = v.node where m.account = ?) n on n.object = b.object
                                  where b.account = ? and b.hash in (select value from json_each(?))""", account, account, account, json.dumps(part)):
                if r['hash'] in known:
                    continue
                if r['node'] not in may:
                    n = self.node(r['node'])
                    may[r['node']] = self.may(who, n) and (account == who.uid or not self.in_trash(n))
                if may[r['node']]:
                    known.add(r['hash'])
        return known

    def _keep(self, account: int, h: str, data: bytes):
        """A block, kept for the account: its room held while it's written"""
        if self.db.one('select 1 from store_blocks where account = ? and hash = ?', account, h):
            self.blocks.put(account, h, data)  # (the bytes checked all the same; one that's gone from the disk, there again)
            return
        with self.hold(account, len(data)):
            self.blocks.put(account, h, data)
            self.db.run('insert or ignore into store_blocks (account, hash, size, at) values (?, ?, ?, ?)', account, h, len(data), time.time())

    def _upload(self, who: Who, upload_id: str) -> dict:
        u = self.db.one('select * from store_uploads where id = ?', str(upload_id))
        if not u or u['app'] != who.app or (u['account'] != who.uid and not self._shared_write(who, u)):
            raise StoreError(404, 'no such upload')
        if u['expires'] < time.time():
            raise StoreError(410, 'the upload expired: begin again')
        return u

    def _shared_write(self, who: Who, u: dict) -> bool:
        target = u['replace'] or u['parent']
        return bool(target) and self.may(who, self.node(target), 'write')

    def put_block(self, who: Who, upload_id: str, h: str, data: bytes) -> dict:
        u = self._upload(who, upload_id)
        wanted = {b[0]: b[1] for b in json.loads(u['blocks'])}
        if h not in wanted:
            raise StoreError(400, "not one of this upload's blocks")
        if len(data) != wanted[h]:
            raise StoreError(400, 'not the size it was said to be')
        try:
            self._keep(u['account'], h, data)
        except StoreAway:
            raise
        except BlockError as e:
            raise StoreError(400, str(e)) from None
        sent = self._sent.setdefault((who.uid, who.app, u['account']), {})
        new = h not in sent
        sent[h] = time.time()
        while len(sent) > 100_000:  # (the oldest forgotten: sent again, should they be wanted)
            sent.pop(next(iter(sent)), None)
        if (g := self._going.get(u['id'])):
            g[1], g[2] = max(0, g[1] - (len(data) if new else 0)), time.time()
        return {'ok': True}

    def status(self, who: Who, upload_id: str) -> dict:
        u = self._upload(who, upload_id)
        wanted = {b[0] for b in json.loads(u['blocks'])}
        return {'upload': u['id'], 'missing': sorted(wanted - self._known(who, u['account'], wanted)), 'expires': u['expires']}

    def put_file(self, who: Who, name: str, data: bytes, type: str = '', folder=None, conflict: str = 'rename') -> dict:
        """A file made from these bytes, in one call (1.13.0): an export an app's tool gives the person (bibcat's BibTeX), in the
        app's own place, or `folder`. A name taken there: as an upload's (`conflict`: 'rename', a number added). -> the file's info.
        StoreError 507 when there's no room (the account's quota, or the disk)"""
        if isinstance(data, (bytearray, memoryview)):
            data = bytes(data)
        if not isinstance(data, bytes):
            raise StoreError(400, 'data: bytes')
        parts = [data[i:i + MAX_BLOCK] for i in range(0, len(data), MAX_BLOCK)] or [b'']
        blocks = [[hashlib.sha256(p).hexdigest(), len(p)] for p in parts]
        u = self.begin(who, parent=folder, name=name, size=len(data), type=type or 'application/octet-stream',
                       sha256=hashlib.sha256(data).hexdigest(), blocks=blocks, conflict=conflict)
        need = set(u.get('missing') or u.get('need') or [b[0] for b in blocks])
        for (h, _), p in zip(blocks, parts):
            if h in need:
                self.put_block(who, u['upload'], h, p)
                need.discard(h)
        return self.finish(who, u['upload'])

    def finish(self, who: Who, upload_id: str) -> dict:
        """The upload, made a file (or a new version of one): every block there, and an open file's whole hash as said"""
        u = self._upload(who, upload_id)
        blocks = json.loads(u['blocks'])
        st = self.status(who, upload_id)
        if st['missing']:
            raise StoreError(409, f"{len(st['missing'])} blocks still to send")
        if u['sha256'] and not u['locked']:
            whole = hashlib.sha256()
            for h, _ in blocks:
                whole.update(self.blocks.get(u['account'], h))
            if whole.hexdigest() != u['sha256']:
                self._drop(u['id'])  # (never to be asked again: each time would read it all)
                raise StoreError(400, 'the file is not what its hash says')
        meta = json.loads(u['name'])
        self._owners_lock(who, u['account'], u['locked'], meta['name_locked'] and not u['replace'])
        with self.db.lock:
            u = self._upload(who, upload_id)  # (asked twice at once: the other has made it)
            if meta.get('join') and (n := self._joined(who, u)):
                self._drop(u['id'])
                return self.info(n) | {'joined': True}
            now = time.time()
            oid = self._object(u['account'], u['size'], u['type'], u['sha256'], bool(u['locked']), u['blocks'], now, meta.get('about'))
            if u['replace']:
                n = self.node(u['replace'])
                if u['base'] and n['object'] != u['base']:
                    self._drop(u['id'])
                    raise StoreError(409, 'changed meanwhile: a newer version is there')
                self._new_version(n, oid)
                if meta.get('relabel'):
                    label = meta['name'] if meta['name_locked'] else self._free_name(n['parent'], meta['name'], False, 'rename', but=n['id'])
                    self.db.run('update store_nodes set name = ?, name_locked = ? where id = ?', label, int(meta['name_locked']), n['id'])
                nid, kind = n['id'], 'changed'
            else:
                p = self.node(u['parent'])
                name = self._free_name(p['id'], meta['name'], meta['name_locked'], meta['conflict'])
                nid, kind = _id(), 'made'
                self.db.run("insert into store_nodes (id, account, space, parent, kind, name, name_locked, object, made, changed) values (?, ?, ?, ?, 'file', ?, ?, ?, ?, ?)",
                            nid, u['account'], p['space'], p['id'], name, int(meta['name_locked']), oid, now, now)
                if u['account'] == who.uid:
                    self._own(who, nid)
            self._drop(u['id'])
        self.changed(u['account'], kind, nid)
        if self.made:
            self.made(oid, self.node(nid)['name'])
        return self.info(self.node(nid))

    def _joined(self, who: Who, u: dict) -> dict | None:
        """The file of My files an upload asked to join (`join`) is joined to: the account's own, of this very content, open, not in
        the trash, and one the app might have picked (`look`: an app that doesn't look through My files learns of none). One it reads
        already first, then the oldest. It may read it from then on, as if the person had picked it; the file itself isn't touched.
        Only from `finish`, where the app is known to have the content (its blocks sent by it or readable to it, the whole hash
        checked): a hash named by one that hasn't must not find a file. Under the database's lock"""
        if u['locked'] or not u['sha256'] or u['account'] != who.uid:
            return None
        fits = [n for n in self.db.q('''select n.* from store_objects o join store_nodes n on n.object = o.id where o.account = ? and o.sha256 = ? and o.size = ?
                                        and o.locked = 0 and n.account = o.account and n.space = 'files' and n.kind = 'file' and n.name_locked = 0 order by n.made, n.id''',
                                     who.uid, u['sha256'], u['size']) if not self.in_trash(n) and self.may(who, n, 'look')]
        n = next((n for n in fits if self.may(who, n)), fits[0] if fits else None)
        if n and not self.may(who, n):
            self._grant(n['id'], who.app, 'read', picked=1)
        return n

    def _object(self, account: int, size: int, type: str, sha256: str | None, locked: bool, blocks: str, now: float, about: str | None = None) -> str:
        """The object for this content: one the account has already, the same content (the same size and whole hash; locked, the
        same sealed blocks), or a new one. Several nodes pointing at one object are hard links (decided 2026-12-15): each its own
        name, folder, trash, star, shares, links; the content kept once, and gone (GC) only once no node nor version points at it;
        changed through one node, that node alone gets a new one (a new version). Under the database's lock"""
        same = (self.db.one('select id from store_objects where account = ? and locked = 0 and size = ? and sha256 = ? order by at limit 1',
                            account, size, sha256) if sha256 and not locked else
                self.db.one('select id from store_objects where account = ? and locked = ? and size = ? and blocks = ? order by at limit 1',
                            account, int(locked), size, blocks))
        if same:
            return same['id']
        oid = _id()
        self.db.run('insert into store_objects (id, account, size, type, sha256, locked, blocks, at, about) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    oid, account, size, type, sha256, int(locked), blocks, now, about if locked else None)
        # (which blocks it uses, one row each: what GC asks of every object, without reading their JSON (DB 9))
        for i, (h, n) in enumerate(json.loads(blocks)):
            self.db.run('insert into store_object_blocks (object, seq, account, hash, size) values (?, ?, ?, ?, ?)', oid, i, account, h, n)
        return oid

    # ---------- reading ----------
    def object_of(self, who: Who, nid: str, object_id: str | None = None) -> dict:
        n = self.need(who, nid, 'read')
        if n['kind'] != 'file':
            raise StoreError(400, 'not a file')
        oid = object_id or n['object']
        if oid != n['object'] and not self.db.one('select 1 from store_versions where node = ? and object = ?', n['id'], oid):
            raise StoreError(404, 'no such version')
        return self.db.one('select * from store_objects where id = ?', oid)

    def read(self, o: dict, start: int = 0, end: int | None = None):
        """The object's bytes [start, end), block by block"""
        end = o['size'] if end is None else min(end, o['size'])
        at = 0
        for h, size in json.loads(o['blocks']):
            if at + size > start and at < end:
                yield self.blocks.get(o['account'], h, max(0, start - at), min(size, end - at))
            at += size
            if at >= end:
                break

    # ---------- apps' grants ----------
    def grant(self, who: Who, nid: str, app: str, mode: str = 'read') -> dict:
        """Another app given a node of the account's (and what's in it): "open in pdfcat", "add to bibcat". The asker must be able to
        write it (to hand on write) or read it (to hand on read)"""
        if mode not in ('read', 'write'):
            raise StoreError(400, "mode: 'read' or 'write'")
        n = self.need(who, nid, mode)
        if n['account'] != who.uid:
            raise StoreError(403, "only its owner's apps hand it on")
        # (handed over, not made by it: not its to delete)
        self.db.run('insert into store_grants (node, app, mode, at, picked) values (?, ?, ?, ?, 1) on conflict(node, app) do update set mode = excluded.mode', n['id'], app, mode, time.time())
        self.changed(n['account'], 'shared', n['id'])
        return {'ok': True}

    def ungrant(self, who: Who, nid: str, app: str) -> dict:
        n = self.need(who, nid, 'read')
        if n['account'] != who.uid:
            raise StoreError(403, "only its owner's apps take it back")
        self.db.run('delete from store_grants where node = ? and app = ?', n['id'], app)
        return {'ok': True}

    # ---------- shares with other accounts ----------
    def share(self, who: Who, nid: str, user_id: int, role: str, app: str | None = None) -> dict:
        """A node shared with another account of the server (viewer, editor). Made by an app (bibcat's shared collection): that app
        of theirs may read it too; else their files app only. Its owner shares it, from the files app or the app that has it"""
        if role not in ('viewer', 'editor'):
            raise StoreError(400, "role: 'viewer' or 'editor'")
        n = self.need(who, nid, 'write')
        if n['account'] != who.uid:
            raise StoreError(403, 'only its owner shares it')
        if user_id == who.uid or not self.db.one('select 1 from users where id = ? and disabled = 0', user_id):
            raise StoreError(404, 'no such account')
        new = not self.db.one('select 1 from store_shares where node = ? and user_id = ?', n['id'], user_id)
        self.db.run('insert into store_shares (node, user_id, role, app, at) values (?, ?, ?, ?, ?) on conflict(node, user_id) do update set role = excluded.role, app = excluded.app',
                    n['id'], user_id, role, None if who.drive else (app or who.app), time.time())
        # (shared now, not a role changed: mail for it, to the one it's shared with. Its name only if it isn't locked: the server can't
        # read a locked one, and the page that can opens it from the node itself)
        if new and getattr(self, 'mail', None):
            self.mail(who.app, user_id, who.user, {'kind': 'store-share', 'node': n['id'], 'name': None if n['name_locked'] else n['name'],
                                                   'node_kind': n['kind'], 'role': role})
        self.changed(n['account'], 'shared', n['id'])
        self.notify([user_id], 'files', {'shared': True})
        return {'shares': self.shares(who, nid)}

    def unshare(self, who: Who, nid: str, user_id: int) -> dict:
        n = self.need(who, nid, 'read')
        if n['account'] != who.uid and user_id != who.uid:
            raise StoreError(403, 'only its owner, or one leaving it')
        self.db.run('delete from store_shares where node = ? and user_id = ?', n['id'], user_id)
        self.changed(n['account'], 'shared', n['id'])
        self.notify([user_id], 'files', {'shared': True})
        return {'ok': True}

    def shares(self, who: Who, nid: str) -> list:
        n = self.need(who, nid, 'read')
        rows = self.db.q('select s.user_id, s.role, s.app, s.at, u.username, u.name, u.color, u.avatar is not null has_avatar, u.avatar_at from store_shares s '
                         'join users u on u.id = s.user_id where s.node = ? order by s.at', n['id'])
        # (each as another account sees them, as core.person: their photo's address, their colour)
        return [{'user': r['user_id'], 'username': r['username'], 'name': r['name'] or '', 'role': r['role'], 'app': r['app'], 'at': r['at'], 'color': r['color'] or 'purple',
                 'avatar': f"/api/core/users/{r['user_id']}/avatar?v={int(r['avatar_at'] or 0)}" if r['has_avatar'] else None} for r in rows]

    def shared_with(self, who: Who) -> list:
        """What others have shared with this account (their nodes, as they are), for its Shared view"""
        rows = self.db.q('select n.*, s.role, s.app share_app from store_shares s join store_nodes n on n.id = s.node where s.user_id = ? order by s.at desc', who.uid)
        out = []
        for r in rows:
            if (not who.drive and r['share_app'] != who.app) or self.in_trash(r):
                continue
            owner = self.db.one('select username from users where id = ?', r['account'])
            out.append(self.info(r) | {'role': r['role'], 'from': owner['username'] if owner else ''})
        return out

    # ---------- stars, and what a list says of each node ----------
    def star(self, who: Who, nid: str, on: bool = True) -> dict:
        """Starred by this account (or not): any node it reaches. The change in its feed, for its other pages"""
        n = self.need(who, nid, 'read')
        if on:
            self.db.run('insert or ignore into store_stars (account, node, at) values (?, ?, ?)', who.uid, n['id'], time.time())
        else:
            self.db.run('delete from store_stars where account = ? and node = ?', who.uid, n['id'])
        self.changed(who.uid, 'starred' if on else 'unstarred', n['id'])
        return self.marks(who, [self.info(self.node(n['id']))])[0]

    def starred(self, who: Who) -> list:
        """This account's starred nodes it still reaches (not in the trash), the latest starred first. Those it no longer reaches (a
        share left, a grant taken back) are let go of here"""
        out, gone = [], []
        for r in self.db.q('select n.*, s.at star_at from store_stars s join store_nodes n on n.id = s.node where s.account = ? order by s.at desc', who.uid):
            if self.in_trash(r):
                continue
            if self.may(who, r):
                out.append(self.info(r))
            elif self.may(Who(who.user, who.app, True), r) is False:  # (not reached by the files app either: gone for this account)
                gone.append(r['id'])
        for nid in gone:
            self.db.run('delete from store_stars where account = ? and node = ?', who.uid, nid)
        return self.marks(who, out)

    def marks(self, who: Who, infos: list) -> list:
        """Nodes as a list shows them, with what this account may know of each: `starred` (by it), `linked` (a link to it that hasn't
        ended), `shared` (with someone), and for its own files `also`: its other nodes on the same content ([{node, space}]: pdfcat's
        shelf, bibcat's attachments), those this app reaches; a folder's `size` (see sizes), and whether it's `fixed` (storage/uses.py)"""
        ids = [x['id'] for x in infos]
        if not ids:
            return infos
        q = ','.join('?' * len(ids))
        stars = {r['node'] for r in self.db.q(f'select node from store_stars where account = ? and node in ({q})', who.uid, *ids)}
        links = {r['node'] for r in self.db.q(f'select distinct node from store_links where node in ({q}) and (expires is null or expires > ?)', *ids, time.time())}
        shares = {r['node'] for r in self.db.q(f'select distinct node from store_shares where node in ({q})', *ids)}
        # (where else the same content is: the account's other nodes on the same object (hard links), as far as this app reaches)
        objs = {x['object'] for x in infos if x.get('object') and x.get('owner') == who.uid}
        also: dict = {}
        if objs:
            oq = ','.join('?' * len(objs))
            for r in self.db.q(f'select * from store_nodes where account = ? and object in ({oq}) and trashed is null', who.uid, *objs):
                if self.may(who, r):
                    also.setdefault(r['object'], []).append({'node': r['id'], 'space': r['space']})
        def others(x):
            return [o for o in also.get(x.get('object'), []) if o['node'] != x['id']]
        uses: dict = {}
        if who.drive:  # (for the files app: which apps use it, and where in them)
            for r in self.db.q(f'select node, app, ref, label from store_uses where gone is null and account = ? and node in ({q})', who.uid, *ids):
                uses.setdefault(r['node'], []).append({'app': r['app'], 'ref': r['ref'], 'label': r['label']})
        size = self.sizes(who, infos)
        fixed = {x['id'] for x in infos if x['kind'] == 'folder' and x.get('owner') == who.uid and (x['name'].lower() == 'appdata' or x['name'].lower() in self.apps) and self.fixed(x)}
        return [x | ({'fixed': True} if x['id'] in fixed else {}) | ({'size': size[x['id']]} if x['id'] in size else {}) | ({'uses': uses[x['id']]} if x['id'] in uses else {}) | {'starred': x['id'] in stars, 'linked': x['id'] in links, 'shared': x['id'] in shares,
                     **({'also': others(x)} if x.get('object') and x.get('owner') == who.uid else {})} for x in infos]

    # ---------- an app's own files, taken in by the server itself ----------
    def ingest(self, uid: int, app: str, src, name: str, *, type: str = '', locked: bool = False, name_locked: bool = False,
               folder: tuple | list = (), replace: str | None = None, about: str | None = None) -> dict:
        """A file the server has (an app's own, kept by its plugin: bibcat's PDFs, pdfcat's bookshelf), put in the app's space for
        this account, as an upload from the app's page would: cut as the browser cuts (storage/chunk.py), each block kept once; in
        `folder` (names from the space's top, made if not there). `src`: a path, or bytes. Not held to the quota (what's moved in
        was the account's already; the admin page shows who's over), but to the disk's floor: DiskFull (a StoreError, 507), nothing of it
        kept; `fits` asks before. The node, as a list shows it.
        `replace`: a new version of that file, instead. `about`: what a locked one was locked as.
        An app whose files are the person's (App(picks=True)): a file of this content in My files already is that one, the app given it
        (no second file); else a new one in AppData/<app>. One another app alone had in its own folder there goes to AppData's top, both
        apps' now (storage/uses.py).
        It cuts and hashes the whole file (about 10 MB a second): from an `async` route, only on a thread (fastapi.concurrency's
        run_in_threadpool), or every other request waits for it. A route that's a plain `def` is on one already."""
        from pathlib import Path
        from .chunk import blocks as cut
        user = self.db.one('select * from users where id = ?', uid)
        if not user:
            raise StoreError(404, 'no such account')
        who = Who(user, app, picks=app in self.pickers)
        into = self.need(who, replace, 'write') if replace else None
        if into and (into['kind'] != 'file' or into['account'] != uid):
            raise StoreError(400, "a file of the account's own")
        # (a new version keeps the file's name; but one locked now, or no longer, takes the name given with it, as an upload's does)
        relabel = bool(into and name) and ((locked and name_locked) or (not locked and bool(into['name_locked']) and not name_locked))
        name = check_name(name, name_locked) if not into or relabel else into['name']
        whole, listed, size = hashlib.sha256(), [], 0
        data = Path(src).open('rb') if not isinstance(src, (bytes, bytearray)) else None
        try:
            total = Path(src).stat().st_size if data else len(src)
            if not self.fits(total):
                if app not in self.waiting:
                    print(f"corecat: {app}'s files wait to be moved into the storage: the disk has less than its {self.setting('store_floor') // 10 ** 6} MB floor free")
                self.waiting[app] = time.time()
                raise DiskFull()
            self.waiting.pop(app, None)
            read = data.read if data else __import__('io').BytesIO(bytes(src)).read
            for h, b in cut(read, total):
                self.blocks.put(uid, h, b)
                self.db.run('insert or ignore into store_blocks (account, hash, size, at) values (?, ?, ?, ?)', uid, h, len(b), time.time())
                whole.update(b)
                listed.append([h, len(b)])
                size += len(b)
        finally:
            if data:
                data.close()
        with self.db.lock:
            nid, now = _id(), time.time()
            oid = self._object(uid, size, type, None if locked else whole.hexdigest(), bool(locked), json.dumps(listed), now, about)
            if into:
                if into['object'] != oid:
                    self._new_version(into, oid)
                    if relabel:
                        label = name if name_locked else self._free_name(into['parent'], name, False, 'rename', but=into['id'])
                        self.db.run('update store_nodes set name = ?, name_locked = ? where id = ?', label, int(name_locked), into['id'])
                    self.changed(uid, 'changed', into['id'])
                    if self.made:
                        self.made(oid, self.node(into['id'])['name'])
                return self.info(self.node(into['id']))
            if who.picks and (there := self.same_in_drive(uid, oid)):
                return self.info(self._together(there, app))
            parent = self.place(who, None)
            for f in folder:
                parent = self._folder(parent, f)
            label = self._free_name(parent['id'], name, name_locked, 'rename')
            self.db.run("insert into store_nodes (id, account, space, parent, kind, name, name_locked, object, made, changed) values (?, ?, ?, ?, 'file', ?, ?, ?, ?, ?)",
                        nid, uid, parent['space'], parent['id'], label, int(name_locked), oid, now, now)
            self._own(who, nid)
        self.changed(uid, 'made', nid)
        if self.made:
            self.made(oid, label)
        return self.info(self.node(nid))

    # ---------- recent: what an account used lately ----------
    RECENT_KEEP = 500

    def touched(self, uid: int, nid: str, tell: bool = True):
        """Used just now by this account (opened, read, made, changed): first in its Recent; its other pages told (no entry in the
        change feed for a file only opened)"""
        self.db.run('insert into store_recent (account, node, at) values (?, ?, ?) on conflict(account, node) do update set at = excluded.at',
                    uid, self.node(nid)['id'], time.time())
        self.db.run('delete from store_recent where account = ? and node not in (select node from store_recent where account = ? order by at desc limit ?)',
                    uid, uid, self.RECENT_KEEP)
        if tell:
            self.notify([uid], 'files', {'recent': True})

    def recent(self, who: Who, limit: int = 50) -> list:
        """What this account used lately, the latest first: only what it still reaches, not in the trash"""
        out = []
        for r in self.db.q('select n.* from store_recent s join store_nodes n on n.id = s.node where s.account = ? order by s.at desc limit ?',
                           who.uid, max(1, min(int(limit), 200)) * 2):
            if len(out) >= limit:
                break
            if not self.in_trash(r) and self.may(who, r):
                out.append(self.info(r))
        return self.marks(who, out)

    # ---------- links: anyone with one may read ----------
    def link(self, who: Who, nid: str, expires: float | None = None, password: str | None = None) -> dict:
        """A link to a node (a file, or a folder and what's in it): read only, till it expires (if it does), with a password (if it
        has one). Its token is said once, here; only its hash is kept. Not for a locked file (the server can't read it)"""
        from .. import auth
        n = self.need(who, nid, 'write')
        if n['account'] != who.uid:
            raise StoreError(403, 'only its owner makes a link to it')
        if n['kind'] == 'file' and self.db.one('select locked from store_objects where id = ?', n['object'])['locked']:
            raise StoreError(400, "a locked file can't be opened by a link: the server can't read it")
        if expires is not None and (not isinstance(expires, (int, float)) or expires <= time.time()):
            raise StoreError(400, 'expires: a time to come')
        if password is not None and (not isinstance(password, str) or not 4 <= len(password) <= 200):
            raise StoreError(400, 'a password of 4 to 200 characters')
        token = secrets.token_urlsafe(24)
        lid = _id()
        self.db.run('insert into store_links (id, token, node, account, password, expires, at) values (?, ?, ?, ?, ?, ?, ?)',
                    lid, hashlib.sha256(token.encode()).hexdigest(), n['id'], n['account'], auth.hash_password(password) if password else None, expires, time.time())
        return {'id': lid, 'token': token, 'expires': expires, 'password': bool(password)}

    def links(self, who: Who, nid: str) -> list:
        n = self.need(who, nid, 'read')
        return [{'id': r['id'], 'expires': r['expires'], 'password': bool(r['password']), 'at': r['at'], 'opened': r['opened']}
                for r in self.db.q('select * from store_links where node = ? order by at', n['id'])]

    def unlink(self, who: Who, link_id: str) -> dict:
        r = self.db.one('select * from store_links where id = ?', str(link_id))
        if not r or r['account'] != who.uid or not self.may(who, self.node(r['node']), 'write'):
            raise StoreError(404, 'no such link')
        self.db.run('delete from store_links where id = ?', r['id'])
        return {'ok': True}

    def _link(self, token: str) -> dict:
        """A link that opens something now: not ended, its account not suspended. StoreError 404 else"""
        r = self.db.one('select l.* from store_links l join users u on u.id = l.account where l.token = ? and u.disabled = 0', hashlib.sha256(str(token).encode()).hexdigest())
        if not r or (r['expires'] is not None and r['expires'] < time.time()):
            raise StoreError(404, 'no such link')
        return r

    def link_node(self, token: str) -> dict:
        """The node a link is to, asked of nothing else (no password, not counted): which app's it is, for its page's look. StoreError
        404 if no such link, or ended"""
        n = self.node(self._link(token)['node'])
        if self.in_trash(n):
            raise StoreError(404, 'no such link')
        return n

    def opened(self, token: str, password: str | None = None, path: list | None = None, ip: str = '') -> dict:
        """What a link opens (a node row), and a node within it (`path`: ids from the link's folder down). StoreError 404: no such
        link, expired, or its node in the trash; 401: a password asked, or wrong; 429: too many wrong ones, from this address (`ip`), or
        for this link from everywhere (auth.Pace)"""
        from .. import auth
        r = self._link(token)
        if r['password']:
            if not password:
                raise StoreError(401, 'a password')
            # (right once: known again by its hash for a while, not through scrypt at every folder opened)
            print_ = hashlib.sha256(self._salt + str(password).encode()).digest()
            right = self._right.get(r['id'])
            if right != (r['password'], print_):
                if not self.link_pace.may(r['id'], ip):
                    raise StoreError(429, 'too many tries: wait a little')
                if not auth.check_password(str(password), r['password']):
                    self.link_pace.wrong(r['id'], ip)
                    raise StoreError(401, 'a password')
                self.link_pace.right(r['id'], ip)
                if len(self._right) > 10_000:
                    self._right.clear()
                self._right[r['id']] = (r['password'], print_)
        n = self.node(r['node'])
        if self.in_trash(n):
            raise StoreError(404, 'no such link')
        for step in path or []:
            c = self.db.one('select * from store_nodes where id = ? and parent = ? and trashed is null', str(step), n['id'])
            if not c:
                raise StoreError(404, 'no such file or folder')
            n = c
        if n['kind'] == 'file' and self.db.one('select locked from store_objects where id = ?', n['object'])['locked']:
            raise StoreError(404, 'no such file')
        self.db.run('update store_links set opened = opened + 1 where id = ?', r['id'])
        return n

    # ---------- signed addresses: a download straight from the server ----------
    def sign(self, who: Who, nid: str, secret: bytes, minutes: int = 10, object_id: str | None = None) -> str:
        """A short-lived signature for one file (one object of it), for the browser to fetch straight from the server, not through
        the hub: valid `minutes`, for that object only. The account's token never leaves the hub"""
        return self.signature(self.object_of(who, nid, object_id)['id'], self.node(nid)['id'], secret, minutes, self.by(who))

    @staticmethod
    def by(who: Who) -> str:
        """Who an address is signed for, in it: an account, through an app"""
        return f"u~{who.uid}~{who.app}~{int(who.drive)}{int(who.picks)}"

    @staticmethod
    def signature(oid: str, nid: str, secret: bytes, minutes: int = 10, by: str = '') -> str:
        """The signature itself, for one already allowed (by `sign`, or a link, see routes/files.py). `by`: who it's for (`by(who)`), or
        the link it was asked through ('l~<its id>'): looked at again each time it's used, so it ends as soon as what allowed it does"""
        import hmac
        exp = int(time.time()) + minutes * 60
        msg = f'{oid}.{nid}.{exp}.{by}'
        return f"{msg}.{hmac.new(secret, msg.encode(), hashlib.sha256).hexdigest()[:40]}"

    def _still(self, by: str, n: dict, need: str) -> bool:
        """May whoever an address was signed for still read this?"""
        how, _, rest = by.partition('~')
        if how == 'u':
            uid, app, flags = rest.split('~')
            user = self.db.one('select * from users where id = ? and disabled = 0', int(uid))
            return bool(user) and self.may(Who(user, app, flags[0] == '1', flags[1] == '1'), n, need)
        if how == 'l':
            r = self.db.one('select l.node, l.expires from store_links l join users u on u.id = l.account where l.id = ? and u.disabled = 0', rest)
            return bool(r) and (r['expires'] is None or r['expires'] > time.time()) and any(x['id'] == r['node'] for x in self.path(n))
        return False

    def signed(self, token: str, secret: bytes, need: str = 'read') -> tuple:
        """The object and node a signature is for. StoreError 404 if it isn't one, or expired, or that object is no longer the
        file's (nor a version of it), or the file is in the trash, or whoever it was for may no longer read it (a share or a link taken
        back, an account suspended)"""
        import hmac
        try:
            oid, nid, exp, by, sig = str(token).split('.')
            msg, exp = f'{oid}.{nid}.{exp}.{by}', int(exp)
        except ValueError:
            raise StoreError(404, 'no such file') from None
        good = hmac.new(secret, msg.encode(), hashlib.sha256).hexdigest()[:40]
        if not hmac.compare_digest(good.encode(), sig.encode()) or exp < time.time():
            raise StoreError(404, 'no such file')
        nid = self._real(nid)
        n = self.db.one('select * from store_nodes where id = ?', nid)
        if not n or self.in_trash(n) or (n['object'] != oid and not self.db.one('select 1 from store_versions where node = ? and object = ?', nid, oid)) \
                or not self._still(by, n, need):
            raise StoreError(404, 'no such file')
        return self.db.one('select * from store_objects where id = ?', oid), n


# (made or changed by an account (a file only joined by an upload is neither): in its Recent. Wrapped here, once, rather than a line in each: each gives back the node it left)
def _recent(fn):
    def wrapped(self, who, *a, **kw):
        out = fn(self, who, *a, **kw)
        if isinstance(out, dict) and out.get('id') and out.get('kind') == 'file' and not out.get('joined'):
            self.touched(who.uid, out['id'])
        return out
    wrapped.__name__, wrapped.__doc__ = fn.__name__, fn.__doc__
    return wrapped


for _name in ('rename', 'move', 'copy', 'restore_version', 'finish'):
    setattr(Store, _name, _recent(getattr(Store, _name)))
