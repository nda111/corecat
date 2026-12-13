// Going from page to page, the same in every app and the hub, with nothing for the app to do: corecatUi() (vite.js) puts this in
// each of the app's pages (index.html), before the app's own script.
//
// Leaving: as the page starts going to another document (a link, location.assign, a reload, hub.connect(): the browser's
// Navigation API tells), the loading circle covers it (./leaving), until the next page draws itself. Not for what stays in the page
// (a #, a router's own move) nor a download. Within the same site, the browser's own fade between pages comes first (a view
// transition, styles.css): the circle only if the next page is slow.
//
// Coming: the page's content fades in as it first comes. A page whose first drawing is the loading circle (index.html's, fading in
// as it's drawn: vite.js, styles.css): the circle fades out as the app's drawing takes its place, then what took it fades in, all
// in well under half a second (the first Loading drawn takes over from it: once that's gone too). A page drawn whole at once: all
// of it, as it's first drawn. Not where the browser's fade between the site's pages brought it, nor where motion is off.
//
// Where the Navigation API isn't (some browsers), leaving is shown only where the app calls leaving() itself.
import { stillNow } from '../motion'
import { leaving } from './leaving'

const IN = { duration: 360, easing: 'cubic-bezier(.22, 1, .36, 1)' }
/** The page's first circle going, as the app's first drawing comes (what came fades in as it's most of the way gone) */
const CIRCLE_OUT = { duration: 160, easing: 'ease-in' }
/** What came after the circle: a shorter fade (a page ready at once mustn't seem slower) */
const AFTER_CIRCLE = 260
/** How long a going may take before the circle is taken away as if it had been called off (a 204, say: the page stays) */
const GIVE_UP = 20_000
/** Within the same site, the browser's fade is tried first: the circle only after this */
const SAME_SITE_WAIT = 150

type NavigateEvent = Event & { hashChange: boolean; downloadRequest: string | null; destination: { url: string; sameDocument: boolean } }
type Navigation = EventTarget & { transition: unknown }
type ViewTransitionLike = { ready: Promise<void>; finished: Promise<void>; updateCallbackDone?: Promise<void> }
/** The browser's fade called off later than this after the page came: the content's been seen, not faded in after */
const LATE = 200

function follow() {
  const root = document.documentElement
  if (root.dataset.corecatPages) return // (once a page)
  root.dataset.corecatPages = ''

  // ---------- leaving ----------
  const nav = (window as unknown as { navigation?: Navigation }).navigation
  nav?.addEventListener('navigate', (ev) => {
    const e = ev as NavigateEvent
    // (staying in the page: a #, history.pushState / replaceState (a router, or an address tidied), a download)
    if (e.hashChange || e.destination.sameDocument || e.downloadRequest !== null) return
    // (after everyone has heard it: called off, or taken by a router, it stays in the page)
    setTimeout(() => {
      if (e.defaultPrevented || nav.transition) return
      const same = new URL(e.destination.url, location.href).origin === location.origin
      let stay: (() => void) | null = null
      const show = window.setTimeout(() => { stay = leaving() }, same ? SAME_SITE_WAIT : 0)
      // (still here long after: it didn't go)
      const giveUp = window.setTimeout(() => { clearTimeout(show); stay?.() }, GIVE_UP)
      addEventListener('pagehide', () => { clearTimeout(giveUp) }, { once: true })
    })
  })

  // ---------- coming ----------
  const pageCircle = () => document.querySelector<HTMLElement>('.corecat-loading:not(.corecat-loading-later):not(.corecat-loading-cover):not(.corecat-loading-leaving)')
  const fadeIn = (el: Element, delay = 0) => {
    if (stillNow() || root.dataset.arrived === 'faded') return
    el.animate([{ opacity: 0 }, { opacity: 1 }], { ...IN, ...(delay && { delay, duration: AFTER_CIRCLE }), fill: 'backwards' })
  }
  let revealed = 0
  let wholeAtOnce = false // (drawn whole at once, its first drawing still to come: see below)
  addEventListener('pagereveal', (e) => {
    revealed = performance.now()
    const vt = (e as Event & { viewTransition?: ViewTransitionLike }).viewTransition
    if (!vt) return
    root.dataset.arrived = 'faded'
    // (the browser's fade called off (the page hidden as it came, or in a state it can't fade from): its promises turned down, which
    // isn't an error of the page's; the content fades in here instead, if that's known at once, before it's been seen for long)
    const skip = () => {}
    vt.finished.catch(skip)
    vt.updateCallbackDone?.catch(skip)
    vt.ready.catch(() => {
      if (performance.now() - revealed > LATE) return
      delete root.dataset.arrived
      if (wholeAtOnce && !pageCircle()) fadeIn(document.body)
    })
  })

  const first = pageCircle()
  if (first) {
    // (what takes the circle's place, once there's no page circle any more)
    let where = first.parentElement
    let last = first
    // (where its turn is: the circle kept for its fading out turns on from there, not from the top)
    let turned: CSSNumberish | null = null
    const turn = (c: Element) => {
      const now = () => c.querySelector('.corecat-circle')?.getAnimations()[0]?.startTime ?? null
      const at = now()
      if (at != null) turned = at
      else requestAnimationFrame(() => { turned = now() ?? turned }) // (only just started: its time is known by the next frame)
    }
    turn(first)
    const watch = new MutationObserver(() => {
      const c = pageCircle()
      if (c) { if (c !== last) turn(c); where = c.parentElement; last = c; return }
      watch.disconnect()
      if (!where?.isConnected) return
      // (index.html's circle, or the Loading that took over from it, straight in #root: in the middle of the screen (styles.css). The
      // app's drawing took it away in one frame: it's put back over the page, as it was, and fades out; then what took its place
      // fades in. Not where it had faded itself out already (a Loading in an AnimatePresence), nor where motion is off.)
      const kept = where.id === 'root' && !stillNow() && !(Number(last.style.opacity || 1) < .5) && keep(last, turned)
      fadeIn(where, kept ? CIRCLE_OUT.duration * .6 : 0)
    })
    watch.observe(document.body, { childList: true, subtree: true })
  } else if ((wholeAtOnce = !performance.getEntriesByName('first-contentful-paint').length)) {
    // (drawn whole at once, and not drawn yet: all of it, as it's first drawn)
    addEventListener('pagereveal', () => { if (!pageCircle()) fadeIn(document.body) }, { once: true })
  }
}

/** The page's first circle, just taken out of the page, put back over it where it was (fixed, the whole screen: it was in the
 *  middle of it), fading out, then gone */
function keep(circle: HTMLElement, turned: CSSNumberish | null): boolean {
  const it = circle.cloneNode(true) as HTMLElement
  it.className = 'corecat-loading corecat-loading-now'
  it.removeAttribute('role')
  it.setAttribute('aria-hidden', 'true')
  Object.assign(it.style, { position: 'fixed', inset: '0', zIndex: '2147482999', minHeight: '0', height: 'auto', margin: '0', pointerEvents: 'none', opacity: '' })
  document.body.append(it)
  const spin = it.querySelector('.corecat-circle')?.getAnimations()[0]
  if (spin && turned != null) spin.startTime = turned
  it.animate([{ opacity: 1 }, { opacity: 0 }], { ...CIRCLE_OUT, fill: 'forwards' }).finished.then(() => it.remove(), () => it.remove())
  return true
}

if (typeof document !== 'undefined') follow()
