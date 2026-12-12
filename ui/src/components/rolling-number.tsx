import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { useRef } from 'react'
import { easeOutSoft, useStill } from '../motion'

type Props = {
  value: number
  /** how it's written (default: as it is) */
  format?: (value: number) => string
  className?: string
}

const roll = {
  // (up, as an odometer: the new one comes up from below, pushing the old one up and out; down: the other way)
  from: (way: number) => ({ y: way >= 0 ? '100%' : '-100%', opacity: 0 }),
  gone: (way: number) => ({ y: way >= 0 ? '-100%' : '100%', opacity: 0 }),
}

/** A number that rolls when it changes, as an odometer: a bigger one comes up from below, pushing the last one up; a smaller one from above */
export function RollingNumber({ value, format = String, className }: Props) {
  const still = useStill()
  const last = useRef(value), way = useRef(0)
  if (value !== last.current) {
    way.current = Number.isFinite(value) && Number.isFinite(last.current) ? Math.sign(value - last.current) : 0
    last.current = value
  }
  const text = Number.isFinite(value) ? format(value) : ''
  return (
    <span className={cn('relative inline-grid overflow-hidden align-bottom tabular-nums', className)}>
      <span className="sr-only">{text}</span>
      <AnimatePresence initial={false} custom={way.current}>
        <motion.span
          key={text} aria-hidden custom={way.current} variants={roll} initial="from" animate={{ y: 0, opacity: 1 }} exit="gone"
          transition={still ? { duration: 0 } : { duration: 0.26, ease: easeOutSoft }}
          className="[grid-area:1/1] whitespace-pre"
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}
