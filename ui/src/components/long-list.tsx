// A long list (1.6.0): thousands of rows as quick as ten. Each row keeps one light element in the page, its shell, as high as the row was
// last seen (or an estimate); what's in it is only there near sight. The shells are in flow, in the app's own column or grid, so what the
// page does with rows goes on with those out of sight too: the list is as high as it is, the browser keeps its place, a box meets
// them, a drag carries them and drops on them, scrollIntoView finds them, and a screen reader counts them all. (Why not taken out of the
// page altogether: each of those would be worked out again, in corecat and in every app; and 2,000 empty elements cost next to nothing,
// what's in them does.)
//
//   <div role="listbox">                                        (the app's own, in a ScrollArea; positioned, for a grid)
//     <LongList ref={long} keys={ids} estimate={33}>
//       {items.map((i) => (
//         <LongRow key={i.id} id={i.id} data-row={i.id} far={{ role: 'option', 'aria-label': i.name, 'data-item': i.id }}>
//           <Reference item={i} />                              (a memo component: what's in a row is drawn again only as it changes)
//         </LongRow>))}
//     </LongList>
//   </div>
//
// A row new in the list opens its room, one gone closes it, one that moved glides (a grid: one gone leaves its place at once, the others
// glide); those in sight only: the others are there, or gone, at once, what's seen staying where it is. Scrolled into sight or out of it,
// nothing plays. A row out of sight keeps what's in it while the focus is in it, it's pressed or carried, or a menu of it is open.
// Up to `from` rows, all are whole, always. For things that aren't rows (a board's cards, only their bodies left out): NearList, useNear.
import { Component, createContext, useContext, useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentProps, type ReactElement, type ReactNode, type Ref, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { meets, type Box } from '../lib/marquee'
import { easeOutSoft, stillNow, transitions } from '../motion'
import { useScroller } from './scroll-area'

const NEAR = 600 // how far out of sight what's in a row comes (px); it goes at twice that, so a little to and fro changes nothing
const SOON = 100 // (how far what's in it must be there at once, as it's scrolled to)
const FROM = 100
const MANY = 40 // (as many new at once: they fade in where they are, without each opening its room)
const EASE = `cubic-bezier(${easeOutSoft.join(', ')})`
const ms = () => transitions.base.duration * 1000

export type LongListHandle = {
  /** Scrolls as little as shows it whole, what's in it there before it's seen. False: not in the list */
  show(key: string): boolean
  /** Has what's in it there now, wherever it is, and for two seconds at least: to look for something in it, and scroll to that */
  bring(key: string): boolean
  /** Those a box on the screen touches, in order, in sight or not, only a few of them measured */
  meeting(box: Box): string[]
  /** Where it is on the screen now */
  place(key: string): DOMRect | undefined
  /** How many there are in a grid's row */
  across(): number
  /** The scroller was put somewhere else, or what's above the list changed, just now: what's in sight is there before that's seen */
  look(): void
}

type Row = { key: string; el: HTMLElement; near: boolean; room?: number; set: (near: boolean) => void; busy?: boolean; brought?: number; flip?: Animation; fresh?: boolean }

class Near {
  rows = new Map<string, Row>()
  keys: readonly string[] = []
  /** those in sight itself, as last looked */
  seen = new Set<string>()
  from = FROM
  keep: ((key: string, el: HTMLElement) => boolean) | undefined
  scroller: () => HTMLElement | null = () => null
  pressed: Element | null = null
  mounted = false
  /** each holds a lot (a card) */
  heavy = false
  private there: { keys: readonly string[]; size: number; rows: [string, Row][] } | null = null

  get whole() { return this.keys.length <= this.from }
  /** the list's rows in the page, in order */
  list() {
    if (this.there?.keys !== this.keys || this.there.size !== this.rows.size) {
      this.there = { keys: this.keys, size: this.rows.size, rows: this.keys.flatMap((k) => { const r = this.rows.get(k); return r ? [[k, r] as [string, Row]] : [] }) }
    }
    return this.there.rows
  }
  add(key: string, row: Row) { this.rows.set(key, row); this.there = null }
  drop(key: string, row: Row) { if (this.rows.get(key) === row) { this.rows.delete(key); this.there = null } }

  /** [from, to): those between two heights on the screen */
  between(top: number, bottom: number): [number, number] {
    const rows = this.list(), first = (is: (r: DOMRect) => boolean, lo = 0) => {
      let hi = rows.length
      while (lo < hi) { const mid = (lo + hi) >> 1; if (is(rows[mid]![1].el.getBoundingClientRect())) hi = mid; else lo = mid + 1 }
      return lo
    }
    const a = first((r) => r.bottom > top)
    return [a, first((r) => r.top >= bottom, a)]
  }
  private held(key: string, { el, busy, brought }: Row) {
    return busy || (!!brought && performance.now() < brought) || el.contains(this.pressed) || el.contains(document.activeElement) || el.matches('.corecat-carried, [data-state=open]') || !!el.querySelector('[data-state=open], .corecat-carried') || !!this.keep?.(key, el)
  }
  /** Those in sight are whole at once, and those near it, and no more those far from it: rows, together; cards (`heavy`), one a frame of
   *  all the page's, as several beside each other would come at once. `now`: drawn at once (not while React is drawing) */
  look(now = true) {
    const scroller = this.scroller()
    if (!scroller || !scroller.isConnected) return
    // (again while what came is another height than was thought, and more is in sight with it)
    for (let turn = 0; turn < 4; turn++) {
      const rows = this.list(), view = scroller.getBoundingClientRect(), must: Row[] = [], soon: Row[] = [], far: Row[] = []
      const [a, b] = this.between(view.top, view.bottom)
      this.seen = new Set(rows.slice(a, b).map(([k]) => k))
      if (this.whole) { for (const [, r] of rows) if (!r.near) must.push(r) }
      // (not shown at all: as it is)
      else if (view.height) {
        const [m, n] = this.between(view.top - SOON, view.bottom + SOON), [from, to] = this.between(view.top - NEAR, view.bottom + NEAR), [first, last] = this.between(view.top - 2 * NEAR, view.bottom + 2 * NEAR)
        rows.forEach(([k, r], i) => {
          if (i >= from && i < to) { if (!r.near) (i >= m && i < n ? must : soon).push(r) }
          else if (r.near && (i < first || i >= last) && !this.held(k, r)) far.push(r)
        })
      }
      // (rows all together: each time anything's drawn costs the same again, light as they are)
      const some = (rows: Row[]) => (this.heavy ? rows.slice(0, one()) : rows)
      const come = [...must, ...(soon.length ? some(soon) : [])], go = far.length ? some(far) : []
      if (come.length - must.length < soon.length || go.length < far.length) later(this)
      if (!come.length && !go.length) return
      const tell = () => {
        for (const r of go) r.room = r.el.getBoundingClientRect().height
        for (const r of go) r.set(r.near = false)
        for (const r of come) r.set(r.near = true)
      }
      if (!now) { tell(); queueMicrotask(() => this.look()); return }
      this.settled(tell)
      if (!must.length) return
    }
  }
  /** Drawn now, what's seen staying where it is: the browser sees to that; one that doesn't (Safari): done here */
  private settled(change: () => void) {
    const scroller = this.scroller(), view = anchors ? null : scroller?.getBoundingClientRect()
    const held = view && this.list().slice(...this.between(view.top, view.bottom)).find(([, r]) => r.near)?.[1], was = held?.el.getBoundingClientRect().top
    flushSync(change)
    if (held && was !== undefined) { const by = held.el.getBoundingClientRect().top - was; if (Math.abs(by) >= 1) scroller!.scrollTop += by }
  }
}

// (whether this frame may still have one drawn that needn't be yet, of every list's in the page; and those with more to do in the next)
let frame: unknown = null, next = 0
const one = () => { const now = document.timeline.currentTime; if (now === frame) return 0; frame = now; return 1 }
const behind = new Set<Near>()
function later(list: Near) {
  behind.add(list)
  next ||= requestAnimationFrame(() => { next = 0; const lists = [...behind]; behind.clear(); for (const l of lists) l.look() })
}
const anchors = typeof CSS === 'undefined' || CSS.supports('overflow-anchor', 'auto')

const List = createContext<Near | null>(null)

type Shared = {
  ref?: Ref<LongListHandle>
  /** all of them, in order */
  keys: readonly string[]
  /** up to so many, all are whole (100) */
  from?: number
  /** one to keep whole though out of sight, besides those kept anyway */
  keep?: (key: string, el: HTMLElement) => boolean
  /** what scrolls it, if it isn't in a ScrollArea */
  scroller?: () => HTMLElement | null
}

function useList({ ref, keys, from = FROM, keep, scroller }: Shared, heavy = false) {
  const area = useScroller(), near = useRef<Near>(null)
  const store = (near.current ??= new Near())
  // (as it's drawn: the rows being drawn now ask it)
  store.keys = keys
  store.from = from
  store.heavy = heavy
  store.keep = keep
  store.scroller = () => scroller?.() ?? area.current ?? store.list()[0]?.[1].el.closest<HTMLElement>('[data-scroller]') ?? null
  useImperativeHandle(ref, (): LongListHandle => ({
    show(key) {
      const row = store.rows.get(key)
      if (!row) return false
      for (let i = 0; i < 3; i++) { row.el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); store.look() }
      return true
    },
    bring(key) {
      const row = store.rows.get(key)
      if (!row) return false
      row.brought = performance.now() + 2000
      if (!row.near) flushSync(() => { row.near = true; row.set(true) })
      return true
    },
    meeting(box) {
      const [a, b] = store.between(box.top, box.bottom)
      return store.list().slice(a, b).filter(([, r]) => meets(r.el.getBoundingClientRect(), box)).map(([k]) => k)
    },
    place: (key) => store.rows.get(key)?.el.getBoundingClientRect(),
    across() {
      const rows = store.list(), top = rows[0]?.[1].el.offsetTop
      const n = rows.findIndex(([, r]) => r.el.offsetTop !== top)
      return Math.max(1, n < 0 ? rows.length : n)
    },
    look: () => store.look(),
  }), [store])
  useLayoutEffect(() => { store.look(false) })
  useLayoutEffect(() => {
    store.mounted = true
    const el = store.scroller()
    if (!el) return
    const listening = new AbortController(), on = { signal: listening.signal, passive: true, capture: true }
    const look = () => store.look()
    const resized = new ResizeObserver(look)
    resized.observe(el)
    if (el.firstElementChild) resized.observe(el.firstElementChild)
    el.addEventListener('scroll', look, { signal: listening.signal, passive: true })
    el.addEventListener('pointerdown', (e) => { store.pressed = e.target as Element }, on)
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { store.pressed = null }, on)
    return () => { listening.abort(); resized.disconnect() }
  }, [store, keys.length > 0])
  return store
}

/** Things of which only a part is left out far from sight (a board's cards, their bodies: `useNear` in each), one below the other */
export function NearList({ children, ...shared }: Omit<Shared, 'from'> & { children: ReactNode; /** (none: a few cards may hold a lot) */ from?: number }) {
  return <List value={useList({ from: 0, ...shared }, true)}>{children}</List>
}

/** Whether what `id` of the NearList is near sight, and as high as it was (px) if not: `ref` on the box what's in it goes in, always in the
 *  page:  <div ref={ref} style={near ? undefined : { height: room }}>{near && <Body />}</div> */
export function useNear(id: string, estimate: number, el?: RefObject<HTMLElement | null>): { ref: (el: HTMLElement | null) => void; near: boolean; room: number } {
  const store = useContext(List), row = useRef<Row | null>(null), own = useRef<HTMLElement | null>(null)
  const [near, set] = useState(() => !store || store.whole)
  useLayoutEffect(() => {
    const at = el?.current ?? own.current
    if (!store || !at) return
    const mine = row.current = { ...row.current, key: id, el: at, near: row.current?.near ?? near, set }
    store.add(id, mine)
    return () => store.drop(id, mine)
  }, [store, id])
  return { ref: (x) => { own.current = x }, near, room: row.current?.room ?? estimate }
}

type ListProps = Shared & {
  /** how high a row not seen yet is thought to be (px) */
  estimate: number
  /** they're in a grid, several in a row */
  grid?: boolean
  /** nothing glides nor slides out now (a drag's drop does its own gliding): one gone only gives up its room */
  still?: boolean
  /** one for each of `keys`, in that order: a LongRow, or a component of the app's that draws one */
  children: ReactElement[]
}
type RowProps = Omit<ComponentProps<'div'>, 'id'> & { id: string; far?: ComponentProps<'div'> & { [data: `data-${string}`]: string | undefined }; children: ReactNode; [data: `data-${string}`]: string | undefined }

const Rows = createContext<{ estimate: number; grid: boolean; still: boolean; gone: (key: string) => void; places: Map<string, DOMRect>; news: ReadonlySet<string> } | null>(null)
const Leaving = createContext(false)

export function LongList({ estimate, grid = false, still = false, children, ...shared }: ListProps) {
  const store = useList(shared)
  return <List value={store}><Coming store={store} keys={shared.keys} estimate={estimate} grid={grid} still={still}>{children}</Coming></List>
}

type ComingProps = Pick<ListProps, 'keys' | 'estimate' | 'grid' | 'still' | 'children'> & { store: Near }
type ComingState = { keys: readonly string[]; rows: ReactElement[]; leaving: ReadonlyMap<string, ReactElement>; order: readonly string[]; news: ReadonlySet<string>; over: ReadonlySet<string> }
type Snapshot = { places: Map<string, DOMRect>; from: number } | null
const same = (a: readonly string[], b: readonly string[]) => a === b || (a.length === b.length && a.every((k, i) => k === b[i]))

/** Who comes, goes and moves: a class, as only one is told just before the page changes (where each row is then) */
class Coming extends Component<ComingProps, ComingState, Snapshot> {
  override state: ComingState = { keys: this.props.keys, rows: this.props.children, leaving: new Map(), order: this.props.keys, news: new Set(), over: new Set() }
  places = new Map<string, DOMRect>()

  static getDerivedStateFromProps({ keys, children, store }: ComingProps, was: ComingState): Partial<ComingState> | null {
    if (keys === was.keys && children === was.rows && !was.over.size) return null
    const now = new Set(keys), leaving = new Map(was.leaving)
    for (const k of was.over) leaving.delete(k)
    for (const k of leaving.keys()) if (now.has(k)) leaving.delete(k)
    let news: ReadonlySet<string> = was.news
    if (!same(keys, was.keys)) {
      const had = new Set(was.keys)
      news = new Set(keys.filter((k) => !had.has(k)))
      // (those seen stay till they've gone)
      was.keys.forEach((k, i) => { if (!now.has(k) && store.seen.has(k) && !stillNow()) leaving.set(k, was.rows[i]!) })
    }
    // (each still where it was: after the one it came after)
    let order = keys
    if (leaving.size) {
      const after = new Map<string | null, string[]>()
      let last: string | null = null
      for (const k of was.order) {
        if (leaving.has(k)) after.set(last, [...(after.get(last) ?? []), k])
        else if (now.has(k)) last = k
      }
      order = [...(after.get(null) ?? []), ...keys.flatMap((k) => [k, ...(after.get(k) ?? [])])]
    }
    return { keys, rows: children, leaving, order, news, over: new Set() }
  }

  override getSnapshotBeforeUpdate(_: ComingProps, was: ComingState): Snapshot {
    const { store } = this.props
    this.places.clear()
    if (same(was.keys, this.state.keys)) return null
    for (const k of was.order) { const r = store.rows.get(k); if (r) this.places.set(k, r.el.getBoundingClientRect()) }
    return { places: this.places, from: store.scroller()?.scrollTop ?? 0 }
  }

  override componentDidUpdate(_: ComingProps, was: ComingState, seen: Snapshot) {
    const { store, still } = this.props, scroller = store.scroller()
    if (!seen || !scroller) return
    const { places } = seen, view = scroller.getBoundingClientRect(), now = new Set(this.state.keys), had = new Set(was.keys)
    const stayed = was.keys.filter((k) => now.has(k)), moved = !same(stayed, this.state.keys.filter((k) => had.has(k)))
    const rows = this.state.keys.flatMap((k) => { const r = store.rows.get(k), p = places.get(k); return r && p ? [{ r, p }] : [] })
    // (in the same order: what came or went out of sight above moves nothing that's seen)
    if (!moved && seen.from > 0) {
      const first = rows.find(({ p }) => p.bottom > view.top && p.top < view.bottom)
      if (first) { first.r.flip?.cancel(); const by = first.r.el.getBoundingClientRect().top - first.p.top; if (Math.abs(by) >= 1 && !this.props.grid) scroller.scrollTop = seen.from + by }
    }
    if (still || stillNow()) return
    // (each that's in sight now, or was, from where it was seen to where it is)
    for (const { r } of rows) if (r.flip) { r.flip.cancel(); r.flip = undefined }
    const most = view.height
    const glides = rows.flatMap(({ r, p }) => {
      const to = r.el.getBoundingClientRect(), x = p.left - to.left, y = p.top - to.top
      const seenNow = to.bottom > view.top && to.top < view.bottom
      return seenNow && (Math.abs(x) >= 0.5 || Math.abs(y) >= 0.5) ? [{ r, x, y: Math.max(-most, Math.min(most, y)) }] : []
    })
    for (const { r, x, y } of glides) {
      const flip = r.flip = r.el.animate([{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], { duration: ms(), easing: EASE })
      flip.onfinish = () => { if (r.flip === flip) r.flip = undefined }
    }
  }

  private gone = (key: string) => this.setState((s) => ({ over: new Set(s.over).add(key) }))

  override render() {
    const { estimate, grid = false, still = false } = this.props, { order, rows, keys, leaving, news } = this.state
    const at = leaving.size ? new Map(keys.map((k, i) => [k, rows[i]])) : null
    return (
      <Rows value={{ estimate, grid, still, gone: this.gone, places: this.places, news }}>
        {at ? order.map((k) => <Leaving key={k} value={leaving.has(k)}>{leaving.get(k) ?? at.get(k)}</Leaving>) : rows.map((row, i) => <Leaving key={keys[i]} value={false}>{row}</Leaving>)}
      </Rows>
    )
  }
}

/** A row of a LongList: its shell (these attributes are its), and what's in it, there only near sight. `far`: what more the shell has while
 *  that's out (what tells it's there: its role, its name, what the app looks for). */
export function LongRow({ id, far, children, style, ref: _, ...rest }: RowProps) {
  const store = useContext(List)!, list = useContext(Rows)!, leaving = useContext(Leaving)
  const self = useRef<HTMLDivElement>(null), row = useRef<Row | null>(null)
  const [fresh] = useState(() => store.mounted && list.news.has(id))
  const [near, set] = useState(() => store.whole || (fresh && list.news.size <= MANY))
  useLayoutEffect(() => {
    const el = self.current!, mine = row.current = { ...row.current, key: id, el, near: row.current?.near ?? near, set }
    store.add(id, mine)
    const seen = () => { const v = store.scroller()?.getBoundingClientRect(), r = el.getBoundingClientRect(); return !!v && r.bottom > v.top && r.top < v.bottom }
    if (fresh && !list.still && !stillNow() && seen()) {
      const high = el.getBoundingClientRect().height
      const opens = !list.grid && list.news.size <= MANY
      mine.busy = opens
      // (from 1 px, not none: what's placed in a row opened from no height at all isn't painted by Chromium till the opening ends)
      const come = el.animate(opens ? [{ height: '1px', opacity: 0, transform: 'translateY(-6px)' }, { height: `${high}px`, opacity: 1, transform: 'none' }]
        : list.grid ? [{ opacity: 0, scale: '.94' }, { opacity: 1, scale: '1' }] : [{ opacity: 0 }, { opacity: 1 }], { duration: ms(), easing: EASE })
      come.onfinish = come.oncancel = () => { mine.busy = false }
    }
    return () => store.drop(id, mine)
  }, [store, id])
  // (going: its room closes as it fades; back again meanwhile, as if it had never gone)
  useLayoutEffect(() => {
    const el = self.current!, mine = row.current!
    if (!leaving) return
    const was = list.places.get(id)
    el.inert = true
    mine.busy = true
    const css = el.style.cssText
    if (list.grid) {
      const parent = el.offsetParent
      if (!was || !parent || list.still) return list.gone(id)
      const p = parent.getBoundingClientRect()
      Object.assign(el.style, { position: 'absolute', margin: '0', left: `${was.left - p.left - parent.clientLeft}px`, top: `${was.top - p.top - parent.clientTop}px`, width: `${was.width}px`, height: `${was.height}px` })
    }
    const high = was?.height ?? el.getBoundingClientRect().height
    const go = el.animate(list.grid ? [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '.9' }]
      : [{ height: `${high}px`, opacity: list.still ? 0 : 1, transform: 'none' }, { opacity: 0, offset: 0.35 }, { height: '0px', opacity: 0, transform: list.still ? 'none' : 'translateX(-24px)' }],
    { duration: ms(), easing: EASE, fill: 'forwards' })
    go.onfinish = () => list.gone(id)
    return () => { go.onfinish = null; go.cancel(); el.style.cssText = css; el.inert = false; mine.busy = false }
  }, [leaving])
  return (
    <div ref={self} data-long-row={near ? 'near' : 'far'} {...rest} {...(near ? null : far)} {...(leaving && { 'data-leaving': '' })}
      style={{ ...style, ...(near ? null : { height: row.current?.room ?? list.estimate, boxSizing: 'border-box' as const }) }}>
      {near ? children : null}
    </div>
  )
}
