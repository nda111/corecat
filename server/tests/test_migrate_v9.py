"""DB 9 (hard links, hubcat's schema review: corecat 72) on a database at 8 as the live server had it: the same PDF as three objects
(nodes and a version on each), the same sealed blocks twice, two names alike in one folder. Brought up to 9: one object per content,
every node and version pointing there, nothing read differently, a version that became its node's own content dropped (not kept
twice), the blocks rows filled, the clash renamed, and the database now refusing both a second object of a content and a second name.

Run: uv run python tests/test_migrate_v9.py"""
import json
import pathlib
import sqlite3
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from corecat import db as D  # noqa: E402

failed = []


def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond:
        failed.append(msg)


path = pathlib.Path(tempfile.mkdtemp()) / 'old.db'
c = sqlite3.connect(path)
c.execute('pragma foreign_keys = on')
for m in D.MIGRATIONS[:8]:
    m(c)
c.execute('pragma user_version = 8')
c.execute("insert into users (id, username, password, created_at) values (1, 'ann', 'x', 0)")
A, B = 'a' * 64, 'b' * 64
blocks_a, blocks_s = json.dumps([[A, 10]]), json.dumps([[B, 20]])
for i, oid in enumerate(('o1', 'o2', 'o3')):  # (the same PDF three times, as before hard links)
    c.execute('insert into store_objects (id, account, size, type, sha256, locked, blocks, at) values (?, 1, 10, ?, ?, 0, ?, ?)', (oid, 'application/pdf', 'f' * 64, blocks_a, i))
for i, oid in enumerate(('s1', 's2')):  # (the same sealed blocks twice)
    c.execute('insert into store_objects (id, account, size, type, sha256, locked, blocks, at) values (?, 1, 20, ?, null, 1, ?, ?)', (oid, '', blocks_s, 10 + i))
c.execute("insert into store_nodes (id, account, space, parent, kind, name, made, changed) values ('root', 1, 'files', null, 'folder', 'files', 0, 0)")
c.execute("insert into store_nodes (id, account, space, parent, kind, name, made, changed) values ('broot', 1, 'apps/bibcat', null, 'folder', 'apps/bibcat', 0, 0)")
for nid, parent, name, obj, made in (('n1', 'root', 'paper.pdf', 'o1', 1), ('n2', 'broot', 'paper.pdf', 'o2', 2), ('n3', 'root', 'PAPER.pdf', 'o3', 3),
                                     ('n4', 'root', 'sealed', 's2', 4)):
    c.execute("insert into store_nodes (id, account, space, parent, kind, name, object, made, changed) values (?, 1, ?, ?, 'file', ?, ?, ?, ?)",
              (nid, 'apps/bibcat' if parent == 'broot' else 'files', parent, name, obj, made, made))
c.execute("insert into store_objects (id, account, size, type, sha256, locked, blocks, at) values ('old', 1, 5, '', ?, 0, ?, 0)", ('e' * 64, json.dumps([['c' * 64, 5]])))
c.execute("insert into store_versions (node, object, at) values ('n1', 'o2', 0)")  # (n1's earlier content: the same as its own now, once merged)
c.execute("insert into store_versions (node, object, at) values ('n2', 'old', 0)")
c.commit()
c.close()

db = D.DB(path)
q = lambda sql, *a: db.conn.execute(sql, a).fetchall()
check(q('pragma user_version')[0][0] == len(D.MIGRATIONS) >= 9, f'brought up to {q("pragma user_version")[0][0]}')
check([r[0] for r in q("select id from store_objects where sha256 = ?", 'f' * 64)] == ['o1'], 'the same PDF: one object, the oldest')
check({r[0]: r[1] for r in q("select id, object from store_nodes where kind = 'file'")} == {'n1': 'o1', 'n2': 'o1', 'n3': 'o1', 'n4': 's1'},
      'every node on its content\'s one object (the sealed ones too)')
check([tuple(r) for r in q("select node, object from store_versions order by node")] == [("n2", "old")], "a version that's now its node's own content: dropped; the other kept")
check(q("select count(*) from store_object_blocks where object = 'o1'")[0][0] == 1 and q("select hash from store_object_blocks where object = 's1'")[0][0] == B,
      "which blocks each object uses: in rows")
names = dict(q("select id, name from store_nodes where parent = 'root' and kind = 'file'"))
check(names['n1'] == 'paper.pdf' and names['n3'] == 'PAPER (2).pdf', f'two names alike in one folder: the later renamed ({names})')
try:
    db.conn.execute("insert into store_objects (id, account, size, type, sha256, locked, blocks, at) values ('o4', 1, 10, '', ?, 0, '[]', 9)", ('f' * 64,))
    check(False, 'a second object of the same content: refused')
except sqlite3.IntegrityError:
    check(True, 'a second object of the same content: refused by the database')
try:
    db.conn.execute("insert into store_nodes (id, account, space, parent, kind, name, made, changed) values ('n9', 1, 'files', 'root', 'folder', 'Paper.PDF', 9, 9)")
    check(False, 'the same name again in that folder: refused')
except sqlite3.IntegrityError:
    check(True, 'the same name again in that folder (case aside): refused by the database')
db.conn.execute("insert into store_nodes (id, account, space, parent, kind, name, made, changed, trashed) values ('n10', 1, 'files', 'root', 'folder', 'paper.pdf', 9, 9, 9)")
check(True, '...but in the trash, one of that name may be')
names_idx = {r[1] for r in q("select * from sqlite_master where type = 'index'") for _ in [0]}
check({'store_nodes_object', 'store_versions_object', 'store_shares_user', 'store_links_node', 'store_uploads_account'} <= {r[0] for r in q("select name from sqlite_master where type = 'index'")},
      'the indexes for finding references backwards')
print('all passed' if not failed else f'{len(failed)} failed')
sys.exit(1 if failed else 0)
