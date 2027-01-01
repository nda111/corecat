// How a button that opens a menu is pressed. Radix's opens it as the pointer goes down, whatever the pointer: right for a mouse (as
// before here), not for a finger, which may be starting to scroll. A finger's (or a pen's) opens it as it's let go of, as any other
// button's: by the click a short touch that stays where it was makes. Held longer, or moved, it opens nothing. The keys: as Radix has them.
//
//   const press = useMenuPress((open) => …)
//   <DropdownMenu.Root {...press.root}><DropdownMenu.Trigger asChild {...press.trigger}>{button}</DropdownMenu.Trigger> …
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'

const SHORT = 400, STILL = 10 // (ms, as lib/press's hold; px, about what a browser lets a tap move)

/** Whether the focus is somewhere of its own: not nowhere, nor in a menu on its way out, nor on the button */
const elsewhere = (button: Element | null) => {
  const at = document.activeElement
  return !!at && at !== document.body && at !== button && !at.closest('[role=menu]:not([data-state=open])')
}

/** `told`: as it opens and closes, and whether a finger (or a pen) pressed last.
 *  `focus`: the focus given back to the button as the menu shuts, at once (Radix does it once the menu has faded out, wherever the person is
 *  typing by then). `menu`: the menu's element; `back`: whether it's to be given back this time. `press.closed` is then the menu's
 *  onCloseAutoFocus */
export function useMenuPress(told?: (open: boolean, finger: boolean) => void, focus?: { menu: () => HTMLElement | null; back: () => boolean }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null), was = useRef(false)
  // (after it's drawn shut: till then the menu holds on to the focus)
  useEffect(() => {
    const shut = was.current && !open
    was.current = open
    if (!focus) return
    const menu = focus.menu()
    if (shut && focus.back() && (menu?.contains(document.activeElement) || !elsewhere(button.current))) button.current?.focus({ preventScroll: true })
    // (opened again as it was fading out: the same element, which Radix gives the focus only as it's first there)
    if (open && menu && !document.activeElement?.closest('[role=menu]')) menu.focus({ preventScroll: true })
  }, [open])
  const finger = useRef(false), touch = useRef<{ x: number; y: number; at: number } | null>(null)
  const onOpenChange = (to: boolean) => { setOpen(to); told?.(to, finger.current) }
  const far = (e: MouseEvent) => !!touch.current && Math.hypot(e.clientX - touch.current.x, e.clientY - touch.current.y) > STILL
  return {
    root: { open, onOpenChange },
    closed: (e: Event) => { if (focus && (!focus.back() || elsewhere(button.current))) e.preventDefault() },
    trigger: {
      ref: button,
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
