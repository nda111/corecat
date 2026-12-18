// A tree of things kept flat, as an app keeps them: each says its parent (null: at the top), and those of one parent come in the order
// they're in the array. For corecat's SortableTree (../components/sortable-tree), and for the app to move things in its own data the same way.
//
//   const t = treeOf(chats)                     t.children(null), t.isInside(id, group), t.shown((id) => open.has(id))
//   setChats((all) => moveIn(all, ids, to))     what a SortableTree's onMove was told, done to the app's array

export type TreeNode = { id: string; parent: string | null }
/** Where things go: into `parent` (null: the top), before `before` (null: after the others there) */
export type TreeTo = { parent: string | null; before: string | null }
/** A row as it's shown: the thing, how deep it is (0: at the top) */
export type Shown<N> = { node: N; depth: number }

export function treeOf<N extends TreeNode>(nodes: readonly N[]) {
  const byId = new Map<string, N>()
  for (const n of nodes) byId.set(n.id, n)
  // (one whose parent isn't there, or is itself: at the top)
  const parentOf = (n: N) => (n.parent != null && n.parent !== n.id && byId.has(n.parent) ? n.parent : null)
  const kids = new Map<string | null, N[]>()
  for (const n of nodes) {
    const p = parentOf(n)
    const list = kids.get(p)
    if (list) list.push(n)
    else kids.set(p, [n])
  }
  /** `id` is in `ancestor`, however deep (not itself) */
  const isInside = (id: string, ancestor: string) => {
    const seen = new Set<string>()
    for (let n = byId.get(id); n; ) {
      const p = parentOf(n)
      if (p == null || seen.has(p)) return false
      if (p === ancestor) return true
      seen.add(p)
      n = byId.get(p)
    }
    return false
  }
  return {
    get: (id: string) => byId.get(id),
    parentOf: (id: string) => { const n = byId.get(id); return n ? parentOf(n) : null },
    children: (parent: string | null): readonly N[] => kids.get(parent) ?? [],
    isInside,
    /** Those of `ids` not in another of them (moving a group moves what's in it with it) */
    outermost: (ids: readonly string[]) => ids.filter((id) => byId.has(id) && !ids.some((a) => a !== id && isInside(id, a))),
    /** Whether `ids` may go to `to`: never into one of them, nor into what's in one of them */
    canGo: (ids: readonly string[], to: TreeTo) => to.parent == null || (byId.has(to.parent) && !ids.some((a) => a === to.parent || isInside(to.parent!, a))),
    /** The rows shown, top to bottom: what's in a group only while it's open */
    shown(open: (id: string) => boolean): Shown<N>[] {
      const out: Shown<N>[] = []
      const walk = (p: string | null, depth: number) => {
        for (const n of kids.get(p) ?? []) {
          out.push({ node: n, depth })
          if (open(n.id)) walk(n.id, depth + 1)
        }
      }
      walk(null, 0)
      return out
    },
  }
}
export type Tree<N extends TreeNode> = ReturnType<typeof treeOf<N>>

/**
 * `nodes` with `ids` moved to `to` (those of them in another of them go along inside it), in the order they had among themselves; a
 * new array, the moved ones new objects with their new parent. Nothing moves where it can't go (into itself, or what's in it).
 */
export function moveIn<N extends TreeNode>(nodes: readonly N[], ids: readonly string[], to: TreeTo): N[] {
  const t = treeOf(nodes)
  const going = t.outermost(ids)
  if (!going.length || !t.canGo(going, to)) return [...nodes]
  const set = new Set(going)
  const moved = nodes.filter((n) => set.has(n.id)).map((n) => ({ ...n, parent: to.parent }))
  const rest = nodes.filter((n) => !set.has(n.id))
  // (before `before`, if it's there and in `to.parent`; else after the last that's in `to.parent`; else at the end)
  const rt = treeOf(rest)
  let at = to.before != null && !set.has(to.before) && rt.parentOf(to.before) === to.parent && rt.get(to.before) ? rest.findIndex((n) => n.id === to.before) : -1
  if (at < 0) {
    const sibs = rt.children(to.parent), last = sibs[sibs.length - 1]
    at = last ? rest.indexOf(last) + 1 : rest.length
  }
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)]
}
