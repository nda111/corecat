"""The store's upkeep, run now and then (server start, then hourly; each safe to run any time, and again):
- uploads that expired: forgotten (their blocks left to GC);
- the trash: what's been there longer than its days, gone for good;
- versions: past the rule (the last N, and those of the last N days, whichever keeps more), gone;
- GC: objects no node or version uses, gone; then blocks no object or upload under way uses, gone, but only once they're older than
  the database's backups go back (a database restored from a backup never points at a block deleted since);
- the scrub: blocks read back, a few each time, and checked against their hash; a damaged one put back from the backup if it's there;
- the backup: blocks not yet copied, copied to the folder the admin named (only new ones each time: a block never changes).

Nothing else deletes a block."""
import json
import time
from pathlib import Path

from .blocks import HASH


def expire_uploads(db) -> int:
    n = db.one('select count(*) n from store_uploads where expires < ?', time.time())['n']
    db.run('delete from store_uploads where expires < ?', time.time())
    return n


def purge_trash(store) -> int:
    # (the same sum as `store.goes`, which says the time to the person)
    old = store.db.q('select id, account from store_nodes where trashed is not null and trashed + ? <= ?', store.trash_keeps(), time.time())
    n = 0
    for r in old:
        if store.db.one('select 1 from store_nodes where id = ?', r['id']):  # (else it went with the folder it was in, just now)
            store.purge(r['account'], r['id'])
            n += 1
    return n


def prune_versions(store) -> int:
    keep, days = store.setting('store_versions_keep'), store.setting('store_versions_days')
    since, gone = time.time() - days * 86400, 0
    for node in store.db.q('select distinct node from store_versions'):
        rows = store.db.q('select object, at from store_versions where node = ? order by at desc', node['node'])
        for i, r in enumerate(rows):
            if i >= keep and r['at'] < since:
                store.db.run('delete from store_versions where node = ? and object = ?', node['node'], r['object'])
                gone += 1
    return gone


def grace(db) -> float:
    """How old an unused block has to be to go: as far back as the database's backups reach, a day at least"""
    hours = int(db.setting('backup_hours') or 24) * int(db.setting('backup_keep') or 14)
    return max(86400.0, hours * 3600.0 + 86400.0)


def gc(store, older_than: float | None = None) -> dict:
    """Mark and sweep, account by account, under the database's lock"""
    db, blocks = store.db, store.blocks
    wait = grace(db) if older_than is None else older_than
    objects = blocks_gone = 0
    with db.lock:
        db.run('delete from store_objects where id not in (select object from store_nodes where object is not null) '
               'and id not in (select object from store_versions)')
        objects = db.one('select changes() n')['n']
        for acc in db.q('select distinct account from store_blocks'):
            uid = acc['account']
            used = set()
            # (the blocks its objects use: one row each since DB 9, not each object's JSON read)
            used.update(r['hash'] for r in db.q('select distinct hash from store_object_blocks where account = ?', uid))
            for u in db.q('select blocks from store_uploads where account = ?', uid):
                used.update(h for h, _ in json.loads(u['blocks']))
            for b in db.q('select hash from store_blocks where account = ? and at < ?', uid, time.time() - wait):
                if b['hash'] not in used:
                    blocks.delete(uid, b['hash'])
                    db.run('delete from store_blocks where account = ? and hash = ?', uid, b['hash'])
                    blocks_gone += 1
    return {'objects': objects, 'blocks': blocks_gone}


def scrub(store, n: int = 200) -> dict:
    """The `n` blocks checked longest ago, read back. A damaged one: put back from the backup if it's there, else marked bad"""
    db, target = store.db, backup_target(store.db)
    checked = bad = fixed = 0
    for b in db.q('select account, hash from store_blocks order by coalesce(checked, 0) limit ?', n):
        checked += 1
        if store.blocks.check(b['account'], b['hash']):
            db.run('update store_blocks set checked = ?, bad = 0 where account = ? and hash = ?', time.time(), b['account'], b['hash'])
            continue
        copy = target / str(b['account']) / b['hash'][:2] / b['hash'] if target else None
        if copy and copy.is_file():
            try:
                store.blocks.put(b['account'], b['hash'], copy.read_bytes())
                db.run('update store_blocks set checked = ?, bad = 0 where account = ? and hash = ?', time.time(), b['account'], b['hash'])
                fixed += 1
                continue
            except Exception:
                pass
        db.run('update store_blocks set checked = ?, bad = 1 where account = ? and hash = ?', time.time(), b['account'], b['hash'])
        bad += 1
    return {'checked': checked, 'bad': bad, 'fixed': fixed, 'bad_total': db.one('select count(*) n from store_blocks where bad = 1')['n']}


def backup_target(db) -> Path | None:
    t = db.setting('store_backup')
    return Path(t) if t else None


def backup(store, limit: int = 5000) -> dict:
    """Blocks not yet copied to the backup folder, copied (to a temp name, then renamed: never half a block there)"""
    db, target = store.db, backup_target(store.db)
    if not target:
        return {'copied': 0, 'left': 0, 'target': None}
    copied = 0
    for b in db.q('select account, hash from store_blocks where backed is null and bad = 0 limit ?', limit):
        if not HASH.match(b['hash']):
            continue
        dest = target / str(b['account']) / b['hash'][:2] / b['hash']
        if not dest.is_file():
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.with_name('.' + b['hash'] + '.part')
            tmp.write_bytes(store.blocks.get(b['account'], b['hash']))
            tmp.replace(dest)
        db.run('update store_blocks set backed = ? where account = ? and hash = ?', time.time(), b['account'], b['hash'])
        copied += 1
    left = db.one('select count(*) n from store_blocks where backed is null and bad = 0')['n']
    return {'copied': copied, 'left': left, 'target': str(target)}


def run_all(store) -> dict:
    """Each job once, in order; one failing doesn't stop the others"""
    out = {}
    if not store.blocks.there():  # (its disk away: nothing is tidied, and nothing taken for damaged)
        out = {'error': 'the storage disk is not connected'}
        store.db.set_setting('store_jobs_last', json.dumps({'at': time.time(), **out}))
        return out
    from . import thumbs
    for name, fn in (('uploads', lambda: expire_uploads(store.db)), ('trash', lambda: purge_trash(store)),
                     ('versions', lambda: prune_versions(store)), ('gc', lambda: gc(store)), ('backup', lambda: backup(store)),
                     ('scrub', lambda: scrub(store)), ('thumbs', lambda: thumbs.missing(store) if store.thumbs else None)):
        try:
            out[name] = fn()
        except Exception as e:
            out[name] = {'error': str(e)}
    store.db.set_setting('store_jobs_last', json.dumps({'at': time.time(), **out}))
    return out


def tidy_disk(store):
    """At start: half-written blocks from a stop in the middle, gone"""
    store.blocks.tidy()
    t = backup_target(store.db)
    if t and t.is_dir():
        for p in t.glob('*/*/.*.part'):
            p.unlink(missing_ok=True)


__all__ = ['expire_uploads', 'purge_trash', 'prune_versions', 'gc', 'scrub', 'backup', 'run_all', 'tidy_disk', 'grace']
