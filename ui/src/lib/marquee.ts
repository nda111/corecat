// A box drawn by the mouse on empty space, to pick what it covers: drawn from the press, told as it changes (`box`: the rectangle on the
// screen), the click it'd make afterwards eaten if it was drawn. Not with a finger (that scrolls). (tabcat 2.0's box selection, made one;
// what's picked, and how (added, toggled), is the app's.)
//
//   onPointerDown={(e) => { if (onEmpty(e)) marquee(e, { box: (r, ev) => pick(cardsMeeting(r)), done: (drawn) => drawn || clear() }) }}
//
// While it's drawn (1.6.0) the page says so: `data-boxing` on <html>, `useBoxing()`. Only the box and what it covers change then; what
// hangs on how many are picked (a bar, a details panel, check boxes, the rest dimmed) is held as it was at the press, as it'd flicker
// each time the count passes 0 or 1: `useSettled(picked.size)`, or in CSS `html:not([data-boxing])`. Let go, it settles, once. An app
// that draws a box of its own (a long list that scrolls as it's drawn) says so with `startBoxing()`, and gives it the class
// corecat-marquee.
import { useEffect, useRef, useSyncExternalStore } from 'react'

let drawing = 0
type How = 'drawing' | 'done' | 'cancelled'
const heard = new Set<(how: How) => void>()
/** Outside React: whether a box is being drawn; told as one begins, and once it's over and what's picked is final ('cancelled': by
 *  Escape, what was picked before put back) */
export const boxing = {
  get: () => drawing > 0,
  subscribe: (f: (how: How) => void) => { heard.add(f); return () => void heard.delete(f) },
}
/** A box is being drawn, from now until what this gives back is called (call it before what it picks first changes, and after it last
 *  does; true: called off). `pointerId`: the pointer drawing it, so nothing it passes over lights up as if pointed at */
export function startBoxing(pointerId?: number): (cancelled?: boolean) => void {
  const root = document.documentElement
  drawing++
  root.dataset.boxing = ''
  if (pointerId !== undefined) try { root.setPointerCapture(pointerId) } catch { /* (gone already) */ }
  heard.forEach((f) => f('drawing'))
  let over = false
  return (cancelled) => {
    if (over) return
    over = true
    if (!--drawing) delete root.dataset.boxing
    if (pointerId !== undefined) try { root.releasePointerCapture(pointerId) } catch { /* (let go already) */ }
    heard.forEach((f) => f(cancelled ? 'cancelled' : 'done'))
  }
}
/** Whether a box is being drawn, for a component */
export const useBoxing = () => useSyncExternalStore(boxing.subscribe, boxing.get, () => false)
/** `value`, held as it was at the press while a box is drawn: for what hangs on how many are picked, or which one */
export function useSettled<T>(value: T): T {
  const now = useBoxing(), kept = useRef(value)
  useEffect(() => { if (!now) kept.current = value })
  return now ? kept.current : value
}

export type Box = { left: number; top: number; right: number; bottom: number }
/** Does `a` (an element's rectangle) meet `r`? */
export const meets = (a: DOMRect | Box, r: Box) => a.left < r.right && a.right > r.left && a.top < r.bottom && a.bottom > r.top

export function marquee(e: { button: number; pointerType: string; clientX: number; clientY: number; preventDefault(): void }, { box: told, done, cancelled, slack = 4, className, within }: {
  /** the box as it is now, at each move once drawn; `ev`: the move (keys held) */
  box: (r: Box, ev: PointerEvent, el: HTMLElement) => void
  /** let go: whether a box was drawn (not: it was a click) */
  done?: (drawn: boolean) => void
  /** Escape as it's drawn: what was picked before, put back (a selection's `unbox()`). Without it, Escape only ends the box (`done`) */
  cancelled?: () => void
  /** the box stops at this element's edges (the list that scrolls), wherever the pointer goes */
  within?: Element | null
  slack?: number
  className?: string
}): boolean {
  if (e.button !== 0 || e.pointerType === 'touch') return false
  e.preventDefault()
  const x0 = e.clientX, y0 = e.clientY
  const el = Object.assign(document.createElement('div'), { className: `corecat-marquee${className ? ` ${className}` : ''}` })
  let drawn = false, ended = false, end: (cancelled?: boolean) => void = () => {}
  const move = (ev: PointerEvent) => {
    if (ended) return
    if (!drawn && Math.hypot(ev.clientX - x0, ev.clientY - y0) < slack) return
    if (!drawn) {
      drawn = true
      end = startBoxing(ev.pointerId)
      document.body.append(el)
      // (in the top layer, over everything: a list in a dialog draws its box over the dialog, not under it)
      if ('showPopover' in el) { el.popover = 'manual'; el.showPopover() }
    }
    const r = { left: Math.min(x0, ev.clientX), top: Math.min(y0, ev.clientY), right: Math.max(x0, ev.clientX), bottom: Math.max(y0, ev.clientY) }
    if (within) {
      const edge = within.getBoundingClientRect()
      r.left = Math.max(r.left, edge.left); r.top = Math.max(r.top, edge.top); r.right = Math.max(r.left, Math.min(r.right, edge.right)); r.bottom = Math.max(r.top, Math.min(r.bottom, edge.bottom))
    }
    Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` })
    told(r, ev, el)
  }
  const finish = (tell?: () => void, off = false) => {
    ended = true
    el.remove()
    tell?.()
    end(off)
  }
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || !drawn || ended) return
    ev.preventDefault()
    ev.stopImmediatePropagation()
    finish(cancelled ?? (() => done?.(true)), true)
  }
  const up = () => {
    removeEventListener('keydown', key, true)
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', up)
    removeEventListener('pointercancel', up)
    // (the click this press makes, if any, comes straight after: that one, not a later one)
    if (drawn) {
      const eat = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault() }
      addEventListener('click', eat, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', eat, true), 50)
    }
    if (!ended) finish(() => done?.(drawn))
  }
  addEventListener('keydown', key, true)
  addEventListener('pointermove', move)
  addEventListener('pointerup', up)
  addEventListener('pointercancel', up)
  return true
}
