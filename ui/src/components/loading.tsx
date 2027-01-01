import { cn } from 'cn'
import { motion } from 'motion/react'
import { useState } from 'react'
import { fade } from '../motion'
import { RollingNumber } from './rolling-number'

type Props = {
  /** what's on its way, for a screen reader (not shown; default "Loading") */
  label?: string
  /** over what's there (its own box, dimmed a little), rather than in its place */
  cover?: boolean
  className?: string
  /** how far it has come, 0 to 1: the progress version (a ring filling from the top, the app's name and the per cent below). None: the
   *  turning circle, as ever */
  progress?: number
  /** the app's name under it, in the progress version (default: the page's <meta name="application-name">) */
  name?: string
}

/**
 * A page, or a part of one, on its way: a circle turning in the middle, the app's logo still within it (the app says which, once, by
 * `--app-logo` on :root: see README; none: the circle alone), in the app's colour. No words. Seen only after a moment (what comes at
 * once needs none), fading in (going to another page: lib/leaving.ts, at once, over the whole page); put in an AnimatePresence, it fades out as what it was for comes. Before the app's script has come,
 * index.html shows the same, by `.corecat-loading` (see README): the app's first one takes over from it without a change.
 */
// (index.html showed one before the script came: the first one drawn takes over from it as it is, not fading in again)
let fromPage = typeof document !== 'undefined' && !!document.querySelector('.corecat-loading')

export function Loading({ label, cover, className, progress, name }: Props) {
  const [already] = useState(() => { const was = fromPage; fromPage = false; return was })
  const p = progress === undefined ? null : Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
  const per = p === null ? 0 : Math.floor(p * 100 + 1e-9)
  const app = name ?? (typeof document !== 'undefined' ? document.querySelector<HTMLMetaElement>('meta[name="application-name"]')?.content ?? '' : '')
  return (
    <motion.div
      {...(p === null ? { role: 'status' } : { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': per })}
      aria-busy aria-label={label ?? 'Loading'} style={p === null ? undefined : ({ '--progress': p } as React.CSSProperties)} variants={fade} initial={false} animate="shown" exit="gone"
      className={cn('corecat-loading', p !== null && 'corecat-loading-progress', cover && 'corecat-loading-cover', already ? 'corecat-loading-now' : 'corecat-loading-later', className)}
    >
      {p === null ? <Mark /> : <Ring />}
      {p !== null && (
        <span className="corecat-loading-name" aria-hidden>
          {app && <span>{app}</span>}
          <span className="corecat-loading-percent"><RollingNumber by="digit" value={per} />%</span>
        </span>
      )}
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

/** The progress version's ring and the logo in it, as in `.corecat-loading-progress`: how far, by `--progress` (0 to 1) on the loading box */
export function Ring() {
  return (
    <span className="corecat-loading-mark" aria-hidden>
      <svg viewBox="0 0 24 24" className="corecat-ring">
        <circle cx="12" cy="12" r="11" className="corecat-ring-track" />
        <circle cx="12" cy="12" r="11" pathLength="100" className="corecat-ring-bar" />
      </svg>
      <i className="corecat-loading-logo" />
    </span>
  )
}
