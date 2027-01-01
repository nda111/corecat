"""Views (1.12.0): a small declarative form a tool's approval card or a model's question shows, and the person's answer to it.
JSON only (no HTML, no script, no styles), drawn only by corecat's own components (@corecat/ui/ask: AskView), so neither a model nor a
plugin can put anything else on the page. Plain text for clients that can't draw it (as_text; parse_text reads a typed answer back).

    from corecat import views as V

    def organize_card(user, args, lang):          # a tool's card= may return str, or V.Card
        plan = make_plan(user, args)              # (the same plan the handler makes again from the arguments)
        return V.Card(text='Move 38 references into 6 collections: …',      # always: logs, the terminal, MCP, old pages
                      view=V.view(V.tree('plan', nodes, checks=True), summary='38 references into 6 collections'))

    @app.tool('organize', …, kind='change', card=organize_card)
    def organize(call):
        plan = make_plan(call.user, call.args)
        if call.answer:                           # None: no view was shown (MCP, the terminal): do it as the arguments say
            keep = call.answer.ticked('plan')     # the ids still ticked: only ids that were shown
            plan = [p for p in plan if p.id in keep]
        name = call.answer.value('name') if call.answer else None

**An answer only narrows.** The handler makes its plan again from the arguments and uses the answer as a filter (ticked ids are a
part of the plan's; a field typed and bounded); it never adds a step the arguments didn't ask for. The view an answer is checked
against never comes from the page: askcat keeps the card it made, server-side, and gives it back with the answer.

A view: {v: 1, summary?, blocks: [...]}. Blocks:
    {type: 'text', text}                                   Markdown (as @corecat/ui/markdown draws it)
    {type: 'table', columns: [{key, label, align?}], rows: [{key: value}], more?}
    {type: 'checks', id, label?, rows: [{id, text, detail?, aside?, on?, locked?}], more?}       -> [ids still ticked]
    {type: 'tree', id?, label?, checks?, nodes: [{id, name, change?, from?, open?, on?, children?}], more?}  -> [ids ticked]
    {type: 'choice', id, label, options: [{id, text, detail?}], many?, value?, required?}      -> id | [ids]
    {type: 'field', id, label, kind, value?, placeholder?, required?, most?, min?, max?, step?, options?}
                    kind: 'text' | 'long' | 'number' | 'date' | 'pick' | 'secret'              -> str | number | 'YYYY-MM-DD' | id | None
                    secret (1.13.0): a password the person types on the card, masked; never shown back (as_text, answer_text,
                    answer_json say only whether it was given), never logged; the handler (call.answer.value) alone has it. A
                    caller keeping a card's answer (askcat) keeps none of a secret field's
    A choice's option may have `picture` (1.13.0): a small picture of it, a data: URL (PNG, JPEG or WebP, 48 KB at most): pdfcat's
    kept signatures, shown as themselves
    {type: 'changes', id, label?, fields: [{key, label}], rows: [row], more?}     (1.13.0) many things × their fields, each change
                    shown as it was and as it would be, ticked one by one (a row's own tick, all of its fields):
                      {id, text, aside?, cells: {key: {was, now}}, on?: false | [keys]}   -> [keys still ticked]
                      {id, text, aside?, choice: {options: [{id, text}], value?}}         -> option id (merge, overwrite, keep…)
                                                                                 -> {row id: [keys] | option id}
Caps (CAPS; a question's: QUESTION_CAPS): past one, the builders here cut and say how many more (`more`, drawn as "and N more");
check() refuses a view past them. Rows past the cap can't be answered: they weren't shown.

A question (a model's ask_person): only text, choice, field and flat checks, small (question(), check(view, question=True)); its
answer runs nothing, and comes back to the model as answer_json (with answer_text)."""
import datetime
import json
import math
import re

from . import strict_json

VERSION = 1
BLOCK_ID = re.compile(r'^[a-z0-9_-]{1,40}$')
ITEM_ID = re.compile(r'^[A-Za-z0-9_.:@/+=-]{1,100}$')
CHANGES = ('added', 'moved', 'renamed', 'removed')
FIELD_KINDS = ('text', 'long', 'number', 'date', 'pick', 'secret')
PICTURE_URL = re.compile(r'^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$')
PICTURE_MOST = 48 * 1024   # (characters of an option's picture, as its data: URL)
ANSWERED = ('checks', 'tree', 'choice', 'field', 'changes')

CAPS = {'blocks': 12, 'bytes': 512 * 1024, 'summary': 200, 'label': 200, 'text': 4000, 'columns': 8, 'table_rows': 200, 'cell': 200,
        'check_rows': 500, 'row_text': 200, 'detail': 400, 'aside': 40, 'nodes': 1000, 'depth': 6, 'name': 200, 'from': 300,
        'options': 20, 'picks': 50, 'most': 2000, 'placeholder': 200,
        'change_rows': 500, 'fields': 12, 'was': 300, 'row_options': 6}
QUESTION_CAPS = {**CAPS, 'blocks': 6, 'bytes': 4 * 1024, 'text': 2000, 'check_rows': 30, 'options': 10, 'picks': 10}
QUESTION_TYPES = ('text', 'choice', 'field', 'checks')


class ViewError(ValueError):
    """A view, or an answer, that isn't as it must be: the words say what"""


class Card:
    """A tool's approval card with a view: `text` (always: what will be done, in words) and `view` (view(...)). The person's answer
    only narrows what the arguments ask (see this module's doc): the handler gets it as call.answer. `marks` (1.13.0): the ids of
    the app's things it would change, for the app's page to mark them where they are (the command window's preview), MARKS_MOST
    at most, each MARK_MOST characters: the app's own ids, which only its page reads."""
    __slots__ = ('text', 'view', 'marks')

    def __init__(self, text: str, view=None, marks=None):
        if not isinstance(text, str) or not text.strip():
            raise ViewError('a card says what will be done, in words (text)')
        if marks is not None and (not isinstance(marks, (list, tuple)) or len(marks) > MARKS_MOST
                                  or not all(isinstance(m, str) and 0 < len(m) <= MARK_MOST for m in marks)):
            raise ViewError(f'marks: the ids of what it would change, {MARKS_MOST} at most, each text of at most {MARK_MOST} characters')
        self.text, self.view, self.marks = text.strip(), view, list(dict.fromkeys(marks)) if marks else []


MARKS_MOST = 1000
MARK_MOST = 200


# ---------- building (cut to the caps, saying how many more) ----------
def _cut(s, most: int) -> str:
    s = '' if s is None else str(s)
    return s if len(s) <= most else s[:most - 1] + '…'


def _line(s, most: int) -> str:
    return _cut(' '.join(str(s or '').split()), most)


def _row(r):
    if isinstance(r, (tuple, list)):
        r = dict(zip(('id', 'text', 'detail'), r))
    return dict(r)


def view(*blocks, summary: str = '') -> dict:
    """A view of these blocks (12 at most: more is a mistake, raised)"""
    blocks = [b for b in blocks if b]
    if len(blocks) > CAPS['blocks']:
        raise ViewError(f"a view has {CAPS['blocks']} blocks at most")
    out = {'v': VERSION, 'blocks': blocks}
    if summary:
        out['summary'] = _line(summary, CAPS['summary'])
    return out


def text(t: str) -> dict:
    return {'type': 'text', 'text': _cut(t, CAPS['text'])}


def table(columns, rows, more: int = 0) -> dict:
    cols = [dict(c) if isinstance(c, dict) else {'key': str(c), 'label': str(c)} for c in columns][:CAPS['columns']]
    keys = [c['key'] for c in cols]
    rows = list(rows)
    shown = [{k: (_line(r.get(k), CAPS['cell']) if isinstance(r.get(k), str) else r.get(k)) for k in keys if k in r}
             for r in rows[:CAPS['table_rows']]]
    out = {'type': 'table', 'columns': [{**c, 'label': _line(c.get('label', c['key']), CAPS['label'])} for c in cols], 'rows': shown}
    if (n := more + max(0, len(rows) - CAPS['table_rows'])):
        out['more'] = n
    return out


def checks(id: str, rows, label: str = '', more: int = 0) -> dict:
    rows = [_row(r) for r in rows]
    shown = []
    for r in rows[:CAPS['check_rows']]:
        x = {'id': str(r['id']), 'text': _line(r.get('text', r['id']), CAPS['row_text'])}
        if r.get('detail'):
            x['detail'] = _cut(r['detail'], CAPS['detail'])
        if r.get('aside'):
            x['aside'] = _line(r['aside'], CAPS['aside'])
        if r.get('on') is False:
            x['on'] = False
        if r.get('locked'):
            x['locked'] = True
        shown.append(x)
    out = {'type': 'checks', 'id': id, 'rows': shown}
    if label:
        out['label'] = _line(label, CAPS['label'])
    if (n := more + max(0, len(rows) - CAPS['check_rows'])):
        out['more'] = n
    return out


def tree(id: str, nodes, checks: bool = False, label: str = '', more: int = 0) -> dict:
    """A tree, its nodes in order (depth first) up to the cap; what's past it, or deeper than 6, counted in `more`"""
    left = [CAPS['nodes']]
    cut = [0]

    def count(n):
        return 1 + sum(count(c) for c in n.get('children') or ())

    def walk(ns, depth):
        out = []
        for n in ns:
            if left[0] <= 0 or depth > CAPS['depth']:
                cut[0] += count(n)
                continue
            left[0] -= 1
            x = {'id': str(n['id']), 'name': _line(n.get('name', n['id']), CAPS['name'])}
            for k in ('change', 'open'):
                if n.get(k) is not None:
                    x[k] = n[k]
            if n.get('from'):
                x['from'] = _line(n['from'], CAPS['from'])
            if n.get('on') is False:
                x['on'] = False
            kids = walk(n.get('children') or (), depth + 1)
            if kids:
                x['children'] = kids
            out.append(x)
        return out
    out = {'type': 'tree', 'id': id, 'nodes': walk(nodes, 1)}
    if checks:
        out['checks'] = True
    if label:
        out['label'] = _line(label, CAPS['label'])
    if (n := more + cut[0]):
        out['more'] = n
    return out


def _in(words, lang: str) -> str:
    """A label given as {lang: words} (or words), in this language"""
    if isinstance(words, dict):
        return words.get(lang) or words.get('en') or next(iter(words.values()), '')
    return '' if words is None else str(words)


def changes(id: str, fields, rows, label: str = '', more: int = 0, lang: str = 'en') -> dict:
    """Many things × their fields (1.13.0): fields [{key, label}] (a label: words, or {en, ko}), rows [{id, title (or text), aside?,
    cells: {key: (was, now) | {was, now}}, on?}] or [{id, title, aside?, choice: {options: [(id, text)], value?}}], cut to the caps
    (rows past them in `more`; a field past them, left out)"""
    fs = [dict(f) if isinstance(f, dict) else {'key': str(f), 'label': str(f)} for f in fields][:CAPS['fields']]
    keys = [str(f['key']) for f in fs]
    rows = [dict(r) for r in rows]
    shown = []
    for r in rows[:CAPS['change_rows']]:
        x = {'id': str(r['id']), 'text': _line(r.get('title', r.get('text', r['id'])), CAPS['row_text'])}
        if r.get('aside'):
            x['aside'] = _line(r['aside'], CAPS['aside'])
        if r.get('choice') is not None:
            ch = r['choice']
            opts = [_row(o) for o in ch.get('options', ())][:CAPS['row_options']]
            x['choice'] = {'options': [{'id': str(o['id']), 'text': _line(_in(o.get('text', o['id']), lang), CAPS['row_text'])} for o in opts]}
            if ch.get('value') is not None:
                x['choice']['value'] = str(ch['value'])
        else:
            cells = {}
            for k, c in (r.get('cells') or {}).items():
                if str(k) not in keys:
                    continue
                was, now = (c.get('was'), c.get('now')) if isinstance(c, dict) else tuple(c)
                cells[str(k)] = {'was': _cut('' if was is None else was, CAPS['was']), 'now': _cut('' if now is None else now, CAPS['was'])}
            x['cells'] = cells
            on = r.get('on')
            if on is False:
                x['on'] = False
            elif isinstance(on, (list, tuple, set)):
                x['on'] = [k for k in cells if k in set(map(str, on))]
        shown.append(x)
    out = {'type': 'changes', 'id': id, 'fields': [{'key': str(f['key']), 'label': _line(_in(f.get('label', f['key']), lang), CAPS['label'])} for f in fs],
           'rows': shown}
    if label:
        out['label'] = _line(_in(label, lang), CAPS['label'])
    if (n := more + max(0, len(rows) - CAPS['change_rows'])):
        out['more'] = n
    return out


def choice(id: str, label: str, options, many: bool = False, value=None, required: bool = False) -> dict:
    opts = [_row(o) for o in options]
    if len(opts) > CAPS['options']:
        raise ViewError(f"a choice has {CAPS['options']} options at most")
    out = {'type': 'choice', 'id': id, 'label': _line(label, CAPS['label']),
           'options': [{'id': str(o['id']), 'text': _line(o.get('text', o['id']), CAPS['row_text']),
                        **({'detail': _cut(o['detail'], CAPS['detail'])} if o.get('detail') else {}),
                        **({'picture': o['picture']} if o.get('picture') else {})} for o in opts]}
    if many:
        out['many'] = True
    if value is not None:
        out['value'] = value
    if required:
        out['required'] = True
    return out


def field(id: str, label: str, kind: str = 'text', value=None, placeholder: str = '', required: bool = False, most: int = 0,
          min=None, max=None, step=None, options=None) -> dict:
    out = {'type': 'field', 'id': id, 'label': _line(label, CAPS['label']), 'kind': kind}
    for k, v in (('value', value), ('min', min), ('max', max), ('step', step)):
        if v is not None:
            out[k] = v
    if placeholder:
        out['placeholder'] = _line(placeholder, CAPS['placeholder'])
    if required:
        out['required'] = True
    if most:
        out['most'] = most
    if options is not None:
        out['options'] = [{'id': str(o['id']), 'text': _line(o.get('text', o['id']), CAPS['row_text'])} for o in map(_row, options)]
    return out


# ---------- checking a view ----------
def _str(v, most, what, need=True, line=False) -> str:
    if v is None and not need:
        return ''
    if not isinstance(v, str) or (need and not v.strip()):
        raise ViewError(f'{what}: text')
    if len(v) > most:
        raise ViewError(f'{what}: {most} characters at most')
    if line and '\n' in v:
        raise ViewError(f'{what}: one line')
    return v


def _int(v, what, low=0) -> int:
    if not isinstance(v, int) or isinstance(v, bool) or v < low:
        raise ViewError(f'{what}: a whole number, {low} or more')
    return v


def _num(v, what):
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v):
        raise ViewError(f'{what}: a number')
    return v


def _keys(d, allowed, what):
    if not isinstance(d, dict):
        raise ViewError(f'{what}: an object')
    extra = set(d) - set(allowed)
    if extra:
        raise ViewError(f'{what}: no {", ".join(sorted(extra))}')


def _date(v) -> bool:
    if not isinstance(v, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', v):
        return False
    try:
        datetime.date.fromisoformat(v)
        return True
    except ValueError:
        return False


def check(v, question: bool = False) -> dict:
    """The view, if it is as it must be (else ViewError saying what's wrong). question: a model's question's, smaller, no tree or table"""
    caps = QUESTION_CAPS if question else CAPS
    _keys(v, ('v', 'summary', 'blocks'), 'view')
    if v.get('v') != VERSION:
        raise ViewError(f'view: v is {VERSION}')
    _str(v.get('summary'), caps['summary'], 'summary', need=False, line=True)
    blocks = v.get('blocks')
    if not isinstance(blocks, list) or not blocks:
        raise ViewError('view: blocks, a list')
    if len(blocks) > caps['blocks']:
        raise ViewError(f"view: {caps['blocks']} blocks at most")
    ids = set()

    def own(i, what):
        if not isinstance(i, str) or not BLOCK_ID.match(i):
            raise ViewError(f'{what}: an id of a-z, 0-9, _ and -, 40 at most')
        if i in ids:
            raise ViewError(f'{what}: id {i!r} twice')
        ids.add(i)

    def item_ids(items, what):
        seen = set()
        for x in items:
            i = x.get('id')
            if not isinstance(i, str) or not ITEM_ID.match(i):
                raise ViewError(f'{what}: each an id (letters, digits, _.:@/+=-; 100 at most)')
            if i in seen:
                raise ViewError(f'{what}: id {i!r} twice')
            seen.add(i)

    for n, b in enumerate(blocks, 1):
        what = f'block {n}'
        t = b.get('type') if isinstance(b, dict) else None
        if t not in (QUESTION_TYPES if question else ('text', 'table', 'checks', 'tree', 'choice', 'field', 'changes')):
            raise ViewError(f'{what}: type is one of {", ".join(QUESTION_TYPES if question else ("text", "table", *ANSWERED))}')
        if 'more' in b:
            if question:
                raise ViewError(f'{what}: a question shows all it asks (no more)')
            _int(b['more'], f'{what} more')
        if t == 'text':
            _keys(b, ('type', 'text'), what)
            _str(b.get('text'), caps['text'], f'{what} text')
        elif t == 'table':
            _keys(b, ('type', 'columns', 'rows', 'more', 'label'), what)
            _str(b.get('label'), caps['label'], f'{what} label', need=False, line=True)
            cols = b.get('columns')
            if not isinstance(cols, list) or not cols or len(cols) > caps['columns']:
                raise ViewError(f"{what}: columns, 1 to {caps['columns']}")
            keys = set()
            for c in cols:
                _keys(c, ('key', 'label', 'align'), f'{what} column')
                _str(c.get('key'), 40, f'{what} column key', line=True)
                _str(c.get('label'), caps['label'], f'{what} column label', line=True)
                if c.get('align') not in (None, 'start', 'end'):
                    raise ViewError(f"{what} column align: 'start' or 'end'")
                keys.add(c['key'])
            rows = b.get('rows')
            if not isinstance(rows, list) or len(rows) > caps['table_rows']:
                raise ViewError(f"{what}: rows, {caps['table_rows']} at most")
            for r in rows:
                _keys(r, keys, f'{what} row')
                for k, x in r.items():
                    if x is not None and not isinstance(x, (str, int, float, bool)):
                        raise ViewError(f'{what} cell: text, a number, true/false or null')
                    if isinstance(x, str):
                        _str(x, caps['cell'], f'{what} cell', need=False)
        elif t == 'checks':
            _keys(b, ('type', 'id', 'label', 'rows', 'more'), what)
            own(b.get('id'), what)
            _str(b.get('label'), caps['label'], f'{what} label', need=False, line=True)
            rows = b.get('rows')
            if not isinstance(rows, list) or not rows or len(rows) > caps['check_rows']:
                raise ViewError(f"{what}: rows, 1 to {caps['check_rows']}")
            for r in rows:
                _keys(r, ('id', 'text', 'on') if question else ('id', 'text', 'detail', 'aside', 'on', 'locked'), f'{what} row')
                _str(r.get('text'), caps['row_text'], f'{what} row text', line=True)
                _str(r.get('detail'), caps['detail'], f'{what} row detail', need=False)
                _str(r.get('aside'), caps['aside'], f'{what} row aside', need=False, line=True)
                for k in ('on', 'locked'):
                    if k in r and not isinstance(r[k], bool):
                        raise ViewError(f'{what} row {k}: true or false')
            item_ids(rows, f'{what} rows')
        elif t == 'tree':
            _keys(b, ('type', 'id', 'label', 'checks', 'nodes', 'more'), what)
            if b.get('checks') not in (None, True, False):
                raise ViewError(f'{what} checks: true or false')
            if b.get('checks') or 'id' in b:
                own(b.get('id'), what)
            _str(b.get('label'), caps['label'], f'{what} label', need=False, line=True)
            count, flat = [0], []

            def walk(ns, depth):
                if not isinstance(ns, list):
                    raise ViewError(f'{what}: nodes, a list')
                if depth > caps['depth']:
                    raise ViewError(f"{what}: {caps['depth']} levels at most")
                for x in ns:
                    _keys(x, ('id', 'name', 'change', 'from', 'open', 'on', 'children'), f'{what} node')
                    count[0] += 1
                    if count[0] > caps['nodes']:
                        raise ViewError(f"{what}: {caps['nodes']} nodes at most")
                    _str(x.get('name'), caps['name'], f'{what} node name', line=True)
                    if x.get('change') not in (None, *CHANGES):
                        raise ViewError(f'{what} node change: one of {", ".join(CHANGES)}')
                    _str(x.get('from'), caps['from'], f'{what} node from', need=False, line=True)
                    for k in ('open', 'on'):
                        if k in x and not isinstance(x[k], bool):
                            raise ViewError(f'{what} node {k}: true or false')
                    flat.append(x)
                    if 'children' in x:
                        walk(x['children'], depth + 1)
            nodes = b.get('nodes')
            if not isinstance(nodes, list) or not nodes:
                raise ViewError(f'{what}: nodes, a list')
            walk(nodes, 1)
            item_ids(flat, f'{what} nodes')
        elif t == 'choice':
            _keys(b, ('type', 'id', 'label', 'options', 'many', 'value', 'required'), what)
            own(b.get('id'), what)
            _str(b.get('label'), caps['label'], f'{what} label', line=True)
            opts = b.get('options')
            # (one alone, 1.13.0: pdfcat's one kept signature, shown as itself to be picked)
            if not isinstance(opts, list) or not 1 <= len(opts) <= caps['options']:
                raise ViewError(f"{what}: options, 1 to {caps['options']}")
            for o in opts:
                _keys(o, ('id', 'text') if question else ('id', 'text', 'detail', 'picture'), f'{what} option')
                _str(o.get('text'), caps['row_text'], f'{what} option text', line=True)
                _str(o.get('detail'), caps['detail'], f'{what} option detail', need=False)
                if 'picture' in o and not (isinstance(o['picture'], str) and len(o['picture']) <= PICTURE_MOST and PICTURE_URL.match(o['picture'])):
                    raise ViewError(f'{what} option picture: a data: URL of a PNG, JPEG or WebP, {PICTURE_MOST // 1024} KB at most')
            item_ids(opts, f'{what} options')
            for k in ('many', 'required'):
                if k in b and not isinstance(b[k], bool):
                    raise ViewError(f'{what} {k}: true or false')
            if b.get('value') is not None:
                _choice_value(b, b['value'], what)
        elif t == 'field':
            _keys(b, ('type', 'id', 'label', 'kind', 'value', 'placeholder', 'required', 'most', 'min', 'max', 'step', 'options'), what)
            own(b.get('id'), what)
            _str(b.get('label'), caps['label'], f'{what} label', line=True)
            kind = b.get('kind')
            if kind not in FIELD_KINDS:
                raise ViewError(f'{what} kind: one of {", ".join(FIELD_KINDS)}')
            _str(b.get('placeholder'), caps['placeholder'], f'{what} placeholder', need=False, line=True)
            if 'required' in b and not isinstance(b['required'], bool):
                raise ViewError(f'{what} required: true or false')
            if 'most' in b and not 1 <= _int(b['most'], f'{what} most', 1) <= caps['most']:
                raise ViewError(f"{what} most: 1 to {caps['most']}")
            for k in ('min', 'max', 'step'):
                if k in b:
                    if kind != 'number':
                        raise ViewError(f'{what}: {k} only for a number')
                    _num(b[k], f'{what} {k}')
            if kind == 'number' and 'min' in b and 'max' in b and b['min'] > b['max']:
                raise ViewError(f'{what}: min above max')
            if kind == 'pick':
                opts = b.get('options')
                if not isinstance(opts, list) or not 1 <= len(opts) <= caps['picks']:
                    raise ViewError(f"{what}: options, 1 to {caps['picks']}")
                for o in opts:
                    _keys(o, ('id', 'text'), f'{what} option')
                    _str(o.get('text'), caps['row_text'], f'{what} option text', line=True)
                item_ids(opts, f'{what} options')
            elif 'options' in b:
                raise ViewError(f'{what}: options only for a pick')
            if b.get('value') is not None:
                _field_value(b, b['value'], what)
        elif t == 'changes':
            _keys(b, ('type', 'id', 'label', 'fields', 'rows', 'more'), what)
            own(b.get('id'), what)
            _str(b.get('label'), caps['label'], f'{what} label', need=False, line=True)
            fs = b.get('fields')
            if not isinstance(fs, list) or not fs or len(fs) > caps['fields']:
                raise ViewError(f"{what}: fields, 1 to {caps['fields']}")
            keys = []
            for f in fs:
                _keys(f, ('key', 'label'), f'{what} field')
                _str(f.get('key'), 40, f'{what} field key', line=True)
                _str(f.get('label'), caps['label'], f'{what} field label', line=True)
                if f['key'] in keys:
                    raise ViewError(f"{what}: field {f['key']!r} twice")
                keys.append(f['key'])
            rows = b.get('rows')
            if not isinstance(rows, list) or not rows or len(rows) > caps['change_rows']:
                raise ViewError(f"{what}: rows, 1 to {caps['change_rows']}")
            for r in rows:
                if not isinstance(r, dict):
                    raise ViewError(f'{what} row: an object')
                _str(r.get('text'), caps['row_text'], f'{what} row text', line=True)
                _str(r.get('aside'), caps['aside'], f'{what} row aside', need=False, line=True)
                if 'choice' in r:
                    _keys(r, ('id', 'text', 'aside', 'choice'), f'{what} row')
                    ch = r['choice']
                    _keys(ch, ('options', 'value'), f'{what} row choice')
                    opts = ch.get('options')
                    if not isinstance(opts, list) or not 2 <= len(opts) <= caps['row_options']:
                        raise ViewError(f"{what} row choice: options, 2 to {caps['row_options']}")
                    for o in opts:
                        _keys(o, ('id', 'text'), f'{what} row option')
                        _str(o.get('text'), caps['row_text'], f'{what} row option text', line=True)
                    item_ids(opts, f'{what} row options')
                    if ch.get('value') is not None and ch['value'] not in [o['id'] for o in opts]:
                        raise ViewError(f'{what} row choice value: one of its options')
                else:
                    _keys(r, ('id', 'text', 'aside', 'cells', 'on'), f'{what} row')
                    cells = r.get('cells')
                    if not isinstance(cells, dict) or not cells:
                        raise ViewError(f'{what} row cells: {{field key: {{was, now}}}}, one at least')
                    for k, c in cells.items():
                        if k not in keys:
                            raise ViewError(f'{what} row cells: no field {k!r}')
                        _keys(c, ('was', 'now'), f'{what} cell')
                        for side in ('was', 'now'):
                            _str(c.get(side, ''), caps['was'], f'{what} cell {side}', need=False)
                    on = r.get('on')
                    if on is not None and on is not False and not (isinstance(on, list) and all(isinstance(k, str) and k in cells for k in on)):
                        raise ViewError(f'{what} row on: false, or a list of its cells')
            item_ids(rows, f'{what} rows')
    size = len(json.dumps(v, ensure_ascii=False).encode())
    if size > caps['bytes']:
        raise ViewError(f"view: {caps['bytes'] // 1024} KB at most as JSON ({size // 1024} KB)")
    return v


# ---------- answers ----------
def _choice_value(b, x, what):
    ids = [o['id'] for o in b['options']]
    if b.get('many'):
        if not isinstance(x, list) or not all(isinstance(i, str) for i in x) or len(set(x)) != len(x):
            raise ViewError(f'{what}: a list of its options')
        if not set(x) <= set(ids):
            raise ViewError(f'{what}: only its own options')
        return [i for i in ids if i in x]
    if not isinstance(x, str) or x not in ids:
        raise ViewError(f'{what}: one of its options')
    return x


def _field_value(b, x, what):
    kind = b['kind']
    if x is None or x == '':
        return None
    if kind in ('text', 'long', 'secret'):
        if not isinstance(x, str):
            raise ViewError(f'{what}: text')
        if len(x) > b.get('most', CAPS['most']):
            raise ViewError(f"{what}: {b.get('most', CAPS['most'])} characters at most")
        if kind in ('text', 'secret') and '\n' in x:
            raise ViewError(f'{what}: one line')
        return x
    if kind == 'number':
        if isinstance(x, str):
            try:
                x = float(x) if any(c in x for c in '.eE') else int(x)
            except ValueError:
                raise ViewError(f'{what}: a number') from None
        _num(x, what)
        if 'min' in b and x < b['min'] or 'max' in b and x > b['max']:
            raise ViewError(f"{what}: from {b.get('min', '…')} to {b.get('max', '…')}")
        return x
    if kind == 'date':
        if not _date(x):
            raise ViewError(f'{what}: a date, YYYY-MM-DD')
        return x
    if not isinstance(x, str) or x not in [o['id'] for o in b['options']]:
        raise ViewError(f'{what}: one of its options')
    return x


def _nodes(nodes, parent=None):
    for n in nodes:
        yield n, parent
        yield from _nodes(n.get('children') or (), n)


def defaults(v) -> dict:
    """The answer as the view stands, untouched: every row and node ticked unless it says on: false; the choices' and fields' values"""
    out = {}
    for b in v['blocks']:
        t = b['type']
        if t == 'checks':
            out[b['id']] = [r['id'] for r in b['rows'] if r.get('on', True)]
        elif t == 'tree' and b.get('checks'):
            off = set()
            for n, p in _nodes(b['nodes']):
                if not n.get('on', True) or (p is not None and p['id'] in off):
                    off.add(n['id'])
            out[b['id']] = [n['id'] for n, _ in _nodes(b['nodes']) if n['id'] not in off]
        elif t == 'choice':
            out[b['id']] = b.get('value', [] if b.get('many') else None)
        elif t == 'field':
            out[b['id']] = b.get('value')
        elif t == 'changes':
            out[b['id']] = {r['id']: _row_default(r) for r in b['rows']}
    return out


def _row_default(r):
    """A changes row as it stands: its choice's value; else its cells ticked (all, unless it says on: false or which)"""
    if 'choice' in r:
        return r['choice'].get('value')
    on = r.get('on')
    return [] if on is False else [k for k in r['cells'] if k in on] if isinstance(on, list) else list(r['cells'])


def answer(v, raw) -> dict:
    """The person's answer, checked against the view shown (only its ids; the right types; what's needed given): {block id: value},
    what was left out as the view stood. ViewError when it isn't one. A tree's node ticked under one unticked is taken as unticked."""
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise ViewError('answer: an object, {id: value}')
    blocks = {b['id']: b for b in v['blocks'] if b['type'] in ANSWERED and 'id' in b and (b['type'] != 'tree' or b.get('checks'))}
    extra = set(raw) - set(blocks)
    if extra:
        raise ViewError(f'answer: no {", ".join(sorted(map(str, extra)))} in the view')
    out = defaults(v)
    for i, x in raw.items():
        b, what = blocks[i], f'answer {i}'
        t = b['type']
        if t in ('checks', 'tree'):
            if not isinstance(x, list) or not all(isinstance(k, str) for k in x):
                raise ViewError(f'{what}: a list of ids')
            items = b['rows'] if t == 'checks' else [n for n, _ in _nodes(b['nodes'])]
            shown = {r['id'] for r in items}
            if not set(x) <= shown:
                raise ViewError(f'{what}: only ids that were shown')
            if t == 'checks':
                for r in b['rows']:
                    if r.get('locked') and (r['id'] in x) != r.get('on', True):
                        raise ViewError(f"{what}: {r['id']} can't be changed")
                out[i] = [r['id'] for r in b['rows'] if r['id'] in x]
            else:
                keep, off = set(x), set()
                for n, p in _nodes(b['nodes']):
                    if n['id'] not in keep or (p is not None and p['id'] in off):
                        off.add(n['id'])
                out[i] = [n['id'] for n, _ in _nodes(b['nodes']) if n['id'] not in off]
        elif t == 'choice':
            out[i] = None if x is None and not b.get('many') else _choice_value(b, x, what)
        elif t == 'changes':
            if not isinstance(x, dict):
                raise ViewError(f'{what}: {{row id: [field keys] | option id}}')
            rows = {r['id']: r for r in b['rows']}
            if not set(x) <= set(rows):
                raise ViewError(f'{what}: only rows that were shown')
            got = dict(out[i])
            for rid, y in x.items():
                r = rows[rid]
                if 'choice' in r:
                    if y is not None and y not in [o['id'] for o in r['choice']['options']]:
                        raise ViewError(f'{what} {rid}: one of its options')
                    got[rid] = y
                else:
                    if not isinstance(y, list) or not all(isinstance(k, str) for k in y) or not set(y) <= set(r['cells']):
                        raise ViewError(f'{what} {rid}: a list of its fields')
                    got[rid] = [k for k in r['cells'] if k in y]
            out[i] = got
        else:
            out[i] = _field_value(b, x, what)
    for i, b in blocks.items():
        if b.get('required') and out.get(i) in (None, '', []):
            raise ViewError(f"answer {i}: needed ({b.get('label', i)})")
    return out


def batch(items, summary: str = '') -> dict:
    """(1.13.0) The changes a run gathered, as one card's view: items, in order, each {text, view?, group?} (a change's own card, as
    core.tools.card_view gives it, and the words to group it under). Those with rows of their own (a view with something to tick or
    choose) keep their blocks, under their words, ids made theirs (i<n>-<id>); the rest are one row each, ticked, in a list per
    group (the group's words and how many, an All tick over it). One view, checked; ViewError past the caps (too many blocks: show
    a card sooner). batch_split reads the person's answer back, per change."""
    blocks, groups = [], {}
    for n, it in enumerate(items):
        words = str(it.get('text') or '').strip() or '…'
        v = it.get('view')
        own = [b for b in (v or {}).get('blocks', []) if b.get('type') in ANSWERED and 'id' in b and (b['type'] != 'tree' or b.get('checks'))]
        if v and own and all(len(f'i{n}-{b["id"]}') <= 40 for b in v['blocks'] if 'id' in b):
            blocks.append(text(words))
            for b in v['blocks']:
                blocks.append({**b, 'id': f'i{n}-{b["id"]}'} if 'id' in b else dict(b))
            continue
        g = str(it.get('group') or '').strip() or words.split('\n')[0]
        if g not in groups:
            groups[g] = {'type': 'checks', 'id': f'g{len(groups)}', 'rows': []}
            blocks.append(groups[g])
        groups[g]['rows'].append({'id': f'i{n}', 'text': _line(words.split('\n')[0], CAPS['row_text'])})
    for g, b in groups.items():
        b['label'] = _line(f'{g} ({len(b["rows"])})' if len(b['rows']) > 1 else g, CAPS['label'])
    return check(view(*blocks, summary=summary))


STEP_KINDS = ('change', 'add', 'delete', 'lasting', 'outside')


def batch_steps(items, v) -> list:
    """(1.13.0) A batch view's steps, in order, for the card's timeline (card['steps']): [{label, kind, summary, blocks: [block ids]}].
    A group's list is one step (its words; its one row's text as the summary, if one); a change with rows of its own, one (its
    words as the summary). kind: the first of its changes' `kind` (change, add, delete, lasting (can't be undone), outside (sends
    something off the server)), 'change' if none said: the window colours its node by it"""
    kind_of = lambda n: (lambda k: k if k in STEP_KINDS else 'change')(items[n].get('kind') if n < len(items) else None)
    steps, blocks, i = [], v['blocks'], 0
    while i < len(blocks):
        b = blocks[i]
        m = re.match(r'^g(\d+)$', b.get('id', '')) if b['type'] == 'checks' else None
        if m:
            rows = b['rows']
            first = int(rows[0]['id'][1:]) if rows else 0
            label = b.get('label', '')
            steps.append({'label': re.sub(r' \(\d+\)$', '', label), 'kind': kind_of(first), 'summary': rows[0]['text'] if len(rows) == 1 else '',
                          'count': len(rows), 'blocks': [b['id']]})
            i += 1
            continue
        if b['type'] == 'text' and i + 1 < len(blocks) and (m := re.match(r'^i(\d+)-', blocks[i + 1].get('id', ''))):
            n, own = int(m.group(1)), []
            j = i + 1
            while j < len(blocks) and re.match(rf'^i{n}-', blocks[j].get('id', '')) or (j < len(blocks) and 'id' not in blocks[j] and blocks[j]['type'] != 'text'):
                if 'id' in blocks[j]:
                    own.append(blocks[j]['id'])
                j += 1
            it = items[n] if n < len(items) else {}
            steps.append({'label': str(it.get('group') or '').strip(), 'kind': kind_of(n), 'summary': _line(b['text'].split('\n')[0], CAPS['row_text']),
                          'count': 1, 'blocks': own})
            i = j
            continue
        i += 1
    return steps


def batch_split(items, v, values) -> list:
    """The person's answer to a batch's view (values: as answer() gives them), per change, in order: False, not approved (unticked,
    or nothing of its own ticked); None, approved, with no view of its own; or its own answer ({its block id: value}), to call it
    with (view=its view, answer=that)"""
    out = []
    for n, it in enumerate(items):
        mine = {k[len(f'i{n}-'):]: x for k, x in values.items() if k.startswith(f'i{n}-')}
        if mine:
            own = it['view']
            out.append(mine if says(own, answer(own, mine)) == 'once' else False)
            continue
        ticked = any(f'i{n}' in (x or []) for k, x in values.items() if re.match(r'^g\d+$', k))
        out.append(None if ticked else False)
    return out


def says(v, values) -> str:
    """'no' when the view has rows to tick and every such list was left empty (approving nothing); else 'once'"""
    lists = [b['id'] for b in v['blocks'] if b['type'] == 'checks' or (b['type'] == 'tree' and b.get('checks'))]
    for b in v['blocks']:  # (a changes block: nothing ticked in it, and no row to choose for, is approving none of it)
        if b['type'] == 'changes':
            if any('choice' in r for r in b['rows']):
                return 'once'
            lists.append(b['id'])
    empty = lambda x: not x or (isinstance(x, dict) and not any(x.values()))
    return 'no' if lists and all(empty(values.get(i)) for i in lists) else 'once'


class Answer:
    """call.answer: the person's answer to the view the card showed, checked"""
    __slots__ = ('view', 'values')

    def __init__(self, v, values):
        self.view, self.values = v, values

    def ticked(self, id: str) -> set:
        """The ids still ticked in a checks or tree block"""
        return set(self.values.get(id) or ())

    def value(self, id: str):
        """A choice's or a field's value (None: left empty)"""
        return self.values.get(id)

    def fields(self, id: str, row: str) -> set:
        """A changes block's row (1.13.0): the field keys still ticked"""
        x = (self.values.get(id) or {}).get(row)
        return set(x) if isinstance(x, list) else set()

    def chosen(self, id: str, row: str):
        """A changes block's row with a choice (1.13.0): the option chosen (None: none)"""
        x = (self.values.get(id) or {}).get(row)
        return x if isinstance(x, str) else None

    def __repr__(self):
        return f'Answer({self.values!r})'


# ---------- words ----------
W = {'en': {'more': 'and {n} more', 'empty': '(left empty)', 'kept': 'kept {k} of {n}', 'out': 'left out', 'type': (
    'Answer with the numbers to keep ("1,3", "2-5", "all" or "none"), and "label: value" for a field.'),
    'added': 'added', 'moved': 'moved from', 'renamed': 'renamed from', 'removed': 'removed', 'pick': 'pick one',
    'some': 'pick any', 'needed': 'needed', 'changes': 'changes'},
    'ko': {'more': '외 {n}개', 'empty': '(비워 둠)', 'kept': '{n}개 중 {k}개 유지', 'out': '뺀 것', 'type': (
        '남길 번호로 답하세요("1,3", "2-5", "all", "none"). 입력칸은 "이름: 값"으로 적으세요.'),
        'added': '추가', 'moved': '옮김, 원래', 'renamed': '이름 바꿈, 원래', 'removed': '삭제', 'pick': '하나 고르기',
        'some': '여럿 고르기', 'needed': '필수', 'changes': '바뀌는 곳'}}


def _cells(b):
    """A changes block's answerable items, in order: each cell ({id: 'row\\x1fkey'}), and each choice row's options
    ({id: 'row\\x1foption'})"""
    out = []
    for r in b['rows']:
        if 'choice' in r:
            out += [{'id': f"{r['id']}\x1f{o['id']}", 'row': r['id'], 'option': o['id']} for o in r['choice']['options']]
        else:
            out += [{'id': f"{r['id']}\x1f{k}", 'row': r['id'], 'key': k} for k in r['cells']]
    return out


def _numbered(v):
    """Each answerable item with its number, across the whole view (1, 2, …): [(n, block, item)]"""
    out, n = [], 0
    for b in v['blocks']:
        items = (b['rows'] if b['type'] == 'checks' else [x for x, _ in _nodes(b['nodes'])] if b['type'] == 'tree' and b.get('checks')
                 else b['options'] if b['type'] == 'choice' else _cells(b) if b['type'] == 'changes' else ())
        for x in items:
            n += 1
            out.append((n, b, x))
    return out


def as_text(v, lang: str = 'en') -> str:
    """The view in plain text: every row, node and option numbered across the view, so "1,3" answers it (parse_text)"""
    w = W.get(lang, W['en'])
    nums = {(id(b), x['id']): n for n, b, x in _numbered(v)}
    ticked = defaults(v)
    lines = [v['summary']] if v.get('summary') else []
    for b in v['blocks']:
        t = b['type']
        if lines:
            lines.append('')
        if b.get('label') and t != 'field':
            lines.append(b['label'] + (f" ({w['needed']})" if b.get('required') else ''))
        if t == 'text':
            lines.append(b['text'])
        elif t == 'table':
            cols = b['columns']
            lines.append(' | '.join(c['label'] for c in cols))
            lines += [' | '.join('' if r.get(c['key']) is None else str(r.get(c['key'])) for c in cols) for r in b['rows']]
        elif t == 'checks':
            on = set(ticked[b['id']])
            for r in b['rows']:
                lines.append(f"[{'x' if r['id'] in on else ' '}] {nums[(id(b), r['id'])]}. {r['text']}"
                             + (f" ({r['aside']})" if r.get('aside') else '') + (f" — {r['detail']}" if r.get('detail') else ''))
        elif t == 'tree':
            on = set(ticked.get(b.get('id'), ()))

            def walk(ns, depth):
                for x in ns:
                    mark = (f"[{'x' if x['id'] in on else ' '}] {nums[(id(b), x['id'])]}. " if b.get('checks') else '- ')
                    ch = x.get('change')
                    note = (f" ({w[ch]}{' ' + x['from'] if x.get('from') and ch in ('moved', 'renamed') else ''})" if ch else '')
                    lines.append('  ' * (depth - 1) + mark + x['name'] + note)
                    walk(x.get('children') or (), depth + 1)
            walk(b['nodes'], 1)
        elif t == 'choice':
            lines.append(f"({w['some'] if b.get('many') else w['pick']})")
            now = b.get('value')
            now = set(now) if isinstance(now, list) else {now}
            for o in b['options']:
                lines.append(f"{'*' if o['id'] in now else ' '} {nums[(id(b), o['id'])]}. {o['text']}"
                             + (f" — {o['detail']}" if o.get('detail') else ''))
        elif t == 'changes':
            label_of = {f['key']: f['label'] for f in b['fields']}
            now = ticked[b['id']]
            for r in b['rows']:
                lines.append(f"{r['text']}" + (f" ({r['aside']})" if r.get('aside') else ''))
                if 'choice' in r:
                    for o in r['choice']['options']:
                        lines.append(f"  {'*' if now.get(r['id']) == o['id'] else ' '} {nums[(id(b), r['id'] + chr(31) + o['id'])]}. {o['text']}")
                else:
                    for k, c in r['cells'].items():
                        lines.append(f"  [{'x' if k in now.get(r['id'], ()) else ' '}] {nums[(id(b), r['id'] + chr(31) + k)]}. "
                                     f"{label_of[k]}: {c['was'] or w['empty']} → {c['now'] or w['empty']}")
        elif t == 'field':
            shown = None if b['kind'] == 'secret' else b.get('value')
            lines.append(f"{b.get('label') or b['id']}{' (' + w['needed'] + ')' if b.get('required') else ''}: "
                         f"{'' if shown is None else shown}____" + (f" ({b['kind']})" if b['kind'] in ('number', 'date') else ''))
            if b['kind'] == 'pick':
                lines += [f"  - {o['text']}" for o in b['options']]
        if b.get('more'):
            lines.append(w['more'].format(n=b['more']))
    if _numbered(v) or any(b['type'] == 'field' for b in v['blocks']):
        lines += ['', w['type']]
    return '\n'.join(lines)


def parse_text(v, typed: str, lang: str = 'en') -> dict:
    """A typed answer to as_text, read back into the answer's shape (then checked as answer() does). Numbers ("1,3", "2-5") pick
    rows, nodes and options; a block none of whose numbers are named stays as it was; "all" ticks every row, "none" none; a line
    "label: value" (or "id: value") fills a field. ViewError with words saying what to type."""
    w = W.get(lang, W['en'])
    if not isinstance(typed, str):
        raise ViewError(w['type'])
    nums = _numbered(v)
    by_n = {n: (b, x) for n, b, x in nums}
    fields = {b['id']: b for b in v['blocks'] if b['type'] == 'field'}
    names = {**{b['label'].strip().lower(): i for i, b in fields.items()}, **{i.lower(): i for i in fields}}
    raw, picked, every = {}, set(), None
    for line in typed.splitlines():
        s = line.strip()
        if not s:
            continue
        if ':' in s and (k := s.split(':', 1)[0].strip().lower()) in names:
            raw[names[k]] = s.split(':', 1)[1].strip()
            continue
        for tok in re.split(r'[,\s]+', s):
            if not tok:
                continue
            low = tok.lower()
            if low in ('all', '전부', '모두', 'yes', 'ok'):
                every = True
            elif low in ('none', '없음'):
                every = False
            elif re.fullmatch(r'\d+', tok):
                picked.add(int(tok))
            elif re.fullmatch(r'\d+-\d+', tok):
                a, z = map(int, tok.split('-'))
                if z < a or z - a > 10_000:
                    raise ViewError(w['type'])
                picked |= set(range(a, z + 1))
            else:
                raise ViewError(w['type'])
    if not picked <= set(by_n):
        raise ViewError(w['type'] + f' (1–{len(nums)})')
    for b in v['blocks']:
        t = b['type']
        mine = [x['id'] for n, bb, x in nums if bb is b and n in picked]
        if t == 'checks' or (t == 'tree' and b.get('checks')):
            items = b['rows'] if t == 'checks' else [x for x, _ in _nodes(b['nodes'])]
            locked = [r['id'] for r in items if r.get('locked') and r.get('on', True)]
            if every is False:
                raw[b['id']] = locked
            elif mine:
                keep = set(mine) | set(locked)
                if t == 'tree':  # (a node named: what it's under too)
                    parents = {n['id']: p for n, p in _nodes(b['nodes'])}
                    for i in list(keep):
                        p = parents.get(i)
                        while p is not None:
                            keep.add(p['id'])
                            p = parents.get(p['id'])
                raw[b['id']] = [r['id'] for r in items if r['id'] in keep]
            elif every is True:
                raw[b['id']] = [r['id'] for r in items if not r.get('locked') or r.get('on', True)]
        elif t == 'choice' and mine:
            if not b.get('many') and len(mine) > 1:
                raise ViewError(w['pick'] + f": {b['label']}")
            raw[b['id']] = mine if b.get('many') else mine[0]
        elif t == 'changes':
            items = {x['id']: x for x in _cells(b)}
            got = {}
            for r in b['rows']:
                if 'choice' in r:
                    picks = [items[i]['option'] for i in mine if items[i]['row'] == r['id']]
                    if len(picks) > 1:
                        raise ViewError(w['pick'] + f": {r['text']}")
                    if picks:
                        got[r['id']] = picks[0]
                elif every is False:
                    got[r['id']] = []
                elif mine:
                    got[r['id']] = [items[i]['key'] for i in mine if items[i]['row'] == r['id']]
                elif every is True:
                    got[r['id']] = list(r['cells'])
            if got:
                raw[b['id']] = got
    for i, b in fields.items():
        if b['kind'] == 'pick' and isinstance(raw.get(i), str):
            by_text = {o['text'].strip().lower(): o['id'] for o in b['options']}
            raw[i] = by_text.get(raw[i].lower(), raw[i])
    return answer(v, raw)


def answer_json(v, values) -> dict:
    """The answer, small, for a model or a tool: {answer, empty: [ids left empty], kept: {list id: 'k/n'}}"""
    secret = {b['id'] for b in v['blocks'] if b['type'] == 'field' and b['kind'] == 'secret'}
    empty = [i for i, x in values.items() if x in (None, '', [])]
    values = {i: (('(given)' if x not in (None, '') else None) if i in secret else x) for i, x in values.items()}
    kept = {}
    for b in v['blocks']:
        if b['type'] == 'checks' or (b['type'] == 'tree' and b.get('checks')):
            n = len(b['rows']) if b['type'] == 'checks' else sum(1 for _ in _nodes(b['nodes']))
            kept[b['id']] = f"{len(values.get(b['id']) or ())}/{n}"
        elif b['type'] == 'changes':
            x = values.get(b['id']) or {}
            cells = [r for r in b['rows'] if 'choice' not in r]
            kept[b['id']] = f"{sum(len(x.get(r['id']) or ()) for r in cells)}/{sum(len(r['cells']) for r in cells)}"
    return {'answer': values, 'empty': empty, 'kept': kept}


def answer_text(v, values, lang: str = 'en') -> str:
    """The answer in words, one line a block ("Rows: kept 31 of 38; left out: a, b"; "Name: Reading")"""
    w = W.get(lang, W['en'])
    lines = []
    for b in v['blocks']:
        t, i = b['type'], b.get('id')
        if i not in values:
            continue
        label = b.get('label') or i
        x = values[i]
        if t == 'checks' or t == 'tree':
            items = b['rows'] if t == 'checks' else [n for n, _ in _nodes(b['nodes'])]
            name = {r['id']: r.get('text') or r.get('name') for r in items}
            out = [name[r['id']] for r in items if r['id'] not in set(x)]
            s = f"{label}: {w['kept'].format(k=len(x), n=len(items))}"
            if out:
                s += f"; {w['out']}: " + ', '.join(out[:10]) + (f", {w['more'].format(n=len(out) - 10)}" if len(out) > 10 else '')
            lines.append(s)
        elif t == 'choice':
            text_of = {o['id']: o['text'] for o in b['options']}
            got = x if isinstance(x, list) else [] if x is None else [x]
            lines.append(f"{label}: {', '.join(text_of[k] for k in got) or w['empty']}")
        elif t == 'changes':
            label_of = {f['key']: f['label'] for f in b['fields']}
            cells = [r for r in b['rows'] if 'choice' not in r]
            n = sum(len(r['cells']) for r in cells)
            k = sum(len(x.get(r['id']) or ()) for r in cells)
            out = [f"{r['text']} · {label_of[c]}" for r in cells for c in r['cells'] if c not in set(x.get(r['id']) or ())]
            s = f"{b.get('label') or w['changes']}: {w['kept'].format(k=k, n=n)}" if cells else ''
            if out:
                s += f"; {w['out']}: " + ', '.join(out[:10]) + (f", {w['more'].format(n=len(out) - 10)}" if len(out) > 10 else '')
            if s:
                lines.append(s)
            for r in b['rows']:
                if 'choice' in r:
                    text_of = {o['id']: o['text'] for o in r['choice']['options']}
                    lines.append(f"{r['text']}: {text_of.get(x.get(r['id']), w['empty'])}")
        else:
            if b['kind'] == 'pick' and x is not None:
                x = next((o['text'] for o in b['options'] if o['id'] == x), x)
            if b['kind'] == 'secret' and x is not None:
                x = '••••'
            lines.append(f"{label}: {w['empty'] if x is None else x}")
    return '\n'.join(lines)


# ---------- a model's question (askcat's ask_person) ----------
_ITEM = {'type': 'object', 'properties': {'id': {'type': 'string'}, 'text': {'type': 'string'}}, 'required': ['id', 'text']}
QUESTION_SCHEMA = {
    'type': 'object',
    'properties': {
        'summary': {'type': 'string', 'description': 'The question in one short line'},
        'blocks': {'type': 'array', 'maxItems': QUESTION_CAPS['blocks'], 'description': (
            'What to show and ask, in order. text: words (Markdown). choice: options to pick one of (many: true for any of). '
            'field: something to type (kind text, long, number, date, or pick from options). checks: rows, all ticked; the person unticks.'),
            'items': {'type': 'object', 'properties': {
                'type': {'type': 'string', 'enum': list(QUESTION_TYPES)},
                'id': {'type': 'string', 'description': 'a-z, 0-9, _ or -: how the answer names it'},
                'label': {'type': 'string'}, 'text': {'type': 'string', 'description': 'for text'},
                'kind': {'type': 'string', 'enum': list(FIELD_KINDS), 'description': 'for field'},
                'many': {'type': 'boolean', 'description': 'for choice'}, 'required': {'type': 'boolean'},
                'options': {'type': 'array', 'items': _ITEM, 'maxItems': QUESTION_CAPS['options'], 'description': 'for choice, or a pick field'},
                'rows': {'type': 'array', 'items': _ITEM, 'maxItems': QUESTION_CAPS['check_rows'], 'description': 'for checks'},
                'placeholder': {'type': 'string'}},
                'required': ['type']}}},
    'required': ['blocks']}


def question(args) -> dict:
    """A model's question (its arguments, as QUESTION_SCHEMA) made a view and checked as a question's (ViewError saying what's wrong)"""
    if isinstance(args, str):
        try:
            args = strict_json.loads(args)
        except ValueError:
            raise ViewError('the question: JSON') from None
    _keys(args, ('summary', 'blocks'), 'the question')
    blocks = []
    for n, b in enumerate(args.get('blocks') or [], 1):
        if not isinstance(b, dict):
            raise ViewError(f'block {n}: an object')
        t = b.get('type')
        keep = {'text': ('type', 'text'), 'choice': ('type', 'id', 'label', 'options', 'many', 'required'),
                'field': ('type', 'id', 'label', 'kind', 'options', 'required', 'placeholder'),
                'checks': ('type', 'id', 'label', 'rows')}.get(t, tuple(b))
        x = {k: b[k] for k in keep if k in b and b[k] not in (None, '', False)}
        if t == 'field':
            x.setdefault('kind', 'text')
            x.setdefault('label', x.get('id', ''))
        if t == 'choice':
            x.setdefault('label', x.get('id', ''))
        blocks.append(x)
    v = {'v': VERSION, 'blocks': blocks}
    if args.get('summary'):
        v['summary'] = args['summary']
    return check(v, question=True)
