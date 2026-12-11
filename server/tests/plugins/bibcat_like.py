"""A test app like bibcat: the PDFs attached to an account's references (bibcat-server 1.x's /api/files*, its code as it
was), as a plugin: /api/bibcat/files*. Bodies far past the server's own limit (max_body), read as they come; and
answers to other apps ('add', 'search'), its own table for what was added."""
import hashlib
import json
import re
import secrets
import time
from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import FileResponse

from corecat import App

FILE_NAME = re.compile(r'^[0-9a-f]{64}$')
MAX_FILE = 512 * 1024 * 1024

app = App(name='bibcat', version='2.0.0.dev0', caps=['add', 'search'], sync=True)

# (two steps, as an app's tables grow: the second run once, after the first)
app.schema('create table if not exists added (id integer primary key, user_id integer not null references users(id) on delete cascade, at real not null, body text not null)')
app.schema('create index if not exists added_user on added(user_id, at)')


def files_of(db, uid) -> Path:
    return Path(db.path).parent / 'files' / str(uid)


@app.from_1x
def from_1x(move):
    """bibcat-server 1.x's PDFs: files/<account>/<hash> beside its database, to the account's new number here"""
    n = 0
    for old in (move.folder / 'files').iterdir() if (move.folder / 'files').is_dir() else []:
        new = move.user(int(old.name)) if old.name.isdigit() else None
        if new is None:
            continue
        for f in old.iterdir():
            if FILE_NAME.match(f.name):
                move.copy(f, move.data_dir / 'files' / str(new) / f.name)
                n += 1
    move.moved('files', n)
    # what each account's library comes to: its latest copy, then the changes after it (each a whole reference or
    # collection, or null: gone)
    lib, trash, cols, pdfs = 0, 0, 0, 0
    for _, snap, changes in move.synced():
        items = {i['id']: i for i in (snap or {}).get('items', []) if isinstance(i, dict)}
        collections = {c['id']: c for c in (snap or {}).get('collections', []) if isinstance(c, dict)}
        for c in changes:
            into = items if c.get('kind') == 'item' else collections if c.get('kind') == 'collection' else None
            if into is not None:
                if c.get('value') is None:
                    into.pop(c.get('id'), None)
                else:
                    into[c.get('id')] = c['value']
        lib += sum(1 for i in items.values() if not i.get('trashed'))
        trash += sum(1 for i in items.values() if i.get('trashed'))
        cols += len(collections)
        pdfs += sum(len(i.get('files') or []) for i in items.values() if not i.get('trashed'))
    move.holds('references', lib)
    move.holds('in the trash', trash)
    move.holds('collections', cols)
    move.holds('attached PDFs', pdfs)


@app.route.get('/files')
def list_files(user, db):
    """The files kept for the account: their names (hashes) and sizes"""
    folder = files_of(db, user['id'])
    return {'files': [{'hash': f.name, 'bytes': f.stat().st_size} for f in sorted(folder.iterdir()) if FILE_NAME.match(f.name)] if folder.is_dir() else []}


@app.route.put('/files/{name}', max_body=MAX_FILE)
async def put_file(name: str, user, request, db):
    """A file, kept if what's sent is what it's named for (its SHA-256); one there already is left as it is"""
    if not FILE_NAME.match(name):
        raise HTTPException(400, 'a file is named by its SHA-256, in hex')
    folder = files_of(db, user['id'])
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / name
    if target.is_file():
        return {'hash': name, 'bytes': target.stat().st_size}
    digest, size = hashlib.sha256(), 0
    part = folder / f'{name}.{secrets.token_hex(4)}.part'
    try:
        with open(part, 'wb') as out:
            async for chunk in request.stream():
                size += len(chunk)
                if size > MAX_FILE:
                    raise HTTPException(413, 'the file is too big')
                digest.update(chunk)
                out.write(chunk)
        if digest.hexdigest() != name:
            raise HTTPException(400, 'what was sent is not the file it is named for')
        part.replace(target)
    finally:
        part.unlink(missing_ok=True)
    return {'hash': name, 'bytes': size}


@app.route.get('/files/{name}')
def get_file(name: str, user, db):
    f = files_of(db, user['id']) / name
    if not FILE_NAME.match(name) or not f.is_file():
        raise HTTPException(404)
    return FileResponse(f, media_type='application/pdf', headers={'Cache-Control': 'private, max-age=31536000, immutable'})


@app.route.delete('/files/{name}')
def delete_file(name: str, user, db):
    if not FILE_NAME.match(name):
        raise HTTPException(400)
    (files_of(db, user['id']) / name).unlink(missing_ok=True)
    return {'ok': True}


@app.route.post('/added')
def add_here(user, body, db):
    """The same as another app's 'add', from bibcat's own page (a JSON body: the server's own limit)."""
    return add(user, body)


@app.answer('add')
def add(user, body, core=None):
    """Another app hands works to add to the account's library: kept, for its browsers to take."""
    works = body.get('works')
    if not isinstance(works, list):
        raise ValueError('works: a list')
    (core or app.core).db.run('insert into added (user_id, at, body) values (?, ?, ?)', user['id'], time.time(), json.dumps(works))
    return {'added': len(works)}


@app.answer('search')
def search(user, body):
    q = str(body.get('q') or '').lower()
    rows = app.core.db.q('select body from added where user_id = ? order by at', user['id'])
    return {'works': [w for r in rows for w in json.loads(r['body']) if q in json.dumps(w).lower()]}
