// A box drawn by the mouse on empty space, to pick what it covers: drawn from the press, told as it changes (`box`: the rectangle on the
// screen), the click it'd make afterwards eaten if it was drawn. Not with a finger (that scrolls). (tabcat 2.0's box selection, made one;
// what's picked, and how (added, toggled), is the app's.)
//
//   onPointerDown={(e) => { if (onEmpty(e)) marquee(e, { box: (r, ev) => pick(cardsMeeting(r)), done: (drawn) => drawn || clear() }) }}
export type Box = { left: number; top: number; right: number; bottom: number }
/** Does `a` (an element's rectangle) meet `r`? */
export const meets = (a: DOMRect | Box, r: Box) => a.left < r.right && a.right > r.left && a.top < r.bottom && a.bottom > r.top

export function marquee(e: { button: number; pointerType: string; clientX: number; clientY: number; preventDefault(): void }, { box: told, done, slack = 4, className }: {
  /** the box as it is now, at each move once drawn; `ev`: the move (keys held) */
  box: (r: Box, ev: PointerEvent, el: HTMLElement) => void
  /** let go: whether a box was drawn (not: it was a click) */
  done?: (drawn: boolean) => void
  slack?: number
  className?: string
}): boolean {
  if (e.button !== 0 || e.pointerType === 'touch') return false
  e.preventDefault()
  const x0 = e.clientX, y0 = e.clientY
  const el = Object.assign(document.createElement('div'), { className: `corecat-marquee${className ? ` ${className}` : ''}` })
  let drawn = false
  const move = (ev: PointerEvent) => {
    if (!drawn && Math.hypot(ev.clientX - x0, ev.clientY - y0) < slack) return
    if (!drawn) {
      drawn = true
      document.body.append(el)
      // (in the top layer, over everything: a list in a dialog draws its box over the dialog, not under it)
      if ('showPopover' in el) { el.popover = 'manual'; el.showPopover() }
    }
    const r = { left: Math.min(x0, ev.clientX), top: Math.min(y0, ev.clientY), right: Math.max(x0, ev.clientX), bottom: Math.max(y0, ev.clientY) }
    Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` })
    told(r, ev, el)
  }
  const up = () => {
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', up)
    removeEventListener('pointercancel', up)
    el.remove()
    if (drawn) addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault() }, { capture: true, once: true })
    done?.(drawn)
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', up)
  addEventListener('pointercancel', up)
  return true
}
