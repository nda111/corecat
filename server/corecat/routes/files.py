"""The storage service's API (corecat 1.6.0; the store itself: storage/).

- /api/<app>/store/...: each app's (not /files: bibcat's and pdfcat's own PDFs are there, since 2.0.0), mounted for every app that runs, so the hub's rule (an app's page asks only its own API) says
  which app asks. The account is the one signed in (a hub's token, or a server page's cookie).
- /api/core/files/blob/<signature>: a file's bytes straight from the server, with Range, for a browser to download or play (the
  signature from .../files/{node}/url: minutes long, for that content only). No sign-in: the signature is the whole of it.
- /api/core/links/<token>[...]: what a link opens, for anyone who has it (a password if it has one, sent as X-Link-Password).
- /api/core/admin/storage: the admin's view (usage per account, the settings, the jobs' last run), and its settings.

Uploads go block by block (begin, the blocks the server lacks, done): each request small, resumable, deduped within the account."""
import contextlib
import json
import re
import secrets
import threading
import time
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response, StreamingResponse

from ..plugin import color_of, logo_of
from ..served import file_answer
from ..storage import jobs, move as moving
from ..storage import disks as drives
from ..storage.blocks import LocalBlocks, MAX_BLOCK, StoreAway
from ..storage.store import DEFAULTS, Store, StoreError, Who

RANGE = re.compile(r'^bytes=(\d*)-(\d*)$')


def install(c):
    app, db, body, config = c.app, c.db, c.body, c.config
    store = Store(db, LocalBlocks(config.store_path), notify=c.notify)
    if config.store:  # (moved: its mark asked for; one moved before there were marks gets it, if its blocks are there)
        store.blocks.marked = True
        if not store.blocks.there() and any(store.blocks.root.glob('*/*/*')):
            store.blocks.mark()
        if not store.blocks.there():
            print(f'{config.name}: the storage is at {config.store}, and its disk is not connected: files wait till it is')
    c.store = store
    # (the small pictures: kept in the data folder (made again if lost), each made in the background after an upload, one at a time)
    from ..storage import thumbs
    import queue
    store.thumbs = config.data_dir / 'store' / 'thumbs'
    thumbs.tidy(store)
    to_make: queue.Queue = queue.Queue(maxsize=1000)

    def maker():
        while True:
            oid, name = to_make.get()
            try:
                o = db.one('select * from store_objects where id = ?', oid)
                if o:
                    thumbs.make(store, o, name)
            except Exception as e:
                print(f'{config.name}: a picture of a file could not be made: {e}')
    threading.Thread(target=maker, daemon=True).start()

    def made(oid, name):
        try:
            to_make.put_nowait((oid, name))
        except queue.Full:
            pass  # (the hourly upkeep makes it)
    store.made = made
    store.pickers = {a.name for a in c.plugins.apps.values() if getattr(a, 'picks', False) and not getattr(a, 'drive', False)}
    store.apps = {a.name.lower() for a in c.plugins.apps.values()}
    # (a file or folder shared with an account: mail for it, in the mailbox of the app it was shared through (a files app's, or an app
    # with sync's: one with a mailbox), saying what it is; the app's page shows it (MailboxDialog's appMail) and opens it)
    mailboxes = {a.name for a in c.plugins.apps.values() if a.sync or getattr(a, 'drive', False)}
    drive = next((a.name for a in c.plugins.apps.values() if getattr(a, 'drive', False)), None)
    store.mail = lambda app, to, frm, body: c.send_mail(app if app in mailboxes else drive, to, frm, body) if (app in mailboxes or drive) else None
    jobs.tidy_disk(store)
    if not db.setting('store_secret'):
        db.set_setting('store_secret', secrets.token_hex(32))
    secret = lambda: bytes.fromhex(db.setting('store_secret'))

    def fail(e: StoreError):
        raise HTTPException(e.status, e.detail)

    async def run(fn, *a, **kw):
        try:
            return await run_in_threadpool(fn, *a, **kw)
        except StoreError as e:
            fail(e)
        except StoreAway as e:
            raise HTTPException(503, str(e)) from None

    # ---------- the jobs: uploads left behind forgotten at start; all of them every hour (a thread, as backups.py's) ----------
    jobs.expire_uploads(db)

    # (the apps' own files moved in (each app's 'store_ready' hook), once the server's up: in a thread, the server answering meanwhile,
    # each app's in turn; one failing doesn't stop the others, and is tried again at the next start)
    # (first, at once: what the apps whose files are the person's kept in spaces of their own, into My files (storage/uses.py, gather);
    # an app whose plugin doesn't say so (App(picks=True)) keeps its space, so a server updated before its plugins moves nothing)
    try:
        got = store.gather(store.pickers)
        if any(got.values()):
            print(f"{config.name}: the apps' files are in My files now: {got['moved']} moved, {got['merged']} the same as a file there, {got['together']} used by two apps")
    except Exception as e:
        print(f"{config.name}: the apps' files could not be moved into My files, and stay where they were: {e}")

    def ready():
        for fn in c.plugins.hooks.get('store_ready', []):
            try:
                fn(store)
            except Exception as e:
                print(f'{config.name}: an app could not move its files into the storage: {e}')
    threading.Thread(target=ready, daemon=True).start()

    def upkeep():
        while True:
            time.sleep(3600)
            try:
                jobs.run_all(store)
            except Exception as e:  # (never the end of it: next hour again)
                print(f'{config.name}: could not look after the storage: {e}')
    threading.Thread(target=upkeep, daemon=True).start()

    # ---------- a file's bytes, streamed (with Range) ----------
    def serve(o: dict, n: dict, request: Request, download: bool, any_site: bool = False):
        if not store.blocks.there():
            raise HTTPException(503, 'the storage disk is not connected')
        size, start, end, status = o['size'], 0, o['size'], 200
        rng = request.headers.get('range')
        # (a file's bytes: kept by no cache on the way (private, and its address a signature that ends). Its type and what keeps it from
        # running here: served.py. Locked: sealed bytes, which the page opens)
        kind, safe = file_answer(o['type'], None if n['name_locked'] else n['name'], download=download, sealed=bool(o['locked']), any_site=any_site)
        headers = {**safe, 'Accept-Ranges': 'bytes', 'ETag': f'"{o["id"]}"', 'Cache-Control': 'private, no-store'}
        if rng:
            m = RANGE.match(rng.strip())
            if not m or (not m.group(1) and not m.group(2)):
                return Response(status_code=416, headers={'Content-Range': f'bytes */{size}'})
            if m.group(1):
                start, end = int(m.group(1)), (int(m.group(2)) + 1 if m.group(2) else size)
            else:
                start, end = max(0, size - int(m.group(2))), size
            end = min(end, size)
            if start >= size or start >= end:
                return Response(status_code=416, headers={'Content-Range': f'bytes */{size}'})
            status = 206
            headers['Content-Range'] = f'bytes {start}-{end - 1}/{size}'
        headers['Content-Length'] = str(end - start)
        if request.method == 'HEAD':
            return Response(status_code=status, headers=headers, media_type=kind)
        return StreamingResponse(store.read(o, start, end), status_code=status, headers=headers, media_type=kind)

    turn = c.turn  # (so many at once for one account, the rest waiting)

    def picture(p: Path, any_site: bool = False):
        """A small picture: a WebP the server wrote itself"""
        kind, safe = file_answer('image/webp', any_site=any_site)
        return FileResponse(p, media_type=kind, headers={**safe, 'Cache-Control': 'private, max-age=600'})

    # ---------- each app's ----------
    def mount(name: str, drive: bool, picks: bool):
        base = f'/api/{name}/store'

        def who(request: Request) -> Who:
            return Who(c.sync_user(request), name, drive, picks)

        def listed(w, folder, offset=0, limit=500):
            out = store.list(w, folder, offset, limit)
            return out | {'nodes': store.marks(w, out['nodes'])}

        @app.get(base)
        async def list_root(request: Request, folder: str = '', offset: int = 0, limit: int = 500):
            w = who(request)
            return await run(listed, w, folder or None, offset, limit)

        @app.get(base + '/spaces')
        async def spaces(request: Request):
            return {'spaces': await run(store.spaces, who(request))}

        @app.get(base + '/usage')
        async def usage(request: Request):
            return store.usage(who(request).uid)

        @app.get(base + '/changes')
        async def changes(request: Request, after: int = 0):
            return store.changes(who(request).uid, after)

        @app.get(base + '/trash')
        async def trash(request: Request):
            w = who(request)
            return {'nodes': await run(lambda: store.marks(w, store.trashed(w)))}

        @app.get(base + '/shared')
        async def shared(request: Request):
            w = who(request)
            return {'nodes': await run(lambda: store.marks(w, store.shared_with(w)))}

        @app.get(base + '/recent')
        async def recent(request: Request, limit: int = 50):
            return {'nodes': await run(store.recent, who(request), limit)}

        @app.get(base + '/find')
        async def find(request: Request, q: str = '', type: str = '', limit: int = 100, everywhere: int = 0):
            if everywhere:
                return await run(store.search, who(request), q, type, limit)
            return {'nodes': await run(store.find, who(request), q, type, limit)}

        # (where this app uses the person's files, and how each is now: storage/uses.py)
        @app.get(base + '/uses')
        async def my_uses(request: Request):
            return {'uses': await run(store.uses, who(request))}

        @app.get(base + '/{node}/uses')
        async def used_by(node: str, request: Request):
            return await run(store.used_by, who(request), node)

        @app.put(base + '/{node}/uses')
        async def use(node: str, request: Request):
            w, d = who(request), await body(request)
            return await run(store.use, w, node, d.get('ref'), d.get('label') or '')

        @app.delete(base + '/{node}/uses')
        async def unuse(node: str, request: Request, ref: str = '', trash: int = 0):
            return await run(store.unuse, who(request), node, ref, bool(trash))

        # (renamed, or to the trash and back, by the person in corecat's window on My files: storage/uses.py, by_hand)
        @app.get(base + '/{node}/by-hand')
        async def used_anywhere(node: str, request: Request):
            return await run(store.used_anywhere, who(request), node)

        @app.post(base + '/{node}/by-hand')
        async def by_hand(node: str, request: Request):
            w, d = who(request), await body(request)
            return await run(store.by_hand, w, node, str(d.get('do') or ''), d.get('name') or '', bool(d.get('name_locked')))

        @app.post(base + '/{node}/pick')
        async def pick(node: str, request: Request):
            w, d = who(request), await body(request)
            return await run(store.pick, w, node, d.get('mode') or 'read')

        @app.get(base + '/starred')
        async def starred(request: Request):
            return {'nodes': await run(store.starred, who(request))}

        @app.post(base + '/folders')
        async def mkdir(request: Request):
            w, d = who(request), await body(request)
            return await run(store.mkdir, w, d.get('parent'), d.get('name'), bool(d.get('name_locked')), d.get('conflict', 'fail'))

        # (uploads)
        @app.post(base + '/uploads')
        async def begin(request: Request):
            w, d = who(request), await body(request)
            return await run(store.begin, w, parent=d.get('parent'), replace=d.get('replace'), base=d.get('base'), name=d.get('name', ''),
                             size=d.get('size'), type=str(d.get('type') or ''), locked=bool(d.get('locked')), sha256=d.get('sha256'),
                             blocks=d.get('blocks'), name_locked=bool(d.get('name_locked')), conflict=d.get('conflict', 'rename'),
                             about=d.get('about'), join=d.get('join') is True)

        @app.get(base + '/uploads/{upload}')
        async def upload_status(upload: str, request: Request):
            return await run(store.status, who(request), upload)

        @app.put(base + '/uploads/{upload}/blocks/{h}')
        async def put_block(upload: str, h: str, request: Request):
            w = who(request)
            async with turn(('blocks', w.uid), 8):
                data = bytearray()
                async for chunk in c.chunks(request):
                    data += chunk
                    if len(data) > MAX_BLOCK:
                        raise HTTPException(413, f'a block is {MAX_BLOCK} bytes at most')
                return await run(store.put_block, w, upload, h, bytes(data))

        @app.post(base + '/uploads/{upload}/done')
        async def done(upload: str, request: Request):
            # (it reads the whole file through: two at once an account, the others wait here, not on a thread)
            w = who(request)
            async with turn(('finishing', w.uid), 2):
                return await run(store.finish, w, upload)

        # (a node)
        @app.get(base + '/{node}')
        async def get_node(node: str, request: Request):
            w = who(request)
            # (in the trash too, said so: an app using it shows that, and may bring it back. `path`: the folders it's in now;
            # another account's, from what's shared down)
            n = await run(store.need, w, node, 'look', True)
            out = store.marks(w, [store.info(n)])[0] | {'path': store.crumbs(n, w), 'in_trash': store.in_trash(n)}
            if out['in_trash']:
                out['goes'] = store.goes(n)
            if n['kind'] == 'folder' and not out['in_trash']:
                out |= await run(listed, w, node)
            return out

        @app.put(base + '/{node}/star')
        async def star(node: str, request: Request):
            return await run(store.star, who(request), node, True)

        @app.delete(base + '/{node}/star')
        async def unstar(node: str, request: Request):
            return await run(store.star, who(request), node, False)

        @app.get(base + '/{node}/content')
        async def content(node: str, request: Request, version: str = '', download: int = 0):
            w = who(request)
            o = await run(store.object_of, w, node, version or None)
            rng = request.headers.get('range', '')
            if not rng or rng.startswith('bytes=0-'):  # (opened: once, not each range a viewer reads after)
                store.touched(w.uid, node)
            return serve(o, store.node(node), request, bool(download))

        @app.get(base + '/{node}/thumb')
        async def small_picture(node: str, request: Request):
            """Its small picture, through the hub: for an app whose pages may show no other site's pictures (its CSP)"""
            n = await run(store.need, who(request), node, 'look')
            p = thumbs.path_of(store, n['account'], n['object']) if n['kind'] == 'file' else None
            if p is None or not p.is_file():
                raise HTTPException(404, 'no picture of it')
            return picture(p)

        @app.post(base + '/{node}/url')
        async def url(node: str, request: Request):
            """A short-lived address of its own for the file (or a version), straight from the server: the page hands it to the browser
            (a download, a player, a PDF viewer reading the pages it needs), which doesn't go through the hub"""
            w, d = who(request), await body(request)
            if d.get('thumb'):  # (its picture only, for whoever may look at it: signed apart, so it opens nothing else)
                n = await run(store.need, w, node, 'look')
                if n['kind'] != 'file':
                    raise HTTPException(400, 'not a file')
                sig = store.signature(n['object'], n['id'], secret() + b'thumb', 10, store.by(w))
                return {'path': f'/api/core/files/blob/{sig}?thumb=1', 'expires': int(time.time()) + 600}
            sig = await run(store.sign, w, node, secret(), 10, d.get('version') or None)
            # (asked for: to be opened, downloaded or played; but a look while going through files (`preview`) isn't a use, nor a picture:
            # Recent isn't filled by a grid scrolled through)
            if not d.get('preview'):
                store.touched(w.uid, node)
            return {'path': f'/api/core/files/blob/{sig}', 'expires': int(time.time()) + 600}

        @app.patch(base + '/{node}')
        async def change(node: str, request: Request):
            w, d = who(request), await body(request)
            out = None
            if 'parent' in d:
                out = await run(store.move, w, node, d['parent'], d.get('conflict', 'fail'))
            if 'name' in d:
                out = await run(store.rename, w, node, d['name'], bool(d.get('name_locked')))
            if out is None:
                raise HTTPException(400, 'name, or parent')
            return out

        @app.post(base + '/{node}/copy')
        async def copy(node: str, request: Request):
            w, d = who(request), await body(request)
            return await run(store.copy, w, node, d.get('to'), d.get('conflict', 'rename'))

        @app.delete(base + '/{node}')
        async def delete(node: str, request: Request):
            return await run(store.trash, who(request), node)

        @app.post(base + '/{node}/restore')
        async def restore(node: str, request: Request):
            return await run(store.restore, who(request), node)

        @app.delete(base + '/{node}/forever')
        async def purge(node: str, request: Request):
            w = who(request)
            n = await run(store.need, w, node, 'write', True)
            if n['account'] != w.uid:
                raise HTTPException(403, 'only its owner')
            await run(store._only_its_own, w, n)
            await run(store.purge, w.uid, node)
            return {'ok': True}

        @app.get(base + '/{node}/versions')
        async def versions(node: str, request: Request):
            return {'versions': await run(store.versions, who(request), node)}

        # (1.13.0: a file's earlier versions deleted, all of them or one; what it is now stays)
        @app.delete(base + '/{node}/versions')
        async def delete_versions(node: str, request: Request):
            return await run(store.delete_versions, who(request), node)

        @app.delete(base + '/{node}/versions/{obj}')
        async def delete_version(node: str, obj: str, request: Request):
            return await run(store.delete_versions, who(request), node, [obj])

        @app.post(base + '/{node}/versions/{obj}/restore')
        async def restore_version(node: str, obj: str, request: Request):
            return await run(store.restore_version, who(request), node, obj)

        @app.put(base + '/{node}/grants/{to}')
        async def grant(node: str, to: str, request: Request):
            w, d = who(request), await body(request)
            if to not in c.plugins.apps:
                raise HTTPException(404, 'no such app here')
            return await run(store.grant, w, node, to, d.get('mode', 'read'))

        @app.delete(base + '/{node}/grants/{to}')
        async def ungrant(node: str, to: str, request: Request):
            return await run(store.ungrant, who(request), node, to)

        @app.get(base + '/{node}/shares')
        async def shares(node: str, request: Request):
            return {'shares': await run(store.shares, who(request), node)}

        @app.put(base + '/{node}/shares/{username}')
        async def share(node: str, username: str, request: Request):
            w, d = who(request), await body(request)
            u = db.one('select id from users where username = ? and disabled = 0', username)
            if not u:
                raise HTTPException(404, 'no such account')
            return await run(store.share, w, node, u['id'], d.get('role', 'viewer'))

        @app.delete(base + '/{node}/shares/{username}')
        async def unshare(node: str, username: str, request: Request):
            w = who(request)
            u = db.one('select id from users where username = ?', username)
            if not u:
                raise HTTPException(404, 'no such account')
            return await run(store.unshare, w, node, u['id'])

        @app.get(base + '/{node}/links')
        async def links(node: str, request: Request):
            return {'links': await run(store.links, who(request), node)}

        @app.post(base + '/{node}/links')
        async def make_link(node: str, request: Request):
            w, d = who(request), await body(request)
            return await run(store.link, w, node, d.get('expires'), d.get('password'))

        @app.delete(base + '/links/{link}')
        async def drop_link(link: str, request: Request):
            return await run(store.unlink, who(request), link)

    for a in c.plugins.apps.values():
        mount(a.name, bool(getattr(a, 'drive', False)), a.name in store.pickers)

    # ---------- signed: straight from the server ----------
    @app.api_route('/api/core/files/blob/{sig}', methods=['GET', 'HEAD'])
    async def blob(sig: str, request: Request, download: int = 0, thumb: int = 0):
        try:
            o, n = store.signed(sig, *((secret() + b'thumb', 'look') if thumb else (secret(),)))
        except StoreError as e:
            fail(e)
        if thumb:
            # (its small picture, if it has one: a WebP the server wrote itself)
            p = thumbs.path_of(store, o['account'], o['id'])
            if not p.is_file():
                raise HTTPException(404, 'no picture of it')
            return picture(p, any_site=True)
        return serve(o, n, request, bool(download), any_site=True)

    # ---------- links: anyone with one ----------
    async def linked(token: str, request: Request, path: str):
        steps = [x for x in path.split('/') if x] if path else []
        try:
            # (a password takes a moment's work to check: so many at once, whoever asks)
            async with turn('link passwords', 4) if request.headers.get('x-link-password') else contextlib.nullcontext():
                return await run_in_threadpool(store.opened, token, request.headers.get('x-link-password'), steps, c.client(request))
        except StoreError as e:
            fail(e)

    def app_of(n: dict):
        """Whose a node is, as its page shows it: the app whose space it's in; one's own files, the files app's"""
        apps = c.plugins.apps
        name = n['space'][5:] if n['space'].startswith('apps/') else next((a.name for a in apps.values() if getattr(a, 'drive', False)), None)
        return apps.get(name) if name else None


    @app.get('/api/core/links/{token}/about')
    async def link_about(token: str):
        """Whose a link is (its app: its name, colour, logo, source), for its page to look as that app does, before any password"""
        try:
            a = app_of(await run_in_threadpool(store.link_node, token))
        except StoreError as e:
            fail(e)
        if a is None:
            return {'app': None}
        return {'app': a.name, 'color': list(color_of(a) or ()) or None,
                'logo': f'/_server/apps/{a.name}/logo.svg' if logo_of(a) else None, 'repo': getattr(a, 'repo', None)}

    @app.get('/_server/apps/{name}/logo.svg')
    def app_logo(name: str):
        f = logo_of(c.plugins.apps.get(name))
        if not f:
            raise HTTPException(404)
        return FileResponse(f, media_type='image/svg+xml', headers={'Cache-Control': 'no-cache'})

    @app.get('/api/core/links/{token}')
    async def link_info(token: str, request: Request, path: str = ''):
        n = await linked(token, request, path)
        out = {k: v for k, v in store.info(n).items() if k in ('id', 'kind', 'name', 'size', 'type', 'changed')}
        if n['kind'] == 'folder':
            rows = db.q("select * from store_nodes where parent = ? and trashed is null and name_locked = 0 order by kind desc, name collate nocase limit 2000", n['id'])
            out['nodes'] = [{k: v for k, v in store.info(r).items() if k in ('id', 'kind', 'name', 'size', 'type', 'changed')} for r in rows
                            if not (r['kind'] == 'file' and store.info(r).get('locked'))]
        return out

    @app.post('/api/core/links/{token}/url')
    async def link_url(token: str, request: Request):
        """A file in a link as a signed address (10 minutes): what the link's page downloads, the password checked here once (a
        download can't send it as a header, and in the address it would be kept in logs and the browser's history)"""
        d = await body(request)
        n = await linked(token, request, '/'.join(str(x) for x in d.get('path') or []))
        if n['kind'] != 'file':
            raise HTTPException(400, 'not a file')
        sig = store.signature(n['object'], n['id'], secret(), 10, f"l~{store._link(token)['id']}")
        return {'path': f'/api/core/files/blob/{sig}', 'expires': int(time.time()) + 600}

    @app.api_route('/api/core/links/{token}/content', methods=['GET', 'HEAD'])
    async def link_content(token: str, request: Request, path: str = '', download: int = 0):
        n = await linked(token, request, path)
        if n['kind'] != 'file':
            raise HTTPException(400, 'not a file')
        return serve(db.one('select * from store_objects where id = ?', n['object']), n, request, bool(download), any_site=True)

    # ---------- the admin's ----------
    SETTINGS = {'store_quota': (-1, 1 << 50), 'store_floor': (0, 1 << 50), 'store_trash_days': (1, 3650),
                'store_versions_keep': (0, 1000), 'store_versions_days': (0, 3650)}

    @app.get('/api/core/admin/storage')
    def admin_storage(request: Request):
        c.need_admin(request)
        rows = db.q('select u.id, u.username, u.store_quota, (select coalesce(sum(size), 0) from store_blocks b where b.account = u.id) used from users u order by used desc')
        return {
            'accounts': [{'id': r['id'], 'username': r['username'], 'used': r['used'], 'quota': store.quota(r['id']), 'own_quota': r['store_quota']} for r in rows],
            'settings': {k: store.setting(k) for k in DEFAULTS},
            'backup': db.setting('store_backup') or '',
            'free': store.blocks.free() if store.blocks.there() else 0, 'there': store.blocks.there(),
            # (the apps whose files wait to be moved in, for want of room on the disk)
            'waiting': sorted(store.waiting),
            # (what's promised: the quotas of every account added up, those with none counted apart; it may be more than there is)
            'promised': sum(q for r in rows if (q := store.quota(r['id'])) >= 0), 'unlimited': sum(1 for r in rows if store.quota(r['id']) < 0),
            'blocks': db.one('select count(*) n, coalesce(sum(size), 0) bytes, sum(bad) bad, sum(case when backed is null then 1 else 0 end) unbacked from store_blocks'),
            'jobs': json.loads(db.setting('store_jobs_last') or 'null'),
            # (where the blocks are, and moving them: on the server's own computer only, as the database)
            'path': str(store.blocks.root), 'here': c.allowed(request, config.setup_from), 'move': dict(moving.state),
        }

    @app.put('/api/core/admin/storage')
    async def admin_storage_set(request: Request):
        me = c.need_admin(request)
        d = await body(request)
        for k, v in d.items():
            if k in SETTINGS:
                lo, hi = SETTINGS[k]
                if not isinstance(v, int) or isinstance(v, bool) or not lo <= v <= hi:
                    raise HTTPException(400, f'{k}: a whole number from {lo} to {hi}')
                db.set_setting(k, str(v))
            elif k == 'store_backup':
                if v and (not isinstance(v, str) or not v.startswith('/') and not re.match(r'^[A-Za-z]:\\', v)):
                    raise HTTPException(400, 'store_backup: a full path, or empty')
                if v:
                    from pathlib import Path
                    target, store_root = Path(v).resolve(), store.blocks.root.resolve()
                    if target == store_root or store_root in target.parents or target in store_root.parents:
                        raise HTTPException(400, 'store_backup: not the store itself, nor a folder it is in')
                    try:  # (there, or made; and written to: found now, not at the first backup)
                        target.mkdir(parents=True, exist_ok=True)
                        probe = target / '.corecat-write-test'
                        probe.write_bytes(b'ok')
                        probe.unlink()
                    except OSError:
                        raise HTTPException(400, 'store_backup: a folder the server can write to') from None
                    v = str(target)
                db.set_setting(k, v or '')
            else:
                raise HTTPException(400, f'no such setting: {k}')
        c.log('settings_changed', request, actor=me, detail='storage: ' + ', '.join(d))
        return admin_storage(request)

    @app.put('/api/core/admin/users/{uid}/quota')
    async def admin_quota(uid: int, request: Request):
        me = c.need_admin(request)
        q = (await body(request)).get('quota')
        if q is not None and (not isinstance(q, int) or isinstance(q, bool) or q < -1):
            raise HTTPException(400, 'quota: bytes, -1 for none, or null for the server\'s default')
        if not db.one('select 1 from users where id = ?', uid):
            raise HTTPException(404, 'no such account')
        db.run('update users set store_quota = ? where id = ?', q, uid)
        c.log('settings_changed', request, actor=me, detail=f'storage quota of {uid}: {q}')
        return {'quota': store.quota(uid)}

    @app.get('/api/core/admin/storage/disks')
    def admin_disks(request: Request):
        """This computer's disks, to keep the files on one of them (as moving them: on the server's own computer only)"""
        c.need_admin(request)
        if not c.allowed(request, config.setup_from):
            raise HTTPException(403, 'only on the server computer')
        return {'disks': drives.disks(config.data_dir / 'store' / 'blocks', store.blocks.root, config.name)}

    @app.post('/api/core/admin/storage/move')
    async def admin_store_move(request: Request):
        """The files' blocks to another folder (see storage/move.py): begun here, gone on with in the background; how far it's got
        in GET /api/core/admin/storage's `move`"""
        me = c.need_admin(request)
        if not c.allowed(request, config.setup_from):
            raise HTTPException(403, 'only on the server computer')
        raw = str((await body(request)).get('path', '')).strip()
        from ..config import save_setting

        def keep(path):
            config.store = path
            save_setting(config.data_dir, 'store', path)
        try:
            st = moving.start(store, raw, keep)
        except ValueError as e:
            raise HTTPException(400, f'store_move: {e}')
        c.log('settings_changed', request, actor=me, detail=f'storage moving to {st["to"]}')
        return st

    @app.post('/api/core/admin/storage/jobs')
    async def admin_jobs(request: Request):
        c.need_admin(request)
        return await run_in_threadpool(jobs.run_all, store)

