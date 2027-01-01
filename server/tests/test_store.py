"""The storage service's core (storage/store.py, blocks.py), with no web server: uploads in blocks (resumed, deduped within an
account, never across), the tree (folders, rename, move, copy, the trash), versions and conflicts, who may (an app's own space, the
files app, grants, shares, locked files), quotas and the disk's floor, the change feed.

Run: uv run python tests/test_store.py"""
import hashlib
import io
import json
import os
import pathlib
import sys
import tempfile
import time

from corecat.db import DB
from corecat.storage.blocks import LocalBlocks
from corecat.storage.store import GB, Store, StoreError, Who

failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


def raises(fn, status):
    """True if fn raises a StoreError of that status (or, `status` an exception class, one of those)"""
    try:
        fn()
    except StoreError as e:
        return status is StoreError or e.status == status or e.status
    except Exception as e:
        return isinstance(status, type) and isinstance(e, status)
    return False


d = pathlib.Path(tempfile.mkdtemp())
db = DB(d / 'corecat.db')
blocks = LocalBlocks(d / 'store' / 'blocks')
told = []
st = Store(db, blocks, notify=lambda uids, kind, data=None: told.append((tuple(uids), kind)))
now = time.time()
for name in ('ann', 'ben', 'cal'):
    db.run('insert into users (username, password, created_at) values (?, ?, ?)', name, 'x', now)
ann, ben, cal = (db.one('select * from users where username = ?', n) for n in ('ann', 'ben', 'cal'))
drive = Who(ann, 'dbcat', drive=True)
bib, pdf = Who(ann, 'bibcat'), Who(ann, 'pdfcat')
ben_drive, ben_bib = Who(ben, 'dbcat', drive=True), Who(ben, 'bibcat')


def cut(data: bytes, size=1024 * 1024):
    parts = [data[i:i + size] for i in range(0, len(data), size)] or [b'']
    return [[hashlib.sha256(p).hexdigest(), len(p)] for p in parts], parts


def upload(who, data, name='a.bin', parent=None, locked=False, send=True, **kw):
    bl, parts = cut(data)
    u = st.begin(who, parent=parent, name=name, size=len(data), type='application/octet-stream', locked=locked,
                 sha256=None if locked else hashlib.sha256(data).hexdigest(), blocks=bl, **kw)
    if send:
        for (h, _), p in zip(bl, parts):
            if h in u['missing']:
                st.put_block(who, u['upload'], h, p)
        return st.finish(who, u['upload'])
    return u, bl, parts


def read(who, nid, start=0, end=None):
    o = st.object_of(who, nid)
    return b''.join(st.read(o, start, end))


# ---------- uploads ----------
data = os.urandom(3 * 1024 * 1024 + 123)
f = upload(bib, data, 'paper.pdf')
check(f['size'] == len(data) and f['space'] == 'apps/bibcat' and f['name'] == 'paper.pdf', f"an app's upload: in its own space ({f['space']})")
check(read(bib, f['id']) == data and read(bib, f['id'], 1000, 2048 * 1024 + 7) == data[1000:2048 * 1024 + 7], 'read back whole, and a range across blocks')
used = st.used(ann['id'])
u, bl, parts = upload(pdf, data, 'same.pdf', send=False)
check(len(u['missing']) == len(bl), f"the same bytes again in the account, through an app that can't read the file there: asked for, not said to be there ({len(u['missing'])})")
check(raises(lambda: st.finish(pdf, u['upload']), 409) is True, 'and not made from their hashes alone')
for (h, _), p in zip(bl, parts):
    st.put_block(pdf, u['upload'], h, p)
g = st.finish(pdf, u['upload'])
check(upload(pdf, data, 'again.pdf', send=False)[0]['missing'] == [] and upload(drive, data, 'again.pdf', send=False)[0]['missing'] == [],
      'through one that has sent them, or the files app: nothing to send')
check(st.used(ann['id']) == used and g['object'] == f['object'] and g['id'] != f['id'], 'kept once, a node of its own on the same object (a hard link, decided 2026-12-15)')
u, bl, parts = upload(ben_bib, data, 'theirs.pdf', send=False)
check(len(u['missing']) == len(bl), 'another account: every block to send (no dedup across accounts)')
# (resumed: one block sent, a cut, then the rest)
st.put_block(ben_bib, u['upload'], bl[0][0], parts[0])
check(len(st.status(ben_bib, u['upload'])['missing']) == len(bl) - 1, 'resumed: the server says what it still needs')
check(raises(lambda: st.finish(ben_bib, u['upload']), 409) is True, 'finished too soon: refused (409)')
for (h, _), p in zip(bl[1:], parts[1:]):
    st.put_block(ben_bib, u['upload'], h, p)
check(st.finish(ben_bib, u['upload'])['size'] == len(data), 'then made')
u, bl, parts = upload(bib, b'abc', 'x', send=False)
check(raises(lambda: st.put_block(bib, u['upload'], bl[0][0], b'abd'), 400) is True, 'a block not as its hash says: refused')
check(raises(lambda: st.put_block(pdf, u['upload'], bl[0][0], b'abc'), 404) is True, "another app's upload: not there for it")
bad = os.urandom(100)
u2 = st.begin(bib, name='lie', size=100, sha256='0' * 64, blocks=cut(bad)[0])
st.put_block(bib, u2['upload'], cut(bad)[0][0][0], bad)
check(raises(lambda: st.finish(bib, u2['upload']), 400) is True, 'an open file whose whole is not its hash: refused')
check(raises(lambda: st.begin(bib, name='x', size=5, blocks=[['a' * 64, 3]]), 400) is True, "blocks that don't add up: refused")

# ---------- who may ----------
check(raises(lambda: read(pdf, f['id']), 404) is True, "pdfcat: not bibcat's file (not even said to be there)")
check(read(drive, f['id']) == data, "the files app: all of the account's")
check(raises(lambda: read(ben_drive, f['id']), 404) is True, "another account: nothing")
st.grant(bib, f['id'], 'pdfcat', 'read')
check(read(pdf, f['id']) == data, 'handed to pdfcat (read): it reads it')
check(raises(lambda: st.rename(pdf, f['id'], 'mine.pdf'), 404) is True, '...but not write')
st.ungrant(bib, f['id'], 'pdfcat')
check(raises(lambda: read(pdf, f['id']), 404) is True, 'taken back: gone for it')

# ---------- the tree ----------
docs = st.mkdir(drive, None, 'Docs')
sub = st.mkdir(drive, docs['id'], 'Sub')
check(raises(lambda: st.mkdir(drive, None, 'docs'), 409) is True, 'a name taken (case aside): refused')
dup = st.mkdir(drive, None, 'docs', conflict='rename')
check(dup['name'] == 'docs (2)', f"or renamed ({dup['name']})")
moved = st.move(drive, f['id'], sub['id'])
check(moved['space'] == 'files' and read(bib, f['id']) == data, "an app's file moved into My files by the person: the app still reads it (by its id)")
check(raises(lambda: st.move(drive, docs['id'], sub['id']), 400) is True, 'a folder into itself: refused')
c = st.copy(drive, f['id'], docs['id'])
check(c['object'] == st.node(f['id'])['object'] and c['name'] == 'paper.pdf', 'a copy: a new file on the same content, free')
r = st.rename(drive, c['id'], 'copy.pdf')
check(r['name'] == 'copy.pdf' and raises(lambda: st.rename(drive, c['id'], 'a/b'), 400) is True, 'renamed; a name with / refused')
lst = st.list(drive, docs['id'])
check([n['name'] for n in lst['nodes']] == ['Sub', 'copy.pdf'], f"a folder listed: folders first ({[n['name'] for n in lst['nodes']]})")

# ---------- the trash ----------
st.trash(drive, docs['id'])
check(raises(lambda: read(drive, f['id']), 404) is True and raises(lambda: read(bib, f['id']), 404) is True, "in a folder in the trash: not there, for anyone")
check([n['name'] for n in st.trashed(drive)] == ['Docs'], 'the trash lists the folder')
st.mkdir(drive, None, 'Docs')
back = st.restore(drive, docs['id'])
check(back['name'] == 'Docs (3)' and read(bib, f['id']) == data, f"restored (its name taken meanwhile, and 'docs (2)' too, case aside: renamed), and what was in it ({back['name']})")
st.trash(drive, c['id'])
st.purge(ann['id'], c['id'])
check(raises(lambda: st.node(c['id']), 404) is True and read(bib, f['id']) == data, 'emptied from the trash: gone; the content another file has, kept')

# ---------- versions and conflicts ----------
v1 = st.node(f['id'])['object']
new = os.urandom(5000)
bl, parts = cut(new)
u = st.begin(bib, replace=f['id'], base=v1, size=len(new), sha256=hashlib.sha256(new).hexdigest(), blocks=bl)
st.put_block(bib, u['upload'], bl[0][0], parts[0])
f2 = st.finish(bib, u['upload'])
check(read(bib, f['id']) == new and f2['versions'] == 1, 'a new version: the file has it, the old one kept')
check(raises(lambda: st.begin(bib, replace=f['id'], base=v1, size=len(new), blocks=bl), 409) is True, 'made from an older version: a conflict (409)')
st.restore_version(drive, f['id'], v1)
check(read(drive, f['id']) == data and len(st.versions(drive, f['id'])) == 1, 'an old version put back (the other kept as a version)')
# (1.13.0: versions deleted, one or all; what it is now stays; their content gone at the next GC)
vs = st.versions(drive, f['id'])
check(raises(lambda: st.delete_versions(drive, f['id'], ['nope']), 404) is True and raises(lambda: st.delete_versions(drive, f['id'], []), 400) is True,
      'deleting a version it has not: 404; none named: 400')
check(raises(lambda: st.delete_versions(ben_drive, f['id'], [vs[0]['object']]), 404) is True and len(st.versions(drive, f['id'])) == 1,
      "another account's: as if none (404), nothing deleted")
check(raises(lambda: st.delete_versions(pdf, f['id']), 404) is True or raises(lambda: st.delete_versions(pdf, f['id']), 403) is True,
      "an app not given it: refused")
dv = st.delete_versions(drive, f['id'], [vs[0]['object']])
check(dv == {'deleted': 1, 'versions': []} and read(drive, f['id']) == data, f'a version deleted: gone from the list, the file as it is ({dv})')
check(st.delete_versions(drive, f['id']) == {'deleted': 0, 'versions': []}, 'all deleted, none left: 0')
check(st.db.one('select 1 from store_objects where id = ?', vs[0]['object']) is not None, '... its content kept until the GC')
from corecat.storage import jobs  # noqa: E402
jobs.gc(st, older_than=-1)
check(st.db.one('select 1 from store_objects where id = ?', vs[0]['object']) is None and read(drive, f['id']) == data, '... and gone at the GC, the file read as ever')

# (1.13.0: a file made from bytes in one call, an export; a name taken, a number added)
pf = st.put_file(bib, 'refs.bib', b'@article{a}', 'application/x-bibtex')
pf2 = st.put_file(bib, 'refs.bib', b'@article{b}' * 200_000, 'application/x-bibtex')
check(read(bib, pf['id']) == b'@article{a}' and pf['name'] == 'refs.bib' and pf['type'] == 'application/x-bibtex'
      and pf2['name'] != 'refs.bib' and read(bib, pf2['id']) == b'@article{b}' * 200_000, f"put_file: made, read back; the name taken: another ({pf2['name']})")
check(raises(lambda: st.put_file(bib, 'x', 'text'), 400) is True, 'put_file: bytes only')

# ---------- shares and locked files ----------
shared = st.mkdir(drive, None, 'Shared with ben')
inside = upload(drive, b'for ben', 'note.txt', parent=shared['id'])
sealed = upload(drive, os.urandom(300), 'c2VhbGVk', parent=shared['id'], locked=True, name_locked=True)
db.run("insert into store_shares (node, user_id, role, app, at) values (?, ?, 'viewer', null, ?)", shared['id'], ben['id'], now)
check(read(ben_drive, inside['id']) == b'for ben', 'shared with ben (the files app): he reads what is in it')
check(raises(lambda: read(ben_bib, inside['id']), 404) is True, "...not through an app the share wasn't made by")
check(raises(lambda: read(ben_drive, sealed['id']), 404) is True, 'a locked file in it: not his to read (its key is ann\'s vault)')
check(raises(lambda: st.rename(ben_drive, inside['id'], 'x'), 404) is True, 'a viewer: no writing')
db.run("update store_shares set role = 'editor' where node = ?", shared['id'])
check(st.rename(ben_drive, inside['id'], 'note2.txt')['name'] == 'note2.txt', 'an editor: may rename')
check(raises(lambda: st.trash(ben_drive, inside['id']), 403) is True, '...but only the owner deletes')

# ---------- quotas and the floor ----------
db.run('update users set store_quota = ? where id = ?', 1024, cal['id'])
cal_drive = Who(cal, 'dbcat', drive=True)
check(raises(lambda: upload(cal_drive, os.urandom(2048), 'big'), 507) is True, 'over the account\'s quota: refused (507)')
db.run('update users set store_quota = -1 where id = ?', cal['id'])
check(upload(cal_drive, os.urandom(2048), 'big')['size'] == 2048, 'quota none (-1): taken')
check(st.quota(ben['id']) == 5 * GB, f"the default quota: 5 GB ({st.quota(ben['id'])})")
real_free = blocks.free
blocks.free = lambda: 1 * GB
check(raises(lambda: upload(cal_drive, b'z' * 10, 'tiny'), 507) is True, 'the disk below the floor: refused')
blocks.free = real_free

# ---------- the change feed ----------
ch = st.changes(ann['id'], 0)
kinds = [x['kind'] for x in ch['changes']]
check(ch['head'] >= 10 and {'made', 'moved', 'renamed', 'trashed', 'restored', 'deleted', 'changed'} <= set(kinds), f'the change feed: numbered, each kind ({sorted(set(kinds))})')
check(st.changes(ann['id'], ch['head'])['changes'] == [], 'nothing after the head')
check(any(k == 'files' and ann['id'] in uids for uids, k in told) and any(ben['id'] in uids for uids, k in told), 'told: the account, and those it shares with')

# ---------- shares through the API of the store ----------
from corecat.storage import jobs  # noqa: E402
box = st.mkdir(bib, None, 'Collection')
pdf_in = upload(bib, b'%PDF shared', 'shared.pdf', parent=box['id'])
st.share(bib, box['id'], ben['id'], 'viewer')
check(read(ben_bib, pdf_in['id']) == b'%PDF shared', "shared by bibcat: ben's bibcat reads it")
check(read(ben_drive, pdf_in['id']) == b'%PDF shared', "...and ben's files app")
check(raises(lambda: read(Who(ben, 'pdfcat'), pdf_in['id']), 404) is True, "...not ben's pdfcat")
check([x['name'] for x in st.shared_with(ben_bib)] == ['Collection'], "ben's Shared, through bibcat: the collection")
st.unshare(ben_bib, box['id'], ben['id'])
check(raises(lambda: read(ben_bib, pdf_in['id']), 404) is True, 'ben left it: gone for him')

# ---------- links ----------
lk = st.link(drive, inside['id'])
check(st.opened(lk['token'])['id'] == inside['id'], 'a link opens its file')
lk2 = st.link(drive, shared['id'], password='open sesame', expires=time.time() + 60)
check(raises(lambda: st.opened(lk2['token']), 401) is True and raises(lambda: st.opened(lk2['token'], 'wrong'), 401) is True, 'a password asked: none, or wrong, refused (401)')
check(st.opened(lk2['token'], 'open sesame', [inside['id']])['id'] == inside['id'], "the right one: the folder, and a file in it")
check(raises(lambda: st.opened(lk2['token'], 'open sesame', [sealed['id']]), 404) is True, 'a locked file within: not opened by a link')
check(raises(lambda: st.opened(lk2['token'], 'open sesame', [f['id']]), 404) is True, 'a file not in that folder: not reached through it')
check(raises(lambda: st.link(drive, sealed['id']), 400) is True, 'a link to a locked file: refused')
check(raises(lambda: st.link(drive, inside['id'], expires=time.time() - 1), 400) is True, 'expiring in the past: refused')
st.unlink(drive, lk['id'])
check(raises(lambda: st.opened(lk['token']), 404) is True, 'taken back: no longer opens')
check(raises(lambda: st.opened('nonsense'), 404) is True, 'no such link: 404')

# ---------- signed addresses ----------
secret = os.urandom(32)
sig = st.sign(bib, f['id'], secret)
o, n = st.signed(sig, secret)
check(o['id'] == st.node(f['id'])['object'] and n['id'] == f['id'], 'a signature: its file and content')
check(raises(lambda: st.signed(sig[:-1] + ('0' if sig[-1] != '0' else '1'), secret), 404) is True, 'changed by a character: refused')
check(raises(lambda: st.signed(sig, os.urandom(32)), 404) is True, 'another server\'s: refused')
old = st.sign(bib, f['id'], secret, minutes=-1)
check(raises(lambda: st.signed(old, secret), 404) is True, 'expired: refused')
check(raises(lambda: st.sign(pdf, f['id'], secret), 404) is True, "pdfcat can't get one for bibcat's file")

# ---------- the jobs ----------
gone_node = upload(drive, os.urandom(4096), 'to go.bin')
gone_blocks = json.loads(st.db.one('select blocks from store_objects where id = ?', gone_node['object'])['blocks'])
st.trash(drive, gone_node['id'])
db.run('update store_nodes set trashed = ? where id = ?', time.time() - 31 * 86400, gone_node['id'])
check(jobs.purge_trash(st) >= 1 and raises(lambda: st.node(gone_node['id']), 404) is True, 'the trash past 30 days: emptied')
# (when each goes, said: the same time the job goes by)
DAY = 86400
days = lambda n: db.run("update settings set value = ? where key = 'store_trash_days'", str(n))
since = lambda n, at: db.run('update store_nodes set trashed = ? where id = ?', at, n['id'])
said = lambda: {n['id']: n.get('goes') for n in st.trashed(drive)}
here = lambda n: bool(db.one('select 1 from store_nodes where id = ?', n['id']))
box = st.mkdir(drive, None, 'a box'); first = upload(drive, b'first out', 'first.txt', parent=box['id']); within = upload(drive, b'with it', 'within.txt', parent=box['id'])
check('goes' not in st.info(st.node(box['id'])) and st.goes(st.node(within['id'])) is None, 'not in the trash: no time said')
out = st.trash(drive, first['id'])
check(out['goes'] == out['trashed'] + 30 * DAY, 'to the trash: gone 30 days on, said at once')
st.trash(drive, box['id'])
t0 = time.time() - 10 * DAY
since(box, t0); since(first, t0 + 5 * DAY)
check(said()[box['id']] == t0 + 30 * DAY and st.goes(st.node(within['id'])) == t0 + 30 * DAY, "what's in a trashed folder: the folder's time")
check(said()[first['id']] == t0 + 30 * DAY, "trashed by itself, then its folder, which goes first: the folder's time")
since(first, t0 - DAY)
check(said()[first['id']] == t0 + 29 * DAY, 'trashed before its folder: its own time')
since(first, t0 + 5 * DAY)
days(12)
check(said()[box['id']] == t0 + 12 * DAY, 'the setting changed: the new time, for what was there already too')
real, clock = time.time, [t0 + 12 * DAY - 1]
time.time = lambda: clock[0]
try:
    jobs.purge_trash(st)
    check(here(box) and here(within) and here(first), 'a second before it: still there')
    clock[0] = said()[box['id']]
    jobs.purge_trash(st)
    check(not here(box) and not here(within) and not here(first), 'at that time: gone, and what was in it')
    # (both due, the folder found first: the one that went with it doesn't stop the rest)
    box = st.mkdir(drive, None, 'a box'); first = upload(drive, b'first out', 'first.txt', parent=box['id']); after = upload(drive, b'after', 'after.txt')
    for n in (first, box, after):
        st.trash(drive, n['id'])
    clock[0] += 13 * DAY
    jobs.purge_trash(st)
    check(not here(box) and not here(first) and not here(after), 'a folder and what was trashed from it before, both due: gone, and the rest after them')
finally:
    time.time = real
    days(30)
r = jobs.gc(st)
check(blocks.has(ann['id'], gone_blocks[0][0]), f'GC: its block still there (younger than the backups reach) ({r})')
r = jobs.gc(st, older_than=0)
check(not blocks.has(ann['id'], gone_blocks[0][0]) and r['blocks'] >= 1, f"GC with no wait: the unused block gone ({r})")
check(read(drive, f['id']) == data and read(drive, inside['id']) == b'note2.txt'[:0] + b'for ben', 'what files still use: untouched')
# (versions past the rule)
db.run("update settings set value = '1' where key = 'store_versions_keep'")
for i in range(3):
    x = os.urandom(100 + i)
    bl_, parts_ = cut(x)
    u = st.begin(drive, replace=f['id'], size=len(x), blocks=bl_)
    st.put_block(drive, u['upload'], bl_[0][0], parts_[0])
    st.finish(drive, u['upload'])
db.run('update store_versions set at = ? where node = ?', time.time() - 40 * 86400, f['id'])
check(jobs.prune_versions(st) >= 2 and len(st.versions(drive, f['id'])) == 1, f"versions past the rule: the last one kept ({len(st.versions(drive, f['id']))})")
# (backup, then the scrub mending a damaged block from it)
target = d / 'backup'
db.set_setting('store_backup', str(target))
b = jobs.backup(st)
check(b['copied'] > 0 and b['left'] == 0, f'the backup: every block copied ({b})')
check(jobs.backup(st)['copied'] == 0, '...and only new ones the next time')
h = json.loads(st.db.one('select blocks from store_objects where id = ?', st.node(inside['id'])['object'])['blocks'])[0][0]
p = blocks._path(ann['id'], h)
p.write_bytes(b'rot')
db.run('update store_blocks set checked = null')
s_ = jobs.scrub(st, 10000)
check(s_['fixed'] == 1 and s_['bad_total'] == 0 and read(drive, inside['id']) == b'for ben', f'the scrub: a damaged block found and put back from the backup ({s_})')
(target / str(ann['id']) / h[:2] / h).unlink()
p.write_bytes(b'rot')
db.run('update store_blocks set checked = null')
check(jobs.scrub(st, 10000)['bad_total'] == 1, 'with no copy in the backup: marked bad, for the admin page to say')
# (moved in by a plugin: not onto a disk at its floor, whatever the quota)
free = st.blocks.free
st.blocks.free = lambda: st.setting('store_floor') + 1000
kept = db.one('select count(*) n from store_blocks')['n']
check(st.fits(1000) and not st.fits(1001) and raises(lambda: st.ingest(ann['id'], 'bibcat', b'x' * 1001, 'late.pdf'), 507) is True, "a plugin's file, the disk at its floor: refused (507), and said before it's asked")
check(list(st.waiting) == ['bibcat'] and db.one('select count(*) n from store_blocks')['n'] == kept, '...nothing of it kept; the admin page is told who waits')
st.blocks.free = free
check(st.ingest(ann['id'], 'bibcat', b'x' * 1001, 'late.pdf')['size'] == 1001 and not st.waiting, '...room again: moved in')
# (uploads left: expired)
u = st.begin(drive, name='left', size=3, blocks=cut(b'abc')[0])
db.run('update store_uploads set expires = ? where id = ?', time.time() - 1, u['upload'])
check(jobs.expire_uploads(db) == 1, 'an upload left past its day: forgotten')
out = jobs.run_all(st)
check(set(out) == {'uploads', 'trash', 'versions', 'gc', 'backup', 'scrub', 'thumbs'} and not any('error' in (v if isinstance(v, dict) else {}) for v in out.values()), f'all of them, in a row ({list(out)})')

# ---------- moving the blocks to another folder ----------
from corecat.storage import move as moving  # noqa: E402
before = {n['id']: read(drive, n['id']) for n in st.db.q("select id from store_nodes where kind = 'file' and trashed is null and account = ?", ann['id'])
          if st.db.one('select locked from store_objects where id = (select object from store_nodes where id = ?)', n['id'])['locked'] == 0}
old_root = blocks.root
for bad in ('relative', str(old_root), str(old_root / 'inside'), str(old_root.parent)):
    check(raises(lambda: moving.check_target(blocks, bad), ValueError) is True, f'a move to {bad!r}: refused')
(d / 'full').mkdir(); (d / 'full' / 'x').write_text('x')
check(raises(lambda: moving.check_target(blocks, d / 'full'), ValueError) is True, 'to a folder with something in it: refused')
kept_at = []
out = moving.move(st, moving.check_target(blocks, d / 'elsewhere'), kept_at.append)
check(out['damaged'] == 1, f"the damaged block (marked bad above): copied as it was, counted ({out['damaged']})")
check(out['error'] is None and out['done'] >= 1 and blocks.root == (d / 'elsewhere').resolve() and kept_at == [str((d / 'elsewhere').resolve())], f"moved; the new place kept ({out})")
check(all(read(drive, i) == b for i, b in before.items()), f'every file reads the same from there ({len(before)})')
check(not any(old_root.rglob('*/*/' + '?' * 64)), 'the old folder: no blocks left')
x = upload(drive, b'after the move', 'after.txt')
check((d / 'elsewhere' / str(ann['id'])).is_dir() and read(drive, x['id']) == b'after the move', 'a new file: kept in the new place')

# ---------- an app's own files, taken in by the server ----------
big = os.urandom(9 * 1024 * 1024 + 5)
src = d / 'paper-on-disk.pdf'
src.write_bytes(big)
got = st.ingest(ann['id'], 'bibcat', src, 'paper.pdf', type='application/pdf', folder=('Moved in',))
check(got['space'] == 'apps/bibcat' and got['size'] == len(big) and read(bib, got['id']) == big, f"an app's file taken in: in its space, the same bytes ({got['size']})")
check(st.node(got['parent'])['name'] == 'Moved in', '...in the folder named (made)')
again = st.ingest(ann['id'], 'bibcat', src, 'paper.pdf', folder=('Moved in',))
check(again['name'] == 'paper (2).pdf' and st.node(again['parent'])['id'] == got['parent'], 'again: the same folder, a name of its own')
from corecat.storage.chunk import blocks as _cut  # noqa: E402
check(json.loads(st.db.one('select blocks from store_objects where id = ?', got['object'])['blocks']) == [[h, len(b)] for h, b in _cut(io.BytesIO(big).read, len(big))],
      "cut as the browser cuts (the same blocks, kept once)")
lk = st.ingest(ann['id'], 'pdfcat', b'CCVAULT1 sealed', 'v1.sealedname', locked=True, name_locked=True)
check(lk['locked'] is True and lk['name_locked'] is True and raises(lambda: read(Who(ben, 'pdfcat'), lk['id']), 404) is True, 'locked, name and all: kept as it came, its own')

# ---------- a folder's size ----------
def size_of(w, folder, name):
    return next((x.get('size') for x in st.marks(w, st.list(w, folder)['nodes']) if x['name'] == name), 'not there')


big = st.mkdir(drive, None, 'Sized')
deep = st.mkdir(drive, big['id'], 'Deep')
st.mkdir(drive, big['id'], 'Empty')
s1 = upload(drive, os.urandom(700), 'a.bin', parent=big['id'])
s2 = upload(drive, os.urandom(300), 'b.bin', parent=deep['id'])
check((size_of(drive, None, 'Sized'), size_of(drive, big['id'], 'Deep'), size_of(drive, big['id'], 'Empty')) == (1000, 300, 0), "a folder's size: the files in it at any depth; an empty one 0")
check(st.list(drive, big['id'])['folder']['size'] == 1000, '...and of the folder listed')
again = os.urandom(450)
bl, parts = cut(again)
u = st.begin(drive, replace=s2['id'], size=450, sha256=hashlib.sha256(again).hexdigest(), blocks=bl)
st.put_block(drive, u['upload'], bl[0][0], parts[0])
st.finish(drive, u['upload'])
check(size_of(drive, None, 'Sized') == 1150, 'a new version: only the file as it is now')
st.trash(drive, deep['id'])
check(size_of(drive, None, 'Sized') == 700, "in the trash: not counted in the folders above")
check([x['size'] for x in st.marks(drive, st.trashed(drive)) if x['id'] == deep['id']] == [450], '...the folder in the trash still says its own')
st.restore(drive, deep['id'])
check(size_of(drive, None, 'Sized') == 1150, 'restored: counted again')
st.share(drive, big['id'], ben['id'], 'viewer')
check([x['size'] for x in st.marks(ben_drive, st.shared_with(ben_drive)) if x['id'] == big['id']] == [1150] and size_of(ben_drive, big['id'], 'Deep') == 450, 'shared: its size for those it is shared with too')
told.clear()
st.move(drive, s2['id'], st.root(ann['id'], 'files')['id'])
check(size_of(drive, None, 'Sized') == 700 and any(ben['id'] in uids for uids, _ in told), 'moved out: smaller, and those it is shared with are told')
looks = Who(ann, 'pdfcat', picks=True)
check(size_of(looks, st.root(ann['id'], 'files')['id'], 'Sized') is None, "an app that only looks through My files isn't told")
many = st.mkdir(drive, None, 'Many')
with db.lock:
    for i in range(200):
        fid = st.mkdir(drive, many['id'], f'f{i}')['id']
        db.conn.executemany("insert into store_nodes (id, account, space, parent, kind, name, object, made, changed) values (?, ?, 'files', ?, 'file', ?, ?, 0, 0)",
                            [(f'many{i}-{j}', ann['id'], fid, f'{j}.bin', s1['object']) for j in range(100)])
t0 = time.time()
got = st.sizes(drive, st.list(drive, many['id'])['nodes'])
took = time.time() - t0
check(set(got.values()) == {70000} and len(got) == 200 and took < 1, f'200 folders of 20,000 files: {took * 1000:.0f} ms')

# ---------- an upload that joins the file of the same content (task 111) ----------
picker = Who(ann, 'picker', picks=True)
count = lambda: st.db.one("select count(*) n from store_nodes where kind = 'file'")['n']
grants = lambda nid: {(r['app'], r['mode']) for r in st.db.q('select app, mode from store_grants where node = ?', nid)}
row = lambda nid: dict(st.db.one('select * from store_nodes where id = ?', nid))
box = st.mkdir(drive, None, 'Papers')
paper = os.urandom(2 * 1024 * 1024 + 5)
mine = upload(drive, paper, 'My name for it.pdf', box['id'])
st.appdata(ann['id'], 'picker')
was, n, feed = row(mine['id']), count(), st.changes(ann['id'], 0, 10 ** 6)['head']
recent = [x['id'] for x in st.recent(drive)]
u, bl, parts = upload(picker, paper, 'found.pdf', send=False, join=True)
check(len(u['missing']) == len(bl) and set(u) == {'upload', 'missing'}, "join, begun: every block asked for, nothing said of the file that's there")
check(raises(lambda: st.finish(picker, u['upload']), 409) is True and raises(lambda: st.put_block(picker, u['upload'], bl[0][0], b'x' * bl[0][1]), 400) is True
      and raises(lambda: st.finish(picker, u['upload']), 409) is True and grants(mine['id']) == set() and raises(lambda: read(picker, mine['id']), 404) is True,
      'only the hashes, or the wrong bytes for them: refused, no file nor grant')
lie = os.urandom(5000)
lb = [[hashlib.sha256(lie).hexdigest(), len(lie)]]
u2 = st.begin(picker, name='lie', size=len(lie), sha256=hashlib.sha256(b'of something else').hexdigest(), blocks=lb, join=True)
st.put_block(picker, u2['upload'], lb[0][0], lie)
check(raises(lambda: st.finish(picker, u2['upload']), 400) is True and count() == n, "its own bytes under another file's hash: refused")
for (h, _), p in zip(bl, parts):
    st.put_block(picker, u['upload'], h, p)
got = st.finish(picker, u['upload'])
check(got.get('joined') is True and got['id'] == mine['id'] and got['name'] == 'My name for it.pdf' and got['sha256'] == hashlib.sha256(paper).hexdigest() and count() == n,
      'joined: the file that was there is the answer, no second one')
check(row(mine['id']) == was and st.versions(drive, mine['id']) == [] and st.changes(ann['id'], 0, 10 ** 6)['head'] == feed and [x['id'] for x in st.recent(drive)] == recent,
      'nothing about it changed: name, folder, dates, versions, the change feed, Recent')
check(grants(mine['id']) == {('picker', 'read')} and read(picker, mine['id']) == paper and st.use(picker, mine['id'], 'ref1')['id'] == mine['id']
      and raises(lambda: st.rename(picker, mine['id'], 'x'), 404) is True and raises(lambda: upload(picker, b'v2', replace=mine['id']), 404) is True
      and raises(lambda: st.trash(picker, mine['id']), StoreError) is True, 'the app reads and uses it; it may not write, rename or trash it')
second = upload(picker, paper, 'found.pdf')
check('joined' not in second and second['id'] != mine['id'] and count() == n + 1, 'without `join`: a new file, as ever')
readable = Who(ann, 'picker2', picks=True)
st.pick(readable, second['id'])
check([upload(picker, paper, join=True)['id'], upload(readable, paper, join=True)['id'], upload(Who(ann, 'picker3', picks=True), paper, join=True)['id']] == [mine['id'], second['id'], mine['id']],
      'several: one the app reads already first, then the oldest')
plain = upload(Who(ann, 'plain'), paper, 'p.pdf', join=True)
check('joined' not in plain and grants(mine['id']) & {('plain', 'read')} == set(), "an app that doesn't look through My files: none joined, nor learned of")
# (what isn't joined to; each content of its own)
def alone(data, who=picker):
    r = upload(who, data, 'new.pdf', join=True)
    return 'joined' not in r and r['name'].startswith('new')
t1, t2 = upload(drive, b'binned itself', 'a'), upload(drive, b'in a binned folder', 'b', st.mkdir(drive, None, 'Old')['id'])
st.trash(drive, t1['id']); st.trash(drive, t2['parent'])
check(alone(b'binned itself') and alone(b'in a binned folder'), 'in the trash, itself or a folder over it: not joined')
upload(drive, b'sealed bytes', 'c', locked=True)
check(alone(b'sealed bytes'), 'a locked one: not joined')
check('joined' not in upload(picker, paper, 'l', locked=True, join=True), 'a locked upload: not joined')
upload(Who(ann, 'plain'), b"in an app's space", 'd')
check(alone(b"in an app's space"), "in an app's own space: not joined")
theirs = upload(ben_drive, b'shared by ben', 'e')
st.share(ben_drive, theirs['id'], ann['id'], 'editor')
check(alone(b'shared by ben') and alone(b'shared by ben', Who(ann, 'dbcat2', drive=True)) is False, "another's, shared with the account: not joined (its own copy, made then, is)")

# ---------- its disk away: nothing written elsewhere, nothing taken for damaged ----------
from corecat.storage.blocks import MARK, StoreAway  # noqa: E402
check(blocks.marked and (blocks.root / MARK).is_file(), 'moved: its folder has its mark')
some = upload(drive, b'before it goes', 'there.txt')
away = blocks.root.with_name('unplugged')
blocks.root.rename(away)
blocks.root.mkdir()  # (a mount point with nothing on it: an empty folder of another disk)
check(raises(lambda: read(drive, some['id']), StoreAway) is True and raises(lambda: upload(drive, b'nowhere to go', 'x.txt'), StoreAway) is True, 'the disk away: neither read nor written')
check(not any(blocks.root.iterdir()), '...and nothing put in the empty folder')
bad_before = st.db.one('select count(*) n from store_blocks where bad = 1')['n']
check('error' in jobs.run_all(st) and st.db.one('select count(*) n from store_blocks where bad = 1')['n'] == bad_before, 'the upkeep waits: no block marked damaged')
blocks.root.rmdir(); away.rename(blocks.root)
check(read(drive, some['id']) == b'before it goes', 'back: as it was')

print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
