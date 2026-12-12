// A count on something (unread mail, waiting changes): a pill that pops in, rolls its digits as the number changes, and shrinks
// away at none. Where it sits on its icon is the app's (className).
//
//   <CountBadge n={unread} label={`${unread} unread`} />
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { transitions } from '../motion'
import { ChangingText } from './changing-text'

export function CountBadge({ n, label, max = 99, className, ...rest }: { n: number; label: string; max?: number; className?: string } & Record<`data-${string}`, string | number | undefined>) {
  return (
    <AnimatePresence initial={false}>
      {n > 0 && (
        <motion.span
          key="badge" className={cn('corecat-badge', className)} aria-label={label} data-n={n} {...rest}
          initial={{ scale: 0 }} animate={{ scale: [0, 1.3, 1], transition: { ...transitions.base, times: [0, 0.6, 1] } }}
          exit={{ scale: 0, opacity: 0, transition: transitions.fast }}
        >
          {n > max ? `${max}+` : <ChangingText text={String(n)} keeps="digits" />}
        </motion.span>
      )}
    </AnimatePresence>
  )
}
