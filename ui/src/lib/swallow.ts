// A menu closed by a press outside it: that press is only for closing it. The click it makes isn't the page's: nothing under the
// pointer is clicked by it. Only that click: its release still is (a drag started with that press ends as it should), and the next
// press is the page's again.
export function swallowNextClick() {
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation() }
  const forget = () => window.removeEventListener('click', stop, { capture: true })
  window.addEventListener('click', stop, { capture: true, once: true })
  // (another press first (the closing one made no click: a right button, a finger that moved): the click that comes is that one's)
  window.addEventListener('pointerdown', forget, { capture: true, once: true })
  setTimeout(forget, 600)
}
