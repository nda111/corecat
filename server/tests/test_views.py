"""Views (views.py): building to the caps, checking a view (and a model's question), the person's answer checked against the view
shown (only ids shown, types, needed, locked rows, a tree's unticked branches), approving nothing, the plain text and a typed answer
read back, the answer as JSON and words. Run: uv run python tests/test_views.py"""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from corecat import views as V

failed = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg, flush=True)
    if not cond: failed.append(msg)

def err(fn):
    try:
        fn()
    except V.ViewError as e:
        return str(e)
    return None

# ---------- building ----------
rows = [{'id': f'r{i}', 'text': f'Paper {i}', 'aside': f'p. {i}'} for i in range(520)]
b = V.checks('refs', rows, label='References')
check(len(b['rows']) == 500 and b['more'] == 20, f"checks past 500 rows: cut, the rest counted ({b.get('more')})")
deep = {'id': 'd1', 'name': 'a', 'children': [{'id': 'd2', 'name': 'b', 'children': [{'id': 'd3', 'name': 'c', 'children': [
    {'id': 'd4', 'name': 'd', 'children': [{'id': 'd5', 'name': 'e', 'children': [{'id': 'd6', 'name': 'f', 'children': [
        {'id': 'd7', 'name': 'too deep', 'children': [{'id': 'd8', 'name': 'deeper'}]}]}]}]}]}]}]}
t = V.tree('plan', [deep], checks=True)
check(t['more'] == 2 and V.check(V.view(t)), f"a tree past 6 levels: what's deeper counted in more ({t.get('more')})")
big = V.tree('big', [{'id': f'n{i}', 'name': f'N{i}'} for i in range(1100)])
check(len(big['nodes']) == 1000 and big['more'] == 100, 'a tree past 1,000 nodes: cut, counted')
tb = V.table(['a', 'b'], [{'a': 'x' * 300, 'b': 1}] * 210)
check(len(tb['rows']) == 200 and tb['more'] == 10 and len(tb['rows'][0]['a']) == 200, 'a table: 200 rows, cells cut to 200')
check(len(V.text('y' * 5000)['text']) == 4000, 'text cut to 4,000')
check(err(lambda: V.view(*[V.text('a')] * 13)) is not None, 'a view of 13 blocks: refused while building')

# ---------- checking ----------
good = V.view(V.text('Move **38** references.'), V.checks('refs', rows[:38]), V.choice('where', 'Into', [('a', 'A'), ('b', 'B')], value='a'),
              V.field('name', 'Name', 'text', required=True), V.field('n', 'How many', 'number', min=1, max=10),
              V.field('d', 'When', 'date'), V.field('p', 'Colour', 'pick', options=[('red', 'Red'), ('blue', 'Blue')]),
              V.tree('plan', [{'id': 'c1', 'name': 'Reading', 'change': 'added', 'children': [{'id': 'x1', 'name': 'Paper', 'change': 'moved', 'from': 'Inbox'}]},
                              {'id': 'c2', 'name': 'Old', 'change': 'removed', 'on': False}], checks=True),
              summary='38 references into 6 collections')
check(V.check(good) is good, 'a good view: taken as it is')
for bad, why in ((dict(good, v=2), 'v'), ({'v': 1, 'blocks': []}, 'no blocks'), ({'v': 1, 'blocks': [{'type': 'html', 'html': '<b>'}]}, 'html'),
                 ({'v': 1, 'blocks': [{'type': 'text', 'text': 'a', 'style': 'x'}]}, 'an unknown key'),
                 ({'v': 1, 'blocks': [V.checks('a', rows[:2]), V.checks('a', rows[:2])]}, 'an id twice'),
                 ({'v': 1, 'blocks': [{'type': 'checks', 'id': 'a', 'rows': [{'id': 'x', 'text': 'a'}, {'id': 'x', 'text': 'b'}]}]}, 'a row id twice'),
                 ({'v': 1, 'blocks': [{'type': 'checks', 'id': 'a', 'rows': [{'id': 'x y', 'text': 'a'}]}]}, 'a row id with a space'),
                 ({'v': 1, 'blocks': [{'type': 'checks', 'id': 'a', 'rows': [{'id': f'r{i}', 'text': 'a'} for i in range(501)]}]}, '501 rows'),
                 ({'v': 1, 'blocks': [{'type': 'text', 'text': 'x' * 4001}]}, 'long text'),
                 ({'v': 1, 'blocks': [{'type': 'tree', 'nodes': [deep]}]}, '7 levels'),
                 ({'v': 1, 'blocks': [{'type': 'choice', 'id': 'c', 'label': 'C', 'options': []}]}, 'no option'),
                 ({'v': 1, 'blocks': [{'type': 'choice', 'id': 'c', 'label': 'C', 'options': [{'id': 'a', 'text': 'A'}, {'id': 'b', 'text': 'B'}], 'value': 'z'}]}, 'a value not an option'),
                 ({'v': 1, 'blocks': [{'type': 'field', 'id': 'f', 'label': 'F', 'kind': 'colour'}]}, 'a field kind'),
                 ({'v': 1, 'blocks': [{'type': 'field', 'id': 'f', 'label': 'F', 'kind': 'text', 'min': 1}]}, 'min on text'),
                 ({'v': 1, 'blocks': [{'type': 'field', 'id': 'f', 'label': 'F', 'kind': 'date', 'value': '2026-02-30'}]}, 'a date that is none'),
                 ({'v': 1, 'blocks': [{'type': 'checks', 'id': 'a', 'rows': [{'id': 'x', 'text': 'a', 'more': 1}]}]}, 'a key on a row'),
                 ({'v': 1, 'blocks': [{'type': 'table', 'columns': [{'key': 'a', 'label': 'A'}], 'rows': [{'a': {'x': 1}}]}]}, 'an object in a cell'),
                 ({'v': 1, 'blocks': [{'type': 'checks', 'id': 'a', 'rows': [{'id': f'r{i}', 'text': 'a', 'detail': '가' * 400} for i in range(500)]}]}, 'past 512 KB')):
    check(err(lambda: V.check(bad)) is not None, f'a view refused: {why} ({err(lambda: V.check(bad))})')

# ---------- answers ----------
d = V.defaults(good)
check(d['refs'] == [f'r{i}' for i in range(38)] and d['where'] == 'a' and d['name'] is None and d['plan'] == ['c1', 'x1'],
      'defaults: every row ticked, values as given; a node on: false left out')
check(err(lambda: V.answer(good, {})) is not None, 'a needed field left empty: refused')
a = V.answer(good, {'name': 'Reading', 'refs': ['r3', 'r1'], 'n': '4', 'd': '2026-12-24', 'p': 'blue'})
check(a['refs'] == ['r1', 'r3'] and a['n'] == 4 and a['d'] == '2026-12-24' and a['p'] == 'blue' and a['where'] == 'a',
      'an answer: ids in the view\'s order, a number typed as text taken, the rest as it stood')
for raw, why in (({'name': 'x', 'refs': ['r38']}, "a row past what was shown (r38: one of the 'more')"),
                 ({'name': 'x', 'refs': ['zzz']}, 'an id never shown'), ({'name': 'x', 'other': 1}, 'a block not in the view'),
                 ({'name': 'x', 'n': 11}, 'a number past max'), ({'name': 'x', 'n': True}, 'true as a number'),
                 ({'name': 'x', 'd': '24/12/2026'}, 'a date not YYYY-MM-DD'), ({'name': 'x', 'p': 'green'}, 'a pick not an option'),
                 ({'name': 'a\nb'}, 'two lines in a text field'), ({'name': 'x', 'where': 'c'}, 'a choice not an option'),
                 ({'name': 'x', 'plan': ['nope']}, 'a node never shown'), ('refs', 'not an object')):
    check(err(lambda: V.answer(good, raw)) is not None, f'an answer refused: {why}')
cut = V.view(V.checks('refs', rows))  # (520 rows, 500 shown)
check(err(lambda: V.answer(cut, {'refs': ['r0', 'r510']})) is not None, "a row of the 'more' can't be answered: it wasn't shown")
tr = V.answer(good, {'name': 'x', 'plan': ['x1', 'c2']})
check(tr['plan'] == ['c2'], f'a tree: a node ticked under an unticked one is taken as unticked ({tr["plan"]})')
lk = V.view(V.checks('c', [{'id': 'a', 'text': 'A', 'locked': True}, {'id': 'b', 'text': 'B'}]))
check(err(lambda: V.answer(lk, {'c': ['b']})) is not None and V.answer(lk, {'c': ['a']})['c'] == ['a'], "a locked row can't be changed")
check(V.says(good, V.answer(good, {'name': 'x', 'refs': [], 'plan': []})) == 'no', 'every list left empty: a no')
check(V.says(good, V.answer(good, {'name': 'x', 'refs': []})) == 'once', 'one list still with a row: yes, to that')
check(V.says(V.view(V.choice('c', 'C', [('a', 'A'), ('b', 'B')])), {'c': None}) == 'once', 'no lists to tick: the answer stands')
ans = V.Answer(good, a)
check(ans.ticked('refs') == {'r1', 'r3'} and ans.value('n') == 4 and ans.value('none') is None, 'Answer: ticked() and value()')

# ---------- plain text ----------
q = V.view(V.checks('refs', [('a', 'Alpha'), ('b', 'Beta'), ('c', 'Gamma')]), V.choice('where', 'Into', [('x', 'Reading'), ('y', 'Later')]),
           V.field('name', 'Name', 'text'), V.field('when', 'When', 'date'))
txt = V.as_text(q)
check('[x] 1. Alpha' in txt and '[x] 3. Gamma' in txt and '4. Reading' in txt and '5. Later' in txt and 'Name: ____' in txt and '"1,3"' in txt,
      f'as_text: numbered across the view, ticks shown, fields to fill, how to answer\n{txt}')
check('외' in V.as_text(V.view(V.checks('r', rows)), 'ko') and '3쪽' not in V.as_text(q, 'ko'), 'as_text in Korean, with "외 N개"')
p = V.parse_text(q, '1,3 5\nname: Reading list\nWhen: 2026-12-31')
check(p == {'refs': ['a', 'c'], 'where': 'y', 'name': 'Reading list', 'when': '2026-12-31'}, f'parse_text: "1,3 5" and fields read back ({p})')
check(V.parse_text(q, '2-3')['refs'] == ['b', 'c'] and V.parse_text(q, 'none')['refs'] == [] and V.parse_text(q, 'all')['refs'] == ['a', 'b', 'c'],
      'parse_text: a range, none, all')
check(V.parse_text(q, '4')['refs'] == ['a', 'b', 'c'], "parse_text: a block none of whose numbers are named stays as it was")
check(err(lambda: V.parse_text(q, '9')) is not None and err(lambda: V.parse_text(q, '4,5')) is not None and err(lambda: V.parse_text(q, 'maybe')) is not None,
      'parse_text refuses: a number not shown, two for a one-of, words it cannot read')
tq = V.view(V.tree('plan', [{'id': 'p', 'name': 'P', 'children': [{'id': 'k', 'name': 'K'}]}, {'id': 'o', 'name': 'O'}], checks=True))
check(V.parse_text(tq, '2')['plan'] == ['p', 'k'], "parse_text on a tree: a node named brings what it's under")
check(V.parse_text(lk, 'none')['c'] == ['a'], 'parse_text: none leaves a locked row as it is')

# ---------- the answer back ----------
j = V.answer_json(q, p | {'name': None})
check(j == {'answer': {'refs': ['a', 'c'], 'where': 'y', 'name': None, 'when': '2026-12-31'}, 'empty': ['name'], 'kept': {'refs': '2/3'}},
      f'answer_json: small, says what came back empty and how many kept ({j})')
w = V.answer_text(q, p)
check('kept 2 of 3; left out: Beta' in w and 'Into: Later' in w and 'Name: Reading list' in w, f'answer_text: in words\n{w}')
check('3개 중 2개 유지' in V.answer_text(q, p, 'ko'), 'answer_text in Korean')

# ---------- a model's question ----------
mq = V.question({'summary': 'Which?', 'blocks': [{'type': 'text', 'text': 'Pick.'}, {'type': 'choice', 'id': 'c', 'label': 'Colour',
                 'options': [{'id': 'r', 'text': 'Red'}, {'id': 'g', 'text': 'Green'}], 'many': False, 'required': True},
                 {'type': 'field', 'id': 'n', 'kind': 'number'}, {'type': 'checks', 'id': 'k', 'rows': [{'id': 'a', 'text': 'A'}]}]})
check(mq['blocks'][2]['label'] == 'n' and 'many' not in mq['blocks'][1], f'question: made a view (falsy keys left out, a label given)')
for bad, why in (({'blocks': [{'type': 'tree', 'nodes': [{'id': 'a', 'name': 'A'}]}]}, 'a tree'),
                 ({'blocks': [{'type': 'table', 'columns': ['a'], 'rows': []}]}, 'a table'),
                 ({'blocks': [{'type': 'checks', 'id': 'k', 'rows': [{'id': f'r{i}', 'text': 'x'} for i in range(31)]}]}, '31 rows'),
                 ({'blocks': [{'type': 'text', 'text': 'x'}] * 7}, '7 blocks'),
                 ({'blocks': [{'type': 'text', 'text': 'x' * 1500}] * 3}, 'past 4 KB'),
                 ({'blocks': [{'type': 'checks', 'id': 'k', 'rows': [{'id': 'a', 'text': 'A', 'locked': True}]}]}, 'a locked row'),
                 ({'blocks': [{'type': 'choice', 'id': 'c', 'label': 'C', 'options': [{'id': f'o{i}', 'text': 'x'} for i in range(11)]}]}, '11 options'),
                 ('{not json', 'not JSON')):
    check(err(lambda: V.question(bad)) is not None, f'a question refused: {why}')
items = V.QUESTION_SCHEMA['properties']['blocks']['items']['properties']
check(all(all(set(x) == {'type'} for x in items[k]['items']['properties'].values()) for k in ('options', 'rows'))
      and not any('items' in v for k, v in items.items() if k not in ('options', 'rows')),
      "the question's schema: shallow (blocks, then their options and rows; nothing under those)")


# ---------- changes (1.13.0): many things × their fields, each change ticked; a row's choice ----------
def err(fn):
    try:
        fn()
    except V.ViewError as e:
        return str(e)
    return None


fields = [{'key': 'title', 'label': {'en': 'Title', 'ko': '제목'}}, {'key': 'container-title', 'label': {'en': 'Venue', 'ko': '학회·저널'}}]
ch = V.changes('edit', fields, [
    {'id': 'r1', 'title': 'Attention', 'aside': '2017', 'cells': {'title': ('attention', 'Attention Is All You Need'), 'container-title': {'was': '', 'now': 'NeurIPS'}}},
    {'id': 'r2', 'title': 'BERT', 'cells': {'container-title': ('arXiv', 'NAACL')}, 'on': False},
    {'id': 'r3', 'title': 'Dup', 'cells': {'title': ('a', 'b'), 'container-title': ('c', 'd')}, 'on': ['title']},
    {'id': 'g1', 'title': 'Two the same', 'aside': '2 references', 'choice': {'options': [('merge', {'en': 'Merge', 'ko': '합치기'}), ('keep', 'Keep both')], 'value': 'merge'}},
    {'id': 'r4', 'title': 'Off field', 'cells': {'title': ('x', 'y'), 'nope': ('a', 'b')}}], label='Fill from DOIs', lang='ko')
view = V.check(V.view(ch, summary='4 references'))
b = view['blocks'][0]
check(b['fields'] == [{'key': 'title', 'label': '제목'}, {'key': 'container-title', 'label': '학회·저널'}] and b['label'] == 'Fill from DOIs'
      and b['rows'][0] == {'id': 'r1', 'text': 'Attention', 'aside': '2017', 'cells': {'title': {'was': 'attention', 'now': 'Attention Is All You Need'}, 'container-title': {'was': '', 'now': 'NeurIPS'}}}
      and b['rows'][3]['choice'] == {'options': [{'id': 'merge', 'text': '합치기'}, {'id': 'keep', 'text': 'Keep both'}], 'value': 'merge'}
      and b['rows'][4]['cells'] == {'title': {'was': 'x', 'now': 'y'}},
      f"changes built: labels in the language asked, was → now, a row's choice; a cell of no field left out ({b['rows'][4]})")
d = V.defaults(view)['edit']
check(d == {'r1': ['title', 'container-title'], 'r2': [], 'r3': ['title'], 'g1': 'merge', 'r4': ['title']},
      f'as it stands: every cell ticked, unless the row says off or which; a choice its value ({d})')
a = V.answer(view, {'edit': {'r1': ['container-title'], 'g1': 'keep', 'r2': ['container-title']}})
check(a['edit'] == {'r1': ['container-title'], 'r2': ['container-title'], 'r3': ['title'], 'g1': 'keep', 'r4': ['title']},
      f'an answer: the rows said, the others as they stood ({a["edit"]})')
ans = V.Answer(view, a)
check(ans.fields('edit', 'r1') == {'container-title'} and ans.chosen('edit', 'g1') == 'keep' and ans.fields('edit', 'g1') == set() and ans.chosen('edit', 'r1') is None,
      'call.answer: fields(block, row) and chosen(block, row)')
for raw, why in (({'edit': {'zz': []}}, 'only rows'), ({'edit': {'r1': ['nope']}}, 'its fields'), ({'edit': {'r2': ['title']}}, 'its fields'),
                 ({'edit': {'g1': 'split'}}, 'its options'), ({'edit': {'r1': 'title'}}, 'its fields'), ({'edit': ['r1']}, 'row id')):
    e = err(lambda: V.answer(view, raw))
    check(e is not None and why in e, f'an answer refused: {raw} ({e})')
check(V.says(view, V.answer(view, {})) == 'once', 'says: once')
plain = V.check(V.view(V.changes('e', ['t'], [{'id': 'a', 'title': 'A', 'cells': {'t': ('1', '2')}}])))
check(V.says(plain, V.answer(plain, {'e': {'a': []}})) == 'no' and V.says(plain, V.answer(plain, {})) == 'once',
      'says: nothing ticked, and no row to choose for: no')
t = V.as_text(view, 'en')
check('[x] 1. 제목: attention → Attention Is All You Need' in t and '[ ] 3. 학회·저널: arXiv → NAACL' in t and '* 6. 합치기' in t,
      f'as text: each cell numbered, ticked or not, was → now; each option of a row\'s choice ({t[:300]!r})')
p1 = V.parse_text(view, '1, 7')
check(p1['edit'] == {'r1': ['title'], 'r2': [], 'r3': [], 'g1': 'keep', 'r4': []}, f'typed "1, 7": those cells and that option ({p1["edit"]})')
check(V.parse_text(view, 'none')['edit']['r1'] == [] and V.parse_text(view, 'all')['edit']['r2'] == ['container-title'], 'typed none, all')
j = V.answer_json(view, a)
check(j['kept']['edit'] == '4/6', f"answer_json: cells kept of all ({j['kept']})")
at = V.answer_text(view, a, 'en')
check('kept 4 of 6' in at and 'Attention · 제목' in at and 'Two the same: Keep both' in at, f'answer_text: kept, left out, and the choices ({at!r})')
for bad, why in (({'type': 'changes', 'id': 'c', 'fields': [], 'rows': [{'id': 'a', 'text': 'A', 'cells': {'t': {}}}]}, 'fields'),
                 ({'type': 'changes', 'id': 'c', 'fields': [{'key': 't', 'label': 'T'}], 'rows': [{'id': 'a', 'text': 'A', 'cells': {'x': {}}}]}, 'no field'),
                 ({'type': 'changes', 'id': 'c', 'fields': [{'key': 't', 'label': 'T'}], 'rows': [{'id': 'a', 'text': 'A', 'cells': {}}]}, 'one at least'),
                 ({'type': 'changes', 'id': 'c', 'fields': [{'key': 't', 'label': 'T'}], 'rows': [{'id': 'a', 'text': 'A', 'cells': {'t': {'was': 'x' * 301}}}]}, 'at most'),
                 ({'type': 'changes', 'id': 'c', 'fields': [{'key': 't', 'label': 'T'}], 'rows': [{'id': 'a', 'text': 'A', 'cells': {'t': {}}, 'on': ['z']}]}, 'on'),
                 ({'type': 'changes', 'id': 'c', 'fields': [{'key': 't', 'label': 'T'}], 'rows': [{'id': 'a', 'text': 'A', 'choice': {'options': [{'id': 'm', 'text': 'M'}]}}]}, 'options'),
                 ({'type': 'changes', 'id': 'c', 'fields': [{'key': 't', 'label': 'T'}], 'rows': [{'id': 'a', 'text': 'A', 'choice': {'options': [{'id': 'm', 'text': 'M'}, {'id': 'n', 'text': 'N'}], 'value': 'q'}}]}, 'value'),
                 ({'type': 'changes', 'id': 'c', 'fields': [{'key': 't', 'label': 'T'}], 'rows': [{'id': f'r{i}', 'text': 'A', 'cells': {'t': {}}} for i in range(501)]}, 'rows'),
                 ({'type': 'changes', 'id': 'c', 'fields': [{'key': f'k{i}', 'label': 'K'} for i in range(13)], 'rows': [{'id': 'a', 'text': 'A', 'cells': {'k0': {}}}]}, 'fields')):
    e = err(lambda: V.check({'v': 1, 'blocks': [bad]}))
    check(e is not None and why in e, f'a changes block refused: {why} ({e})')
check(err(lambda: V.check({'v': 1, 'blocks': [b]}, question=True)) is not None, 'a question: no changes block')
big = V.changes('big', ['a', 'b'], [{'id': f'r{i}', 'title': f'Reference {i}', 'cells': {'a': ('x' * 40, 'y' * 40), 'b': ('z' * 40, 'w' * 40)}} for i in range(600)])
check(len(big['rows']) == 500 and big['more'] == 100 and V.check(V.view(big)) is not None, 'past 500 rows: cut, said how many more; 500 rows of changes fit a view')

# ---------- 1.13.0: a secret field; a picture in a choice's option ----------
sv = V.check(V.view(V.field('pw', 'Password', 'secret', required=True), V.choice('sig', 'Signature', [{'id': 's1', 'text': 'Mine', 'picture': 'data:image/png;base64,iVBORw0KGgo='}, ('s2', 'Other')])))
sa = V.answer(sv, {'pw': 'hunter2', 'sig': 's1'})
check(V.Answer(sv, sa).value('pw') == 'hunter2', "a secret: the handler has it (call.answer.value)")
check('hunter2' not in V.answer_text(sv, sa) and 'hunter2' not in json.dumps(V.answer_json(sv, sa)) and 'hunter2' not in V.as_text(V.check({**sv, 'blocks': [{**sv['blocks'][0], 'value': 'hunter2'}, sv['blocks'][1]]})),
      'a secret: never shown back (answer_text, answer_json, as_text)')
check(V.answer_json(sv, sa)['answer']['pw'] == '(given)' and err(lambda: V.answer(sv, {'pw': 'a\nb'})) is not None, "a secret's answer_json: only that it was given; one line")
for bad in ('javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,' + 'A' * (48 * 1024), 'https://x.org/a.png'):
    check(err(lambda: V.check(V.view(V.choice('c', 'C', [{'id': 'a', 'text': 'A', 'picture': bad}, ('b', 'B')])))) is not None, f'an option picture refused: {bad[:40]}')

one = V.check(V.view(V.choice('sig', 'Signature', [{'id': 's1', 'text': 'Mine', 'picture': 'data:image/png;base64,iVBORw0KGgo='}], required=True)))
check(V.answer(one, {'sig': 's1'})['sig'] == 's1' and err(lambda: V.check({'v': 1, 'blocks': [{'type': 'choice', 'id': 'c', 'label': 'C', 'options': []}]})) is not None,
      'a choice of one option (1.13.0): taken; of none: refused')

print(f'\n{len(failed)} failed' if failed else '\nall passed')
sys.exit(1 if failed else 0)
