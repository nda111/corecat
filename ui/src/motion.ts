// The app's motion, in one place: use these rather than durations and curves of one's own.
// (Wrap an app in <MotionConfig reducedMotion="user" transition={transitions.base}>.)
import type { Transition, Variants } from 'motion/react'

/** tabcat's curve: quick off the mark, a long soft landing (--ease-out-soft in styles.css) */
export const easeOutSoft = [0.22, 1, 0.36, 1] as const

export const transitions = {
  /** hovers, presses, things going away */
  fast: { duration: 0.16, ease: 'easeOut' },
  /** things coming in */
  base: { duration: 0.32, ease: easeOutSoft },
  /** panels: off gently, as they're wide, and what's beside them goes along */
  panel: { duration: 0.34, ease: [0.35, 0.1, 0.15, 1] },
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
