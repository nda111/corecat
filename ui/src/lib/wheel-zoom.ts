import { useEffect, useRef, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { ZOOM_FROM, ZOOM_SETTLE } from '../components/glide-list'
import { pinchLayout } from './pinch-layout'

/**
 * Ctrl and the wheel (or a pinch on a trackpad, which is told the same way), or two fingers on a touch screen, over an element zoom
 * what's in it, not the browser's page. `before` is told where the pointer (or the middle of the fingers) is, just before each change,
 * and where that's to be after it if not there (`toX`, `toY`: the fingers, moved on meanwhile).
 */
export function useWheelZoom(element: RefObject<HTMLElement | null>, { zoom, min, max, onChange, before, freely }: {
  zoom: number; min: number; max: number; onChange: (zoom: number) => void; before: (x: number, y: number, toX?: number, toY?: number) => void
  /** wider than it is shown, it's scrolled by one finger any way it goes (the browser's own keeps to across or down, unless it starts slanting) */
  freely?: boolean
}) {
  const exact = useRef(zoom) // (a pinch comes in steps of less than a percent)
  const latest = useRef({ zoom, min, max, onChange, before, freely })
  useEffect(() => { latest.current = { zoom, min, max, onChange, before, freely } })
  useEffect(() => {
    const el = element.current!
    const turn = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const now = latest.current
      if (Math.round(exact.current) !== now.zoom) exact.current = now.zoom
      const dy = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 16 : 1) // (with Shift held too, the browser tells the wheel as sideways)
      exact.current = Math.max(now.min, Math.min(now.max, exact.current * Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.004)))
      const next = Math.round(exact.current)
      if (next === now.zoom) return
      now.before(e.clientX, e.clientY)
      now.onChange(next)
    }
    // Two fingers: as far apart as they're moved, so much bigger (from what it was when the second came down); moved together, what
    // they're on goes along (where one finger draws instead of scrolling, this is how it's scrolled). Meanwhile what's in it is only
    // shown bigger, which takes no laying out: it's zoomed once they're lifted.
    // (each page where it'll be, nearly: see pinch-layout.ts. Where there's no list of them, what's marked for it ([data-zooms]), or all that
    // scrolls, is shown bigger as a whole)
    type Pinch = { apart: number; zoom: number; x: number; y: number; zooms: boolean; to: number; scroller: HTMLElement | null; shown: HTMLElement[]; live?: ReturnType<typeof pinchLayout> }
    let pinch: Pinch | null = null
    const middle = (e: TouchEvent) => [(e.touches[0]!.clientX + e.touches[1]!.clientX) / 2, (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2] as const
    const apart = (e: TouchEvent) => Math.hypot(e.touches[0]!.clientX - e.touches[1]!.clientX, e.touches[0]!.clientY - e.touches[1]!.clientY)
    const done = () => {
      const was = pinch
      pinch = null
      if (!was?.zooms) return
      if (was.live) {
        // (the point the fingers held, where it is laid out as it was: it's under them once it's zoomed, at once; each page goes from where
        // it's seen to its place)
        const now = latest.current, live = was.live, content = was.scroller!.firstElementChild!
        if (was.to !== now.zoom) was.scroller!.dispatchEvent(new Event(ZOOM_FROM))
        live.clear()
        delete was.scroller!.dataset.pinching
        if (!/auto|scroll/.test(getComputedStyle(was.scroller!).overflowX)) was.scroller!.scrollLeft = 0
        if (was.to === now.zoom) return
        const laid = content.getBoundingClientRect()
        exact.current = was.to
        now.before(laid.left + live.held.x, laid.top + live.held.y, was.x, was.y)
        flushSync(() => now.onChange(was.to))
        was.scroller!.dispatchEvent(new Event(ZOOM_SETTLE))
        return
      }
      // What's under the fingers now, where it is as it's laid out (not as it's shown, bigger): that's where they are once it's zoomed, at once
      // (laid out anew before anything's painted, so there's no moment of it as it was)
      const scale = was.to / was.zoom, under = was.shown.find((s) => { const r = s.getBoundingClientRect(); return was.y >= r.top && was.y <= r.bottom }) ?? was.shown[0]
      const seen = under?.getBoundingClientRect(), now = latest.current, zooms = was.to !== now.zoom && !!under && !!seen
      if (zooms) was.scroller?.dispatchEvent(new Event(ZOOM_FROM)) // (where each is seen, bigger: it goes from there)
      for (const s of was.shown) Object.assign(s.style, { transform: '', transformOrigin: '', willChange: '' })
      // (one that isn't scrolled sideways is where it was across, whatever a finger did)
      if (was.scroller && !/auto|scroll/.test(getComputedStyle(was.scroller).overflowX)) was.scroller.scrollLeft = 0
      if (!zooms) return
      const laid = under!.getBoundingClientRect()
      exact.current = was.to
      now.before(laid.left + (was.x - seen!.left) / scale, laid.top + (was.y - seen!.top) / scale, was.x, was.y)
      flushSync(() => now.onChange(was.to))
      was.scroller?.dispatchEvent(new Event(ZOOM_SETTLE))
    }
    const touched = (e: TouchEvent) => {
      if (e.touches.length !== 2) return done()
      const [x, y] = middle(e), scroller = el.querySelector<HTMLElement>('[data-scroller]') ?? el.closest<HTMLElement>('[data-scroller]')
      const marked = [...(scroller?.querySelectorAll<HTMLElement>('[data-zooms]') ?? [])], first = scroller?.firstElementChild as HTMLElement | null
      pinch = { apart: Math.max(1, apart(e)), zoom: latest.current.zoom, x, y, zooms: false, to: latest.current.zoom, scroller, shown: marked.length ? marked : first ? [first] : [] }
    }
    const pinched = (e: TouchEvent) => {
      // (the second finger may have come down outside: it's begun now)
      if (!pinch && e.touches.length === 2) touched(e)
      if (!pinch || e.touches.length !== 2) return
      // (not the browser's page; if it's already scrolling, it goes along with the fingers itself)
      const [x, y] = middle(e)
      if (e.cancelable) {
        e.preventDefault()
        // (not smoothly: each step from where the last is. Not sideways where it isn't scrolled that way: what's at the top would go along)
        const across = pinch.scroller && /auto|scroll/.test(getComputedStyle(pinch.scroller).overflowX)
        pinch.scroller?.scrollBy({ left: across ? pinch.x - x : 0, top: pinch.y - y, behavior: 'instant' })
      }
      pinch.x = x
      pinch.y = y
      // (only once they're clearly further apart or closer: moved together, it's only scrolled)
      const ratio = apart(e) / pinch.apart
      if (!pinch.zooms && Math.abs(ratio - 1) < 0.04) return
      pinch.zooms = true
      const now = latest.current
      const to = Math.max(now.min, Math.min(now.max, pinch.zoom * ratio))
      pinch.to = Math.round(to)
      if (pinch.live === undefined && pinch.scroller) {
        pinch.live = pinchLayout(pinch.scroller, { x, y })
        if (pinch.live) pinch.scroller.dataset.pinching = ''
      }
      if (pinch.live) return pinch.live.place(pinch.to / pinch.zoom)
      for (const shown of pinch.shown) {
        if (!shown.style.transform) { const box = shown.getBoundingClientRect(); shown.style.transformOrigin = `${x - box.left}px ${y - box.top}px` }
        Object.assign(shown.style, { transform: `scale(${pinch.to / pinch.zoom})`, willChange: 'transform' })
      }
    }
    // One finger, where what's in it is wider than it: it goes where the finger does, and glides on a little once it's let go
    let hand: { x: number; y: number; t: number; vx: number; vy: number; scroller: HTMLElement } | null = null, glide = 0
    const scrollerOf = () => el.querySelector<HTMLElement>('[data-scroller]') ?? el.closest<HTMLElement>('[data-scroller]')
    const wide = (sc: HTMLElement | null) => !!sc && sc.scrollWidth > sc.clientWidth + 2
    // (what a finger drags rather than scrolls, short of the box itself, isn't this one's)
    const dragged = (target: EventTarget | null, sc: HTMLElement) => {
      for (let t = target instanceof Element ? target : null; t && t !== sc; t = t.parentElement) if (getComputedStyle(t).touchAction === 'none') return true
      return false
    }
    const handStart = (e: TouchEvent) => {
      cancelAnimationFrame(glide)
      const sc = scrollerOf()
      if (!latest.current.freely || e.touches.length !== 1 || !wide(sc) || dragged(e.target, sc!)) return void (hand = null)
      hand = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, t: performance.now(), vx: 0, vy: 0, scroller: sc! }
    }
    const handMove = (e: TouchEvent) => {
      if (!hand || e.touches.length !== 1) return void (hand = null)
      const x = e.touches[0]!.clientX, y = e.touches[0]!.clientY, now = performance.now(), dt = Math.max(1, now - hand.t)
      if (e.cancelable) e.preventDefault()
      hand.scroller.scrollBy({ left: hand.x - x, top: hand.y - y, behavior: 'instant' })
      hand.vx = 0.7 * hand.vx + 0.3 * ((hand.x - x) / dt)
      hand.vy = 0.7 * hand.vy + 0.3 * ((hand.y - y) / dt)
      Object.assign(hand, { x, y, t: now })
    }
    const handEnd = () => {
      if (!hand) return
      let { vx, vy } = hand
      const sc = hand.scroller, rested = performance.now() - hand.t > 80 // (held still before it was let go: it stays)
      hand = null
      if (rested || Math.hypot(vx, vy) < 0.05) return
      let last = performance.now()
      const step = (now: number) => {
        const dt = now - last
        last = now
        sc.scrollBy({ left: vx * dt, top: vy * dt, behavior: 'instant' })
        const slow = Math.pow(0.995, dt)
        vx *= slow
        vy *= slow
        if (Math.hypot(vx, vy) > 0.02) glide = requestAnimationFrame(step)
      }
      glide = requestAnimationFrame(step)
    }
    // (while it's wider, the browser's own scrolling by a finger is off there)
    const owned = new ResizeObserver(() => {
      const sc = scrollerOf()
      if (sc) sc.style.touchAction = latest.current.freely && wide(sc) ? 'none' : ''
    })
    const watch = () => {
      const sc = scrollerOf()
      if (sc) {
        owned.observe(sc)
        if (sc.firstElementChild) owned.observe(sc.firstElementChild)
      }
    }
    watch()
    el.addEventListener('touchstart', handStart, { passive: true, capture: true })
    el.addEventListener('touchmove', handMove, { passive: false, capture: true })
    el.addEventListener('touchend', handEnd, { passive: true, capture: true })
    el.addEventListener('touchcancel', handEnd, { passive: true, capture: true })
    el.addEventListener('wheel', turn, { passive: false, capture: true })
    el.addEventListener('touchstart', touched, { passive: true, capture: true })
    // (a finger lifted wherever it came down, here or not: told to the window, so that what's shown bigger is zoomed in the end, always)
    const lifted = (e: TouchEvent) => { if (pinch && e.touches.length !== 2) done() }
    window.addEventListener('touchend', lifted, { passive: true, capture: true })
    window.addEventListener('touchcancel', lifted, { passive: true, capture: true })
    el.addEventListener('touchmove', pinched, { passive: false, capture: true })
    return () => {
      el.removeEventListener('wheel', turn, { capture: true })
      el.removeEventListener('touchstart', handStart, { capture: true })
      el.removeEventListener('touchmove', handMove, { capture: true })
      el.removeEventListener('touchend', handEnd, { capture: true })
      el.removeEventListener('touchcancel', handEnd, { capture: true })
      owned.disconnect()
      cancelAnimationFrame(glide)
      el.removeEventListener('touchstart', touched, { capture: true })
      window.removeEventListener('touchend', lifted, { capture: true })
      window.removeEventListener('touchcancel', lifted, { capture: true })
      el.removeEventListener('touchmove', pinched, { capture: true })
    }
  }, [element])
}
