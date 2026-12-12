// Going from page to page, the same in every app and the hub, with nothing for the app to do: corecatUi() (vite.js) puts this in
// each of the app's pages (index.html), before the app's own script.
//
// Leaving: as the page starts going to another document (a link, location.assign, a reload, hub.connect(): the browser's
// Navigation API tells), the loading circle covers it (./leaving), until the next page draws itself. Not for what stays in the page
// (a #, a router's own move) nor a download. Within the same site, the browser's own fade between pages comes first (a view
// transition, styles.css): the circle only if the next page is slow.
//
// Coming: the page's content fades in as it first comes. A page whose first drawing is the loading circle (index.html's): what takes
// the circle's place, once it's gone (the first Loading drawn takes over from it: once that's gone too). A page drawn whole at once:
// all of it, as it's first drawn. Not where the browser's fade between the site's pages brought it, nor where motion is off.
//
// Where the Navigation API isn't (some browsers), leaving is shown only where the app calls leaving() itself.
import { stillNow } from '../motion'
import { leaving } from './leaving'

const IN = { duration: 360, easing: 'cubic-bezier(.22, 1, .36, 1)' }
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
  const fadeIn = (el: Element) => { if (!stillNow() && root.dataset.arrived !== 'faded') el.animate([{ opacity: 0 }, { opacity: 1 }], IN) }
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
    const watch = new MutationObserver(() => {
      const c = pageCircle()
      if (c) { where = c.parentElement; return }
      watch.disconnect()
      if (where?.isConnected) fadeIn(where)
    })
    watch.observe(document.body, { childList: true, subtree: true })
  } else if ((wholeAtOnce = !performance.getEntriesByName('first-contentful-paint').length)) {
    // (drawn whole at once, and not drawn yet: all of it, as it's first drawn)
    addEventListener('pagereveal', () => { if (!pageCircle()) fadeIn(document.body) }, { once: true })
  }
}

if (typeof document !== 'undefined') follow()
