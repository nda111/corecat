"""Apps' tools (1.10.0): what an app's plugin lets a model do for the person, declared with `@app.tool`, kept here, and called in
the server by another app (askcat) for an account. There is no HTTP route of corecat's for them: askcat offers them to its models,
and to outside clients through its own API.

    # bibcat_server/plugin.py
    @app.tool('find', 'Find references in the library by words of their title, authors, year or venue.',
              params={'words': {'type': 'string', 'description': 'A few words to look for'},
                      'collection': {'type': 'string', 'description': "A collection's name, to look only there"}},
              optional=('collection',), kind='read', touches={'en': 'your bibcat library', 'ko': 'bibcat 서재'})
    def find(call):                      # -> str | dict | list | Result
        call.user, call.args, call.lang, call.by, call.who, call.store, call.db, call.core
        call.core.server_url()           # the server's own address (public_url, else its tailnet one, else ''), for whole links

    # askcat
    for spec in core.tools.list(user, apps=['bibcat']): ...       spec.full ('bibcat_find'), spec.schema, spec.hints, spec.public(lang)
    core.tools.card(user, 'bibcat', 'add', args, 'ko')             what the approval card shows: exactly what will run
    with core.tools.call(user, 'bibcat', 'find', args, by='askcat', lang='ko') as result:
        result.text, result.data, result.files; result.open(result.files[0]).read()

A tool runs as the account, and as its own app: in the storage it is `Who(user, <its app>)`, exactly as that app's own page would be,
so it sees nothing the person couldn't see in that app. Whether it runs, asks first or isn't done is the caller's to say (askcat's
modes): corecat keeps only what each tool says it is (`kind`). An admin's tool (`admin=True`) is listed and called only for an admin.

corecat checks the arguments against the tool's schema (flat: string, integer, number, boolean, a string's enum, an array of strings),
holds its time limit (20 s; at most 120), lets an account have at most 4 calls at once (a handler past its limit still counts until it
ends: its thread can't be stopped), cuts long results (24,000 characters), and turns any failure into a ToolError the model can read.
The arguments are never written to the log: the account, the tool, who called, how long and how big the result was.

Files in a result (`File(node)`) are read through the result itself, for as long as it's held (`with`), as the tool's app may read
them: no lasting grant is made. A file locked with the person's vault is never offered.

One step (1.12.0, steps.py): `with call.core.step(call, label) as step:` and step.undo(change) for each change, then
`Result(..., undo=step)`: the model is told the step's id and <app>_undo, the caller is given it (public()['undo']) for its Undo.

Agent Skills (1.12.0, skills.py): core.tools.skills(user) and core.tools.skill_file(user, app, name, path).

Pictures in a result (`Picture(bytes, 'image/png', 'Page 3')`, 1.10.0) are made by the tool for this call only, such as a page
rendered: PNG, JPEG or WebP (checked by their first bytes), 4 MB each and 4 a result at most, never written to the storage. The
caller hands them to the model as image input (`picture.base64()`); `public()` gives only their type, label and size.

A card with a view (1.12.0, views.py): `card=` may return `views.Card(text, view)`, a small form the person works with before it's
done (rows to untick, a choice, fields). `core.tools.card_view(...)` gives {text, view, marks}; the caller shows it, keeps the view itself
(never taking one back from the page), and calls with `view=` and the person's `answer=`: corecat checks the answer against that
view and hands it to the handler as `call.answer` (views.Answer; None when no view was shown). **An answer only narrows:** the
handler makes its plan again from the arguments and uses the answer as a filter; it never adds a step. Ticking nothing is a no:
the call is refused ('declined') and the handler isn't run."""
import asyncio
import base64
import concurrent.futures
import contextvars
import inspect
import json
import re
import threading
import time
import traceback

from fastapi import HTTPException

from . import strict_json
from .storage.store import StoreError, Who

KINDS = ('read', 'light', 'change', 'lasting')  # (light, 1.13.0: a small change, added to or easily put back, in what the person has open)
NAME = re.compile(r'^[a-z][a-z0-9_]{1,30}$')
TYPES = ('string', 'integer', 'number', 'boolean', 'array')
LIMIT, LIMIT_MOST = 20, 120   # (seconds a call may take: by default, at most)
PAGE_LIMIT_MOST = 600          # (a page tool's, at most (1.13.0): OCR or compressing a long PDF; its page says it's still at it)
AT_ONCE = 4                   # (an account's calls running at once, at most)
MOST = 24_000                 # (characters of a result's text or JSON, at most)
READ_MOST = 64 * 1024 * 1024  # (bytes of one file read through a result, at most: by default)
PICTURE_MOST = 4 * 1024 * 1024  # (bytes of one picture in a result, at most)
PICTURES_MOST = 4             # (pictures in one result, at most)
PICTURE_TYPES = ('image/png', 'image/jpeg', 'image/webp')
LABEL_MOST = 200              # (characters of a picture's label, at most)
CODES = ('not-found', 'locked', 'not-allowed', 'bad-args', 'too-big', 'failed', 'timeout', 'busy', 'no-tool', 'bad-answer', 'declined',
         'no-page', 'no-room', 'no-storage')


# (the call a tool's handler runs in, for corecat's own parts it calls to know: mail it sends is marked with who called it. Set in the
# handler's thread, and in its event loop for an async one; not in threads the handler starts itself)
_current: contextvars.ContextVar = contextvars.ContextVar('corecat_tool_call', default=None)


def current_call():
    """The Call of the tool running here, or None (a page's request, a hook, a thread of the tool's own)"""
    return _current.get()


class ToolError(Exception):
    """A tool that didn't do it: a code (CODES) and a short message written for the model ("No reference has that id. Use
    bibcat_find first.")."""

    def __init__(self, code: str, message: str = ''):
        if code not in CODES:
            code = 'failed'
        super().__init__(message or code)
        self.code, self.message = code, message or code

    def __repr__(self):
        return f'ToolError({self.code!r}, {self.message!r})'


class File:
    """A storage node in a tool's result, for the caller to read (Result.open): `pages`, the pages meant (a PDF's, from 1)."""
    __slots__ = ('node', 'pages', 'name', 'type', 'size')

    def __init__(self, node: str, pages=None, name: str = '', type: str = '', size: int = 0):
        self.node, self.pages, self.name, self.type, self.size = str(node), list(pages) if pages else None, name, type, size

    def public(self) -> dict:
        return {'node': self.node, 'name': self.name, 'type': self.type, 'size': self.size, **({'pages': self.pages} if self.pages else {})}


def _picture_type(data: bytes) -> str:
    """The type its first bytes say, or ''"""
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return 'image/png'
    if data[:3] == b'\xff\xd8\xff':
        return 'image/jpeg'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return 'image/webp'
    return ''


class Picture:
    """A picture a tool made for this call (a page rendered, a figure cut out): `data` (bytes), `type` (PICTURE_TYPES), `label`
    (a few words for the model and the person: "Page 3 of Paper.pdf"). Checked when the result is: its bytes are of its type."""
    __slots__ = ('data', 'type', 'label')

    def __init__(self, data: bytes, type: str = 'image/png', label: str = ''):
        self.data, self.type, self.label = data, type, label

    @property
    def size(self) -> int:
        return len(self.data)

    def base64(self) -> str:
        return base64.b64encode(self.data).decode('ascii')

    def public(self) -> dict:
        return {'type': self.type, 'label': self.label, 'size': self.size}

    def _check(self):
        if isinstance(self.data, (bytearray, memoryview)):
            self.data = bytes(self.data)
        if not isinstance(self.data, bytes):
            raise TypeError("a picture's data is bytes")
        if self.type not in PICTURE_TYPES:
            raise TypeError(f'a picture is one of {", ".join(PICTURE_TYPES)}, not {self.type!r}')
        if not isinstance(self.label, str):
            raise TypeError("a picture's label is a str")
        self.label = ' '.join(self.label.split())[:LABEL_MOST]
        if len(self.data) > PICTURE_MOST:
            raise ToolError('too-big', f'The picture is {len(self.data)} bytes, more than {PICTURE_MOST} (4 MB): ask for a smaller '
                                       'part, or a lower resolution.')
        if _picture_type(self.data) != self.type:
            raise TypeError(f"a picture's bytes are not {self.type}")


class Lent:
    """Storage nodes lent for a while (one call's result, or one question's run), read as an app may read them; nothing kept after
    `close`. Each read checks again that the app may (a file moved away, or shared no more, meanwhile: not found)."""

    def __init__(self, store, who: Who):
        self._store, self._who, self._open = store, who, True

    def info(self, node: str) -> dict:
        """The node as the app sees it (name, type, size), or ToolError: not there, not a file, locked"""
        o, n = self._object(node)
        return {'node': n['id'], 'name': _name(n), 'type': o['type'] or '', 'size': o['size']}

    def open(self, f, most: int = READ_MOST):
        """A file's bytes, as an iterator of pieces with .read() for them all: `f` a File or a node id"""
        o, n = self._object(f.node if isinstance(f, File) else str(f))
        if o['size'] > most:
            raise ToolError('too-big', f'The file is {o["size"]} bytes, more than {most} can be read at once.')
        return _Reader(self, self._store.read(o), _name(n), o['type'] or '', o['size'])

    def _object(self, node: str):
        if not self._open:
            raise ToolError('not-allowed', 'That was lent for one call only, now ended.')
        store = self._store
        if store is None:
            raise ToolError('not-found', 'There is no storage on this server.')
        try:
            o = store.object_of(self._who, node)
            n = store.node(node)
        except StoreError as e:
            raise _from_status(e.status, e.detail) from None
        if o['locked']:
            raise ToolError('locked', "It is locked with the person's vault: only they can open it, in the app.")
        return o, n

    def close(self):
        self._open = False

    @property
    def open_now(self) -> bool:
        return self._open


def _name(n) -> str:
    return '' if n['name_locked'] else n['name']  # (a name sealed with the vault: none to give)


class _Reader:
    def __init__(self, lent, pieces, name, type, size):
        self._lent, self._pieces, self.name, self.type, self.size = lent, pieces, name, type, size

    def __iter__(self):
        for p in self._pieces:
            if not self._lent.open_now:
                raise ToolError('not-allowed', 'That was lent for one call only, now ended.')
            yield p

    def read(self) -> bytes:
        return b''.join(self)


class Result:
    """What a tool gave: `text` (a str), or `data` (JSON: a dict or a list), `files` (File) and `pictures` (Picture). Held with
    `with` (or closed), the files are read through it (open) until then; the pictures are its own."""

    def __init__(self, text: str | None = None, data=None, files=(), pictures=(), undo=None):
        self.text, self.data, self.files, self.pictures = text, data, list(files), list(pictures)
        self.undo = undo     # (steps.Step: what it changed, as one step to undo at once (1.12.0); left out if it holds none)
        self.cut = False     # (cut at MOST characters)
        self.lent = None     # (the files' reader, given by the call)

    def open(self, f, most: int = READ_MOST):
        if self.lent is None or not any(x.node == (f.node if isinstance(f, File) else str(f)) for x in self.files):
            raise ToolError('not-allowed', 'Not a file of this result.')
        return self.lent.open(f, most)

    def close(self):
        if self.lent is not None:
            self.lent.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def for_model(self) -> str:
        """The text the model reads: the text, or the JSON (files and pictures, if any, are given by the caller its own way)"""
        out = self.text if self.text is not None else '' if self.data is None else json.dumps(self.data, ensure_ascii=False, separators=(',', ':'))
        if self.undo is not None:
            out += f'\n[Done as one step, {self.undo.id}: to undo all of it at once, {self.undo.app}_undo(step="{self.undo.id}").]'
        return out

    def public(self) -> dict:
        return {k: v for k, v in (('text', self.text), ('data', self.data), ('files', [f.public() for f in self.files] or None),
                                  ('pictures', [p.public() for p in self.pictures] or None),
                                  ('undo', self.undo.public() if self.undo is not None else None),
                                  ('cut', self.cut or None)) if v is not None}


class Batch:
    """(1.13.0) Tool calls made as one: each app's steps in them joined into one (steps.py), saved as its `with` ends"""

    def __init__(self, user, label=None, then=None):
        self.user, self.label, self.closed = user, label, False
        self._steps, self._lock = {}, threading.Lock()
        self._then = then  # (a batch before it in the same run (the light changes done at once): its saved steps gone on with)

    def step_for(self, make, app: str):
        """The batch's step of this app, made (by `make()`) the first time; with `then`, that batch's step of the app, gone on with"""
        with self._lock:
            if app not in self._steps:
                before = self._then._steps.get(app) if self._then is not None else None
                if before is not None and before.saved and before.changes:
                    before.saved, before.again, before.base = False, True, len(before.changes)   # (saved again as it ends: its changes and these, one step)
                    st = before
                else:
                    st = make()
                st.held = True  # (its own `with` ending doesn't save it: the batch's does)
                self._steps[app] = st
            return self._steps[app]

    def steps(self, lang: str = 'en') -> list:
        return [st.public(lang) for st in self._steps.values() if st.changes]

    def __enter__(self):
        return self

    def __exit__(self, *_):
        with self._lock:
            self.closed = True
            for st in self._steps.values():
                st.held = False
                st._steps._save(st)
        return False


class Call:
    """What a tool's handler is given"""
    __slots__ = ('user', 'args', 'lang', 'by', 'app', 'who', 'store', 'db', 'core', 'answer', 'batch')

    def __init__(self, user, args, lang, by, app, who, core, answer=None, batch=None):
        self.user, self.args, self.lang, self.by, self.app, self.who = user, args, lang, by, app, who
        self.batch = batch  # (1.13.0: the Batch it's one of: its step is the batch's, of its app, one for all of them)
        self.answer = answer  # (views.Answer: the person's answer to the card's view, only narrowing; None: no view shown)
        self.core, self.store, self.db = core, getattr(core, 'store', None), getattr(core, 'db', None)


LABEL_WORDS_MOST = 60  # (a tool's label for people, 1.13.0)


class Spec:
    """A tool as declared (App.tool)"""

    def __init__(self, app: str, name: str, what: str, fn, params=None, optional=(), kind: str = 'lasting', touches=None,
                 admin: bool = False, card=None, limit: float = LIMIT, page=None, step: bool = False, label=None, asks=None):
        if not NAME.match(name or ''):
            raise ValueError(f"not a usable tool name: {name!r} ([a-z][a-z0-9_], 2 to 31)")
        if not isinstance(what, str) or not what.strip() or '\n' in what.strip():
            raise ValueError(f'tool {name}: say what it does in one line')
        if kind not in KINDS:
            raise ValueError(f'tool {name}: kind is one of {", ".join(KINDS)}, not {kind!r}')
        page = bool(page)
        if page and fn is not None:
            raise ValueError(f'tool {name}: answered by a page, it has no handler here (app.page_tool)')
        if not page and not callable(fn):
            raise TypeError(f'tool {name}: its handler is a function')
        if step and kind == 'lasting':
            raise ValueError(f"tool {name}: what can't be undone (kind 'lasting') is never a step")
        if card is not None and not callable(card):
            raise TypeError(f'tool {name}: card is a function (user, args, lang) -> str | views.Card')
        most = PAGE_LIMIT_MOST if page else LIMIT_MOST
        if not isinstance(limit, (int, float)) or not 0 < limit <= most:
            raise ValueError(f'tool {name}: its limit is more than 0 and at most {most} seconds')
        params = dict(params or {})
        for k, p in params.items():
            _check_param(name, k, p)
        optional = tuple(optional)
        if not set(optional) <= set(params):
            raise ValueError(f'tool {name}: optional names what it has not: {sorted(set(optional) - set(params))}')
        touches = touches or {}
        if isinstance(touches, str):
            touches = {'en': touches}
        if not isinstance(touches, dict) or not all(isinstance(v, str) for v in touches.values()):
            raise ValueError(f'tool {name}: touches is {{lang: words}}')
        label = label or {}
        if isinstance(label, str):
            label = {'en': label}
        if not isinstance(label, dict) or not all(isinstance(k, str) and isinstance(v, str) and v.strip() and '\n' not in v.strip()
                                                  and len(v.strip()) <= LABEL_WORDS_MOST for k, v in label.items()):
            raise ValueError(f'tool {name}: label is {{lang: a few words}}, each one line of at most {LABEL_WORDS_MOST} characters')
        self.label = {k: v.strip() for k, v in label.items()}  # (what people are shown it as: 1.13.0)
        self.app, self.name, self.what, self.fn = app, name, what.strip(), fn
        self.params, self.optional, self.kind, self.touches = params, optional, kind, touches
        self.admin, self.card_of, self.limit = bool(admin), card, float(limit)
        self.step = bool(step)  # (made one step, to be undone at once: 1.12.0. Kept true by Tools only for an app with @app.undo)
        self.page = page  # (answered by one of the account's open pages of the app (1.13.0): see on_pages.py)
        self.is_async = inspect.iscoroutinefunction(fn)
        if asks is not None and (kind != 'light' or not callable(asks)):
            raise ValueError(f'tool {name}: asks is a light tool\'s, a function (user, args) -> bool')
        self.asks = asks  # (1.13.0: a light tool's, per call: True, asked about as a change)

    @property
    def full(self) -> str:
        """Its name as models are given it (no dots: OpenAI's names take none): <app>_<name>. Never split back: app names may hold -"""
        return f'{self.app}_{self.name}'

    @property
    def schema(self) -> dict:
        """Its arguments as JSON schema"""
        return {'type': 'object', 'properties': self.params, 'required': [k for k in self.params if k not in self.optional],
                'additionalProperties': False}

    @property
    def hints(self) -> dict:
        """MCP's tool annotations, from its kind: for outside clients to ask their person before a change"""
        return {'readOnlyHint': self.kind == 'read', 'destructiveHint': self.kind not in ('read', 'light'), 'openWorldHint': False}

    def public(self, lang: str = 'en') -> dict:
        return {'app': self.app, 'name': self.name, 'full': self.full, 'description': self.what, 'parameters': self.schema,
                'kind': self.kind, 'touches': _in(self.touches, lang), 'admin': self.admin, 'hints': self.hints, 'limit': self.limit,
                'step': self.step, 'label': _in(self.label, lang), 'page': self.page}

    def __repr__(self):
        return f'<tool {self.full} {self.kind}>'


def _page_error(core, e):
    """A page's PageError as a ToolError (its code if one of CODES)"""
    return ToolError(e.code if e.code in CODES else 'failed', e.message)


def _page_card(core, user, s, args, lang):
    """A page tool's card, from its page: views.Card, or None (its name and arguments shown)"""
    from . import views
    try:
        got = core.on_page(user, s.app, 'card', {'tool': s.name, 'args': args, 'lang': lang}, seconds=min(15, s.limit))
    except core.PageError as e:
        raise _page_error(core, e) from None
    text = got.get('text')
    if not isinstance(text, str) or not text.strip():
        return None
    try:
        return views.Card(text, got.get('view'), got.get('marks'))
    except views.ViewError as e:
        print(f'tools: {s.full}: its page gave a card that is not one: {e}', flush=True)
        return text


def _page_run(call, s):
    """A page tool run on one of the account's open pages of its app; what it changed (`undo`) kept as one step"""
    core = call.core
    body = {'tool': s.name, 'args': call.args, 'lang': call.lang, 'answer': call.answer.values if call.answer else None}
    try:
        got = core.on_page(call.user, s.app, 'run', body, seconds=max(1.0, s.limit - 0.5))
    except core.PageError as e:
        raise _page_error(core, e) from None
    step = None
    undo = got.get('undo')
    if s.step and isinstance(undo, dict) and isinstance(undo.get('changes'), list) and undo['changes']:
        with core.step(call, label=undo.get('label')) as st:
            for ch in undo['changes']:
                st.undo(ch)
        step = st
    text, data = got.get('text'), got.get('data')
    if text is not None and not isinstance(text, str):
        text = str(text)
    if data is not None and not isinstance(data, (dict, list)):
        data = None
    return Result(text=text if text is not None or data is not None else 'Done.', data=data, undo=step)


def _in(words: dict, lang: str) -> str:
    return words.get(lang) or words.get('en') or next(iter(words.values()), '')


def _check_param(tool, k, p):
    if not re.match(r'^[a-z][a-z0-9_]{0,30}$', k or ''):
        raise ValueError(f'tool {tool}: not a usable argument name: {k!r}')
    if not isinstance(p, dict) or p.get('type') not in TYPES:
        raise ValueError(f'tool {tool}: argument {k} is one of {", ".join(TYPES)} (flat)')
    if p['type'] == 'array' and (p.get('items') or {}).get('type') != 'string':
        raise ValueError(f'tool {tool}: argument {k}: an array is of strings ({{"items": {{"type": "string"}}}})')
    if 'enum' in p and (p['type'] != 'string' or not p['enum'] or not all(isinstance(v, str) for v in p['enum'])):
        raise ValueError(f'tool {tool}: argument {k}: an enum is of strings')
    if not isinstance(p.get('description', ''), str):
        raise ValueError(f'tool {tool}: argument {k}: its description is a string')


def check_args(spec: Spec, args) -> dict:
    """The arguments as the tool takes them (numbers given as text taken), or ToolError('bad-args') saying what's wrong"""
    if args is None:
        args = {}
    if isinstance(args, str):
        try:
            args = strict_json.loads(args or '{}')
        except ValueError:
            raise ToolError('bad-args', 'The arguments are not JSON.') from None
    if not isinstance(args, dict):
        raise ToolError('bad-args', 'The arguments are an object.')
    out = {}
    for k, v in args.items():
        p = spec.params.get(k)
        if p is None:
            raise ToolError('bad-args', f'No argument {k!r}. It takes: {", ".join(spec.params) or "none"}.')
        if v is None and k in spec.optional:
            continue
        out[k] = _value(k, p, v)
    missing = [k for k in spec.params if k not in spec.optional and k not in out]
    if missing:
        raise ToolError('bad-args', f'Missing: {", ".join(missing)}.')
    return out


def _value(k, p, v):
    t = p['type']
    bad = ToolError('bad-args', f'{k} is {"an" if t[0] in "aeiou" else "a"} {t}{" of strings" if t == "array" else ""}.')
    if t == 'string':
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            v = str(v)
        if not isinstance(v, str):
            raise bad
        if 'enum' in p and v not in p['enum']:
            raise ToolError('bad-args', f'{k} is one of: {", ".join(p["enum"])}.')
        return v
    if t == 'boolean':
        if isinstance(v, str) and v.lower() in ('true', 'false'):
            return v.lower() == 'true'
        if not isinstance(v, bool):
            raise bad
        return v
    if t in ('integer', 'number'):
        if isinstance(v, str):
            try:
                v = float(v.strip()) if t == 'number' or '.' in v else int(v.strip())
            except ValueError:
                raise bad from None
        if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or v in (float('inf'), float('-inf')):
            raise bad
        if t == 'integer':
            if v != int(v):
                raise bad
            v = int(v)
        return v
    # (an array of strings: a single string taken as one)
    if isinstance(v, str):
        v = [v]
    if not isinstance(v, list) or not all(isinstance(x, (str, int, float)) and not isinstance(x, bool) for x in v):
        raise bad
    return [str(x) for x in v]


def _from_status(status: int, detail: str = '') -> ToolError:
    code = {400: 'bad-args', 401: 'not-allowed', 403: 'not-allowed', 404: 'not-found', 413: 'too-big', 423: 'locked', 507: 'no-room',
            503: 'no-storage'}.get(status, 'failed')
    return ToolError(code, str(detail or code)[:300])


def _result(out, app: str = '', apps=None) -> Result:
    apps = apps or {}
    if isinstance(out, Result):
        r = out
    elif out is None:
        r = Result(text='')
    elif isinstance(out, str):
        r = Result(text=out)
    elif isinstance(out, (dict, list)):
        r = Result(data=out)
    elif isinstance(out, Picture):
        r = Result(pictures=[out])
    else:
        raise TypeError(f'a tool gives str, dict, list, Picture or Result, not {type(out).__name__}')
    if not all(isinstance(f, File) for f in r.files):
        raise TypeError('files in a result are File')
    if not all(isinstance(p, Picture) for p in r.pictures):
        raise TypeError('pictures in a result are Picture')
    if r.undo is not None:
        from .steps import Step
        if not isinstance(r.undo, Step):
            raise TypeError("a result's undo is the call's step (core.step)")
        if not r.undo.changes or not (r.undo.saved or r.undo.held) or r.undo.app != app or not getattr(apps.get(app), 'undo_fn', None):
            r.undo = None   # (nothing in it, not saved yet (given outside its with), or of an app with no undo: no step to tell of;
            # a batch's (held), saved as the batch ends: told)
    if len(r.pictures) > PICTURES_MOST:
        raise ToolError('too-big', f'{len(r.pictures)} pictures, more than {PICTURES_MOST} at once: ask for fewer.')
    for p in r.pictures:
        p._check()
    if r.text is not None and not isinstance(r.text, str):
        raise TypeError('a result\'s text is a str')
    if r.text is not None and len(r.text) > MOST:
        r.text, r.cut = r.text[:MOST] + f'\n[Cut at {MOST} characters: ask for less, with the tool\'s own arguments.]', True
    elif r.data is not None:
        try:
            as_json = json.dumps(r.data, ensure_ascii=False, separators=(',', ':'))
        except (TypeError, ValueError):
            raise TypeError('a result\'s data is JSON') from None
        if len(as_json) > MOST:
            r.text, r.data, r.cut = as_json[:MOST] + f'\n[Cut at {MOST} characters: ask for less, with the tool\'s own arguments.]', None, True
    return r


class Tools:
    """The registry: every running app's tools (Plugins keeps it; core.tools)"""

    def __init__(self, plugins):
        self.plugins = plugins
        self.pool = concurrent.futures.ThreadPoolExecutor(max_workers=32, thread_name_prefix='corecat-tool')
        self.running: dict[int, int] = {}   # (account -> its calls not ended yet, those past their limit too)
        self.lock = threading.Lock()
        from . import skills
        self.skill_sets = {name: skills.load(a) for name, a in plugins.apps.items() if getattr(a, 'skills', None) is not None}
        for a in plugins.apps.values():  # (a tool said to make a step, of an app that can't undo one: none made, so none said)
            for s in a.tools.values():
                s.step = s.step and getattr(a, 'undo_fn', None) is not None

    def skills(self, user) -> list:
        """The Agent Skills of the running apps this account may use (1.12.0; skills.py): [{app, name, description, body, files:
        [{path, size}], meta: {key: text}, shown: {title: {en, ko}, description: {en, ko}, needs, everywhere} (1.13.0)}]"""
        return [{'app': app, 'name': k, 'description': sk['description'], 'body': sk['body'],
                 'files': [{'path': p, 'size': len(t.encode())} for p, t in sk['files'].items()], 'meta': dict(sk['meta']),
                 'shown': {k: dict(v) if isinstance(v, dict) else v for k, v in sk['shown'].items()}}
                for app, got in sorted(self.skill_sets.items()) if self._app(app) is not None for k, sk in got.items()]

    def skill_file(self, user, app: str, name: str, path: str) -> str:
        """A file of one of those skills, its text (path as skills() gives it). ToolError('not-found') else"""
        sk = self.skill_sets.get(app, {}).get(name) if self._app(app) is not None else None
        if sk is None or path not in sk['files']:
            raise ToolError('not-found', f'No file {path!r} in a skill {app}:{name} here.')
        return sk['files'][path]

    def _app(self, app: str):
        a = self.plugins.apps.get(app)
        if a is None or self.plugins.is_off(app):
            return None
        return a

    def list(self, user, apps=None) -> list:
        """The tools this account may use: of the running apps (or those of `apps`), not turned off by the admin; an admin's only
        for an admin"""
        out = []
        for name, a in sorted(self.plugins.apps.items()):
            if (apps is not None and name not in apps) or self._app(name) is None:
                continue
            out += [s for s in a.tools.values() if not s.admin or user['admin']]
        return out

    def spec(self, user, app: str, name: str) -> Spec:
        a = self._app(app)
        s = a and a.tools.get(name)
        if not s or (s.admin and not user['admin']):
            raise ToolError('no-tool', f'There is no tool {app}_{name} here.')
        return s

    def card(self, user, app: str, name: str, args, lang: str = 'en') -> str:
        """What the approval card shows: exactly what will be done (the tool's own words, or its name and arguments)"""
        return self.card_view(user, app, name, args, lang)['text']

    def card_view(self, user, app: str, name: str, args, lang: str = 'en') -> dict:
        """The card in full (1.12.0): {text, view, marks} (view: None, or one checked as views.check: a tool's view that isn't is logged
        and left out, the text kept; marks (1.13.0): the ids of what it would change, for the page to mark, [] when none)"""
        from . import views
        s = self.spec(user, app, name)
        args = check_args(s, args)
        got = None
        if s.card_of:
            try:
                got = s.card_of(user, args, lang)
            except ToolError:
                raise
            except Exception:
                print(f'tools: {s.full} could not word its card:\n{traceback.format_exc()}')
        elif s.page:
            got = _page_card(self.plugins.core, user, s, args, lang)
        text, view, marks = (got.text, got.view, got.marks) if isinstance(got, views.Card) else (got, None, [])
        if view is not None:
            try:
                view = views.check(view)
            except views.ViewError as e:
                print(f'tools: {s.full} made a view that is not one: {e}', flush=True)
                view = None
        if not (isinstance(text, str) and text.strip()):
            # (no words of its own: its label in the asked language, if it has one (not its name, in English: the user's), then what
            # it's given)
            shown = ', '.join(f'{k}: {json.dumps(v, ensure_ascii=False)}' for k, v in args.items())
            named = _in(s.label, lang) if s.label else ''
            text = f'{named}: {shown}' if named and shown else named or f'{s.full}({shown})'
        return {'text': text.strip(), 'view': view, 'marks': list(marks), 'light': self._light(s, user, args)}

    def _light(self, s, user, args) -> bool:
        if s.kind != 'light':
            return False
        if s.asks is None:
            return True
        try:
            return not s.asks(user, args)
        except Exception:
            print(f'tools: {s.full} could not say whether it asks:\n{traceback.format_exc()}')
            return False  # (can't tell: asked about)

    def light(self, user, app: str, name: str, args) -> bool:
        """(1.13.0) Whether this call may be done at once from the person's own window (a light tool, and its asks() not saying no)"""
        s = self.spec(user, app, name)
        return self._light(s, user, check_args(s, args))

    def _start(self, user, app, name, args, by, lang, view=None, answer=None, batch=None):
        s = self.spec(user, app, name)
        args = check_args(s, args)
        said = None
        if view is not None or answer is not None:
            from . import views
            if view is None:
                raise ToolError('bad-answer', 'An answer, with no view it answers.')
            try:
                view = views.check(view)
                values = views.answer(view, answer)
            except views.ViewError as e:
                raise ToolError('bad-answer', str(e)) from None
            if views.says(view, values) == 'no':
                raise ToolError('declined', 'The person approved nothing of it: it was not done.')
            said = views.Answer(view, values)
        a = self.plugins.apps[app]
        who = Who(user, app, a.drive, a.picks)
        if batch is not None and (not isinstance(batch, Batch) or batch.user['id'] != user['id'] or batch.closed):
            raise TypeError("a call's batch is one of this account's, open (core.tools.batch)")
        call = Call(user, args, lang, by, app, who, self.plugins.core, said, batch)
        uid = user['id']
        with self.lock:
            if self.running.get(uid, 0) >= AT_ONCE:
                raise ToolError('busy', f'{AT_ONCE} tools are running for this account already: wait for one to end.')
            self.running[uid] = self.running.get(uid, 0) + 1

        def run():
            token = _current.set(call)
            try:
                if s.page:
                    return _page_run(call, s)
                return asyncio.run(s.fn(call)) if s.is_async else s.fn(call)
            finally:
                _current.reset(token)
                with self.lock:
                    n = self.running.get(uid, 1) - 1
                    if n > 0:
                        self.running[uid] = n
                    else:
                        self.running.pop(uid, None)
        try:
            fut = self.pool.submit(run)
        except RuntimeError:
            with self.lock:
                self.running[uid] = max(0, self.running.get(uid, 1) - 1)
            raise ToolError('failed', 'The server is stopping.') from None
        return s, who, fut

    def _end(self, s, who, by, began, get) -> Result:
        code, size, pictures = 'ok', 0, 0
        try:
            r = _result(get(), s.app, self.plugins.apps)
            for f in r.files:
                info = Lent(getattr(self.plugins.core, 'store', None), who).info(f.node)  # (there, a file, not locked: else ToolError)
                f.name, f.type, f.size = f.name or info['name'], f.type or info['type'], info['size']
            r.lent = Lent(getattr(self.plugins.core, 'store', None), who)
            size = len(r.for_model())
            pictures = sum(p.size for p in r.pictures)
            return r
        except ToolError as e:
            code = e.code
            raise
        except (concurrent.futures.TimeoutError, asyncio.TimeoutError, TimeoutError):
            code = 'timeout'
            raise ToolError('timeout', f'The tool took longer than {s.limit:g} seconds.') from None
        except StoreError as e:
            code = (err := _from_status(e.status, e.detail)).code
            raise err from None
        except HTTPException as e:
            code = (err := _from_status(e.status_code, e.detail)).code
            raise err from None
        except Exception:
            code = 'failed'
            print(f'tools: {s.full} failed:\n{traceback.format_exc()}')
            raise ToolError('failed', 'The tool failed.') from None
        finally:
            # (never the arguments, nor the result: who, which, by whom, how long, how big, how it went)
            print(f'tools: {s.full} for account {who.uid} by {by or "-"}: {code}, {time.monotonic() - began:.2f}s, {size} characters'
              + (f', pictures of {pictures} bytes' if pictures else ''), flush=True)

    def batch(self, user, label=None, then=None) -> 'Batch':
        """(1.13.0) Calls made as one (the changes a run gathered, approved in one card): `with core.tools.batch(user, label) as b:`
        then call(..., batch=b) for each; each app's changes in them are one step (label: the batch's, else the first call's), saved
        as the `with` ends; b.steps(lang): those steps, as a Result's undo is told. then=: an earlier batch of the same run (its light
        changes, done at once before a card for the rest): each app's step of it gone on with, so the run is still one step an app
        (one undone since: a new one)"""
        return Batch(user, label, then)

    def call(self, user, app: str, name: str, args=None, by: str = '', lang: str = 'en', view=None, answer=None, batch=None) -> Result:
        """A tool run for the account (blocking: from a worker thread). Result (hold it with `with` while its files are read), or
        ToolError. view, answer: the card's view as the caller kept it and the person's answer to it (call.answer; see the doc).
        batch: the Batch it's one of (1.13.0)"""
        began = time.monotonic()
        s, who, fut = self._start(user, app, name, args, by, lang, view, answer, batch)
        return self._end(s, who, by, began, lambda: fut.result(timeout=s.limit))

    async def acall(self, user, app: str, name: str, args=None, by: str = '', lang: str = 'en', view=None, answer=None, batch=None) -> Result:
        """As call, from the event loop"""
        began = time.monotonic()
        s, who, fut = self._start(user, app, name, args, by, lang, view, answer, batch)
        try:
            out = await asyncio.wait_for(asyncio.shield(asyncio.wrap_future(fut)), s.limit)
            get = lambda: out
        except BaseException as e:
            err = e
            def get():
                raise err
        return self._end(s, who, by, began, get)

    def lend(self, user, app: str) -> Lent:
        """Nodes lent as an app may read them, until closed (a question's files, for askcat to read: see routes/ask.py)"""
        a = self.plugins.apps.get(app)
        return Lent(getattr(self.plugins.core, 'store', None), Who(user, app, a.drive if a else False, a.picks if a else False))

    def stop(self):
        self.pool.shutdown(wait=False, cancel_futures=True)
