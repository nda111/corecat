// AskBox in the demo (?only=ask): a pretend askcat behind a pretend hub, so the box is seen and tested without a server.
//   ?why=none|off|account|no-model   not ready, so
//   ?lang=ko                          its Korean words
//   ?card                             the answer stops at a card: a change askcat wants to make, asked about first
//   ?popover                          as a popover by a pretend selection
//   ?fail                             the run ends in an error
//   ?view=change|question|cap         (1.12.0) the card has a view: a plan to narrow; the model's question; one at the caps
//   ?panel                            as a side panel (360 × 560), with quick asks, prepare (a file part on a chat's first ask) and
//                                     refs ("p. 7" made buttons); &chat=c7 goes on in a chat (its turns from askcat; &noturns: none,
//                                     &said: the page's own)
//   ?only=command                     (1.13.0) the command window: the cat at the bottom right, ⌘K; &item=tabcat|pdfcat|bibcat|dbcat its
//                                     thing; &kinds: what it's doing said by kind (its face follows); &view=changes a card of many
//                                     fields; &pinned (pdfcat's reader); &noscope; &drivehere Attach as a menu; &models=one|none
//                                     (1.13.0) the models askcat lists (three by default, the second the default); &standin: the
//                                     default answers whatever was chosen; &drawer: a Drawer the page pulls out by a finger; &drivehost: a real
//                                     DriveHost (the drive demo's storage), so Attach's My files opens its picker
// What the box sent is kept in window.__ask: { started: [{ prompt, context, chat, model? }], approved: [{ card, say, answer }], stopped: n,
// picked: [ref keys], chats: [ids told by onChat] }
import { addPageView, createAsk, type AskHub, type AskPart, type View } from '@corecat/client'
import { useLayoutEffect, useMemo, useState } from 'react'
import { AskBox, CommandWindow, closeCommand, openCommand, type AskPrepare, type CatItem, type PreviewCard, type ScopeItem } from '../src/ask'
import { AskCat, type CatFace } from '../src/ask/cat'
import type { MarkdownRefs } from '../src/markdown'
import { hostCame } from '../src/drive/here'
import { Drawer } from '../src/components/drawer'
import { DriveHost } from '../src/drive'
import { files as driveFiles } from './drive-demo'
import { Toaster } from '../src/components/toaster'

const PLAN: View = { v: 1, summary: '5 references into 2 collections', blocks: [
  { type: 'text', text: 'Grouped by **topic**; nothing is deleted.' },
  { type: 'tree', id: 'plan', label: 'Collections', checks: true, nodes: [
    { id: 'c-att', name: 'Attention', change: 'added', children: [
      { id: 'r1', name: 'Attention Is All You Need', change: 'moved', from: 'Inbox' },
      { id: 'r2', name: 'Neural Machine Translation by Jointly Learning to Align', change: 'moved', from: 'Inbox' }] },
    { id: 'c-old', name: 'Reading list', change: 'renamed', from: 'To read', children: [{ id: 'r3', name: 'BERT', change: 'moved', from: 'Inbox' }] },
    { id: 'c-tmp', name: 'Temp', change: 'removed', on: false }] },
  { type: 'checks', id: 'marks', label: 'Highlights', rows: [
    { id: 'h1', text: 'Self-attention relates positions of one sequence', aside: 'p. 2' },
    { id: 'h2', text: 'Multi-head attention', aside: 'p. 4', detail: 'Lets the model attend to several subspaces at once.' },
    { id: 'h3', text: 'Positional encoding', aside: 'p. 6', on: false }] },
  { type: 'field', id: 'name', label: 'Name of the new collection', kind: 'text', value: 'Attention', required: true },
  { type: 'field', id: 'when', label: 'Read by', kind: 'date' },
  { type: 'table', columns: [{ key: 'what', label: 'What' }, { key: 'n', label: 'How many', align: 'end' }], rows: [{ what: 'Moved', n: 3 }, { what: 'Renamed', n: 1 }] },
] }
const QUESTION: View = { v: 1, summary: 'Which style?', blocks: [
  { type: 'choice', id: 'style', label: 'Citation style', options: [{ id: 'apa', text: 'APA' }, { id: 'ieee', text: 'IEEE', detail: 'Numbered' }], required: true },
  { type: 'choice', id: 'parts', label: 'Include', many: true, options: [{ id: 'doi', text: 'DOI' }, { id: 'url', text: 'URL' }], value: ['doi'] },
  { type: 'field', id: 'n', label: 'How many', kind: 'number', min: 1, max: 10 },
  { type: 'field', id: 'pick', label: 'Library', kind: 'pick', options: [{ id: 'main', text: 'Main' }, { id: 'lab', text: 'Lab' }] },
  { type: 'field', id: 'note', label: 'Anything else', kind: 'long' },
] }
const CAP: View = { v: 1, blocks: [
  { type: 'checks', id: 'rows', rows: Array.from({ length: 500 }, (_, i) => ({ id: `r${i}`, text: `Reference number ${i} with a fairly long title to wrap on a phone`, aside: `p. ${i + 1}` })), more: 120 },
  { type: 'tree', id: 'tree', checks: true, nodes: Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, name: `Collection ${i}`, change: 'added' as const,
    children: Array.from({ length: 19 }, (_, j) => ({ id: `t${i}-${j}`, name: `Item ${i}.${j}`, change: 'moved' as const, from: 'Inbox' })) })) },
] }
const CHANGES: View = { v: 1, summary: '3 references filled from their DOIs', blocks: [
  { type: 'changes', id: 'fill', label: 'Fill from DOIs', fields: [{ key: 'title', label: 'Title' }, { key: 'venue', label: 'Venue' }, { key: 'year', label: 'Year' }], rows: [
    { id: 'r1', text: 'attention is all you need', aside: '2017', cells: { title: { was: 'attention is all you need', now: 'Attention Is All You Need' }, venue: { was: '', now: 'NeurIPS' } } },
    { id: 'r2', text: 'BERT', cells: { venue: { was: 'arXiv', now: 'NAACL' }, year: { was: '2018', now: '2019' } }, on: ['venue'] },
    { id: 'g1', text: 'Two of the same: "Deep Residual Learning"', aside: '2 references', choice: { options: [{ id: 'merge', text: 'Merge' }, { id: 'keep', text: 'Keep both' }, { id: 'over', text: 'Overwrite' }], value: 'merge' } },
  ] }] }
const TURNS = [{ asked: 'What is on p. 3?', answer: 'Page 3 has the **method**: see p. 3 and p. 4.', at: 1 }, { asked: 'And the results?', answer: 'They are on p. 6.', at: 2 }]
const REFS: MarkdownRefs = {
  find: (t) => [...t.matchAll(/p\. (\d+)|(\d+)쪽/g)].map((m) => ({ start: m.index!, end: m.index! + m[0].length, key: `page:${m[1] ?? m[2]}` })),
  pick: (key) => (window as unknown as { __ask: { picked: string[] } }).__ask.picked.push(key),
}

const LONG = [
  '## In short\n\n',
  'The paper says **two** things, and *one* of them is new: see [the source](https://example.org/paper) ',
  'and [this](javascript:alert(1)) (not a link), with a picture ![a chart](https://example.org/x.png) shown as its words. ',
  '<img src=x onerror="window.__xss=1"> raw HTML is dropped.\n\n',
  '| Part | Pages |\n|---|---|\n| Method | 3–5 |\n| Results | 6 |\n\n',
  'The sum is $\\sum_{i=1}^n i = \\frac{n(n+1)}{2}$, a formula\'s link $\\href{javascript:alert(1)}{tricked}$ only words, and on its own line:\n\n',
  '$$\n\\int_0^1 x\\,dx = \\tfrac12\n$$\n\nIn code:\n\n```python\nprint("hello")\n```\n',
]

type Run = { at: number; card: boolean; said: string | null; stopped: boolean; fail: boolean; chat: string; page?: unknown[]; paged?: { id: string; ok: boolean; result?: unknown; error?: string } }

function fakeHub(params: URLSearchParams): AskHub {
  const runs = new Map<string, Run>()
  // (?short: a one-line answer, as after going somewhere ("p. 3" a link), for the bubble that tells it with the window closed)
  const ANSWER: string[] = params.has('short') ? [params.get('lang') === 'ko' ? '3쪽으로 이동했어요 · p. 3' : 'Went to page 3 · p. 3'] : LONG
  const tell: ((kind: string, data: unknown) => void)[] = []
  const w = window as unknown as { __ask: { started: unknown[]; approved: unknown[]; stopped: number; picked: string[]; chats: string[]; undos: string[]; kept?: string[] }; __askcatUnlocked?: boolean }
  w.__ask = { started: [], approved: [], stopped: 0, picked: [], chats: [], undos: [] }
  // (askcat's /unlock/ (a test's stand-in for it) saying it's done: the plan's models usable from then on)
  addEventListener('message', (e) => { if ((e.data as { askcat?: string; unlocked?: boolean } | null)?.askcat === 'unlock' && e.data.unlocked === true) w.__askcatUnlocked = true })
  // (?steps: the run's tools did a step (and another app's, not this box's to undo); ?stepsgone: undone already elsewhere)
  // (?light: the run did 5 highlights at once (kind 'light'), told as `applied`, one step to undo them)
  const lightKo = params.get('lang') === 'ko'
  const applied = params.has('light') || params.get('view') === 'mixed'
    ? [{ label: lightKo ? '형광펜 · tale.pdf' : 'Highlight · tale.pdf', kind: 'add', summary: lightKo ? '3–5쪽에 5개' : '5 on pp. 3–5', count: 5 }] : undefined
  const steps = params.has('light') ? [{ app: 'pdfcat', id: 's1', label: lightKo ? '형광펜 5개' : '5 highlights', labels: { ko: '형광펜 5개', en: '5 highlights' } }]
    : params.has('steps') ? [{ app: 'pdfcat', id: 's1', label: 'Organize 5 references', labels: { ko: '참고문헌 5개 정리' } }, { app: 'bibcat', id: 's2', label: "Another app's" }] : undefined
  let stepState = 'done'
  const view = params.get('view')
  const cardOf = () => view === 'question' ? { id: 'k1', kind: 'question', text: 'Which citation style?', view: QUESTION }
    : view === 'cap' ? { id: 'k1', kind: 'change', text: 'Tidy 500 references.', view: CAP }
    : view === 'change' ? { id: 'k1', kind: 'change', text: 'Organize 5 references into 2 collections.\nMoves: …', view: PLAN }
    : view === 'changes' ? { id: 'k1', kind: 'change', text: 'Fill 3 references from their DOIs.', view: CHANGES, app: 'pdfcat', tool: 'fill', args: { ids: ['r1', 'r2', 'g1'] }, marks: ['r1', 'r2', 'g1'] }
    : view === 'future' ? { id: 'k1', text: 'Do the future thing.', view: { v: 2, blocks: [{ type: 'hologram' }] } }
    : view === 'secret' ? { id: 'k1', kind: 'change', text: 'Protect paper.pdf with a password.', view: { v: 1, blocks: [
        { type: 'field', id: 'pw', label: 'Password', kind: 'secret', required: true },
        { type: 'choice', id: 'sig', label: 'Signature', options: [{ id: 's1', text: 'Mine', picture: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }, { id: 's2', text: 'Other' }] }] } }
    // (?view=batch: the changes a run gathered as one card, as askcat makes it (views.batch, views.batch_steps): 7 steps of mixed
    // kinds, drawn as a timeline)
    : view === 'batch' || view === 'mixed' ? (() => {
      const ko = params.get('lang') === 'ko'
      const hl = ['knowledge distillation', 'a smaller student', 'soft targets', 'temperature', 'dark knowledge']
      const blocks = [
        { type: 'checks', id: 'g0', label: ko ? '형광펜 · tale.pdf (5)' : 'Highlight · tale.pdf (5)', rows: [3, 3, 4, 5, 5].map((p, i) => ({ id: `i${i}`, text: `p.${p}: “${hl[i]}”` })) },
        { type: 'checks', id: 'g1', label: ko ? '참고문헌 이름 바꾸기' : 'Rename a reference', rows: [{ id: 'i5', text: ko ? 'Hinton 2015 → “신경망의 지식 증류”' : 'Hinton 2015 → “Distilling the Knowledge in a Neural Network”' }] },
        { type: 'checks', id: 'g2', label: ko ? '태그 달기 (3)' : 'Tag (3)', rows: ['Hinton 2015', 'Romero 2015', 'Zagoruyko 2017'].map((t, i) => ({ id: `i${6 + i}`, text: `${t} + #distillation` })) },
        { type: 'checks', id: 'g3', label: ko ? '컬렉션 만들기' : 'Make a collection', rows: [{ id: 'i9', text: ko ? '“증류” 컬렉션 만들기' : 'Make the collection “Distillation”' }] },
        { type: 'checks', id: 'g4', label: ko ? 'BibTeX 찾기' : 'Look up BibTeX', rows: [{ id: 'i10', text: ko ? 'tale.pdf의 DOI를 Crossref에 보내 BibTeX 찾기' : "Send tale.pdf's DOI to Crossref for its BibTeX" }] },
        { type: 'checks', id: 'g5', label: ko ? '쪽 지우기' : 'Delete pages', rows: [{ id: 'i11', text: ko ? 'tale.pdf의 7쪽(빈 쪽) 지우기' : 'Delete page 7 (blank) of tale.pdf' }] },
        { type: 'checks', id: 'g6', label: ko ? '공유 끊기' : 'Stop sharing', rows: [{ id: 'i12', text: ko ? '“읽을 목록” 공유를 ben과 끊기' : 'Stop sharing “Reading” with ben' }] },
      ]
      const kinds = ['add', 'change', 'change', 'add', 'outside', 'delete', 'lasting'] as const
      // (?view=mixed: the highlights done at once already (light), the rest asked about)
      const mixed = view === 'mixed', shown = mixed ? blocks.slice(1) : blocks, shownKinds = mixed ? kinds.slice(1) : kinds
      const steps = shown.map((b, i) => ({ label: b.label.replace(/ \(\d+\)$/, ''), kind: shownKinds[i], summary: b.rows.length === 1 ? b.rows[0]!.text : '', count: b.rows.length, blocks: [b.id] }))
      const n = shown.reduce((k, b) => k + b.rows.length, 0)
      return { id: 'k1', kind: 'change', batch: true, count: n, lasting: true, steps, ...(mixed && { applied }), text: ko ? `변경 ${n}가지` : `${n} changes`, view: { v: 1, summary: ko ? `변경 ${n}가지` : `${n} changes`, blocks: shown } }
    })()
    : view === 'lasting' ? { id: 'k1', kind: 'change', text: 'Share "Reading" with ben, as an editor.', lasting: true }
    : { id: 'k1', text: 'Add "Attention Is All You Need" (2017) to your bibcat library, in Reading.' }
  const why = params.get('why')
  const tick = (id: string) => setTimeout(() => { const r = runs.get(id); if (!r || r.stopped) return; r.at++; tell.forEach((f) => f('ask', { app: 'pdfcat', run: id, at: r.at })); if (r.at < ANSWER.length + 2) tick(id) }, params.has('slow') ? 500 : 120)
  let model = 'plan/fast'
  const NAMES: Record<string, string> = { 'ollama/gemma4:e4b': 'Gemma 4', 'plan/fast': 'Fast model', 'plan/deep': 'Deep thinker, with a long name' }
  return {
    async api(method, path, body) {
      if (method === 'GET' && path === '/api/pdfcat/_ask') {
        if (params.has('slowstatus')) await new Promise((r) => setTimeout(r, 700))
        return { status: 200, body: why ? { ready: false, why } : { ready: true, model: 'gemma4:e4b' } }
      }
      if (method === 'GET' && path.startsWith('/api/pdfcat/_ask/models')) {
        const all = [{ id: 'ollama/gemma4:e4b', name: 'Gemma 4', provider: 'This server' }, ...(params.has('locked') || params.has('lie') ? ['GPT-6.2-Sol', 'GPT-6.3-Astra'].map((name) => ({ id: `chatgpt/${name}`, name, provider: 'ChatGPT', external: true,
          // (?locked: listed locked till askcat's /unlock/ says it's done; ?lie: listed as usable, but refused as asked till then)
          ...(params.has('locked') && !w.__askcatUnlocked && { locked: true, reason: params.get('lang') === 'ko' ? 'askcat 페이지를 한 번 열면 쓸 수 있어요' : 'Open askcat once to use it here' }) })) : []), { id: 'plan/fast', name: 'Fast model', provider: 'A plan', default: true, external: true, effort: ['low', 'medium', 'high'] },
          { id: 'plan/deep', name: 'Deep thinker, with a long name', provider: 'A plan', external: true }]
        // (?groups: as the user's layout has them: this server's, then a company each in the cloud, then the ones not connected)
        if (params.has('groups')) all.push(
          { id: 'anthropic/sonnet', name: 'Claude Sonnet', provider: 'Anthropic', external: true, group: 'cloud' } as never,
          { id: 'anthropic/haiku', name: 'Claude Haiku', provider: 'Anthropic', external: true, group: 'cloud' } as never,
          { id: 'xai/grok', name: 'Grok', provider: 'xAI', external: true, group: 'cloud' } as never,
          { id: 'ollama/qwen', name: 'Qwen 3', provider: 'This server', group: 'server' } as never)
        const others = params.has('groups') ? [{ provider: 'google', name: 'Google', how: 'key', connect: 'settings/providers/google' }, { provider: 'openai', name: 'OpenAI', how: 'signin', connect: 'settings/providers/chatgpt' }] : undefined
        const which = params.get('models')
        return { status: 200, body: which === 'none' ? { models: [], default: null } : which === 'one' ? { models: [{ ...all[0], default: true }], default: all[0]!.id } : { models: all, default: 'plan/fast', ...(others && { others }) } }
      }
      if (method === 'POST' && path === '/api/pdfcat/_ask') {
        const b = body as { prompt: string; context: AskPart[]; chat?: string; model?: string; skill?: unknown; effort?: string }
        if (b.model?.startsWith('chatgpt/') && !w.__askcatUnlocked) return { status: 409, body: { detail: 'Open askcat once to use it here' } }
        w.__ask.started.push({ prompt: b.prompt, context: b.context, chat: b.chat ?? null, ...(b.model && { model: b.model }), ...(b.skill !== undefined && { skill: b.skill }), ...(b.effort && { effort: b.effort }) })
        model = params.has('standin') ? 'plan/fast' : b.model ?? 'plan/fast'
        if (b.chat === 'gone') return { status: 404, body: { detail: 'no such chat' } }
        const id = `r${runs.size + 1}`
        runs.set(id, { at: 0, card: (params.has('card') || !!view) && runs.size === 0, said: null, stopped: false, fail: params.has('fail'), chat: b.chat ?? 'c1', page: (b as { page?: unknown[] }).page })
        ;(w.__ask as { pages?: unknown[] }).pages = [...((w.__ask as { pages?: unknown[] }).pages ?? []), (b as { page?: unknown[] }).page ?? null]
        tick(id)
        return { status: 200, body: { run: id, chat: b.chat ?? 'c1' } }
      }
      // (1.13.0: the "/" menu's skills, as askcat lists them; found by q in either language)
      if (method === 'GET' && path.startsWith('/api/pdfcat/_ask/skills')) {
        const ko = params.get('lang') === 'ko', q = (params.get('q') ?? '').toLowerCase()
        const all = [
          { name: 'summarize', title: ko ? '요약' : 'Summarize', about: ko ? '이 문서를 요약해요' : 'Summarize this document', en: 'summarize this document', apps: [], needs: null, pinned: true, source: 'builtin', app_of: null },
          { name: 'odd-pages', title: ko ? '홀수 쪽만' : 'Odd pages only', about: ko ? '홀수 쪽만 새 문서로 뽑아요' : 'The odd pages, as a new document', en: 'odd pages', apps: ['pdfcat'], needs: 'document', pinned: false, source: 'builtin', app_of: 'pdfcat' },
          { name: 'translate', title: ko ? '번역' : 'Translate', about: ko ? '고른 것을 옮겨요 (/translate 언어)' : 'Translate what is picked (/translate language)', en: 'translate', apps: [], needs: null, pinned: false, source: 'builtin', app_of: null },
          { name: 'glossary', title: ko ? '용어집' : 'Glossary', about: ko ? '용어와 뜻을 모아요' : 'Terms and what they mean', en: 'glossary terms', apps: ['pdfcat'], needs: 'document', pinned: false, source: 'mine', app_of: null },
        ]
        const qs = new URLSearchParams(path.split('?')[1] ?? ''), qq = (qs.get('q') ?? q).toLowerCase(), has = (qs.get('needs') ?? '').split(',')
        const list = all.filter((x) => !x.needs || has.includes(x.needs)).filter((x) => !qq || [x.name, x.title, x.about, x.en].some((t) => t.toLowerCase().includes(qq)))
        return { status: 200, body: { skills: list.map(({ en: _en, ...x }) => x) } }
      }
      // (1.13.0, /rewind: going back to before a turn, the changes after it listed; then done, and undone again)
      const rw = /^\/api\/pdfcat\/_ask\/chats\/([^/]+)\/rewind(\/restore)?(?:\?turn=(.+))?$/.exec(path)
      if (rw) {
        const turn = Number(decodeURIComponent(rw[3] ?? '').replace(/^t/, '')) || Number((body as { turn?: string } | null)?.turn?.replace(/^t/, '') ?? 0)
        const later = [...runs.keys()].length - turn
        const stepsAfter = [{ id: 's9', app: 'pdfcat', label: lightKo ? '형광펜 5개' : '5 highlights', kind: 'add', undoable: true }, { id: 's8', app: 'pdfcat', label: lightKo ? '참고문헌 5개 정리' : 'Organize 5 references', kind: 'change', undoable: true }]
        ;(w.__ask as { rewinds?: unknown[] }).rewinds ??= []
        if (method === 'GET') return { status: 200, body: { removed: later, steps: stepsAfter } }
        ;(w.__ask as unknown as { rewinds: unknown[] }).rewinds.push(rw[2] ? { restore: (body as { restore: string }).restore } : body)
        if (rw[2]) return { status: 200, body: {} }
        const undo = (body as { undo: string[] }).undo
        undo.forEach((id) => w.__ask.undos.push(`${id}:undo`))
        return { status: 200, body: { removed: later, undone: undo, failed: [], restore: 'back-1' } }
      }
      if (method === 'POST' && path === '/api/pdfcat/_ask/keep') {
        w.__ask.kept = [...(w.__ask.kept ?? []), (body as { chat: string }).chat]
        return { status: 200, body: { chat: 'kept-1' } }
      }
      // (?history: the account's recent chats, 12 of them (so the menu has its find field), this app's first)
      if (method === 'GET' && (path === '/api/pdfcat/_ask/chats' || path.startsWith('/api/pdfcat/_ask/chats?'))) {
        const titles = ['Distillation papers', 'Summarize chapter 2', 'Fix the DOIs', 'Group by topic', 'Find duplicates', 'Reading list for May',
          'Highlights on tale.pdf', 'Citation style', 'Notes on method', 'Compare two papers', 'Tidy the tags', 'What is dark knowledge?']
        return { status: 200, body: { chats: params.has('history') ? titles.map((t, i) => ({ id: `old${i}`, title: t, app: i < 7 ? 'pdfcat' : i < 10 ? 'bibcat' : null, updated: Date.now() - (i + 1) * 3_600_000 * (i < 3 ? 0.3 : 5) })) : [] } }
      }
      if (method === 'GET' && path.startsWith('/api/pdfcat/_ask/chats/')) {
        return params.has('noturns') ? { status: 404, body: { detail: 'no earlier turns here' } } : { status: 200, body: TURNS }
      }
      const sm = /^\/api\/pdfcat\/_steps\/(\w+)\/(undo|redo)$/.exec(path)
      if (method === 'POST' && sm) {
        w.__ask.undos.push(`${sm[1]}:${sm[2]}`)
        const to = sm[2] === 'undo' ? 'undone' : 'done'
        if (params.has('stepsgone') || stepState === to) return { status: 409, body: { detail: `already-${to}` } }
        stepState = to
        return { status: 200, body: { done: 3, skipped: sm[2] === 'undo' ? [{ id: 'r4', why: 'changed since' }, { id: 'r5', why: 'changed since' }] : [], state: to } }
      }
      const m = /^\/api\/pdfcat\/_ask\/(r\d+)(\/approve|\/stop|\/page)?(?:\?after=(\d+))?/.exec(path)
      const r = m && runs.get(m[1]!)
      if (!m || !r) return { status: 404, body: { detail: 'no such run' } }
      if (m[2] === '/approve') { const a = body as { card: string; say: string; answer?: unknown }; w.__ask.approved.push({ card: a.card, say: a.say, ...(a.answer !== undefined && { answer: a.answer }) }); r.said = a.say; return { status: 200, body: { ok: true } } }
      // (?pageview: the run calls the page's go_to view tool once, waiting for its answer, then says it did)
      if (m[2] === '/page') { r.paged = body as Run['paged']; (w.__ask as { paged?: unknown }).paged = body; return { status: 200, body: { ok: true } } }
      if (m[2] === '/stop') { r.stopped = true; w.__ask.stopped++; return { status: 200, body: { ok: true } } }
      // (the card: after the first part, until it's answered; a "no" still lets the answer end)
      const waiting = r.card && r.said === null && r.at >= 1
      const upTo = waiting ? 1 : Math.min(r.at, ANSWER.length)
      const text = ANSWER.slice(0, upTo).join('') + (r.said === 'no' && upTo === ANSWER.length ? '\n\n(Nothing was added.)' : '')
      const after = Number(m[3] ?? 0)
      if (r.fail && r.at >= 2) return { status: 200, body: { at: after, text: '', done: true, error: 'the model went away' } }
      return { status: 200, body: { at: after, text: text.slice(after), model: { id: model, name: NAMES[model] ?? model }, turn: `t${Number(m[1]!.slice(1)) - 1}`, effort: 'medium', done: !waiting && !r.stopped && r.at >= ANSWER.length + 1 || r.stopped,
        card: waiting ? cardOf() : null,
        ...(params.has('pageview') && r.page?.length && !r.paged && r.at >= 1 && { page_calls: [{ id: 'pc1', name: 'page_go_to', args: { row: 'g1' } }] }),
        ...(params.has('pageview') && r.paged?.ok && { viewed: [{ tool: 'page_go_to', text: lightKo ? '행 g1로 갔어요' : 'Went to row g1' }] }),
        ...(steps && !params.has('light') && r.at >= ANSWER.length + 1 && { steps }),
        // (as askcat tells it: {count, steps, items, text, line}; its step the run's one Undo)
        ...(applied && params.has('light') && r.at >= ANSWER.length + 1 && { applied: { count: 5, steps: steps ?? [], items: applied, text: ['p.3: “knowledge distillation”'], line: lightKo ? '형광펜 5개를 넣었어요.' : 'Added 5 highlights.' } }),
        ...(params.has('files') && r.at >= ANSWER.length + 1 && { files: [{ app: 'pdfcat', node: 'n-export', name: 'refs.bib' }] }),
        doing: params.has('kinds') ? (r.at < ANSWER.length ? { kind: ['think', 'search', 'read', 'write'][Math.min(3, Math.floor(r.at / 2))], app: 'pdfcat', text: r.at % 2 ? undefined : 'Looking in pdfcat…' } : undefined)
          : r.at === 0 ? { app: 'bibcat' } : undefined } }
    },
    async upload() { return { status: 200, body: { file: 'p1' } } },
    on(_kind, fn) { tell.push(fn); return () => { const i = tell.indexOf(fn); if (i >= 0) tell.splice(i, 1) } },
  }
}

export function AskPage() {
  const params = useMemo(() => new URLSearchParams(location.search), [])
  const ask = useMemo(() => createAsk('pdfcat', { hub: fakeHub(params), every: 400 }), [params])
  const lang = params.get('lang') === 'ko' ? 'ko' : 'en'
  const [open, setOpen] = useState(true)
  const context: AskPart[] = useMemo(() => [
    { kind: 'text', text: 'Transformers replace recurrence with attention, letting every position look at every other at once.', label: '' },
    { kind: 'picture', file: 'p1', label: lang === 'ko' ? '3쪽 선택 영역' : 'Region of page 3' },
  ], [lang])
  const popover = params.has('popover')
  const panel = params.has('panel')
  const prepare = useMemo(() => (o: AskPrepare) => (o.first ? { ...o, context: [...(o.context ?? []), { kind: 'file' as const, node: 'n-pdf', label: 'paper.pdf' }] } : o), [])
  const quick = useMemo(() => [{ label: lang === 'ko' ? '요약' : 'Summarize', prompt: 'Summarize this paper.' }, { label: lang === 'ko' ? '쪽 찾기' : 'Find pages', prompt: 'Which pages matter?' }], [lang])
  if (panel) {
    const said = params.has('said') ? [{ asked: 'Earlier, from the page', answer: 'Kept by the page itself.' }] : undefined
    return (
      <div className="flex gap-4 p-4">
        <div className="text-muted-foreground flex-1 text-sm">The PDF</div>
        <aside id="ask-panel" className="h-[560px] w-[360px] shrink-0">
          <AskBox app="pdfcat" ask={ask} lang={lang} placement="panel" chat={params.get('chat') ?? undefined} said={said} quick={quick} prepare={prepare} refs={REFS}
            onChat={(c) => (window as unknown as { __ask: { chats: string[] } }).__ask.chats.push(c)} />
        </aside>
      </div>
    )
  }
  const [anchor, setAnchor] = useState<{ left: number; top: number; bottom: number } | null>(null)
  useLayoutEffect(() => { const r = document.getElementById('ask-anchor')!.getBoundingClientRect(); setAnchor({ left: r.left, top: r.top, bottom: r.bottom }) }, [])
  return (
    <div className="p-4">
      <p id="ask-host" className="mb-3 max-w-xl text-sm">A page of an app, with some text selected: <mark id="ask-anchor">Transformers replace recurrence with attention</mark>.</p>
      {open ? (
        <AskBox app="pdfcat" ask={ask} lang={lang} context={context} placement={popover ? 'popover' : 'inline'} onClose={() => setOpen(false)}
          anchor={popover ? anchor : undefined} />
      ) : <button type="button" id="ask-reopen" onClick={() => setOpen(true)}>Ask again</button>}
    </div>
  )
}

// ---------- the command window (?only=command) ----------
// (the cat's things in each app, as the user's design has them: drawn in the cat's 120×140 box)
const ITEMS: Record<string, CatItem> = {
  tabcat: { at: 'paws', svg: <g stroke="#ffffff" strokeWidth="1.5" strokeLinejoin="round"><rect x="46" y="98" width="17" height="25" rx="3" fill="#8b5cf6" transform="rotate(-18 54 126)" /><rect x="52" y="96" width="17" height="25" rx="3" fill="#7c4ae8" /><rect x="58" y="98" width="17" height="25" rx="3" fill="#8b5cf6" transform="rotate(18 66 126)" /></g> },
  pdfcat: { at: 'paws', paws: [40, 81], svg: <g><polygon points="42,92 70,92 80,102 80,132 42,132" fill="#d31510" /><polygon points="70,92 70,102 80,102" fill="#ffffff" opacity=".55" /><path d="M42 92 L61 112 L42 132 M61 112 L80 132 M61 112 L70 92" stroke="#ffffff" strokeWidth="0.8" opacity=".18" fill="none" /><rect x="47" y="98" width="17" height="2.6" rx="1.3" fill="#ffffff" opacity=".85" /><rect x="47" y="104" width="27" height="2.6" rx="1.3" fill="#ffffff" opacity=".85" /><rect x="47" y="110" width="27" height="2.6" rx="1.3" fill="#ffffff" opacity=".85" /><rect x="47" y="116" width="20" height="2.6" rx="1.3" fill="#ffffff" opacity=".85" /><rect x="49" y="121" width="24" height="9" rx="2" fill="#ffffff" /><text x="61" y="128.3" textAnchor="middle" fontFamily="Archivo, sans-serif" fontSize="8" fontWeight="700" fill="#d31510">PDF</text></g> },
  bibcat: { at: 'head', svg: <g><path d="M43 31 L43 40 Q60 48 77 40 L77 31 L60 37 Z" fill="#11592d" /><polygon points="28,28 60,15 92,28 60,41" fill="#17703a" /><circle cx="60" cy="28" r="2.2" fill="#0d4a25" /><path d="M60 28 L88 31 L88 46" stroke="#17703a" strokeWidth="2.2" fill="none" strokeLinecap="round" /><circle cx="88" cy="48" r="3.2" fill="#17703a" /></g> },
  dbcat: { at: 'paws', svg: <g><rect x="45" y="97" width="30" height="30" rx="4" fill="#1d5fbf" /><rect x="49" y="102" width="22" height="6" rx="2" fill="#ffffff" opacity=".28" /><rect x="49" y="112" width="22" height="6" rx="2" fill="#ffffff" opacity=".28" /><circle cx="68" cy="105" r="1.6" fill="#9fe3a8" /><circle cx="68" cy="115" r="1.6" fill="#9fe3a8" /><rect x="49" y="121" width="10" height="2" rx="1" fill="#ffffff" opacity=".35" /></g> },
}

export function CommandPage() {
  const params = useMemo(() => new URLSearchParams(location.search), [])
  const ask = useMemo(() => createAsk('pdfcat', { hub: fakeHub(params), every: 300 }), [params])
  const lang = params.get('lang') === 'ko' ? 'ko' : 'en'
  const [marked, setMarked] = useState<string[]>([])
  const [drawer, setDrawer] = useState(false)
  const w = window as unknown as { __command: { previews: { card: PreviewCard; answer: unknown }[]; cleared: number; scopes: number; opened: boolean[]; continued?: string; chats?: [string, boolean][] } }
  w.__command ??= { previews: [], cleared: 0, scopes: 0, opened: [] }
  const scope = useMemo(() => params.has('noscope') ? undefined : (): ScopeItem[] => {
    w.__command.scopes++
    const sel = document.getSelection()?.toString().trim()
    return [
      ...(sel ? [{ id: 'sel', of: 'picked' as const, label: lang === 'ko' ? '선택한 글' : 'Selected text', items: [{ id: 'text', label: sel.slice(0, 80) }] }] : []),
      { id: 'picked', of: 'picked', label: lang === 'ko' ? '고른 참고문헌 2개' : '2 picked references', items: [{ id: 'r1', label: 'Attention Is All You Need' }, { id: 'r2', label: 'BERT' }] },
      { id: 'place', of: 'place', label: lang === 'ko' ? '읽을 목록' : 'Reading list', ref: 'Library / Reading list (id c7)', needs: ['document' as const] },
      { id: 'app', of: 'app', label: lang === 'ko' ? '서재 전체' : 'The whole library' },
    ]
  }, [lang])
  const suggestions = useMemo(() => () => [
    { label: lang === 'ko' ? '중복 찾기' : 'Find duplicates', prompt: 'Find the duplicates among the references in scope, by DOI, then by title and year.', shown: lang === 'ko' ? '중복 찾기' : 'Find duplicates' },
    { label: lang === 'ko' ? 'DOI로 채우기' : 'Fill from DOIs', prompt: async () => ({ prompt: 'Fill these from their DOIs.', context: [{ kind: 'text' as const, text: 'DOIs gathered by the page', label: 'DOIs' }] }) },
  ], [lang])
  const preview = useMemo(() => (card: PreviewCard, answer: unknown) => {
    w.__command.previews.push({ card, answer })
    setMarked(card.marks)
    return () => { w.__command.cleared++; setMarked([]) }
  }, [])
  const item = ITEMS[params.get('item') ?? ''] ?? undefined
  // (?pageview: a view tool of the page's: goes to a row (marks it), says what's shown)
  useLayoutEffect(() => (params.has('pageview') ? addPageView({ name: 'go_to', about: 'Go to a row of the list and show it.', params: { type: 'object', properties: { row: { type: 'string' } }, required: ['row'] },
    done: { en: 'Went to row {row}', ko: '행 {row}로 갔어요' }, run: (a) => { setMarked([String(a.row)]); return `Row ${String(a.row)} is shown, marked.` } }) : undefined), [])
  // (?openfirst: opened by the page as it starts, before askcat has said it's ready: pdfcat's reader left open)
  useLayoutEffect(() => { if (params.has('openfirst')) openCommand() }, [])
  // (?drivehere: as if the page had a DriveHost, so Attach is a menu (My files, this computer); its My files isn't answered here)
  useLayoutEffect(() => (params.has('drivehere') ? hostCame() : undefined), [])
  return (
    <div className="p-4 text-sm" style={params.has('pinned') ? { marginRight: 'var(--corecat-ask-pinned-width, 0px)' } : undefined}>
      {params.has('drivehost') && <DriveHost files={driveFiles} lang={lang} />}
      {params.has('drawer') && <Drawer open={drawer} onOpen={() => setDrawer(true)} onClose={() => setDrawer(false)} label="Menu">{() => <p className="p-4">The app's menu</p>}</Drawer>}
      <h1 className="mb-2 text-lg font-semibold">A page of an app</h1>
      <ul className="mb-4 flex flex-col gap-1" id="command-rows">
        {['r1', 'r2', 'g1'].map((id) => <li key={id} data-row={id} data-marked={marked.includes(id) ? '' : undefined} className={`rounded border px-2 py-1 ${marked.includes(id) ? 'border-[#6495ed] bg-[light-dark(#e3ebfb,#1e2940)]' : ''}`}>Row {id}</li>)}
      </ul>
      <input id="command-input" className="rounded border px-2 py-1" placeholder="A field of the page's" />
      <button type="button" id="command-close-code" className="ml-2 rounded border px-2 py-1" onClick={() => closeCommand()}>Close it</button>
      <button type="button" id="command-open-code" className="ml-2 rounded border px-2 py-1" onClick={() => openCommand({ scope: { id: 'found', of: 'picked', label: 'Search results (4)', items: [{ id: 'x', label: 'X' }] }, prompt: 'Tidy these' })}>Ask about the results</button>
      <Toaster />
      <CommandWindow app="pdfcat" ask={ask} lang={lang} item={item} scope={scope} suggestions={suggestions} preview={preview} account="ann" pinned={params.has('pinned')} refs={REFS}
        chat={params.get('chat') ?? undefined} said={params.has('said') ? [{ asked: 'Earlier, from the page', answer: 'Kept by the page.' }] : undefined}
        onOpen={(o) => w.__command.opened.push(o)} keep={params.has('keep')} shortcutIn={params.has('infields') ? 'fields' : undefined}
        onContinue={params.has('oncontinue') ? (c) => { w.__command.continued = c } : undefined}
        onChat={(c, lost) => { (w.__command.chats ??= []).push([c, !!lost]) }} />
    </div>
  )
}

// (the cat turned by set amounts, ?only=catturn: p = 0, .25, .5, .75, 1 (looking up and to its left, as at the window), the face
// ?face=, ?bare: no hat. With less motion asked each is drawn at its end at once)
export function CatTurnPage() {
  const params = useMemo(() => new URLSearchParams(location.search), [])
  const face = (params.get('face') ?? 'resting') as CatFace
  return (
    <div className="bg-background text-foreground flex gap-4 p-4">
      {[0, 0.25, 0.5, 0.75, 1].map((p) => (
        <figure key={p} className="m-0 text-center text-xs" data-turn-cell={p}>
          <AskCat face={face} size={150} item={params.has('bare') ? undefined : { at: 'head', svg: <path d="M30 26 L60 14 L90 26 L60 38 Z" fill="#1f6b3a" /> }} look={{ x: -p / 1.6, y: -0.55 }} />
          <figcaption>p = {p}</figcaption>
        </figure>
      ))}
    </div>
  )
}
