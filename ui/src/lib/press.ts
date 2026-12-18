// A press of the pointer that may become a drag: what dragging pages, tabs, a selection or a panel's edge have in
// common. Moved a little, it's a drag; let go before that, a click. Escape calls a drag off; held near the top or
// bottom edge of `scroller`, that scrolls.
// A finger: where it can't scroll (touch-action: none), as a mouse; elsewhere it scrolls, unless it's held still a moment first:
// then it drags, and let go without moving, it's as if pressed for the menu (a long press, which is the browser's otherwise).
/** `ctrl`, `shift`, `alt`: what's held with it (ctrl: or Command) */
type Point = { x: number; y: number; ctrl: boolean; shift: boolean; alt: boolean }

type Handlers = {
  scroller?: HTMLElement | null
  /** how far it moves before it's a drag (px) */
  slack?: number
  click?: () => void
  start?: () => void
  /** at every frame of the drag */
  move?: (at: Point) => void
  drop?: (at: Point) => void
  /** however the press ended, last of all; also called off from outside (the function returned) */
  end?: () => void
}

type Down = { button: number; clientX: number; clientY: number; pointerType: string; target?: EventTarget | null }

// The fingers on the screen now (a press is called on its pointerdown, after this has counted it)
const touching = new Set<number>()
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touching.add(e.pointerId) }, true)
  for (const kind of ['pointerup', 'pointercancel'] as const) window.addEventListener(kind, (e) => touching.delete(e.pointerId), true)
}

const HOLD = 400, MENU = 400 // (ms: held so long, it can be dragged, and its menu is there: a long press, as Android has it by itself)
/** It's in what can't be scrolled by a finger */
export const still = (target: EventTarget | null | undefined) => {
  for (let e = target instanceof Element ? target : null; e; e = e.parentElement) if (getComputedStyle(e).touchAction === 'none') return true
  return false
}

/** What opens on a finger's pointerup is under the finger as the browser then makes its click of the tap, and would have it (bibcat's
 *  details, just opened: their Move to trash). Call as the finger lifts, before opening: that click goes through only on `target` (what the
 *  finger came down on), what's in it or what it's in. press(), and so useList, do it themselves */
export function onlyClickOn(target: EventTarget | null | undefined) {
  const its = (e: Event) => target instanceof Node && e.target instanceof Node && (target.contains(e.target) || e.target.contains(target))
  const gone = new AbortController()
  const look = (e: Event) => {
    if (e.type === 'click') gone.abort()
    if (its(e)) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  for (const kind of ['mousedown', 'mouseup', 'click']) window.addEventListener(kind, look, { capture: true, signal: gone.signal })
  window.addEventListener('pointerdown', () => gone.abort(), { capture: true, signal: gone.signal })
  setTimeout(() => gone.abort(), 500)
}

/** Call on pointerdown. Returns what calls it off. */
// (a finger holding a press now (held still first, then carrying or about to show its menu): what scrolls with a give (./scroll-feel)
// leaves its moves alone, as the browser does)
let fingerHolding = false
export const fingerHolds = () => fingerHolding

export function press(down: Down, { scroller, slack = 6, click, start, move, drop, end }: Handlers): () => void {
  // (a second finger: the two are for scrolling or zooming, not for this)
  if (down.button !== 0 || (down.pointerType === 'touch' && touching.size > 1)) return () => {}
  const listening = new AbortController()
  const on = { signal: listening.signal }
  const at = { x: down.clientX, y: down.clientY, ctrl: false, shift: false, alt: false }
  let dragging = false
  let frame = 0
  // (a finger: whether it drags as a mouse would, or once it's been held; meanwhile what it'd scroll isn't)
  const finger = down.pointerType === 'touch', free = finger && !still(down.target)
  let held = false, menu = false, menuing = 0
  // (its menu, as a long press would have: as soon as it's held long enough, still where it was)
  const showMenu = () => {
    const shown = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: down.clientX, clientY: down.clientY }) as MouseEvent & { ours?: boolean }
    shown.ours = true
    if (down.target instanceof Element && down.target.isConnected) down.target.dispatchEvent(shown)
  }
  // (the tap the browser makes of the finger lifted isn't to land on what the menu put under it)
  const swallowTap = () => {
    const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation() }
    window.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 500)
  }
  const holding = free ? setTimeout(() => {
    held = true
    fingerHolding = true
    navigator.vibrate?.(8)
    menuing = window.setTimeout(() => {
      if (dragging) return
      menu = true
      showMenu()
    }, MENU - HOLD)
  }, HOLD) : 0
  if (finger) {
    window.addEventListener('touchmove', (e) => { if (held || !free) e.preventDefault() }, { ...on, passive: false })
    // (another finger: it's two, to scroll or zoom, and what this one began is called off)
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') finish() }, { ...on, capture: true })
    // (the browser's long press is this one's, once it's held)
    window.addEventListener('contextmenu', (e) => { if (!(e as MouseEvent & { ours?: boolean }).ours) { e.preventDefault(); e.stopPropagation() } }, { ...on, capture: true })
  }

  function finish() {
    if (listening.signal.aborted) return
    listening.abort()
    if (held) fingerHolding = false
    clearTimeout(holding)
    clearTimeout(menuing)
    cancelAnimationFrame(frame)
    end?.()
  }
  function tick() {
    if (scroller) {
      const box = scroller.getBoundingClientRect()
      const over = Math.min(0, at.y - box.top - 48) + Math.max(0, at.y - box.bottom + 48)
      if (over) scroller.scrollTop += Math.max(-20, Math.min(20, over / 3))
    }
    move?.(at)
    frame = requestAnimationFrame(tick)
  }
  const follow = (e: PointerEvent) => {
    at.x = e.clientX
    at.y = e.clientY
    at.ctrl = e.ctrlKey || e.metaKey
    at.shift = e.shiftKey
    at.alt = e.altKey
  }
  window.addEventListener('pointermove', (e) => {
    follow(e)
    const moved = Math.hypot(at.x - down.clientX, at.y - down.clientY)
    // (a finger that isn't held scrolls: this press is no more)
    if (free && !held) return void (moved >= 10 && finish())
    if (dragging || moved < slack) return
    // (moved on after its menu came: it's dragged instead)
    if (menu) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
    clearTimeout(menuing)
    dragging = true
    start?.()
    frame = requestAnimationFrame(tick)
  }, on)
  window.addEventListener('pointerup', (e) => {
    // (a finger is let go where it last moved: its pointerup may carry no place of its own, 0,0 from the DevTools protocol's touchEnd)
    if (e.pointerType !== 'touch') follow(e)
    if (!dragging && held) {
      // (let go before the menu came: it comes now)
      finish()
      swallowTap()
      if (!menu) showMenu()
      return
    }
    if (!dragging) {
      if (finger && click) onlyClickOn(down.target)
      click?.()
    }
    else {
      move?.(at) // (where it was let go, though no frame came since)
      drop?.(at)
    }
    finish()
  }, on)
  window.addEventListener('pointercancel', finish, on)
  // (Ctrl, Shift or Alt pressed or let go while it's held still: told at the next frame, as a move would be)
  const keys = (e: KeyboardEvent) => { at.ctrl = e.ctrlKey || e.metaKey; at.shift = e.shiftKey; at.alt = e.altKey }
  window.addEventListener('keydown', keys, { ...on, capture: true })
  window.addEventListener('keyup', keys, { ...on, capture: true })
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !dragging) return
    e.preventDefault()
    e.stopPropagation()
    finish()
  }, { ...on, capture: true })
  return finish
}

/** The sides of the screen where Android's Back (and iOS's) is swiped in from: that finger's first few moves reach the page before the
 *  system takes it, so a drawer or a swipe of the page's leaves a touch that comes down there alone */
const BACK_EDGE = 32
/** `x`: a touch's clientX (counted on the screen, the page zoomed or not) */
export const atEdge = (x: number) => {
  const v = window.visualViewport
  const on = v ? (x - v.offsetLeft) * v.scale : x, wide = v ? v.width * v.scale : innerWidth
  return on < BACK_EDGE || on > wide - BACK_EDGE
}
