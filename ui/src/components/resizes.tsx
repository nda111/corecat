import { cn } from 'cn'
import { motion } from 'motion/react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { transitions, useStill } from '../motion'

/** As high as what's in it: when that changes, it grows or shrinks to it, what's below going along */
export function Resizes({ className, children }: { className?: string; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null), [height, setHeight] = useState<number | 'auto'>('auto')
  useLayoutEffect(() => {
    const seen = new ResizeObserver(() => { if (inner.current) setHeight(inner.current.offsetHeight) })
    seen.observe(inner.current!)
    return () => seen.disconnect()
  }, [])
  // (less motion asked, 1.13.0: its new height at once)
  const still = useStill()
  // (with room for the rings around what has the focus)
  return <motion.div initial={false} animate={{ height }} transition={still ? { duration: 0 } : { ...transitions.panel, duration: 0.28 }} className="-m-1 overflow-hidden"><div ref={inner} className={cn('relative p-1', className)}>{children}</div></motion.div>
}
