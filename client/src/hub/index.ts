// The hub's iframe (hubcat.ghyeok.com/hub/, hidden in every app's page): runHub() is all its script does. It holds the connection (the
// token never leaves it), asks the server for the app that put it there (that app's own API only), keeps the bus open, and talks to the
// iframes in the app's other tabs. Also, for the hub's own pages: startConnect, finishConnect, disconnect (./connect).
import { appAt, HUB, type AppName, type ExtraApps } from '../apps'
import { site } from '../site'
import type { ApiResult, Asked, Event, HubState, Message, Reason, Reply, Request } from '../wire'
import { connection, keep, onChanged } from './store'
import { disconnect, startConnect } from './connect'
import { serverFetch, whyFailed } from './server'

export { disconnect, finishConnect, look, serverOrigin, startConnect, ConnectError } from './connect'
export { connection } from './store'
export { extraApps, type ExtraApps } from '../apps'

export type HubOptions = {
  /** take http://<app>.<anything>.localhost[:port] for the apps (trying things out; never in what's released) */
  local?: boolean
  /** other addresses taken for apps (an app tried out elsewhere, see extraApps in ../apps; never in what's released: a page
   *  there may use the account's API of that app) */
  apps?: ExtraApps
  /** how long an ask waits for its answer, at most (ms) */
  wait?: number
}

/** Of the server's own API, what an app may ask (the rest: its /api/<app>/ only): the account, others' names and photos, the vault's setup */
const CORE = [/^GET \/api\/core\/me$/, /^GET \/api\/core\/users\/search(\?.*)?$/, /^GET \/api\/core\/users\/\d+\/avatar(\?.*)?$/, /^(GET|PUT) \/api\/core\/vault$/, /^POST \/api\/core\/vault\/reset$/]
const allowed = (app: AppName, method: string, path: string) =>
  !path.includes('..') && (path.startsWith(`/api/${app}/`) || CORE.some((r) => r.test(`${method.toUpperCase()} ${path}`)))

/** An event without its `corecat` (each kind of it: Omit over the union alone would lose them) */
type Told = Event extends infer E ? E extends Event ? Omit<E, 'corecat'> : never : never

class Refused extends Error { constructor(public reason: Reason, message: string, public result?: unknown) { super(message) } }

export function runHub(options: HubOptions = {}) {
  const WAIT = options.wait ?? 10_000
  let app: AppName | null = null, parentOrigin = ''
  let device = '' // (this page's browser, as its app names it: see op 'device')
  let problem: Reason | null = null

  const emit = (e: Told) => { if (parentOrigin) parent.postMessage({ corecat: 'hub', ...e }, parentOrigin) }
  const state = (): HubState => {
    const c = connection()
    return { server: c?.server ?? null, user: c?.user ?? null, apps: c?.apps ?? {}, hub: true, bus: c ? bus.state : 'none', problem: c ? problem : null }
  }
  const changed = () => emit({ event: 'change', state: state() })
  /** The token's no good any more (ended on the server): forgotten, for every app */
  /** The server let go of this token: not connected any more; but one no longer in use (an answer come late, after a switch) ends nothing */
  const gone = (token: string) => { if (connection()?.token !== token) return; keep(null); bus.close(); changed() }

  // ---------- the bus: one WebSocket per iframe, its token's; back after a drop with what it missed ----------
  const bus = new (class {
    state: HubState['bus'] = 'none'
    ws: WebSocket | null = null
    boot = ''; seq = 0; tries = 0
    retry = 0; probe = 0
    waiting = new Map<string, { done: (v: unknown) => void; fail: (e: Error) => void; sent?: boolean; timer: number }>()

    open() {
      clearTimeout(this.retry)
      const c = connection()
      if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null }
      if (!c || !app) { this.set('none'); return }
      this.set('connecting')
      const ws = new WebSocket(`${c.server.replace(/^http/, 'ws')}/api/core/bus`)
      this.ws = ws
      ws.onopen = () => ws.send(JSON.stringify({ op: 'auth', token: c.token, app, ...(device && { device }), ...(this.boot && { boot: this.boot, after: this.seq }) }))
      ws.onmessage = (e) => this.heard(JSON.parse(String(e.data)))
      ws.onclose = async (e) => {
        if (this.ws !== ws) return
        this.ws = null
        this.set('closed')
        if (e.code === 4401) return connection()?.token === c.token ? gone(c.token) : this.open() // (its token ended; another since: that one's)
        if (e.code === 4403) return // (this hub isn't one the server knows: no use trying again)
        if (this.tries === 0) { problem = await whyFailed(c.server); changed() } // (never opened: why)
        this.retry = window.setTimeout(() => this.open(), Math.min(15_000, 1000 * 2 ** this.tries++))
      }
    }
    close() { clearTimeout(this.retry); if (this.ws) { this.ws.onclose = null; this.ws.close() } this.ws = null; this.set('none') }
    set(s: HubState['bus']) { if (this.state !== s) { this.state = s; changed() } }

    heard(f: { op: string; [k: string]: unknown }) {
      if (f.op === 'hello') {
        this.boot = String(f.boot); this.seq = Number(f.seq); this.tries = 0
        if (problem) problem = null
        const c = connection()
        if (c && f.apps) keep({ ...c, apps: f.apps as Record<string, string[]> }) // (the server's apps, as they are now)
        this.set('open')
        changed()
        if (document.visibilityState === 'visible') this.used()
      } else if (f.op === 'pong') clearTimeout(this.probe)
      else if (f.op === 'reset') { this.seq = 0; emit({ event: 'reset' }) }
      else if (f.op === 'msg') {
        const n = Number(f.seq), m = f.msg as Message
        if (n > this.seq) this.seq = n
        if (m.from === 'core') { if (m.to === app || m.to === '*') emit({ event: 'server', kind: m.type, data: m.body }); return }
        if (m.to !== app) return
        if (m.type === 'reply') this.settle(m.re ?? '', m.body)
        else emit({ event: 'ask', ask: { via: 'server', from: m.from, type: m.type, id: m.id, body: m.body } })
      } else if (f.op === 'answer') this.settle(String(f.id), f.body)
      else if (f.op === 'sent') {
        const w = this.waiting.get(String(f.id))
        if (!w) return
        w.sent = true
        // (it went to no one: no page of that app open, nor its extension; no answer is coming, so the asker hears that now, not after
        // its wait. An older server says nothing of it)
        if (f.got === 0) { this.waiting.delete(String(f.id)); clearTimeout(w.timer); w.fail(new Refused('nobody', 'no one there to answer')) }
      }
      else if (f.op === 'error') { const w = this.waiting.get(String(f.id)); if (w) { this.waiting.delete(String(f.id)); clearTimeout(w.timer); w.fail(new Refused('refused', String(f.error))) } }
    }
    settle(id: string, body: unknown) {
      const w = this.waiting.get(id)
      if (!w) return
      this.waiting.delete(id); clearTimeout(w.timer); w.done(body)
    }

    /** A message on the bus; its answer (the plugin's, or a page's reply) */
    async ask(m: Message, wait: number): Promise<unknown> {
      if (this.state !== 'open') await this.until(2000)
      if (!this.ws || this.state !== 'open') throw new Refused(problem ?? 'not-connected', 'the bus is not open')
      return new Promise((done, fail) => {
        const timer = window.setTimeout(() => { this.waiting.delete(m.id); fail(new Refused('timeout', 'no answer')) }, wait)
        this.waiting.set(m.id, { done, fail, timer })
        this.ws!.send(JSON.stringify({ op: 'send', msg: m }))
      })
    }
    send(m: Message) { if (this.ws && this.state === 'open') this.ws.send(JSON.stringify({ op: 'send', msg: m })) }
    /** (1.13.0) this page is being used (on the screen, or asking askcat): the server asks the page used last for a page tool, so a
     *  run's go to the page it came from (an older server says "no such op", which is nothing) */
    used() { if (this.ws && this.state === 'open') this.ws.send(JSON.stringify({ op: 'used' })) }
    until(ms: number) { return new Promise<void>((r) => { const t0 = Date.now(); const look = () => (this.state === 'open' || Date.now() - t0 > ms ? r() : setTimeout(look, 50)); look() }) }

    /** Back on the screen (or the network): a socket that looks open may be dead after the phone slept; asked, and opened anew if mute */
    wake() {
      if (!connection() || !app) return
      if (!this.ws || this.ws.readyState > 1) return this.open()
      if (this.ws.readyState !== 1) return
      clearTimeout(this.probe)
      this.ws.send(JSON.stringify({ op: 'ping' }))
      this.probe = window.setTimeout(() => this.open(), 3000)
    }
  })()
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { bus.wake(); bus.used() } })
  addEventListener('online', () => bus.wake())
  addEventListener('pageshow', (e) => { if (e.persisted) bus.wake() })
  document.addEventListener('resume', () => bus.wake())
  // (connected, disconnected or another account, in the hub's own pages or another app's iframe: this one too)
  onChanged(() => { problem = null; bus.open(); changed() })

  // ---------- the same browser: the app's other tabs, through their iframes (no server needed) ----------
  const me = crypto.randomUUID()
  const channel = new BroadcastChannel('corecat-family')
  type Said = { kind: 'look'; app: string; from: string } | { kind: 'here'; to: string; app: string } | { kind: 'ask'; to: string; ask: Asked; from: string }
    | { kind: 'reply'; to: string; id: string; body?: unknown; error?: string }
  const heard = new Map<string, (s: Said) => void>()
  channel.onmessage = (e: MessageEvent<Said>) => {
    const s = e.data
    if (s.kind === 'look' && s.app === app) channel.postMessage({ kind: 'here', to: s.from, app })
    else if (s.kind === 'ask' && s.to === app) { asks.set(s.ask.id, s.from); emit({ event: 'ask', ask: s.ask }) }
    else if ((s.kind === 'here' || s.kind === 'reply') && s.to === me) heard.get(s.kind === 'here' ? `here:${s.app}` : `reply:${s.id}`)?.(s)
  }
  const asks = new Map<string, string>() // (an ask from another tab: which iframe to reply to)
  const hear = (key: string, wait: number) => new Promise<Said | null>((r) => {
    const t = setTimeout(() => { heard.delete(key); r(null) }, wait)
    heard.set(key, (s) => { clearTimeout(t); heard.delete(key); r(s) })
  })

  // ---------- what the page asks ----------
  const ops: { [K in Request['op']]: (req: Extract<Request, { op: K }>) => Promise<unknown> } = {
    async state() { return state() },

    async api({ id, method, path, body, headers, raw, blob }) {
      const c = connection()
      if (!c) throw new Refused('not-connected', 'not connected')
      if (!allowed(app!, method, path)) throw new Refused('refused', `${app} may not ask ${method} ${path}`)
      // (a file up or down: through XMLHttpRequest, which tells how far it's got (fetch doesn't, going up), told to the page)
      if (raw !== undefined || blob) return transfer(c, id, method, path, body, headers, raw, !!blob)
      // (asking askcat from this page: its tools that a page answers come here)
      if (method === 'POST' && /^\/api\/[^/]+\/_ask(\/|$)/.test(path)) bus.used()
      let r: Response
      try {
        // (a file, as it came from the page (a Blob crosses postMessage without being copied): sent as it is; else JSON)
        const file = raw !== undefined && (body instanceof Blob || body instanceof ArrayBuffer || ArrayBuffer.isView(body))
        r = await serverFetch(c.server + path, {
          method, headers: { ...headers, Authorization: `Bearer ${c.token}`, ...(body !== undefined && { 'Content-Type': file ? raw || 'application/octet-stream' : 'application/json' }) },
          body: body === undefined ? undefined : file ? body as BodyInit : JSON.stringify(body),
        })
      } catch {
        problem = await whyFailed(c.server); changed()
        throw new Refused(problem, 'the server could not be reached')
      }
      if (problem) { problem = null; changed() }
      if (r.status === 401) { gone(c.token); throw new Refused('not-connected', 'the connection ended') }
      const out: ApiResult = { status: r.status, body: blob && r.ok ? await r.blob() : r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }
      return out
    },

    async ask({ to, type, body, via, wait, at, device }) {
      const id = crypto.randomUUID()
      if (via === 'server') return bus.ask({ from: app!, to, type, id, body, ...(at && { at }), ...(device && { device }) }, wait ?? WAIT)
      const got = hear(`reply:${id}`, wait ?? WAIT)
      channel.postMessage({ kind: 'ask', to, ask: { via: 'browser', from: app!, type, id, body }, from: me })
      const s = await got
      if (!s || s.kind !== 'reply') throw new Refused('timeout', 'no answer')
      if (s.error) throw new Refused('refused', s.error)
      return s.body
    },

    async look({ app: who, wait }) {
      const got = hear(`here:${who}`, wait ?? 300)
      channel.postMessage({ kind: 'look', app: who, from: me })
      return !!(await got)
    },

    async device({ device: d }) {
      if (typeof d !== 'string' || d.length > 64) throw new Refused('refused', "a browser's id: up to 64 characters")
      if (d === device) return true
      device = d
      if (bus.state !== 'none') bus.open() // (on the bus again, as that browser)
      return true
    },

    async disconnect() {
      await disconnect()
      bus.close(); problem = null; changed()
      return state()
    },

    async reconnect({ back }) {
      const c = connection()
      if (!c) throw new Refused('not-connected', 'not connected')
      // (back to the app that asked only: a page of its own origin)
      let to: URL
      try { to = new URL(back) } catch { throw new Refused('refused', 'not an address') }
      if (to.origin !== parentOrigin) throw new Refused('refused', 'back to the app that asked only')
      // (from=app: the server's Choose an account came to from an app's page, so Esc there goes back to it)
      const go = new URL(await startConnect(c.server, `${location.origin}/connected/`, to.href))
      go.searchParams.set('from', 'app')
      return go.href
    },

    async reply({ ask, body, error }) {
      if (ask.via === 'server') bus.send({ from: app!, to: ask.from, type: 'reply', id: crypto.randomUUID(), re: ask.id, body: error ? { error } : body })
      else {
        const to = asks.get(ask.id)
        asks.delete(ask.id)
        if (to) channel.postMessage({ kind: 'reply', to, id: ask.id, body, error })
      }
      return true
    },
  }

  /** A file to or from the server, its progress told to the page as it goes (at most every 100 ms, and at its end) */
  function transfer(c: { server: string; token: string }, id: number, method: string, path: string, body: unknown, headers: Record<string, string> | undefined, raw: string | undefined, blob: boolean): Promise<ApiResult> {
    return new Promise((done, fail) => {
      const x = new XMLHttpRequest()
      x.open(method, c.server + path)
      x.responseType = 'blob'
      for (const [k, v] of Object.entries({ ...headers, Authorization: `Bearer ${c.token}` })) x.setRequestHeader(k, v)
      let last = 0
      const told = (loaded: number, total: number, end = false) => {
        if (!end && Date.now() - last < 100) return
        last = Date.now()
        emit({ event: 'progress', id, loaded, total })
      }
      const file = body instanceof Blob || body instanceof ArrayBuffer || ArrayBuffer.isView(body)
      if (file) {
        x.setRequestHeader('Content-Type', raw || 'application/octet-stream')
        x.upload.onprogress = (e) => told(e.loaded, e.total, e.loaded === e.total)
      } else if (body !== undefined) x.setRequestHeader('Content-Type', 'application/json')
      if (blob) x.onprogress = (e) => told(e.loaded, e.lengthComputable ? e.total : 0, e.lengthComputable && e.loaded === e.total)
      x.onerror = async () => { problem = await whyFailed(c.server); changed(); fail(new Refused(problem, 'the server could not be reached')) }
      x.onload = async () => {
        if (problem) { problem = null; changed() }
        if (x.status === 401) { gone(c.token); return fail(new Refused('not-connected', 'the connection ended')) }
        const got = x.response as Blob, ok = x.status >= 200 && x.status < 300
        if (blob && ok) { told(got.size, got.size, true); return done({ status: x.status, body: got }) } // (all of it, its size known now)
        const text = await got.text()
        let parsed: unknown = text
        if ((x.getResponseHeader('content-type') ?? '').includes('json')) try { parsed = JSON.parse(text) } catch { /* as text */ }
        done({ status: x.status, body: parsed })
      }
      x.send(body === undefined ? null : file ? body as XMLHttpRequestBodyInit : JSON.stringify(body))
    })
  }

  // (a hub at a server's own site (see ../site): the apps there too, as its site.json says, read as it runs)
  const apps: Promise<ExtraApps | undefined> = location.origin === HUB ? Promise.resolve(options.apps) : site().then((own) => {
    if (!own || own.hub !== location.origin) return options.apps
    const more: ExtraApps = { ...options.apps }
    for (const [name, at] of Object.entries(own.apps)) more[name as AppName] = [...(more[name as AppName] ?? []), at]
    return more
  })

  addEventListener('message', async (e: MessageEvent<Request>) => {
    if (e.source !== parent || e.data?.corecat !== 'app') return
    const who = appAt(e.origin, options.local, await apps)
    if (!who) return // (a page that isn't one of the apps: not answered at all)
    if (!app) { app = who; parentOrigin = e.origin; bus.open() }
    if (who !== app || e.origin !== parentOrigin) return
    const req = e.data
    let out: Omit<Reply, 'corecat'>
    try {
      const op = ops[req.op] as (r: Request) => Promise<unknown>
      if (!op) throw new Refused('refused', `no such op: ${req.op}`)
      out = { id: req.id, result: await op(req) }
    } catch (err) {
      out = { id: req.id, error: err instanceof Error ? err.message : String(err), reason: err instanceof Refused ? err.reason : undefined }
    }
    parent.postMessage({ corecat: 'hub', ...out }, parentOrigin)
  })
  // (here: the page may ask now. To any origin: it says nothing but that, and it's how the page knows the hub could be loaded)
  parent.postMessage({ corecat: 'hub', event: 'ready' }, '*')
}
