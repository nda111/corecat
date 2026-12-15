import { useEffect, useRef } from 'react'

// On a touch screen of any width (a phone, a tablet, an unfolded Fold), the system's Back closes what's over the page (a dialog or a menu, the drawer, a tool in hand) before
// it leaves the app. While any of those is there, the page keeps steps of its own in the browser's history, one for each and one to
// spare; Back takes one, and what's on top is closed. Nothing left open, the steps go. (bibcat's, made one.)
//
// The steps are put there as things are opened, never after a Back: Chrome's own Back skips a step added with no press in the page
// since the last Back, so one step put back after each Back (as before 1.6.0) let the second Back leave the page with something still
// open. For the same reason what a long press opens has its step as the finger lifts (only that counts as a press). Playwright's
// go_back and evaluate hide this (go_back skips nothing, evaluate counts as a press): ui/test/back.py goes through the browser's own.
//
//   useBack(narrow, drawerOpen, () => setDrawer(false)) // (narrow or not, on a touch screen)
//
// The order, in every app: a menu or a dialog open first (as Escape would); then what the page holds, the latest first (a preview, a
// tool, a search, what's picked in a list (useList holds that itself on a touch screen), the drawer, a folder gone into); only with
// nothing left does Back leave the page. An app holds each of its things with a useBack of its own, never several in one: then the
// order is the order they were opened in.
//
// Every useBack in the page is one: the drawer's own (<Drawer back>) and an app's, side by side, share the one step and the one
// listener. (Each kept its own before 1.6.0: the drawer, closed, took the step the app had put there for its own panel, and the
// page was left on the next Back.)
const OVER = '[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open], [role=listbox][data-state=open]'
const MINE = 'corecat-over'

type Holder = { held: number; close: () => void; since: number }
const holders = new Set<Holder>()
let ignore = 0 // (our own Back: its popstate isn't the user's)
let order = 0
let last = 0 // (how many of our steps there were, before the latest popstate)
let pressed: boolean | null = null // (a press since the user's last Back; null: no Back yet, the browser knows)
let stop: (() => void) | null = null

const over = () => document.querySelectorAll(OVER).length
const heldOnes = () => [...holders].filter((h) => h.held > 0)
const open = () => heldOnes().reduce((n, h) => n + h.held, 0) + over()
// (our steps under the page as it is: each says how many)
const steps = () => Number((history.state as Record<string, unknown> | null)?.[MINE] ?? 0)
const mayAdd = () => pressed ?? navigator.userActivation?.hasBeenActive ?? true
function sync() {
  if (ignore) return // (steps back of ours are on their way: the history isn't as it'll be yet)
  const n = open(), have = steps()
  if (n && have < n + 1 && mayAdd()) {
    for (let i = have + 1; i <= n + 1; i++) history.pushState({ ...(history.state ?? {}), [MINE]: i }, '')
  } else if (!n && have) {
    ignore++
    history.go(-have)
  }
  last = ignore ? 0 : steps()
}
const check = () => requestAnimationFrame(sync)
function popped() {
  if (ignore) {
    ignore--
    return void check() // (something opened meanwhile)
  }
  const forward = steps() > last
  last = steps()
  pressed = false
  if (!open()) return void check() // (leaving, as the browser does; or on a step of ours with nothing open any more: it goes)
  if (forward) return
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
// (what the browser counts as a press: a finger lifted, the mouse down, a key other than Escape)
function press(e: Event) {
  if (!e.isTrusted || (e as KeyboardEvent).key === 'Escape') return
  pressed = true
  check()
}
function listen() {
  const gone = new AbortController(), { signal } = gone
  const watched = new MutationObserver(check)
  watched.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] })
  window.addEventListener('popstate', popped, { signal })
  for (const type of ['touchend', 'mousedown', 'keydown']) window.addEventListener(type, press, { capture: true, passive: true, signal })
  return () => { watched.disconnect(); gone.abort() }
}

function hold(h: Holder, held: number) {
  if (held > h.held) h.since = ++order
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

/** A touch screen, whatever its width: the system's Back is there (a swipe or a button) */
export const touchScreen = () => matchMedia('(pointer: coarse)').matches

/** `on`: whether this is wanted without a touch screen too (a narrow window, say): on one it always is, whatever is given; `held`: something of the page's own is over it (the drawer, a tool), or how many Backs it takes
 *  where each goes one back (folders gone into: how deep), as each needs a step of its own; `close`: closes that, or goes one back */
export function useBack(on: boolean, held: boolean | number, close: () => void) {
  const wanted = on || touchScreen()
  const me = useRef<Holder>({ held: 0, close, since: 0 })
  useEffect(() => { me.current.close = close })
  useEffect(() => {
    if (wanted) return join(me.current)
  }, [wanted])
  useEffect(() => hold(me.current, Number(held)), [held])
}
