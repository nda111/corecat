// A thin scroll bar of our own for a list that hides the browser's (scrollbar-width: none): shown while it's scrolled or the pointer is
// over it, and it can be held and moved. For pages without React (an extension's settings, say); with React, scroll-feel.ts draws one.
// `box`: positioned (relative), holding the list and nothing else that scrolls; its look is .corecat-thumb in styles.css.
export function thumb(box: HTMLElement, list: HTMLElement): () => void {
  const bar = document.createElement('div')
  bar.className = 'corecat-thumb'
  bar.hidden = true
  bar.append(document.createElement('div'))
  box.append(bar)
  let hide = 0
  const place = (show = false) => {
    const { clientHeight: seen, scrollHeight: all, scrollTop: at } = list
    bar.hidden = all <= seen + 1
    if (bar.hidden) return
    const tall = Math.max(24, (seen / all) * seen)
    bar.style.height = `${tall}px`
    bar.style.transform = `translateY(${list.offsetTop + (at / (all - seen)) * (seen - tall)}px)`
    if (!show) return
    bar.dataset.shown = 'true'
    clearTimeout(hide)
    hide = window.setTimeout(() => { if (!bar.dataset.held && !box.matches(':hover')) delete bar.dataset.shown }, 900)
  }
  const scrolled = () => place(true), over = () => place(true)
  const down = (e: PointerEvent) => {
    e.preventDefault()
    bar.setPointerCapture(e.pointerId)
    bar.dataset.held = 'true'
    const from = e.clientY, top = list.scrollTop, per = (list.scrollHeight - list.clientHeight) / (list.clientHeight - bar.offsetHeight)
    const move = (m: PointerEvent) => { list.scrollTop = top + (m.clientY - from) * per }
    bar.addEventListener('pointermove', move)
    bar.addEventListener('pointerup', () => { bar.removeEventListener('pointermove', move); delete bar.dataset.held; place(true) }, { once: true })
  }
  list.addEventListener('scroll', scrolled, { passive: true })
  box.addEventListener('pointerenter', over)
  box.addEventListener('pointerleave', over)
  bar.addEventListener('pointerdown', down)
  const sized = new ResizeObserver(() => place())
  sized.observe(list)
  place()
  return () => {
    sized.disconnect()
    list.removeEventListener('scroll', scrolled)
    box.removeEventListener('pointerenter', over)
    box.removeEventListener('pointerleave', over)
    bar.remove()
  }
}
