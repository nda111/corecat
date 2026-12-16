import { useLayoutEffect, useRef, type RefObject } from 'react'

// On a touch screen of any width (a phone, a tablet, an unfolded Fold), the system's Back closes what's over the page (a dialog or a
// menu, the drawer, a tool in hand, what's picked) before it leaves the app.
//
// By steps of the page's own in the browser's history: Back takes one, and what's on top is closed. Chrome's own Back skips a step added
// with no press in the page since the last Back, and a long press is no press when the phone ends it with touchcancel. So on a touch
// screen they're laid ahead: STOCK of them at any real press, not taken away as things close. With nothing open, Back goes past them
// all and leaves at once. The first page of a tab has nothing to go to: Back goes to the first step, and the next one leaves. Without a
// touch screen (a narrow window) they're there only while something is open.
//
// Back swiped in from the screen's edge: that finger comes down in the page first, and a menu or a dialog closes by a press outside it. The
// Back that follows has done its work then (`came`): nothing more is closed, nor the page left.
//
// Not covered: a page not pressed once yet, whose first touch is a long press the phone ends with touchcancel. CloseWatcher, made for
// Android's Back, isn't used: in Chrome 145 on Android 17 one made after a press was passed by, and one going as the steps came took
// the first Back for nothing (tried on an emulator, 2026-12-15).
//
// Playwright's go_back and evaluate hide all this (go_back skips nothing, evaluate counts as a press): ui/test/back.py goes through the
// browser's own Back.
//
//   useBack(narrow, drawerOpen, () => setDrawer(false)) // (narrow or not, on a touch screen)
//
// The order, in every app: a menu or a dialog open first (as Escape would); then what the page holds, the latest first (a preview, a
// tool, a search, what's picked in a list (useList holds that itself on a touch screen), the drawer, a folder gone into); only with
// nothing left does Back leave the page. An app holds each of its things with a useBack of its own, never several in one: then the
// order is the order they were opened in.
//
// Every useBack in the page is one: the drawer's own (<Drawer back>) and an app's, side by side, share the steps and the one
// listener. (Each kept its own before 1.6.0: the drawer, closed, took the step the app had put there for its own panel, and the
// page was left on the next Back.)
const OVER = '[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open], [role=listbox][data-state=open]'
const MINE = 'corecat-over'
const STOCK = 8
/** How long a going back may take to begin before there's taken to be nowhere to go */
const NOWHERE = 600
/** Back so soon after a finger lifted, with nothing open: what the tap opens may still be on its way (drawn later, an answer awaited).
 *  It's looked again after a moment, before the page is left */
const JUST_LIFTED = 400, LOOK_AGAIN = 250

type Holder = { held: number; close: () => void; since: number; within?: RefObject<Element | null> }
const holders = new Set<Holder>()
let ignore = 0 // (our own Back: its popstate isn't the user's)
let order = 0
let last = 0 // (how many of our steps there were, before the latest popstate)
let pressed: boolean | null = null // (a press since the user's last Back; null: no Back yet, the browser knows)
let came: { open: number; timer: number } | null = null // (a finger down, anywhere, as how wide the edge is differs by phone: how much was open as it came)
let lifted = -Infinity // (when a finger last lifted)
let again = 0
let stop: (() => void) | null = null

const over = () => document.querySelectorAll(OVER).length
const heldOnes = () => [...holders].filter((h) => h.held > 0)
const open = () => heldOnes().reduce((n, h) => n + h.held, 0) + over()
// (our steps under the page as it is: each says how many)
const steps = () => Number((history.state as Record<string, unknown> | null)?.[MINE] ?? 0)
const mayAdd = () => pressed ?? navigator.userActivation?.hasBeenActive ?? true

function sync() {
  const n = open()
  if (ignore) return // (steps back of ours are on their way: the history isn't as it'll be yet)
  const have = steps(), ahead = touchScreen()
  const want = !holders.size ? 0 : ahead ? Math.max(STOCK, n + 1) : n ? n + 1 : 0
  if (have < want && mayAdd()) {
    for (let i = have + 1; i <= want; i++) history.pushState({ ...(history.state ?? {}), [MINE]: i }, '')
  } else if (!n && have && !ahead) {
    ignore++
    history.go(-have)
  }
  last = ignore ? 0 : steps()
}
const check = () => requestAnimationFrame(sync)
function closeTop() {
  // (something of a dialog's own, in the one on top: folders gone into in it. That first, then the dialog)
  const top = [...document.querySelectorAll(OVER)].at(-1), inside = top && heldOnes().filter((h) => h.within?.current && top.contains(h.within.current)).sort((a, b) => b.since - a.since)[0]
  if (inside) inside.close()
  else if (over()) {
    // (as Escape would: the dialog or the menu on top)
    const target = document.activeElement ?? document.body
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
  } else {
    // (what's the page's own: the one held latest first, a panel over the drawer, say)
    heldOnes().sort((a, b) => b.since - a.since)[0]?.close()
  }
}
// Past our steps, to the page before. Nowhere to go (the first page of a tab): to the first step, and the next Back is the browser's
let nowhere: (() => void) | null = null
function leave() {
  nowhere?.()
  const timer = window.setTimeout(() => {
    nowhere?.()
    const have = steps()
    if (!have || open()) return
    ignore++
    history.go(-have)
  }, NOWHERE)
  const off = () => { clearTimeout(timer); removeEventListener('beforeunload', off); removeEventListener('pagehide', off); nowhere = null }
  nowhere = off
  // (on its way: told before anything of the next page is fetched)
  addEventListener('beforeunload', off)
  addEventListener('pagehide', off)
  history.go(-(steps() + 1))
}
function popped() {
  if (ignore) {
    ignore--
    return void check() // (something opened meanwhile)
  }
  clearTimeout(again)
  const going = !!nowhere, before = last, have = steps()
  nowhere?.()
  last = have
  // (leaving, and still in this page: a step whose count the app wrote over (history.replaceState), say. On past it)
  if (going && !open()) return leave()
  if (have > before) return // (Forward)
  pressed = false
  const closed = !!came && open() < came.open
  forget()
  if (closed) return void setTimeout(sync, 350)
  if (!open()) {
    if (!before) return
    // (one of our steps taken with nothing open: the person is leaving)
    if (performance.now() - lifted > JUST_LIFTED) return leave()
    lifted = -Infinity
    again = window.setTimeout(() => { if (open()) { closeTop(); setTimeout(sync, 350) } else leave() }, LOOK_AGAIN)
    return
  }
  closeTop()
  setTimeout(sync, 350) // (once it's gone, or not)
}
// (what the browser counts as a press: a finger lifted, the mouse down, a key other than Escape)
function press(e: Event) {
  if (!e.isTrusted) return
  if ((e as KeyboardEvent).key === 'Escape') return
  if (navigator.userActivation && !navigator.userActivation.isActive) return
  pressed = true
  sync() // (at once: Back may come within a few ms of the finger lifting)
  check()
}
const forget = () => { clearTimeout(came?.timer); came = null }
function listen() {
  const gone = new AbortController(), { signal } = gone
  const watched = new MutationObserver(check)
  watched.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] })
  last = steps()
  window.addEventListener('popstate', popped, { signal })
  for (const type of ['touchend', 'mousedown', 'keydown']) window.addEventListener(type, press, { capture: true, passive: true, signal })
  const passive = { capture: true, passive: true, signal }
  // (before anything hears of it and closes; lifted as any touch, it was no Back; taken by the system, Back comes soon)
  window.addEventListener('pointerdown', (e) => {
    forget()
    if (e.pointerType === 'touch') came = { open: open(), timer: 0 }
  }, passive)
  window.addEventListener('touchend', () => { lifted = performance.now(); forget() }, passive)
  window.addEventListener('touchcancel', () => { if (came) came.timer = window.setTimeout(forget, 1000) }, passive)
  return () => { watched.disconnect(); forget(); gone.abort() }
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
 *  where each goes one back (folders gone into: how deep), as each needs a step of its own; `close`: closes that, or goes one back;
 *  `within`: what it's of, for what may be in a dialog: there it goes before the dialog closes (else a dialog is closed first) */
export function useBack(on: boolean, held: boolean | number, close: () => void, within?: RefObject<Element | null>) {
  const wanted = on || touchScreen()
  // (in layout effects: what's drawn open is held as it's drawn, not in a free moment after it)
  const me = useRef<Holder>({ held: 0, close, since: 0, within })
  useLayoutEffect(() => { me.current.close = close })
  useLayoutEffect(() => {
    if (wanted) return join(me.current)
  }, [wanted])
  useLayoutEffect(() => hold(me.current, Number(held)), [held])
}
