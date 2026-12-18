// A menu closed by a press outside it: that press is only for closing it. The click it makes isn't the page's: nothing under the
// pointer is clicked by it. Only that click: its release still is (a drag started with that press ends as it should), and the next
// press is the page's again.
//
// `menu`: the menu's own element. One already closing (shut by Escape, or a choice, and fading out: data-state="closed") closes
// nothing more: a press then is the page's, as if it were gone.
export function swallowNextClick(menu?: Element | null) {
  if (menu?.getAttribute('data-state') === 'closed') return
  swallow()
}

/** The button that opens a menu (Radix names it on the menu: aria-labelledby; one with an id of its own hasn't that one, and is known by
 *  the menu it says it controls, while that's open) */
const triggerOf = (menu: Element | null | undefined) => {
  const by = menu?.getAttribute('aria-labelledby')
  return (by && document.getElementById(by)) || (menu?.id ? document.querySelector(`[aria-controls="${CSS.escape(menu.id)}"]`) : null)
}
const onTrigger = (menu: Element | null | undefined, e: Event) => {
  const t = triggerOf(menu), target = (e as CustomEvent<{ originalEvent?: Event }>).detail?.originalEvent?.target ?? e.target
  return !!t && target instanceof Node && t.contains(target)
}

/** A menu's onPointerDownOutside: closing it, the press only closes it (swallowNextClick). Not for a menu already closing (fading out),
 *  nor a press on its own button: that one opens or closes it itself (pressed again as it fades out, the menu opens again in the same
 *  element, and taken for a press outside, it was closed at once) */
export const outsideOf = (menu: () => Element | null | undefined) => (e: Event) => {
  const m = menu()
  if (m?.getAttribute('data-state') === 'closed' || onTrigger(m, e)) return void e.preventDefault()
  swallow()
}

/** A menu's onFocusOutside: the focus going to the button that opens it isn't leaving it */
export const focusOutsideOf = (menu: () => Element | null | undefined) => (e: Event) => {
  if (onTrigger(menu(), e)) e.preventDefault()
}

function swallow() {
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation() }
  const forget = () => window.removeEventListener('click', stop, { capture: true })
  window.addEventListener('click', stop, { capture: true, once: true })
  // (another press first (the closing one made no click: a right button, a finger that moved): the click that comes is that one's)
  window.addEventListener('pointerdown', forget, { capture: true, once: true })
  setTimeout(forget, 600)
}
