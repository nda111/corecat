// Escape with something on its way out: a menu or a question just answered, still fading, is the top one for Radix till it's gone from the
// page, and took the key for nothing. One rule for all of them while the drive is in the page: what's fading is done with at once, and the
// key given to what's under it.
import { useEffect } from 'react'

const FADING = ['dialog', 'alertdialog', 'menu', 'listbox'].map((role) => `[role=${role}][data-state=closed]`).join()
const ours = new WeakSet<Event>()
let uses = 0

function pressed(e: KeyboardEvent) {
  if (e.key !== 'Escape' || ours.has(e) || e.isComposing) return
  const fading = [...document.querySelectorAll<HTMLElement>(FADING)]
  if (!fading.length) return
  e.preventDefault()
  e.stopImmediatePropagation()
  for (const el of fading) for (const a of el.getAnimations()) a.finish()
  // (gone from the page as its animation is told to have ended: the next frame or the one after)
  const go = (left: number) => {
    if (left && document.querySelector(FADING)) return void setTimeout(() => go(left - 1), 16)
    const again = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
    ours.add(again);
    (document.activeElement ?? document.body).dispatchEvent(again)
  }
  setTimeout(() => go(8), 16)
}

export function useEscape() {
  useEffect(() => {
    if (!uses++) window.addEventListener('keydown', pressed, true)
    return () => { if (!--uses) window.removeEventListener('keydown', pressed, true) }
  }, [])
}
