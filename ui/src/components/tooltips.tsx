import { useEffect, useRef } from 'react'
import { stillNow } from '../motion'

const DELAY = 180 // (ms the pointer rests first; none right after another)

/**
 * The tooltips, tabcat's: put one of these in the app, and every `title` shows in it instead of the browser's own. The
 * first line is the label, further lines are details; a line's part after a tab (\t) beside it, smaller (a username by a name).
 * Under the element, or over it where there's no room. On the element, if wanted:
 *   data-tip-icon="<address>"   a picture before the label (a tab's site icon), on a light chip so dark ones show
 *   data-tip-at="side"          beside it, to the right of its side panel (the closest [data-tip-side], else of itself): a rail's icons
 *   data-tip-at="pointer"       by the pointer, just below it
 *   data-tip-cut                no title of its own: its whole text, only while it's cut short (…)
 *   data-no-tip                 none, and not its parent's either
 */
export function Tooltips() {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const tip = box.current!
    const listening = new AbortController()
    const on = { signal: listening.signal, passive: true }
    const still = { get matches() { return stillNow() } }
    let over: HTMLElement | null = null
    let timer = 0, goneAt = -Infinity, pressing = false, fingers = false // (a finger was last: what it focuses isn't told of either)
    let pointer: [number, number] | null = null
    const cut = (el: HTMLElement) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1

    function hide() {
      clearTimeout(timer)
      // (given back, unless it has a new one by now)
      if (over?.dataset.tip !== undefined) {
        if (!over.title && over.dataset.tipCut === undefined) over.title = over.dataset.tip // (a cut name's borrowed text: not kept)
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
      const el_ = (tag: string, className: string, ...kids: (Node | string)[]) => { const x = document.createElement(tag); x.className = className; x.append(...kids); return x }
      // (a line's part after a tab: beside it, smaller)
      const parts = (text: string) => { const [a, b] = text.split('\t'); return b ? [a ?? '', el_('span', 'corecat-tip-small', b)] : [a ?? ''] }
      const icon = el.dataset.tipIcon ? el_('span', 'corecat-tip-icon', Object.assign(document.createElement('img'), { src: el.dataset.tipIcon, alt: '' })) : null
      tip.replaceChildren(el_('div', 'corecat-tip-head', ...(icon ? [icon] : []), el_('span', '', ...parts(head ?? ''))),
        ...rest.map((l) => el_('div', 'corecat-tip-sub', ...parts(l))))
      if (tip.matches(':popover-open')) tip.hidePopover()
      tip.showPopover() // (a popover: over an open dialog too; shown again, to come out on top of one opened since)
      const at = el.getBoundingClientRect(), { offsetWidth: width, offsetHeight: height } = tip
      let left: number, top: number
      if (el.dataset.tipAt === 'pointer' && pointer) {
        const [px, py] = pointer
        left = px + 12 + width > innerWidth - 4 ? px - 12 - width : px + 12
        top = py + 18
      } else if (el.dataset.tipAt === 'side') {
        left = (el.closest('[data-tip-side]') ?? el).getBoundingClientRect().right + 6
        top = at.top + at.height / 2 - height / 2
      } else {
        left = at.left + at.width / 2 - width / 2
        top = at.bottom + height + 10 > innerHeight ? at.top - height - 6 : at.bottom + 6
      }
      tip.style.left = `${Math.max(4, Math.min(innerWidth - width - 4, left))}px`
      tip.style.top = `${Math.max(4, Math.min(innerHeight - height - 4, top))}px`
      tip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: still.matches ? 0 : 120, easing: 'ease-out' })
    }
    function point(target: EventTarget | null) {
      const el = target instanceof Element ? target.closest<HTMLElement>('[title], [data-tip], [data-tip-cut], [data-no-tip]') : null
      if (el === over) return
      hide()
      // (not for what's pressed, or has its menu open: that's what's looked at then)
      if (!el || el.dataset.noTip !== undefined || pressing || el.closest('[aria-expanded=true]')) return
      const text = el.title || (el.dataset.tipCut !== undefined && cut(el) ? el.textContent?.trim() : '')
      if (!text) return
      over = el
      el.dataset.tip = text // (put aside, so the browser's own never shows)
      el.removeAttribute('title')
      timer = window.setTimeout(() => show(el), performance.now() - goneAt < 400 ? 0 : DELAY)
    }
    // (no button down: not pressing, whatever was heard: a menu opened by a press may take its pointerup from the page)
    document.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch' && !e.buttons) { pressing = false; pointer = [e.clientX, e.clientY]; point(e.target) } }, on)
    document.addEventListener('pointermove', (e) => { pointer = [e.clientX, e.clientY] }, on)
    document.addEventListener('pointerout', (e) => { if (!e.relatedTarget) hide() }, on)
    // (focus coming to what holds the thing the pointer's on (a menu's item, taking it as the pointer goes over): that one stays told of)
    document.addEventListener('focusin', (e) => { if (!fingers && (e.target as Element).matches(':focus-visible:not(input)') && !(over && (e.target as Node).contains(over))) point(e.target) }, on)
    for (const type of ['pointerdown', 'keydown', 'wheel', 'dragenter']) document.addEventListener(type, hide, { ...on, capture: true })
    // (focus leaving what's told of; not focus moving elsewhere under the pointer: a menu's items take it as the pointer goes over them)
    document.addEventListener('focusout', (e) => {
      const to = (e as FocusEvent).relatedTarget
      if (over && e.target instanceof Node && e.target.contains(over) && !(to instanceof Node && to.contains(over))) hide()
    }, { ...on, capture: true })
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
      className="corecat-tip"
    />
  )
}
