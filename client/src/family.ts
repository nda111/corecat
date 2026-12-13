// The CSW Studio apps asking each other, whichever way there is (01_plan.md 3.3): the app's code doesn't know which.
//
//   const bibcat = await family.find('bibcat')    // the server's bus → a tab of it in this browser → its extension (protocol 1) → null
//   await bibcat?.ask('add', { works })           // its answer; FamilyError if it can't be had
//                                                 (found by the server, but none of its pages open: FamilyError 'nobody', at once)
//   family.answer('open', async (body, from) => ...)   // what this app answers, asked any of those ways
//
// On the server, an app's plugin may answer at once (with no page of it open); else a page of it, through its hub, answers (`answer`).
//
// Its extension is asked straight from *.ghyeok.com (externally_connectable). At a server's own site (another domain), through the
// connection script the extension puts in that site's pages once the user allows it there (see @corecat/extension/sites):
//   await family.extension('tabcat')   { state: 'ready' | 'needs-allow' | 'none' }: 'needs-allow', installed but not allowed here
//   family.allow('tabcat')             its window asking to allow this site (from a click)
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

/** Its extension through the connection script it put in this site's pages (the bridge), or null in `wait` ms: none here */
function viaBridge(app: AppName, m: object, wait = 800): Promise<unknown | null> {
  if (typeof window === 'undefined') return Promise.resolve(null)
  return new Promise((done) => {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
    const heard = (e: MessageEvent) => {
      const d = e.data as { corecat?: string; app?: string; id?: string; answer?: unknown } | null
      if (e.source !== window || e.origin !== location.origin || d?.corecat !== 'family-answer' || d.app !== app || d.id !== id) return
      clearTimeout(t); removeEventListener('message', heard); done(d.answer ?? null)
    }
    const t = setTimeout(() => { removeEventListener('message', heard); done(null) }, wait)
    addEventListener('message', heard)
    postMessage({ corecat: 'family-ask', app, id, message: m }, location.origin)
  })
}

/** Is its extension installed (whether or not it may be asked from here)? Its hello.json, which any page may read: the ID that has it */
async function installed(app: AppName): Promise<string | null> {
  for (const id of extensionsOf(app)) {
    try {
      const r = await fetch(`chrome-extension://${id}/hello.json`, { cache: 'no-store' })
      if (r.ok && (await r.json() as Hello)?.app === app) return id
    } catch { /* not there */ }
  }
  return null
}

/** Asking its extension one way or the other: externally_connectable from *.ghyeok.com, else the bridge */
type Reach = { ask: (m: object, wait?: number) => Promise<unknown | null>; hello: Hello }

async function reach(app: AppName): Promise<Reach | null> {
  for (const id of extensionsOf(app)) {
    const hello = await toExtension(id, { type: 'hello' }) as Hello | null
    if (hello?.app === app) return { hello, ask: (m, wait) => toExtension(id, m, wait) }
  }
  const hello = await viaBridge(app, { type: 'hello' }) as Hello | null
  if (hello?.app === app) return { hello, ask: (m, wait) => viaBridge(app, m, wait) }
  return null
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
    // 3. its extension (family protocol 1: straight, or through its connection script at a server's own site)
    const ext = await reach(app)
    if (ext) return { app, via: 'extension', caps: ext.hello.caps ?? null, ask: async (type, body) => {
      const a = await ext.ask({ type, ...(body && typeof body === 'object' ? body : { body }) }, 10_000)
      if (a === null) throw new FamilyError('timeout', `${app}'s extension did not answer`)
      return a
    } }
    return null
  },

  /** Its extension from this page: 'ready' (it may be asked), 'needs-allow' (installed, but not allowed at this site: offer
   *  family.allow from a button), 'none' */
  async extension(app: AppName): Promise<{ state: 'ready' | 'needs-allow' | 'none' }> {
    if (await reach(app)) return { state: 'ready' }
    return { state: await installed(app) ? 'needs-allow' : 'none' }
  },

  /** Its extension's window asking the user to allow this site (call it from a click: a window opened otherwise is blocked).
   *  False: it isn't installed. Once allowed, this page loaded again reaches it. */
  async allow(app: AppName): Promise<boolean> {
    const id = await installed(app)
    if (!id) return false
    return !!window.open(`chrome-extension://${id}/allow.html?${new URLSearchParams({ site: location.origin })}`, `corecat-allow-${app}`, 'popup,width=460,height=560')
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
