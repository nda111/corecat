// createSync alone, against a server made up here (no browser): what tabcat 2.0 asked of it (19_sharing.md) — a change before start
// kept over what was kept, read-only (no whole copy), changes turned down (403), taken again, the account told once (me), a browser's
// own data meeting an account's (onFirst), begun again after failing, a share's engine pulling for its own share only. Also a share's data taken whole (fill), and taken again (createShareStreams retake).
// Run: node client/test/sync.test.ts
import { hub } from '../src/app.ts'
import { createSync, LATER } from '../src/sync.ts'
import { shares } from '../src/share/split.ts'
import { createShareStreams } from '../src/share/streams.ts'
import { createShareLive } from '../src/share/live.ts'
import { shareApi } from '../src/share/api.ts'
import { flatShares, type FlatChange } from '../src/share/flat.ts'

// (Node has no window: what the engine asks of one, at run time)
const g = globalThis as unknown as Record<string, unknown>
g.window ??= globalThis
g.addEventListener ??= () => {}
g.removeEventListener ??= () => {}

const failed: string[] = []
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed.push(what) }
const until = async (f: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await new Promise((r) => setTimeout(r, 20)) } return f() }

type C = { add: string }
type D = { words: string[] }

/** A server's sync path, in memory: what it was asked, and what it'd answer */
function server(o: { refuse?: boolean; failFirst?: number; snapshot?: D | null; ops?: C[] } = {}) {
  const ops = (o.ops ?? []).map((body, i) => ({ seq: i + 1, id: `s${i}`, body }))
  let snap = o.snapshot ? { seq: 0, body: o.snapshot } : null, fails = o.failFirst ?? 0
  const asked: string[] = []
  const saved: { id: number; why: string; state: object }[] = []
  const api = async (method: string, path: string, body?: unknown) => {
    asked.push(`${method} ${path.replace(/^\/api\/[^/]+\//, '')}`)
    if (fails > 0) { fails--; throw new Error('unreachable') }
    if (path === '/api/core/me') return { status: 200, body: { id: 1 } }
    const p = path.replace(/^\/api\/toy\/(sync\/shares\/\w+|sync)/, '')
    if (method === 'GET' && p === '/state') return { status: 200, body: { snapshot: snap, ops, head: ops.length } }
    if (method === 'GET' && p.startsWith('/ops')) { const after = Number(new URL(`x:${p}`).searchParams.get('after')); return { status: 200, body: { ops: ops.filter((x) => x.seq > after) } } }
    if (method === 'POST' && p === '/ops') {
      if (o.refuse) return { status: 403, body: { detail: 'viewers may not change it' } }
      const got = (body as { ops: { id: string; body: C }[] }).ops
      for (const x of got) ops.push({ seq: ops.length + 1, id: x.id, body: x.body })
      return { status: 200, body: { acked: got.map((x) => ({ id: x.id })) } }
    }
    if (method === 'POST' && p === '/saved') { saved.push({ id: saved.length + 1, why: (body as { why: string }).why, state: { snapshot: snap, ops: [...ops] } }); return { status: 200, body: { id: saved.length, at: 1, seq: ops.length, why: (body as { why: string }).why } } }
    if (method === 'GET' && p === '/saved') return { status: 200, body: { saved: saved.map((x) => ({ id: x.id, why: x.why })) } }
    if (method === 'GET' && p.startsWith('/saved/')) { const x = saved.find((y) => y.id === Number(p.slice(7))); return x ? { status: 200, body: { id: x.id, why: x.why, ...x.state } } : { status: 404, body: {} } }
    if (method === 'PUT' && p === '/snapshot') { if (o.refuse) return { status: 403, body: {} }; snap = { seq: (body as { seq: number }).seq, body: (body as { body: D }).body }; return { status: 200, body: {} } }
    return { status: 404, body: {} }
  }
  return { api, asked, ops, get snap() { return snap } }
}

/** An app's data: words; and where the engine's Kept is kept */
function app(start: string[] = [], kept?: object) {
  let words = [...start]
  let store = kept
  return {
    local: { copy: () => ({ words: [...words] }), replace: (c: D | null) => { words = c ? [...c.words] : [] }, apply: (cs: C[]) => { for (const c of cs) if (!words.includes(c.add)) words.push(c.add) }, empty: () => !words.length },
    keep: { load: async () => store as never, save: async (k: object) => { store = JSON.parse(JSON.stringify(k)) } },
    get words() { return words }, get store() { return store as { account: string; pending: { body: C }[] } | undefined },
  }
}

// 1. a change made before start: over what was kept, not in its place
{
  const srv = server(), a = app(['x'], { account: '1', seq: 0, copied: 0, pending: [{ id: 'p1', body: { add: 'kept-before' } }] })
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: srv.api, device: 'd1', every: 600_000 })
  sync.change({ add: 'made-now' })
  await sync.start()
  await until(() => srv.ops.length === 2)
  check(srv.ops.map((x) => x.body.add).join() === 'kept-before,made-now', `a change made before start: sent after what was kept, nothing lost (${srv.ops.map((x) => x.body.add)})`)
  sync.stop()
}

// 2. the account told once (me), and read-only: no whole copy sent
{
  const srv = server({ ops: [{ add: 'a' }, { add: 'b' }, { add: 'c' }] }), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  let asked = 0
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: srv.api, device: 'd1', every: 600_000, copyEvery: 2, readOnly: true, me: async () => { asked++; return { id: 1 } } })
  await sync.start()
  await until(() => a.words.length === 3)
  check(asked === 1 && !srv.asked.includes('GET /api/core/me'), 'who the account is: from `me`, not asked of the server again')
  check(!srv.asked.some((x) => x.startsWith('PUT')) && sync.status === 'synced', `read-only: past copyEvery, no whole copy sent, and synced, not offline (${sync.status})`)
  sync.stop()
}

// 3. turned down (403): told, dropped, the server's data taken again
{
  const srv = server({ refuse: true, ops: [{ add: 'theirs' }] }), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  const refused: C[][] = []
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: srv.api, device: 'd1', every: 600_000, onRefused: (cs) => refused.push(cs) })
  await sync.start()
  a.local.apply([{ add: 'mine' }]); sync.change({ add: 'mine' })
  await until(() => refused.length > 0 && sync.status === 'synced')
  await sync.settled()
  check(refused.length === 1 && refused[0]![0]!.add === 'mine', 'a change turned down: told (onRefused)')
  check(!sync.kept.pending.length && a.words.join() === 'theirs' && sync.status === 'synced', `dropped, the server's data taken again over it, synced (${a.words}, ${sync.status})`)
  sync.stop()
}

// 4. a browser's own data meeting an account's: onFirst has it before it's replaced, and what it gives back is sent
{
  const srv = server({ snapshot: { words: ['on-server'] } }), a = app(['own'])
  let had: D | null = null
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: srv.api, device: 'd1', every: 600_000, onFirst: (mine) => { had = mine; return [{ add: 'brought: own' }] } })
  await sync.start()
  await until(() => srv.ops.length === 1)
  check(had !== null && (had as D).words.join() === 'own', "onFirst: the browser's own data, before the account's took its place")
  await sync.settled()
  check(a.words.join() === 'on-server,brought: own' && srv.ops[0]!.body.add === 'brought: own', `what it gave back: applied over the account's, and sent (${a.words})`)
  sync.stop()
}

// 4b. put off (onFirst gives LATER): this browser's data as it was, the account's not taken, nothing sent; asked again, and taken then
{
  const srv = server({ snapshot: { words: ['on-server'] } }), a = app(['own'])
  let asked = 0, answer: 'later' | 'now' = 'later'
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: srv.api, device: 'd1', every: 600_000,
    onFirst: () => { asked++; return answer === 'later' ? LATER : [{ add: 'brought' }] } })
  await sync.start()
  await sync.settled()
  check(sync.status === 'waiting' && a.words.join() === 'own' && !a.store?.account && srv.ops.length === 0,
    `put off: waiting, this browser's data as it was, no account's, nothing sent (${sync.status}, ${a.words}, '${a.store?.account}')`)
  sync.change({ add: 'meanwhile' })
  await new Promise((r) => setTimeout(r, 100))
  check(srv.ops.length === 0, 'a change meanwhile: not sent (no account yet)')
  answer = 'now'
  await sync.askAgain()
  await until(() => srv.ops.length === 1)
  await sync.settled()
  check(asked === 2 && a.words.join() === 'on-server,brought' && a.store?.account === '1', `asked again: the account's taken, the answer's changes over it (${asked}, ${a.words})`)
  sync.stop()
}

// 5. not begun (the server unreachable): tried again by itself
{
  const srv = server({ failFirst: 1 }), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: srv.api, device: 'd1', every: 600_000, me: () => srv.api('GET', '/api/core/me').then((r) => r.body as { id: number }) })
  await sync.start()
  const first = sync.status
  const back = await until(() => sync.status === 'synced', 8000)
  check(first === 'offline' && back, `not begun: offline, then begun again by itself (${first} -> ${sync.status})`)
  sync.stop()
}

// 6. a share's engine: pulls when the server says its share moved on, not another's
{
  const srv = server(), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: srv.api, device: 'd1', every: 600_000, stream: 'sync/shares/s1' })
  await sync.start()
  const pulls = () => srv.asked.filter((x) => x.startsWith('GET sync/shares/s1/ops')).length
  const before = pulls()
  const tell = (data: unknown) => (hub as unknown as { listeners: { server: Set<(k: string, d: unknown) => void> } }).listeners.server.forEach((f) => f('shares', data))
  tell({ app: 'toy', share: 's2', head: 9 }); await new Promise((r) => setTimeout(r, 100))
  const other = pulls() - before
  tell({ app: 'toy', share: 's1', head: 9 }); await until(() => pulls() > before + other)
  check(other === 0 && pulls() === before + 1, `told of another share: not pulled; of its own: pulled once (${other}, ${pulls() - before})`)
  sync.stop()
}

// 7. saved on the server before something that could lose it: listed, and looked at as it was
{
  const srv = server({ ops: [{ add: 'a' }] }), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: srv.api, device: 'd1', every: 600_000 })
  await sync.start()
  const s1 = await sync.save('replace')
  const list = await sync.saved()
  const one = await sync.savedState(s1.id)
  check(list.length === 1 && list[0]!.why === 'replace' && one.ops.length === 1 && one.ops[0]!.body.add === 'a', `saved: listed, and as it was (${JSON.stringify(list)})`)
  sync.stop()
}

// 8–12. signed out: the account's data leaves this browser, what wasn't sent kept for it alone
{
  const say = (state: object) => (hub as unknown as { listeners: { change: Set<(s: object) => void> } }).listeners.change.forEach((f) => f({ server: null, user: null, apps: {}, bus: 'none', problem: null, ...state }))
  const srv = server({ ops: [{ add: 'a' }] }), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  let offline = false, who = 1
  const api = (m: string, p: string, b?: unknown) => (offline && m === 'POST' ? Promise.reject(new Error('offline')) : srv.api(m, p, b))
  const mk = () => createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api, device: 'd1', every: 600_000, me: async () => ({ id: who }), onFirst: (mine) => mine.words.map((w) => ({ add: w })) })
  let sync = mk()
  await sync.start()
  await until(() => a.words.join() === 'a')
  offline = true
  sync.change({ add: 'unsent' })
  await new Promise((r) => setTimeout(r, 100))
  // (the hub there, gone: nothing known, nothing cleared)
  say({ hub: false })
  await new Promise((r) => setTimeout(r, 50))
  check(a.words.includes('a') && a.store?.account === '1', `the hub not reached (offline): the data here stays the account's (${a.words}, ${a.store?.account})`)
  sync = mk(); await sync.start(); await until(() => a.words.includes('unsent'))
  say({ hub: true })
  await until(() => a.store?.account === '')
  const st = a.store as unknown as { account: string; pending: { body: C }[]; held?: Record<string, { body: C }[]> }
  check(a.words.length === 0, `signed out: the account's data gone from here (${a.words})`)
  check(st.account === '' && st.pending.length === 0 && st.held?.['1']?.map((x) => x.body.add).join() === 'unsent', `what wasn't sent: kept for account 1 alone (${JSON.stringify(st.held)})`)
  // made while signed out: this browser's own, not the account's
  sync.change({ add: 'mine' })
  await new Promise((r) => setTimeout(r, 50))
  check((a.store as unknown as { pending: { body: C }[] }).pending.map((x) => x.body.add).join() === 'mine' && !srv.ops.some((x) => x.body.add === 'mine'), 'a change made signed out: kept as the browser\'s own, not sent')
  a.local.apply([{ add: 'mine' }])
  // another account in: account 1's kept changes never go to it
  offline = false; who = 2
  const toTwo: string[] = []
  const api2 = (m: string, p: string, b?: unknown) => { if (m === 'POST' && p.endsWith('/ops')) toTwo.push(...(b as { ops: { body: C }[] }).ops.map((x) => x.body.add)); return srv.api(m, p, b) }
  sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: api2, device: 'd1', every: 600_000, me: async () => ({ id: 2 }), onFirst: (mine) => mine.words.map((w) => ({ add: w })) })
  await sync.start()
  await until(() => toTwo.includes('mine'))
  const st2 = a.store as unknown as { account: string; held?: Record<string, { body: C }[]> }
  check(!toTwo.includes('unsent') && st2.held?.['1']?.length === 1, `another account in: account 1's change not sent to it, still kept (${toTwo}, ${JSON.stringify(st2.held)})`)
  sync.stop()
  // account 1 back (signed out of 2 first): its kept change sent now, once
  say({ hub: true }); await sync.forget()
  who = 1
  sync = mk(); await sync.start()
  await until(() => srv.ops.some((x) => x.body.add === 'unsent'))
  const st3 = a.store as unknown as { account: string; held?: Record<string, unknown[]> }
  check(srv.ops.filter((x) => x.body.add === 'unsent').length === 1 && !st3.held?.['1'] && st3.account === '1', `account 1 back: its kept change sent once, no longer kept (${JSON.stringify(st3.held)})`)
  check(a.words.includes('a') && a.words.includes('unsent'), `and its data here again, with that change (${a.words})`)
  sync.stop()
}

// 12b. switched for another account: the one before's data cleared (and whose it was said) before the other's comes; the server not
// answering meanwhile, nothing of it taken for the other's
{
  const srv = server({ ops: [{ add: 'theirs' }] }), a = app(['was ones'], { account: '1', seq: 3, copied: 0, pending: [{ id: 'p1', body: { add: 'unsent' } }] })
  const cleared: string[] = []
  let down = true
  const api = (m: string, p: string, b?: unknown) => (down ? Promise.reject(new Error('down')) : srv.api(m, p, b))
  const local = { ...a.local, clear: async (account: string) => { await new Promise((r) => setTimeout(r, 30)); cleared.push(`${account}:${a.words.join()}`); await a.local.replace(null) } }
  const sync = createSync<D, C>({ app: 'toy', local, keep: a.keep, api, device: 'd1', every: 600_000, me: async () => ({ id: 2 }) })
  await sync.start()
  check(a.words.join() === 'was ones' && a.store?.account === '1' && !cleared.length, `switched, the server not answering: still account 1's, none of it the other's (${a.store?.account})`)
  down = false; sync.stop(); await sync.start()
  await until(() => a.words.includes('theirs'))
  const st = a.store as unknown as { account: string; held?: Record<string, { body: C }[]> }
  check(cleared.join() === '1:was ones' && a.words.join() === 'theirs', `...then account 1's cleared, said whose, before the other's came (${cleared}; ${a.words})`)
  check(st.account === '2' && st.held?.['1']?.[0]?.body.add === 'unsent' && !srv.ops.some((x) => x.body.add === 'unsent'), `what account 1 hadn't sent: kept for it alone (${JSON.stringify(st.held)})`)
  sync.stop()
}

// 13–14. a share's data taken whole (split.ts fill): in its own place, never another share's with the same root id
{
  type R = { id: string; share?: string; ph?: boolean; open?: boolean }
  type Doc = { roots: R[] }
  const s = shares<Doc, R>({
    roots: (d) => d.roots, setRoots: (d, r) => { d.roots = r }, id: (r) => r.id, share: (r) => r.share, isPlaceholder: (r) => !!r.ph,
    stub: (r) => ({ id: r.id, share: r.share }), placeholder: (st) => ({ ...st, ph: true }), own: ({ share: _s, ph: _p, ...r }) => r,
    mark: (r, share) => ({ ...r, share }), partOf: (r) => ({ roots: [r] }), rootOf: (d) => d.roots[0] ?? null, carry: (was, next) => ({ ...next, open: was.open }),
  })
  const d: Doc = { roots: [{ id: 'w', share: 'A', open: true }, { id: 'mine' }] }
  s.fill(d, 'B', 'w', { roots: [{ id: 'w' }] })
  check(d.roots.length === 2 && d.roots[0]!.share === 'A', `another share's root with the same id: not taken, not put in twice (${JSON.stringify(d.roots)})`)
  s.fill(d, 'C', 'mine', { roots: [{ id: 'mine' }] })
  check(d.roots.length === 2 && d.roots[1]!.share === 'C', `the account's own root with that id (its mark not here yet): taken in its place, not twice (${JSON.stringify(d.roots)})`)
  s.fill(d, 'A', 'w', { roots: [{ id: 'w' }] })
  check(d.roots.length === 2 && d.roots[0]!.share === 'A' && d.roots[0]!.open === true, `its own place: taken there, what's carried kept (${JSON.stringify(d.roots)})`)
  s.fill(d, 'D', 'new', { roots: [{ id: 'new' }] })
  check(d.roots.length === 3 && d.roots[2]!.share === 'D', `nowhere here: last (${JSON.stringify(d.roots)})`)
}

// 15–16. one share's data taken again (createShareStreams retake): running, from the server, its unsent change over it; not running,
// its keep made to start from the server, that change kept for the account
{
  const srv = server({ snapshot: { words: ['s'] }, ops: [{ add: 'o1' }] })
  const words: string[] = []
  let store: Record<string, unknown> | undefined
  const api = async (m: string, p: string, b?: unknown) => (p === '/api/toy/sync/shares' ? { status: 200, body: { shares: [{ id: 's1', root: 'w', role: 'editor' }] } } : srv.api(m, p, b))
  const streams = createShareStreams<D, C>({
    app: 'toy', api, every: 600_000,
    local: () => ({ copy: () => ({ words: [...words] }), replace: (c) => { words.splice(0, words.length, ...(c?.words ?? [])) }, apply: (cs) => { for (const c of cs) if (!words.includes(c.add)) words.push(c.add) }, empty: () => !words.length }),
    keep: () => ({ load: async () => store as never, save: async (k) => { store = JSON.parse(JSON.stringify(k)) }, drop: async () => { store = undefined } }),
    list: { load: async () => undefined, save: async () => {} },
  })
  await streams.start()
  await until(() => streams.status('s1') === 'synced')
  words.splice(0); words.push('lost')
  await streams.retake('s1')
  check(words.join() === 's,o1', `running: the server's data taken again in place of what's here (${words})`)
  streams.stop()
  store = { account: '1', seq: 1, copied: 0, pending: [{ id: 'u1', body: { add: 'unsent' } }] }
  await streams.retake('s1')
  const k = store as { account: string; seq: number; pending: unknown[]; held?: Record<string, unknown[]> }
  check(k.account === '' && k.seq === 0 && !k.pending.length && k.held?.['1']?.length === 1, `not running: starts from the server, the unsent change kept for the account (${JSON.stringify(k)})`)
  words.splice(0)
  await streams.start()
  await until(() => words.includes('unsent'))
  check(words.join() === 's,o1,unsent', `started again: the server's data, that change over it (${words})`)
  streams.stop()
}

// 17–21. switched straight to another account and back, a share open: the streams let the one go, start for the other, and the share's
// data is here again with what wasn't sent; no flood of questions; nothing of one account's asked or kept as the other's
{
  type S = { listeners: { change: Set<(s: object) => void> } }
  const say = (id: number) => (hub as unknown as S).listeners.change.forEach((f) => f({ server: 'https://x', user: { id }, hub: true, apps: {}, bus: 'open', problem: null }))
  const srv = server({ snapshot: { words: ['s'] }, ops: [{ add: 'o1' }] })
  let who = 1, offline = false, asked = 0, slowList: Promise<void> | null = null
  const words: string[] = [], keeps = new Map<string, object>(), dropped: string[] = []
  let list: { account: string; refs: { id: string; root: string; role: string }[] } | undefined
  const api = async (m: string, p: string, b?: unknown, h?: Record<string, string>) => {
    asked++
    if (p === '/api/core/me') return { status: 200, body: { id: who } }
    if (p === '/api/toy/sync/shares' && slowList) await slowList
    if (h?.['X-Corecat-Account'] && h['X-Corecat-Account'] !== String(who)) return { status: 409, body: { detail: 'another account is signed in' } }
    if (p === '/api/toy/sync/shares') return { status: 200, body: { shares: who === 1 ? [{ id: 's1', root: 'w', role: 'editor' }] : [] } }
    if (offline && m === 'POST') throw new Error('offline')
    return srv.api(m, p, b)
  }
  const mk = () => createShareStreams<D, C>({
    app: 'toy', api, every: 600_000,
    local: () => ({ copy: () => ({ words: [...words] }), replace: (c) => { words.splice(0, words.length, ...(c?.words ?? [])) }, apply: (cs) => { for (const c of cs) if (!words.includes(c.add)) words.push(c.add) }, empty: () => !words.length }),
    keep: (id) => ({ load: async () => structuredClone(keeps.get(id)) as never, save: async (k) => { keeps.set(id, JSON.parse(JSON.stringify(k))) }, drop: async () => { dropped.push(id); keeps.delete(id) } }),
    list: { load: async () => list as never, save: async (v) => { list = JSON.parse(JSON.stringify(v)) } },
  })
  type K = { account: string; seq: number; held?: Record<string, { body: C }[]> }
  let streams = mk()
  await streams.start(); await until(() => streams.status('s1') === 'synced')
  offline = true
  await streams.change('s1', { add: 'unsent' })
  await new Promise((r) => setTimeout(r, 500))
  // (told only by the server's 409 at first, as a page is that hears of the switch late)
  who = 2; asked = 0
  await streams.refresh().catch(() => {})
  await new Promise((r) => setTimeout(r, 600))
  const k = keeps.get('s1') as K
  check(asked < 10 && !streams.running, `another account signed in: the streams stop, no flood (${asked} asked)`)
  check(!dropped.length && k.account === '' && k.seq === 0 && k.held?.['1']?.[0]?.body.add === 'unsent', `...the share's keep let go of, what wasn't sent held for account 1 (${JSON.stringify(k)})`)
  words.splice(0) // (as the account's clear takes it)
  say(2); await streams.start()
  check(streams.running && streams.refs.size === 0 && words.length === 0, `started for account 2: none of account 1's (${words})`)
  // (and back, the app asking to start before the streams hear of the switch: running still, for the one before)
  who = 1; offline = false; asked = 0
  await streams.start()
  await until(() => words.includes('unsent') && srv.ops.some((x) => x.body.add === 'unsent'))
  check(words.join() === 's,o1,unsent' && srv.ops.filter((x) => x.body.add === 'unsent').length === 1 && asked < 15, `back to account 1: the share here again, its unsent change sent once (${words}; ${asked} asked)`)
  // (a list asked for as the switch comes: not taken for the other's)
  let go = () => {}
  slowList = new Promise((r) => { go = r })
  const late = streams.refresh()
  who = 2; say(2); go(); slowList = null
  await late.catch(() => {}); await new Promise((r) => setTimeout(r, 100))
  check(!dropped.length && list?.account === '' && !streams.running, `a list on its way as it's switched: nothing dropped for it (${JSON.stringify(list)})`)
  // a new page for account 2, the list kept being account 1's (switched with the app closed)
  streams.stop(); list = { account: '1', refs: [{ id: 's1', root: 'w', role: 'editor' }] }
  keeps.set('s1', { account: '1', seq: 3, copied: 0, pending: [] }); words.splice(0)
  streams = mk(); await streams.start()
  check((keeps.get('s1') as K).seq === 0, 'a page begun with another account: the one before\'s shares taken anew when it is back')
  streams.stop()
  // a browser that lost its shares before this: its keep says they're here, they aren't
  who = 1; list = { account: '1', refs: [{ id: 's1', root: 'w', role: 'editor' }] }
  keeps.set('s1', { account: '1', seq: 3, copied: 0, pending: [] }); words.splice(0)
  streams = mk(); await streams.start(); await until(() => words.length === 3)
  check(words.join() === 's,o1,unsent', `a share gone from here though its keep says it's here: back by itself (${words})`)
  streams.stop()
  // (one never changed since it was shared: only the copy it was shared with, its keep at 0)
  const still = server({ snapshot: { words: ['root'] } }), real = srv.api
  srv.api = still.api
  keeps.set('s1', { account: '1', seq: 0, copied: 0, pending: [] }); words.splice(0)
  streams = mk(); await streams.start(); await until(() => words.length === 1)
  check(words.join() === 'root', `...and one never changed since it was shared (${words})`)
  streams.stop(); srv.api = real
}

// 22. sending fails, reading doesn't: tried again a while on, not at once
{
  const srv = server(), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  let posts = 0
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: (m, p, b) => { if (m === 'POST') { posts++; return Promise.reject(new Error('no')) } return srv.api(m, p, b) }, device: 'd1', every: 600_000 })
  await sync.start(); sync.change({ add: 'x' })
  await new Promise((r) => setTimeout(r, 2200))
  check(posts === 1 && sync.status === 'offline', `a send that failed: not sent again at once (${posts} in 2 s)`)
  sync.stop()
}

// 22b. told of a change while an answer from before it is still on its way: asked again after it (till 1.6 that was lost till the next look)
{
  const srv = server(), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  let gets = 0, let_ = () => {}
  const late = new Promise<void>((r) => { let_ = r })
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, device: 'd', me: async () => ({ id: 1 }), every: 600_000,
    api: async (m, p, b) => { const got = await srv.api(m, p, b); if (m === 'GET' && p.includes('/ops?after=') && ++gets === 2) { const was = structuredClone(got); await late; return was } return got } })
  await sync.start()
  const first = sync.pull() // (answered as it is now, the answer slow)
  await new Promise((r) => setTimeout(r, 20))
  await srv.api('POST', '/api/toy/sync/ops', { device: 'other', ops: [{ id: 'late1', body: { add: 'late' } }] })
  const told = sync.pull()
  let_(); await first; await told; await sync.settled()
  check(sync.kept.seq === 1 && gets === 3, `told of a change while an older answer was on its way: not lost (at ${sync.kept.seq}, asked ${gets} times)`)
  sync.stop()
}

// 23. the same through the hub, which says 'change' for a question that failed and for the next that didn't: no flood either, of the sync's
// nor of the shares' list and mail; the bus back after a drop, it's sent at once
{
  type H = { listeners: { change: Set<(s: object) => void> }; state: object }
  const h = hub as unknown as H, was = h.state
  const say = (o: object) => { h.state = { server: 'https://x', user: { id: 1 }, hub: true, apps: {}, bus: 'open', problem: null, ...o }; h.listeners.change.forEach((f) => f(h.state)) }
  const srv = server(), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  let down = true, posts = 0, gets = 0, bad = false, lists = 0
  const through = async (m: string, p: string, ok: () => Promise<{ status: number; body: unknown }>) => {
    await new Promise((r) => setTimeout(r, 2))
    if (down && (m === 'POST' || /\/mail\b/.test(p))) { bad = true; say({ problem: 'unreachable' }); throw new Error('unreachable') }
    if (bad) { bad = false; say({}) }
    return ok()
  }
  say({})
  const sync = createSync<D, C>({ app: 'toy', local: a.local, keep: a.keep, api: (m, p, b) => { if (m === 'POST') posts++; else gets++; return through(m, p, () => srv.api(m, p, b)) }, device: 'd1', every: 600_000 })
  await sync.start(); sync.change({ add: 'x' })
  await new Promise((r) => setTimeout(r, 2000))
  check(posts === 1 && gets < 6, `a send that fails while reads go through: tried once, not over and over (${posts} sent, ${gets} read in 2 s)`)
  const live = createShareLive(shareApi('toy', (m, p) => { lists++; return through(m, p, async () => ({ status: 200, body: { shares: [] } })) }))
  live.start()
  await new Promise((r) => setTimeout(r, 2000))
  check(lists <= 4, `...nor the shares' list and mail (${lists} asked in 2 s)`)
  down = false
  say({ bus: 'closed' }); say({ bus: 'open' })
  await until(() => srv.ops.length === 1, 1000)
  check(srv.ops.length === 1 && posts === 2, `the bus back after a drop: sent at once (${srv.ops.length}; ${posts} sent)`)
  sync.stop(); h.state = was
}

// 9. what's handed to the app says whether the engine is catching up (on start: all of it; a change pulled once synced: not)
{
  const srv = server({ snapshot: { words: ['s'] }, ops: [{ add: 'o1' }] }), a = app([], { account: '1', seq: 0, copied: 0, pending: [] })
  const how: boolean[] = []
  const local = { ...a.local, replace: (c: D | null, h?: { catchingUp: boolean }) => { how.push(!!h?.catchingUp); a.local.replace(c) }, apply: (cs: C[], h?: { catchingUp: boolean }) => { how.push(!!h?.catchingUp); a.local.apply(cs) } }
  const sync = createSync<D, C>({ app: 'toy', local, keep: a.keep, api: srv.api, device: 'd1', every: 600_000, me: async () => ({ id: 1 }) })
  await sync.start()
  await until(() => sync.status === 'synced')
  await sync.settled()
  check(how.length > 0 && how.every(Boolean), `starting: all of it handed over as catching up (${how})`)
  how.splice(0)
  srv.ops.push({ seq: srv.ops.length + 1, id: 'elsewhere', body: { add: 'live' } })
  await sync.pull()
  await sync.settled()
  check(how.length === 1 && how[0] === false && a.words.includes('live'), `a change from elsewhere once synced: not catching up (${how})`)
  sync.stop()
}

// 10. flat shares (bibcat's form): who owns what, each engine's part, where a change made here goes
{
  type T = { id: string; name?: string; parent?: string | null; cols?: string[]; share?: string; stub?: boolean; rank?: number }
  const lists: Record<string, Map<string, T>> = { item: new Map(), collection: new Map() }
  const stubs = new Map<string, T>()
  const applied: { from: string; changes: FlatChange<T>[] }[] = []
  const apply = (changes: FlatChange<T>[], from: string) => {
    applied.push({ from, changes })
    for (const c of changes) {
      if (c.value?.stub) { stubs.set(c.id, c.value); lists.collection!.delete(c.id); continue }
      if (c.kind === 'collection') stubs.delete(c.id)
      if (c.value) lists[c.kind]!.set(c.id, c.value); else lists[c.kind]!.delete(c.id)
    }
  }
  const flat = flatShares<T>({
    lists: { item: 'items', collection: 'collections' }, rootKind: 'collection',
    all: (k) => lists[k]!.values(), find: (k, id) => lists[k]!.get(id), stubs: () => stubs.values(), apply,
    id: (e) => e.id, share: (e) => e.share, mark: (e, sid) => { const { share: _s, ...rest } = e; return sid ? { ...rest, share: sid } : rest },
    isStub: (e) => !!e.stub, stub: (r, sid) => ({ id: r.id, parent: r.parent ?? null, rank: r.rank, share: sid, stub: true }),
    newStub: (id, sid) => ({ id, parent: null, share: sid, stub: true }),
    asRoot: (r) => ({ ...r, parent: null, rank: undefined }), place: (r, where) => ({ ...r, parent: where?.parent ?? null, rank: where?.rank }),
  })
  apply([
    { kind: 'collection', id: 'mine', value: { id: 'mine', name: 'Mine', parent: null } },
    { kind: 'collection', id: 'top', value: { id: 'top', name: 'Top', parent: null } },
    { kind: 'collection', id: 'c1', value: { id: 'c1', name: 'Shared', parent: 'top', rank: 2, share: 's1' } },
    { kind: 'collection', id: 'c2', value: { id: 'c2', name: 'Inside', parent: 'c1', share: 's1' } },
    { kind: 'item', id: 'r1', value: { id: 'r1', cols: ['mine'] } },
    { kind: 'item', id: 'r2', value: { id: 'r2', cols: ['c2'], share: 's1' } },
  ], 'test')
  const s1 = flat.shareLocal({ id: 's1', root: 'c1', role: 'editor' })
  const mine = flat.personal()
  check(mine.items!.map((x) => x.id).join() === 'r1' && mine.collections!.some((x) => x.id === 'c1' && x.stub && x.parent === 'top' && x.rank === 2) && !mine.collections!.some((x) => x.id === 'c2'),
    `the account's part: its own, a stub where the shared root goes (${JSON.stringify(mine)})`)
  const part = s1.copy()
  check(part.items!.map((x) => x.id).join() === 'r2' && part.collections!.find((x) => x.id === 'c1')?.parent === null && part.collections!.every((x) => !x.share),
    `the share's part: its things unmarked, its root at the top (${JSON.stringify(part)})`)
  // (the account's engine: its stub moved elsewhere moves the root shown, only where it goes)
  flat.accountLocal.apply([{ kind: 'collection', id: 'c1', value: { id: 'c1', parent: 'mine', share: 's1', stub: true } }])
  check(lists.collection!.get('c1')?.parent === 'mine' && lists.collection!.get('c1')?.name === 'Shared' && lists.collection!.get('c1')?.share === 's1', "the account's stub moved: the root shown goes there, the share's as it was")
  // (a change from the account's engine for what's a share's here now: not its to change)
  flat.accountLocal.apply([{ kind: 'item', id: 'r2', value: null }])
  check(lists.item!.has('r2'), "the account's engine taking away what's a share's here: left as it is")
  // (the share's engine: marked, its root kept where the account put it)
  s1.apply([{ kind: 'collection', id: 'c1', value: { id: 'c1', name: 'Renamed', parent: null } }, { kind: 'item', id: 'r3', value: { id: 'r3', cols: ['c1'] } }])
  check(lists.collection!.get('c1')?.name === 'Renamed' && lists.collection!.get('c1')?.parent === 'mine' && lists.item!.get('r3')?.share === 's1', "the share's changes: marked, its root where the account has it")
  // (where changes made here go)
  const named: string[] = []
  const r = flat.route([
    { kind: 'item', id: 'r1', value: { id: 'r1', cols: ['c2'], share: 's1' } },
    { kind: 'collection', id: 'c1', value: { id: 'c1', name: 'Again', parent: 'top', share: 's1' } },
    { kind: 'item', id: 'r2', value: { id: 'r2', cols: ['c2'], share: 's1', name: 'edited' } },
  ], [lists.item!.get('r1')!, lists.collection!.get('c1')!, lists.item!.get('r2')!], (sid, root) => named.push(`${sid}:${root.name}`))
  const to1 = r.shares.get('s1') ?? []
  check(r.account.some((c) => c.id === 'r1' && c.value === null) && to1.some((c) => c.id === 'r1' && c.value && !c.value.share),
    `a thing moved into a share: gone from the account's, put in the share's, unmarked (${JSON.stringify(r)})`)
  check(to1.some((c) => c.id === 'c1' && c.value?.parent === null && c.value?.name === 'Again') && r.account.some((c) => c.id === 'c1' && c.value?.stub && c.value.parent === 'top') && named.join() === 's1:Again',
    "the root: what it is to the share (at its top), where it goes to the account (its stub), the rename told")
  check(to1.some((c) => c.id === 'r2' && c.value?.name === 'edited') && !r.account.some((c) => c.id === 'r2'), "a share's thing changed: to the share only")
  // (one of the account's own shared just now: its root marked, the account gets its stub, not its going; and that, back from the
  // server, leaves the share on the screen)
  const own = lists.collection!.get('mine')!
  flat.roots.set('s3', 'mine')
  const shared = { ...own, share: 's3' }
  apply([{ kind: 'collection', id: 'mine', value: shared }], 'test')
  const r3 = flat.route([{ kind: 'collection', id: 'mine', value: shared }], [own])
  const stubGoes = r3.account.find((c) => c.id === 'mine')
  check(!!stubGoes?.value?.stub && stubGoes.value.share === 's3' && (r3.shares.get('s3') ?? []).some((c) => c.id === 'mine' && c.value && !c.value.share),
    `the account's own, shared just now: its stub to the account, the root to the share (${JSON.stringify(r3)})`)
  flat.accountLocal.apply(r3.account)
  check(lists.collection!.get('mine')?.share === 's3', 'that stub, back from the server: the share stays on the screen')
  // (the list: a share new to the account gets its stub; one gone, its things go)
  flat.onList([{ id: 's1', root: 'c1', role: 'editor' }, { id: 's2', root: 'n1', role: 'viewer' }], { gone: [] })
  check(stubs.get('n1')?.share === 's2', 'a share new to the account: its stub, where its data will go')
  flat.onList([{ id: 's2', root: 'n1', role: 'viewer' }], { gone: [{ id: 's1', root: 'c1', role: 'editor' }] })
  check(![...lists.item!.values(), ...lists.collection!.values()].some((x) => x.share === 's1'), "a share gone: its things gone from here")
}

console.log(failed.length ? `${failed.length} failed` : 'all passed')
;(globalThis as unknown as { process: { exit: (n: number) => void } }).process.exit(failed.length ? 1 : 0)
