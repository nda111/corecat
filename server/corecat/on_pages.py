"""Tools answered by a page (1.13.0): what only an app's page can do (pdfcat's WASM, fonts and OCR; tabcat opening tabs; bibcat's
citation styles) given to askcat as tools all the same. The server asks one of the account's open pages of that app, over the bus its
hub keeps, and the page answers (@corecat/client's servePageTools).

    app.page_tool('compress', 'Make the open PDF smaller.', params={...}, kind='change', step=True, label={'en': …, 'ko': …})

    core.on_page(user, app, what, body, seconds=20) -> dict      what: 'card' | 'run' | 'undo', or the app's own word
        the same, for an app's plugin (its @app.undo handing a page tool's step to a page: undo(user, changes, direction) ->
        core.on_page(user, 'pdfcat', 'undo', {'changes': changes, 'direction': direction}))

A page tool's card is the server's (card=, as any tool's) or else the page's ('card': {tool, args, lang} -> {text, view?, marks?});
running it, 'run': {tool, args, lang, answer} -> {text?, data?, undo?: {label, changes}}: `undo`, what it changed, kept as one step as
a server tool's would be (only for a tool said to make a step, of an app with @app.undo).

Which page: of the account's open pages of that app (a hub connected from that app's page), the one used last: its hub says so as
the page comes on the screen and as it asks askcat (bus {op: 'used'}), so a run's page tools go to the page it was asked from, not
to one opened later elsewhere (pdfcat's finding: a viewer window opened after the editor); none said so (an older hub), the newest
one. None open: ToolError
'no-page' saying to open the app; corecat never opens one. The request goes to that page only, numbered as the bus's messages are but
not kept (a page coming back is never sent it again), and must be answered within `seconds`, by the same account:

    POST /api/<app>/_pages/{id}     {result} | {error: {code, message}}     (404: no such request, or not this account's or app's)
    POST /api/<app>/_pages/{id}/working                                      (1.13.0) still at it: a page tool may take up to its
                                         limit (600 s at most) only while its page says so at least every QUIET seconds

A page's answer is checked as a tool's result is (tools.py): its words cut to size, a picture not taken."""
import asyncio
import json
import secrets
import threading
import time

from fastapi import HTTPException, Request

ANSWER_BYTES = 4 * 1024 * 1024   # (a page's answer, as JSON, at most)
QUIET = 30                       # (seconds a page may go without a word, at most, before it's taken as gone)
WHATS = ('card', 'run', 'undo')


class PageError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


def install(c):
    app = c.app
    waiting = {}      # (request id -> {uid, app, done: threading.Event, answer, conn})
    lock = threading.Lock()

    def newest_page(uid: int, name: str):
        """The account's open page of this app (its hub's connection) used last (else the newest), or None"""
        mine = [x for x in c.bus['conns'].get(uid, ()) if x.kind == 'page' and x.app == name]
        return max(mine, key=lambda x: (getattr(x, 'used', 0.0), x.at)) if mine else None

    def on_page(user, name: str, what: str, body: dict | None = None, seconds: float = 20) -> dict:
        """Ask one of the account's open pages of `name` (blocking: from a worker thread, as tools run). PageError: 'no-page',
        'timeout', or the page's own error"""
        if not isinstance(what, str) or not 0 < len(what) <= 40:
            raise ValueError('what: a short word')
        conn = newest_page(user['id'], name)
        # (called on the bus's own loop it would block what it waits on, and fail as if no page were open: said at once, tabcat's
        # finding)
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if conn is not None and running is conn.loop:
            raise RuntimeError('core.on_page: called on the event loop; call it from a worker thread (asyncio.to_thread, run_in_threadpool)')
        if conn is None:
            raise PageError('no-page', f'No page of {name} is open. Open {name} in a tab, then ask again.')
        rid = 'p' + secrets.token_hex(10)
        entry = {'uid': user['id'], 'app': name, 'done': threading.Event(), 'answer': None, 'heard': time.monotonic()}
        with lock:
            waiting[rid] = entry
        msg = {'from': 'core', 'to': name, 'type': 'page', 'id': rid, 'body': {'id': rid, 'what': what, **(body or {})}}
        try:
            # (on the connection's own loop, as the bus sends it everything else)
            fut = asyncio.run_coroutine_threadsafe(conn.send({'op': 'msg', 'seq': c.bus['last'].get(user['id'], 0), 'msg': msg}), conn.loop)
            fut.result(timeout=5)
        except Exception:
            with lock:
                waiting.pop(rid, None)
            raise PageError('no-page', f'The page of {name} could not be reached. Open {name} in a tab, then ask again.') from None
        t0 = time.monotonic()
        # (waited for until its limit, but no more than QUIET without a word from the page: `working` says it's still at it)
        got = False
        while not got:
            now = time.monotonic()
            left = min(t0 + seconds - now, entry['heard'] + QUIET - now)
            if left <= 0:
                break
            got = entry['done'].wait(min(left, 1.0))
        with lock:
            waiting.pop(rid, None)
        # (what was asked of which page, and how it went: never the arguments nor the answer)
        print(f"pages: {name} {what} {body.get('tool', '') if body else ''} asked of a page of account {user['id']} (connection {conn.id}): "
              f"{'answered' if got else 'no answer'}, {time.monotonic() - t0:.2f}s", flush=True)
        if not got:
            quiet = time.monotonic() - entry['heard'] >= QUIET
            raise PageError('timeout', f'The page of {name} said nothing for {QUIET} seconds.' if quiet and time.monotonic() - t0 < seconds
                            else f'The page of {name} did not answer in {seconds:g} seconds.')
        a = entry['answer']
        if isinstance(a, dict) and isinstance(a.get('error'), dict):
            e = a['error']
            raise PageError(str(e.get('code') or 'failed')[:40], str(e.get('message') or 'The page could not do it.')[:2000])
        out = a.get('result') if isinstance(a, dict) else None
        return out if isinstance(out, dict) else {}

    c.on_page = on_page
    c.PageError = PageError

    def mount(name):
        @app.post(f'/api/{name}/_pages/{{rid}}')
        async def page_answer(rid: str, request: Request):
            user = c.sync_user(request)
            raw = await request.body()
            if len(raw) > ANSWER_BYTES:
                raise HTTPException(413, f'an answer: {ANSWER_BYTES // (1024 * 1024)} MB at most')
            d = await c.body(request)
            with lock:
                e = waiting.get(str(rid)[:40])
                if e is None or e['uid'] != user['id'] or e['app'] != name or e['done'].is_set():
                    raise HTTPException(404, 'no such request (or answered, or gone)')
                e['answer'] = d
                e['done'].set()
            return {'ok': True}

        @app.post(f'/api/{name}/_pages/{{rid}}/working')
        async def page_working(rid: str, request: Request):
            user = c.sync_user(request)
            with lock:
                e = waiting.get(str(rid)[:40])
                if e is None or e['uid'] != user['id'] or e['app'] != name or e['done'].is_set():
                    raise HTTPException(404, 'no such request (or answered, or gone)')
                e['heard'] = time.monotonic()
            return {'ok': True}

    for name in c.plugins.apps:
        mount(name)
