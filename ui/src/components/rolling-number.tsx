import { cn } from 'cn'
import { animate, AnimatePresence, motion, useMotionValue, useMotionValueEvent } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { easeOutSoft, useStill } from '../motion'

type Props = {
  value: number
  /** 'digit': each digit a wheel of its own, as a dial (a whole number, 0 or more; `format` isn't used). A digit added at the front comes in
   *  as a 0, rolling up from nothing to what it is, the others making room beside it; one no longer wanted rolls back out */
  by?: 'number' | 'digit'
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
export function RollingNumber({ value, format = String, className, by = 'number' }: Props) {
  const still = useStill()
  if (by === 'digit') return <Dial value={value} className={className} still={still} />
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

const STEPS = 10 // (a wheel turns through at most so many steps to a new value: a long jump comes in near its end, not spinning)

/** A whole number as a dial's wheels: the ones, the tens, ... each turning by itself */
function Dial({ value, className, still }: { value: number; className?: string; still: boolean }) {
  const n = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  const places = String(n).length, drawn = useRef(false)
  useEffect(() => { drawn.current = true }, [])
  return (
    <span className={cn('relative inline-flex overflow-hidden align-bottom tabular-nums', className)}>
      <span className="sr-only">{n}</span>
      <AnimatePresence initial={false}>
        {Array.from({ length: places }, (_, i) => places - 1 - i).map((place) => (
          <motion.span
            key={place} aria-hidden data-place={place} className="relative inline-block overflow-hidden"
            initial={{ width: 0 }} animate={{ width: '1ch' }} exit={{ width: 0 }} transition={still ? { duration: 0 } : { duration: 0.3, ease: easeOutSoft }}
          >
            <Wheel count={Math.floor(n / 10 ** place)} still={still} added={drawn.current} />
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  )
}

/** One wheel: `count` is how far it has turned in all (the tens' of 42 is 4), so going from 9 to 10 the ones turn on up to 0; a wheel new
 *  added to the dial starts from nothing below its 0 (-1); those there as it's first drawn, where they are */
function Wheel({ count, still, added }: { count: number; still: boolean; /** come in since the dial was first drawn */ added: boolean }) {
  const turn = useMotionValue(added && !still ? -1 : count), [at, setAt] = useState(() => turn.get())
  useMotionValueEvent(turn, 'change', setAt)
  useEffect(() => {
    if (still) return void turn.jump(count)
    const from = turn.get()
    if (Math.abs(count - from) > STEPS) turn.jump(count - Math.sign(count - from) * STEPS)
    const going = animate(turn, count, { duration: 0.45, ease: easeOutSoft })
    return () => going.stop()
  }, [count, still, turn])
  const low = Math.floor(at), part = at - low
  const digit = (k: number) => (k < 0 ? '' : String(k % 10))
  return (
    <>
      <span className="block whitespace-pre" style={{ transform: `translateY(${-part * 100}%)` }}>{digit(low) || ' '}</span>
      {part > 0 && <span className="absolute inset-x-0 top-0 block" style={{ transform: `translateY(${(1 - part) * 100}%)` }}>{digit(low + 1)}</span>}
    </>
  )
}
