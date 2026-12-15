import { animate, AnimatePresence, motion, useMotionValue, type HTMLMotionProps, type Transition } from 'motion/react'
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { stillNow, transitions } from '../motion'
import { useScroller } from './scroll-area'

export type Placed = { key: string; x: number; y: number; width: number; height: number }

const MARGIN = 600 // how far out of sight there still are items (px)
const STEP = 200 // (looked at again only every so far)

export type GlideListHandle = {
  /** Moves every item by this much at once, wherever it is on its way, to glide on from there: for when the list itself has moved */
  shift(by: number): void
  /** The scroller was put somewhere else just now: what's in sight there is in the page before that's seen */
  look(): void
}
type Shift = (by: number) => void
/** One that's there: from where it was seen to where it belongs (`ul`: where the list is now) */
type Mover = { key: string; settle: (ul: DOMRect, was: DOMRect) => void }

/**
 * Zoomed by fingers (see lib/wheel-zoom.ts): what's in the list was shown bigger meanwhile, and once it's laid out for that, each goes from
 * where it was seen to its place, rather than being there at once. Told on the box that scrolls: `zoomfrom` just before, `zoomsettle` after.
 */
export const ZOOM_FROM = 'zoomfrom', ZOOM_SETTLE = 'zoomsettle'

type Props<T extends Placed> = {
  ref?: Ref<GlideListHandle>
  items: T[]
  width: number | string
  height: number
  /** when this changes, items are at once where they belong, and as big, instead of gliding there */
  jump?: string
  /** how they glide this time, if what's in them changes along with that */
  glide?: Transition
  /** one to have even out of sight (the keyboard is on it) */
  always?: string | null
  /** the list's own attributes (a ref among them too: a useList's props, say), and each item's */
  list?: React.ComponentProps<'ul'> & { [data: `data-${string}`]: string | undefined }
  item?: (item: T, index: number) => HTMLMotionProps<'li'> & { [data: `data-${string}`]: string | undefined }
  children: (item: T, index: number) => ReactNode
}

/**
 * A list in a ScrollArea whose items are put at places worked out beforehand, gliding there when those change; one that's
 * new fades in, one taken out fades away. Only those in sight, or nearly, are in the page: thousands are as quick as ten.
 */
export function GlideList<T extends Placed>({ ref, items, width, height, jump = '', glide, always, list, item, children }: Props<T>) {
  const box = useRef<HTMLUListElement>(null)
  const scroller = useScroller()
  const [range, setRange] = useState({ from: -MARGIN, to: 1600 })
  // (the last layout: which keys, where each was (all of them, in the page or not), and its jump)
  const before = useRef<{ keys: Set<string>; jump: string; places: Map<string, Placed> } | null>(null)
  const shifts = useRef(new Set<Shift>()), movers = useRef(new Set<Mover>())
  const keys = new Set(items.map((i) => i.key))

  const look = () => {
    if (!scroller.current || !box.current) return
    const view = scroller.current.getBoundingClientRect(), { top } = box.current.getBoundingClientRect()
    const from = Math.floor((view.top - top - MARGIN) / STEP) * STEP, to = Math.ceil((view.bottom - top + MARGIN) / STEP) * STEP
    setRange((now) => (now.from === from && now.to === to ? now : { from, to }))
  }
  useImperativeHandle(ref, () => ({ shift: (by) => shifts.current.forEach((shift) => shift(by)), look }), [])
  useLayoutEffect(() => {
    before.current = { keys, jump, places: new Map(items.map((i) => [i.key, i])) }
    look()
  })
  useEffect(() => {
    const el = scroller.current!
    // (where each was seen, by what it is: laid out anew, those in sight may be made anew too, once what's in sight is known again)
    let seen = new Map<string, DOMRect>()
    const grab = () => { seen = new Map([...(box.current?.children ?? [])].map((li) => [(li as HTMLElement).dataset.glideKey!, li.getBoundingClientRect()])) }
    const settle = () => {
      flushSync(look)
      const ul = box.current?.getBoundingClientRect(), was = seen
      seen = new Map()
      if (ul) movers.current.forEach((m) => { const from = was.get(m.key); if (from) m.settle(ul, from) })
    }
    el.addEventListener(ZOOM_FROM, grab)
    el.addEventListener(ZOOM_SETTLE, settle)
    const resized = new ResizeObserver(look)
    resized.observe(el)
    el.addEventListener('scroll', look, { passive: true })
    return () => {
      resized.disconnect()
      el.removeEventListener('scroll', look)
      el.removeEventListener(ZOOM_FROM, grab)
      el.removeEventListener(ZOOM_SETTLE, settle)
    }
  }, [])

  const known = before.current
  const { ref: theirs, ...attributes } = list ?? {}
  const theirsNow = useRef(theirs)
  theirsNow.current = theirs
  // (the list's element is its own, and whoever else asked for it too)
  const both = useCallback((el: HTMLUListElement | null) => {
    box.current = el
    const r = theirsNow.current
    if (typeof r === 'function') r(el)
    else if (r) r.current = el
  }, [])
  return (
    <ul
      ref={both} {...attributes}
      // (clipped, or one on its way from further down would make the list longer for a moment, and the scrollbar shorter)
      style={{ position: 'relative', width, height, overflow: 'clip', ...attributes.style }}
    >
      <AnimatePresence initial={false} custom={keys}>
        {items.map((it, i) => {
          if (it.key !== always && (it.y + it.height < range.from || it.y > range.to)) return null
          return (
            // (`was`: where it was in the last layout: one coming into the page as the places change (out of range before) glides from
            // there, as those already in it do, not found at its new place (pdfcat's page grid, 1 → 2 a row on a phone). Its place
            // unchanged (only scrolled into sight): the same, so it stays)
            <Item key={it.key} placed={it} was={known && known.jump === jump ? known.places.get(it.key) : undefined} fresh={!!known && !known.keys.has(it.key)} atOnce={!!known && known.jump !== jump} glide={glide} shifts={shifts.current} movers={movers.current} {...item?.(it, i)}>
              {children(it, i)}
            </Item>
          )
        })}
      </AnimatePresence>
    </ul>
  )
}

type ItemProps = HTMLMotionProps<'li'> & { placed: Placed; was?: Placed; fresh: boolean; atOnce: boolean; glide?: Transition; shifts: Set<Shift>; movers: Set<Mover> }

function Item({ placed: { key, x, y, width, height }, was, fresh, atOnce, glide = transitions.move, shifts, movers, style, children, ...rest }: ItemProps) {
  const self = useRef<HTMLLIElement>(null)
  // (made now: from where it was in the last layout, if it was somewhere else (it glides on from there); else where it belongs)
  const from = was && !atOnce && !stillNow() ? was : { x, y, width, height }
  const values = { x: useMotionValue(from.x), y: useMotionValue(from.y), width: useMotionValue(from.width), height: useMotionValue(from.height) }
  const target = useRef({ x, y, width, height })
  const latest = useRef(values)

  // To where it belongs, from wherever it is: on from there when that changes on the way
  const how = useRef(glide)
  const go = (instantly: boolean) => {
    for (const name of ['x', 'y', 'width', 'height'] as const) {
      const value = latest.current[name], to = target.current[name]
      value.stop()
      if (value.get() === to) continue
      if (instantly || stillNow()) value.set(to)
      else animate(value, to, how.current as typeof transitions.move)
    }
  }
  useLayoutEffect(() => {
    target.current = { x, y, width, height }
    how.current = glide
    go(atOnce)
  }, [x, y, width, height])
  useLayoutEffect(() => {
    const shift: Shift = (by) => {
      const { y: value } = latest.current
      value.stop()
      value.set(value.get() + by)
      go(false)
    }
    shifts.add(shift)
    return () => void shifts.delete(shift)
  }, [shifts])
  useLayoutEffect(() => {
    const mover: Mover = {
      key,
      // (where it belongs at once, and drawn there as it was seen, bigger or smaller, which it goes from: so what's in it grows along with it)
      settle: (ul, was) => {
        const li = self.current
        if (!li || stillNow()) return
        go(true)
        const { x: tx, y: ty, width: w } = target.current, by = was.width / Math.max(1, w)
        li.style.transformOrigin = '0 0'
        li.animate(
          [{ translate: `${was.left - ul.left - by * tx}px ${was.top - ul.top - by * ty}px`, scale: String(by) }, { translate: '0px 0px', scale: '1' }],
          { duration: 300, easing: 'cubic-bezier(.22, 1, .36, 1)' },
        )
      },
    }
    movers.add(mover)
    return () => void movers.delete(mover)
  }, [movers, key])

  return (
    <motion.li
      initial={fresh ? { opacity: 0, scale: 0.92 } : { opacity: 1, scale: 1 }} animate={{ opacity: 1, scale: 1 }} transition={transitions.base}
      // (told which are still in the list: one of those has only been scrolled out of sight, and goes at once)
      variants={{ gone: (keys: Set<string>) => ({ opacity: 0, scale: 0.92, transition: keys.has(key) ? { duration: 0 } : transitions.fast }) }}
      ref={self} data-glide-key={key} exit="gone" {...rest} style={{ position: 'absolute', top: 0, left: 0, ...style, ...values }}
    >
      {children}
    </motion.li>
  )
}
