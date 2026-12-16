// Keeping an app's data the same in each of an account's browsers, through the server (its /api/<app>/sync/...), as tabcat and bibcat
// do it (tabcat's protocol: see corecat's server/corecat/routes/sync.py). The app says what its data is and how a change is applied;
// this sends and fetches.
//
// Changes made here are sent, each with an id of its own (sent twice, kept once), and the server numbers them in the order they come;
// every browser applies them all in that order, so all end up the same. What isn't sent yet waits here, kept, and goes once the server
// can be reached. Now and then a whole copy is sent, so a browser new to the account starts from it rather than from every change there
// ever was. A shared workspace is kept the same way, at its own path (stream: `sync/shares/<id>`).
//
//   const sync = createSync({ app: 'bibcat', local, keep })
//   await sync.start()             once connected (hub.ready()); it follows the connection from then on
//   sync.change(c)                 a change made here
//   sync.on((status) => ...)       'off' | 'synced' | 'sending' | 'offline'
//
// Signed out (the hub let go of the server): the account's data leaves this browser (`local.clear`), what wasn't sent yet kept aside
// under the account's name (`held`), and sent when that account is back, never to another. What's made after is this browser's own,
// as before it was ever connected (the next account is asked about it: `onFirst`). `forget()` does it at once (an app that stops the
// engine itself as the hub lets go).
import { hub } from './app'

export type Op<C> = { id: string; body: C }
/** What's kept here between visits: whose data it is, how far it's caught up, what's not sent yet */
export type Kept<C> = {
  account: string; seq: number; copied: number; pending: Op<C>[]
  /** changes an account made here and that weren't sent when it was signed out (or switched from): sent when it's back, never to another */
  held?: Record<string, Op<C>[]>
}
/** ('waiting': connected, this browser's data not put with the account's yet: the first-connect question put off (onFirst said LATER) */
export type SyncStatus = 'off' | 'synced' | 'sending' | 'offline' | 'waiting'

/** What onFirst gives back to put the question off: this browser's data stays as it is, the account's isn't taken, and nothing is sent
 *  (status 'waiting') until it's asked again (`askAgain()`, or the next start: the next page) */
export const LATER: unique symbol = Symbol('corecat: first connect put off')

/** How what's handed to the app came (1.3.0). `catchingUp`: the engine is catching up (beginning, taking a whole copy, or pulling
 *  what it missed after a start, a reload or a reset), not hearing a change made elsewhere just now: nothing to light up */
export type Applied = { catchingUp: boolean }

/** The app's data, as the engine needs it */
export type Local<D, C> = {
  /** a whole copy of it, as it is now */
  copy(): D
  /** in its place: the server's copy (null: none yet: empty). (May take a while: the engine waits for it before the next.) */
  replace(copy: D | null, how?: Applied): void | Promise<void>
  /** changes, in this order (from the server: others' first, then what's here and not sent yet, over them) */
  apply(changes: C[], how?: Applied): void | Promise<void>
  /** nothing here yet (a browser that has never been used) */
  empty(): boolean
  /** signed out: the account's data taken out of this browser, what's left as a browser never connected has it (default:
   *  `replace(null)`). Called as well as the account is switched for another here, before that one's data comes. `account`: whose it
   *  was (as in `Kept.account`): what the app puts aside for it goes by this, not by who's signed in now, the next account already.
   *  Awaited */
  clear?(account: string): void | Promise<void>
}

/** Where `Kept` is kept (the app's IndexedDB, say) */
export type Keep<C> = { load(): Promise<Kept<C> | undefined>; save(k: Kept<C>): Promise<void> }

export type SyncOptions<D, C> = {
  app: string
  local: Local<D, C>
  keep: Keep<C>
  /** which data: the account's (`sync`), or a shared workspace's (`sync/shares/<id>`) */
  stream?: string
  /** this browser's id, sent with its changes (default: one of its own, kept in localStorage) */
  device?: string
  /** changes after the last whole copy before another is sent */
  copyEvery?: number
  /** how the server is asked (default: through the hub) */
  api?: (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: unknown }>
  /** how often to look anyway, besides being told (ms) */
  every?: number
  /** may only read it (a viewer of a shared workspace): no whole copy sent; asked as it's needed */
  readOnly?: boolean | (() => boolean)
  /** who the account is (several engines of one page asking it once: the account's and each share's); default: GET /api/core/me */
  me?: () => Promise<{ id: number; space?: string }>
  /** changes the server turned down (403: no longer allowed, a viewer now): dropped, and the server's data taken again after.
   *  Told here first (to say so). */
  onRefused?: (changes: C[], status: number) => void
  /** a browser that had data of its own before it was ever connected, meeting an account that has data already: what was here
   *  (`mine`), before the account's takes its place. What it gives back is applied over the account's, as changes made here (the
   *  browser's data brought in as a workspace of its own, say); or it keeps `mine` aside for the person to choose later. `LATER`: not
   *  now (the person put the question off): `mine` is put back as it was, the account's isn't taken, and it's asked again next time. */
  onFirst?: (mine: D) => C[] | void | typeof LATER | Promise<C[] | void | typeof LATER>
}

type Served<C> = { seq: number; id: string; body: C }
type State<D, C> = { snapshot: { seq: number; body: D } | null; ops: Served<C>[]; head: number }

export class SyncError extends Error { constructor(public status: number, message: string) { super(message) } }
// (begin() put off by onFirst: not an error, nothing to try again)
const putOff = new Error('first connect put off')

const deviceId = () => {
  try { return localStorage.getItem('corecat:device') ?? (localStorage.setItem('corecat:device', crypto.randomUUID()), localStorage.getItem('corecat:device')!) } catch { return crypto.randomUUID() }
}

export function createSync<D, C>(o: SyncOptions<D, C>) {
  const base = `/api/${o.app}/${o.stream ?? 'sync'}`
  const COPY_EVERY = o.copyEvery ?? 500
  const device = o.device ?? deviceId()
  const call = o.api ?? ((m, p, b, h) => hub.api(m, p, b, h))
  let kept: Kept<C> = { account: '', seq: 0, copied: 0, pending: [] }
  // (what's kept, read at once: a change made before start goes over it, not in place of it)
  const loaded = o.keep.load().then((k) => { if (k) kept = { ...k, pending: [...k.pending, ...kept.pending] } }, () => {})
  let applying: Promise<void> = Promise.resolve() // (the app's replace and apply, one after another)
  const run = (f: () => void | Promise<void>) => (applying = applying.then(f).catch(console.error))
  const readOnly = () => (typeof o.readOnly === 'function' ? o.readOnly() : !!o.readOnly)
  let retry = 0, tries = 0
  const streamShare = o.stream?.startsWith('sync/shares/') ? o.stream.slice('sync/shares/'.length) : null
  let status: SyncStatus = 'off'
  let running = false, timer = 0, ticker = 0, pushing = false, pulling: Promise<void> | null = null
  let turn = 0 // (each start and stop another: one overtaken does nothing more)
  let who = 0 // (the account it's syncing: another, as the hub switches, and it starts over)
  let catching = true // (catching up: from a start, a reload or a reset, until a pull has brought it up to date)
  const listeners = new Set<(s: SyncStatus) => void>()
  const offs: (() => void)[] = []
  const set = (s: SyncStatus) => { if (s !== status) { status = s; listeners.forEach((f) => f(s)) } }
  const save = () => loaded.then(() => o.keep.save(kept)).catch(console.error)

  async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await call(method, base + path, body, kept.account ? { 'X-Corecat-Account': kept.account } : undefined)
    if (r.status === 409 && (r.body as { detail?: string })?.detail === 'another account is signed in') { if (streamShare) stop(); else void restart(); throw new SyncError(409, 'another account') }
    if (r.status >= 400) throw new SyncError(r.status, `${method} ${base}${path}: ${r.status}`)
    return r.body as T
  }

  /** A whole copy and the changes after it, in place of what's here (with what's not sent yet over it) */
  function take(there: State<D, C>) {
    catching = true
    run(() => o.local.replace(there.snapshot?.body ?? null, { catchingUp: true }))
    kept.seq = kept.copied = there.snapshot?.seq ?? 0
    settle(there.ops, true)
  }

  /** Changes from the server, in their order; what this browser hasn't sent yet stays over them */
  function settle(ops: Served<C>[], always = false) {
    if (!ops.length && !always) return
    const mine = new Set(kept.pending.map((p) => p.id))
    const theirs = ops.filter((p) => !mine.has(p.id))
    const changes = [...theirs.map((p) => p.body), ...kept.pending.map((p) => p.body)]
    const how = { catchingUp: catching }
    run(() => o.local.apply(changes, how))
    if (ops.length) kept.seq = Math.max(kept.seq, ops.at(-1)!.seq)
    void save()
  }

  let again = false // (asked for while one's on its way, which may have been answered before what it's asked for: told of a change, a send done)
  function pull(): Promise<void> {
    if (pulling) { again = true; return pulling }
    again = false
    pulling = (async () => {
      try {
        for (;;) {
          const got = await api<{ ops?: Served<C>[]; reload?: boolean; more?: boolean }>('GET', `/ops?after=${kept.seq}`)
          if (got.reload) { take(await api<State<D, C>>('GET', '/state')); if (again) { again = false; continue } break }
          settle(got.ops ?? [])
          if (again) { again = false; continue } // (once more, then: from where this one got to)
          if (!got.more) break
        }
        if (running) set(kept.pending.length ? 'sending' : 'synced')
        if (running) catching = false // (up to date: what comes from now on is someone's change just now)
        await copyNow()
      } catch (e) {
        again = false // (not over and over: the next ask, or the next look, tries again)
        if (running) set('offline')
        throw e
      } finally {
        pulling = null
        if (again && running) void pull().catch(() => {}) // (asked for while the whole copy was sent)
      }
    })()
    return pulling
  }

  const later = (ms = 400) => { clearTimeout(timer); timer = window.setTimeout(() => void push(), ms) }
  async function push() {
    if (pushing || !kept.pending.length || !running) return
    pushing = true
    let wait = 400
    set('sending')
    try {
      const going = kept.pending.slice(0, 500)
      const { acked } = await api<{ acked: { id: string }[] }>('POST', '/ops', { device, ops: going })
      const sent = new Set(acked.map((a) => a.id))
      kept.pending = kept.pending.filter((p) => !sent.has(p.id))
      void save()
      await pull()
    } catch (e) {
      if (e instanceof SyncError && e.status === 403 && running) {
        // (turned down: not allowed any more. Those changes go, and the server's data is taken again, over what they did here)
        const going = kept.pending.slice(0, 500)
        kept.pending = kept.pending.slice(going.length)
        o.onRefused?.(going.map((p) => p.body), 403)
        pushing = false
        await retake().catch(() => {})
        return
      }
      if (!(e instanceof SyncError) || e.status !== 409) console.warn(e)
      if (running) { set('offline'); wait = 15_000 }
    } finally {
      pushing = false
    }
    if (kept.pending.length && running) later(wait)
  }

  /** A whole copy, once enough has changed since the last (and nothing of this browser's is waiting) */
  async function copyNow() {
    if (readOnly() || kept.pending.length || kept.seq - kept.copied < COPY_EVERY) return
    await applying // (all that came applied first: a copy of it as it is)
    try {
      await api('PUT', '/snapshot', { seq: kept.seq, body: o.local.copy() })
    } catch (e) {
      if (e instanceof SyncError && e.status === 403) return // (may only read: none sent, and that's no trouble)
      throw e
    }
    kept.copied = kept.seq
    void save()
  }

  /** Whose data this is, and if it's not what's kept here, the server's in its place (or, new to the server, this browser's to it) */
  async function begin() {
    const me = o.me ? await o.me() : (await call('GET', '/api/core/me')).body as { id: number; space?: string }
    who = me.id
    const account = String(me.space ?? me.id)
    await loaded
    if (kept.account === account) {
      // (a share in step, as far as its keep says, but nothing of it here (its data went with another account's, before 1.6): taken again. One not
      // changed since it was shared is at 0 too; a share always has its root, so an empty one isn't here)
      if (streamShare && o.local.empty()) take(await api<State<D, C>>('GET', '/state'))
      return
    }
    const fresh = !kept.account // (made here before this browser was ever connected, or since an account was signed out)
    const before = fresh ? kept.pending : [] // (changes made here before: kept on, over whatever the account has)
    const held = { ...kept.held }
    // (another account's, not sent: kept for it, as at a sign-out)
    if (!fresh && kept.pending.length) held[kept.account] = [...(held[kept.account] ?? []), ...kept.pending]
    // (this account's, not sent when it was signed out here: sent now, over what the server has)
    const back = held[account] ?? []
    delete held[account]
    const was = kept, sent = back.length
    kept = { account, seq: 0, copied: 0, pending: back, ...(Object.keys(held).length && { held }) }
    // (not answered: as it was, to be begun again from the start; the data here isn't this account's yet)
    const there = await api<State<D, C>>('GET', '/state').catch((e) => {
      was.pending.push(...kept.pending.slice(sent)) // (made here meanwhile, over the data that's still here)
      kept = was
      void save()
      throw e
    })
    // (another account's data here: gone, with the app's other copies of it, as at a sign-out, before this one's comes)
    if (!fresh && o.local.clear) { run(() => o.local.clear!(was.account)); await applying }
    const theirs = !!there.snapshot || there.ops.length > 0
    const mine = fresh && !o.local.empty()
    if (!theirs && mine) {
      try { await api('PUT', '/snapshot', { seq: 0, first: true, body: o.local.copy() }) }
      catch (e) { if (e instanceof SyncError && e.status === 409) take(await api<State<D, C>>('GET', '/state')); else throw e } // (another browser started it first)
      if (back.length) run(() => o.local.apply(back.map((p) => p.body)))
    } else {
      const held = mine && o.onFirst ? o.local.copy() : null
      take(there)
      if (held !== null) {
        await applying
        const more = await o.onFirst!(held)
        if (more === LATER) {
          // (put off: this browser's data back as it was, no account's; what this account hadn't sent from here, held for it again)
          const keepHeld = { ...kept.held, ...(back.length && { [account]: back }) }
          kept = { account: '', seq: 0, copied: 0, pending: before, ...(Object.keys(keepHeld).length && { held: keepHeld }) }
          run(() => o.local.replace(held))
          await applying
          await save()
          throw putOff
        }
        if (more?.length) { kept.pending.push(...more.map((body) => ({ id: crypto.randomUUID(), body }))); run(() => o.local.apply(more)) }
      }
    }
    if (!mine) kept.pending.push(...before)
    void save()
  }

  async function start() {
    if (running) return
    clearTimeout(retry)
    // (not connected. The hub there and saying so: signed out (while the page was away, say), the data here no account's any more.
    // The hub not reached (offline): nothing's known, what's here stays)
    if (!hub.state.server && !o.api) { if (hub.state.hub) await forget(); return set('off') }
    running = true
    catching = true
    const mine = ++turn
    set('sending')
    try { await begin(); if (mine !== turn) return; tries = 0 } catch (e) {
      if (mine !== turn) return // (stopped, or started again, meanwhile)
      if (e === putOff) { running = false; return set('waiting') }
      // (not begun: tried again, a while on (longer each time), from the start)
      console.warn(e)
      running = false
      set('offline')
      retry = window.setTimeout(() => void start(), Math.min(60_000, 5000 * 2 ** tries++))
      return
    }
    // (told the moment the data moves on: the server, through the hub; and after a drop that couldn't be made up)
    offs.push(hub.on('server', (kind, data) => {
      const d = data as { app?: string; head?: number } | null
      if (kind === 'head' && !o.stream && d?.app === o.app && (d.head ?? 0) > kept.seq) void pull().catch(() => {})
      // (a share's: this one's, if the server says which; any, if it doesn't)
      const share = (data as { share?: string } | null)?.share
      if (kind === 'shares' && streamShare && (!share || share === streamShare) && (!(d?.head) || d.head > kept.seq)) void pull().catch(() => {})
    }))
    offs.push(hub.on('reset', () => { catching = true; void pull().catch(() => {}) }))
    // (the hub says 'change' for a question that failed, and for the next that didn't, too: only the bus open again after it wasn't is the
    // server back. Every one taken for that, a send that fails while reads go through was sent over a hundred times a second)
    let open = hub.state.bus === 'open'
    offs.push(hub.on('change', (s) => {
      const back = s.bus === 'open' && !open
      open = s.bus === 'open'
      if (!s.server) { stop(); if (s.hub) void forget(); return } // (the hub saying so: signed out; the hub gone: nothing known)
      if (s.user && s.user.id !== who) return void restart()
      if (back) { void pull().catch(() => {}); void push() } // (the server back: what waited here goes now, not at the next try)
    }))
    const online = () => { void pull().catch(() => {}); void push() }
    addEventListener('online', online)
    offs.push(() => removeEventListener('online', online))
    ticker = window.setInterval(() => void pull().catch(() => {}), o.every ?? 60_000)
    await pull().catch(() => {})
    void push()
  }

  function stop() {
    turn++
    running = false
    clearTimeout(timer); clearInterval(ticker); clearTimeout(retry)
    offs.splice(0).forEach((f) => f())
    set('off')
  }

  async function restart() { stop(); await start() }

  /** Signed out: what wasn't sent kept for the account, the data here cleared, as a browser never connected (nothing if it's no one's) */
  async function forget() {
    await loaded
    const was = kept.account
    if (!was) return
    const held = { ...kept.held }
    if (kept.pending.length) held[kept.account] = [...(held[kept.account] ?? []), ...kept.pending]
    kept = { account: '', seq: 0, copied: 0, pending: [], ...(Object.keys(held).length && { held }) }
    who = 0
    await save()
    run(() => (o.local.clear ? o.local.clear(was) : o.local.replace(null)))
    await applying
  }

  /** The server's data taken again, in place of what's here (what's not sent yet over it) */
  async function retake() {
    take(await api<State<D, C>>('GET', '/state'))
    await applying
    if (running) set(kept.pending.length ? 'sending' : 'synced')
    if (kept.pending.length) later()
  }

  return {
    start, stop, forget,
    /** The first-connect question asked again, after it was put off (status 'waiting') */
    askAgain: () => restart(),
    /** Changes made here (in this order), to be sent */
    change(...changes: C[]) {
      kept.pending.push(...changes.map((body) => ({ id: crypto.randomUUID(), body })))
      void save()
      if (running) later()
    },
    pull, push, retake,
    /** The account's data on the server, saved as it is now, before something that could lose it (a browser's data put in its place);
     *  `why`: the app's word for it. Kept a while (so many at most): listed, looked at, put back by the app */
    save: (why = '') => api<{ id: number; at: number; seq: number; why: string }>('POST', '/saved', { why }),
    saved: () => api<{ saved: { id: number; at: number; seq: number; why: string; size: number }[] }>('GET', '/saved').then((r) => r.saved),
    /** One saved: as /state has it (a whole copy and the changes after it), for the app to take in or pick from */
    savedState: (id: number) => api<{ id: number; at: number; why: string; snapshot: { seq: number; body: D } | null; ops: Served<C>[] }>('GET', `/saved/${id}`),
    dropSaved: (id: number) => api('DELETE', `/saved/${id}`),
    /** The app's replace and apply done (all the server's changes so far are in its data) */
    settled: () => applying,
    get status() { return status },
    get kept(): Readonly<Kept<C>> { return kept },
    on(fn: (s: SyncStatus) => void) { listeners.add(fn); return () => void listeners.delete(fn) },
  }
}
