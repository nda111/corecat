import { AnimatePresence, motion } from 'motion/react'
import { useRef, type ReactNode } from 'react'
import { transitions } from '../motion'

/** Comes and goes by growing and shrinking, what's below it going along. `gap`: px between it and what's before it, which comes and goes too. (A dialog it's in has its size at each moment: see dialog.tsx.) */
export function Grows({ when, gap = 0, children }: { when: boolean; gap?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), going = (on: boolean) => () => { if (box.current) box.current.toggleAttribute('data-growing', on) }
  const shut = { height: 0, opacity: 0, marginTop: -gap }
  return (
    <AnimatePresence initial={false}>
      {when && (
        <motion.div
          key="more" ref={box} data-growing="" initial={shut} animate={{ height: 'auto', opacity: 1, marginTop: 0 }} exit={shut} transition={{ ...transitions.panel, duration: 0.3 }}
          onAnimationStart={going(true)} onAnimationComplete={going(false)} className="-mx-1 shrink-0 overflow-hidden"
        >
          <div className="p-1">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
