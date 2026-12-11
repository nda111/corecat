// A menu closed by a press outside it: that press is only for closing it. The click that follows (and its release) aren't the
// page's: nothing under the pointer is pressed by it.
export function swallowNextClick() {
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation() }
  for (const type of ['click', 'pointerup', 'mouseup'] as const) window.addEventListener(type, stop, { capture: true, once: true })
  setTimeout(() => { for (const type of ['click', 'pointerup', 'mouseup'] as const) window.removeEventListener(type, stop, { capture: true }) }, 600)
}
