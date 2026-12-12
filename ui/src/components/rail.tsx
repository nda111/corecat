// A sidebar that folds to a rail of its icons (as tabcat 1.x's, and the v1 apps'): open, as wide as it is; shut, as wide as an icon,
// gliding between. Every icon stays where it was all along (what's in it keeps its full width, the rail only shows less of it):
// nothing drifts as it glides. Words marked [data-rail-label] fade out as it shuts, in as it opens; the rail's tooltips say them then
// (put data-tip-at="side" on what's in it: tooltips.tsx).
//
//   <Rail open={!folded} width={240} label="Workspaces">…<button><Icon /><span data-rail-label>Settings</span></button>…</Rail>
import { cn } from 'cn'
import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { transitions } from '../motion'

export function Rail({ open, width = 240, rail = 56, label, className, children }: {
  open: boolean
  /** open, px */
  width?: number
  /** shut, px: an icon's room (its centre line at rail / 2) */
  rail?: number
  /** what it is, for screen readers */
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <motion.aside
      aria-label={label} data-rail={open ? undefined : ''} data-tip-side initial={false}
      animate={{ width: open ? width : rail }} transition={transitions.panel}
      className={cn('corecat-rail relative flex shrink-0 flex-col overflow-hidden', className)}
    >
      <div className="flex h-full min-h-0 flex-col" style={{ width }}>{children}</div>
    </motion.aside>
  )
}
