// Dragging things from one place to another in a page. What's carried is either the things themselves (`carry`: each lifts out, see
// through, and follows the pointer; Escape, or let go where nothing takes it, and they glide back; dropped, they glide into where they
// went), or a small chip under the pointer. Where it would go is shown by what's there making room (a list: ./list), by a line
// (./drop-line) or by what it'd go into being lit ([data-drop-into]). Each part of the page says, by a resolver, what a drop over it
// would be: the engine knows nothing of the app's data. (tabcat 2.0's drag.ts, made one.)
// The press itself is ./press (a little movement makes it a drag; a finger, held first; Escape calls it off).
//
//   const drag = createDrag<Payload>({ kind: (p) => p.type })        one for the page
//   drag.addResolver((p, at, el) => el.closest('.list') ? { key, line: { parent, left, top, width, height: 2 }, run } : null)
//   onPointerDown={(e) => drag.start(e, () => payload, { label: 'Cats', count: 3, carry: () => [pressed, ...others] })}
//   const now = drag.useDragging()                                   (what's carried, for the page to dim it)
//
// Also: `slot` (where among rows a drop goes), `dwell` (held over a tab a moment: it opens), `travel` (what went elsewhere flies
// into where it went, which bumps as it lands).
import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { easeOutSoft, stillNow, transitions } from '../motion'
import { dropLine } from './drop-line'
import { press } from './press'

export type Point = { x: number; y: number; ctrl: boolean; shift: boolean; alt: boolean }
/** Where a drop would go: `key` tells one place from another; a line at `line` (px, in `parent`, which is positioned), or `into` lit */
export type Drop = {
  key: string
  line?: { parent: HTMLElement; left: number; top: number; width?: number; height?: number }
  into?: Element
  /** while this is where it'd go: show it (a list makes room, see `nudge`); what it gives back undoes that */
  show?: () => void | (() => void)
  /** should be done at once (what's shown changes as it's done: a list's order, say), for what's carried to glide into its place */
  run: () => unknown
  /** a copy is made of what's carried (Ctrl held, say): while this is where it'd go, the things stay shown where they are too, and
   *  the count beside the pointer says + */
  copy?: boolean
  /** after `run`, what each thing carried lands on, in order (a copy's new things); none: each its own, where it went */
  lands?: () => Element[]
}
/** What a drop of `p` over `el` (the topmost element under the pointer, the chip aside) would be; nothing: not this part's */
export type Resolver<P> = (p: P, at: Point, el: Element) => Drop | null | undefined
type Down = { button: number; clientX: number; clientY: number; pointerType: string; target: EventTarget | null }

/** The page's dragging. `kind`: what <html data-dragging> says while one's carried (for CSS: what may take it) */
export function createDrag<P>({ kind = () => '' }: { kind?: (p: P) => string } = {}) {
  const resolvers: Resolver<P>[] = []
  const ended = new Set<() => void>()
  const listeners = new Set<() => void>()
  let dragging: P | null = null
  const tell = () => listeners.forEach((l) => l())
  const line = dropLine('corecat-drop-line')
  let lit: Element | null = null
  const light = (el: Element | null) => {
    if (lit === el) return
    lit?.removeAttribute('data-drop-into')
    lit = el
    lit?.setAttribute('data-drop-into', '')
  }
  const subscribe = (fn: () => void) => { listeners.add(fn); return () => void listeners.delete(fn) }
  let carried: HTMLElement[] = []
  let carriedAt: { key: string | undefined; rect: DOMRect }[] = []
  const nudged = new Map<HTMLElement, { x: number; y: number }>()

  return {
    /** A part of the page saying what a drop over it would be (asked first come, first served); returns what takes it away */
    addResolver(fn: Resolver<P>) {
      resolvers.push(fn)
      return () => { const i = resolvers.indexOf(fn); if (i >= 0) resolvers.splice(i, 1) }
    },
    /** Told when a drag ends, however it ended */
    onDragEnd(fn: () => void) { ended.add(fn); return () => void ended.delete(fn) },
    /** What's being carried now (or null) */
    now: () => dragging,
    subscribe,
    useDragging: () => useSyncExternalStore(subscribe, () => dragging, () => null),

    /** On pointerdown on something that can be dragged: `payload` (worked out as it starts; null: not a drag); `carry`: the things
     *  themselves to carry (worked out as it starts, the one pressed first), or else a chip of `label` and `count` (each may be worked
     *  out as it starts, after `payload`: what's carried then); `click`: let go without moving. Returns what calls it off. */
    start(e: Down, payload: P | (() => P | null), { label: labelOf, count: countOf, scroller, click, carry }: {
      label: string | (() => string); count?: number | (() => number); scroller?: HTMLElement | null; click?: () => void; carry?: () => Element[]
    }) {
      let label = '', count: number | undefined
      let chip: HTMLElement | null = null
      let lifted: Lifted | null = null
      let drop: Drop | null = null
      let shown: { key: string; undo: void | (() => void) } | null = null
      let copying = false
      const chipCount = () => chip?.querySelector('b')
      const copyNow = (on: boolean) => {
        if (copying === on) return
        copying = on
        document.documentElement.toggleAttribute('data-drag-copy', on)
        lifted?.copying(on)
        const b = chipCount()
        if (b) { b.textContent = `${on ? '+' : ''}${count ?? 1}`; b.hidden = !on && !(count && count > 1) }
      }
      const showDrop = (d: Drop | null) => {
        if ((shown?.key ?? null) === (d?.key ?? null)) return
        if (typeof shown?.undo === 'function') shown.undo()
        shown = d ? { key: d.key, undo: d.show?.() } : null
      }
      return press(e, {
        scroller,
        click,
        start: () => {
          const p = typeof payload === 'function' ? (payload as () => P | null)() : payload
          if (p == null) return
          label = typeof labelOf === 'function' ? labelOf() : labelOf
          count = typeof countOf === 'function' ? countOf() : countOf
          dragging = p
          document.documentElement.dataset.dragging = kind(p) || ''
          const things = carry?.().filter((el): el is HTMLElement => el instanceof HTMLElement && el.isConnected) ?? []
          if (things.length) lifted = lift(things, e, count ?? things.length)
          else {
            chip = Object.assign(document.createElement('div'), { className: 'corecat-drag-chip' })
            chip.append(Object.assign(document.createElement('span'), { textContent: label }))
            chip.append(Object.assign(document.createElement('b'), { textContent: String(count ?? 1), hidden: !(count && count > 1) }))
            document.body.append(chip)
          }
          carried = lifted?.things ?? []
          carriedAt = carried.map((el) => ({ key: key(el), rect: el.getBoundingClientRect() }))
          tell()
        },
        move: (at) => {
          if (dragging == null) return
          if (chip) chip.style.translate = `${at.x + 14}px ${at.y + 10}px`
          lifted?.follow(at)
          const el = document.elementFromPoint(at.x, at.y)
          drop = null
          if (el) for (const r of resolvers) { const d = r(dragging, at, el); if (d) { drop = d; break } }
          light(drop?.into ?? null)
          copyNow(!!drop?.copy)
          if (drop?.line) line.show(drop.line.parent, drop.key, { left: drop.line.left, top: drop.line.top, ...(drop.line.width != null && { width: drop.line.width }), ...(drop.line.height != null && { height: drop.line.height }) })
          else line.hide()
          showDrop(drop)
        },
        drop: () => {
          const d = drop
          if (!d) return
          swallowClick() // (the click the browser makes of the press that dropped it isn't for what's under the pointer)
          if (!lifted) return void Promise.resolve().then(() => d.run())
          // (what's carried and what made room for it are seen where they are now; it's done, and each goes on from there to its place.
          // A copy: the things themselves stay where they are, and the copies land on the new ones)
          const seen = [...(d.copy ? [] : lifted.seen()), ...[...nudged.keys()].map((el) => [el, el.getBoundingClientRect()] as const)]
          for (const el of nudged.keys()) set(el, 0, 0, false)
          nudged.clear()
          shown = null
          try { flushSync(() => { d.run() }) } catch (err) { console.error(err) }
          let onto: Element[] | undefined
          try { onto = d.lands?.() } catch (err) { console.error(err) }
          lifted.land(d.into ?? null, onto)
          lifted = null
          settle(seen)
        },
        end: () => {
          line.hide()
          light(null)
          showDrop(null)
          chip?.remove()
          chip = null
          lifted?.back()
          lifted = null
          copying = false
          document.documentElement.removeAttribute('data-drag-copy')
          carried = []
          carriedAt = []
          drop = null
          ended.forEach((fn) => fn())
          if (dragging != null) {
            dragging = null
            delete document.documentElement.dataset.dragging
            tell()
          }
        },
      })
    },
    /** The things being carried (as they're in the page: each is hidden meanwhile, a copy of it carried), none: a chip, or no drag */
    carried: () => carried,
    /** Each carried thing's key and its box as it was lifted (still known if the thing has gone from the page meanwhile: a tab
     *  opened under it, say) */
    carriedAt: () => carriedAt,
    /** Moves `el` by so much, gliding there (0, 0: back): for room made while dragging. It's put where it belongs at the drop. */
    nudge(el: HTMLElement, x: number, y: number) {
      if (!x && !y) { if (nudged.has(el)) { nudged.delete(el); set(el, 0, 0, true) } return }
      const was = nudged.get(el)
      if (was && was.x === x && was.y === y) return
      nudged.set(el, { x, y })
      set(el, x, y, true)
    },
  }
}
export type Dragging<P> = ReturnType<typeof createDrag<P>>

const ms = () => (stillNow() ? 0 : transitions.base.duration * 1000)
const ease = `cubic-bezier(${easeOutSoft.join(', ')})`
const key = (el: HTMLElement) => el.dataset.key
// (on its way out: drawn still for its exit, not where anything went)
const leaving = (x: Element) => !!x.closest('[inert], [data-leaving]')
/** One with this key in the page now (it may be a new element, drawn anew where it went), or itself. `into`: what the drop went into;
 *  the thing itself counts then only if it's in that (else it's the one left behind, leaving), a new one with its key anywhere */
const now = (el: HTMLElement, into?: Element | null, k = key(el)) =>
  (k != null ? [...document.querySelectorAll<HTMLElement>(`[data-key="${CSS.escape(k)}"]`)].find((x) => !x.classList.contains('corecat-lifted') && x !== el && !leaving(x)) : null)
  ?? (el.isConnected && !leaving(el) && (!into || into.contains(el)) ? el : null)

function set(el: HTMLElement, x: number, y: number, glide: boolean) {
  el.style.transition = glide && !stillNow() ? `translate ${ms()}ms ${ease}` : 'none'
  el.style.translate = x || y ? `${x}px ${y}px` : ''
  if (!glide) void el.offsetWidth // (at once: no gliding from where it was)
  if (!x && !y) setTimeout(() => { if (!el.style.translate) el.style.transition = '' }, glide ? ms() : 0)
}

/** Each of these (where it was seen) goes on from there to where it is now */
function settle(seen: (readonly [HTMLElement, DOMRect])[]) {
  if (stillNow()) return
  for (const [el, was] of seen) {
    const there = now(el)
    if (!there) continue
    const r = there.getBoundingClientRect(), dx = was.left - r.left, dy = was.top - r.top
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
    there.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], { duration: ms(), easing: ease })
  }
}

/** `change` done at once (React drawn with it), these go on from where they were to where they are now: things put in another order
 *  by keys, say */
export function glide(els: HTMLElement[], change: () => unknown) {
  const seen = els.map((el) => [el, el.getBoundingClientRect()] as const)
  flushSync(() => { change() })
  settle(seen)
}

type Lifted = {
  things: HTMLElement[]
  follow: (at: { x: number; y: number }) => void
  /** where the copies are seen now, as the things they're of (for those to go on from there) */
  seen: () => (readonly [HTMLElement, DOMRect])[]
  /** dropped: each copy glides into where its thing is now, or onto `onto`'s (into `into`, shrinking, if it isn't in sight) */
  land: (into: Element | null, onto?: Element[]) => void
  /** a copy is being made, or not: the things shown where they are too, and the count says + */
  copying: (on: boolean) => void
  /** not dropped: each glides back */
  back: () => void
}

/** Done a while after the animations should have ended, if they haven't (a tab out of sight runs none: the copies would stay over the
 *  page, and the things hidden, until it's seen again) */
const later = (done: () => void) => setTimeout(done, ms() + 500)

/** The things picked up: each hidden where it is, a copy of it (in the top layer, out of reach of what clips it) see-through under the
 *  pointer, the first where it was pressed and the others stacked under it; how many, beside the pointer */
function lift(things: HTMLElement[], down: Down, count: number): Lifted {
  // (a copy of the first few and of those that are seen; of thousands picked, the others are only hidden)
  const rects = things.map((el) => el.getBoundingClientRect())
  let many = 0
  const copied = things.flatMap((el, n) => (n < 4 || (many < 60 && rects[n]!.bottom > 0 && rects[n]!.top < innerHeight && ++many) ? [{ el, n }] : []))
  things.forEach((el) => el.classList.add('corecat-carried'))
  const copies = copied.map(({ el, n }, i) => {
    const r = rects[n]!, look = getComputedStyle(el)
    const copy = el.cloneNode(true) as HTMLElement
    copy.classList.remove('corecat-carried')
    copy.removeAttribute('id')
    copy.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'))
    copy.classList.add('corecat-lifted')
    copy.removeAttribute('data-cursor')
    if (i) copy.replaceChildren() // (those under the first: a stack of cards, without words showing through it)
    copy.setAttribute('aria-hidden', 'true')
    copy.inert = true
    // (what's drawn on its canvases (a PDF's page), which a copy of the element doesn't have)
    if (!i) {
      const drawn = [el, ...el.querySelectorAll('canvas')].filter((c): c is HTMLCanvasElement => c instanceof HTMLCanvasElement)
      const blank = [copy, ...copy.querySelectorAll('canvas')].filter((c): c is HTMLCanvasElement => c instanceof HTMLCanvasElement)
      drawn.forEach((c, j) => {
        const to = blank[j]
        if (!to || !c.width || !c.height) return
        to.width = c.width; to.height = c.height
        try { to.getContext('2d')?.drawImage(c, 0, 0) } catch { /* (one that can't be read: left blank) */ }
      })
    }
    // (as it looked where it was; a popover's own look, which it'd have otherwise, isn't its. One with no background of its own: the
    // card's, unless what's in it draws its look (a page cell: a page with a rounded background), when it stays see-through)
    const clear = (s: CSSStyleDeclaration) => (s.backgroundColor === 'rgba(0, 0, 0, 0)' || s.backgroundColor === 'transparent') && s.backgroundImage === 'none'
    const solid = clear(look)
    const inner = solid && [...el.querySelectorAll('*')].slice(0, 40).some((x) => !clear(getComputedStyle(x)))
    Object.assign(copy.style, {
      position: 'fixed', inset: 'auto', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0',
      boxSizing: 'border-box', padding: look.padding, border: look.border, borderRadius: look.borderRadius, color: look.color, overflow: 'hidden',
      background: inner ? 'transparent' : solid ? 'var(--card)' : look.background, ...(inner && { boxShadow: 'none' }), font: look.font, zIndex: String(60 - i), translate: '', transition: '',
      // (where it's seen is where it was put: what moved it there (a GlideList's item is placed by a transform) isn't the copy's)
      transform: 'none',
      // (how see-through it is, .corecat-lifted says: not an opacity the thing has of its own, as motion leaves one on its elements)
      opacity: '',
    })
    if (i > 3) copy.style.visibility = 'hidden' // (a stack of four says enough)
    el.after(copy)
    return { el, copy, r, n }
  })
  // (the top layer is stacked in the order things go into it: the first last, to be on top)
  for (const { copy } of [...copies].reverse()) if ('showPopover' in copy) { copy.popover = 'manual'; copy.showPopover() }
  // (how many, beside the pointer: when more than one, or a copy's being made, + then)
  let badge: HTMLElement | null = null, copying = false, last = { x: down.clientX, y: down.clientY }
  const say = () => {
    if (count <= 1 && !copying) { badge?.remove(); badge = null; return }
    if (!badge) {
      badge = Object.assign(document.createElement('b'), { className: 'corecat-carried-count' })
      badge.style.translate = `${last.x + 12}px ${last.y + 12}px`
      document.body.append(badge)
      if ('showPopover' in badge) { badge.popover = 'manual'; badge.showPopover() }
    }
    badge.textContent = `${copying ? '+' : ''}${count}`
  }
  say()
  const lead = copies[0]!.r
  let over = false
  const landed = new Set<Element>()
  const done = () => {
    if (over) return
    over = true
    for (const { el, copy } of copies) { copy.remove(); now(el)?.classList.remove('corecat-carried') }
    things.forEach((el) => el.classList.remove('corecat-carried'))
    landed.forEach((x) => x.classList.remove('corecat-carried'))
    badge?.remove()
  }
  return {
    things,
    follow(at) {
      const dx = at.x - down.clientX, dy = at.y - down.clientY
      copies.forEach(({ copy, r }, i) => {
        // (the others go to under the first, a little down and right each: gliding, so they trail after it)
        if (i) copy.style.transition = `translate ${stillNow() ? 0 : 160}ms ease-out`
        copy.style.translate = i ? `${lead.left - r.left + dx + 5 * Math.min(i, 3)}px ${lead.top - r.top + dy + 5 * Math.min(i, 3)}px` : `${dx}px ${dy}px`
      })
      last = at
      if (badge) badge.style.translate = `${at.x + 12}px ${at.y + 12}px`
    },
    copying(on) {
      copying = on
      for (const el of things) el.classList.toggle('corecat-carried', !on)
      say()
    },
    seen: () => copies.map(({ el, copy }) => [el, copy.getBoundingClientRect()] as const),
    land(into, onto) {
      badge?.remove()
      let left = copies.length
      const gone = () => { if (--left === 0) done() }
      later(done)
      const uncopied = new Set(things)
      for (const { el } of copies) uncopied.delete(el)
      uncopied.forEach((el) => el.classList.remove('corecat-carried'))
      copies.forEach(({ el, copy, n }) => {
        const there = onto ? (onto[n] as HTMLElement | undefined) ?? null : now(el, into), from = copy.getBoundingClientRect()
        if (there) { there.classList.add('corecat-carried'); landed.add(there) }
        const to = there?.getBoundingClientRect()
        copy.style.transition = 'none'
        if (to && to.width && (to.bottom > 0 && to.top < innerHeight)) {
          const a = copy.animate([
            { translate: copy.style.translate, opacity: seeThrough(copy) },
            { translate: `${to.left - parseFloat(copy.style.left)}px ${to.top - parseFloat(copy.style.top)}px`, width: `${to.width}px`, height: `${to.height}px`, opacity: 1 },
          ], { duration: ms(), easing: ease, fill: 'forwards' })
          a.finished.then(gone, gone)
        } else {
          // (it went where it isn't seen: into what took it, or away where it is)
          const t = into?.getBoundingClientRect() ?? from
          const s = into ? Math.max(0.08, Math.min(t.width / from.width, t.height / from.height)) : 0.9
          const dx = t.left + t.width / 2 - (from.left + from.width / 2), dy = t.top + t.height / 2 - (from.top + from.height / 2)
          const a = copy.animate([{ transform: 'none', opacity: seeThrough(copy) }, { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0 }], { duration: ms(), easing: ease, fill: 'forwards' })
          a.finished.then(gone, gone)
          if (into) setTimeout(() => (into as HTMLElement).animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: ms(), easing: ease }), ms())
        }
      })
    },
    back() {
      badge?.remove()
      let left = copies.length
      const gone = () => { if (--left === 0) done() }
      later(done)
      for (const { el, copy } of copies) {
        const back = el.isConnected ? el : now(el), to = back?.getBoundingClientRect()
        copy.style.transition = 'none'
        const a = to
          ? copy.animate([{ translate: copy.style.translate, opacity: seeThrough(copy) }, { translate: `${to.left - parseFloat(copy.style.left)}px ${to.top - parseFloat(copy.style.top)}px`, opacity: 1 }], { duration: ms(), easing: ease, fill: 'forwards' })
          : copy.animate([{ opacity: seeThrough(copy) }, { opacity: 0 }], { duration: ms(), fill: 'forwards' })
        a.finished.then(gone, gone)
      }
    },
  }
}

/** How see-through a carried copy is now (--lifted-opacity, in the app's CSS; .6): landing or going back, it starts from there */
const seeThrough = (copy: HTMLElement) => +getComputedStyle(copy).opacity

/** The click that comes of the press just let go, only that one */
function swallowClick() {
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation() }
  addEventListener('click', stop, { capture: true, once: true })
  setTimeout(() => removeEventListener('click', stop, { capture: true }), 300)
}

/** Where among `rows` (top to bottom) a drop at `y` goes: the row it goes before (null: after them all), and the line's top in
 *  `parent`'s box. `skip`: rows not to count (what's dragged itself) */
export function slot(parent: HTMLElement, rows: Element[], y: number, skip: (el: Element) => boolean = () => false) {
  const box = parent.getBoundingClientRect()
  let before: Element | null = null, top: number | null = null
  for (const r of rows.filter((x) => !skip(x))) {
    const b = r.getBoundingClientRect()
    if (y < b.top + b.height / 2) { before = r; top = b.top - box.top - 1; break }
    top = b.bottom - box.top + 1
  }
  return { before, top: top ?? 4 }
}

/** Held over a place a moment while dragging (a tab, a workspace): it opens, for the drop to go where it should there. Call `over`
 *  at every move with what's under it (null: nothing that opens); `stop` as the drag ends. */
export function dwell(ms = 1000) {
  let at: { el: Element; timer: ReturnType<typeof setTimeout> } | null = null
  const stop = () => { if (at) { clearTimeout(at.timer); at = null } }
  return {
    over(el: Element | null | undefined, open: (el: Element) => void) {
      if (at?.el === (el ?? null)) return
      stop()
      if (el) at = { el, timer: setTimeout(() => { const was = at!.el; at = null; open(was) }, ms) }
    },
    stop,
  }
}

/** `move` done (false: it wasn't), copies of `from` (as they were before it) fly into `target`, which bumps as they land */
export function travel(from: Element[], target: Element, move: () => unknown | Promise<unknown>) {
  return async () => {
    const copies = stillNow() ? [] : from.map((el) => {
      const r = el.getBoundingClientRect()
      const copy = el.cloneNode(true) as HTMLElement
      copy.classList.add('corecat-traveling')
      Object.assign(copy.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0', zIndex: '55', pointerEvents: 'none' })
      return { copy, r }
    })
    const done = await move()
    if (done === false || !copies.length) return
    const to = target.getBoundingClientRect(), ms = transitions.base.duration * 1000
    for (const { copy, r } of copies) {
      document.body.append(copy)
      const dx = to.left + to.width / 2 - (r.left + r.width / 2), dy = to.top + to.height / 2 - (r.top + r.height / 2)
      const s = Math.max(0.08, Math.min(to.width / r.width, to.height / r.height))
      copy.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.2 }], { duration: ms, easing: ease, fill: 'forwards' })
        .finished.then(() => copy.remove(), () => copy.remove())
    }
    setTimeout(() => (target as HTMLElement).animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: ms, easing: ease }), ms)
  }
}
