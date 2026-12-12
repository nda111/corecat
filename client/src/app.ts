// An app's page and the hub: `hub` puts the hub's iframe in (hidden), and asks it. The app never sees the token; it asks the hub, which
// asks the server for it (this app's own /api/<app>/ only).
//
//   await hub.ready()                       the hub there (or not: offline, hubcat.ghyeok.com unreachable: then "web only"). At a
//                                           server's own site, its hub (see ./site); elsewhere none
//   hub.state                               { server, user, apps, hub, bus, problem }
//   hub.on('change', (state) => ...)        connected, disconnected, another account, the bus open or closed, a problem
//   hub.on('reset', () => ...)              what was missed while the bus was away can't be made up: look at the data afresh
//   hub.on('server', (kind, data) => ...)   the server tells: 'head' ({ app, head }: this app's data moved on), 'shares', 'mail', the app's own
//   hub.connect()                           to the hub's /connect, and back here after
//   hub.switchAccount()                     to the server's page asking which account (signed in there, or another), and back here
//   await hub.disconnect()                  let go of the server, for every app at once
//   await hub.api('GET', '/api/bibcat/files')  { status, body }; HubError (its reason) if it can't be asked
//   await hub.upload('/api/bibcat/files/<sha256>', blob, { type: 'application/pdf', onProgress: (loaded, total) => ... })   a file, as it is
//   (await hub.download('/api/bibcat/files/<sha256>')).body   a Blob
import { HUB } from './apps'
import { hubOrigin } from './site'
import { NOT_CONNECTED, type Asked, type Event, type HubState, type Reason, type Reply, type Request } from './wire'

export class HubError extends Error {
  constructor(public reason: Reason | undefined, message: string) { super(message) }
}

type Ask = Request extends infer R ? R extends { op: infer O } ? Omit<Extract<Request, { op: O }>, 'corecat' | 'id'> : never : never
type Listeners = { change: (s: HubState) => void; reset: () => void; ask: (a: Asked) => void; server: (kind: string, data: unknown) => void }
export type Progress = (loaded: number, total: number) => void

export type HubOptions = {
  /** the hub's address (default: hubcat.ghyeok.com at *.ghyeok.com, the site's own at a server's site (site.json), else none;
   *  another, to try one out) */
  hub?: string
  /** how long to wait for the hub to load before going on without it (ms) */
  wait?: number
}

class Hub {
  state: HubState = NOT_CONNECTED
  private frame: HTMLIFrameElement | null = null
  private origin = HUB
  private n = 0
  private replies = new Map<number, (r: Reply) => void>()
  private listeners: { [K in keyof Listeners]: Set<Listeners[K]> } = { change: new Set(), reset: new Set(), ask: new Set(), server: new Set() }
  private loading: Promise<HubState> | null = null
  private there = false // (the iframe said it's ready)
  private progress = new Map<number, Progress>() // (a file on its way: its request's id -> who's told how far)

  /** The hub's iframe in the page, and its state once it's there (not there in `wait` ms: NOT_CONNECTED, hub: false) */
  ready(options: HubOptions = {}): Promise<HubState> {
    if (this.loading) return this.loading
    this.loading = (options.hub ? Promise.resolve(options.hub) : hubOrigin()).then((at) => at ? this.load(new URL(at).origin, options) : this.state)
    return this.loading
  }

  private load(origin: string, options: HubOptions): Promise<HubState> {
    this.origin = origin
    return new Promise((done) => {
      const timer = setTimeout(() => done(this.state), options.wait ?? 8000)
      addEventListener('message', (e: MessageEvent<Reply | Event>) => {
        if (e.origin !== this.origin || e.source !== this.frame?.contentWindow || e.data?.corecat !== 'hub') return
        const d = e.data
        if ('event' in d) {
          if (d.event === 'ready') this.there = true, void this.call({ op: 'state' }).then((s) => { clearTimeout(timer); this.set(s as HubState); done(this.state) }, () => { clearTimeout(timer); done(this.state) }) // (the hub won't answer this page: as if it weren't there)
          else if (d.event === 'change') this.set(d.state)
          else if (d.event === 'reset') this.listeners.reset.forEach((f) => f())
          else if (d.event === 'ask') this.listeners.ask.forEach((f) => f(d.ask))
          else if (d.event === 'server') this.listeners.server.forEach((f) => f(d.kind, d.data))
          else if (d.event === 'progress') this.progress.get(d.id)?.(d.loaded, d.total)
        } else this.replies.get(d.id)?.(d)
      })
      const f = document.createElement('iframe')
      f.src = `${this.origin}/hub/`
      f.title = 'CSW Studio hub'
      f.hidden = true
      f.setAttribute('aria-hidden', 'true')
      // (the server may be at a private address: this app's permission to reach it, handed to the hub, see 01_plan.md 3.2)
      f.allow = 'local-network-access; local-network; loopback-network'
      document.body.append(f)
      this.frame = f
    })
  }

  on<K extends keyof Listeners>(kind: K, fn: Listeners[K]): () => void {
    this.listeners[kind].add(fn)
    return () => void this.listeners[kind].delete(fn)
  }

  /** To the hub's /connect (the user gives the server's address there), and back to this page once connected */
  connect(back = location.href) {
    location.href = `${this.origin}/connect/?${new URLSearchParams({ back })}`
  }

  /** This browser, as the app's sync names it (its device id): what's asked of that device on the bus (`device`, from another of
   *  the account's browsers) comes to this page too. Said once it's known; again if it changes. */
  async setDevice(device: string) {
    await this.call({ op: 'device', device })
  }

  /** Another account of the same server (its page asks which: one signed in there, another, or a new one), and back here after.
   *  The connection before ends once the new one's made. Not connected: as connect(). */
  async switchAccount(back = location.href) {
    if (!this.state.server) return this.connect(back)
    location.href = await this.call({ op: 'reconnect', back }) as string
  }

  /** Let go of the server: for every app at once (one connection for them all), the token ended there */
  async disconnect(): Promise<HubState> {
    const s = await this.call({ op: 'disconnect' }) as HubState
    this.set(s)
    return this.state
  }

  /** The server's API for this app (its /api/<app>/...), through the hub */
  async api(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
    return await this.call({ op: 'api', method, path, body, headers }) as { status: number; body: unknown }
  }

  /**
   * A file to the server (this app's /api/<app>/... only), as it is: a Blob (or bytes), not JSON. `type`: its content type.
   * The Blob goes to the hub's iframe without being copied, however big (bibcat's PDFs: up to what the app's route takes).
   */
  async upload(path: string, data: Blob | ArrayBuffer | ArrayBufferView, { method = 'PUT', type = data instanceof Blob && data.type ? data.type : 'application/octet-stream', onProgress }: { method?: string; type?: string; onProgress?: Progress } = {}) {
    return await this.call({ op: 'api', method, path, body: data, raw: type }, 10 * 60_000, onProgress) as { status: number; body: unknown }
  }

  /** A file from the server (this app's /api/<app>/... only), as a Blob; `body` is the server's answer instead if it's not there (not ok) */
  async download(path: string, { onProgress }: { onProgress?: Progress } = {}) {
    return await this.call({ op: 'api', method: 'GET', path, blob: true }, 10 * 60_000, onProgress) as { status: number; body: Blob | unknown }
  }

  /** Ask the hub (the rest of this package's way in) */
  call(req: Ask, wait = 30_000, onProgress?: Progress): Promise<unknown> {
    const win = this.frame?.contentWindow
    if (!win || !this.there) return Promise.reject(new HubError('not-connected', 'the hub is not here'))
    const id = ++this.n
    if (onProgress) this.progress.set(id, onProgress)
    return new Promise((done, fail) => {
      const t = setTimeout(() => { this.replies.delete(id); this.progress.delete(id); fail(new HubError('timeout', 'the hub did not answer')) }, wait)
      this.replies.set(id, (r) => {
        clearTimeout(t); this.replies.delete(id); this.progress.delete(id)
        if (r.error !== undefined) fail(new HubError(r.reason, r.error)); else done(r.result)
      })
      win.postMessage({ corecat: 'app', id, ...req }, this.origin)
    })
  }

  private set(s: HubState) {
    this.state = { ...s, hub: true }
    this.listeners.change.forEach((f) => f(this.state))
  }
}

export const hub = new Hub()
