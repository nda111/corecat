import { useEffect, useRef } from 'react'

// On a phone or a tablet, the system's Back closes what's over the page (a dialog or a menu, the drawer, a tool in hand) before
// it leaves the app. While any of those is there, one step of the browser's history is this page's own; Back takes it, and the
// one on top is closed (and if there's still one, the step is there again). Closed otherwise, the step goes. (bibcat's, made one.)
//
//   useBack(narrow, drawerOpen, () => setDrawer(false))
const OVER = '[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open]'
const MINE = 'corecat-over'

/** `on`: whether this is wanted here; `held`: something of the page's own is over it (the drawer, a tool); `close`: closes that */
export function useBack(on: boolean, held: boolean, close: () => void) {
  const latest = useRef({ held, close })
  useEffect(() => { latest.current = { held, close } })
  const check = useRef<() => void>(() => {})
  useEffect(() => {
    if (!on) return
    let ignore = 0 // (our own Back: its popstate isn't the user's)
    const over = () => !!document.querySelector(OVER)
    const open = () => latest.current.held || over()
    const ours = () => (history.state as Record<string, unknown> | null)?.[MINE] === true
    const sync = () => {
      if (ignore) return // (a step back of ours is on its way: the history isn't as it'll be yet)
      if (open() && !ours()) history.pushState({ ...(history.state ?? {}), [MINE]: true }, '')
      else if (!open() && ours()) {
        ignore++
        history.back()
      }
    }
    check.current = () => requestAnimationFrame(sync)
    const popped = () => {
      if (ignore) return void ignore--
      if (!open()) return // (leaving: as the browser does)
      if (over()) {
        // (as Escape would: the dialog or the menu on top)
        const target = document.activeElement ?? document.body
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
      } else latest.current.close()
      setTimeout(sync, 350) // (once it's gone, or not)
    }
    const watched = new MutationObserver(() => check.current())
    watched.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] })
    window.addEventListener('popstate', popped)
    return () => {
      watched.disconnect()
      window.removeEventListener('popstate', popped)
      check.current = () => {}
    }
  }, [on])
  useEffect(() => { check.current() }, [held])
}
