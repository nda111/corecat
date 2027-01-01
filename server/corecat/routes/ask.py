"""Asking askcat from an app's page (1.10.0): under every app's own API path, so its hub lets its page reach it and the server knows
which app asked, as storage's Who does. The app providing the 'ask' service (askcat: App(provides=['ask']), @app.provide('ask'))
answers; corecat checks who asks and what, lends the files named, and passes it on. Nothing here when no app provides it.

    GET  /api/<app>/_ask                   {ready, why?, model?}; why: 'none' (no app provides it), 'off' (turned off by the admin),
                                           or the provider's own ('account', 'no-model')
    POST /api/<app>/_ask                   {prompt, context?: [part], chat?, keep?, lang?, model?, skill?, effort?, page?} -> {run, chat};
                                           page (1.13.0): [{name, about, params, done?}], the page's own view tools for this question
                                           (it only changes what's shown: going to, scrolling, zooming, opening, finding), each called
                                           back through the run's state (page_calls) and answered by the page (…/page); model
                                           (1.13.0): one of _ask/models' ids, the person's choice (the provider's default where it
                                           can't); skill (1.13.0): {name, input?}, one of _ask/skills' run with what was typed after
                                           it (prompt: the field as shown, "/name input"); the provider fills its prompt in
    POST /api/<app>/_ask/{run}/page        (1.13.0) {id, ok, result?, error?}: the page's answer to one of the run's page_calls (a
                                           view tool the page gave with the question, `page`), the provider's page_answer(user, app,
                                           run, id, ok, result, error). The person's own page only: a token limited to some apps, 403
    GET  /api/<app>/_ask/skills?needs=&q=&lang=   (1.13.0) {skills: [{name, title, about, apps, needs, pinned, source, app_of}]}: the
                                           skills for the command window's "/" menu (the provider's skills(user, app, needs=, q=,
                                           lang=)): those of this app or everywhere, fitting `needs` (what the window's context
                                           gives: document, page, selection, items, comma-separated), pinned first, then the recently
                                           used, found by q; none without one. SKILLS_MOST at most
    GET  /api/<app>/_ask/models?lang=      (1.13.0) {models: [{id, name, provider, default, external, group, effort?, locked?}],
                                           default, others?: [{provider, name, how, connect}]}: the models that can answer here for
                                           this person, for the command window's picker (group: 'server' or 'cloud'), and the known
                                           providers not connected (connect: where in askcat's page); none without models()
    GET  /api/<app>/_ask/{run}?after=&tafter=   how far the answer is (the provider's: {at, text, done, error?, doing?, card?,
                                           model?: {id, name}: which model answers, 1.13.0})
    POST /api/<app>/_ask/keep              (1.13.0) {chat}: a chat asked not to be kept (keep: false) kept after all, to go on with in
                                           askcat's own page -> {chat}; the provider's keep(user, app, chat) (404 without one)
    POST /api/<app>/_ask/{run}/stop        stop it
    POST /api/<app>/_ask/{run}/approve     {card, say: 'once' | 'no', words?, answer?}: the person's answer to the card the run is
                                           waiting on. Only 'once': in a page's box every change is asked about first, each time.
                                           answer (1.12.0): {block id: value} to the card's view (views.py). Never a view: the
                                           provider checks the answer against the card it made and keeps (core.tools.call(view=,
                                           answer=)); a provider whose approve takes no answer is not given one (501)
    GET  /api/<app>/_ask/chats?q=&limit=   (1.13.0) the account's recent chats, for the window's history: {chats: [{id, title, app,
                                           updated}]} (the provider's chats(user, app, q=, limit=), those of this app first; none
                                           without one); limit 50 at most
    GET  /api/<app>/_ask/chats/{chat}/rewind?turn=   (1.13.0) what going back to before that turn (its id, or its 0-based index
                                           among the chat's turns) would do: {removed, steps: [{id, app, label, kind, at, undoable}]},
                                           the steps it and those after applied, newest first (the provider's rewind_view)
    POST /api/<app>/_ask/chats/{chat}/rewind      (1.13.0) {turn, undo: [step id]}: those steps undone, then the turn and every one
                                           after it gone from the chat -> {removed, undone, failed: [{id, why}], restore}
    POST /api/<app>/_ask/chats/{chat}/rewind/restore   (1.13.0) {restore}: the turns gone back (409: the chat went on since)
                                           These three are the person's own, in their page: a token limited to some apps (an
                                           extension, a program) is refused (403)
    GET  /api/<app>/_ask/chats/{chat}      (1.12.0) the chat's earlier turns, [{asked, answer, at}] (the last 50): only the account's
                                           own chats begun from this app's box (else 404); 404 too when the provider has no turns
    PUT  /api/<app>/_ask/files             a picture for the context (PNG, JPEG or WebP, 10 MB at most), as it is -> {file}

A part of the context (at most 8; 100,000 characters of text in all; 4 pictures):
    {kind: 'text', text, label?, source?: {title?, url?}}    a selection, an abstract, a note
    {kind: 'picture', file, label?}                          one put through _ask/files first
    {kind: 'file', node, pages?, label?}                     a file of the person's the asking app may read (not one locked with
                                                             the vault): the provider reads it through what's lent, for the run
    {kind: 'tabs', tabs: [{title, url}]}
    {kind: 'scope', of: 'picked'|'place'|'app', label, items?: [{id, label}], more?}   (1.13.0) what the person is looking at, by
                                                             reference (not its contents: the model reads what it needs with the
                                                             app's tools): the command window's scope chip. SCOPE_ITEMS at most
Any part may say `ref` (1.13.0): the app's own words for what it is (dbcat: its path and id), for the model to name it by.

The provider's object has, each a plain function or async:
    ready(user) -> {ready, why?, model?}
    start(asking) -> {run, chat}             asking: .user, .app (who asked), .prompt, .context, .chat, .keep, .lang, .model (None, or
                                             the id the person chose: 1.13.0),
                                             .lent (tools.Lent: the file parts, as the asking app may read them; close it as the run
                                             ends), .tell(at) (the asking app's pages told the run moved on: live 'ask' {app, run, at})
    state(user, app, run, after, tafter) -> dict
    stop(user, app, run)
    approve(user, app, run, card, say, words, answer=None)   (answer: only to one that takes it)
    turns(user, app, chat) -> [{asked, answer, at}]          (optional)
    keep(user, app, chat) -> {chat}                          (optional, 1.13.0)
    models(user, app, lang=) -> {models: [{id, name, provider, default}], default}   (optional, 1.13.0; lang only if it takes it)
    skills(user, app, needs=, q=, lang=) -> {skills: [...]}  (optional, 1.13.0; each keyword only if it takes it)
    page_answer(user, app, run, id, ok, result, error)      (optional, 1.13.0: the page's answer to a page call; 501 without)
    rewind_view(user, app, chat, turn) -> dict; rewind(user, app, chat, turn, undo) -> dict; restore(user, app, chat, restore)
                                             (optional, 1.13.0: going back in a chat; 501 without)
    picture(user, app, data: bytes, type) -> {file}
Each may raise HTTPException (404: no such run of this account's and app's)."""
import inspect
import re
import json

from fastapi import HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from ..plugin import _template

PROMPT_MOST = 20_000
PARTS_MOST = 8
TEXT_MOST = 100_000
PICTURES_MOST = 4
TABS_MOST = 200
SCOPE_ITEMS = 50   # (a scope part's items, at most: 1.13.0)
SCOPES = ('picked', 'place', 'app')
PICTURE_BYTES = 10 * 1024 * 1024
PICTURE_TYPES = ('image/png', 'image/jpeg', 'image/webp')
ASK_BODY = 1024 * 1024  # (a question's body: its prompt and context's text, with room)
SAYS = ('once', 'no')
ANSWER_BYTES = 256 * 1024  # (an answer to a card's view, as JSON: 1.13.0, a changes block's of 500 rows)
TURNS_MOST = 50
MODELS_MOST = 50  # (1.13.0: the picker's list)
MODEL_ID = 200
SKILLS_MOST = 50  # (1.13.0: the "/" menu's skills)
SKILL_NAME = re.compile(r'^[a-z0-9][a-z0-9-]{0,63}$')
SKILL_SOURCES = ('builtin', 'mine', 'received')
NEEDS = ('document', 'page', 'selection', 'items')
EFFORTS = ('low', 'medium', 'high')
PAGE_NAME = re.compile(r'^[a-z][a-z0-9_]{0,39}$')
PAGE_TOOLS_MOST = 30
PAGE_PARAMS_BYTES = 4096
PAGE_RESULT_BYTES = 20 * 1024
CONNECT = re.compile(r'^[a-z0-9][a-z0-9/_-]{0,99}$')  # (where in askcat's page a provider is connected: a hash path, 1.13.0)  # (how hard a model thinks: 1.13.0)
CAN = ('view', 'question')  # (what a page may say it draws, besides words and plain cards: 1.12.0)


class Asking:
    __slots__ = ('user', 'app', 'prompt', 'context', 'chat', 'keep', 'lang', 'lent', 'can', 'model', 'skill', 'effort', 'page', '_notify')

    def __init__(self, user, app, prompt, context, chat, keep, lang, lent, notify, can=(), model=None, skill=None, effort=None, page=None):
        self.page = page  # (1.13.0: the page's own view tools for this question, [{name, about, params, done}], or None)
        self.effort = effort  # (1.13.0: 'low' | 'medium' | 'high', the person's choice in the window; None: the chat's, or askcat's default)
        self.skill = skill  # (1.13.0: {name, input}, a skill of _ask/skills' run with what was typed after it; None: a plain question)
        self.user, self.app, self.prompt, self.context, self.chat, self.keep, self.lang, self.lent = user, app, prompt, context, chat, keep, lang, lent
        self.model = model  # (1.13.0: the model the person chose in the window, or None: the provider's default)
        self.can = can  # (1.12.0: what the asking page can draw, of CAN: a page saying nothing, words and plain cards only)
        self._notify = notify

    def tell(self, run: str, at=None):
        """The asking app's pages told this run moved on (they read it then)"""
        self._notify([self.user['id']], 'ask', {'app': self.app, 'run': run, **({'at': at} if at is not None else {})})


def _text(v, most, what) -> str:
    if not isinstance(v, str):
        raise HTTPException(400, f'{what}: text')
    if len(v) > most:
        raise HTTPException(413, f'{what}: {most} characters at most')
    return v


def context_of(parts, lent) -> list:
    """The context as given, checked: each part's kind and size, and each file one the asking app may read"""
    from ..tools import ToolError
    if parts is None:
        return []
    if not isinstance(parts, list):
        raise HTTPException(400, 'context: a list of parts')
    if len(parts) > PARTS_MOST:
        raise HTTPException(413, f'context: {PARTS_MOST} parts at most')
    out, text, pictures = [], 0, 0
    for p in parts:
        if not isinstance(p, dict):
            raise HTTPException(400, 'context: each part an object')
        kind = p.get('kind')
        label = _text(p.get('label', ''), 200, 'label')
        ref = _text(p.get('ref', ''), 300, 'ref')
        part = {'kind': kind, **({'label': label} if label else {}), **({'ref': ref} if ref else {})}
        if kind == 'text':
            part['text'] = _text(p.get('text'), TEXT_MOST, 'text')
            text += len(part['text'])
            src = p.get('source')
            if src is not None:
                if not isinstance(src, dict):
                    raise HTTPException(400, 'source: {title, url}')
                url = _text(src.get('url', ''), 2000, 'source url')
                if url and not url.startswith(('https://', 'http://')):
                    raise HTTPException(400, 'source url: http(s) only')
                part['source'] = {'title': _text(src.get('title', ''), 500, 'source title'), 'url': url}
        elif kind == 'picture':
            part['file'] = _text(p.get('file'), 100, 'file')
            pictures += 1
        elif kind == 'file':
            node = _text(p.get('node'), 100, 'node')
            pages = p.get('pages')
            if pages is not None and (not isinstance(pages, list) or len(pages) > 50 or not all(isinstance(n, int) and not isinstance(n, bool) and n > 0 for n in pages)):
                raise HTTPException(400, 'pages: up to 50 page numbers, from 1')
            try:
                info = lent.info(node)
            except ToolError as e:
                raise HTTPException({'locked': 423, 'not-found': 404}.get(e.code, 403), e.message) from None
            part.update(info, **({'pages': pages} if pages else {}))
        elif kind == 'tabs':
            tabs = p.get('tabs')
            if not isinstance(tabs, list) or len(tabs) > TABS_MOST or not all(isinstance(t, dict) for t in tabs):
                raise HTTPException(400, f'tabs: a list of {{title, url}}, {TABS_MOST} at most')
            part['tabs'] = [{'title': _text(t.get('title', ''), 500, 'tab title'), 'url': _text(t.get('url', ''), 4000, 'tab url')} for t in tabs]
            text += sum(len(t['title']) + len(t['url']) for t in part['tabs'])
        elif kind == 'scope':
            of, items, more = p.get('of'), p.get('items', []), p.get('more', 0)
            if of not in SCOPES:
                raise HTTPException(400, f"scope: of is {', '.join(SCOPES)}")
            if not isinstance(items, list) or len(items) > SCOPE_ITEMS or not all(isinstance(i, dict) for i in items):
                raise HTTPException(400, f'scope: items, a list of {{id, label}}, {SCOPE_ITEMS} at most')
            if not isinstance(more, int) or isinstance(more, bool) or more < 0:
                raise HTTPException(400, 'scope: more, how many more there are')
            part.update(of=of, items=[{'id': _text(i.get('id', ''), 200, 'scope item id'), 'label': _text(i.get('label', ''), 300, 'scope item label')}
                                      for i in items], **({'more': more} if more else {}))
            text += sum(len(i['id']) + len(i['label']) for i in part['items'])
        else:
            raise HTTPException(400, "context: kind is 'text', 'picture', 'file', 'tabs' or 'scope'")
        out.append(part)
    if text > TEXT_MOST:
        raise HTTPException(413, f'context: {TEXT_MOST} characters of text at most')
    if pictures > PICTURES_MOST:
        raise HTTPException(413, f'context: {PICTURES_MOST} pictures at most')
    return out


async def _do(fn, *a):
    if fn is None:
        raise HTTPException(501, 'not answered here')
    if inspect.iscoroutinefunction(fn):
        return await fn(*a)
    return await run_in_threadpool(fn, *a)


def _takes(fn, name) -> bool:
    try:
        ps = inspect.signature(fn).parameters
    except (TypeError, ValueError):
        return False
    return name in ps or any(p.kind == p.VAR_KEYWORD for p in ps.values())


def _with(fn, **kw):
    """fn with these keywords, kept async if it is"""
    if inspect.iscoroutinefunction(fn):
        async def go(*a):
            return await fn(*a, **kw)
    else:
        def go(*a):
            return fn(*a, **kw)
    return go


def models_of(out) -> dict:
    """The provider's models, as the page is given them: well formed, at most MODELS_MOST; the default one of them, or none"""
    got = out.get('models') if isinstance(out, dict) else None
    models = []
    for m in got if isinstance(got, list) else []:
        if len(models) >= MODELS_MOST:
            break
        if not isinstance(m, dict):
            continue
        mid, name, prov = m.get('id'), m.get('name'), m.get('provider', '')
        if not (isinstance(mid, str) and 0 < len(mid) <= MODEL_ID and isinstance(name, str) and name.strip() and isinstance(prov, str)):
            continue
        if any(x['id'] == mid for x in models):
            continue
        # (external: it runs outside this server (a provider's API, say), so what's asked goes there: the page warns as it's picked)
        models.append({'id': mid, 'name': name.strip()[:80], 'provider': prov.strip()[:80], 'default': m.get('default') is True,
                       'external': m.get('external') is True})
        # (locked: listed, not to be picked yet (askcat's: a plan's key not held till its page is opened), and why, in the asked language)
        if m.get('locked') is True:
            why = m.get('reason')
            models[-1].update(locked=True, reason=why.strip()[:200] if isinstance(why, str) else '')
        # (1.13.0: where it runs, for the menu's groups: 'server' (this server's), 'cloud' (a connected company's, by `provider`))
        models[-1]['group'] = m['group'] if m.get('group') in ('server', 'cloud') else 'cloud' if models[-1]['external'] else 'server'
        # (1.13.0: the levels of effort it takes, of EFFORTS; none: it has none to choose)
        lv = m.get('effort')
        if isinstance(lv, list) and any(x in EFFORTS for x in lv):
            models[-1]['effort'] = [x for x in EFFORTS if x in lv]
    default = out.get('default') if isinstance(out, dict) else None
    if not any(x['id'] == default for x in models):
        default = next((x['id'] for x in models if x['default']), None)
    for x in models:
        x['default'] = x['id'] == default
    # (1.13.0) the known providers not connected yet, for the menu's foot: each its name, how it's connected ('key': an API key;
    # 'signin': signing in, ChatGPT's), and where in askcat's page that's done (a hash path)
    others = []
    for o in (out.get('others') if isinstance(out, dict) and isinstance(out.get('others'), list) else []):
        if len(others) >= 20:
            break
        if not isinstance(o, dict) or not isinstance(o.get('name'), str) or not o['name'].strip() or not isinstance(o.get('connect'), str) or not CONNECT.match(o['connect']):
            continue
        others.append({'provider': o['provider'][:80] if isinstance(o.get('provider'), str) else o['name'].strip()[:80], 'name': o['name'].strip()[:80],
                       'how': o['how'] if o.get('how') in ('key', 'signin') else 'key', 'connect': o['connect']})
    return {'models': models, 'default': default, **({'others': others} if others else {})}


def chats_of(out) -> list:
    """The provider's chats as the page is given them: well formed, 50 at most"""
    got = out.get('chats') if isinstance(out, dict) else None
    chats = []
    for x in got if isinstance(got, list) else []:
        if len(chats) >= 50:
            break
        if not isinstance(x, dict) or not isinstance(x.get('id'), str) or not 0 < len(x['id']) <= 100:
            continue
        title = x.get('title') if isinstance(x.get('title'), str) else ''
        app = x.get('app') if isinstance(x.get('app'), str) and len(x['app']) <= 40 else None
        updated = x.get('updated') if isinstance(x.get('updated'), (int, float)) and not isinstance(x.get('updated'), bool) else None
        chats.append({'id': x['id'], 'title': title.strip()[:200], 'app': app, 'updated': updated})
    return chats


def page_of(v):
    """The page's view tools as a question brings them (1.13.0), checked; None for none"""
    if v is None:
        return None
    if not isinstance(v, list) or len(v) > PAGE_TOOLS_MOST:
        raise HTTPException(400, f'page: a list of at most {PAGE_TOOLS_MOST} tools')
    out, names = [], set()
    for t in v:
        if not isinstance(t, dict) or not isinstance(t.get('name'), str) or not PAGE_NAME.match(t['name']) or t['name'] in names:
            raise HTTPException(400, 'page: each a tool {name (a-z, 0-9, _), about, params}, named once')
        about = t.get('about')
        if not isinstance(about, str) or not about.strip() or len(about) > 300:
            raise HTTPException(400, f'page: {t["name"]}: about, a line of at most 300 characters')
        params = t.get('params', {'type': 'object', 'properties': {}})
        if not isinstance(params, dict) or len(json.dumps(params)) > PAGE_PARAMS_BYTES:
            raise HTTPException(400, f'page: {t["name"]}: params, a JSON Schema object of at most {PAGE_PARAMS_BYTES} bytes')
        done = t.get('done')
        if isinstance(done, str):
            done = {'en': done}
        if done is not None and not (isinstance(done, dict) and all(k in ('en', 'ko') and isinstance(x, str) and len(x) <= 200 for k, x in done.items())):
            raise HTTPException(400, f'page: {t["name"]}: done, a line ({{en, ko}}) of at most 200 characters')
        names.add(t['name'])
        out.append({'name': t['name'], 'about': ' '.join(about.split()), 'params': params, **({'done': done} if done else {})})
    return out or None


def skills_of(out) -> list:
    """The provider's skills as the page is given them: well formed, SKILLS_MOST at most, in its order"""
    got = out.get('skills') if isinstance(out, dict) else None
    skills, seen = [], set()
    s = lambda v, most: ' '.join(v.split())[:most] if isinstance(v, str) else ''
    for x in got if isinstance(got, list) else []:
        if len(skills) >= SKILLS_MOST:
            break
        if not isinstance(x, dict) or not isinstance(x.get('name'), str) or not SKILL_NAME.match(x['name']) or x['name'] in seen:
            continue
        seen.add(x['name'])
        apps = x.get('apps') if isinstance(x.get('apps'), list) else []
        skills.append({'name': x['name'], 'title': s(x.get('title'), 80) or x['name'], 'about': s(x.get('about'), 200),
                       'apps': [a for a in apps if isinstance(a, str) and len(a) <= 40][:20],
                       'needs': x['needs'] if x.get('needs') in NEEDS else None, 'pinned': x.get('pinned') is True,
                       'source': x['source'] if x.get('source') in SKILL_SOURCES else 'mine',
                       'app_of': x['app_of'] if isinstance(x.get('app_of'), str) and len(x['app_of']) <= 40 else None})
    return skills


def install(c):
    app = c.app
    plugins = c.plugins

    def provider():
        _, obj = plugins.service('ask')
        if obj is None:
            raise HTTPException(503, 'askcat is turned off on this server' if 'ask' in plugins.services else 'askcat is not on this server')
        return obj

    def mount(frm):
        base = f'/api/{frm}/_ask'
        plugins.limits.append((_template(base), ASK_BODY))
        plugins.limits.append((_template(f'{base}/files'), PICTURE_BYTES))

        @app.get(base)
        async def ask_status(request: Request):
            user = c.sync_user(request)
            _, obj = plugins.service('ask')
            if obj is None:
                return {'ready': False, 'why': 'off' if 'ask' in plugins.services else 'none'}
            out = await _do(getattr(obj, 'ready', None), user)
            return out if isinstance(out, dict) and 'ready' in out else {'ready': bool(out)}

        @app.post(base)
        async def ask_start(request: Request):
            user = c.sync_user(request)
            obj = provider()
            data = await c.body(request)
            prompt = _text(data.get('prompt'), PROMPT_MOST, 'prompt').strip()
            if not prompt:
                raise HTTPException(400, 'prompt: something to ask')
            chat = data.get('chat')
            if chat is not None:
                chat = _text(chat, 100, 'chat')
            keep = data.get('keep', True)
            if not isinstance(keep, bool):
                raise HTTPException(400, 'keep: true or false')
            lang = data.get('lang', 'en')
            lang = lang if lang in ('en', 'ko') else 'en'
            can = data.get('can', [])
            if not isinstance(can, list) or len(can) > 20 or not all(isinstance(x, str) for x in can):
                raise HTTPException(400, 'can: a list of what the page draws')
            can = tuple(x for x in CAN if x in can)  # (one it doesn't know of, a later page's: passed over)
            model = data.get('model')
            if model is not None and not (isinstance(model, str) and 0 < len(model) <= MODEL_ID):
                raise HTTPException(400, f'model: an id of _ask/models ({MODEL_ID} characters at most)')
            skill = data.get('skill')
            if skill is not None:
                if not isinstance(skill, dict) or not isinstance(skill.get('name'), str) or not SKILL_NAME.match(skill['name']):
                    raise HTTPException(400, 'skill: {name, input?}, a name of _ask/skills')
                said = skill.get('input', '')
                skill = {'name': skill['name'], 'input': _text(said, PROMPT_MOST, 'skill.input').strip() if said is not None else ''}
            # (the page's view tools: only from the person's own page (a browser's sign-in, or the hub's); never a token of some apps')
            page = page_of(data.get('page'))
            if user['session_apps']:
                page = None
            effort = data.get('effort')
            if effort is not None and effort not in EFFORTS:
                raise HTTPException(400, f'effort: one of {", ".join(EFFORTS)}')
            lent = c.tools.lend(user, frm)
            try:
                context = await run_in_threadpool(context_of, data.get('context'), lent)
                out = await _do(getattr(obj, 'start', None), Asking(user, frm, prompt, context, chat, keep, lang, lent, c.notify, can, model, skill, effort, page))
            except BaseException:
                lent.close()
                raise
            return out

        # (before /{run}: 'models' is no run)
        @app.get(base + '/models')
        async def ask_models(request: Request, lang: str = 'en'):
            user = c.sync_user(request)
            _, obj = plugins.service('ask')
            fn = getattr(obj, 'models', None) if obj is not None else None
            if fn is None:
                return {'models': [], 'default': None}
            lang = lang if lang in ('en', 'ko') else 'en'  # (the page's, for the provider's own words: given only to one that takes it)
            try:
                out = await _do(_with(fn, lang=lang) if _takes(fn, 'lang') else fn, user, frm)
            except HTTPException as e:
                if e.status_code in (404, 501):
                    return {'models': [], 'default': None}
                raise
            return models_of(out)

        # (before /{run} too: 'skills' is no run)
        @app.get(base + '/skills')
        async def ask_skills(request: Request, needs: str = '', q: str = '', lang: str = 'en'):
            user = c.sync_user(request)
            _, obj = plugins.service('ask')
            fn = getattr(obj, 'skills', None) if obj is not None else None
            if fn is None:
                return {'skills': []}
            kw = {'needs': [n for n in NEEDS if n in needs.split(',')], 'q': q.strip()[:200] or None, 'lang': lang if lang in ('en', 'ko') else 'en'}
            try:
                out = await _do(_with(fn, **{k: v for k, v in kw.items() if _takes(fn, k)}), user, frm)
            except HTTPException as e:
                if e.status_code in (404, 501):
                    return {'skills': []}
                raise
            return {'skills': skills_of(out)}

        # (before /{run} too: 'chats' is no run)
        @app.get(base + '/chats')
        async def ask_chats(request: Request, q: str = '', limit: int = 30):
            user = c.sync_user(request)
            _, obj = plugins.service('ask')
            fn = getattr(obj, 'chats', None) if obj is not None else None
            if fn is None:
                return {'chats': []}
            try:
                out = await _do(_with(fn, q=q.strip()[:200] or None, limit=max(1, min(50, limit))), user, frm)
            except HTTPException as e:
                if e.status_code in (404, 501):
                    return {'chats': []}
                raise
            return {'chats': chats_of(out)}

        @app.get(base + '/{run}')
        async def ask_state(request: Request, run: str, after: int = 0, tafter: int = 0):
            user = c.sync_user(request)
            return await _do(getattr(provider(), 'state', None), user, frm, run[:100], after, tafter)

        @app.post(base + '/{run}/stop')
        async def ask_stop(request: Request, run: str):
            user = c.sync_user(request)
            out = await _do(getattr(provider(), 'stop', None), user, frm, run[:100])
            return out if isinstance(out, dict) else {'ok': True}

        @app.post(base + '/{run}/page')
        async def ask_page_answer(request: Request, run: str):
            user = c.sync_user(request)
            if user['session_apps']:
                raise HTTPException(403, 'only from your own page')
            obj = provider()
            data = await c.body(request)
            pid, ok = data.get('id'), data.get('ok')
            if not isinstance(pid, str) or not 0 < len(pid) <= 100 or not isinstance(ok, bool):
                raise HTTPException(400, '{id, ok, result?, error?}: an answer to one of the run\'s page_calls')
            result, error = data.get('result'), data.get('error')
            if len(json.dumps(result)) > PAGE_RESULT_BYTES:
                raise HTTPException(413, f'result: {PAGE_RESULT_BYTES} bytes of JSON at most')
            if error is not None and not (isinstance(error, str) and len(error) <= 500):
                raise HTTPException(400, 'error: a line of at most 500 characters')
            out = await _do(getattr(obj, 'page_answer', None), user, frm, run, pid, ok, result, error)
            return out if isinstance(out, dict) else {'ok': True}

        @app.post(base + '/{run}/approve')
        async def ask_approve(request: Request, run: str):
            user = c.sync_user(request)
            obj = provider()
            data = await c.body(request)
            card = _text(data.get('card'), 100, 'card')
            say = data.get('say')
            if say not in SAYS:
                raise HTTPException(400, "say: 'once' or 'no' (in a page's box, each change is asked about)")
            words = _text(data.get('words', ''), 1000, 'words')
            fn = getattr(obj, 'approve', None)
            if data.get('answer') is not None:
                answer = data['answer']
                if not isinstance(answer, dict):
                    raise HTTPException(400, 'answer: {id: value}')
                if len(json.dumps(answer, ensure_ascii=False).encode()) > ANSWER_BYTES:
                    raise HTTPException(413, f'answer: {ANSWER_BYTES // 1024} KB at most')
                if not _takes(fn, 'answer'):
                    raise HTTPException(501, "this askcat can't take an answer to a card's view")
                out = await _do(_with(fn, answer=answer), user, frm, run[:100], card, say, words)
            else:
                out = await _do(fn, user, frm, run[:100], card, say, words)
            return out if isinstance(out, dict) else {'ok': bool(out) if out is not None else True}

        @app.post(base + '/keep')
        async def ask_keep(request: Request):
            user = c.sync_user(request)
            d = await c.body(request)
            chat = d.get('chat')
            if not isinstance(chat, str) or not chat or len(chat) > 100:
                raise HTTPException(400, 'chat: its id')
            fn = getattr(provider(), 'keep', None)
            if fn is None:
                raise HTTPException(404, "this askcat can't keep a chat afterwards")
            out = await _do(fn, user, frm, chat)
            if not isinstance(out, dict) or not isinstance(out.get('chat'), str):
                raise HTTPException(404, 'no such chat')
            return {'chat': out['chat']}

        # (going back in a chat (1.13.0): the person's own, in their page; never a token of some apps' (an extension, a program))
        def own_page(request):
            user = c.sync_user(request)
            if user['session_apps']:
                raise HTTPException(403, 'only from your own page')
            fn = lambda name: getattr(provider(), name, None)
            return user, fn

        @app.get(base + '/chats/{chat}/rewind')
        async def ask_rewind_view(request: Request, chat: str, turn: str = ''):
            user, fn = own_page(request)
            if not turn or len(turn) > 100:
                raise HTTPException(400, 'turn: a turn of the chat, its id or its index')
            out = await _do(fn('rewind_view'), user, frm, chat, turn)
            return out if isinstance(out, dict) else {}

        @app.post(base + '/chats/{chat}/rewind')
        async def ask_rewind(request: Request, chat: str):
            user, fn = own_page(request)
            data = await c.body(request)
            turn, undo = data.get('turn'), data.get('undo', [])
            if isinstance(turn, int) and not isinstance(turn, bool):
                turn = str(turn)
            if not isinstance(turn, str) or not 0 < len(turn) <= 100:
                raise HTTPException(400, 'turn: a turn of the chat, its id or its index')
            if not isinstance(undo, list) or len(undo) > 500 or not all(isinstance(x, str) and 0 < len(x) <= 100 for x in undo):
                raise HTTPException(400, 'undo: a list of step ids')
            out = await _do(fn('rewind'), user, frm, chat, turn, undo)
            return out if isinstance(out, dict) else {}

        @app.post(base + '/chats/{chat}/rewind/restore')
        async def ask_restore(request: Request, chat: str):
            user, fn = own_page(request)
            data = await c.body(request)
            token = data.get('restore')
            if not isinstance(token, str) or not 0 < len(token) <= 200:
                raise HTTPException(400, 'restore: what rewind gave back')
            out = await _do(fn('restore'), user, frm, chat, token)
            return out if isinstance(out, dict) else {}

        @app.get(base + '/chats/{chat}')
        async def ask_turns(request: Request, chat: str):
            user = c.sync_user(request)
            fn = getattr(provider(), 'turns', None)
            if fn is None:
                raise HTTPException(404, 'no earlier turns here')
            out = await _do(fn, user, frm, chat[:100])
            if not isinstance(out, list):
                raise HTTPException(404, 'no such chat')
            return out[-TURNS_MOST:]

        @app.put(base + '/files')
        async def ask_picture(request: Request):
            user = c.sync_user(request)
            obj = provider()
            kind = request.headers.get('content-type', '').split(';')[0].strip().lower()
            if kind not in PICTURE_TYPES:
                raise HTTPException(415, 'a picture: PNG, JPEG or WebP')
            data = bytearray()
            async for piece in request.stream():
                data += piece
                if len(data) > PICTURE_BYTES:
                    raise HTTPException(413, f'a picture of {PICTURE_BYTES // (1024 * 1024)} MB at most')
            if not data:
                raise HTTPException(400, 'no picture')
            return await _do(getattr(obj, 'picture', None), user, frm, bytes(data), kind)

    for name in plugins.apps:
        mount(name)
