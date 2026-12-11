import { cn } from 'cn'
import { AnimatePresence, motion, type Transition } from 'motion/react'
import { appName } from '../lib/app'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { dragEnds, dragStarts, isFolding, useFolding } from '../lib/folding'
import { press } from '../lib/press'
import { transitions } from '../motion'

type Props = {
  /** what its width is kept under, in this browser */
  id: string
  side: 'left' | 'right'
  /** what it is */
  title: string
  /** how it glides open and shut (its own panels' pace, else) */
  glide?: Transition
  /** what its head says, if more than that */
  heading?: string
  /** that, as it's shown there */
  head?: ReactNode
  /** (`initial` may change with the room there is: the panel follows it until it's resized by hand) */
  width: { initial: number; min: number; max: number }
  /** false: it glides shut, and is gone */
  open?: boolean
  /** all the room there is: it takes that, with nothing beside it to be resized against */
  full?: number
  text: { resize: string }
  /** at the end of its head */
  actions?: (width: number) => ReactNode
  /** what lies over its head and whatever is beside that, in the box they're in (given its width when it isn't `full`; `glides`: it's on its way) */
  over?: (width: number, glides: boolean) => ReactNode
  /** its head throws a shadow on what's below */
  raised?: boolean
  /** what's in it is as wide as it is at each moment, also on its way (for what can be laid out that often) */
  fluid?: boolean
  /** it doesn't glide: it's at once as wide as it's to be (where gliding would stutter, as on a phone) */
  instant?: boolean
  className?: string
  /** given the width there is */
  children: (width: number) => ReactNode
}

/** A panel beside the main part, its inner edge dragged to resize it (double click: as it was) */
export function SidePanel({ id, side, title, glide, heading = title, head = heading, width: { initial, min, max }, open = true, full, text, actions, over, raised, fluid, instant, className, children }: Props) {
  const key = `${appName()}:side:${id}` // (its width kept in the app's own place: see lib/app.ts)
  const clamp = (w: number) => Math.round(Math.max(min, Math.min(max, w)))
  // (only what was set by hand: null is as it is by itself)
  const [chosen, set] = useState<{ width: number | null }>(() => {
    try {
      return { width: Number(JSON.parse(localStorage.getItem(key) ?? '{}').width) || null }
    } catch {
      return { width: null }
    }
  })
  const own = clamp(chosen.width ?? initial), width = full ?? own
  const [resizing, setResizing] = useState(false)
  const [moving, setMoving] = useState(false) // folding, unfolding or going back: it glides; else it's at once as wide as it's to be
  const [held, setHeld] = useState<number | null>(null) // as wide as it was, until the one it goes along with starts (see useFold)
  const [outward, setOutward] = useState(false) // going to or from all the room there is: what's in it is at its outer edge meanwhile, where it ends up, not left behind with nothing beside it
  const last = useRef({ open, width, full: full !== undefined })
  if (last.current.open !== open || last.current.width !== width) {
    const changed = last.current.open !== open || last.current.full !== (full !== undefined)
    if (open && last.current.open && last.current.full !== (full !== undefined) && !outward) setOutward(true)
    // (another panel folding gives it more room or less: along with that)
    const along = !changed && open && isFolding(), glides = changed || along
    if (along && !moving) setHeld(last.current.width)
    last.current = { open, width, full: full !== undefined }
    if (glides && !moving) setMoving(true)
  }
  useLayoutEffect(() => {
    if (held === null) return
    const frame = requestAnimationFrame(() => setHeld(null))
    return () => cancelAnimationFrame(frame)
  }, [held])
  const panel = useRef<HTMLElement>(null)
  useFolding(panel, moving && !resizing ? (open ? width : 0) : null)
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(chosen))
    } catch { /* not allowed: it isn't kept */ }
  }, [key, chosen])

  const resize = (to: number) => set((now) => (now.width === clamp(to) ? now : { width: clamp(to) }))
  const inside = full ?? width - 1
  const away = side === 'right' ? -1 : 1

  return (
    <>
    <motion.aside
      ref={panel} aria-label={title} initial={false} animate={{ width: held ?? (open ? width : 0) }} transition={moving && !resizing && !instant ? (glide ?? transitions.panel) : { duration: 0 }}
      onAnimationComplete={() => { if (held === null) { setMoving(false); setOutward(false) } }}
      className={cn('relative flex shrink-0 flex-col', !open && !moving && 'overflow-hidden', (open || moving) && full === undefined && (side === 'right' ? 'border-l' : 'border-r'), className)}
    >
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="content" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: transitions.fast }}
            className="min-h-0 flex-1 overflow-hidden bg-inherit *:bg-inherit"
          >
            {/* (at its full width while the panel folds, rather than squeezed) */}
            <div className="flex h-full flex-col" style={{ width: fluid && open ? '100%' : inside, ...(outward && side === 'right' && { marginLeft: 'auto' }) }}>
              {/* (over what's scrolled under it) */}
              <div data-head className={cn('relative z-10 flex h-12 shrink-0 items-center gap-2 bg-inherit px-1.5', raised && 'shadow-[0_5px_10px_-5px_rgb(0_0_0/.22)]')}>
                <h2 title={heading} className={cn('text-muted-foreground flex-1 truncate px-1.5 text-xs font-medium transition-opacity duration-200', outward && 'opacity-0 duration-0')}>{head}</h2>
                {actions?.(inside)}
              </div>
              {children(inside)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {open && full === undefined && (
        <div
          role="separator" aria-orientation="vertical" aria-label={`${title}: ${text.resize}`} title={text.resize} tabIndex={0}
          aria-valuenow={width} aria-valuemin={min} aria-valuemax={max}
          className={cn(
            'hover:bg-primary/40 focus-visible:bg-primary/60 absolute inset-y-0 z-20 w-1.5 cursor-col-resize touch-none transition-colors duration-200 outline-none',
            side === 'right' ? '-left-[3px]' : '-right-[3px]', resizing && 'bg-primary/60',
          )}
          onDoubleClick={() => {
            setMoving(true)
            set({ width: null })
          }}
          onKeyDown={(e) => {
            const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
            if (!way) return
            e.preventDefault()
            resize(own + way * away * 20)
          }}
          onPointerDown={(e) => {
            e.preventDefault()
            const from = e.clientX
            stop.current = press(e, {
              slack: 1,
              start: () => {
                setResizing(true)
                dragStarts(id)
              },
              move: ({ x }) => resize(own + (x - from) * away),
              end: () => {
                setResizing(false)
                requestAnimationFrame(() => { if (panel.current) dragEnds(panel.current) })
              },
            })
          }}
        />
      )}
    </motion.aside>
    {over?.(own, moving && !resizing)}
    </>
  )
}
