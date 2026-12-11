// An app's extension on the server's bus (/api/core/bus), with its own token (server.ts): the server's news for its app (its data moved
// on: 'head', another browser's tabs: 'tabs'), and asking the other apps or being asked, as the apps' pages do through the hub
// (@corecat/client's hub/index.ts, the same frames: see corecat's server/corecat/routes/bus.py).
//
//   const bus = serverBus({ app: 'tabcat', device })        // device: this browser's id, as the app's sync gives it
//   bus.on('server', (kind, data) => ...)                     // 'head' ({ app, head }), 'shares', 'tabs'...
//   bus.answer('open', async (body, from) => ...)             // asked by another app (or this app's page on another device)
//   await bus.ask('bibcat', 'add', { works })                 // the plugin's answer, or a page's (or extension's) reply
//   await bus.ask('tabcat', 'open', { urls }, { at: 'extension', device })   // that browser's tabcat extension only
//
// The connection follows the extension's (connected, disconnected); a socket kept open, and a ping every 20 seconds, keep an MV3 service
// worker awake while it's connected. Back after a drop, it's sent what it missed, or `reset` if that can't be made up.
import { onServerChange, serverConnection } from './server'

export type BusState = 'open' | 'connecting' | 'closed' | 'none'
type Msg = { from: string; to: string; type: string; id: string; body?: unknown; re?: string; at?: 'page' | 'extension'; device?: string }
type Answer = (body: unknown, from: string) => unknown | Promise<unknown>
type Events = { server: (kind: string, data: unknown) => void; reset: () => void; state: (s: BusState) => void }

export class BusError extends Error { constructor(public reason: 'not-connected' | 'refused' | 'timeout', message: string) { super(message) } }

export function serverBus({ app, device = '', wait = 10_000 }: { app: string; device?: string; wait?: number }) {
  let ws: WebSocket | null = null, state: BusState = 'none'
  let boot = '', seq = 0, tries = 0, retry = 0, ping = 0, closed = false
  const answers = new Map<string, Answer>()
  const waiting = new Map<string, { done: (v: unknown) => void; fail: (e: Error) => void; timer: number }>()
  const listeners: { [K in keyof Events]: Set<Events[K]> } = { server: new Set(), reset: new Set(), state: new Set() }
  const set = (s: BusState) => { if (s !== state) { state = s; listeners.state.forEach((f) => f(s)) } }
  const later = (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number

  async function open() {
    clearTimeout(retry); clearInterval(ping)
    if (ws) { ws.onclose = null; ws.close(); ws = null }
    const c = await serverConnection()
    if (!c || closed) return set('none')
    set('connecting')
    const sock = new WebSocket(`${c.server.replace(/^http/, 'ws')}/api/core/bus`)
    ws = sock
    sock.onopen = () => sock.send(JSON.stringify({ op: 'auth', token: c.token, ...(device && { device }), ...(boot && { boot, after: seq }) }))
    sock.onmessage = (e) => heard(JSON.parse(String(e.data)))
    sock.onclose = (e) => {
      if (ws !== sock) return
      ws = null; clearInterval(ping)
      set('closed')
      if (e.code === 4401) return void chrome.storage.local.remove('corecat:server') // (its token ended: not connected any more)
      if (e.code === 4403 || closed) return
      retry = later(() => void open(), Math.min(15_000, 1000 * 2 ** tries++))
    }
  }

  function heard(f: { op: string; [k: string]: unknown }) {
    if (f.op === 'hello') {
      boot = String(f.boot); seq = Number(f.seq); tries = 0
      set('open')
      ping = setInterval(() => { if (ws?.readyState === 1) ws.send(JSON.stringify({ op: 'ping' })) }, 20_000) as unknown as number // (and the worker kept awake)
    } else if (f.op === 'reset') { seq = 0; listeners.reset.forEach((fn) => fn()) }
    else if (f.op === 'msg') {
      const n = Number(f.seq), m = f.msg as Msg
      if (n > seq) seq = n
      if (m.from === 'core') { if (m.to === app || m.to === '*') listeners.server.forEach((fn) => fn(m.type, m.body)); return }
      if (m.to !== app) return
      if (m.type === 'reply') return settle(m.re ?? '', m.body)
      const fn = answers.get(m.type)
      if (!fn) return // (not this one's to answer: another of the app's may)
      void (async () => {
        let body: unknown
        try { body = await fn(m.body, m.from) } catch (e) { body = { error: e instanceof Error ? e.message : String(e) } }
        send({ from: app, to: m.from, type: 'reply', id: crypto.randomUUID(), re: m.id, body })
      })()
    } else if (f.op === 'answer') settle(String(f.id), f.body)
    else if (f.op === 'error') {
      const w = waiting.get(String(f.id))
      if (w) { waiting.delete(String(f.id)); clearTimeout(w.timer); w.fail(new BusError('refused', String(f.error))) }
    }
  }
  function settle(id: string, body: unknown) {
    const w = waiting.get(id)
    if (w) { waiting.delete(id); clearTimeout(w.timer); w.done(body) }
  }
  function send(m: Msg) { if (ws?.readyState === 1) ws.send(JSON.stringify({ op: 'send', msg: m })) }

  const off = onServerChange(() => { tries = 0; boot = ''; seq = 0; void open() })
  void open()

  return {
    get state() { return state },
    on<K extends keyof Events>(kind: K, fn: Events[K]) { listeners[kind].add(fn); return () => void listeners[kind].delete(fn) },
    /** What this extension answers when another app (or this app on another device) asks it `type` */
    answer(type: string, fn: Answer) { answers.set(type, fn) },
    /** Another app (to: `at` 'page' or 'extension', one `device`): its plugin's answer, or the first reply */
    async ask(to: string, type: string, body?: unknown, o: { at?: 'page' | 'extension'; device?: string; wait?: number } = {}): Promise<unknown> {
      if (state !== 'open') await new Promise((r) => setTimeout(r, 2000))
      if (!ws || state !== 'open') throw new BusError('not-connected', 'the bus is not open')
      const id = crypto.randomUUID()
      return new Promise((done, fail) => {
        const timer = later(() => { waiting.delete(id); fail(new BusError('timeout', 'no answer')) }, o.wait ?? wait)
        waiting.set(id, { done, fail, timer })
        send({ from: app, to, type, id, body, ...(o.at && { at: o.at }), ...(o.device && { device: o.device }) })
      })
    },
    close() { closed = true; off(); clearTimeout(retry); clearInterval(ping); if (ws) { ws.onclose = null; ws.close() } ws = null; set('none') },
  }
}
