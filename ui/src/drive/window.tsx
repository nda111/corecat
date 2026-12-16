// The window on My files, whichever app's page it's in: dbcat's blue, its logo by the title. What an app puts in it besides a DriveView
// (its buttons, a note) has the colours too.
//
//   <Dialog open={open} onOpenChange={…}><DriveWindow><DialogHeader><DriveTitle>Open from dbcat</DriveTitle></DialogHeader> <DriveView … /> …
import { cn } from 'cn'
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import { DialogContent, DialogTitle } from '../components/dialog'
import { DBCAT, Themed } from '../lib/themed'

/** dbcat's drawer with a cat's ears, as in its own page */
export function DbcatLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M4 9.2 L4 4 L8.2 7.2 L15.8 7.2 L20 4 L20 9.2 C21.2 9.9 22 11.2 22 12.7 L22 18 C22 19.7 20.7 21 19 21 L5 21 C3.3 21 2 19.7 2 18 L2 12.7 C2 11.2 2.8 9.9 4 9.2 Z M5.5 13 L5.5 18 L18.5 18 L18.5 13 Z M9.5 14.6 L14.5 14.6 L14.5 16.2 L9.5 16.2 Z" fillRule="evenodd" fill="currentColor" />
    </svg>
  )
}

/** On a touch screen, the room the keyboard leaves: the window stays within what's seen (its list gets smaller, its buttons stay in
 *  sight). Given to it as --seen (px high) and --seen-at (px from the top) */
function useSeen() {
  const at = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const view = window.visualViewport
    if (!view || !matchMedia('(pointer: coarse)').matches) return
    const look = () => {
      const el = at.current?.closest<HTMLElement>('[data-slot=dialog-content]'), up = innerHeight - view.height > 80
      if (!el) return
      el.style.setProperty('--seen', up ? `${view.height}px` : '100dvh')
      el.style.setProperty('--seen-at', up ? `${view.offsetTop}px` : '0px')
    }
    look()
    for (const type of ['resize', 'scroll']) view.addEventListener(type, look)
    return () => { for (const type of ['resize', 'scroll']) view.removeEventListener(type, look) }
  }, [])
  return at
}

export function DriveWindow({ onEscapeKeyDown, className, children, ...props }: ComponentProps<typeof DialogContent>) {
  const seen = useSeen()
  return (
    <Themed value={DBCAT}>
      <DialogContent {...props} className={cn('top-[calc(var(--seen-at,0px)+var(--seen,100dvh)/2)] max-h-[calc(var(--seen,100dvh)-1rem)] pointer-coarse:gap-3 pointer-coarse:p-4', className)} onEscapeKeyDown={(e) => {
        // (an Escape in the search, or in a name being changed, is that box's; with something looked for, that's cleared first)
        const target = e.target as Element | null, view = seen.current?.closest('[role=dialog]')?.querySelector('[data-drive-view]')
        if (target?.closest?.('[data-escapes]')) return e.preventDefault()
        onEscapeKeyDown?.(e)
        if (e.defaultPrevented || !view) return
        if (!view.dispatchEvent(new CustomEvent('corecat-drive-escape', { cancelable: true }))) e.preventDefault()
      }}><span ref={seen} hidden />{children}</DialogContent>
    </Themed>
  )
}

export function DriveTitle({ className, children }: { className?: string; children: ReactNode }) {
  return <DialogTitle className={cn('flex items-center gap-2 pr-6', className)}><DbcatLogo className="text-primary size-5 shrink-0" /><span className="min-w-0 truncate">{children}</span></DialogTitle>
}
