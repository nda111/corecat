// A list of things in groups, groups in groups, as a sidebar has them (bibcat's collections, askcat's chats): each row the app's own,
// the tree's the rest. Picked as any corecat list (../lib/list: a click, Ctrl and Shift, a box drawn on its empty space, the keys; on a
// touch screen, Back lets go first), carried as the page's drag carries things (../lib/drag: a finger holds first), and dropped:
// - into a group: the middle of its row (it's lit); held there a moment, a closed one opens;
// - before or after a row: its top or bottom edge (the others make room there, as in any corecat list). After the last in a group,
//   as far out as the pointer is: out of the group, or out of several (a line in the room says how far);
// - below the rows: at the end of the top.
// Never into itself, nor into what's in it. The keys: ↑ ↓ Home End (Shift: picks along), → opens a group or goes into it, ← closes it or
// goes to its group, Enter opens a row (onActivate), Space and Ctrl+A pick, Escape lets go.
//
//   (a row's content starts at 12px and its `inset`, as corecat's SideRow: where a drop after the last in a group goes is read from that)
//   const pick = createSelection('chats')                       (one for the page, as any list's)
//   <SortableTree id="chats" nodes={chats} group={(c) => c.kind === 'group'} open={open} onOpenChange={…} drag={drag} pick={pick}
//     payload={(ids) => ({ kind: 'chats', ids })} carried={(p) => (p.kind === 'chats' ? p.ids : null)}
//     onMove={(ids, to) => setChats((all) => moveIn(all, ids, to))} current={chatId} onActivate={openChat}
//     row={(c, s) => <SideRow … style={{ paddingLeft: 12 + s.inset }} />} />
//
// `nodes` is flat (../lib/tree): each its parent, those of one parent in the array's order. Other things the page carries (a list's
// references dropped into a group, say) are the app's own resolvers' to take: the tree takes only what `carried` says is its.
import { cn } from 'cn'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { dwell, type Dragging, type Drop } from '../lib/drag'
import { useList } from '../lib/list'
import { keysOf, type Selection } from '../lib/selection'
import { treeOf, type TreeNode, type TreeTo } from '../lib/tree'
import { easeOutSoft, stillNow, transitions } from '../motion'

export type { TreeNode, TreeTo } from '../lib/tree'

/** What the app draws a row with */
export type TreeRowState = {
  /** 0: at the top */
  depth: number
  /** how far in its row's content goes (px): depth × indent */
  inset: number
  /** it may hold others */
  group: boolean
  /** it has others in it now */
  hasChildren: boolean
  /** its others are shown */
  open: boolean
  /** opens it, or closes it (for the row's own arrow) */
  toggle: () => void
  picked: boolean
  /** the row the app shows (`current`) */
  current: boolean
}

type Props<N extends TreeNode, P> = {
  /** this list, among those the page's drag goes between */
  id: string
  nodes: readonly N[]
  /** which may hold others (default: every one) */
  group?: (n: N) => boolean
  /** the groups open now */
  open: ReadonlySet<string>
  onOpenChange: (id: string, open: boolean) => void
  /** the page's drag, and what's picked with these rows */
  drag: Dragging<P>
  pick: Selection
  /** what's carried when these are dragged (in the order shown, none in another of them); null: they can't be */
  payload: (ids: string[]) => P | null
  /** this tree's own things in what's carried (null: something else, for another part of the page to take) */
  carried: (p: P) => string[] | null
  /** dropped here: move them (../lib/tree's moveIn does it to a flat array). None: they can't be moved */
  onMove?: (ids: string[], to: TreeTo) => void
  /** the row shown (in a sidebar, where the app is): a click on another goes there, and Ctrl or Shift picks from it */
  current?: string | null
  /** a click on a row (Ctrl and Shift aside), or Enter. None: a click picks, as in any list */
  onActivate?: (id: string) => void
  row: (n: N, state: TreeRowState) => ReactNode
  /** px a level goes in (14) */
  indent?: number
  /** false: Back leaves what's picked alone (see useList's `back`) */
  back?: boolean
  /** what's carried, said (a chip) */
  label?: (ids: string[]) => string
  /** what scrolls it, for it to scroll while dragging near an end */
  scroller?: () => HTMLElement | null
  className?: string
  'aria-label'?: string
}

const DWELL_MS = 700
// (the middle of a group's row is into it, its edges before and after it)
const INTO = [0.28, 0.72] as const

export function SortableTree<N extends TreeNode, P>(props: Props<N, P>) {
  const { id, nodes, open, drag, pick, indent = 14 } = props
  const o = useRef(props)
  o.current = props
  const isGroup = (n: N) => props.group?.(n) ?? true
  const tree = useMemo(() => treeOf(nodes), [nodes])
  const rows = useMemo(() => tree.shown((k) => open.has(k)), [tree, open])
  const order = useMemo(() => rows.map((r) => r.node.id), [rows])
  const box = useRef<HTMLDivElement | null>(null)
  const at = useRef({ tree, rows, open })
  at.current = { tree, rows, open }

  const list = useList<P>({
    drag, pick, id, keys: order,
    payload: (keys) => { const ids = at.current.tree.outermost(keys); return ids.length && o.current.onMove ? o.current.payload(ids) : null },
    label: props.label && ((keys) => o.current.label!(keys)),
    scroller: () => o.current.scroller?.() ?? null,
    back: props.back,
    onOpen: (k) => o.current.onActivate?.(k),
    // (a plain click goes there, and is where Shift picks from; Ctrl or Shift picks, from the row shown if nothing is yet)
    click: props.onActivate ? (k, keys) => {
      if (!keys.ctrl && !keys.shift) { pick.set([], k); o.current.onActivate?.(k); return }
      const cur = o.current.current
      if (!pick.get().size && cur != null && cur !== k && order.includes(cur)) pick.set([cur], cur)
      return 'pick'
    } : undefined,
  })

  // Where carried rows would go (the tree's own; others are the page's other resolvers' to take). The others make room where it'd go,
  // as any corecat list's (../lib/list), closed up over what's carried (and what's in it); into a group, the room stays where it was
  // and the group is lit. A line in the room only where it says how far out (after the last in a group). Read from the rows where
  // they're seen, the room as it is: in the room, it's still where it was (else making room would move what's under the pointer, and
  // so the drop, again).
  const held = useRef(dwell(DWELL_MS))
  // (the room: before which row (null: at the end; undefined: where what's carried was, as when nothing's moved), and the drop it's for)
  const roomAt = useRef<{ before: string | null | undefined; drop: Drop | null }>({ before: undefined, drop: null })
  useEffect(() => drag.onDragEnd(() => { held.current.stop(); roomAt.current = { before: undefined, drop: null } }), [drag])
  useEffect(() => drag.addResolver((p, pt, el): Drop | null => {
    const el$ = box.current, ids = o.current.carried(p)
    if (!el$ || !ids || !o.current.onMove || !el$.contains(el)) return null
    const { tree: t, rows: shown, open: opens } = at.current
    const isGroup = (n: N) => o.current.group?.(n) ?? true
    const moving = t.outermost(ids)
    if (!moving.length) return null
    const bad = (k: string) => moving.some((m) => m === k || t.isInside(k, m))
    // (each row: where it is, and where it'd be with what's carried gone)
    let gone = 0
    const all = rowsIn(el$).map((x) => ({ el: x, k: x.dataset.treeRow!, top: x.offsetTop, height: x.offsetHeight }))
    const rest = all.flatMap((s) => (bad(s.k) ? ((gone += s.height), []) : [{ ...s, closed: s.top - gone }]))
    const room = drag.carriedAt().reduce((sum, c) => sum + c.rect.height, 0) || (rest[0]?.height ?? 32)
    const b = el$.getBoundingClientRect(), y = pt.y - b.top - el$.clientTop + el$.scrollTop
    // (the room now: where what's carried was, until it's been made elsewhere)
    const first$ = all.find((a) => bad(a.k)), was = first$ ? rest.filter((s) => s.top < first$.top).length : rest.length
    const r$ = roomAt.current, ix = r$.before === undefined ? was : r$.before === null ? rest.length : rest.findIndex((s) => s.k === r$.before)
    const now = ix < 0 ? was : ix
    const topOf = (gap: number) => rest[gap]?.closed ?? (rest.length ? rest.at(-1)!.closed + rest.at(-1)!.height : (all[0]?.top ?? 0))
    const seen = (i: number) => rest[i]!.closed + (i >= now ? room : 0)
    const go = (to: TreeTo, key: string, gap: number, extra: Partial<Drop> & { depth?: number } = {}): Drop | null => {
      if (!t.canGo(moving, to)) return null
      const { depth, ...more } = extra
      const before = rest[gap]?.k ?? null
      const d: Drop = {
        key, ...more,
        ...(depth != null && { line: { parent: el$, left: 8 + depth * indent, top: topOf(gap) + room / 2 - 1.5, width: Math.max(24, el$.clientWidth - 16 - depth * indent), height: 3 } }),
        show: () => {
          roomAt.current = { before, drop: d }
          rest.forEach((s, i) => drag.nudge(s.el, 0, s.closed + (i >= gap ? room : 0) - s.top))
          return () => { roomAt.current = { before: undefined, drop: null }; rest.forEach((s) => drag.nudge(s.el, 0, 0)) }
        },
        run: () => { o.current.onMove?.(moving, to); if (to.parent) o.current.onOpenChange(to.parent, true) },
      }
      return d
    }
    // (in the room: as it was. Nothing made yet: where what's carried is, as it is)
    const gapTop = topOf(now)
    if (y >= gapTop && y < gapTop + room) {
      if (r$.drop) return r$.drop
      held.current.over(null, () => {})
      const first = moving[0]!, sibs = t.children(t.parentOf(first)).filter((x) => !moving.includes(x.id) || x.id === first)
      return go({ parent: t.parentOf(first), before: sibs[sibs.findIndex((x) => x.id === first) + 1]?.id ?? null }, 'here', now)
    }
    const nextOf = (n: N) => { const sibs = t.children(t.parentOf(n.id)).filter((x) => !moving.includes(x.id)); return sibs[sibs.findIndex((x) => x.id === n.id) + 1]?.id ?? null }
    const i = rest.findIndex((_, j) => y < seen(j) + rest[j]!.height)
    // (below the rows: at the end of the top)
    if (i < 0) { held.current.over(null, () => {}); return go({ parent: null, before: null }, 'end', rest.length) }
    const s = rest[i]!, k = s.k, n = t.get(k)
    if (!n) { held.current.over(null, () => {}); return null }
    const part = (y - seen(i)) / s.height
    const depth = shown.find((r) => r.node.id === k)?.depth ?? 0
    const kids = t.children(k).filter((x) => !moving.includes(x.id)), opened = opens.has(k)
    if (isGroup(n) && part > INTO[0] && part < INTO[1]) {
      // (held there a moment, a closed one with things in it opens)
      held.current.over(!opened && kids.length ? s.el : null, () => o.current.onOpenChange(k, true))
      return go({ parent: k, before: null }, `into ${k}`, now, { into: s.el })
    }
    held.current.over(null, () => {})
    const after = isGroup(n) ? part >= INTO[1] : part >= 0.5
    if (!after) return go({ parent: t.parentOf(k), before: k }, `before ${k}`, i)
    // (after an open group with things in it: the first in it)
    if (isGroup(n) && opened && kids.length) return go({ parent: k, before: kids[0]!.id }, `before ${kids[0]!.id}`, i + 1)
    // (after the last in a group: as far out as the pointer is, among the groups it's the last of)
    const levels: { n: N; depth: number }[] = [{ n, depth }]
    for (let c = n, d = depth; nextOf(c) == null; ) {
      const p = t.parentOf(c.id)
      const pn = p == null ? null : t.get(p)
      if (!pn) break
      c = pn; d -= 1
      levels.push({ n: c, depth: d })
    }
    // (a row's content starts at 12px and its inset, as a sidebar row's: the pointer left of it is a level out)
    const want = Math.floor((pt.x - s.el.getBoundingClientRect().left - 12) / indent)
    const pickd = levels.find((l) => l.depth <= want) ?? levels.at(-1)!
    const to = { parent: t.parentOf(pickd.n.id), before: nextOf(pickd.n) }
    return go(to, `after ${pickd.n.id}`, i + 1, levels.length > 1 ? { depth: pickd.depth } : {})
  }), [drag, indent])

  // What's in a group being carried isn't seen meanwhile (it goes with it); the rows close up over it
  const carrying = drag.useDragging()
  const inCarried = useMemo(() => {
    const ids = carrying == null ? null : props.carried(carrying)
    if (!ids) return () => false
    const m = tree.outermost(ids)
    return (k: string) => m.some((a) => tree.isInside(k, a))
  }, [carrying, tree])

  // Rows put in another order (dropped, by the keys, a menu, another device) go on from where they were to where they are now; what
  // the drag carried and made room with, the drag lands itself (it does so after this, and wins)
  const seenAt = useRef<Map<string, DOMRect> | null>(null)
  const drawn = useRef(order)
  if (drawn.current !== order) {
    drawn.current = order
    seenAt.current = box.current ? new Map(rowsIn(box.current).map((x) => [x.dataset.treeRow!, x.getBoundingClientRect()])) : null
  }
  useLayoutEffect(() => {
    const seen = seenAt.current
    seenAt.current = null
    if (!seen || !box.current || stillNow()) return
    for (const x of rowsIn(box.current)) {
      const was = seen.get(x.dataset.treeRow!)
      if (!was || x.classList.contains('corecat-carried') || x.dataset.treeHidden != null) continue
      const r = x.getBoundingClientRect(), dy = was.top - r.top
      if (Math.abs(dy) < 0.5) continue
      x.animate([{ translate: `0px ${dy}px` }, { translate: '0px 0px' }], { duration: transitions.base.duration * 1000, easing: `cubic-bezier(${easeOutSoft.join(', ')})` })
    }
  }, [order])

  // ← and → as a tree has them; the rest as any list's
  function keyDown(e: KeyboardEvent<HTMLDivElement>) {
    const t = e.target as HTMLElement
    const mine = t === e.currentTarget || (t.dataset.pick === pick.name && t.closest('[data-list]') === e.currentTarget)
    if (mine && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const k = pick.cursor(), n = k == null ? undefined : tree.get(k)
      if (!n || !order.includes(n.id)) return list.props.onKeyDown(e)
      e.preventDefault()
      const kids = tree.children(n.id), opened = open.has(n.id)
      const step = (to: string) => { pick.step(to, keysOf(e), order); box.current?.querySelector(`[data-tree-row="${CSS.escape(to)}"]`)?.scrollIntoView({ block: 'nearest' }) }
      if (e.key === 'ArrowRight') {
        if (kids.length && !opened) props.onOpenChange(n.id, true)
        else if (kids.length) step(kids[0]!.id)
      } else if (kids.length && opened) props.onOpenChange(n.id, false)
      else { const p = tree.parentOf(n.id); if (p != null) step(p) }
      return
    }
    list.props.onKeyDown(e)
  }

  return (
    <div
      {...list.props}
      ref={(el) => { box.current = el; list.props.ref(el) }}
      role="tree"
      aria-label={props['aria-label']}
      onKeyDown={keyDown}
      className={cn('relative flex flex-col outline-none', props.className)}
    >
      <AnimatePresence initial={false}>
        {rows.map(({ node, depth }) => {
          const k = node.id, item = list.item(k), kids = tree.children(k).length > 0, opened = open.has(k)
          const state: TreeRowState = {
            depth, inset: depth * indent, group: isGroup(node), hasChildren: kids, open: opened && kids,
            toggle: () => props.onOpenChange(k, !opened), picked: list.picked.has(k), current: props.current === k,
          }
          return (
            <Row key={k}>
              <div
                {...item}
                role="treeitem"
                aria-level={depth + 1}
                aria-expanded={kids ? opened : undefined}
                data-tree-row={k}
                data-current={state.current || undefined}
                data-tree-hidden={inCarried(k) || undefined}
                style={{ '--tree-depth': depth } as CSSProperties}
                className="relative rounded-md transition-[background-color,box-shadow,opacity] duration-200 data-[tree-hidden]:opacity-0 data-[drop-into]:bg-primary/15 data-[drop-into]:ring-2 data-[drop-into]:ring-inset data-[drop-into]:ring-primary/50"
              >
                {props.row(node, state)}
              </div>
            </Row>
          )
        })}
      </AnimatePresence>
      {/* (room below the rows: a box drawn from there, a drop there goes at the end of the top) */}
      <div aria-hidden className="min-h-6 flex-1" />
    </div>
  )
}

/** A row that comes and goes as its group opens and closes: it grows from nothing, and shrinks back (gone meanwhile: not one to pick,
 *  nor where a drop lands) */
function Row({ children }: { children: ReactNode }) {
  const here = useIsPresent()
  return (
    <motion.div
      // (clipped only while it grows or shrinks: a row moving, or making room, goes past its own box)
      initial={{ opacity: 0, height: 0, overflow: 'hidden' }} animate={{ opacity: 1, height: 'auto', overflow: 'hidden', transitionEnd: { overflow: 'visible' } }}
      exit={{ opacity: 0, height: 0, overflow: 'hidden' }} transition={transitions.base}
      className="shrink-0" {...(!here && { inert: true, 'data-leaving': '' })}
    >
      {children}
    </motion.div>
  )
}

/** The rows in the page, those on their way out (and the copies a drag carries) aside */
const rowsIn = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-tree-row]')].filter((x) => !x.classList.contains('corecat-lifted') && !x.closest('[data-leaving]'))
