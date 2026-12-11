// The CSW Studio apps asking each other, whichever way there is (01_plan.md 3.3): the app's code doesn't know which.
//
//   const bibcat = await family.find('bibcat')    // the server's bus → a tab of it in this browser → its extension (protocol 1) → null
//   await bibcat?.ask('add', { works })           // its answer; FamilyError if it can't be had
//   family.answer('open', async (body, from) => ...)   // what this app answers, asked any of those ways
//
// On the server, an app's plugin may answer at once (with no page of it open); else a page of it, through its hub, answers (`answer`).
import { APPS, type AppName } from './apps'
import { hub, HubError } from './app'
import type { Asked, Hello } from './wire'

export type Way = 'server' | 'browser' | 'extension'

export class FamilyError extends Error {
  constructor(public reason: string, message: string) { super(message) }
}

export type Peer = {
  app: AppName
  /** how it's reached */
  via: Way
  /** what it answers, where that's known (the server's caps, its extension's hello) */
  caps: string[] | null
  /** `to`: through the server only, to the app's extension or pages (`at`), on one browser (`device`: its id, as the app's sync has it) */
  ask(type: string, body?: unknown, wait?: number, to?: { at?: 'page' | 'extension'; device?: string }): Promise<unknown>
}

type Answer = (body: unknown, from: string) => unknown | Promise<unknown>
const answers = new Map<string, Answer>()
let listening = false

type Runtime = { sendMessage?: (id: string, m: object, done: (a?: unknown) => void) => void; lastError?: unknown }
const runtime = () => (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime

/** Its extension's answer (protocol 1), or null in `wait` ms: not installed, or not one that lets this page ask */
function toExtension(id: string, m: object, wait = 800): Promise<unknown | null> {
  const r = runtime()
  if (!r?.sendMessage) return Promise.resolve(null)
  return new Promise((done) => {
    const t = setTimeout(() => done(null), wait)
    try { r.sendMessage!(id, m, (a) => { void r.lastError; clearTimeout(t); done(a ?? null) }) } catch { clearTimeout(t); done(null) }
  })
}

/** The extension IDs to try: a stand-in one given for trying things out (localStorage corecat:ext:<app>), then the store's */
const extensionsOf = (app: AppName) => {
  let tried = ''
  try { tried = localStorage.getItem(`corecat:ext:${app}`) ?? '' } catch { /* storage unavailable */ }
  return [...(tried ? [tried] : []), ...APPS[app].extensions]
}

export const family = {
  /** Another app, the first way there is; null: none (hide what would need it, or offer a file instead) */
  async find(app: AppName, { wait = 300 }: { wait?: number } = {}): Promise<Peer | null> {
    const s = hub.state.hub ? hub.state : await hub.ready()
    // 1. the server: it has that app (its plugin), and the bus is there
    if (s.server && s.apps[app]) return peer(app, 'server', s.apps[app] ?? null)
    // 2. a tab of it in this browser (its hub iframe answers)
    if (s.hub && await hub.call({ op: 'look', app, wait }).catch(() => false)) return peer(app, 'browser', null)
    // 3. its extension (family protocol 1)
    for (const id of extensionsOf(app)) {
      const hello = await toExtension(id, { type: 'hello' }) as Hello | null
      if (hello?.app === app) return { app, via: 'extension', caps: hello.caps ?? null, ask: async (type, body) => {
        const a = await toExtension(id, { type, ...(body && typeof body === 'object' ? body : { body }) }, 10_000)
        if (a === null) throw new FamilyError('timeout', `${app}'s extension did not answer`)
        return a
      } }
    }
    return null
  },

  /** What this app answers when another asks it `type` (any way: the bus, another tab); one answer each */
  answer(type: string, fn: Answer) {
    answers.set(type, fn)
    if (listening) return
    listening = true
    hub.on('ask', (a) => void answering(a)) // (listening only: the hub's put in by the app's own hub.ready(), with its options)
  },
}

function peer(app: AppName, via: 'server' | 'browser', caps: string[] | null): Peer {
  return {
    app, via, caps,
    async ask(type, body, wait, to) {
      try {
        return await hub.call({ op: 'ask', to: app, type, body, via, wait, ...to }, (wait ?? 10_000) + 2000)
      } catch (e) {
        throw new FamilyError(e instanceof HubError ? e.reason ?? 'refused' : 'refused', e instanceof Error ? e.message : String(e))
      }
    },
  }
}

async function answering(a: Asked) {
  const fn = answers.get(a.type)
  if (!fn) return // (not this page's to answer: another tab of the app may; the asker waits for the first that does)
  try {
    const body = await fn(a.body, a.from)
    await hub.call({ op: 'reply', ask: a, body })
  } catch (e) {
    await hub.call({ op: 'reply', ask: a, error: e instanceof Error ? e.message : String(e) }).catch(() => {})
  }
}
