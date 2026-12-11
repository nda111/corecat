import { useLayoutEffect, useRef, useState, useTransition, type RefObject } from 'react'

// Panels on their way to another width. What's beside them is laid out once, for the room there'll be, rather than anew at
// every step of the way: a page full of pages takes longer for that than a frame lasts.
const panels = new Map<HTMLElement, number>() // what each is to be wide

// Those that lay something out for the room beside panels: told as soon as one is about to go
const measurers = new Set<() => void>()
export function onFolding(measure: () => void) {
  measurers.add(measure)
  return () => void measurers.delete(measure)
}

/**
 * For a panel that folds: first everything beside it is laid out for how wide it'll be, without holding up the page, and only then
 * does it start on its way. (Done at the same time, the first frames of that would be missed.)
 */
export function useFold(panel: RefObject<HTMLElement | null>, go: (open: boolean) => void) {
  const [preparing, prepare] = useTransition()
  const [next, setNext] = useState<boolean | null>(null)
  const latest = useRef(go)
  useLayoutEffect(() => { latest.current = go })
  useLayoutEffect(() => {
    if (next === null || preparing) return
    // (in the next frame: laying out all that takes one, which isn't to count)
    const frame = requestAnimationFrame(() => {
      setNext(null)
      latest.current(next)
    })
    return () => cancelAnimationFrame(frame)
  }, [next, preparing])
  const fold = (open: boolean, width: number) => {
    panels.set(panel.current!, width)
    setNext(open)
    prepare(() => measurers.forEach((measure) => measure()))
  }
  /** what it'll be, from when it's asked to */
  return { fold, next }
}

/** A panel that's gliding to `width`; null: it isn't */
export function useFolding(panel: RefObject<HTMLElement | null>, width: number | null) {
  useLayoutEffect(() => {
    const element = panel.current
    if (!element || width === null) return
    panels.set(element, width)
    return () => void panels.delete(element)
  }, [panel, width])
}

/** How much more room there'll be beside the panels once they're there (less: below 0); `inside`: those in that only */
export function roomToCome(inside?: Element | null) {
  let room = 0
  for (const [element, width] of panels) if (!inside || inside.contains(element)) room += element.getBoundingClientRect().width - width
  return room
}
export const isFolding = () => panels.size > 0

// A panel whose edge is dragged: what's beside it may wait until it's let go of, and glide to its new size then
let dragged: string | null = null
export const draggedPanel = () => dragged
export const dragStarts = (id: string) => { dragged = id }
export function dragEnds(panel: HTMLElement) {
  dragged = null
  panels.set(panel, panel.getBoundingClientRect().width)
  measurers.forEach((measure) => measure())
  setTimeout(() => panels.delete(panel), 60)
}
