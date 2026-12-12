// A list of things, as a desktop has them: picked by clicks, Shift and Ctrl (⌘), a box drawn on its empty space, or keys; dragged (what's
// picked, the things themselves, see-through) within it or to another list, the others making room; Escape, and they're back. One
// for each list (a page's workspaces, a workspace's categories, a category's cards), whichever way it runs: down ('y'), across ('x'),
// or rows of the same size ('grid'). Lists that pick together share a selection (./selection); lists things go between share the
// page's drag (./drag), which other places may take them from too (a tab, a workspace: the drag's own resolvers).
//
//   const drag = createDrag<Payload>()                 one for the page
//   const cards = createSelection('cards')            one for what's picked together
//   const list = useList({ drag, pick: cards, id: column.id, keys, payload: (keys) => ({ cards: keys }), onMove: (p, to) => move(p.cards, to) })
//   <ul {...list.props}>{keys.map((k) => <li key={k} {...list.item(k)}>…</li>)}</ul>
//
// onMove should change what's drawn at once (and the list's keys with it): what's carried glides into its place as it's drawn.
// What was dragged stays picked after (as on a desktop), dropped or called off. A thing on its way out after a move (an exit animation)
// should say so (`data-leaving`, or `inert`): what's carried lands where the thing went, or into the drop's `into`, never on it.
// Lists that pick together and lie side by side (a board's columns) draw one box across them all: `box: false` on each, and
// useListBox on what they're in. A thing that is a button or a link, or holds one link it's all of: see `controls`. An app's own
// click rule (1.x's, say): `click` as a function.
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { glide, type Dragging, type Drop } from './drag'
import { marquee, meets } from './marquee'
import { keysOf, type Keys, type Selection } from './selection'

export type ListAxis = 'y' | 'x' | 'grid'
/** Where a drop goes: in list `list`, at `index` among what isn't carried (before `before`; null: at the end) */
export type ListTo = { list: string; index: number; before: string | null }

export type ListOptions<P> = {
  drag: Dragging<P>
  pick: Selection
  /** this list, among those it shares the drag with */
  id: string
  /** its things, in order */
  keys: readonly string[]
  axis?: ListAxis
  /** what's carried when these (picked, in the page's order) are dragged from this list; null: they can't be */
  payload?: (keys: string[], from: string) => P | null
  /** whether what's carried may be dropped here (default: anything) */
  takes?: (p: P) => boolean
  /** dropped here; none: nothing is */
  onMove?: (p: P, to: ListTo) => void
  /** Enter on one, or a click on one where a click opens (`click: 'open'`) */
  onOpen?: (key: string) => void
  /** what a click on a thing does: picks it (default), or opens it (Ctrl and Shift still pick); or the app's own rule, told the keys
   *  held and what was pressed: it picks (as a plain 'pick' would, keys and all) only if that says 'pick' */
  click?: 'pick' | 'open' | ((key: string, keys: Keys, target: Element) => 'pick' | void)
  /** what in a thing is a control of its own, a press on which is its and not the thing's (default 'button, a[href]'). The thing
   *  itself may be one (a link row: the item props on the <a>); a row that's all one link would say 'button' here */
  controls?: string
  /** a box drawn on the list's empty space picks (default: yes). false: it doesn't, and a press there goes on to what the list is in
   *  (a useListBox area, for one box across lists that pick together) */
  box?: boolean
  /** what scrolls it, for it to scroll while dragging near an end */
  scroller?: () => HTMLElement | null
  /** what's carried, said (for a chip, where things can't be carried) */
  label?: (keys: string[]) => string
}

type Spot = { el: HTMLElement; key: string; left: number; top: number; width: number; height: number }
// (which lists take what, by their element: the innermost that takes it has a drop, not those it's in)
const takers = new WeakMap<Element, (p: unknown) => boolean>()
const SKIP = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-no-pick]'

export function useList<P>(options: ListOptions<P>) {
  const o = useRef(options)
  o.current = options
  const { drag, pick, id, keys, axis = 'y' } = options
  const box = useRef<HTMLElement | null>(null)
  const picked = pick.use()
  const cursor = pick.useCursor()

  // Its things in the page (not those of a list in it), and where they are in it without what moves them while dragging
  const things = () => {
    const el = box.current
    if (!el) return []
    return [...el.querySelectorAll<HTMLElement>(`[data-pick="${CSS.escape(pick.name)}"]`)].filter((x) => !x.classList.contains('corecat-lifted') && x.closest('[data-list]') === el)
  }
  const measured = useRef<{ spots: Spot[]; keys: string } | null>(null)
  const measure = (): Spot[] => {
    const el = box.current!, b = el.getBoundingClientRect(), now = keys.join('\n')
    if (measured.current?.keys === now) return measured.current.spots
    const spots = things().map((x) => {
      const r = x.getBoundingClientRect(), [tx = 0, ty = 0] = (getComputedStyle(x).translate.split(' ').map(parseFloat).filter((n) => !Number.isNaN(n)))
      return { el: x, key: x.dataset.key!, left: r.left - tx - b.left + el.scrollLeft, top: r.top - ty - b.top + el.scrollTop, width: r.width, height: r.height }
    })
    measured.current = { spots, keys: now }
    return spots
  }

  useEffect(() => drag.onDragEnd(() => { measured.current = null }), [drag])
  useEffect(() => {
    const el = box.current
    if (!el) return
    takers.set(el, (p) => !!o.current.onMove && (o.current.takes?.(p as P) ?? true))
    return drag.addResolver((p, at, under) => {
      if (!el.contains(under) || !takers.get(el)!(p)) return null
      // (in a list in this one that takes it: that one's)
      for (let l = under.closest('[data-list]'); l && l !== el; l = l.parentElement?.closest('[data-list]') ?? null) if (takers.get(l)?.(p)) return null
      return room(p, at)
    })
  }, [drag])

  /** Where a drop at `at` goes, the others making room for what's carried */
  function room(p: P, at: { x: number; y: number }): Drop {
    const el = box.current!, b = el.getBoundingClientRect()
    const all = measure(), carried = new Set(drag.carried()), lifted = drag.carriedAt()
    const carriedKeys = new Set(lifted.map((c) => c.key))
    const rest = all.filter((s) => !carried.has(s.el) && !carriedKeys.has(s.key))
    const x = at.x - b.left + el.scrollLeft, y = at.y - b.top + el.scrollTop
    // (as they were lifted: one gone from the page since, a tab opened under it, still has its size)
    const sizes = lifted.map((c) => c.rect)
    let index = 0
    let place: (i: number, s: Spot) => { left: number; top: number }
    if (axis === 'grid') {
      const first = all[0]
      const cols = first ? Math.max(1, all.filter((s) => Math.abs(s.top - first.top) < 2).length) : 1
      const step = all.length > cols ? all[cols]!.top - first!.top : (first?.height ?? 0) + 8
      const slot = (i: number) => (i < all.length && i % cols === i ? all[i]! : { left: all[i % cols]?.left ?? 0, top: (first?.top ?? 0) + Math.floor(i / cols) * step })
      let best = Infinity
      rest.forEach((s, i) => {
        const at = slot(i), cx = at.left + s.width / 2, cy = at.top + s.height / 2, d = Math.hypot(x - cx, (y - cy) * 2)
        if (d < best) { best = d; index = x > cx ? i + 1 : i }
      })
      const m = sizes.length || 1
      place = (i) => { const s = slot(i >= index ? i + m : i); return { left: s.left, top: s.top } }
    } else {
      const main = axis === 'y' ? 'top' : 'left', size = axis === 'y' ? 'height' : 'width'
      const gap = all.length > 1 ? Math.max(0, all[1]![main] - (all[0]![main] + all[0]![size])) : 0
      const origin = all[0]?.[main] ?? 0, pointer = axis === 'y' ? y : x
      const closed: number[] = []
      let run = origin
      for (const s of rest) { closed.push(run); run += s[size] + gap }
      index = closed.filter((c, i) => c + rest[i]![size] / 2 < pointer).length
      const room = sizes.reduce((sum, r) => sum + r[size] + gap, 0)
      place = (i, s) => ({ ...s, [main]: closed[i]! + (i >= index ? room : 0) })
    }
    const before = rest[index]?.key ?? null
    return {
      key: `list:${id}:${index}`,
      into: rest.length ? undefined : el,
      show: () => {
        rest.forEach((s, i) => { const to = place(i, s); drag.nudge(s.el, to.left - s.left, to.top - s.top) })
        return () => rest.forEach((s) => drag.nudge(s.el, 0, 0))
      },
      run: () => o.current.onMove?.(p, { list: id, index, before }),
    }
  }

  // What's picked of this selection, in the page's order (across the lists that share it)
  const pickedInPage = () => {
    const all = [...document.querySelectorAll<HTMLElement>(`[data-pick="${CSS.escape(pick.name)}"]`)].filter((x) => !x.classList.contains('corecat-lifted') && pick.has(x.dataset.key!))
    const seen = new Set<string>()
    return all.filter((x) => !seen.has(x.dataset.key!) && seen.add(x.dataset.key!))
  }

  function press(e: PointerEvent<HTMLElement>, key: string) {
    if (e.button !== 0) return
    const t = e.target as Element
    if (t.closest('[data-pick]') !== e.currentTarget || t.closest(SKIP)) return
    const mods = keysOf(e), self = e.currentTarget
    const control = t.closest(o.current.controls ?? 'button, a[href]')
    const onControl = !!control && control !== self && self.contains(control)
    box.current?.focus({ preventScroll: true })
    // (the list keeps the focus, for its keys: a thing that's a button, a link or focusable would take it on the mousedown that follows)
    if (!onControl) keepFocus(self)
    drag.start(e, () => {
      const make = o.current.payload
      if (!make) return null
      pick.grab(key, mods)
      const els = pickedInPage()
      return make(els.map((x) => x.dataset.key!), id)
    }, {
      label: o.current.label?.([...pick.get()]) ?? self.textContent ?? '',
      count: pick.get().size,
      scroller: o.current.scroller?.(),
      carry: () => { const els = pickedInPage(); return [self, ...els.filter((x) => x !== self)] },
      click: onControl ? undefined : () => {
        const rule = o.current.click
        if (typeof rule === 'function') { if (rule(key, mods, t) !== 'pick') return }
        else if (rule === 'open' && !mods.ctrl && !mods.shift) return o.current.onOpen?.(key)
        pick.click(key, mods, o.current.keys)
      },
    })
  }

  function boxDown(e: PointerEvent<HTMLElement>) {
    const t = e.target as Element
    // (on its own empty space only: not on a thing of its, nor in a list in it. It may be in a thing itself, a card's rows: that
    // thing, outside it, doesn't count)
    const hit = t.closest('[data-pick]')
    if (t.closest('[data-list]') !== box.current || (hit && box.current!.contains(hit)) || t.closest(SKIP)) return
    box.current?.focus({ preventScroll: true })
    if (o.current.box === false) return
    const mods = keysOf(e)
    const boxing = marquee(e, {
      box: (r, ev) => pick.box(things().filter((x) => meets(x.getBoundingClientRect(), r)).map((x) => x.dataset.key!), keysOf(ev)),
      done: (drawn) => pick.boxed(drawn || mods.ctrl || mods.shift),
    })
    if (boxing) e.stopPropagation() // (a box here, not a drag of the thing it's in, nor another box around it)
  }

  function keyDown(e: KeyboardEvent<HTMLElement>) {
    // (the list itself, or one of its things that has the focus all the same: not a field, nor a control in one)
    const t = e.target as HTMLElement
    if (t !== e.currentTarget && !(t.dataset.pick === pick.name && t.closest('[data-list]') === e.currentTarget)) return
    const order = o.current.keys
    const mods = keysOf(e), at = pick.cursor()
    const i = at == null ? -1 : order.indexOf(at)
    const cols = axis === 'grid' ? (() => { const s = things(); const t = s[0]?.getBoundingClientRect().top; return Math.max(1, s.filter((x) => Math.abs(x.getBoundingClientRect().top - (t ?? 0)) < 2).length) })() : 1
    const ways: Record<string, number> = axis === 'x' ? { ArrowLeft: -1, ArrowRight: 1 } : axis === 'y' ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }
    const way = ways[e.key]
    if (way && e.altKey) {
      // (what's picked moves by one, the others gliding along)
      e.preventDefault()
      const make = o.current.payload, move = o.current.onMove
      const mine = order.filter((k) => pick.has(k))
      if (!make || !move || !mine.length) return
      const p = make(mine, id)
      if (p == null) return
      const rest = order.filter((k) => !pick.has(k))
      const firstAt = rest.filter((k) => order.indexOf(k) < order.indexOf(mine[0]!)).length
      const index = Math.max(0, Math.min(rest.length, firstAt + Math.sign(way) * Math.abs(way)))
      if (index === firstAt) return
      glide(things(), () => move(p, { list: id, index, before: rest[index] ?? null }))
      return
    }
    let to: number | null = null
    if (way) to = i < 0 ? (way > 0 ? 0 : order.length - 1) : Math.max(0, Math.min(order.length - 1, i + way))
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = order.length - 1
    if (to != null && order[to] != null) {
      e.preventDefault()
      pick.step(order[to]!, mods, order)
      things().find((x) => x.dataset.key === order[to!])?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return
    }
    if (e.key === 'a' && mods.ctrl) { e.preventDefault(); pick.set(order); return }
    if (e.key === ' ' && at != null) { e.preventDefault(); pick.toggle(at); return }
    if (e.key === 'Enter' && at != null && o.current.onOpen) { e.preventDefault(); o.current.onOpen(at); return }
    if (e.key === 'Escape' && pick.get().size) { e.preventDefault(); e.stopPropagation(); pick.clear() }
  }

  return {
    /** for the list's own element (the one its things are in) */
    props: {
      ref: (el: HTMLElement | null) => { box.current = el },
      'data-list': id,
      role: 'listbox',
      'aria-multiselectable': true,
      'aria-orientation': (axis === 'x' ? 'horizontal' : 'vertical') as 'horizontal' | 'vertical',
      tabIndex: 0,
      'data-box': options.box === false ? undefined : '',
      onPointerDown: boxDown,
      onKeyDown: keyDown,
    },
    /** for each of its things */
    item: (key: string) => ({
      'data-pick': pick.name,
      'data-key': key,
      'data-picked': picked.has(key) ? '' : undefined,
      'data-cursor': cursor === key ? '' : undefined,
      role: 'option',
      'aria-selected': picked.has(key),
      onPointerDown: (e: PointerEvent<HTMLElement>) => press(e, key),
    }),
    picked,
  }
}

/** The mousedown that follows this pointerdown on `el` doesn't move the focus (only that one) */
function keepFocus(el: HTMLElement) {
  const stop = (e: Event) => e.preventDefault()
  el.addEventListener('mousedown', stop, { once: true })
  setTimeout(() => el.removeEventListener('mousedown', stop), 1000)
}

/**
 * One box across lists that pick together (a board's columns, each its own list): drawn on `area`'s empty space (or on that of a list
 * in it that has `box: false`), it covers every thing of `pick` in the area, whichever list it's in. A list in it that boxes by
 * itself (a card's rows) still does, there.
 *
 *   const box = useListBox({ pick: cards })
 *   <div {...box.props}> {columns.map((c) => <Column list={useList({ …, pick: cards, box: false })} />)} </div>
 */
export function useListBox({ pick }: { pick: Selection }) {
  const area = useRef<HTMLElement | null>(null)
  function down(e: PointerEvent<HTMLElement>) {
    const el = area.current, t = e.target as Element
    if (e.button !== 0 || !el) return
    // (not on a thing, nor in a list that draws its own box, nor in a field)
    const hit = t.closest('[data-pick]'), own = t.closest('[data-list][data-box]')
    if ((hit && el.contains(hit)) || (own && el.contains(own)) || t.closest(SKIP)) return
    const mods = keysOf(e)
    const things = () => [...el.querySelectorAll<HTMLElement>(`[data-pick="${CSS.escape(pick.name)}"]`)].filter((x) => !x.classList.contains('corecat-lifted'))
    marquee(e, {
      box: (r, ev) => pick.box(things().filter((x) => meets(x.getBoundingClientRect(), r)).map((x) => x.dataset.key!), keysOf(ev)),
      done: (drawn) => pick.boxed(drawn || mods.ctrl || mods.shift),
    })
  }
  return { props: { ref: (el: HTMLElement | null) => { area.current = el }, onPointerDown: down } }
}
