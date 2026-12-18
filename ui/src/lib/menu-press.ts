// How a button that opens a menu is pressed. Radix's opens it as the pointer goes down, whatever the pointer: right for a mouse (as
// before here), not for a finger, which may be starting to scroll. A finger's (or a pen's) opens it as it's let go of, as any other
// button's: by the click a short touch that stays where it was makes. Held longer, or moved, it opens nothing. The keys: as Radix has them.
//
//   const press = useMenuPress((open) => …)
//   <DropdownMenu.Root {...press.root}><DropdownMenu.Trigger asChild {...press.trigger}>{button}</DropdownMenu.Trigger> …
import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'

const SHORT = 400, STILL = 10 // (ms, as lib/press's hold; px, about what a browser lets a tap move)

/** `told`: as it opens and closes, and whether a finger (or a pen) pressed last */
export function useMenuPress(told?: (open: boolean, finger: boolean) => void) {
  const [open, setOpen] = useState(false)
  const finger = useRef(false), touch = useRef<{ x: number; y: number; at: number } | null>(null)
  const onOpenChange = (to: boolean) => { setOpen(to); told?.(to, finger.current) }
  const far = (e: MouseEvent) => !!touch.current && Math.hypot(e.clientX - touch.current.x, e.clientY - touch.current.y) > STILL
  return {
    root: { open, onOpenChange },
    trigger: {
      onPointerDown: (e: PointerEvent) => {
        touch.current = null
        finger.current = e.pointerType === 'touch' || e.pointerType === 'pen'
        if (!finger.current || e.defaultPrevented || e.button !== 0) return
        touch.current = { x: e.clientX, y: e.clientY, at: e.timeStamp }
        e.preventDefault() // (Radix's own, which would open it now, is left out by that; the click still comes)
      },
      onPointerMove: (e: PointerEvent) => { if (far(e)) touch.current = null },
      onPointerCancel: () => { touch.current = null },
      onKeyDown: () => { finger.current = false; touch.current = null },
      onClick: (e: MouseEvent) => {
        const short = touch.current && e.timeStamp - touch.current.at <= SHORT && !far(e)
        touch.current = null
        if (short && !e.defaultPrevented) onOpenChange(!open)
      },
    },
  }
}
