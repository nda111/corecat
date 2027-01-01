// Asking askcat from an app's page (1.10.0): through the hub, at the app's own /api/<app>/_ask (see the server's routes/ask.py).
//
//   const ask = createAsk('bibcat')
//   await ask.status()                              { ready: true, model } | { ready: false, why: 'none' | 'off' | 'account' | 'no-model' }
//   const run = ask.start({ prompt, context: [{ kind: 'text', text: sel, label: 'Selection' }], lang: 'ko' })
//   for await (const s of run) { s.text; s.thought; s.doing; s.card; s.done; s.error }   each time it moves on: the whole answer so far
//   await run.approve(s.card.id, 'once' | 'no', words?, answer?)   the person's answer to the card it waits on (a change: always
//                                                   asked); answer (1.12.0): to the card's view, { [block id]: value } (views.ts)
//   await ask.turns(chat)                           the chat's earlier turns [{asked, answer, at}] (1.12.0; null: askcat gives none)
//   run.stop()
//   s.steps                                         (1.12.0) what its tools did as one step each, to undo at once: [{app, id, label}]
//   await ask.undo(step, 'undo' | 'redo')           { done, skipped: [{id, why}], state }: only a step of this app's (else 404)
//   ask.start({ prompt: 'and in short?', chat: run.chat })   on in the same chat (run.chat: once started)
//   await ask.picture(blob)                         { kind: 'picture', file }: a picture for the context
//   await ask.openInAskcat(chat)                    askcat's page at the chat (askcat.ghyeok.com, or the server's own site's)
//   await ask.models()                              (1.13.0) { models: [{ id, name, provider, default }], default }: the models that can
//                                                   answer here, for a picker ([] where askcat gives none); ask.start({ ..., model: id })
//   s.model                                         (1.13.0) { id, name }: which model answers, once askcat says
//
// A run is read on each live 'ask' event for it, and every 1.5 s as well while it isn't done; the text by where it got to (a reload of
// the page can read a run again from the start: `ask.follow(run)`).
import { hub as theHub } from './app'
import type { AppName } from './apps'
import { appOrigin } from './site'
import type { View, ViewAnswer } from './views'

/** `ref` (1.13.0, on any part): the app's own words for what it is (dbcat: its path and id), for the model to name it by */
export type AskPart = (
  | { kind: 'text'; text: string; label?: string; source?: { title?: string; url?: string } }
  | { kind: 'picture'; file: string; label?: string }
  | { kind: 'file'; node: string; pages?: number[]; label?: string }
  | { kind: 'tabs'; tabs: { title: string; url: string }[]; label?: string }
  | AskScopePart
) & { ref?: string }

/** What the person is looking at (1.13.0), by reference, not its contents: the model reads what it needs with the app's tools.
 *  of: what is picked; else the place open (a collection, a folder, a PDF); else the whole app. items: 50 at most, `more` past them */
export type AskScopePart = { kind: 'scope'; of: 'picked' | 'place' | 'app'; label: string; items?: { id: string; label: string }[]; more?: number }

export type AskStatus = { ready: true; model?: string } | { ready: false; why: 'none' | 'off' | 'account' | 'no-model' | (string & {}) }

/** What a run waits on the person for: a change, said exactly as it will be done ('change'), or a model's question ('question',
 * 1.12.0: answering it runs nothing). `view`: a form to narrow it with or answer it in (drawn when the page can; else `text`) */
export type AskCard = {
  id: string; kind?: 'change' | 'question'; text?: string; name?: string; view?: View | null
  /** (1.13.0, askcat's) the app and tool the change is of (not prefixed), its arguments, and the ids of what it would change (the
   *  tool's card's marks), for the app's page to mark them where they are */
  app?: string; tool?: string; args?: Record<string, unknown>; marks?: string[]
  /** (1.13.0, askcat's) its tool is kind 'lasting': what it does can't be undone (the card says so) */
  lasting?: boolean
  /** (1.13.0, askcat's) the changes a run gathered, as one card (views.batch): Apply all, Apply selected, Discard; `count`: how many */
  batch?: boolean; count?: number
  /** (1.13.0, askcat's: views.batch_steps) its steps, in order, for the card's timeline: each its words, kind, summary, how many, and its blocks of the view */
  steps?: { label: string; kind?: 'change' | 'add' | 'delete' | 'lasting' | 'outside'; summary?: string; count?: number; blocks: string[] }[]
  /** (1.13.0, askcat's) small changes done at once already in this run: shown done, above the steps asked about (as AskState's, or a list) */
  applied?: unknown
  [k: string]: unknown
}

/** An earlier turn of a chat, as askcat gives it */
export type AskTurn = { asked: string; answer: string; at?: number; id?: string }

/** What a tool did as one step (1.12.0: the server's steps.py), as askcat gives it with the run: undone at once, and redone */
export type AskStep = { app: string; id: string; label?: string; labels?: Partial<Record<'en' | 'ko', string>>; at?: number }
/** state 'partly' (1.13.0): some of it undone and some not; undo and redo both go on with what's left of each */
export type AskUndone = { done: number; skipped: { id: string; why: string }[]; state: 'done' | 'undone' | 'partly' }

/** A run as it stands: the whole answer so far */
/** (1.13.0, askcat's) A change done at once (a tool of kind 'light', from the person's own window), as the run's answer or a card tells of it */
export type AskApplied = { label: string; kind?: 'change' | 'add' | 'delete' | 'lasting' | 'outside'; summary?: string; count?: number }
const itemsOf = (x: unknown[]): AskApplied[] => x.filter((a): a is AskApplied => !!a && typeof a === 'object' && typeof (a as AskApplied).label === 'string').slice(0, 200)
/** askcat's `applied`: a list of them, or {items?, text?: [each change's first line], count?, line?, steps?} */
export function appliedOf(x: unknown): { items: AskApplied[]; line: string; count: number; steps: unknown[] } | null {
  if (Array.isArray(x)) return x.length ? { items: itemsOf(x), line: '', count: itemsOf(x).reduce((k, a) => k + (a.count ?? 1), 0), steps: [] } : null
  if (!x || typeof x !== 'object') return null
  const o = x as { items?: unknown; text?: unknown; count?: unknown; line?: unknown; steps?: unknown }
  const items: AskApplied[] = Array.isArray(o.items) ? itemsOf(o.items)
    : Array.isArray(o.text) ? o.text.filter((t): t is string => typeof t === 'string').slice(0, 200).map((t) => ({ label: '', kind: 'change' as const, summary: t })) : []
  const count = typeof o.count === 'number' ? o.count : items.reduce((k, a) => k + (a.count ?? 1), 0)
  return count || items.length ? { items, line: typeof o.line === 'string' ? o.line : '', count, steps: Array.isArray(o.steps) ? o.steps : [] } : null
}

export type AskState = {
  run: string
  chat: string
  text: string
  thought: string
  done: boolean
  doing?: unknown
  card?: AskCard | null
  error?: string
  /** its tools' steps (1.12.0), the first first */
  steps?: AskStep[]
  /** (1.13.0, askcat's) the small changes it did at once, without a card: what, how many, askcat's line for them (their step is in `steps`) */
  applied?: { items: AskApplied[]; line: string; count: number }
  /** (1.13.0) what the page's view tools did (askcat's done lines: no Undo, nothing was changed) */
  viewed?: { tool: string; text: string }[]
  /** (1.13.0) the turn this run is, in its chat (for going back to before it), and the effort it's asked with */
  turn?: string
  effort?: AskEffort
  /** (1.13.0, askcat's) files the run's tools gave back (an export), each of an app's storage */
  files?: { app?: string; node: string; name?: string; type?: string }[]
  /** (1.13.0) which model answers, once askcat says: the one chosen, or its default standing in */
  model?: { id: string; name: string }
  /** the provider's own fields, as it gave them */
  raw: Record<string, unknown>
}

/** What the asking page can draw besides words and plain cards (1.12.0): 'view', a change's view (a form to narrow it); 'question', a
 *  model's question. askcat asks only what the page says it can; AskBox says both. */
export type AskCan = 'view' | 'question'
/** model (1.13.0): one of models()' ids, the person's choice; askcat's default where it can't */
/** skill (1.13.0): one of skills()' run, with what was typed after it (prompt: the field as shown, "/name input") */
export type AskOptions = { prompt: string; context?: AskPart[]; chat?: string; keep?: boolean; lang?: 'en' | 'ko'; can?: AskCan[]; model?: string; skill?: { name: string; input?: string }; effort?: AskEffort; /** (1.13.0) the page's view tools for it (else those added with addPageView) */ page?: AskPageView[] }
/** How hard a model thinks (1.13.0), for one that takes it (AskModel.effort) */
export type AskEffort = 'low' | 'medium' | 'high'
/** (1.13.0) What going back to before a turn would do: the turns gone, and the steps it and those after applied, newest first */
export type AskRewindView = { removed: number; steps: { id: string; app: string; label: string; kind?: string; at?: number; undoable: boolean }[] }
export type AskRewound = { removed: number; undone: string[]; failed: { id: string; why: string }[]; restore: string }
/** What a skill needs of the window's context (1.13.0): an app's scope says which it gives */
export type AskNeed = 'document' | 'page' | 'selection' | 'items'
/** (1.13.0) A skill for the window's "/" menu: a saved prompt over the apps' tools (askcat's, an app's built-in, or one received).
 *  title and about in the language asked; apps: where it shows ([]: everywhere); app_of: the app it came with */
export type AskSkill = { name: string; title: string; about: string; apps: string[]; needs: AskNeed | null; pinned: boolean; source: 'builtin' | 'mine' | 'received'; app_of: string | null }
/** A model that can answer here (1.13.0) */
/** A model to ask with. `external`: it runs outside this server (a provider's API), so what's asked goes there */
/** (1.13.0) One of the account's chats, for the window's history: `app`, the app it was begun in (null: askcat's own page); `updated`, ms */
export type AskChatInfo = { id: string; title: string; app: string | null; updated: number | null }

export type AskModel = { id: string; name: string; provider: string; default: boolean; external: boolean; locked?: boolean; reason?: string; effort?: AskEffort[]; /** (1.13.0) where it runs: this server's, or a connected company's (`provider`) */ group?: 'server' | 'cloud' }
/** (1.13.0) A known provider not connected yet: how it's connected (an API key, or signing in), and where in askcat's page (a hash path) */
export type AskOtherProvider = { provider: string; name: string; how: 'key' | 'signin'; connect: string }

/** (1.13.0) The page's language: its <html lang>, else the browser's (ko…: 'ko', else 'en'): what's asked in when the app says none
 *  (it was always English before, so cards came in English in an app that didn't say: askcat's finding) */
export const pageLang = (): 'en' | 'ko' => {
  const said = globalThis.document?.documentElement?.lang || globalThis.navigator?.language || ''
  return said.toLowerCase().startsWith('ko') ? 'ko' : 'en'
}

export class AskError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

/** What createAsk needs of the hub (the page's own: `hub`; another, in a test) */
export type AskHub = {
  api(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }>
  upload(path: string, data: Blob, options?: { type?: string }): Promise<{ status: number; body: unknown }>
  on(kind: 'server', fn: (kind: string, data: unknown) => void): () => void
}

export type AskRun = AsyncIterable<AskState> & {
  /** the run's id, and its chat's, once started */
  readonly run: Promise<string>
  readonly chat: Promise<string>
  /** the state now (null: not started yet) */
  readonly state: AskState | null
  approve(card: string, say: 'once' | 'no', words?: string, answer?: ViewAnswer): Promise<void>
  stop(): Promise<void>
}

const EFFORTS: AskEffort[] = ['low', 'medium', 'high']

// ---------- the page's own view tools (1.13.0) ----------
/** A view tool of the page's: it only changes what's shown (goes to, scrolls, zooms, opens, finds, selects, filters), never the
 *  person's data, so askcat runs it at once: no card, no undo step, a done line ("Went to figure 3"). The page runs it and says, in a
 *  few words or a little JSON, what's shown now. Its going somewhere should be the page's own navigation (its router's history), so
 *  Back goes back to where it was. A change to data is never one of these: it's the app's tool (light, or a card). Only the person's
 *  own page offers them, while it's open: never an outside program.
 *    name: a-z, 0-9, _ (the model sees page_<name>); about: what it does, in English, one line; params: its arguments as JSON
 *    Schema; done: the done line, its {args} filled ({en, ko}: else about's words) */
export type AskPageView = { name: string; about: string; params?: Record<string, unknown>; done?: string | Partial<Record<'en' | 'ko', string>> }
export type AskPageViewTool = AskPageView & { run: (args: Record<string, unknown>) => unknown | Promise<unknown> }
const pageViews = new Map<string, AskPageViewTool>()
/** A view tool of this page's, offered with every question asked from it till the function given back is called */
export function addPageView(tool: AskPageViewTool): () => void {
  pageViews.set(tool.name, tool)
  return () => { if (pageViews.get(tool.name) === tool) pageViews.delete(tool.name) }
}
const declared = (): AskPageView[] => [...pageViews.values()].map(({ name, about, params, done }) => ({ name, about, ...(params && { params }), ...(done && { done }) }))
const PAGE_WAIT = 15_000
const stepsOf = (v: unknown[]): AskStep[] =>
  v.filter((x): x is AskStep => !!x && typeof x === 'object' && typeof (x as AskStep).app === 'string' && typeof (x as AskStep).id === 'string')

const filesOf = (v: unknown[]) => v.filter((x): x is { app?: string; node: string; name?: string; type?: string } =>
  !!x && typeof x === 'object' && typeof (x as { node?: unknown }).node === 'string')

const modelOf = (v: unknown): { id: string; name: string } | null => {
  const m = v as { id?: unknown; name?: unknown } | null
  return m && typeof m === 'object' && typeof m.id === 'string' && m.id ? { id: m.id, name: typeof m.name === 'string' && m.name ? m.name : m.id } : null
}

const detail = (body: unknown) => (body && typeof body === 'object' && 'detail' in body ? String((body as { detail: unknown }).detail) : '')

export function createAsk(app: AppName | (string & {}), options: { hub?: AskHub; every?: number } = {}) {
  const hub: AskHub = options.hub ?? (theHub as unknown as AskHub)
  const every = options.every ?? 1500
  const base = `/api/${app}/_ask`

  async function call(method: string, path: string, body?: unknown) {
    const r = await hub.api(method, path, body)
    if (r.status >= 400) throw new AskError(r.status, detail(r.body) || `asking failed (${r.status})`)
    return r.body as Record<string, unknown>
  }

  async function status(): Promise<AskStatus> {
    return await call('GET', base) as AskStatus
  }

  /** A run followed: `started` gives its run and chat (a new question's, or one started before) */
  function follow(started: Promise<{ run: string; chat: string }>, lang: 'en' | 'ko' = pageLang()): AskRun {
    let state: AskState | null = null
    let woke: (() => void) | null = null
    let stopped = false
    const wake = () => { const w = woke; woke = null; w?.() }
    const ids = started
    ids.catch(() => {}) // (said through the iterator; not an unhandled rejection meanwhile)
    const off = hub.on('server', (kind, data) => {
      if (kind !== 'ask') return
      const d = data as { app?: string; run?: string } | null
      void ids.then((s) => { if (!d?.run || d.run === s.run) wake() }, () => {})
    })

    // (the run's calls to the page's view tools, each run here once, its answer sent back)
    const ran = new Set<string>(), argsOf = new Map<string, Record<string, unknown>>()
    // (a done line in the window's language (the user's finding: "Went there" in a Korean page): the page's own words for it, its
    // arguments filled in, as this page ran it; else askcat's, unless it's English in a Korean page: then a plain Korean one)
    const doneLine = (tool: string, text: string) => {
      const name = tool.replace(/^page_/, ''), t = pageViews.get(name), args = argsOf.get(name) ?? {}
      const words = typeof t?.done === 'string' ? (lang === 'en' ? t.done : undefined) : t?.done?.[lang]
      if (words) return words.replace(/\{(\w+)\}/g, (_, k: string) => (args[k] === undefined ? '' : String(args[k])))
      return lang === 'ko' && !/[가-힣]/.test(text) ? '이동했어요' : text
    }
    function answerPage(run: string, calls: unknown) {
      for (const c of Array.isArray(calls) ? calls : []) {
        const call = c as { id?: unknown; name?: unknown; args?: unknown } | null
        if (!call || typeof call.id !== 'string' || ran.has(call.id)) continue
        ran.add(call.id)
        if (typeof call.name === 'string') argsOf.set(call.name.replace(/^page_/, ''), call.args && typeof call.args === 'object' ? call.args as Record<string, unknown> : {})
        const tool = typeof call.name === 'string' ? pageViews.get(call.name.replace(/^page_/, '')) : undefined
        void (async () => {
          let body: Record<string, unknown>
          try {
            if (!tool) throw new Error(`this page has no ${String(call.name)} now`)
            const result = await Promise.race([Promise.resolve(tool.run(call.args && typeof call.args === 'object' ? call.args as Record<string, unknown> : {})),
              new Promise((_, no) => setTimeout(() => no(new Error('the page took too long')), PAGE_WAIT))])
            body = { id: call.id, ok: true, ...(result !== undefined && { result: typeof result === 'string' ? result.slice(0, 4000) : result }) }
          } catch (e) {
            body = { id: call.id, ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 500) }
          }
          await hub.api('POST', `${base}/${encodeURIComponent(run)}/page`, body).catch(() => {})
          wake()
        })()
      }
    }

    async function read(run: string, chat: string): Promise<AskState> {
      const before = state ?? { run, chat, text: '', thought: '', done: false, raw: {} }
      const r = await call('GET', `${base}/${encodeURIComponent(run)}?after=${before.text.length}&tafter=${before.thought.length}`)
      const at = typeof r.at === 'number' ? r.at : before.text.length
      const tat = typeof r.tat === 'number' ? r.tat : before.thought.length
      answerPage(run, r.page_calls)
      return {
        run, chat,
        text: before.text.slice(0, at) + (typeof r.text === 'string' ? r.text : ''),
        thought: before.thought.slice(0, tat) + (typeof r.thought === 'string' ? r.thought : ''),
        done: !!r.done,
        doing: r.doing,
        card: (r.card ?? null) as AskCard | null,
        ...(typeof r.error === 'string' && r.error ? { error: r.error } : {}),
        ...((Array.isArray(r.steps) || appliedOf(r.applied)?.steps.length) && {
          steps: stepsOf([...(Array.isArray(r.steps) ? r.steps : []), ...(appliedOf(r.applied)?.steps ?? [])].filter((x, i, all) =>
            !(x && typeof x === 'object' && all.findIndex((y) => !!y && typeof y === 'object' && (y as { id?: unknown }).id === (x as { id?: unknown }).id) !== i))),
        }),
        ...(appliedOf(r.applied) && { applied: (({ items, line, count }) => ({ items, line, count }))(appliedOf(r.applied)!) }),
        ...(Array.isArray(r.files) && { files: filesOf(r.files) }),
        ...(typeof r.turn === 'string' && r.turn && { turn: r.turn }),
        ...(Array.isArray(r.viewed) && { viewed: (r.viewed as unknown[]).filter((x): x is { tool: string; text: string } => !!x && typeof x === 'object' && typeof (x as { text?: unknown }).text === 'string')
          .map((x) => ({ tool: typeof x.tool === 'string' ? x.tool : '', text: doneLine(typeof x.tool === 'string' ? x.tool : '', x.text) })) }),
        ...(EFFORTS.includes(r.effort as AskEffort) && { effort: r.effort as AskEffort }),
        ...(modelOf(r.model) && { model: modelOf(r.model)! }),
        raw: r,
      }
    }

    const iterate = async function* (): AsyncGenerator<AskState> {
      try {
        const { run, chat } = await ids
        let last = ''
        for (;;) {
          state = await read(run, chat)
          const seen = JSON.stringify([state.text.length, state.thought.length, state.done, state.doing, state.card, state.error, state.steps?.length, state.applied?.count, state.viewed?.length])
          if (seen !== last) { last = seen; yield state }
          if (state.done || state.error || stopped) return
          await new Promise<void>((done) => { woke = done; setTimeout(wake, every) })
        }
      } finally {
        off()
      }
    }

    // (a start refused rejects these as well as the iteration; one nobody waits on isn't an unhandled rejection in the page: 1.13.0)
    const runId = ids.then((s) => s.run), chatId = ids.then((s) => s.chat)
    runId.catch(() => {}); chatId.catch(() => {}); ids.catch(() => {})
    return {
      [Symbol.asyncIterator]: iterate,
      run: runId,
      chat: chatId,
      get state() { return state },
      async approve(card, say, words = '', answer) {
        const { run } = await ids
        await call('POST', `${base}/${encodeURIComponent(run)}/approve`, { card, say, words, ...(answer && { answer }) })
        wake()
      },
      async stop() {
        stopped = true
        const { run } = await ids
        await call('POST', `${base}/${encodeURIComponent(run)}/stop`)
        wake()
      },
    }
  }

  function start(o: AskOptions): AskRun {
    const body = { prompt: o.prompt, context: o.context ?? [], ...(o.chat && { chat: o.chat }), ...(o.keep === false && { keep: false }), lang: o.lang ?? pageLang(), ...(o.can && { can: [...o.can] }), ...(o.model && { model: o.model }), ...(o.skill && { skill: { name: o.skill.name, input: o.skill.input ?? '' } }), ...(o.effort && { effort: o.effort }), ...((o.page ?? declared()).length && { page: o.page ?? declared() }) }
    return follow(call('POST', base, body).then((r) => ({ run: String(r.run), chat: String(r.chat ?? '') })), body.lang)
  }

  async function picture(blob: Blob, label?: string): Promise<Extract<AskPart, { kind: 'picture' }>> {
    const r = await hub.upload(`${base}/files`, blob, { type: blob.type })
    if (r.status >= 400) throw new AskError(r.status, detail(r.body) || `the picture was not taken (${r.status})`)
    return { kind: 'picture', file: String((r.body as { file: unknown }).file), ...(label && { label }) }
  }

  /** (1.13.0) A plan's models locked till askcat's page is opened once in this browser: askcat's tiny /unlock/ page, in a hidden
   *  frame (askcat is the same site as every app, so it has askcat's own storage), does what opening it would and says whether it
   *  could ({askcat: 'unlock', unlocked}). Only that frame's own message, from askcat's address, is heard; none in 10 s: false. One
   *  at a time: asked again while it's at it, the same answer */
  let unlocking: Promise<boolean> | null = null
  function unlock(): Promise<boolean> {
    if (unlocking) return unlocking
    if (typeof document === 'undefined') return Promise.resolve(false)
    unlocking = (async () => {
      const at = await appOrigin('askcat')
      return await new Promise<boolean>((done) => {
        const frame = document.createElement('iframe')
        frame.hidden = true; frame.tabIndex = -1; frame.setAttribute('aria-hidden', 'true'); frame.title = 'askcat'
        const end = (ok: boolean) => { clearTimeout(timer); removeEventListener('message', heard); frame.remove(); done(ok) }
        const heard = (e: MessageEvent) => {
          if (e.origin !== at || e.source !== frame.contentWindow) return
          const d = e.data as { askcat?: unknown; unlocked?: unknown } | null
          if (d && d.askcat === 'unlock') end(d.unlocked === true)
        }
        const timer = setTimeout(() => end(false), 10_000)
        addEventListener('message', heard)
        frame.src = `${at}/unlock/`
        document.body.appendChild(frame)
      })
    })().catch(() => false).finally(() => { unlocking = null })
    return unlocking
  }

  async function openInAskcat(chat?: string): Promise<string> {
    return `${await appOrigin('askcat')}/${chat ? `#chat/${encodeURIComponent(chat)}` : ''}`
  }

  /** A chat's earlier turns (only the account's own, begun from this app's box): null when askcat gives none, or can't be reached */
  async function turns(chat: string): Promise<AskTurn[] | null> {
    try {
      const r = await hub.api('GET', `${base}/chats/${encodeURIComponent(chat)}`)
      return r.status < 400 && Array.isArray(r.body) ? (r.body as AskTurn[]) : null
    } catch {
      return null
    }
  }

  /** A chat asked with keep: false kept after all (1.13.0), to go on with in askcat's own page: askcat's id for it (AskError 404: gone) */
  async function keep(chat: string): Promise<string> {
    const r = await call('POST', `${base}/keep`, { chat })
    return String(r.chat)
  }

  /** The account's recent chats (1.13.0), this app's first, for the window's history: [] where askcat gives none, or can't be reached */
  async function chats(q?: string): Promise<AskChatInfo[]> {
    try {
      const r = await hub.api('GET', `${base}/chats${q ? `?q=${encodeURIComponent(q)}` : ''}`)
      const b = r.body as { chats?: unknown } | null
      if (r.status >= 400 || !b || !Array.isArray(b.chats)) return []
      return b.chats.filter((x): x is AskChatInfo => !!x && typeof x === 'object' && typeof (x as AskChatInfo).id === 'string')
        .map((x) => ({ id: x.id, title: typeof x.title === 'string' ? x.title : '', app: typeof x.app === 'string' ? x.app : null, updated: typeof x.updated === 'number' ? x.updated : null }))
    } catch { return [] }
  }

  /** (1.13.0) The skills for the window's "/" menu, as askcat orders them (pinned, then the recently used), those fitting what the
   *  context gives (`needs`), found by `q`: [] where askcat gives none, or can't be reached */
  async function skills(o: { needs?: AskNeed[]; q?: string; lang?: 'en' | 'ko' } = {}): Promise<AskSkill[]> {
    try {
      const qs = new URLSearchParams({ lang: o.lang ?? pageLang(), ...(o.needs?.length && { needs: o.needs.join(',') }), ...(o.q && { q: o.q }) })
      const r = await hub.api('GET', `${base}/skills?${qs}`)
      const b = r.body as { skills?: unknown } | null
      if (r.status >= 400 || !b || !Array.isArray(b.skills)) return []
      return b.skills.filter((x): x is AskSkill => !!x && typeof x === 'object' && typeof (x as AskSkill).name === 'string')
        .map((x) => ({ name: x.name, title: typeof x.title === 'string' && x.title ? x.title : x.name, about: typeof x.about === 'string' ? x.about : '',
          apps: Array.isArray(x.apps) ? x.apps.filter((a): a is string => typeof a === 'string') : [], needs: typeof x.needs === 'string' ? x.needs : null,
          pinned: x.pinned === true, source: x.source === 'builtin' || x.source === 'received' ? x.source : 'mine', app_of: typeof x.app_of === 'string' ? x.app_of : null }))
    } catch { return [] }
  }

  /** (1.13.0) Going back in a chat to before one of its turns (its id, or its 0-based index among turns()'): what it would do; then
   *  done, the steps in `undo` undone first (only those undoable); then undone again (`restore`, what rewind gave). The person's own,
   *  from their page: AskError as askcat says (404: no such chat or turn; 409: the chat went on since) */
  async function rewindView(chat: string, turn: string | number): Promise<AskRewindView> {
    const r = await call('GET', `${base}/chats/${encodeURIComponent(chat)}/rewind?turn=${encodeURIComponent(String(turn))}`)
    const steps = Array.isArray(r.steps) ? r.steps : []
    return {
      removed: typeof r.removed === 'number' ? r.removed : 0,
      steps: steps.filter((x): x is AskRewindView['steps'][number] => !!x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string')
        .map((x) => ({ id: x.id, app: typeof x.app === 'string' ? x.app : app, label: typeof x.label === 'string' ? x.label : '', ...(typeof x.kind === 'string' && { kind: x.kind }),
          ...(typeof x.at === 'number' && { at: x.at }), undoable: x.undoable === true })),
    }
  }
  async function rewind(chat: string, turn: string | number, undo: string[] = []): Promise<AskRewound> {
    const r = await call('POST', `${base}/chats/${encodeURIComponent(chat)}/rewind`, { turn: String(turn), undo })
    return { removed: typeof r.removed === 'number' ? r.removed : 0, undone: Array.isArray(r.undone) ? r.undone.filter((x): x is string => typeof x === 'string') : [],
      failed: Array.isArray(r.failed) ? (r.failed as AskRewound['failed']).filter((x) => !!x && typeof x.id === 'string') : [], restore: typeof r.restore === 'string' ? r.restore : '' }
  }
  async function restore(chat: string, token: string): Promise<void> {
    await call('POST', `${base}/chats/${encodeURIComponent(chat)}/rewind/restore`, { restore: token })
  }

  /** The models that can answer here (1.13.0), for a picker: none where askcat gives none, or can't be reached */
  async function models(lang?: 'en' | 'ko'): Promise<{ models: AskModel[]; default: string | null; others?: AskOtherProvider[] }> {
    try {
      const r = await hub.api('GET', `${base}/models${lang ? `?lang=${lang}` : ''}`)
      const b = r.body as { models?: unknown; default?: unknown; others?: unknown } | null
      if (r.status >= 400 || !b || !Array.isArray(b.models)) return { models: [], default: null }
      const list = b.models.filter((m): m is AskModel => !!m && typeof m === 'object' && typeof (m as AskModel).id === 'string' && typeof (m as AskModel).name === 'string')
        .map((m) => ({ id: m.id, name: m.name, provider: typeof m.provider === 'string' ? m.provider : '', default: m.default === true, external: m.external === true, ...(m.locked === true && { locked: true, reason: typeof m.reason === 'string' ? m.reason : '' }),
          ...(Array.isArray(m.effort) && m.effort.some((e) => EFFORTS.includes(e)) && { effort: EFFORTS.filter((e) => m.effort!.includes(e)) }),
          group: m.group === 'server' || m.group === 'cloud' ? m.group : m.external === true ? 'cloud' as const : 'server' as const }))
      const others = (Array.isArray(b.others) ? b.others : []).filter((o): o is AskOtherProvider => !!o && typeof o === 'object' && typeof (o as AskOtherProvider).name === 'string'
        && typeof (o as AskOtherProvider).connect === 'string' && /^[a-z0-9][a-z0-9/_-]{0,99}$/.test((o as AskOtherProvider).connect))
        .map((o) => ({ provider: typeof o.provider === 'string' ? o.provider : o.name, name: o.name, how: o.how === 'signin' ? 'signin' as const : 'key' as const, connect: o.connect }))
      const def = typeof b.default === 'string' && list.some((m) => m.id === b.default) ? b.default : list.find((m) => m.default)?.id ?? null
      return { models: list, default: def, ...(others.length && { others }) }
    } catch {
      return { models: [], default: null }
    }
  }

  /** A step of this app's undone, or redone (1.12.0): once each (AskError 409: 'already-undone', 'already-done' or 'busy') */
  async function undo(step: AskStep | string, direction: 'undo' | 'redo' = 'undo'): Promise<AskUndone> {
    const id = typeof step === 'string' ? step : step.id
    return await call('POST', `/api/${app}/_steps/${encodeURIComponent(id)}/${direction}`) as unknown as AskUndone
  }

  return { status, start, follow: (run: string, chat = '') => follow(Promise.resolve({ run, chat })), picture, openInAskcat, unlock, turns, chats, undo, keep, models, skills, rewindView, rewind, restore }
}

export type Ask = ReturnType<typeof createAsk>
