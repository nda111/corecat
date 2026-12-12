// createSync alone, against a server made up here (no browser): what tabcat 2.0 asked of it (19_sharing.md) — a change before start
// kept over what was kept, read-only (no whole copy), changes turned down (403), taken again, the account told once (me), a browser's
// own data meeting an account's (onFirst), begun again after failing, a share's engine pulling for its own share only. Also a share's data taken whole (fill), and taken again (createShareStreams retake).
// Run: node client/test/sync.test.ts
import { hub } from '../src/app.ts'
import { createSync } from '../src/sync.ts'
import { shares } from '../src/share/split.ts'
import { createShareStreams } from '../src/share/streams.ts'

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

console.log(failed.length ? `${failed.length} failed` : 'all passed')
;(globalThis as unknown as { process: { exit: (n: number) => void } }).process.exit(failed.length ? 1 : 0)
