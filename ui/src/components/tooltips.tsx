import { useEffect, useRef } from 'react'

const DELAY = 180 // (ms the pointer rests first; none right after another)

/**
 * The tooltips, tabcat's: put one of these in the app, and every `title` shows in it instead of the browser's own. The
 * first line is the label, further lines are details. Under the element, or over it where there's no room.
 */
export function Tooltips() {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const tip = box.current!
    const listening = new AbortController()
    const on = { signal: listening.signal, passive: true }
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    let over: HTMLElement | null = null
    let timer = 0, goneAt = -Infinity, pressing = false, fingers = false // (a finger was last: what it focuses isn't told of either)

    function hide() {
      clearTimeout(timer)
      // (given back, unless it has a new one by now)
      if (over?.dataset.tip !== undefined) {
        if (!over.title) over.title = over.dataset.tip
        delete over.dataset.tip
      }
      over = null
      if (!tip.matches(':popover-open')) return
      goneAt = performance.now()
      // a copy fades out where it was, so this one is free for the next at once
      const ghost = tip.cloneNode(true) as HTMLElement
      for (const name of ['role', 'data-tooltip']) ghost.removeAttribute(name)
      ghost.ariaHidden = 'true'
      tip.hidePopover()
      tip.after(ghost)
      ghost.showPopover()
      const gone = () => ghost.remove()
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: still.matches ? 0 : 110, easing: 'ease-in', fill: 'forwards' }).finished.then(gone, gone)
    }
    function show(el: HTMLElement) {
      if (!el.isConnected || over !== el || pressing || el.closest('[aria-expanded=true]')) return
      const [head, ...rest] = el.dataset.tip!.split('\n').filter((l) => l.trim())
      const line = (text: string, className: string) => Object.assign(document.createElement('div'), { textContent: text, className })
      tip.replaceChildren(line(head ?? '', 'font-semibold break-words'), ...rest.map((l) => line(l, 'text-muted-foreground mt-0.5 line-clamp-3 break-words')))
      tip.showPopover() // (a popover: over an open dialog too)
      const at = el.getBoundingClientRect(), { offsetWidth: width, offsetHeight: height } = tip
      const top = at.bottom + height + 10 > innerHeight ? at.top - height - 6 : at.bottom + 6
      tip.style.left = `${Math.max(4, Math.min(innerWidth - width - 4, at.left + at.width / 2 - width / 2))}px`
      tip.style.top = `${Math.max(4, Math.min(innerHeight - height - 4, top))}px`
      tip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: still.matches ? 0 : 120, easing: 'ease-out' })
    }
    function point(target: EventTarget | null) {
      const el = target instanceof Element ? target.closest<HTMLElement>('[title], [data-tip]') : null
      if (el === over) return
      hide()
      // (not for what's pressed, or has its menu open: that's what's looked at then)
      if (!el?.title || pressing || el.closest('[aria-expanded=true]')) return
      over = el
      el.dataset.tip = el.title // (put aside, so the browser's own never shows)
      el.removeAttribute('title')
      timer = window.setTimeout(() => show(el), performance.now() - goneAt < 400 ? 0 : DELAY)
    }
    document.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch' && !e.buttons) point(e.target) }, on)
    document.addEventListener('pointerout', (e) => { if (!e.relatedTarget) hide() }, on)
    document.addEventListener('focusin', (e) => { if (!fingers && (e.target as Element).matches(':focus-visible:not(input)')) point(e.target) }, on)
    for (const type of ['focusout', 'pointerdown', 'keydown', 'wheel', 'dragenter']) document.addEventListener(type, hide, { ...on, capture: true })
    document.addEventListener('pointerdown', (e) => { pressing = true; fingers = e.pointerType === 'touch' }, { ...on, capture: true })
    document.addEventListener('keydown', () => { fingers = false }, { ...on, capture: true })
    for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { pressing = false }, { ...on, capture: true })
    return () => {
      hide()
      listening.abort()
    }
  }, [])
  return (
    <div
      ref={box} popover="manual" role="tooltip" data-tooltip
      className="bg-popover text-popover-foreground pointer-events-none fixed inset-auto m-0 max-w-[300px] overflow-visible rounded-[7px] border px-[9px] py-1.5 text-xs leading-[1.35] shadow-[0_4px_14px_rgb(0_0_0/.14)]"
    />
  )
}
