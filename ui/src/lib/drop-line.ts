// The line that shows where what's dragged would go. It doesn't jump from place to place: it fades out at the one and in
// at the next. (Moved directly, not rendered: it's placed at every frame of a drag.)
type Place = { left: number; top: number; width?: number; height?: number }

/** `look`: the line's classes. `show` it at a place (`key` tells one from another) in `parent`; `hide` it when done. */
export function dropLine(look: string) {
  let line: HTMLElement | null = null, at: string | null = null
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  function hide() {
    const old = line
    line = at = null
    if (!old) return
    const gone = () => old.remove()
    old.removeAttribute('data-drop-line')
    old.animate([{ opacity: getComputedStyle(old).opacity }, { opacity: 0 }], { duration: still() ? 0 : 160, easing: 'ease-in', fill: 'forwards' }).finished.then(gone, gone)
  }
  function show(parent: HTMLElement, key: string, place: Place) {
    if (key !== at) {
      hide()
      at = key
      line = Object.assign(document.createElement('div'), { className: `pointer-events-none absolute z-10 ${look}` })
      line.dataset.dropLine = ''
      parent.append(line)
      line.animate([{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: still() ? 0 : 180, easing: 'ease-out' })
    }
    for (const [name, value] of Object.entries(place)) line!.style.setProperty(name, `${value}px`)
  }
  return { show, hide }
}
