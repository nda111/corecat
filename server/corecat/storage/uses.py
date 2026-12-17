"""One drive, the apps pointing into it (decided 2026-12-15: .claude/tasks/74). The person's files are all in My files; an app keeps
none of its own, only where in it each is used (a bibcat attachment), by the file's node id. Mixed into Store (store.py).

- An app with App(picks=True) may look through My files (names, folders, small pictures) and put new files there; it reads a file only
  once it's picked (`pick`: a grant) or used (`use`). New files with no folder said go in AppData/<app>.
- A use: (node, app, ref), `ref` the place in the app, `label` what a person calls it. dbcat says them before a file is trashed. In the
  trash, the app may bring it back; gone for good, the use stays with `gone` set till the app has let go of its side (a browser that
  was off does so the next time it's open).
- `gather`: what apps kept in spaces of their own (1.6.0's dev builds), moved into My files once: the same content as a file there
  already, that file used instead; used by two apps, one file at AppData's top; the rest as AppData/<app>, their folders, ids, stars,
  shares, versions and trash as they were. A node merged away leaves an alias: its old id still finds the file."""
import time

APPDATA = 'AppData'


class Uses:
    # ---------- picking ----------
    def pick(self, who, nid: str, mode: str = 'read') -> dict:
        """The person picked this file in the app: the app may read it (or write it: a new version) from now on"""
        from .store import StoreError
        if mode not in ('read', 'write'):
            raise StoreError(400, "mode: 'read' or 'write'")
        n = self.need(who, nid, 'look')
        if n['kind'] != 'file':
            raise StoreError(400, 'not a file')
        if not self.may(who, n, mode):
            if n['account'] != who.uid:
                raise StoreError(403, 'only to look at')
            self._grant(n['id'], who.app, mode, picked=1)
        return self.marks(who, [self.info(self.node(n['id']))])[0]

    def _grant(self, nid: str, app: str, mode: str, picked: int = 0):
        # (never less than it had: a write grant stays one, and one the app has by making the file isn't a picked one)
        self.db.run("insert into store_grants (node, app, mode, at, picked) values (?, ?, ?, ?, ?) on conflict(node, app) do update set "
                    "mode = case when store_grants.mode = 'write' then 'write' else excluded.mode end, picked = min(store_grants.picked, excluded.picked)",
                    nid, app, mode, time.time(), picked)

    # ---------- using ----------
    def use(self, who, nid: str, ref: str, label: str = '') -> dict:
        """The app uses this file at `ref` (asked again: its label as it is now)"""
        from .store import StoreError
        ref, label = str(ref or ''), str(label or '')[:300]
        if not 0 < len(ref) <= 200:
            raise StoreError(400, 'ref: where it is used, 200 characters at most')
        n = self.need(who, nid, 'read') if self.may(who, self.node(nid)) else self.node(self.pick(who, nid)['id'])
        if n['kind'] != 'file' or n['account'] != who.uid:
            raise StoreError(400, "a file of the account's own")
        self.db.run('insert into store_uses (node, account, app, ref, label, at) values (?, ?, ?, ?, ?, ?) '
                    'on conflict(node, app, ref) do update set label = excluded.label, gone = null', n['id'], who.uid, who.app, ref, label, time.time())
        self.notify([who.uid], 'files', {'uses': True})
        return self.marks(who, [self.info(n)])[0]

    def unuse(self, who, nid: str, ref: str, trash: bool = False) -> dict:
        """No longer used there (or, gone for good, the app has let go of it). `left`: how many uses any app still has of it. `trash`:
        if none, to the trash with it (the person said so as they took it off)"""
        row = self.db.one('select node from store_uses where node = ? and account = ? and app = ? and ref = ?', self._real(nid), who.uid, who.app, str(ref))
        if not row:
            return {'left': 0, 'trashed': False}
        nid = row['node']
        self.db.run('delete from store_uses where node = ? and app = ? and ref = ?', nid, who.app, str(ref))
        left = self.db.one('select count(*) n from store_uses where node = ? and gone is null', nid)['n']
        n = self.db.one('select * from store_nodes where id = ?', nid)
        trashed = False
        if n and trash and not left and not self.in_trash(n):
            self.db.run('update store_nodes set trashed = ?, trashed_from = parent where id = ?', time.time(), nid)
            self.changed(n['account'], 'trashed', nid)
            trashed = True
        if not self.db.one('select 1 from store_uses where node = ? and app = ?', nid, who.app):
            self.db.run("delete from store_grants where node = ? and app = ? and picked = 1 and mode = 'read'", nid, who.app)
        self.notify([who.uid], 'files', {'uses': True})
        return {'left': left, 'trashed': trashed}

    def uses(self, who) -> list:
        """Every use this app has, and how its file is now: 'ok', 'trash' (it may be restored, till its `goes`), 'gone' (let go of it: `unuse`)"""
        out = []
        for r in self.db.q('select * from store_uses where account = ? and app = ? order by at', who.uid, who.app):
            n = None if r['gone'] else self.db.one('select * from store_nodes where id = ?', r['node'])
            goes = self.goes(n) if n else None
            out.append({'node': r['node'], 'ref': r['ref'], 'label': r['label'], 'state': 'gone' if not n else 'trash' if goes is not None else 'ok',
                        **({'file': self.info(n) | ({'goes': goes} if goes is not None else {})} if n else {})})
        return out

    def used_by(self, who, nid: str, most: int = 50) -> dict:
        """Who uses a file, or the files in a folder: what's said before it goes to the trash. As far as this app may know: the files app
        all of it, another app its own uses"""
        n = self.need(who, nid, 'look', trashed_ok=True)
        ids = self._within(n['id'])
        rows = []
        for i in range(0, len(ids), 500):
            part = ids[i:i + 500]
            rows += self.db.q(f"select u.*, n.name, n.name_locked from store_uses u join store_nodes n on n.id = u.node where u.gone is null "
                              f"and u.node in ({','.join('?' * len(part))})", *part)
        rows = [r for r in rows if r['account'] == who.uid and (who.drive or r['app'] == who.app)]
        return {'total': len(rows), 'files': len({r['node'] for r in rows}),
                'uses': [{'node': r['node'], 'name': r['name'], 'name_locked': bool(r['name_locked']), 'app': r['app'], 'ref': r['ref'], 'label': r['label']} for r in rows[:most]]}

    # ---------- by the person's own hand ----------
    # (corecat's window on My files (@corecat/ui/drive), in any app that picks from them: there the person renames a file or puts it in
    # the trash, whoever made it. Calls of their own, so an app's other ways to (a rename, a DELETE: what its code, or an old plugin's,
    # does unasked) stay held to what's its own (store.py, _only_its_own). Nothing is deleted for good here, nor moved)
    def _by_hand(self, who, nid: str, trashed_ok: bool = False) -> tuple:
        from .store import StoreError, Who
        if not (who.drive or who.picks):
            raise StoreError(403, "not an app the person's files are picked in")
        n = self.need(who, nid, 'look', trashed_ok)
        if n['account'] != who.uid:
            n = self.need(who, nid, 'write', trashed_ok)  # (shared with the account: as an editor)
        elif n['space'] != 'files' and not who.drive:
            raise StoreError(403, 'only in My files')
        if self.fixed(n):
            raise StoreError(403, "the apps' own folder: it stays as it is")
        return n, Who(who.user, who.app, drive=True)

    def fixed(self, n: dict) -> bool:
        """AppData, or an app's folder in it: where the apps put their files, not renamed nor deleted by hand in their window"""
        if n['kind'] != 'folder' or n['space'] != 'files' or not n['parent'] or n['name_locked']:
            return False
        p = self.db.one('select * from store_nodes where id = ?', n['parent'])
        if not p['parent']:
            return n['name'].lower() == APPDATA.lower()
        top = self.db.one('select parent from store_nodes where id = ?', p['parent'])
        return p['name'].lower() == APPDATA.lower() and not p['name_locked'] and not top['parent'] and n['name'].lower() in self.apps

    def by_hand(self, who, nid: str, do: str, name: str = '', name_locked: bool = False) -> dict:
        """`do`: 'rename' (to `name`), 'trash', or 'restore' (that undone)"""
        from .store import StoreError
        if do not in ('rename', 'trash', 'restore'):
            raise StoreError(400, "do: 'rename', 'trash' or 'restore'")
        n, person = self._by_hand(who, nid, do == 'restore')
        if do != 'rename' and n['account'] != who.uid:
            raise StoreError(403, 'only its owner deletes it')
        out = self.rename(person, n['id'], name, name_locked) if do == 'rename' else self.trash(person, n['id']) if do == 'trash' else self.restore(person, n['id'])
        return self.marks(who, [out])[0]

    def used_anywhere(self, who, nid: str) -> dict:
        """Who uses it, or what's in it, in every app: what's said before it goes to the trash by hand. Of another app's uses, only which
        app and how many (what it calls them is its own)"""
        n, person = self._by_hand(who, nid)
        out = self.used_by(person, n['id'])
        if who.drive:
            return out | {'others': {}}
        ids, others = self._within(n['id']), {}
        for i in range(0, len(ids), 500):
            part = ids[i:i + 500]
            for r in self.db.q(f"select app, count(*) n from store_uses where gone is null and account = ? and app != ? and node in ({','.join('?' * len(part))}) group by app", who.uid, who.app, *part):
                others[r['app']] = others.get(r['app'], 0) + r['n']
        return self.used_by(who, n['id']) | {'total': out['total'], 'files': out['files'], 'others': others}

    def _within(self, nid: str) -> list:
        return [r['id'] for r in self.db.q('with recursive t(id) as (select ? union all select n.id from store_nodes n join t on n.parent = t.id) select id from t', nid)]

    def _gone(self, nid: str):
        """About to be deleted for good, and what's in it: its uses kept, marked, for the apps to let go of"""
        self.db.run('update store_uses set gone = ? where gone is null and node in (with recursive t(id) as (select ? union all '
                    'select n.id from store_nodes n join t on n.parent = t.id) select id from t)', time.time(), nid)

    def _real(self, nid) -> str:
        """The node an id is now: itself, or the one it was merged into"""
        nid = str(nid)
        for _ in range(20):
            r = self.db.one('select new from store_alias where old = ?', nid)
            if not r:
                break
            nid = r['new']
        return nid

    # ---------- finding ----------
    def find(self, who, q: str, type: str = '', limit: int = 100) -> list:
        """Files and folders of My files (or the app's own space) whose name has `q` in it (case aside), each with its path; `type`: only
        files of it ('application/pdf'). Locked names can't be searched here"""
        q = str(q or '').strip()
        space = 'files' if who.drive or who.picks else f'apps/{who.app}'
        like = '%' + q.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%'
        rows = self.db.q("select n.* from store_nodes n left join store_objects o on o.id = n.object where n.account = ? and n.space = ? and n.parent is not null "
                         "and n.trashed is null and n.name_locked = 0 and n.name like ? escape '\\' and (? = '' or (n.kind = 'file' and o.type = ?)) "
                         "order by n.kind desc, n.changed desc limit ?", who.uid, space, like, type, type, max(1, min(int(limit), 500)) * 2)
        out = []
        for r in rows:
            if len(out) >= limit:
                break
            if not self.in_trash(r) and self.may(who, r, 'look'):
                out.append(self.info(r) | {'path': self.crumbs(r)})
        return self.marks(who, out)

    def search(self, who, q: str, type: str = '', limit: int = 100) -> dict:
        """The files app's: as `find`, over all the account reaches: every space of its own, and what's shared with it, with all that's in
        that. Each with its path; what's shared, with who shared it and its role too. `more`: there were more than `limit`"""
        from .store import StoreError
        if not who.drive:
            raise StoreError(403, 'only the files app looks everywhere')
        q, limit = str(q or '').strip(), max(1, min(int(limit), 500))
        if not q:
            return {'nodes': [], 'more': False}
        like = '%' + q.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%'
        # (from the tops down, past nothing that's in the trash: so each is found once, however it's reached)
        tops = [r['id'] for r in self.db.q('select id from store_nodes where account = ? and parent is null', who.uid)]
        tops += [r['id'] for r in self.db.q('select n.* from store_shares s join store_nodes n on n.id = s.node where s.user_id = ?', who.uid) if not self.in_trash(r)]
        rows = self.db.q(f'''with recursive live(id) as (select id from store_nodes where id in ({','.join('?' * len(tops))})
            union select n.id from live join store_nodes n on n.parent = live.id where n.trashed is null)
            select n.* from live join store_nodes n on n.id = live.id left join store_objects o on o.id = n.object
            where n.parent is not null and n.name_locked = 0 and n.name like ? escape '\\' and (? = '' or (n.kind = 'file' and o.type = ?))
            and (n.account = ? or coalesce(o.locked, 0) = 0) order by n.kind desc, n.changed desc, n.id limit ?''', *tops, like, type, type, who.uid, limit + 1) if tops else []
        out = []
        for n in rows[:limit]:
            shared = {}
            if n['account'] != who.uid:
                owner = self.db.one('select username from users where id = ?', n['account'])
                shared = {'role': 'editor' if self.may(who, n, 'write') else 'viewer', 'from': owner['username'] if owner else ''}
            out.append(self.info(n) | {'path': self.crumbs(n, who)} | shared)
        return {'nodes': self.marks(who, out), 'more': len(rows) > limit}

    def crumbs(self, n: dict, who=None) -> list:
        """The folders it's in, from the space's top down (itself not): [{id, name}]. Another account's, for `who` it's shared with: from what's
        shared down, nothing of the folders that's in"""
        up = self.path(n)
        if who and n['account'] != who.uid:
            marks = ','.join('?' * len(up))
            mine = {r['node'] for r in self.db.q(f"select node from store_shares where user_id = ? and (? or app = ?) and node in ({marks})", who.uid, int(who.drive), who.app, *[p['id'] for p in up])}
            up = up[:max((i for i, p in enumerate(up) if p['id'] in mine), default=0) + 1]
        return [{'id': p['id'], 'name': p['name'], 'name_locked': bool(p['name_locked'])} for p in reversed(up[1:])]

    # ---------- AppData ----------
    def appdata(self, uid: int, app: str | None = None) -> dict:
        """The folder AppData at My files' top (or AppData/<app>), made if it isn't there"""
        top = self.root(uid, 'files')
        with self.db.lock:
            at = self._folder(top, APPDATA)
            if app is None:
                return at
            new = not self.db.one("select 1 from store_nodes where parent = ? and kind = 'folder' and name = ? collate nocase and name_locked = 0 and trashed is null", at['id'], app)
            at = self._folder(at, app)
            if new:
                self._grant(at['id'], app, 'write')
            return at

    def _folder(self, parent: dict, name: str) -> dict:
        there = self.db.one("select * from store_nodes where parent = ? and kind = 'folder' and name = ? collate nocase and name_locked = 0 and trashed is null", parent['id'], name)
        if there:
            return there
        from .store import _id
        nid, now = _id(), time.time()
        self.db.run("insert into store_nodes (id, account, space, parent, kind, name, made, changed) values (?, ?, ?, ?, 'folder', ?, ?, ?)",
                    nid, parent['account'], parent['space'], parent['id'], self._free_name(parent['id'], name, False, 'rename'), now, now)
        self.changed(parent['account'], 'made', nid)
        return self.node(nid)

    def same_in_drive(self, uid: int, oid: str, but: str = '') -> dict | None:
        """The account's file of this content in My files, not in the trash: the oldest"""
        for r in self.db.q("select * from store_nodes where account = ? and space = 'files' and kind = 'file' and object = ? and id != ? and trashed is null order by made, id", uid, oid, but):
            if not self.in_trash(r):
                return r
        return None

    def _together(self, n: dict, app: str) -> dict:
        """`app` uses this file too, from now on. One that was only another app's, in that app's own folder, goes to AppData's top"""
        mine = self.db.one('select picked from store_grants where node = ? and app = ?', n['id'], app)
        self._grant(n['id'], app, 'write', 0 if mine and not mine['picked'] else 1)
        above = self.path(n)[1:]
        if len(above) >= 3 and above[-2]['name'] == APPDATA and above[-3]['name'] in self.pickers and above[-3]['name'] != app:
            top = above[-2]
            self.db.run('update store_nodes set parent = ?, name = ? where id = ?', top['id'],
                        self._free_name(top['id'], n['name'], bool(n['name_locked']), 'rename', but=n['id']), n['id'])
            self.changed(n['account'], 'moved', n['id'])
        return self.node(n['id'])

    def tag(self, nid: str, about: str):
        """What a locked file was locked as, said by the plugin that knows (those locked before the storage kept it): the one it has now
        and its earlier versions. One already said stays"""
        n = self.node(nid)
        self.db.run('update store_objects set about = ? where locked = 1 and about is null and (id = ? or id in (select object from store_versions where node = ?))',
                    str(about)[:300], n['object'], n['id'])

    def merge(self, old: dict, into: dict):
        """Two files of one content made one: what `old` had (stars, shares, links, the apps' grants and uses) is `into`'s, and its id an
        alias of it"""
        o, t, run = old['id'], into['id'], self.db.run
        for table, key in (('store_stars', 'account'), ('store_recent', 'account'), ('store_shares', 'user_id'), ('store_uses', 'app, ref')):
            run(f'update or ignore {table} set node = ? where node = ?', t, o)
        run('update store_links set node = ? where node = ?', t, o)
        for g in self.db.q('select * from store_grants where node = ?', o):
            self._grant(t, g['app'], g['mode'], 1)  # (it uses it; not its to delete: only what it made is (_grant keeps that))
        run('delete from store_uses where node = ?', o)
        run('insert or replace into store_alias (old, new) values (?, ?)', o, t)
        run('delete from store_nodes where id = ?', o)
        self.changed(old['account'], 'deleted', o)
        self.changed(old['account'], 'changed', t)

    def gather(self, apps) -> dict:
        """What these apps (App(picks=True)) kept in spaces of their own, into My files (see the top). Run as the server starts; with
        nothing left to move it does nothing. In one transaction an account: stopped midway, it's as it was"""
        done = {'merged': 0, 'together': 0, 'moved': 0}
        apps = sorted(apps)
        if not apps:
            return done
        spaces = [f'apps/{a}' for a in apps]
        marks = ','.join('?' * len(spaces))
        accounts = self.db.q(f'select distinct account from store_nodes where space in ({marks})', *spaces)
        if accounts:  # (the database as it was, kept beside it, as before a migration)
            self.db.backup_to(self.db.path.with_name(f'{self.db.path.name}.before-one-drive-{time.strftime("%Y%m%d-%H%M%S")}.bak'))
        for row in accounts:
            with self.db.all_or_nothing():
                self._gather(row['account'], apps, done)
        return done

    def _gather(self, uid: int, apps: list, done: dict):
        spaces = [f'apps/{a}' for a in apps]
        marks = ','.join('?' * len(spaces))
        files = [n for n in self.db.q(f"select * from store_nodes where account = ? and space in ({marks}) and kind = 'file' order by made, id", uid, *spaces)]
        by: dict = {}
        for n in files:
            # (one in the trash stays itself, its app's still: it sees it there, and may restore it)
            self._grant(n['id'], n['space'][5:], 'write')
            if not self.in_trash(n):
                by.setdefault(n['object'], []).append(n)
        plain = lambda n: not self.db.one('select 1 from store_versions where node = ?', n['id'])
        for oid, nodes in by.items():
            there = self.same_in_drive(uid, oid)
            # (one with earlier versions isn't merged away: they'd be lost; the others go into it)
            nodes.sort(key=plain)
            if not there and len({n['space'] for n in nodes}) > 1:
                there = nodes.pop(0)
                top = self.appdata(uid)
                self.db.run("update store_nodes set parent = ?, space = 'files', name = ? where id = ?", top['id'],
                            self._free_name(top['id'], there['name'], bool(there['name_locked']), 'rename'), there['id'])
                self.changed(uid, 'moved', there['id'])
                done['together'] += 1
            for n in nodes:
                if there and plain(n):
                    there = self._together(self.node(there['id']), n['space'][5:])  # (only another app's till now: to AppData's top)
                    self.merge(n, there)
                    done['merged'] += 1
        # (the rest: the app's own top folder becomes AppData/<app>, what's in it with it: ids, folders, stars, shares, the trash)
        for app in apps:
            root = self.db.one('select * from store_nodes where account = ? and space = ? and parent is null', uid, f'apps/{app}')
            if not root:
                continue
            inside = self.db.q('select * from store_nodes where parent = ?', root['id'])
            left = self.db.one("select count(*) n from store_nodes where account = ? and space = ? and kind = 'file'", uid, f'apps/{app}')['n']
            if left:
                top = self.appdata(uid)
                at = self.db.one("select * from store_nodes where parent = ? and kind = 'folder' and name = ? collate nocase and name_locked = 0 and trashed is null", top['id'], app)
                if not at:
                    self.db.run('update store_nodes set parent = ?, name = ? where id = ?', top['id'], self._free_name(top['id'], app, False, 'rename'), root['id'])
                    self._grant(root['id'], app, 'write')
                else:  # (there already: what's in it goes in, the folder of the space gone)
                    for n in inside:
                        name = n['name'] if n['trashed'] else self._free_name(at['id'], n['name'], bool(n['name_locked']), 'rename')
                        self.db.run('update store_nodes set parent = ?, name = ?, trashed_from = case when trashed_from = ? then ? else trashed_from end where id = ?',
                                    at['id'], name, root['id'], at['id'], n['id'])
                    self.db.run('insert or replace into store_alias (old, new) values (?, ?)', root['id'], at['id'])
                    self.db.run('delete from store_nodes where id = ?', root['id'])
                self.db.run("update store_nodes set space = 'files' where account = ? and space = ?", uid, f'apps/{app}')
                self.changed(uid, 'moved', root['id'])
                done['moved'] += left
            else:  # (nothing but empty folders)
                self.db.run('delete from store_nodes where id = ?', root['id'])
