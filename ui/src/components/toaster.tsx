import { useEffect, useRef } from 'react'
import { Toaster as Sonner, toast } from 'sonner'
import { Spinner } from './spinner'

type Id = string | number

/** Short messages at the bottom: put one in the app, then call toast() from 'sonner' anywhere.
 *  As tabcat 1.x's: up to three in a column, the newest at the bottom rising in under the others, which move up; past three the
 *  oldest goes up and out. Each goes after 6s; clicked anywhere but its button, it goes at once (it shrinks away). Look in
 *  styles.css, "Short messages". */
export function Toaster() {
  const box = useRef<HTMLDivElement>(null)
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
    })
    watch.observe(el, { childList: true, subtree: true })
    const click = (e: MouseEvent) => {
      const at = e.target as Element
      const li = at.closest?.('[data-sonner-toast]')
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
        position="bottom-center" offset={{ bottom: 52 }} mobileOffset={{ bottom: 52 }} // (clear of the line at the bottom of the window)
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
