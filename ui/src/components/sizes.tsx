import { motion } from 'motion/react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { transitions } from '../motion'

/** Grows and shrinks to what's in it. (With a little room around, for what shines past its edges: a ring around a button, say.) */
export function Sizes({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null), [height, setHeight] = useState<number | 'auto'>('auto')
  useLayoutEffect(() => {
    const measure = () => setHeight(inner.current!.offsetHeight), resized = new ResizeObserver(measure)
    measure()
    resized.observe(inner.current!)
    return () => resized.disconnect()
  }, [])
  return <motion.div initial={false} animate={{ height }} transition={{ ...transitions.base, duration: 0.24 }} className="-m-1 overflow-hidden"><div ref={inner} className="p-1">{children}</div></motion.div>
}
