import { AnimatePresence, motion } from 'motion/react'
import { fade } from '../motion'

/** A text as wide as the widest it may be: what it's on stays as wide whichever it is; another one fades in over the last */
export function Widest({ text, of }: { text: string; of: string[] }) {
  return (
    <span className="inline-grid text-left *:[grid-area:1/1]">
      {of.map((o) => <span key={o} aria-hidden className="invisible h-0 overflow-hidden">{o}</span>)}
      <AnimatePresence initial={false}><motion.span key={text} variants={fade} initial="hidden" animate="shown" exit="gone">{text}</motion.span></AnimatePresence>
    </span>
  )
}
