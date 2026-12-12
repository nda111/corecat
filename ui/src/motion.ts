// The app's motion, in one place: use these rather than durations and curves of one's own.
//
// Whether things move: on by default, whatever the system says (some systems report "reduce motion" without the person having asked
// for it); an app may follow the system instead, as its settings say (setMotion('system')). Every part here asks stillNow(), not
// the system itself, and styles.css looks at <html data-motion>. Wrap an app in
//   <MotionConfig reducedMotion={useReducedMotion()} transition={transitions.base}>
import { useSyncExternalStore } from 'react'
import type { Transition, Variants } from 'motion/react'

export type MotionMode = 'on' | 'system'
const system = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
let mode: MotionMode = 'on'
const heard = new Set<() => void>()
const tell = () => heard.forEach((f) => f())
system?.addEventListener('change', () => { if (mode === 'system') tell() })
if (typeof document !== 'undefined') document.documentElement.dataset.motion ??= mode

/** Things move always ('on', the default), or as the system says ('system': still where it asks for less motion) */
export function setMotion(to: MotionMode | string | null | undefined) {
  const next: MotionMode = to === 'system' ? 'system' : 'on'
  if (typeof document !== 'undefined') document.documentElement.dataset.motion = next
  if (next === mode) return
  mode = next
  tell()
}
export const motionMode = (): MotionMode => mode

/** Should what would move change at once now? (Asked as it happens: the setting or the system may change.) */
export const stillNow = () => mode === 'system' && !!system?.matches

/** Told when that may have changed; gives back how to stop being told */
export function onMotion(fn: () => void): () => void {
  heard.add(fn)
  return () => void heard.delete(fn)
}

/** stillNow(), for a component: drawn again as it changes */
export const useStill = () => useSyncExternalStore(onMotion, stillNow, () => false)

/** For <MotionConfig reducedMotion={...}>: motion's own animations as the setting says */
export const useReducedMotion = (): 'never' | 'user' => useSyncExternalStore(onMotion, () => (mode === 'system' ? 'user' : 'never'), () => 'never')

/** tabcat's curve: quick off the mark, a long soft landing (--ease-out-soft in styles.css) */
export const easeOutSoft = [0.22, 1, 0.36, 1] as const

export const transitions = {
  /** hovers, presses, things going away */
  fast: { duration: 0.16, ease: 'easeOut' },
  /** things coming in */
  base: { duration: 0.32, ease: easeOutSoft },
  /** panels: off gently, as they're wide, and what's beside them goes along */
  panel: { duration: 0.34, ease: [0.35, 0.1, 0.15, 1] },
  /** a sidebar folding to its rail or opening (tabcat 1.x's: lib/fold.ts, components/rail.tsx), opening with a hint of give */
  rail: { duration: 0.4, ease: [0.22, 1.04, 0.36, 1] },
  /** things changing places (pages, tabs) */
  move: { type: 'spring', stiffness: 520, damping: 42 },
} satisfies Record<string, Transition>

/** Comes and goes where it is (one document's pages giving way to another's) */
export const fade: Variants = {
  hidden: { opacity: 0 },
  shown: { opacity: 1, transition: transitions.base },
  gone: { opacity: 0, transition: transitions.fast },
}

/** Moves in from the side something is at (`custom`: 1 from below, -1 from above), what it takes the place of moving out at the other */
export const slide: Variants = {
  hidden: (way: number) => ({ y: 72 * way }),
  shown: { y: 0, transition: { duration: 0.42, ease: easeOutSoft } },
  gone: (way: number) => ({ y: -48 * way, transition: { duration: 0.2, ease: 'easeIn' } }),
}

/** An item of a list (a page, a tab): grows in, shrinks away */
export const pop: Variants = {
  hidden: { opacity: 0, scale: 0.9 },
  shown: { opacity: 1, scale: 1, transition: transitions.base },
  gone: { opacity: 0, scale: 0.9, transition: transitions.fast },
}
