// Each shared root the account is in, kept the same in every member's browser: one @corecat/client sync engine (createSync) per share, at
// its own path (/api/<app>/sync/shares/<id>), beside the engine for the account's own data. Which shares: asked of the server as it starts
// and whenever it says the shares changed ('shares', on the bus); one newly in gets an engine (its data taken: `local(ref).replace`), one
// let go loses it (`onList` tells the app, to take its root away).
//
// The app gives, per share, its data as the engine needs it (`local`: copy, replace, apply, empty, as for the account's) and where its
// engine keeps what's not sent yet (`keep`). Its changes go through `change(id, ...)`, as the account's go through the account engine.
//
// A viewer's changes are refused by the server (403); they shouldn't be made (the app's to stop), but one made just as the account became
// a viewer is dropped by its engine and the share's data taken again from the server in its place (`onRefused` tells the app).
//
// Signed out (the hub let go of the server): as the account's engine, each share's changes not sent yet kept for the account, its
// place here no one's, the list forgotten (`forget()`; done by itself as the hub says so).
import { hub } from '../app'
import { createSync, type Keep, type Kept, type Local, type SyncStatus } from '../sync'
import type { Call, ShareRef } from './api'

export type ShareKeep<C> = Keep<C> & { drop(): Promise<void> }
export type ShareStreamsOptions<D, C> = {
  app: string
  /** the share's data here, for its engine */
  local(ref: ShareRef): Local<D, C>
  /** where its engine keeps what's not sent yet, and how far it has come (the app's IndexedDB, say) */
  keep(id: string): ShareKeep<C>
  /** where the list of shares is kept between visits (what was known, to tell what's new and what's gone) */
  list: { load(): Promise<{ account: string; refs: ShareRef[] } | undefined>; save(v: { account: string; refs: ShareRef[] }): Promise<void> }
  /**
   * The list as the server has it now (each time it's asked), and what changed since it was last looked at: `joined` (the app puts a place
   * for each in its data before its engine starts), `gone` (taken away), `changed` (what the account may do). Awaited before the engines start
   */
  onList?(refs: ShareRef[], change: { joined: ShareRef[]; gone: ShareRef[]; changed: ShareRef[] }): void | Promise<void>
  /** a change to share `id` was refused (the account may only view it now): its data is taken again from the server */
  onRefused?(id: string): void
  /** how the server is asked (default: through the hub) */
  api?: Call
  every?: number
}

type Engine = ReturnType<typeof createSync<unknown, unknown>>

export function createShareStreams<D, C>(o: ShareStreamsOptions<D, C>) {
  const call: Call = o.api ?? ((m, p, b, h) => hub.api(m, p, b, h))
  const base = `/api/${o.app}/sync/shares`
  const engines = new Map<string, Engine>()
  let refs = new Map<string, ShareRef>()
  let account = ''
  let running = false
  let offs: (() => void)[] = []
  let timer = 0
  let looking: Promise<void> | null = null, again = false
  const statuses = new Map<string, SyncStatus>()
  const listeners = new Set<() => void>()
  const told = () => listeners.forEach((f) => f())

  /** The engine's way to the server: a share gone meanwhile (404) has the list asked again */
  const apiFor = (g: number): Call => async (method, path, body, headers) => {
    const r = await call(method, path, body, headers)
    if (g !== gen) return r // (an engine let go meanwhile)
    if (r.status === 404) soon()
    if (another(r)) void forget()
    return r
  }
  /** Another account signed in here meanwhile: nothing of this one's goes on (the app starts them again, once that one's data is here) */
  const another = (r: { status: number; body: unknown }) => r.status === 409 && (r.body as { detail?: string } | null)?.detail === 'another account is signed in'
  let me: { id: number; space?: string } | null = null // (the account: asked once for every share's engine)
  let gen = 0 // (each stop, sign-out or switch is another: what was on its way from before does nothing more)
  let letting: Promise<void> = Promise.resolve() // (an account being let go: the next waits for it)
  let starting: Promise<void> | null = null, asked = false

  function startEngine(ref: ShareRef) {
    if (engines.has(ref.id) || !running) return
    const keep = o.keep(ref.id), g = gen
    const e = createSync<D, C>({
      app: o.app, stream: `sync/shares/${ref.id}`, local: o.local(ref), keep, api: apiFor(g), every: o.every ?? 60_000,
      // (a viewer sends no whole copy; a change made just as the account became one is turned down: dropped, the data taken again)
      readOnly: () => refs.get(ref.id)?.role === 'viewer',
      onRefused: () => o.onRefused?.(ref.id),
      me: async () => { if (g !== gen || !me) throw new Error('let go'); return me },
    })
    engines.set(ref.id, e as unknown as Engine)
    e.on((s) => { statuses.set(ref.id, s); told() })
    void e.start()
  }
  function stopEngine(id: string) {
    engines.get(id)?.stop()
    engines.delete(id)
    statuses.delete(id)
  }

  async function look() {
    // (for this account only: switched meanwhile, another's list would have this one's shares gone, with what they hadn't sent)
    const g = gen
    const list = (await call('GET', base, undefined, { 'X-Corecat-Account': account })) as { status: number; body: { shares?: ShareRef[] } }
    if (g !== gen) return
    if (another(list)) return void forget()
    if (list.status >= 400 || !Array.isArray(list.body?.shares)) throw new Error(`GET ${base}: ${list.status}`)
    const now = new Map(list.body.shares.map((r) => [r.id, { id: r.id, root: r.root, role: r.role }]))
    const joined = [...now.values()].filter((r) => !refs.has(r.id))
    const gone = [...refs.values()].filter((r) => !now.has(r.id))
    const changed = [...now.values()].filter((r) => refs.has(r.id) && refs.get(r.id)!.role !== r.role)
    for (const r of gone) { stopEngine(r.id); await o.keep(r.id).drop().catch(() => {}) }
    if (g !== gen) return
    refs = now
    await o.list.save({ account, refs: [...now.values()] })
    // (each time: the app may hold roots of shares no longer anyone's, let go while it wasn't looking)
    await o.onList?.([...now.values()], { joined, gone, changed })
    if (g !== gen) return
    told()
    for (const r of now.values()) startEngine(r)
  }
  /** The list asked again (one at a time; asked meanwhile: once more after) */
  function refresh(): Promise<void> {
    if (looking) { again = true; return looking }
    looking = (async () => {
      try { do { again = false; await look() } while (again && running) } finally { looking = null }
    })()
    return looking
  }
  const soon = (ms = 200) => { clearTimeout(timer); timer = window.setTimeout(() => { if (running) void refresh().catch(console.warn) }, ms) }

  function halt() {
    gen++
    running = false
    clearTimeout(timer)
    offs.splice(0).forEach((f) => f())
  }
  /** Shares' keeps let go of, their engines not running: what an account hadn't sent kept for it (sent when it's back), the rest taken
   *  from the server's start again when one runs. (Their data here goes with the account's: a keep saying it's here would have it missing) */
  async function release(ids: Iterable<string>) {
    for (const id of ids) {
      const keep = o.keep(id)
      const k = await keep.load().catch(() => undefined)
      if (!k?.account) continue
      const held = { ...k.held }
      if (k.pending.length) held[k.account] = [...(held[k.account] ?? []), ...k.pending]
      await keep.save({ account: '', seq: 0, copied: 0, pending: [], ...(Object.keys(held).length && { held }) })
    }
  }
  /** Signed out, or switched for another account: every share's engine stopped (at once), what each hadn't sent kept for the account (sent
   *  when it's back), the list forgotten */
  function forget(): Promise<void> {
    const was = account, ids = [...refs.keys()], going = [...engines.values()]
    halt()
    for (const id of [...engines.keys()]) stopEngine(id)
    refs = new Map()
    account = ''
    me = null
    return (letting = letting.then(async () => {
      for (const e of going) await e.forget().catch(console.warn)
      await release(ids)
      if (was) await o.list.save({ account: '', refs: [] })
      told()
    }).catch(console.warn))
  }
  type Me = { id: number; space?: string }
  const whoNow = async () => (await call('GET', '/api/core/me')).body as Me
  async function begin() {
    // (running already: for the account signed in now? Switched without its being told, the one before let go first)
    if (running) { const now = await whoNow(); if (!running || now.id === me?.id) return; void forget() }
    await letting
    const g = gen, now = await whoNow()
    if (g !== gen) return
    const mine = String(now.space ?? now.id), had = await o.list.load().catch(() => undefined)
    // (another account's, from before this page: its data isn't here any more)
    if (had?.account && had.account !== mine) await release(had.refs.map((r) => r.id))
    if (g !== gen) return
    me = now
    account = mine
    refs = new Map(had?.account === account ? had.refs.map((r) => [r.id, r]) : [])
    running = true
    offs.push(hub.on('server', (kind) => { if (kind === 'shares') soon() }))
    offs.push(hub.on('reset', () => soon()))
    offs.push(hub.on('change', (s) => { if (s.server ? s.user && s.user.id !== me?.id : s.hub) void forget() }))
    await refresh().catch((e) => { console.warn('shares:', e); if (g === gen) soon(15_000) })
    // (the list as it was, if it couldn't be asked: those known go on)
    if (g === gen) for (const r of refs.values()) startEngine(r)
  }

  return {
    forget,
    /** Once the account's own data is in step (its engine 'synced' or 'sending': start() resolves too when the server didn't answer,
     *  'offline', and what the engine clears at its next try would take the shares' data with it): the shares followed from then on. Switched for another account, they
     *  stop by themselves; started again once that one's data is in step (asked while they run for the account signed in: nothing) */
    start(): Promise<void> {
      asked = true // (asked while one's on its way, which a switch may have called off: once more after it)
      return (starting ??= (async () => { try { while (asked) { asked = false; await begin() } } finally { starting = null } })())
    },
    stop() {
      halt()
      for (const id of [...engines.keys()]) stopEngine(id)
      told()
    },
    refresh,
    /**
     * Changes made here to share `id`'s data. Its engine not running (not started yet, or the server not reached): kept for it, sent once
     * it runs (a share made here, from this browser's data: kept as from its start, seq 0)
     */
    async change(id: string, ...changes: C[]) {
      const e = engines.get(id)
      if (e) return e.change(...changes)
      const keep = o.keep(id)
      const k: Kept<C> = (await keep.load().catch(() => undefined)) ?? { account, seq: 0, copied: 0, pending: [] }
      if (!k.account && !account) return // (never connected: nothing to send it to)
      if (!k.account) k.account = account
      k.pending.push(...changes.map((body) => ({ id: crypto.randomUUID(), body })))
      await keep.save(k)
    },
    /**
     * Share `id`'s data taken again from the server, whole, in place of what's here; the account's changes to it not sent yet put over it
     * (as createSync's retake). Its engine not running yet (from onList, say): it starts from the server's data when it runs
     */
    async retake(id: string) {
      const e = engines.get(id)
      if (e) return e.retake()
      const keep = o.keep(id)
      const k = await keep.load().catch(() => undefined)
      if (!k || (!k.account && !k.seq)) return // (nothing taken yet: it starts from the server's data anyway)
      // (an account's changes not sent: kept for it, as at a sign-out; begin() puts them back over the server's data. Made before any
      // account (seq 0, no account): they stay as they are)
      const held = { ...k.held }
      if (k.account && k.pending.length) held[k.account] = [...(held[k.account] ?? []), ...k.pending]
      await keep.save({ account: '', seq: 0, copied: 0, pending: k.account ? [] : k.pending, ...(Object.keys(held).length && { held }) })
    },
    /** A share made here (or left, or deleted here): the list asked again at once */
    changed: () => soon(0),
    /** What the account may do in each share, as last known */
    get refs(): ReadonlyMap<string, ShareRef> { return refs },
    get running() { return running },
    /** How each share's sync is going */
    status: (id: string): SyncStatus => statuses.get(id) ?? 'off',
    on(fn: () => void) { listeners.add(fn); return () => void listeners.delete(fn) },
  }
}
export type ShareStreams<D, C> = ReturnType<typeof createShareStreams<D, C>>
