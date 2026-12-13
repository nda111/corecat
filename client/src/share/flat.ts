// Shares of flat data (bibcat's: references and collections, a reference in several collections at once), as split.ts is for data
// that's a list of self-contained roots (tabcat's workspaces). Made from bibcat 2.0's shares.ts, for any app whose data is lists of
// things changed one at a time ({ kind, id, value }).
//
// Each thing shown belongs to one owner: the account (its own data) or a share, said by its mark (`share`). A share's data is a small
// copy of the app's: its root (a thing of `rootKind`: a collection), what's in it, marked here with the share's id. The account's own data
// keeps, for each share, a stub: where its root goes (its parent and place, say), which each member chooses for themselves. A stub whose
// share's data isn't here yet is kept apart by the app (`stubs`), never shown.
//
//   const flat = flatShares<Thing>({ lists: { item: 'items', collection: 'collections' }, rootKind: 'collection', … })
//   createSync({ local: flat.accountLocal, … })                 the account's engine
//   createShareStreams({ local: flat.shareLocal, onList: (refs, ch) => flat.onList(refs, ch), … })
//   flat.route(changes, before)                                 a change made here: to the account's engine, or a share's
//
// What a change made here may do (a thing moved between owners: refused, moved, or copied, as the app's rules are) is the app's: it
// gives `route` the changes as they're to be, each thing marked with the owner it has after. A change from an engine touches only what that
// engine owns here: a thing moved into a share, its going from the account's own coming back from the server, isn't deleted.
import type { Applied, Local } from '../sync'
import type { ShareRef } from './api'

/** One change: a thing of `kind` (a list's), put (value) or gone (null) */
export type FlatChange<E> = { kind: string; id: string; value: E | null }
/** The data as an engine has it: each list's things (`lists` names them) */
export type FlatData<E> = Record<string, E[]>
/** Who a change came from: the account's engine, a share's, or the list of shares (stubs put in, shares let go) */
export type FlatFrom = 'account' | 'share' | 'list'

export type FlatOptions<E> = {
  /** each change kind and the list its things are in, in the data (bibcat: { item: 'items', collection: 'collections' }) */
  lists: Record<string, string>
  /** the kind a share's root is of */
  rootKind: string
  /** what's shown now, of a kind */
  all(kind: string): Iterable<E>
  /** one thing shown, of a kind */
  find(kind: string, id: string): E | undefined
  /** the stubs kept apart: shares whose data isn't here yet */
  stubs(): Iterable<E>
  /** changes to what's shown (a stub's: `isStub(value)`, kept apart by the app, in place of a thing of rootKind with its id) */
  apply(changes: FlatChange<E>[], from: FlatFrom, how?: Applied): void
  id(e: E): string
  /** the share a thing is in (shown, or a stub); undefined: the account's own */
  share(e: E): string | undefined
  /** the thing marked as share `sid`'s (undefined: the marks taken off: as the share's data, or the account's, keeps it) */
  mark(e: E, sid: string | undefined): E
  isStub(e: E): boolean
  /** the stub the account keeps for a shared root shown: where it goes, nothing else */
  stub(root: E, sid: string): E
  /** a stub for share `sid`'s root `id`, its data not here yet (new to the account: at the top, say) */
  newStub(id: string, sid: string): E
  /** a root as its share keeps it: where it goes taken off (at the top of the share's data) */
  asRoot(root: E): E
  /** the share's root, shown where the account's stub (or the root shown now) has it */
  place(root: E, where: E | undefined): E
}

export function flatShares<E>(o: FlatOptions<E>) {
  const kinds = Object.keys(o.lists)
  /** Each share's root id, as the account knows it (the list of shares, and what's here) */
  const roots = new Map<string, string>()
  const rootOf = (sid: string): string | undefined => {
    const known = roots.get(sid)
    if (known) return known
    for (const s of o.stubs()) if (o.share(s) === sid) return o.id(s)
    return undefined
  }
  const isRoot = (e: E | null | undefined, kind = o.rootKind) => !!e && kind === o.rootKind && !!o.share(e) && rootOf(o.share(e)!) === o.id(e)
  const unmarked = (e: E) => o.mark(e, undefined)
  const empty = (): FlatData<E> => Object.fromEntries(kinds.map((k) => [o.lists[k]!, [] as E[]]))
  const put = (c: FlatChange<E>) => ({ ...c })

  /** The account's own part: its things, a stub where each shared root goes */
  function personal(): FlatData<E> {
    const d = empty()
    for (const k of kinds) d[o.lists[k]!] = [...o.all(k)].filter((e) => !o.share(e))
    const r = d[o.lists[o.rootKind]!]!
    for (const e of o.all(o.rootKind)) if (isRoot(e)) r.push(o.stub(e, o.share(e)!))
    r.push(...o.stubs())
    return d
  }
  /** Share `sid`'s part, as its data has it (the marks off, its root at the top) */
  function part(sid: string): FlatData<E> {
    const d = empty(), root = rootOf(sid)
    for (const k of kinds) {
      d[o.lists[k]!] = [...o.all(k)].filter((e) => o.share(e) === sid).map((e) => (k === o.rootKind && o.id(e) === root ? o.asRoot(unmarked(e)) : unmarked(e)))
    }
    return d
  }
  /** Share `sid`'s things gone from here, and its stub (left, or let go) */
  function drop(sid: string): FlatChange<E>[] {
    const out: FlatChange<E>[] = []
    for (const k of kinds) for (const e of o.all(k)) if (o.share(e) === sid) out.push({ kind: k, id: o.id(e), value: null })
    for (const s of o.stubs()) if (o.share(s) === sid) out.push({ kind: o.rootKind, id: o.id(s), value: null })
    return out
  }
  /** A change from one engine, for a thing another owns here now: not that engine's to change */
  const others = (c: FlatChange<E>, owner: string | undefined) => {
    const here = o.find(c.kind, c.id)
    return !!here && o.share(here) !== owner
  }
  /** The account's changes, as shown: a stub where its share's root is here moves that root (only where it goes) */
  function shownAccount(changes: FlatChange<E>[]): FlatChange<E>[] {
    return changes.flatMap((c): FlatChange<E>[] => {
      if (c.kind !== o.rootKind) return others(c, undefined) ? [] : [c]
      const here = o.find(c.kind, c.id)
      if (c.value && o.isStub(c.value)) {
        const sid = o.share(c.value)
        if (sid) roots.set(sid, c.id)
        return here && o.share(here) === sid ? [{ ...c, value: o.place(here, c.value) }] : [c]
      }
      const stub = [...o.stubs()].find((s) => o.id(s) === c.id)
      // (a stub gone: the share let go of, elsewhere; but a thing of the account's that went into a share here: that share's now)
      if (!c.value && here && o.share(here) && !isRoot(here)) return []
      if (!c.value && ((here && o.share(here)) || (stub && o.share(stub)))) return drop(o.share(here ?? stub!)!)
      if (here && o.share(here)) return [] // (the account's own once; a share's now)
      return [c]
    })
  }
  /** A share's changes, as shown: marked, its root where the account put it */
  function shownShare(sid: string, changes: FlatChange<E>[]): FlatChange<E>[] {
    return changes.filter((c) => !others(c, sid)).map((c) => {
      if (!c.value) return c
      if (c.kind !== o.rootKind || c.id !== rootOf(sid)) return { ...c, value: o.mark(c.value, sid) }
      roots.set(sid, c.id)
      const where = o.find(c.kind, c.id) ?? [...o.stubs()].find((s) => o.id(s) === c.id)
      return { ...c, value: o.place(o.mark(c.value, sid), where) }
    })
  }
  const changesOf = (d: FlatData<E> | null): FlatChange<E>[] => {
    const out: FlatChange<E>[] = []
    // (roots first: what's in them after)
    for (const k of [o.rootKind, ...kinds.filter((x) => x !== o.rootKind)]) for (const e of d?.[o.lists[k]!] ?? []) out.push({ kind: k, id: o.id(e), value: e })
    return out
  }

  /** The account's engine's part (createSync's local) */
  const accountLocal: Local<FlatData<E>, FlatChange<E>> = {
    copy: personal,
    replace: (copy, how) => {
      const keep = new Set(changesOf(copy).map((c) => `${c.kind}:${c.id}`))
      const gone: FlatChange<E>[] = []
      for (const k of kinds) for (const e of o.all(k)) if (!o.share(e) && !keep.has(`${k}:${o.id(e)}`)) gone.push({ kind: k, id: o.id(e), value: null })
      // (a share whose stub isn't in it: let go of)
      const sids = new Set<string>()
      for (const e of o.all(o.rootKind)) if (isRoot(e) && !keep.has(`${o.rootKind}:${o.id(e)}`)) sids.add(o.share(e)!)
      for (const s of o.stubs()) if (!keep.has(`${o.rootKind}:${o.id(s)}`) && o.share(s)) sids.add(o.share(s)!)
      for (const sid of sids) gone.push(...drop(sid))
      o.apply([...gone, ...shownAccount(changesOf(copy))], 'account', how)
    },
    apply: (changes, how) => o.apply(shownAccount(changes), 'account', how),
    empty: () => Object.values(personal()).every((l) => !l.length),
  }

  /** Share `ref`'s engine's part (createShareStreams' local) */
  function shareLocal(ref: ShareRef): Local<FlatData<E>, FlatChange<E>> {
    const sid = ref.id
    roots.set(sid, ref.root)
    return {
      copy: () => part(sid),
      replace: (copy, how) => {
        const keep = new Set(changesOf(copy).map((c) => `${c.kind}:${c.id}`))
        const gone: FlatChange<E>[] = []
        for (const k of kinds) for (const e of o.all(k)) if (o.share(e) === sid && !keep.has(`${k}:${o.id(e)}`)) gone.push({ kind: k, id: o.id(e), value: null })
        o.apply([...gone, ...shownShare(sid, changesOf(copy))], 'share', how)
      },
      apply: (changes, how) => o.apply(shownShare(sid, changes), 'share', how),
      empty: () => Object.values(part(sid)).every((l) => !l.length),
    }
  }

  /** The shares as the server lists them (createShareStreams' onList): each has its place (a stub, for one new to the account); one gone,
   *  or let go while this browser wasn't looking, taken away. Applied here (from 'list') */
  function onList(refs: ShareRef[], change: { gone: ShareRef[] }) {
    for (const r of refs) roots.set(r.id, r.root)
    const made: FlatChange<E>[] = []
    const stubIds = new Set([...o.stubs()].map(o.id))
    for (const r of refs) if (!o.find(o.rootKind, r.root) && !stubIds.has(r.root)) made.push({ kind: o.rootKind, id: r.root, value: o.newStub(r.root, r.id) })
    for (const r of change.gone) made.push(...drop(r.id))
    const known = new Set(refs.map((r) => r.id)), gone = new Set(change.gone.map((r) => r.id))
    const stale = new Set<string>()
    for (const k of kinds) for (const e of o.all(k)) { const s = o.share(e); if (s && !known.has(s) && !gone.has(s)) stale.add(s) }
    for (const s of o.stubs()) { const x = o.share(s); if (x && !known.has(x) && !gone.has(x)) stale.add(x) }
    for (const s of stale) made.push(...drop(s))
    if (made.length) o.apply(made, 'list')
  }

  /**
   * Where changes made here go (`before`: each thing as it was, null: new): the account's engine, or a share's, each thing unmarked as its
   * owner keeps it. A thing whose owner changed: gone from the one it was in, put in the one it's in now. A share's root: its own data
   * (where it goes taken off) to the share, where it goes (its stub) to the account; renamed, `renamed` is told (for the server to call it
   * so in mail: the share api's about)
   */
  function route(changes: FlatChange<E>[], before: (E | null)[], renamed?: (sid: string, root: E) => void) {
    const account: FlatChange<E>[] = [], shares = new Map<string, FlatChange<E>[]>()
    const to = (sid: string, c: FlatChange<E>) => shares.set(sid, [...(shares.get(sid) ?? []), c])
    changes.forEach((c, k) => {
      const b = before[k] ?? null, was = b ? o.share(b) : undefined, now = c.value ? o.share(c.value) : was
      if (c.value && o.isStub(c.value)) return void account.push(c)
      // (a share's root: one already, or the account's own just shared (marked with its share now): either way the root's branch)
      const sid = c.kind !== o.rootKind ? undefined
        : now && c.value && c.id === rootOf(now) ? now
        : was && b && isRoot(b) ? was : undefined
      if (sid) {
        // (the root: what it is, the share's; where it goes, the account's)
        if (c.value) { to(sid, put({ ...c, value: o.asRoot(unmarked(c.value)) })); account.push({ ...c, value: o.stub(c.value, sid) }); renamed?.(sid, c.value) }
        else account.push(c)
        return
      }
      if (b && was !== now) {
        if (was) to(was, { ...c, value: null })
        else account.push({ ...c, value: null })
      }
      if (!c.value) { if (was) to(was, c); else account.push(c); return }
      if (now) to(now, { ...c, value: unmarked(c.value) })
      else account.push(c)
    })
    return { account, shares }
  }

  return { roots, rootOf, isRoot, personal, part, drop, accountLocal, shareLocal, onList, route }
}
export type FlatShares<E> = ReturnType<typeof flatShares<E>>
