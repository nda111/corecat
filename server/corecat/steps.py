"""One step (1.12.0): what an app's tool changed for the person, kept as one, to undo at once and redo. A plan of 38 changes the
person approved in one card is undone in one press (AskBox's Undo, the app's own Undo, or the model's <app>_undo), not 38.

    # bibcat_server/plugin.py
    @app.tool('organize', ..., kind='change', card=organize_card)
    def organize(call):
        with call.core.step(call, label={'en': 'Organize 38 references', 'ko': '참고문헌 38개 정리'}) as step:
            for ref in plan(call):
                step.undo({'kind': 'item', 'id': ref.id, 'before': ref.value, 'after': new})   # (first: then change it)
                change(ref, new)
            return Result(text='Moved 38 references.', undo=step)

    @app.undo
    def undo(user, changes, direction):     # direction: 'undo' | 'redo'
        ...  # puts each change's `before` back (redo: its `after`), leaving one changed since as it is
        return {'done': 36, 'skipped': [{'id': 'r12', 'why': 'changed since'}]}

What a change says is the app's own (a dict, JSON): corecat keeps them in order and gives them back, the last first for an undo and
in order for a redo. Only the app knows its values, so it checks "changed since" itself and says what it left. A change is recorded
before it's made: past what a step may hold (CHANGES_MOST changes, BYTES_MOST bytes), step.undo raises ToolError('too-big'), so the
plan stops there with all it did recorded. A step is saved as its `with` ends, failing or not (what was done can be undone); one with
no changes isn't saved.

    POST /api/<app>/_steps/{id}/undo        -> {done, skipped: [{id, why}], state}
    POST /api/<app>/_steps/{id}/redo        -> {done, skipped, state}
    GET  /api/<app>/_steps/{id}             -> {app, id, label, at, state}

A step's state: 'done', 'undone', or (1.13.0) 'partly': some of its changes undone and some not, as an undo or a redo that the app
did only in part leaves it. corecat keeps which changes are undone. An undo goes over those not undone, and a redo over those that are,
so either may be pressed again on a part-way step: the rest is tried, and what was done isn't done twice. A change the app left (in
`skipped`, by its `id`) stays where it was. An undo or redo that did nothing (done 0) leaves the state as it was, so it can be tried
again.

Only the account's own steps, of that app (404 else; 404 too once it's gone, after KEEP_DAYS). Each is done once: an undo of one undone
already is 409 'already-undone' (a redo of one done, 'already-done'; one under way, 'busy'), so two tabs, the box's Undo and the
model's tool may all fire and it's done once. The account's pages hear the bus event 'step' {app, id, label, at, state} as a step is
made, undone and redone (only that account's, and to that app's pages), for the app to put one entry on its own Undo.

An app that has @app.undo gets a tool, <app>_undo(step), kind 'change', and a tool's Result(undo=step) tells the model of it."""
import asyncio
import contextlib
import inspect
import json
import secrets
import threading
import time
import traceback

from fastapi import HTTPException, Request
from fastapi.concurrency import run_in_threadpool

KEEP_DAYS = 7
CHANGES_MOST = 5000            # (changes in one step, at most)
BYTES_MOST = 8 * 1024 * 1024   # (bytes of a step's changes, as JSON, at most)
LABEL_MOST = 200               # (characters of a label, in each language)
ACCOUNT_MOST = 500             # (steps an account keeps, at most: the oldest go first)
DIRECTIONS = ('undo', 'redo')
STATES = ('done', 'undone', 'partly')  # (and 'busy:<what it was>' while it's being undone or redone: put back as the server starts)


def label_of(label, fallback: str = '') -> dict:
    """A step's label as kept: {lang: words}, each cut to LABEL_MOST"""
    if isinstance(label, str):
        label = {'en': label}
    if not isinstance(label, dict):
        label = {}
    out = {k: v.strip()[:LABEL_MOST] for k, v in label.items() if isinstance(k, str) and k in ('en', 'ko') and isinstance(v, str) and v.strip()}
    return out or {'en': fallback[:LABEL_MOST] or 'Changes'}


class Step:
    """One step being made: step.undo(change) for each change, before it's made. `id` is its own from the start"""

    def __init__(self, steps, user, app: str, label: dict):
        self._steps, self.user, self.app, self.label = steps, user, app, label
        self.id = 's' + secrets.token_hex(10)
        self.changes, self.size, self.saved, self.at = [], 2, False, time.time()
        self.held = False  # (1.13.0: a batch's: saved as the batch ends, not as one call's `with` does)
        self.again, self.base = False, 0  # (1.13.0: saved before, gone on with by a later batch of the run (its changes up to base
        # then): saved over itself)

    def undo(self, change: dict):
        """What undoes one change (the app's own dict: what it was, what it's made, which thing). ToolError('too-big') past the most"""
        from .tools import ToolError
        if self.saved:
            raise RuntimeError('this step is saved already: record its changes inside its `with`')
        if not isinstance(change, dict):
            raise TypeError('a change is a dict')
        try:
            text = json.dumps(change, ensure_ascii=False, separators=(',', ':'))
        except (TypeError, ValueError):
            raise TypeError("a change is JSON") from None
        size = len(text.encode()) + 1
        if len(self.changes) >= CHANGES_MOST or self.size + size > BYTES_MOST:
            raise ToolError('too-big', f'More than one step holds ({CHANGES_MOST} changes, {BYTES_MOST // (1024 * 1024)} MB): '
                                       f'{len(self.changes)} were done. Do the rest in another call.')
        self.changes.append(json.loads(text))
        self.size += size

    def public(self, lang: str = 'en') -> dict:
        return {'app': self.app, 'id': self.id, 'label': self.label.get(lang) or self.label.get('en') or next(iter(self.label.values()), ''),
                'labels': self.label, 'at': self.at}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        if not self.held:
            self._steps._save(self)
        return False

    def __repr__(self):
        return f'<step {self.id} {self.app} {len(self.changes)} changes>'


class Steps:
    """The server's steps (core.steps; core.step(call, label) makes one)"""

    def __init__(self, db, plugins, notify):
        self.db, self.plugins, self.notify = db, plugins, notify
        self.lock = threading.Lock()
        # (one stopped midway by the server stopping: as it was, to be done again; the app's undo leaves what it did already as it is)
        db.run("update core_steps set state = substr(state, 6) where state like 'busy:%'")

    def open(self, call, label=None) -> Step:
        """A step for a tool's call (or anything with .user and .app: the account, and the app it's of)"""
        user, app = getattr(call, 'user', None), getattr(call, 'app', None)
        if not user or not isinstance(app, str):
            raise TypeError("a step is of a call: core.step(call, label)")
        # (a call of a batch (1.13.0, tools.Batch): the batch's one step of this app, for all its calls; the batch's label first)
        batch = getattr(call, 'batch', None)
        if batch is not None:
            return batch.step_for(lambda: Step(self, user, app, label_of(batch.label or label, app)), app)
        return Step(self, user, app, label_of(label, app))

    def _save(self, step: Step):
        if step.saved:
            return
        step.saved = True
        if not step.changes or getattr(self.plugins.apps.get(step.app), 'undo_fn', None) is None:
            return   # (nothing in it, or of an app with no @app.undo: nothing could undo it)
        uid = step.user['id']
        if step.again:
            step.again = False
            row = self.db.one('select state from core_steps where id = ? and user_id = ?', step.id, uid)
            if row and row['state'] == 'done':
                self.db.run('update core_steps set changes = ?, label = ? where id = ?', json.dumps(step.changes, ensure_ascii=False, separators=(',', ':')),
                            json.dumps(step.label, ensure_ascii=False), step.id)
                print(f'steps: {step.app} went on with {step.id} for account {uid}: {len(step.changes)} changes', flush=True)
                self._tell(uid, step.app, step.id, step.label, step.at, 'done')
                return
            step.id = 's' + secrets.token_hex(10)  # (undone (or gone) meanwhile: what's new a step of its own, only what's new)
            step.changes = step.changes[step.base:]
            if not step.changes:
                return
        with self.db.all_or_nothing():
            self.db.run('insert into core_steps (id, user_id, app, label, at, state, changes) values (?, ?, ?, ?, ?, ?, ?)',
                        step.id, uid, step.app, json.dumps(step.label, ensure_ascii=False), step.at, 'done',
                        json.dumps(step.changes, ensure_ascii=False, separators=(',', ':')))
            self.db.run('delete from core_steps where user_id = ? and id not in (select id from core_steps where user_id = ? '
                        'order by at desc limit ?)', uid, uid, ACCOUNT_MOST)
        print(f'steps: {step.app} saved {step.id} for account {uid}: {len(step.changes)} changes', flush=True)
        self._tell(uid, step.app, step.id, step.label, step.at, 'done')

    def _tell(self, uid, app, id, label, at, state):
        with contextlib.suppress(Exception):
            self.notify([uid], 'step', {'app': app, 'id': id, 'label': label, 'at': at, 'state': state})

    def _row(self, user, app: str, id: str):
        r = self.db.one('select id, app, label, at, state, moved, changes from core_steps where id = ? and user_id = ? and app = ? and at > ?',
                        str(id)[:40], user['id'], app, time.time() - KEEP_DAYS * 86400)
        if r is None:
            raise HTTPException(404, 'no such step (or it was more than a week ago)')
        return r

    def get(self, user, app: str, id: str) -> dict:
        r = self._row(user, app, id)
        return {'app': r['app'], 'id': r['id'], 'label': json.loads(r['label']), 'at': r['at'], 'state': r['state']}

    def apply(self, user, app: str, id: str, direction: str) -> dict:
        """Undo or redo one of the account's steps of this app, once (blocking: from a worker thread). HTTPException: 404 no such step
        (or no undo in the app), 409 already so ('already-undone', 'already-done') or under way ('busy')"""
        if direction not in DIRECTIONS:
            raise ValueError(f'direction: {" or ".join(DIRECTIONS)}')
        a = self.plugins.apps.get(app)
        fn = getattr(a, 'undo_fn', None) if a is not None and not self.plugins.is_off(app) else None
        if fn is None:
            raise HTTPException(404, f'{app} has no undo here')
        r = self._row(user, app, id)
        with self.lock:
            now = self.db.one('select state, undone from core_steps where id = ?', r['id'])
            was = now['state']
            if was.startswith('busy:'):
                raise HTTPException(409, 'busy')
            if (direction == 'undo' and was == 'undone') or (direction == 'redo' and was == 'done'):
                raise HTTPException(409, f'already-{was}')
            self.db.run('update core_steps set state = ? where id = ?', f'busy:{was}', r['id'])
        changes = json.loads(r['changes'])
        n = len(changes)
        # (which are undone now: none for 'done', all for 'undone', those kept for 'partly')
        undone = set(range(n)) if was == 'undone' else set() if was == 'done' else set(json.loads(now['undone'] or '[]'))
        moving = [i for i in range(n) if (i in undone) == (direction == 'redo')]
        if direction == 'undo':
            moving.reverse()
        try:
            given = [changes[i] for i in moving]
            out = asyncio.run(fn(user, given, direction)) if inspect.iscoroutinefunction(fn) else fn(user, given, direction)
            out = _outcome(out, len(given))
        except BaseException as e:
            self.db.run('update core_steps set state = ? where id = ?', was, r['id'])
            if isinstance(e, HTTPException):
                raise
            print(f'steps: {app} could not {direction} {r["id"]}:\n{traceback.format_exc()}', flush=True)
            raise HTTPException(500, f'{app} could not {direction} it') from None
        moved = _moved(moving, given, out)
        undone = undone | moved if direction == 'undo' else undone - moved
        state = 'done' if not undone else 'undone' if len(undone) == n else 'partly'
        self.db.run('update core_steps set state = ?, undone = ?, moved = ? where id = ?', state,
                    json.dumps(sorted(undone)) if state == 'partly' else None, time.time() if moved else r['moved'], r['id'])
        print(f'steps: {app} {direction} {r["id"]} for account {user["id"]}: {out["done"]} done, {len(out["skipped"])} left, {state}', flush=True)
        if moved:
            self._tell(user['id'], app, r['id'], json.loads(r['label']), r['at'], state)
        return {**out, 'state': state}

    def tidy(self):
        self.db.run('delete from core_steps where at < ?', time.time() - KEEP_DAYS * 86400)


def _moved(moving: list, given: list, out: dict) -> set:
    """Which of the changes given (by their place in the step) the app did: none when it says it did none; else all but those it
    left (in skipped, by the change's own `id`), or, if those can't all be found by id, as many as it says it did, in its order"""
    if out['done'] <= 0:
        return set()
    left = {s['id'] for s in out['skipped']}
    ids = [str(c.get('id', '')) if isinstance(c, dict) else '' for c in given]
    if left and sum(1 for i in ids if i in left) >= len(out['skipped']):
        return {moving[k] for k, i in enumerate(ids) if i not in left}
    return set(moving[:min(out['done'], len(moving))])


def _outcome(out, n: int) -> dict:
    """The app's handler's answer, as given on: {done, skipped: [{id, why}]} (None: all of them done)"""
    if out is None:
        return {'done': n, 'skipped': []}
    if not isinstance(out, dict):
        raise TypeError('an undo gives {done, skipped}')
    done = out.get('done', n)
    skipped = out.get('skipped') or []
    if not isinstance(done, int) or isinstance(done, bool) or not isinstance(skipped, list):
        raise TypeError('an undo gives {done: int, skipped: [{id, why}]}')
    return {'done': max(0, done), 'skipped': [{'id': str(s.get('id', ''))[:100], 'why': str(s.get('why', ''))[:200]}
                                              for s in skipped[:CHANGES_MOST] if isinstance(s, dict)]}


def install(c):
    app = c.app
    steps = c.steps

    def mount(name):
        base = f'/api/{name}/_steps/{{id}}'

        @app.get(base)
        def step_get(request: Request, id: str):
            return steps.get(c.sync_user(request), name, id)

        @app.post(base + '/undo')
        async def step_undo(request: Request, id: str):
            user = c.sync_user(request)
            return await run_in_threadpool(steps.apply, user, name, id, 'undo')

        @app.post(base + '/redo')
        async def step_redo(request: Request, id: str):
            user = c.sync_user(request)
            return await run_in_threadpool(steps.apply, user, name, id, 'redo')

    for name, a in c.plugins.apps.items():
        if getattr(a, 'undo_fn', None) is not None:
            mount(name)
