// A sidebar that folds to a rail of its icons, as tabcat 1.x's (lib/fold.ts says how): its words fade first, then it takes the rail's
// own layout, its icons and rows gliding there, while it narrows; opening, the same back, and what only the open panel has fades in.
//
// The rail's layout is the app's: useRail().shut says which to draw (it changes a moment after `open` as it shuts, once the words have
// faded), and the panel has [data-rail] while it's laid out shut, for CSS. Things marked [data-rail-glide] glide from where they were to
// where the new layout puts them (`flip`: another selector). Words marked [data-rail-label] fade out first as it shuts and in as it opens,
// and aren't there in the rail; the rail's tooltips say them (put data-tip-at="side" on what's in it: tooltips.tsx). While it moves the
// panel has [data-fold] ("fading", then "anim", 450ms): text on one line, and for the app's own CSS. Other props (id, data-*) go on the
// <aside>. Its frames are fold()'s: the full layout in the frame the width starts to widen, the rail's the second frame after it narrows.
//
//   <Rail open={!folded} width={240} label="Workspaces">…<button data-rail-glide><Icon /><span data-rail-label>Settings</span></button>…</Rail>
import { cn } from 'cn'
import { createContext, useContext, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { stillNow } from '../motion'
import { ANIM_MS, FADE_MS, fadeWords, flipFrom, foldingFor, measure, settle } from '../lib/fold'

const RailState = createContext<{ shut: boolean }>({ shut: false })
/** In a Rail: whether to draw its rail's layout (shut) or the full one */
export const useRail = () => useContext(RailState)

export function Rail({ open, width = 240, rail = 56, label, flip = '[data-rail-glide]', className, style, children, ...rest }: Omit<HTMLAttributes<HTMLElement>, 'children'> & {
  open: boolean
  /** open, px */
  width?: number
  /** shut, px: an icon's room (its centre line at rail / 2) */
  rail?: number
  /** what it is, for screen readers */
  label: string
  /** what in it glides to its new place */
  flip?: string
  children: ReactNode
}) {
  const box = useRef<HTMLElement>(null)
  const [shut, setShut] = useState(!open)
  const before = useRef<Map<Element, DOMRect> | null>(null)

  const want = useRef(open)
  want.current = open
  // (when it was asked: the press drawing the app may take a while, and the words' fade counts from the press, as fold()'s does)
  const asked = useRef({ open, at: 0 })
  if (asked.current.open !== open) {
    const e = typeof window !== 'undefined' ? window.event : undefined, now = performance.now()
    asked.current = { open, at: e && now - e.timeStamp >= 0 && now - e.timeStamp < 100 ? e.timeStamp : now }
  }
  // (a layout effect: the new layout drawn in the same frame as the new width, not one after)
  useLayoutEffect(() => {
    const panel = box.current
    if (!panel || shut === !open) return
    // (as it is when the words have faded: opened again meanwhile, it stays open, its words back)
    const take = (sync: boolean) => {
      if (want.current !== open) { delete panel.dataset.fold; return }
      before.current = measure(panel, flip); foldingFor(ANIM_MS)
      if (sync) flushSync(() => setShut(!open)); else setShut(!open)
    }
    if (stillNow()) { setShut(!open); return }
    if (open) { take(false); return }
    foldingFor(FADE_MS + ANIM_MS)
    fadeWords(panel, () => take(true), Math.max(0, FADE_MS - (performance.now() - asked.current.at)))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // (the new layout drawn: what glides, from where it was)
  useLayoutEffect(() => {
    const panel = box.current, was = before.current
    if (!panel || !was) return
    before.current = null
    settle(panel)
    flipFrom(was)
  }, [shut])

  return (
    <aside
      {...rest} ref={box} aria-label={label} data-rail={shut ? '' : undefined} data-tip-side
      style={{ ...style, width: open ? width : rail, '--rail-ease': open ? 'cubic-bezier(.22, 1.04, .36, 1)' : 'cubic-bezier(.22, 1, .36, 1)' } as React.CSSProperties}
      className={cn('corecat-rail relative flex shrink-0 flex-col overflow-hidden', className)}
    >
      <RailState.Provider value={{ shut }}>{children}</RailState.Provider>
    </aside>
  )
}
