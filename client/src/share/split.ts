// The data shown and its parts (as tabcat 1.x's lib/sync.js join and split had it): an app's data is a list of roots (tabcat's
// workspaces), any of which may be shared. A shared root is data of its own (its share's, kept in step between its members), not the
// account's: the account's data keeps only a stub where it goes in the list ({ id, type, share }); what's shown is the account's data with
// each stub replaced by its share's root, marked with the share's id. A stub whose share isn't here (not yet taken, or let go) is shown as
// a placeholder (`placeholder`), which the app doesn't show and nothing changes.
//
//   personal(shown)          the account's part: each shared root a stub
//   part(shown, id)          share `id`'s part: its root alone, unmarked; null: not here (or only a placeholder)
//   withPersonal(shown, f)   `f` (the account's changes, done on its part) done, and the shared roots put back in their places
//   withPart(shown, id, f)   the same for share `id`'s part
//   fill(shown, id, root, part)   share `id`'s data, taken whole, in its place (where its stub or placeholder is; else last)
//
// What the app's data is like is said by a Shape, so the same works for another app's (bibcat's collections, say).

export type Shape<D, R> = {
  roots(d: D): R[]
  setRoots(d: D, roots: R[]): void
  id(r: R): string
  /** the share a root is in (shown, a stub, or a placeholder); undefined: the account's own */
  share(r: R): string | undefined
  /** not here yet: a stub shown as a placeholder */
  isPlaceholder(r: R): boolean
  /** the stub the account's data keeps for a shared root */
  stub(r: R): R
  /** a stub, shown as a placeholder (hidden; nothing in it) */
  placeholder(stub: R): R
  /** a root as the share keeps it (the marks of sharing taken off) */
  own(r: R): R
  /** a share's root as shown: marked with its share */
  mark(r: R, share: string): R
  /** a share's whole data: its root alone */
  partOf(root: R): D
  /** the root of a share's data (null: none) */
  rootOf(part: D): R | null
  /** kept from the root shown when its share's data is taken whole (what only this browser keeps: cards open or shut, say) */
  carry?(was: R, next: R): R
}

export function shares<D, R>(s: Shape<D, R>) {
  const ready = (r: R) => !!s.share(r) && !s.isPlaceholder(r)
  /** The shares here (their roots shown, not placeholders): share id → root id */
  const here = (d: D) => new Map(s.roots(d).filter(ready).map((r) => [s.share(r)!, s.id(r)]))
  const hasAny = (d: D) => s.roots(d).some((r) => !!s.share(r))
  const findReady = (d: D, id: string) => s.roots(d).findIndex((r) => s.share(r) === id && !s.isPlaceholder(r))

  /** The account's part (a shallow copy: its own roots the same objects) */
  function personal(d: D): D {
    const p = { ...d } as D
    s.setRoots(p, s.roots(d).map((r) => (s.share(r) ? s.stub(r) : r)))
    return p
  }
  /** Share `id`'s part, or null */
  function part(d: D, id: string): D | null {
    const i = findReady(d, id)
    return i < 0 ? null : s.partOf(s.own(s.roots(d)[i]!))
  }
  /** The roots of the account's part with the shared ones shown: each stub replaced by its root here, else a placeholder */
  function rejoin(list: R[], shown: D): R[] {
    const have = new Map(s.roots(shown).filter(ready).map((r) => [s.id(r), r]))
    return list.map((r) => {
      const sh = s.share(r)
      if (!sh) return r
      const there = have.get(s.id(r))
      return there && s.share(there) === sh ? there : s.placeholder(s.stub(r))
    })
  }
  /** `f` done on the account's part of `d` (in place), the shared roots kept as they are */
  function withPersonal(d: D, f: (p: D) => void) {
    const p = personal(d)
    f(p)
    const roots = rejoin(s.roots(p), d)
    Object.assign(d as object, p)
    s.setRoots(d, roots)
  }
  /** `f` done on share `id`'s part of `d` (in place); its root stays where it is. False: not here */
  function withPart(d: D, id: string, f: (part: D) => void) {
    const i = findReady(d, id)
    if (i < 0) return false
    const p = s.partOf(s.own(s.roots(d)[i]!))
    f(p)
    const root = s.rootOf(p)
    const list = [...s.roots(d)]
    if (root) list[i] = s.mark(root, id)
    s.setRoots(d, list)
    return true
  }
  /**
   * Share `id`'s data taken whole (root id `rootId`), in place of what's shown of it (or its placeholder), or of the account's own root
   * with that id (shared from another browser, its mark not here yet); not there: last. Never in place of another share's root with that
   * id: then not put in at all (the app may say so)
   */
  function fill(d: D, id: string, rootId: string, data: D) {
    const root = s.rootOf(data)
    if (!root) return
    const list = [...s.roots(d)]
    const i = list.findIndex((r) => s.share(r) === id || (s.id(r) === rootId && !s.share(r)))
    if (i < 0 && list.some((r) => s.id(r) === rootId)) return
    const was = i >= 0 ? list[i]! : null
    let next = s.mark(root, id)
    if (was && !s.isPlaceholder(was) && s.carry) next = s.carry(was, next)
    if (i >= 0) list[i] = next
    else list.push(next)
    s.setRoots(d, list)
  }
  /** Share `id`'s root taken away (left, or let go) */
  function drop(d: D, id: string) {
    s.setRoots(d, s.roots(d).filter((r) => s.share(r) !== id))
  }
  /** Roots marked as a share's that aren't in any of `ids` (let go while this browser wasn't looking): taken away */
  function keepOnly(d: D, ids: Set<string>) {
    s.setRoots(d, s.roots(d).filter((r) => !s.share(r) || ids.has(s.share(r)!)))
  }
  /** Data that's the account's own entirely: shared roots as plain copies of them, placeholders left out (another account's data, say) */
  function ownCopy(d: D): D {
    const p = { ...d } as D
    s.setRoots(p, s.roots(d).filter((r) => !s.isPlaceholder(r)).map((r) => (s.share(r) ? s.own(r) : r)))
    return p
  }
  return { here, hasAny, personal, part, rejoin, withPersonal, withPart, fill, drop, keepOnly, ownCopy, ready }
}
