"""Shares (a root of an app's data, kept in step between accounts: tabcat's workspaces, bibcat's collections), their members and
invitations, and the mailbox they are asked by (and an app's own mail: kind 'app').

What a share's data is like is the app's: the server keeps it as JSON and doesn't look in it. The app says which root it is (`root`,
an id of its own), and its name and symbol (for mail about it): as it's shared, and when they change (PUT .../about). (tabcat 2.0's
form, its root as `workspaces: [it]` in the data and renamed by its `set` steps, is still read for those, as before.)"""
import asyncio
import gzip
import json
import os
import re
import secrets
import shutil
import socket
import tempfile
import threading
import time
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response, StreamingResponse
from starlette.background import BackgroundTask

from ..tools import current_call
from .. import __version__, auth, hangul, streamed, strict_json, tailscale, totp, updates  # noqa: F401
from ..limits import *  # noqa: F401,F403


def install(c):
    PERSON_COLS = c.PERSON_COLS
    app = c.app
    body = c.body
    db = c.db
    need_user = c.need_user
    notify = c.notify
    ops_of = c.ops_of
    people = c.people
    person = c.person
    sync_user = c.sync_user

    # ---------- shares: one root of an app's data, kept in step between accounts ----------
    # A root shared is data of its own (not in any account's): its changes numbered and handed on as an account's
    # are (see sync), to its members' browsers, which show it among the account's own (each keeps only where it
    # goes). Its owner (one), managers and editors change it; viewers only see it. Managers
    # also change what the others may do (not the owner's, and never making anyone the owner). The owner asks
    # others to join by mail (an invite, answered: accepted or declined, the answer mailed back), changes what
    # each may do, hands the ownership on, or lets someone go; anyone may leave but the owner (who hands it on
    # first, or deletes it: gone for everyone).
    ROLES = ('owner', 'manager', 'editor', 'viewer')
    EDITS = ('owner', 'manager', 'editor')  # (may change it)
    RANK = "case m.role when 'owner' then 0 when 'manager' then 1 when 'editor' then 2 else 3 end"
    MAX_INVITES_WAITING = 50  # (an account's invites not answered yet, at most)
    MAX_SHARES = 200  # (roots an account shares, at most)

    def share_role(sid, uid):
        r = db.one('select role from share_members where share_id = ? and user_id = ?', sid, uid)
        return r['role'] if r else None

    def need_share(request: Request, sid: str, roles=ROLES, user=None, app=None):
        u = user or need_user(request)
        role = share_role(sid, u['id'])
        if not role or (app and not db.one('select 1 from shares where id = ? and app = ?', sid, app)):
            raise HTTPException(404, 'no such share')
        if role not in roles:
            raise HTTPException(403, 'not allowed for ' + role + 's')
        return u, role

    def share_users(sid) -> list:
        return [r['user_id'] for r in db.q('select user_id from share_members where share_id = ?', sid)]

    def share_head(sid) -> int:
        r = db.one('select max(seq) n from share_ops where share_id = ?', sid)
        snap = db.one('select seq from share_snapshots where share_id = ?', sid)
        return max(r['n'] or 0, snap['seq'] if snap else 0)

    def about(sid) -> dict:
        """What a 'shares' notice says (on the bus): whose app's share, which, and how far its data is: a page wakes only that one's
        engine, and only if it's behind (and not every app's pages, as a notice without an app would)."""
        r = db.one('select app from shares where id = ?', sid)
        return {'app': r['app'] if r else '', 'share': sid, 'head': share_head(sid) if r else 0}

    def end_share(sid, by=None):
        """Gone for everyone: its invites still unanswered with it (answered mail stays, by name); deleted by its
        owner (`by`), the others told by mail."""
        uids = share_users(sid)
        told = about(sid)  # (as it was: gone after)
        if by:
            for x in uids:
                if x != by['id']:
                    tell(x, by, 'removed', sid)
        invited = [r['to_id'] for r in db.q("select to_id from mail where share_id = ? and kind = 'invite' and answer is null", sid)]
        db.run("delete from mail where share_id = ? and kind = 'invite' and answer is null", sid)
        db.run('delete from shares where id = ?', sid)
        notify(uids, 'shares', told)
        notify(invited, 'mail')

    def tidy_shares():
        """After an account goes: its shares without an owner get one (an editor first, the longest there), those
        with no one left go."""
        for r in db.q('select s.id from shares s where not exists (select 1 from share_members m where m.share_id = s.id)'):
            end_share(r['id'])
        for r in db.q("select s.id from shares s where not exists (select 1 from share_members m where m.share_id = s.id and m.role = 'owner')"):
            heir = db.one("select user_id from share_members m where share_id = ? order by " + RANK + ", at limit 1", r['id'])
            if heir:
                db.run("update share_members set role = 'owner' where share_id = ? and user_id = ?", r['id'], heir['user_id'])
                notify(share_users(r['id']), 'shares', about(r['id']))
        db.run("delete from mail where kind = 'invite' and answer is null and from_id is null")

    app.state.tidy_shares = tidy_shares

    def named(sid, name=None, symbol=None):
        """The root's name and symbol, kept for mail about it to name it"""
        if isinstance(name, str):
            db.run('update shares set name = ? where id = ?', name[:100], sid)
        if isinstance(symbol, str):
            db.run('update shares set symbol = ? where id = ?', symbol[:40], sid)

    def legacy_root(doc, root):
        """tabcat 2.0's form: its root alone, as `workspaces: [it]` (its name and symbol in it); else None"""
        w = doc.get('workspaces') if isinstance(doc, dict) else None
        return w[0] if isinstance(w, list) and len(w) == 1 and isinstance(w[0], dict) and w[0].get('id') == root else None

    def track_name(sid, body):
        """The root renamed (or its symbol changed) in a change of tabcat 2.0's form (its `set` steps): kept. (Other apps say it
        themselves: PUT .../about.)"""
        root = db.one('select root from shares where id = ?', sid)['root']
        for op in (body.get('ops') if isinstance(body, dict) and isinstance(body.get('ops'), list) else []):
            f = op.get('f') if isinstance(op, dict) and op.get('id') == root and op.get('o') in ('set', 'add') else None
            if isinstance(f, dict):
                if isinstance(f.get('name'), str):
                    db.run('update shares set name = ? where id = ?', f['name'][:100], sid)
                if isinstance(f.get('symbol'), str):
                    db.run('update shares set symbol = ? where id = ?', f['symbol'][:40], sid)

    def tell(to_id, frm, kind, sid):
        """Mail about a share (someone let go of it, or leaving it), naming it as it is now."""
        sh = db.one('select name, symbol, app from shares where id = ?', sid)
        db.run('insert into mail (app, to_id, from_id, from_name, kind, share_id, ws_name, ws_symbol, at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)',
               sh['app'] if sh else '', to_id, frm['id'], frm['username'], kind, sid, sh['name'] if sh else '', sh['symbol'] if sh else '', time.time())
        notify([to_id], 'mail')

    OPS = ('share_ops', 'share_id = ?')

    def owner_left_mail(sid, who):
        o = db.one("select user_id from share_members where share_id = ? and role = 'owner'", sid)
        if o:
            tell(o['user_id'], who, 'left', sid)

    # (the dashboard's side: who's in it and as what, asking others, the mailbox)
    def share_info(sid, uid) -> dict:
        members = db.q('select u.*, m.role, m.at joined from share_members m join users u on u.id = m.user_id where m.share_id = ? '
                       'order by ' + RANK + ', m.at', sid)
        invites = db.q("select u.*, m.id mail_id, m.role mail_role, m.at mail_at from mail m join users u on u.id = m.to_id where m.share_id = ? and m.kind = 'invite' and m.answer is null order by m.at", sid)
        return {'id': sid, 'root': db.one('select root from shares where id = ?', sid)['root'], 'role': share_role(sid, uid),
                'members': [{**person(r), 'role': r['role'], 'me': r['id'] == uid} for r in members],
                'invites': [{'mail': r['mail_id'], 'role': r['mail_role'], 'at': r['mail_at'], 'user': person(r)} for r in invites]}

    @app.get('/api/core/users/search')
    def find_users(request: Request, q: str = '', share: str = ''):
        """Accounts to invite: those whose username or name has `q` in it, letter by letter for Korean, or its letters
        in order with others between (Korean by initials too: see hangul.py); the closest first; not oneself. With `share` (one
        the account is in): each says whether they're in it already, and as what (`in`: a role, or 'invited')."""
        u = need_user(request)
        there = {}
        if share and share_role(share, u['id']):
            there = {r['user_id']: r['role'] for r in db.q('select user_id, role from share_members where share_id = ?', share)}
            there |= {r['to_id']: 'invited' for r in db.q("select to_id from mail where share_id = ? and kind = 'invite' and answer is null", share)}
        q = q.strip()[:60]
        if not q:
            return {'users': []}
        found = []
        for r in db.q(f'select {PERSON_COLS} from users where id != ? and disabled = 0', u['id']):
            scores = [x for x in (hangul.score(r['username'], q), hangul.score(r['name'] or '', q)) if x is not None]
            if scores:
                found.append((min(scores), r['username'].lower(), r))
        found.sort(key=lambda x: x[:2])
        return {'users': [{**person(r), 'twofa': False, **({'in': there[r['id']]} if r['id'] in there else {})} for _, _, r in found[:30]]}  # (whether they have 2FA: not said to strangers)

    async def ids_of(request: Request, most=500) -> list:
        """The mail ids a request names (a list of whole numbers, so many at most; anything else is refused)."""
        ids = (await body(request)).get('ids', [])
        if not isinstance(ids, list) or not all(isinstance(x, int) and not isinstance(x, bool) for x in ids):
            raise HTTPException(400, 'ids: a list of mail ids')
        return ids[:most]

    def mail_item(r, senders=None) -> dict:
        frm = (senders if senders is not None else people([r['from_id']])).get(r['from_id'])
        name, symbol = r['ws_name'], r['ws_symbol']
        if not name and r['share_id']:  # (mail from before shares kept their names: named by the share, or other mail about it)
            o = db.one("select name, symbol from shares where id = ? and name != ''", r['share_id']) \
                or db.one("select ws_name name, ws_symbol symbol from mail where share_id = ? and ws_name != '' order by abs(at - ?) limit 1", r['share_id'], r['at'])
            if o:
                name, symbol = o['name'], o['symbol']
        out = {'id': r['id'], 'kind': r['kind'], 'from': person(frm) or {'id': None, 'username': r['from_name'], 'name': '', 'avatar': None, 'color': 'purple', 'twofa': False},
               'share': r['share_id'], 'root': {'name': name, 'symbol': symbol}, 'workspace': {'name': name, 'symbol': symbol}, 'role': r['role'],
               'answer': r['answer'], 'at': r['at'], 'answered_at': r['answered_at'], 'seen': r['seen']}
        if r['kind'] == 'app':
            out |= {'body': json.loads(r['body']) if r['body'] else None, 'note': r['note'] or ''}
            v = db.one('select via from mail_via where mail_id = ?', r['id'])
            if v:
                out['via'] = v['via']
        return out

    def send_mail(app_name, to_id, frm, body, note=''):
        """Mail an app carries (kind 'app'), from an account (`frm`, a users row) to another: what it says is the app's (`body`, JSON),
        shown and answered by the app's page (corecat's MailboxDialog asks the app how). Its id. (A plugin may send it too: core.send_mail.)"""
        mid = db.run('insert into mail (app, to_id, from_id, from_name, kind, body, note, at) values (?, ?, ?, ?, ?, ?, ?, ?)',
                     app_name, to_id, frm['id'], frm['username'], 'app', strict_json.dumps(body, ensure_ascii=False),
                     str(note or '')[:MAX_MAIL_NOTE], time.time())
        notify([to_id], 'mail')
        return mid

    c.send_mail = send_mail

    def user_of(uid) -> dict:
        u = db.one('select * from users where id = ? and disabled = 0', uid)
        if not u:
            raise HTTPException(404, 'no such account')
        return u

    def mailbox_of(app_name):
        a = c.plugins.apps.get(app_name)
        if a is None or not (a.sync or getattr(a, 'drive', False)):
            raise HTTPException(404, f'{app_name} has no mailbox')

    def mail_from(u, app_name, to, body, note='', via=''):
        """The app's own mail from `u` to another account, by username: the checks the page's sending has, for the page and for the
        app's plugin alike (core.mail_send). `via`: who wrote it on the sender's word ('askcat'), shown with it."""
        if body is None:
            raise HTTPException(400, 'body: what the mail carries')
        if not isinstance(note, str):
            raise HTTPException(400, 'note: text')
        if not isinstance(via, str) or len(via) > 32:
            raise HTTPException(400, 'via: an app\'s name')
        try:
            size = len(json.dumps(body, separators=(',', ':'), ensure_ascii=False).encode())
        except (TypeError, ValueError):
            raise HTTPException(400, 'body: JSON') from None
        if size > MAX_MAIL_BODY:
            raise HTTPException(413, f'mail of {MAX_MAIL_BODY // (1024 * 1024)} MB at most')
        to = db.one('select * from users where username = ? and disabled = 0', str(to or '').strip())
        if not to:
            raise HTTPException(404, 'no such account')
        if to['id'] == u['id']:
            raise HTTPException(409, 'that is you')
        with db.lock:
            if db.one("select count(*) n from mail where from_id = ? and kind = 'app' and deleted is null", u['id'])['n'] >= MAX_MAIL_WAITING:
                raise HTTPException(429, 'too much mail waiting')
            mid = send_mail(app_name, to['id'], u, body, note)
            if via:
                db.run('insert into mail_via (mail_id, via) values (?, ?)', mid, via)
        return {'ok': True, 'id': mid, 'to': person(to)}

    def mail_send(uid, app_name, to, body, note='', via=''):
        """The app's plugin (a tool): mail from the account, as its page sends it, every check the same. {id, to} back; or
        HTTPException (no such account: 404, oneself: 409, too much waiting: 429, too big: 413). Sent by a tool another app ran
        for that account (askcat), it is marked with that app whatever `via` says: the reader is told, and a tool can't say otherwise."""
        mailbox_of(app_name)
        call = current_call()
        if call is not None and call.by and call.user['id'] == uid:
            via = call.by
        return mail_from(user_of(uid), app_name, to, body, note, via)

    c.mail_send = mail_send

    def share_start(u, app_name, data) -> dict:
        root = str(data.get('root') or '')[:64]
        doc = data.get('body')
        if not root or doc is None or isinstance(doc, (str, int, float, bool)):
            raise HTTPException(400, 'bad share: root, and its data (an object or a list)')
        if isinstance(doc, dict) and 'workspaces' in doc and not legacy_root(doc, root):
            raise HTTPException(400, "bad share: tabcat's form, its one root not the one named")
        for k in ('name', 'symbol'):
            if data.get(k) is not None and not isinstance(data.get(k), str):
                raise HTTPException(400, f'{k}: text')
        with db.lock:
            had = db.one('select s.id from shares s join share_members m on m.share_id = s.id where s.root = ? and s.app = ? and m.user_id = ?', root, app_name, u['id'])
            if had:
                return {'id': had['id'], 'created': False}
            if db.one("select count(*) n from share_members where user_id = ? and role = 'owner'", u['id'])['n'] >= MAX_SHARES:
                raise HTTPException(429, 'too many shares')
            sid = secrets.token_hex(12)
            now = time.time()
            w = legacy_root(doc, root) or {}
            said = lambda k: data[k] if isinstance(data.get(k), str) else w.get(k) if isinstance(w.get(k), str) else ''
            db.run('insert into shares (id, app, root, created_at, name, symbol) values (?, ?, ?, ?, ?, ?)', sid, app_name, root, now, said('name')[:100], said('symbol')[:40])
            db.run("insert into share_members (share_id, user_id, role, at) values (?, ?, 'owner', ?)", sid, u['id'], now)
            db.run('insert into share_snapshots (share_id, seq, at, body) values (?, 0, ?, ?)', sid, now, strict_json.dumps(doc))
        notify([u['id']], 'shares', about(sid))
        return {'id': sid, 'created': True}

    def share_invite_of(u, app_name, sid, data) -> dict:
        need_share(None, sid, ('owner',), user=u, app=app_name)
        role = data.get('role')
        if role not in ('manager', 'editor', 'viewer'):
            raise HTTPException(400, 'as what?')
        to = db.one('select * from users where username = ? and disabled = 0', str(data.get('username') or '').strip())
        if not to:
            raise HTTPException(404, 'no such account')
        if to['id'] == u['id']:
            raise HTTPException(409, 'that is you')
        with db.lock:
            if share_role(sid, to['id']):
                raise HTTPException(409, 'already in it')
            if db.one("select 1 from mail where share_id = ? and to_id = ? and kind = 'invite' and answer is null", sid, to['id']):
                raise HTTPException(409, 'already asked')
            # (so many waiting for an answer at once at most, from one account: no one's mailbox flooded)
            if db.one("select count(*) n from mail where from_id = ? and kind = 'invite' and answer is null", u['id'])['n'] >= MAX_INVITES_WAITING:
                raise HTTPException(429, 'too many invites waiting')
            # (named as the share is, not as asked: an invite can't call a workspace something it isn't)
            sh = db.one('select name, symbol from shares where id = ?', sid)
            ws_name, symbol = (sh['name'], sh['symbol']) if sh and sh['name'] else (str(data.get('name') or '')[:100], str(data.get('symbol') or '')[:40])
            db.run("insert into mail (app, to_id, from_id, from_name, kind, share_id, ws_name, ws_symbol, role, at) values (?, ?, ?, ?, 'invite', ?, ?, ?, ?, ?)",
                   app_name, to['id'], u['id'], u['username'], sid, ws_name, symbol, role, time.time())
        notify([to['id']], 'mail')
        notify(share_users(sid), 'shares', about(sid))
        return share_info(sid, u['id'])

    def share_ops_put(u, app_name, sid, device, ops) -> dict:
        """Changes to a share from an owner, a manager or an editor (a viewer: 403), each made once by its id; its members told."""
        need_share(None, sid, EDITS, user=u, app=app_name)
        acked = []
        with db.lock:
            seq = share_head(sid)
            for o in ops:
                oid = str(o.get('id', ''))[:64]
                if not oid or 'body' not in o:
                    continue
                had = db.one('select seq from share_ops where share_id = ? and op_id = ?', sid, oid)
                if had:
                    acked.append({'id': oid, 'seq': had['seq']})
                    continue
                seq += 1
                db.run('insert into share_ops (share_id, seq, op_id, user_id, device, at, body) values (?, ?, ?, ?, ?, ?, ?)',
                       sid, seq, oid, u['id'], device, time.time(), strict_json.dumps(o['body']))
                acked.append({'id': oid, 'seq': seq})
                track_name(sid, o['body'])
        notify(share_users(sid), 'shares', about(sid))
        return {'acked': acked, 'head': share_head(sid)}

    # (the same, for the app's plugin: its tools, as the account)
    def core_share_start(uid, app_name, root, body, name='', symbol='') -> dict:
        """One of the account's roots shared: from now on data of its own, a copy of `body` as it is, the account its owner; the
        same root again: the same share. {id, created}. Taking it out of the account's own data is the app's (core.sync_put)."""
        mailbox_of(app_name)
        return share_start(user_of(uid), app_name, {'root': root, 'body': body, 'name': name, 'symbol': symbol})

    def core_share_invite(uid, app_name, share, username, role) -> dict:
        """The owner asks someone (by username) to join, as a manager, an editor or a viewer: mailed to them, as from its page"""
        mailbox_of(app_name)
        return share_invite_of(user_of(uid), app_name, share, {'username': username, 'role': role})

    def share_read(uid, app_name, share=None):
        """The shares of an app the account is in, as sync_read reads its own data: each {id, root, role, name, symbol, copy, ops}
        (copy {seq, at, body} or None; ops {seq, id, user, device, at, body} after it). `share`: that one only (not in it: 404)."""
        with db.lock:
            if share is not None:
                need_share(None, share, user=user_of(uid), app=app_name)
            rows = db.q('select s.id, s.root, s.name, s.symbol, m.role from share_members m join shares s on s.id = m.share_id '
                        'where m.user_id = ? and s.app = ?' + (' and s.id = ?' if share is not None else '') + ' order by m.at',
                        uid, app_name, *([share] if share is not None else []))
            out = []
            for r in rows:
                snap = db.one('select seq, at, body from share_snapshots where share_id = ?', r['id'])
                ops = db.q('select seq, op_id, user_id, device, at, body from share_ops where share_id = ? and seq > ? order by seq', r['id'], snap['seq'] if snap else 0)
                out.append({'id': r['id'], 'root': r['root'], 'role': r['role'], 'name': r['name'] or '', 'symbol': r['symbol'] or '',
                            'copy': {'seq': snap['seq'], 'at': snap['at'], 'body': json.loads(snap['body'])} if snap else None,
                            'ops': [{'seq': o['seq'], 'id': o['op_id'], 'user': o['user_id'], 'device': o['device'], 'at': o['at'],
                                     'body': json.loads(o['body'])} for o in ops]})
        return out[0] if share is not None else out

    def share_put(uid, app_name, share, body, id=None, device=None) -> int:
        """A change to a share made by the server (the app's plugin), as an owner's, a manager's or an editor's browser makes one
        (a viewer: 403; not in it: 404); made once by `id`. Its number back."""
        if not isinstance(body, dict):
            raise HTTPException(400, 'a change is a dict')
        if len(json.dumps(body, separators=(',', ':'))) > MAX_SYNC_OPS:
            raise HTTPException(413, 'a change bigger than a browser may send')
        if shutil.disk_usage(Path(db.path).parent).free < SYNC_FLOOR:
            raise HTTPException(507, 'the server is low on disk space')
        oid = str(id or secrets.token_hex(12))[:64]
        done = share_ops_put(user_of(uid), app_name, share, str(device or f'{app_name}-server')[:64], [{'id': oid, 'body': body}])
        return done['acked'][0]['seq']

    c.share_start, c.share_invite, c.share_read, c.share_put = core_share_start, core_share_invite, share_read, share_put

    # (each app with sync=True: its own copy of these, under /api/<app>/: its shares and its mailbox apart from the others')
    # (what the routes below do, as the account `u` in app `name`: for the routes, and for an app's plugin's tools (core.share_role…,
    # 1.13.0), the same checks of who may)
    def do_cancel_invite(u, name, sid, mid):
        need_share(None, sid, ('owner',), user=u, app=name)
        r = db.one("select to_id from mail where id = ? and share_id = ? and kind = 'invite' and answer is null", mid, sid)
        if not r:
            raise HTTPException(404, 'no such invite')
        db.run('delete from mail where id = ?', mid)
        notify([r['to_id']], 'mail')
        notify(share_users(sid), 'shares', about(sid))
        return share_info(sid, u['id'])

    def do_set_role(u, name, sid, uid, role):
        """-> (the share as the account now sees it, the role it replaced)"""
        if role not in ROLES:
            raise HTTPException(400, 'as what?')
        # (who may, and to whom, looked at and done as one: two at once (the ownership handed to two, or someone made
        # the owner as they're made a viewer) can't leave two owners, or none)
        with db.lock:
            _, mine = need_share(None, sid, ('owner', 'manager'), user=u, app=name)
            theirs = share_role(sid, uid)
            if not theirs:
                raise HTTPException(404, 'not in it')
            if mine == 'owner' and uid == u['id']:
                raise HTTPException(409, 'hand it on to someone else')
            if mine == 'manager' and (role == 'owner' or theirs == 'owner'):
                raise HTTPException(403, 'owners only')
            if role == 'owner':
                db.run("update share_members set role = 'manager' where share_id = ? and user_id = ?", sid, u['id'])
            db.run('update share_members set role = ? where share_id = ? and user_id = ?', role, sid, uid)
        notify(share_users(sid), 'shares', about(sid))
        return share_info(sid, u['id']), theirs

    def do_remove(u, name, sid, uid):
        with db.lock:  # (as do_set_role: looked at and done as one)
            _, role = need_share(None, sid, user=u, app=name)
            if uid == u['id']:
                if role == 'owner':
                    raise HTTPException(409, 'hand it on first')
            elif role != 'owner':
                raise HTTPException(403, 'owners only')
            theirs = share_role(sid, uid)
            if not theirs or theirs == 'owner' and uid != u['id']:
                raise HTTPException(404, 'not in it')
            others = share_users(sid)
            db.run('delete from share_members where share_id = ? and user_id = ?', sid, uid)
        notify(others, 'shares', about(sid))
        if uid == u['id']:
            owner_left_mail(sid, u)
            return {'ok': True}
        tell(uid, u, 'removed', sid)
        return share_info(sid, u['id'])

    def do_end(u, name, sid):
        need_share(None, sid, ('owner',), user=u, app=name)
        others = [x for x in share_users(sid) if x != u['id']]
        invited = [r['to_id'] for r in db.q("select to_id from mail where share_id = ? and kind = 'invite' and answer is null", sid)]
        with db.lock:
            db.run("delete from mail where share_id = ? and kind = 'invite' and answer is null", sid)
            db.run('delete from share_members where share_id = ? and user_id != ?', sid, u['id'])
        for x in others:
            tell(x, u, 'removed', sid)
        notify(others + invited + [u['id']], 'shares', about(sid))
        notify(invited, 'mail')
        return share_info(sid, u['id'])

    def do_answer(u, name, mid, said):
        accept = said.get('accept') is True
        app_mail = db.one("select * from mail where id = ? and to_id = ? and app = ? and kind = 'app' and deleted is null", mid, u['id'], name)
        if app_mail:
            word = said.get('answer')
            if not isinstance(word, str) or not 0 < len(word) <= 32:
                raise HTTPException(400, "answer: the app's word for what was done")
            now = time.time()
            db.run('update mail set answer = ?, answered_at = ?, seen = coalesce(seen, ?) where id = ?', word, now, now, mid)
            notify([u['id']], 'mail')
            return mail_item(db.one('select * from mail where id = ?', mid))
        with db.lock:
            r = db.one("select * from mail where id = ? and to_id = ? and app = ? and kind = 'invite' and deleted is null", mid, u['id'], name)
            if not r:
                raise HTTPException(404, 'no such invite')
            if r['answer']:
                raise HTTPException(409, 'answered already')
            alive = r['share_id'] and db.one('select 1 from shares where id = ?', r['share_id'])
            if accept and not alive:
                raise HTTPException(410, 'the share is gone')
            now = time.time()
            db.run('update mail set answer = ?, answered_at = ? where id = ?', 'accepted' if accept else 'declined', now, mid)
            if accept and not share_role(r['share_id'], u['id']):
                db.run('insert into share_members (share_id, user_id, role, at) values (?, ?, ?, ?)', r['share_id'], u['id'], r['role'] or 'viewer', now)
            if r['from_id']:
                db.run("insert into mail (app, to_id, from_id, from_name, kind, share_id, ws_name, ws_symbol, role, answer, invite_id, at) values (?, ?, ?, ?, 'reply', ?, ?, ?, ?, ?, ?, ?)",
                       name, r['from_id'], u['id'], u['username'], r['share_id'], r['ws_name'], r['ws_symbol'], r['role'], 'accepted' if accept else 'declined', mid, now)
        notify([u['id']] + ([r['from_id']] if r['from_id'] else []), 'mail')
        if alive:
            notify(share_users(r['share_id']) + [u['id']], 'shares', about(r['share_id']))
        return mail_item(db.one('select * from mail where id = ?', mid))

    # (the same, for an app's plugin: its tools, as the account. HTTPException as the routes': a tool's ToolError by its status)
    def core_share_role(uid, app_name, share, member, role) -> dict:
        """What someone in a share may do, changed (or the ownership handed on): {role, was}, the role it replaced (for an undo)"""
        _, was = do_set_role(user_of(uid), app_name, share, int(member), role)
        return {'role': role, 'was': was}

    def core_share_remove(uid, app_name, share, member) -> dict:
        """Someone let go of a share by its owner, or the account itself leaving it (member: its own id)"""
        return do_remove(user_of(uid), app_name, share, int(member))

    def core_share_cancel_invite(uid, app_name, share, invite) -> dict:
        """An invite taken back by the share's owner, unanswered"""
        return do_cancel_invite(user_of(uid), app_name, share, int(invite))

    def core_share_end(uid, app_name, share) -> dict:
        """The owner stops sharing it with everyone"""
        return do_end(user_of(uid), app_name, share)

    def core_mail_answer(uid, app_name, mail, accept=None, answer=None) -> dict:
        """An invite in the account's mailbox accepted (accept=True) or declined (False); or the app's own mail answered in its word"""
        return do_answer(user_of(uid), app_name, int(mail), {'accept': accept, **({'answer': answer} if answer is not None else {})})

    def core_share_people(uid, app_name, share) -> dict:
        """Who is in a share and who's asked (as its page has it): {members: [{id, username, name, role}], invites: [...], ...};
        only for one in it (404 else)"""
        u = user_of(uid)
        need_share(None, share, user=u, app=app_name)
        return share_info(share, u['id'])

    def core_mail_read(uid, app_name, unanswered_invites=False) -> list:
        """The account's mail in an app, newest first, as its mailbox has it (each mail_item); unanswered_invites: only the invites
        still waiting for an answer"""
        u = user_of(uid)
        rows = db.q('select * from mail where to_id = ? and app = ? and deleted is null'
                    + (" and kind = 'invite' and answer is null" if unanswered_invites else '') + ' order by at desc, id desc limit 500', u['id'], app_name)
        senders = people(r['from_id'] for r in rows)
        return [mail_item(r, senders) for r in rows]

    c.share_people, c.mail_read = core_share_people, core_mail_read
    c.share_role, c.share_remove, c.share_cancel_invite, c.share_end, c.mail_answer = (
        core_share_role, core_share_remove, core_share_cancel_invite, core_share_end, core_mail_answer)

    def mount(name):
        # (the browsers' side: which shares, and each one's data, as sync does an account's)
        @app.get(f'/api/{name}/sync/shares')
        def my_shares(request: Request):
            u = sync_user(request)
            rows = db.q('select s.id, s.root, m.role from share_members m join shares s on s.id = m.share_id where m.user_id = ? and s.app = ? order by m.at', u['id'], name)
            return {'shares': [{'id': r['id'], 'root': r['root'], 'role': r['role'], 'head': share_head(r['id'])} for r in rows]}

        @app.post(f'/api/{name}/sync/shares')
        async def new_share(request: Request):
            """One of the account's roots, to share: from now on data of its own, a copy of it as it is (`body`: the app's, any
            JSON but null), its owner the account; `root`: its id, `name` and `symbol`: what mail about it calls it. Asked again for
            the same root (an answer lost): the same."""
            return share_start(sync_user(request), name, await body(request))

        @app.get(f'/api/{name}/sync/shares/{{sid}}/state')
        async def share_state(sid: str, request: Request):
            u = sync_user(request)
            need_share(request, sid, user=u, app=name)
            snap = db.one('select seq, body, at from share_snapshots where share_id = ?', sid)
            head = share_head(sid)
            return await c.as_json(u['id'], streamed.state(db, snap, *OPS, (sid,), head, user=True, end=f',"head":{head}'))

        @app.get(f'/api/{name}/sync/shares/{{sid}}/ops')
        async def share_since(sid: str, request: Request, after: int = 0):
            u = sync_user(request)
            need_share(request, sid, user=u, app=name)
            oldest = db.one('select min(seq) n from share_ops where share_id = ?', sid)['n']
            snap = db.one('select seq from share_snapshots where share_id = ?', sid)
            if snap and after < snap['seq'] and (oldest is None or after < oldest - 1):
                return {'reload': True, 'head': share_head(sid)}
            return await c.as_json(u['id'], streamed.since(db, *OPS, (sid,), after, lambda: share_head(sid), user=True))

        @app.post(f'/api/{name}/sync/shares/{{sid}}/ops')
        async def share_push(sid: str, request: Request):
            """Changes to it, from an owner's or editor's browser (a viewer's: refused, 403), as an account's are."""
            u = sync_user(request)
            need_share(request, sid, EDITS, user=u, app=name)
            data = await body(request)
            return share_ops_put(u, name, sid, str(data.get('device', ''))[:64], ops_of(data))

        @app.put(f'/api/{name}/sync/shares/{{sid}}/snapshot')
        async def share_snapshot(sid: str, request: Request):
            u = sync_user(request)
            need_share(request, sid, EDITS, user=u, app=name)
            data = await body(request)
            seq = data.get('seq')
            doc, root = data.get('body'), db.one('select root from shares where id = ?', sid)['root']
            # (the app's data, whatever its form; in tabcat 2.0's, its one root still the shared one: nothing else put in members' data)
            legacy = isinstance(doc, dict) and 'workspaces' in doc
            if not isinstance(seq, int) or seq < 0 or seq > share_head(sid) or doc is None or isinstance(doc, (str, int, float, bool)) \
                    or (legacy and not legacy_root(doc, root)):
                raise HTTPException(400, 'bad snapshot')
            with db.lock:
                have = db.one('select seq from share_snapshots where share_id = ?', sid)
                if have and seq < have['seq']:
                    raise HTTPException(409, 'an older copy than kept')
                db.run('insert into share_snapshots (share_id, seq, at, body) values (?, ?, ?, ?) on conflict(share_id) do update set seq = excluded.seq, at = excluded.at, body = excluded.body',
                       sid, seq, time.time(), strict_json.dumps(data['body']))
                db.run('delete from share_ops where share_id = ? and seq <= ?', sid, seq - SYNC_KEEP_OPS)
            return {'ok': True, 'seq': seq}

        @app.put(f'/api/{name}/sync/shares/{{sid}}/about')
        async def share_about(sid: str, request: Request):
            """The root's name or symbol changed (an owner's or editor's): kept, for mail about it to call it so."""
            u = sync_user(request)
            need_share(request, sid, EDITS, user=u, app=name)
            data = await body(request)
            if not isinstance(data.get('name'), (str, type(None))) or not isinstance(data.get('symbol'), (str, type(None))):
                raise HTTPException(400, 'name, symbol: text')
            named(sid, data.get('name'), data.get('symbol'))
            return {'ok': True}

        @app.delete(f'/api/{name}/sync/shares/{{sid}}')
        def drop_share(sid: str, request: Request):
            """The owner: deleted, for everyone. Anyone else: leaving it."""
            u = sync_user(request)
            with db.lock:  # (as set_role: looked at and done as one)
                _, role = need_share(request, sid, user=u, app=name)
                if role == 'owner':
                    end_share(sid, u)
                else:
                    db.run('delete from share_members where share_id = ? and user_id = ?', sid, u['id'])
            if role != 'owner':
                notify(share_users(sid) + [u['id']], 'shares', about(sid))
                owner_left_mail(sid, u)
            return {'ok': True}

        @app.get(f'/api/{name}/shares')
        def list_shares(request: Request):
            """The account's shares: each one's workspace (root), what the account may do, how many are in it, its owner."""
            u = need_user(request)
            rows = db.q('select s.id, s.root, s.name, s.symbol, m.role, (select count(*) from share_members x where x.share_id = s.id) n, '
                        "(select count(*) from mail x where x.share_id = s.id and x.kind = 'invite' and x.answer is null) asked "
                        'from share_members m join shares s on s.id = m.share_id where m.user_id = ? and s.app = ? order by m.at', u['id'], name)
            def owner(sid):  # (whose it is: named in the sidebar's tooltip for one shared with this account)
                o = db.one("select u.* from share_members m join users u on u.id = m.user_id where m.share_id = ? and m.role = 'owner'", sid)
                return {'name': o['name'] or '', 'username': o['username']} if o else None
            # (its name and symbol as last changed: for the mailbox and tooltips, without its data)
            return {'shares': [{'id': r['id'], 'root': r['root'], 'name': r['name'] or '', 'symbol': r['symbol'] or '', 'role': r['role'], 'members': r['n'],
                                'invited': r['asked'], 'owner': owner(r['id'])} for r in rows]}

        @app.get(f'/api/{name}/shares/{{sid}}')
        def get_share(sid: str, request: Request):
            u, _ = need_share(request, sid, app=name)
            return share_info(sid, u['id'])

        @app.post(f'/api/{name}/shares/{{sid}}/invites')
        async def invite(sid: str, request: Request):
            """The owner asks someone (by username) to join, as a manager, an editor or a viewer: mailed to them."""
            u, _ = need_share(request, sid, ('owner',), app=name)
            return share_invite_of(u, name, sid, await body(request))

        @app.delete(f'/api/{name}/shares/{{sid}}/invites/{{mid}}')
        def cancel_invite(sid: str, mid: int, request: Request):
            """The owner takes an invite back, unanswered: gone from their mailbox too."""
            return do_cancel_invite(need_user(request), name, sid, mid)

        @app.put(f'/api/{name}/shares/{{sid}}/members/{{uid}}')
        async def set_role(sid: str, uid: int, request: Request):
            """The owner changes what someone may do; making them the owner hands it on (the owner a manager then). A
            manager changes what anyone but the owner may do (their own too, down to an editor or a viewer), never making
            anyone the owner."""
            u = need_user(request)
            return do_set_role(u, name, sid, uid, (await body(request)).get('role'))[0]

        @app.delete(f'/api/{name}/shares/{{sid}}/members/{{uid}}')
        def remove_member(sid: str, uid: int, request: Request):
            """The owner lets someone go (or anyone else leaves: themselves)."""
            return do_remove(need_user(request), name, sid, uid)

        @app.post(f'/api/{name}/shares/{{sid}}/end')
        def stop_sharing(sid: str, request: Request):
            """The owner stops sharing it with everyone: all let go (each told by mail), invites taken back; the owner's
            workspace stays as it is, theirs alone."""
            return do_end(need_user(request), name, sid)

        @app.get(f'/api/{name}/mail')
        def mailbox(request: Request):
            """The account's mail, newest first (`asking`, for the badge: mail not read yet, and invites not answered yet)."""
            u = need_user(request)
            db.run('delete from mail where deleted is not null and deleted < ?', time.time() - MAIL_KEEP_DAYS * 86400)
            rows = db.q('select * from mail where to_id = ? and app = ? and deleted is null order by at desc, id desc limit 500', u['id'], name)
            senders = people(r['from_id'] for r in rows)
            return {'mail': [mail_item(r, senders) for r in rows], 'asking': sum(1 for r in rows if r['seen'] is None or (r['kind'] == 'invite' and r['answer'] is None))}

        @app.post(f'/api/{name}/mail/seen')
        async def saw_mail(request: Request):
            """Mail read: the Mailbox open with it in."""
            u = need_user(request)
            ids = await ids_of(request)
            n = 0
            with db.lock:
                for mid in ids:
                    if db.one('select 1 from mail where id = ? and to_id = ? and app = ? and seen is null', mid, u['id'], name):
                        db.run('update mail set seen = ? where id = ?', time.time(), mid)
                        n += 1
            if n:
                notify([u['id']], 'mail')
            return {'ok': True}

        @app.post(f'/api/{name}/mail/send')
        async def send_app_mail(request: Request):
            """The app's own mail to another account (by username): `body`, what it carries (any JSON but null: the app's), and a
            `note` from the sender. In their mailbox, told at once."""
            u = need_user(request)
            data = await body(request)
            return mail_from(u, name, data.get('to'), data.get('body'), data.get('note', ''))

        @app.post(f'/api/{name}/mail/{{mid}}/answer')
        async def answer(mid: int, request: Request):
            """An invite, accepted (in the share from now on, as asked) or declined: either way the answer's mailed back. The app's own
            mail: what was done with it, in the app's word (`answer`: 'added', say), kept to show; nothing is mailed back."""
            return do_answer(need_user(request), name, mid, await body(request))

        @app.post(f'/api/{name}/mail/delete')
        async def delete_mail(request: Request):
            """Mail put away (kept a while, to be undone: see /api/mail/restore); an invite only once answered."""
            u = need_user(request)
            ids = await ids_of(request)
            done = []
            with db.lock:
                for mid in ids:
                    r = db.one('select kind, answer from mail where id = ? and to_id = ? and app = ? and deleted is null', mid, u['id'], name)
                    if r and (r['kind'] != 'invite' or r['answer']):
                        db.run('update mail set deleted = ? where id = ?', time.time(), mid)
                        done.append(mid)
            if done:
                notify([u['id']], 'mail')
            return {'ids': done}

        @app.post(f'/api/{name}/mail/restore')
        async def restore_mail(request: Request):
            u = need_user(request)
            ids = await ids_of(request)
            done = []
            with db.lock:
                for mid in ids:
                    if db.one('select 1 from mail where id = ? and to_id = ? and app = ? and deleted is not null', mid, u['id'], name):
                        db.run('update mail set deleted = null where id = ?', mid)
                        done.append(mid)
            if done:
                notify([u['id']], 'mail')
            return {'ids': done}

    # (and the files app (drive=True): no synced data of its own, but a mailbox, for the files shared with the account (storage/store.py))
    for a in c.plugins.apps.values():
        if a.sync or getattr(a, 'drive', False):
            mount(a.name)
