// createAsk (src/ask.ts) with a hub of its own, as the server's routes/ask.py answers (no browser):
// rolldown test/ask.test.ts --platform node --format esm -o test/dist-node/ask.test.mjs && node test/dist-node/ask.test.mjs
import { AskError, createAsk, type AskHub, type AskState } from '../src/ask'
import { answerSays, canDraw, viewDefaults, viewMissing, type View } from '../src/views'
import { PageToolError, servePageTools } from '../src/page-tools'

const failed: string[] = []
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed.push(what) }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// a server: run r1's answer grows each time it's read; it waits on a card once, until approved
const asked: { method: string; path: string; body?: unknown }[] = []
let listener: ((kind: string, data: unknown) => void) | null = null
let offs = 0
const parts = ['Hel', 'lo, ', '세계 😀', '!']
let read = 0, approved = false, stopped = false, undone = 0
const hub: AskHub = {
  async api(method, path, body) {
    asked.push({ method, path, body })
    if (method === 'GET' && path === '/api/bibcat/_ask') return { status: 200, body: { ready: true, model: 'tiny' } }
    if (method === 'POST' && path === '/api/bibcat/_ask') {
      if ((body as { prompt: string }).prompt === 'fail') return { status: 503, body: { detail: 'askcat is not on this server' } }
      return { status: 200, body: { run: 'r1', chat: 'c9' } }
    }
    const m = /^\/api\/bibcat\/_ask\/r1\?after=(\d+)&tafter=(\d+)$/.exec(path)
    if (method === 'GET' && m) {
      const after = Number(m[1])
      const whole = parts.slice(0, Math.min(++read, parts.length)).join('')
      const waits = read === 3 && !approved
      if (waits) read--
      return { status: 200, body: { at: after, text: whole.slice(after), tat: 0, thought: read === 1 ? 'hmm' : '', done: read >= parts.length && approved, card: waits ? { id: 'k1', text: 'Add?' } : null } }
    }
    if (method === 'POST' && path === '/api/bibcat/_ask/r1/approve') { approved = true; return { status: 200, body: { ok: true } } }
    if (method === 'GET' && path.startsWith('/api/bibcat/_ask/models')) return { status: 200, body: { default: 'm/b', models: [{ id: 'm/a', name: 'A', provider: 'P' }, { id: 'm/b', name: 'B', provider: 'P', default: true }, { nope: 1 }] } }
    if (method === 'GET' && path.startsWith('/api/bibcat/_ask/r3?')) return { status: 200, body: { at: 0, text: 'ok', done: true, model: { id: 'm/b', name: 'B' } } }
    if (method === 'GET' && path === '/api/bibcat/_ask/chats/c9') return { status: 200, body: [{ asked: 'q', answer: 'a', at: 1 }] }
    if (method === 'GET' && path === '/api/bibcat/_ask/chats/boom') throw new Error('offline')
    if (method === 'GET' && path.startsWith('/api/bibcat/_ask/r2?')) return { status: 200, body: { at: 0, text: 'ok', done: true, steps: [{ app: 'bibcat', id: 's1', label: 'Organize' }, { nope: 1 }, null] } }
    if (method === 'POST' && path === '/api/bibcat/_steps/s1/undo') return undone++ ? { status: 409, body: { detail: 'already-undone' } } : { status: 200, body: { done: 2, skipped: [], state: 'undone' } }
    if (method === 'POST' && path === '/api/bibcat/_steps/s1/redo') return { status: 200, body: { done: 2, skipped: [], state: 'done' } }
    if (method === 'POST' && path === '/api/bibcat/_ask/r1/stop') { stopped = true; return { status: 200, body: { ok: true } } }
    return { status: 404, body: { detail: 'no such run' } }
  },
  async upload(path, data, o) {
    asked.push({ method: 'PUT', path, body: o?.type })
    return o?.type === 'image/png' ? { status: 200, body: { file: `p${data.size}` } } : { status: 415, body: { detail: 'a picture: PNG, JPEG or WebP' } }
  },
  on(_kind, fn) { listener = fn; return () => { offs++; listener = null } },
}

const ask = createAsk('bibcat', { hub, every: 20 })
check(same(await ask.status(), { ready: true, model: 'tiny' }), 'status: the server\'s answer')

const run = ask.start({ prompt: 'What?', context: [{ kind: 'text', text: 'sel', label: 'Selection' }], lang: 'ko', keep: false })
check(same(asked.at(-1)?.body, { prompt: 'What?', context: [{ kind: 'text', text: 'sel', label: 'Selection' }], keep: false, lang: 'ko' }), 'start: the question as the route takes it')
const seen: AskState[] = []
for await (const s of run) {
  seen.push(s)
  if (s.card) {
    check(s.card.id === 'k1' && !s.done, 'a card it waits on: given, not done')
    await run.approve(s.card.id, 'once', 'go on')
    check(same(asked.at(-1), { method: 'POST', path: '/api/bibcat/_ask/r1/approve', body: { card: 'k1', say: 'once', words: 'go on' } }), 'approve: the card, the answer, the words')
  }
}
const last = seen.at(-1)!
check(last.text === 'Hello, 세계 😀!' && last.done && last.run === 'r1' && last.chat === 'c9', `the whole answer, read by where it got to (${JSON.stringify(last.text)})`)
check(seen[0]?.thought === 'hmm' && seen[0]?.text === 'Hel', 'its thought and its text as they come')
const afters = asked.filter((a) => a.method === 'GET' && a.path.includes('/r1?')).map((a) => /after=(\d+)/.exec(a.path)?.[1] ?? '')
check(afters[0] === '0' && afters.includes('3') && afters.includes('7'), `each read from where the last ended, in UTF-16 units (${afters.join(',')})`)
check(new Set(seen.map((s) => JSON.stringify([s.text, s.done, s.card]))).size === seen.length, 'nothing given twice that did not move on')
check(offs === 1 && listener === null, 'once done: no longer listening')
check(await run.chat === 'c9' && await run.run === 'r1', 'its run and chat')

// woken by the live event, not only every so often
read = 0; approved = true
const slow = createAsk('bibcat', { hub, every: 60_000 })
const r2 = slow.start({ prompt: 'again', chat: 'c9' })
check(same(asked.at(-1)?.body, { prompt: 'again', context: [], chat: 'c9', lang: 'en' }), 'on in the same chat')
const t0 = Date.now()
const it = r2[Symbol.asyncIterator]()
await it.next()
setTimeout(() => listener?.('ask', { app: 'bibcat', run: 'other' }), 10)
setTimeout(() => listener?.('head', { app: 'bibcat' }), 20)
setTimeout(() => listener?.('ask', { app: 'bibcat', run: 'r1' }), 30)
await it.next()
check(Date.now() - t0 < 2000, `woken by its own run's 'ask' event (${Date.now() - t0} ms)`)
await r2.stop()
check(stopped && asked.at(-1)?.path === '/api/bibcat/_ask/r1/stop', 'stop')
await it.return?.(undefined)

// failures
let err: unknown = null
try { for await (const _ of ask.start({ prompt: 'fail' })) { /* none */ } } catch (e) { err = e }
check(err instanceof AskError && err.status === 503 && err.message === 'askcat is not on this server', "a refusal: AskError with the server's words")
const pic = await ask.picture(new Blob([new Uint8Array(5)], { type: 'image/png' }), 'Region')
check(same(pic, { kind: 'picture', file: 'p5', label: 'Region' }), 'a picture: a context part')
err = null
try { await ask.picture(new Blob(['x'], { type: 'image/gif' })) } catch (e) { err = e }
check(err instanceof AskError && err.status === 415, 'a picture refused: AskError')
check(await ask.openInAskcat('c9') === 'https://askcat.ghyeok.com/#chat/c9', "askcat's page at the chat")
const back = ask.follow('r1', 'c9')
check(typeof back[Symbol.asyncIterator] === 'function' && await back.run === 'r1', 'a run followed again (after a reload)')

// 1.12.0: an answer to a card's view, and a chat's earlier turns
const r3 = ask.follow('r1', 'c9')
await r3.approve('k2', 'once', '', { books: ['b1'] })
check(same(asked.at(-1)?.body, { card: 'k2', say: 'once', words: '', answer: { books: ['b1'] } }), 'approve with an answer: { card, say, words, answer }, and never a view')
check(same(await ask.turns('c9'), [{ asked: 'q', answer: 'a', at: 1 }]) && await ask.turns('nope') === null && await ask.turns('boom') === null,
  "turns: the chat's earlier turns; null when askcat gives none or can't be reached")
const v: View = { v: 1, blocks: [
  { type: 'checks', id: 'a', rows: [{ id: 'x', text: 'X' }, { id: 'y', text: 'Y', on: false }] },
  { type: 'tree', id: 't', checks: true, nodes: [{ id: 'p', name: 'P', on: false, children: [{ id: 'k', name: 'K' }] }, { id: 'o', name: 'O' }] },
  { type: 'choice', id: 'c', label: 'C', options: [{ id: '1', text: 'one' }, { id: '2', text: 'two' }], required: true },
  { type: 'field', id: 'f', label: 'F', kind: 'text', value: 'hi' }] }
check(same(viewDefaults(v), { a: ['x'], t: ['o'], c: null, f: 'hi' }), 'viewDefaults: as the view stands (a node under one off: off)')
check(answerSays(v, { a: [], t: [] }) === 'no' && answerSays(v, { a: [], t: ['o'] }) === 'once', 'answerSays: nothing ticked is a no')
check(same(viewMissing(v, viewDefaults(v)), ['c']), 'viewMissing: a needed choice left empty')
check(canDraw(v) && !canDraw({ v: 2, blocks: v.blocks }) && !canDraw({ v: 1, blocks: [{ type: 'chart' }] }) && !canDraw(null),
  "canDraw: only a view this page knows (else the card's text)")

// 1.12.0: a run's steps, undone once and redone
let st: AskState | undefined
for await (const s of ask.follow('r2', 'c9')) st = s
check(same(st?.steps, [{ app: 'bibcat', id: 's1', label: 'Organize' }]), "a run's steps: as askcat gives them (anything else left out)")
check(same(await ask.undo(st!.steps![0]!), { done: 2, skipped: [], state: 'undone' }) && asked.at(-1)?.path === '/api/bibcat/_steps/s1/undo', "undo: at the app's own /_steps")
const again = await ask.undo('s1').catch((e: unknown) => e)
check(again instanceof AskError && again.status === 409 && again.message === 'already-undone', 'undone again: AskError 409 already-undone')
check((await ask.undo('s1', 'redo')).state === 'done', 'redo')
{ const q = ask.start({ prompt: 'Q', can: ['view', 'question'] }); q.run.catch(() => {}); q.chat.catch(() => {}); q.stop().catch(() => {}) }
const canBody = asked.filter((x) => x.method === 'POST' && (x.body as { prompt?: string } | undefined)?.prompt === 'Q').at(0)?.body as { can?: string[] } | undefined
check(same(canBody?.can, ['view', 'question']), 'start: what the page draws (can), when it says')

// 1.13.0: keep, files in a run's state, and tools this page answers
await ask.keep('c9').catch(() => {})
check(asked.some((x) => x.method === 'POST' && x.path === '/api/bibcat/_ask/keep' && same(x.body, { chat: 'c9' })), 'keep: POST _ask/keep {chat}')
{
  let tell: ((kind: string, data: unknown) => void) | null = null
  const posted: { path: string; body: unknown }[] = []
  const pageHub = { on: (_k: 'server', fn: (kind: string, data: unknown) => void) => { tell = fn; return () => { tell = null } },
    api: async (_m: string, path: string, body?: unknown) => { posted.push({ path, body }); return { status: 200, body: { ok: true } } } }
  const off = servePageTools('pdfcat', {
    tools: {
      compress: { card: (args) => ({ text: `Compress at ${args.level}`, marks: ['p1'] }), run: async (args, how) => ({ text: `done ${args.level} ${how.lang} ${JSON.stringify(how.answer)}` }) },
      fail: { run: () => { throw new PageToolError('bad-args', 'No.') } },
    },
    undo: (changes, direction) => ({ done: changes.length, skipped: [{ id: direction, why: 'x' }] }),
  }, { hub: pageHub })
  const settle = () => new Promise((r) => setTimeout(r, 20))
  tell!('page', { id: 'p1', what: 'card', tool: 'compress', args: { level: 2 }, lang: 'en' }); await settle()
  tell!('page', { id: 'p2', what: 'run', tool: 'compress', args: { level: 3 }, lang: 'ko', answer: { pages: ['a'] } }); await settle()
  tell!('page', { id: 'p3', what: 'run', tool: 'fail', args: {} }); await settle()
  tell!('page', { id: 'p4', what: 'undo', changes: [1, 2], direction: 'redo' }); await settle()
  tell!('page', { id: 'p5', what: 'run', tool: 'nope' }); await settle()
  tell!('head', { app: 'pdfcat' }); await settle()
  check(same(posted.map((p) => p.path), ['/api/pdfcat/_pages/p1', '/api/pdfcat/_pages/p2', '/api/pdfcat/_pages/p3', '/api/pdfcat/_pages/p4', '/api/pdfcat/_pages/p5']),
    "servePageTools: each of the server's asks answered at the app's _pages, nothing else")
  check(same(posted[0]!.body, { result: { text: 'Compress at 2', marks: ['p1'] } }) && same(posted[1]!.body, { result: { text: 'done 3 ko {"pages":["a"]}' } }),
    "a card and a run: the tool's answers, with the person's answer and the language")
  check(same(posted[2]!.body, { error: { code: 'bad-args', message: 'No.' } }) && (posted[4]!.body as { error: { code: string } }).error.code === 'no-tool',
    "a PageToolError: its code; a tool it hasn't: no-tool")
  check(same(posted[3]!.body, { result: { done: 2, skipped: [{ id: 'redo', why: 'x' }] } }), 'an undo: handed to the page')
  off()
  check(tell === null, 'stopped: no longer answering')
}

// 1.13.0: the models for a picker, the one chosen sent, which one answered
check(same(await ask.models(), { models: [{ id: 'm/a', name: 'A', provider: 'P', default: false, external: false }, { id: 'm/b', name: 'B', provider: 'P', default: true, external: false }], default: 'm/b' }),
  'models: the list (anything else left out) and the default')
{
  const none = createAsk('tabcat', { hub: { ...hub, api: async () => ({ status: 404, body: { detail: 'x' } }) } })
  const off = createAsk('tabcat', { hub: { ...hub, api: async () => { throw new Error('offline') } } })
  check(same(await none.models(), { models: [], default: null }) && same(await off.models(), { models: [], default: null }), 'models: none where askcat gives none, or offline')
}
{ const q = ask.start({ prompt: 'M', model: 'm/a' }); q.run.catch(() => {}); q.chat.catch(() => {}); q.stop().catch(() => {}) }
check((asked.filter((x) => x.method === 'POST' && (x.body as { prompt?: string } | undefined)?.prompt === 'M').at(0)?.body as { model?: string } | undefined)?.model === 'm/a',
  'start: the model chosen')
{ let m: AskState | undefined; for await (const s of ask.follow('r3', 'c9')) m = s; check(same(m?.model, { id: 'm/b', name: 'B' }), "a run's state: which model answers") }

console.log(failed.length ? `\n${failed.length} failed` : '\nall passed')
;(globalThis as unknown as { process: { exit: (n: number) => void } }).process.exit(failed.length ? 1 : 0)
