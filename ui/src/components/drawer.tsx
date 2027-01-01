// The side panel on a small screen: it lies over the page from the left when asked for, and a finger moves it as it goes (not a
// gesture told once it's done): pulled out rightward across what's under it, it follows the finger; pushed back the same way (not from
// the screen's very edge, where the system's Back is swiped in; and a touch the system takes over puts it back as it was); let go, it goes on the rest of the way it was going, or back. The system's Back closes it (../lib/back), and
// Escape. It's there all along, out of sight: opened, it only slides in (nothing in it is made then, which would hold the slide up
// on a phone). (bibcat's Drawer, made one; its head is the app's.)
//
//   <Drawer open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)} label="Menu">{(width) => <Sidebar />}</Drawer>
import { cn } from 'cn'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useBack } from '../lib/back'
import { atEdge, still } from '../lib/press'

/** How wide it is: most of a phone's width, with some of what's under it still seen */
const widthNow = (most: number) => Math.round(Math.min(most, window.innerWidth - 48))

export function Drawer({ open, onOpen, onClose, label, most = 320, back = true, className, children }: {
  open: boolean
  /** pulled out by a finger (none: only opened by the app, a button say) */
  onOpen?: () => void
  onClose: () => void
  /** what it is, for screen readers ("Menu") */
  label: string
  /** its widest, px */
  most?: number
  /** the system's Back closes it (and dialogs and menus over the page), before it leaves the app */
  back?: boolean
  className?: string
  children: (width: number) => ReactNode
}) {
  const [width, setWidth] = useState(() => widthNow(most)), box = useRef<HTMLDivElement>(null), before = useRef<Element | null>(null)
  useEffect(() => {
    const resized = () => setWidth(widthNow(most))
    window.addEventListener('resize', resized)
    return () => window.removeEventListener('resize', resized)
  }, [most])
  const shade = useRef<HTMLDivElement>(null)
  useFollow(open, width, onOpen, onClose, box, shade)
  useBack(!!back, !!back && open, onClose)
  // Opened, what's in it has the focus (and Escape closes it); closed, it's back where it was
  useEffect(() => {
    if (!open) return void (before.current instanceof HTMLElement && before.current.focus({ preventScroll: true }))
    before.current = document.activeElement
    box.current?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role=dialog][data-state=open], [role=menu]')) return
      e.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [open])
  return (
    <>
      <div ref={shade} aria-hidden data-drawer-shade={open || undefined} onClick={onClose} className={cn('still-able fixed inset-0 z-50 bg-black/40 transition-opacity duration-250', open ? 'opacity-100' : 'pointer-events-none opacity-0')} />
      <div
        ref={box} role="dialog" aria-modal aria-label={label} tabIndex={-1} inert={!open} data-drawer={open ? '' : undefined} style={{ width, transform: open ? 'none' : 'translateX(-105%)' }}
        className={cn('still-able bg-muted ease-out-soft fixed inset-y-0 left-0 z-50 flex flex-col shadow-xl outline-none transition-transform duration-250 will-change-transform', className)}
      >
        {children(width)}
      </div>
    </>
  )
}

/** Following a finger: where it's held, it's put there itself, on the page (nothing in it is drawn again as it moves, which would
 * shake what's in it); let go, it's left to its usual style again, which slides it on from there */
export function useFollow(open: boolean, width: number, onOpen: (() => void) | undefined, onClose: () => void, box: React.RefObject<HTMLDivElement | null>, shade: React.RefObject<HTMLDivElement | null>) {
  const latest = useRef({ open, width, onOpen, onClose })
  useEffect(() => { latest.current = { open, width, onOpen, onClose } })
  useEffect(() => {
    let start: { x: number; y: number; from: number } | null = null, following = false, last = { x: 0, t: 0 }, speed = 0, at = 0
    // (a menu open: one only closed, its content not yet gone, doesn't count. The command window open over the page (modal, or a phone's
    // sheet, pinned or not): never pulled out under it, and Android's Back swiped in from the edge only closes it: the user's, 1.13.0)
    const blocked = () => !!document.querySelector('[role=dialog][data-state=open]:not([data-drawer]), [role=menu][data-state=open], [data-command-box]:not([data-pinned]), [data-command-box][data-command-sheet]')
    const put = (px: number | null) => {
      const panel = box.current, under = shade.current
      if (!panel || !under) return
      if (px === null) { panel.style.removeProperty('transition'); panel.style.removeProperty('transform'); under.style.removeProperty('transition'); under.style.removeProperty('opacity'); return }
      panel.style.transition = 'none'; panel.style.transform = `translateX(${px - latest.current.width}px)`
      under.style.transition = 'none'; under.style.opacity = String(px / latest.current.width)
    }
    const down = (e: TouchEvent) => {
      const { open, onOpen } = latest.current
      following = false
      start = e.touches.length === 1 && !atEdge(e.touches[0]!.clientX) && !blocked() && (open || onOpen) && !still(e.target) && !(e.target as Element).closest?.('[data-search=open], input, textarea')
        ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, from: open ? latest.current.width : 0 } : null
      last = { x: e.touches[0]?.clientX ?? 0, t: performance.now() }; speed = 0
    }
    const moved = (e: TouchEvent) => {
      if (!start) return
      if (e.touches.length !== 1) { start = null; if (following) { following = false; put(null) } return }
      const x = e.touches[0]!.clientX, dx = x - start.x, dy = Math.abs(e.touches[0]!.clientY - start.y), now = performance.now()
      if (!following) {
        if (dy > 10 && dy > Math.abs(dx)) return void (start = null) // (a scroll)
        // (out, rightward, when it's in; back, leftward, when it's out)
        if (Math.abs(dx) < 10 || (start.from ? dx > 0 : dx < 0) || Math.abs(dx) < dy * 1.5) return
        following = true; start.x = x
      }
      if (e.cancelable) e.preventDefault()
      speed = (x - last.x) / Math.max(1, now - last.t); last = { x, t: now }
      at = Math.max(0, Math.min(latest.current.width, start.from + (x - start.x)))
      put(at)
    }
    const up = (e: TouchEvent) => {
      if (!start || !following) return void (start = null)
      const { width, open, onOpen, onClose } = latest.current, out = e.type === 'touchcancel' ? open : speed > 0.35 ? true : speed < -0.35 ? false : at > width / 2
      start = null; following = false
      // (let go: from where it is, it slides on with its usual ease to where it's going: its transition back first, then the place)
      const panel = box.current, under = shade.current
      if (panel && under) {
        panel.style.removeProperty('transition'); under.style.removeProperty('transition')
        void panel.offsetWidth // (where it is now, taken as where it slides from)
        panel.style.transform = out ? 'none' : 'translateX(-105%)'; under.style.opacity = out ? '1' : '0'
        setTimeout(() => { if (!following) under.style.removeProperty('opacity') }, 400)
      }
      if (out && !open) onOpen?.()
      if (!out && open) onClose()
    }
    window.addEventListener('touchstart', down, { passive: true, capture: true })
    window.addEventListener('touchmove', moved, { passive: false, capture: true })
    window.addEventListener('touchend', up, { passive: true, capture: true })
    window.addEventListener('touchcancel', up, { passive: true, capture: true })
    return () => {
      window.removeEventListener('touchstart', down, { capture: true })
      window.removeEventListener('touchmove', moved, { capture: true })
      window.removeEventListener('touchend', up, { capture: true })
      window.removeEventListener('touchcancel', up, { capture: true })
    }
  }, [])
}
