import { animate, AnimatePresence, motion, useIsPresent, useMotionValue } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { fade, transitions } from '../motion'

/**
 * A line of things over something else, as high as what's in it (one at a time, told apart by its key): another one fades in where
 * the last fades out, while the height goes from the one's to the other's. With nothing in it, it's gone. `onHeight` tells where that's going, before it does.
 */
export function Shelf({ children, onHeight }: { children: ReactElement | false | null | undefined; onHeight?: (height: number) => void }) {
  const [height, setHeight] = useState(0), there = children || null, latest = useRef(onHeight)
  useLayoutEffect(() => { latest.current = onHeight })
  const to = there ? height : 0
  useLayoutEffect(() => { if (!there) setHeight(0) }, [!there])
  // Off only once what came with it (a tool for all the pages below, say) is there: all that takes a frame or two, which would be missing from its way.
  // First what's below is laid out for the height there'll be, then it goes there.
  const shown = useMotionValue(0)
  useEffect(() => {
    let going: { stop: () => void } | undefined, frame = requestAnimationFrame(() => {
      latest.current?.(to)
      frame = requestAnimationFrame(() => {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) shown.set(to)
        else going = animate(shown, to, { ...transitions.panel, duration: 0.28 })
      })
    })
    return () => {
      cancelAnimationFrame(frame)
      going?.stop()
    }
  }, [to, shown])
  return (
    <motion.div data-shelf style={{ height: shown }} className="relative z-[5] shrink-0 overflow-hidden">
      <AnimatePresence initial={false}>{there && <Content key={there.key} onHeight={setHeight}>{there}</Content>}</AnimatePresence>
    </motion.div>
  )
}

function Content({ children, onHeight }: { children: ReactNode; onHeight: (height: number) => void }) {
  const box = useRef<HTMLDivElement>(null), present = useIsPresent()
  useLayoutEffect(() => {
    if (!present) return
    const measure = () => onHeight(box.current!.offsetHeight), resized = new ResizeObserver(measure)
    measure()
    resized.observe(box.current!)
    return () => resized.disconnect()
  }, [present, onHeight])
  return <motion.div ref={box} inert={!present} variants={fade} initial="hidden" animate="shown" exit="gone" className="absolute inset-x-0 top-0">{children}</motion.div>
}
