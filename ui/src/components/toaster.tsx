import { useEffect, useRef, useState } from 'react'
import { Toaster as Sonner, toast } from 'sonner'
import { Spinner } from './spinner'

type Id = string | number
const BOTTOM = 52

/** Short messages at the bottom: put one in the app, then call toast() from 'sonner' anywhere.
 *  As tabcat 1.x's: up to three in a column, the newest at the bottom rising in under the others, which move up; past three the
 *  oldest goes up and out. Each goes after 6s; clicked anywhere but its button, it goes at once (it shrinks away). Look in
 *  styles.css, "Short messages".
 *  Kept clear of what the app has at the bottom (1.12.0): an element marked data-corecat-toasts-above (a chat's field and its
 *  bar, say) has the toasts above it, 8px over its top, as it grows and goes; `bottom` px from the window's foot otherwise (52). */
export function Toaster({ bottom: least = BOTTOM }: { bottom?: number } = {}) {
  const box = useRef<HTMLDivElement>(null)
  const [bottom, setBottom] = useState(least)
  useEffect(() => {
    let frame = 0
    const seen = new ResizeObserver(() => at())
    const watched = new Set<Element>()
    function at() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        let b = least
        for (const el of document.querySelectorAll('[data-corecat-toasts-above]')) {
          if (!watched.has(el)) { watched.add(el); seen.observe(el) }
          const r = el.getBoundingClientRect()
          if (r.height > 0 && r.top < window.innerHeight && r.bottom > window.innerHeight / 2) b = Math.max(b, Math.round(window.innerHeight - r.top + 8))
        }
        setBottom((was) => (was === b ? was : b))
      })
    }
    const marks = new MutationObserver(at)
    marks.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-corecat-toasts-above'] })
    window.addEventListener('resize', at)
    at()
    return () => { cancelAnimationFrame(frame); seen.disconnect(); marks.disconnect(); window.removeEventListener('resize', at) }
  }, [least])
  useEffect(() => {
    const el = box.current
    if (!el) return
    // (sonner doesn't put a toast's id in the page: each one is told it as it comes, the newest toast drawn the newest id made)
    const ids = new WeakMap<Element, Id>()
    const seen = new Set<Id>()
    const name = (added: HTMLElement[]) => {
      const fresh = toast.getHistory().map((t) => t.id).filter((id) => !seen.has(id))
      fresh.forEach((id) => seen.add(id))
      const newestFirst = added.sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index))
      newestFirst.forEach((li, i) => { const id = fresh[fresh.length - 1 - i]; if (id != null) ids.set(li, id) })
    }
    const watch = new MutationObserver((changes) => {
      const added = changes.flatMap((c) => [...c.addedNodes]).filter((n): n is HTMLElement => n instanceof HTMLElement && n.matches('[data-sonner-toast]') && !ids.has(n))
      if (added.length) name(added)
      // (on a computer (a fine pointer) a press anywhere on one closes it, the user's (1.13.0): said to screen readers too)
      if (matchMedia('(pointer: fine)').matches)
        for (const li of added) li.setAttribute('aria-description', document.documentElement.lang.toLowerCase().startsWith('ko') ? '누르면 닫혀요' : 'Click to dismiss')
    })
    watch.observe(el, { childList: true, subtree: true })
    const click = (e: MouseEvent) => {
      const at = e.target as Element
      const li = at.closest?.('[data-sonner-toast]')
      // (a phone's or a tablet's: swiped away, as before; a button or link in it does its own)
      if (!matchMedia('(pointer: fine)').matches) return
      if (!li || at.closest('button, a') || li.getAttribute('data-removed') === 'true') return
      const id = ids.get(li)
      if (id == null) return
      li.setAttribute('data-clicked', '')
      toast.dismiss(id)
    }
    el.addEventListener('click', click)
    return () => { watch.disconnect(); el.removeEventListener('click', click) }
  }, [])
  return (
    <div id="corecat-toasts" ref={box} style={{ display: 'contents' }}>
      <Sonner
        icons={{ loading: <Spinner className="size-4.5" /> }}
        position="bottom-center" offset={{ bottom }} mobileOffset={{ bottom }} // (clear of the line at the bottom of the window, and of the app's own there)
        expand visibleToasts={3} gap={6} duration={6000}
        style={{
          '--normal-bg': 'var(--popover)', '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--width': 'min(560px, calc(100vw - 32px))', // (the widest one may be; each is as wide as its words)
          fontFamily: 'inherit', // (sonner names the system's fonts: the app's own, Archivo and Pretendard, instead)
          pointerEvents: 'none', // (only the toasts themselves take the pointer, a dialog open too: see styles.css)
        } as React.CSSProperties}
      />
    </div>
  )
}
