import { cn } from 'cn'
import { motion } from 'motion/react'
import { useState } from 'react'
import { fade } from '../motion'

type Props = {
  /** what's on its way, for a screen reader (not shown; default "Loading") */
  label?: string
  /** over what's there (its own box, dimmed a little), rather than in its place */
  cover?: boolean
  className?: string
}

/**
 * A page, or a part of one, on its way: a circle turning in the middle, the app's logo still within it (the app says which, once, by
 * `--app-logo` on :root: see README; none: the circle alone), in the app's colour. No words. Seen only after a moment (what comes at
 * once needs none), fading in (going to another page: lib/leaving.ts, at once, over the whole page); put in an AnimatePresence, it fades out as what it was for comes. Before the app's script has come,
 * index.html shows the same, by `.corecat-loading` (see README): the app's first one takes over from it without a change.
 */
// (index.html showed one before the script came: the first one drawn takes over from it as it is, not fading in again)
let fromPage = typeof document !== 'undefined' && !!document.querySelector('.corecat-loading')

export function Loading({ label, cover, className }: Props) {
  const [already] = useState(() => { const was = fromPage; fromPage = false; return was })
  return (
    <motion.div
      role="status" aria-busy aria-label={label ?? 'Loading'} variants={fade} initial={false} animate="shown" exit="gone"
      className={cn('corecat-loading', cover && 'corecat-loading-cover', already ? 'corecat-loading-now' : 'corecat-loading-later', className)}
    >
      <Mark />
    </motion.div>
  )
}

/** The circle and the logo in it, as in `.corecat-loading` */
export function Mark() {
  return (
    <span className="corecat-loading-mark" aria-hidden>
      <svg viewBox="0 0 24 24" className="corecat-circle">
        <circle cx="12" cy="12" r="11" />
        <path d="M12 1a11 11 0 0 1 11 11" />
      </svg>
      <i className="corecat-loading-logo" />
    </span>
  )
}
