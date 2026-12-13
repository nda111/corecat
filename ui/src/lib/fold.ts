// A side panel folding to its rail of icons and opening again, as tabcat 1.x's did (measured frame by frame: corecat task 32):
// - shutting: its words fade out at once ([data-fold=fading], 60ms) as it starts to narrow; then it takes the rail's own layout (the
//   app's: rows square, headings gone), and each thing marked to glide goes from where it was to where the rail has it (FLIP, 380ms),
//   while the panel goes on narrowing (.4s);
// - opening: it takes the full layout at once, the same glide back, and what only the full panel has fades in ([data-fold=anim], 450ms).
// The state is an attribute on the panel, not a class (React's className, drawn again on the switch, would take a class away). Its
// width glides in CSS (.corecat-rail in styles.css, or the app's own). Still (the motion setting, see motion.ts): at once.
//
// <Rail> (components/rail.tsx) does this by itself; fold() is the same for a panel the app draws itself.
import { flushSync } from 'react-dom'
import { stillNow } from '../motion'

/** 1.x's glide: quick off the mark, a hint of give at the end */
export const GLIDE = 'cubic-bezier(.22, 1.06, .36, 1)'
export const FLIP_MS = 380
/** How long its words take to fade before the rail's layout comes */
export const FADE_MS = 60
/** How long [data-fold=anim] stays: the fade-ins' longest, and the glide */
export const ANIM_MS = 450

let foldingUntil = 0
/** A panel is folding or opening now: lists in it that glide to new places themselves (motion's layout) stand still, the fold moves them */
export const foldingNow = () => performance.now() < foldingUntil
/** (for <Rail>, which switches its layout itself) */
export const foldingFor = (ms: number) => { foldingUntil = Math.max(foldingUntil, performance.now() + ms) }

/** Where each of `panel`'s things that glide is now */
export const measure = (panel: Element, flip: string) => new Map([...panel.querySelectorAll(flip)].map((el) => [el, el.getBoundingClientRect()] as const))

/** Each element glided from where it was (`before`) to where it is now: `translate`, so it adds to a transform of its own */
export function flipFrom(before: Map<Element, DOMRect>) {
  for (const [el, a] of before) {
    if (!el.isConnected) continue
    const b = el.getBoundingClientRect()
    if (!a.width || !b.width) continue
    const dx = a.left - b.left, dy = a.top - b.top
    if (Math.abs(dx) + Math.abs(dy) > 1) el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: FLIP_MS, easing: GLIDE })
  }
}

const timers = new WeakMap<HTMLElement, number>()

/** [data-fold=anim] on `panel` for a while (then `done`) */
export function settle(panel: HTMLElement, done?: () => void) {
  panel.dataset.fold = 'anim'
  clearTimeout(timers.get(panel))
  timers.set(panel, window.setTimeout(() => { delete panel.dataset.fold; done?.() }, ANIM_MS))
}
/** Its words fading, then `then` (after `ms`: less than FADE_MS when the fade was asked for a while ago) */
export function fadeWords(panel: HTMLElement, then: () => void, ms = FADE_MS) {
  clearTimeout(timers.get(panel))
  panel.dataset.fold = 'fading'
  timers.set(panel, window.setTimeout(then, ms))
}

/**
 * Folds `panel` to its rail (opening false) or opens it, for a panel the app draws itself. `apply` changes the state (drawn at once:
 * flushSync, so not from within React's drawing); `flip`, the selector of what in it glides; `rail`, its width shut (held there as its
 * words fade, the app's CSS gliding to it); `ready`, called once the new layout is drawn, before it's measured; `done`, once it has settled.
 */
export function fold(panel: HTMLElement | null, { opening, apply, flip = '[data-rail-glide]', rail = 56, ready, done }: {
  opening: boolean; apply: () => void; flip?: string; rail?: number; ready?: () => void; done?: () => void
}) {
  if (!panel || stillNow()) {
    flushSync(apply)
    ready?.()
    done?.()
    return
  }
  const run = () => {
    const before = measure(panel, flip)
    foldingFor(ANIM_MS)
    flushSync(apply)
    panel.style.width = '' // (shutting, held at the rail's width until the rail's layout came; opened meanwhile, let go)
    settle(panel, done)
    ready?.()
    flipFrom(before)
  }
  if (opening) return run()
  // (its words fade as it starts to narrow; the rail's layout taken while they're still faded and on one line, so nothing rewraps)
  foldingFor(FADE_MS + ANIM_MS)
  panel.style.width = `${rail}px`
  fadeWords(panel, run)
}
