import { useEffect, useRef } from 'react'

// On a phone or a tablet, the system's Back closes what's over the page (a dialog or a menu, the drawer, a tool in hand) before
// it leaves the app. While any of those is there, one step of the browser's history is this page's own; Back takes it, and the
// one on top is closed (and if there's still one, the step is there again). Closed otherwise, the step goes. (bibcat's, made one.)
//
//   useBack(narrow, drawerOpen, () => setDrawer(false))
//
// The order, in every app: a menu or a dialog open first (as Escape would); then what the page holds, the latest first (a preview, a
// tool, a search, what's picked in a list (useList holds that itself on a touch screen), the drawer, a folder gone into); only with
// nothing left does Back leave the page. An app holds each of its things with a useBack of its own, never several in one: then the
// order is the order they were opened in.
//
// Every useBack in the page is one: the drawer's own (<Drawer back>) and an app's, side by side, share the one step and the one
// listener. (Each kept its own before 1.6.0: the drawer, closed, took the step the app had put there for its own panel, and the
// page was left on the next Back.)
const OVER = '[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open]'
const MINE = 'corecat-over'

type Holder = { held: boolean; close: () => void; since: number }
const holders = new Set<Holder>()
let ignore = 0 // (our own Back: its popstate isn't the user's)
let order = 0
let stop: (() => void) | null = null

const over = () => !!document.querySelector(OVER)
const heldOnes = () => [...holders].filter((h) => h.held)
const open = () => heldOnes().length > 0 || over()
const ours = () => (history.state as Record<string, unknown> | null)?.[MINE] === true
function sync() {
  if (ignore) return // (a step back of ours is on its way: the history isn't as it'll be yet)
  if (open() && !ours()) history.pushState({ ...(history.state ?? {}), [MINE]: true }, '')
  else if (!open() && ours()) {
    ignore++
    history.back()
  }
}
const check = () => requestAnimationFrame(sync)
function popped() {
  if (ignore) return void ignore--
  if (!open()) return // (leaving: as the browser does)
  if (over()) {
    // (as Escape would: the dialog or the menu on top)
    const target = document.activeElement ?? document.body
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
  } else {
    // (what's the page's own: the one held latest first, a panel over the drawer, say)
    heldOnes().sort((a, b) => b.since - a.since)[0]?.close()
  }
  setTimeout(sync, 350) // (once it's gone, or not)
}
function listen() {
  const watched = new MutationObserver(check)
  watched.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] })
  window.addEventListener('popstate', popped)
  return () => { watched.disconnect(); window.removeEventListener('popstate', popped) }
}

function hold(h: Holder, held: boolean) {
  if (held && !h.held) h.since = ++order
  h.held = held
  if (holders.has(h)) check()
}
function join(h: Holder) {
  holders.add(h)
  stop ??= listen()
  check()
  return () => {
    holders.delete(h)
    if (!holders.size) { stop?.(); stop = null }
    check()
  }
}

/** `on`: whether this is wanted here; `held`: something of the page's own is over it (the drawer, a tool); `close`: closes that */
export function useBack(on: boolean, held: boolean, close: () => void) {
  const me = useRef<Holder>({ held: false, close, since: 0 })
  useEffect(() => { me.current.close = close })
  useEffect(() => {
    if (on) return join(me.current)
  }, [on])
  useEffect(() => hold(me.current, held), [held])
}
