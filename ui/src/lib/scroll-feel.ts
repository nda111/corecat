import { fingerHolds, still as dragsThere } from './press'
import { stillNow } from '../motion'
// Scrolling with some give, from tabcat (web/js/scroll-feel.js; up and down, or side to side: `axis`): past an end, the wheel or a
// finger pulls the list a little further (less the further it goes) and it springs back when let go; a fling, a turn
// of the wheel or a key that runs into an end bounces off it. Used through components/scroll-area.tsx, which draws
// the slim scrollbar this moves.

const MAX = 110 // a pull never goes further than this (px)
const GIVE = 0.55 // how readily it gives when pulled (of each px pulled, at first)
const K = 160, C = 14 // the spring back: stiffness and damping (soft, a little overshoot)
// (firm, 1.7.0: an edge that holds, as What's new's pages have it: the same give, stiffer: a pull or a push at the edge gives a little
// and comes back quick; what runs into it (a fling, a scroll carried there) stops there, with no bounce)
const FIRM = { max: 60, give: 0.3, k: 520, c: 30, soft: 1.2, vmax: 1000 }
const SOFT = 1.35 // how hard a scroll that runs into an end throws it past (x its speed's share)
const VMAX = 1500 // ...at most (px/s)

export type ScrollFeel = {
  /** A bounce off an end, as when a key would go past it (-1: the top, 1: the bottom) */
  bounce(end: -1 | 1): void
  /** Scrolls to an end at speed, and bounces off it */
  toEnd(end: -1 | 1): void
  destroy(): void
}

/** `el` scrolls; its parent clips it, and holds `thumb`. `keys`: the scrolling keys are handled here too. `under`: px at its top that the
 *  scrollbar stays below. `axis`: 'x' for a row that scrolls sideways (a bar of tabs): the wheel's up and down move it too, the thumb
 *  lies along its bottom (data-axis="x"). `inline`: a sideways row inside a page that scrolls up and down (1.5.0): the wheel's up and
 *  down are the page's, not the row's.
 *
 *  A touch is this one's only if it goes along its axis: the first few px tell which way it goes, and one going the other way (a
 *  page's up and down over a sideways row, a sideways swipe at a page's top) is left to whatever scrolls that way. */
export function scrollFeel(el: HTMLElement, thumb: HTMLElement, { keys = true, under = 0, axis = 'y' as 'x' | 'y', inline = false, firm = false } = {}): ScrollFeel {
  const X = axis === 'x'
  const max = firm ? FIRM.max : MAX, give = firm ? FIRM.give : GIVE, k = firm ? FIRM.k : K, c = firm ? FIRM.c : C
  const soft = firm ? FIRM.soft : SOFT, vmax = firm ? FIRM.vmax : VMAX
  // (the axis it scrolls along: its position, its room, its size, moving to a place)
  const at = () => (X ? el.scrollLeft : el.scrollTop)
  const setAt = (v: number) => { if (X) el.scrollLeft = v; else el.scrollTop = v }
  const full = () => (X ? el.scrollWidth : el.scrollHeight)
  const seen = () => (X ? el.clientWidth : el.clientHeight)
  const to = (v: number, behavior: ScrollBehavior = 'instant') => el.scrollTo(X ? { left: v, behavior } : { top: v, behavior })
  if (X) thumb.dataset.axis = 'x'
  const gone = new AbortController()
  const { signal } = gone
  const still = { get matches() { return stillNow() } }
  let pull = 0, vel = 0, raf = 0, releaseTimer = 0, touching = false, held = false
  const room = () => full() - seen()
  const atTop = () => at() <= 0
  const atEnd = () => at() >= room() - 1
  const past = (dy: number) => (dy < 0 ? atTop() : atEnd())
  // how far it has been pulled, and how far that takes it: the further, the less it gives
  const rub = (r: number) => Math.sign(r) * max * (1 - Math.exp((-Math.abs(r) * give) / max))
  const unrub = (p: number) => (Math.sign(p) * -Math.log(1 - Math.min(0.99, Math.abs(p) / max)) * max) / give

  // What's stuck to its top (`data-stays`) stays there, while the rest is pulled: what's in the list is moved then, not the list (which would cut it off)
  let stuck: HTMLElement[] = [], moves = el
  function show(p: number) {
    if (!pull && p) {
      const edge = (r: DOMRect) => (X ? r.left : r.top), top = edge(el.getBoundingClientRect())
      stuck = [...el.querySelectorAll<HTMLElement>('[data-stays]')].filter((e) => Math.abs(edge(e.getBoundingClientRect()) - top) < 1)
      moves = stuck.length ? (el.firstElementChild as HTMLElement) : el
    }
    pull = p
    const y = Math.round(p * 10) / 10
    moves.style.translate = y ? (X ? `${y}px 0` : `0 ${y}px`) : ''
    for (const e of stuck) e.style.translate = y ? (X ? `${-y}px 0` : `0 ${-y}px`) : ''
    paint()
  }
  // the spring back to rest, from where it is at the speed it has
  function spring() {
    cancelAnimationFrame(raf)
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000)
      last = now
      vel += (-k * pull - c * vel) * dt
      const y = pull + vel * dt
      if (Math.abs(y) < 0.3 && Math.abs(vel) < 10) {
        vel = 0
        raf = 0
        show(0)
        return
      }
      show(y)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
  }
  function stop() {
    cancelAnimationFrame(raf)
    raf = 0
    vel = 0
  }
  // a pull by d (content moving down when positive); toward rest it takes back the pull, and stops there
  function pullBy(d: number) {
    const raw = unrub(pull), r = raw + d
    show(raw && Math.sign(r) !== Math.sign(raw) ? 0 : rub(r))
  }
  let aim: number | null = null, gliding = 0, glideSign = 0
  let wheelAt = 0, wheelSize = 0, fade = 0, stream = 0, speed = 0
  let after: number | null = null // (the way of the gesture that bounced: the rest of it is let go by)

  // a bounce off an end at speed v (px/s, positive: content moving down). `arrived`: what scrolled there carries on into it (firm: not)
  function kick(v: number, arrived = false) {
    if ((firm && arrived) || pull || raf || touching || held || still.matches) return
    vel = Math.max(-vmax, Math.min(vmax, v * soft))
    after = -Math.sign(v)
    spring()
  }
  // to an end at a steady speed (at once, if it's there or nearly), then a bounce at speed v, or the speed it came at
  function glide(v: number) {
    cancelAnimationFrame(gliding)
    glideSign = -Math.sign(v)
    const from = at(), end = glideSign > 0 ? room() : 0, far = Math.abs(end - from)
    if (far < 24 || still.matches) {
      gliding = 0
      to(end)
      return kick(v, true)
    }
    const time = Math.min(160, far / 3), t0 = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, now - t0) / time)
      to(from + (end - from) * t)
      if (t < 1) gliding = requestAnimationFrame(step)
      else {
        gliding = 0
        kick(v, true)
      }
    }
    gliding = requestAnimationFrame(step)
  }

  el.addEventListener('wheel', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || (!X && e.shiftKey) || e.altKey) return
    // (sideways: the wheel's own sideways turn, else its up and down, which a row of tabs takes as sideways too)
    const sideways = X && Math.abs(e.deltaX) <= Math.abs(e.deltaY)
    // (inline: its up and down are the page's, whatever this row is at)
    if (inline && sideways) return
    const raw = X ? (sideways ? e.deltaY : e.deltaX) : e.deltaY
    const dy = raw * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? seen() : 1)
    if (!dy || (!X && Math.abs(e.deltaX) > Math.abs(e.deltaY))) return
    // (over a box within that scrolls itself (a long note being written, say) and has further to go that way: that box's)
    for (let t = e.target instanceof Element ? e.target : null; t && t !== el; t = t.parentElement) {
      if (X) { if (t.scrollWidth > t.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(t).overflowX) && (dy < 0 ? t.scrollLeft > 0 : t.scrollLeft + t.clientWidth < t.scrollWidth - 1)) return }
      else if (t.scrollHeight > t.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(t).overflowY) && (dy < 0 ? t.scrollTop > 0 : t.scrollTop + t.clientHeight < t.scrollHeight - 1)) return
    }
    const now = performance.now(), dt = now - wheelAt, far = Math.abs(dy), way = Math.sign(dy)
    fade = dt < 80 && far < wheelSize ? fade + 1 : 0 // (a trackpad's momentum: events ever weaker)
    wheelAt = now
    wheelSize = far
    // events close together are one gesture (a trackpad's swipe, and its momentum after it): its speed
    stream = dt < 50 ? stream + 1 : 0
    speed = stream ? speed * 0.5 + (dy / Math.max(dt, 4)) * 0.5 : 0
    if (after !== null) {
      if (dt < 300 && way === after) return e.preventDefault()
      after = null
    }
    if (gliding && way === glideSign) return e.preventDefault()
    // Run into an end, it bounces there and then, at the speed it has: what's left of the gesture (a trackpad's momentum
    // goes on for a second) isn't waited for. The browser animates a wheel's turns, so where the scrolling is headed
    // (aim), not where it is now, tells whether this one runs into it.
    if (!pull && room() > 1) {
      const next = (aim ?? at()) + dy, over = dy > 0 ? next - room() : -next
      if (!past(dy) && over <= 0) {
        if (!gliding) aim = next
        // (the wheel's up and down over a sideways row: the browser wouldn't move it that way: moved here)
        if (sideways) { e.preventDefault(); to(next, still.matches ? 'instant' : 'smooth') }
        return
      }
      if (!past(dy) || stream) {
        e.preventDefault()
        aim = null
        return glide(-way * Math.min(VMAX, Math.max(360 + Math.min(far, over) * 4, Math.abs(speed) * 600)))
      }
    }
    // away from the end it's at: it scrolls as usual, at once, while the bounce settles on its own
    if (pull && room() > 1 && (at() > room() / 2 ? dy < 0 : dy > 0)) {
      clearTimeout(releaseTimer)
      if (!raf) spring()
      return
    }
    if (!pull && !past(dy)) return
    e.preventDefault()
    if (still.matches) return
    // a turn of a mouse wheel at the end (a big step, not a trackpad's stream) bounces off it at once
    if (!pull && far >= 50) {
      if (!raf) kick(-way * Math.min(VMAX, 400 + far * 4))
      return
    }
    // the pull growing weaker (the finger slowing, or off the pad): it springs back now, not once it has died away
    if (pull && fade >= 2 && -way === Math.sign(pull)) {
      clearTimeout(releaseTimer)
      after = way
      if (!raf) spring()
      return
    }
    stop()
    pullBy(-dy)
    clearTimeout(releaseTimer)
    releaseTimer = window.setTimeout(spring, 70)
  }, { passive: false, signal })

  // A finger that pushes out past an end pulls, and that touch is this code's from then on: drawn back, it follows the
  // finger to rest, and beyond that scrolls the list (the browser won't scroll a touch whose start it was refused).
  // (which way a touch goes, told by its first few px: one going across this one's axis isn't this one's)
  const LOCK = 6
  let touchY: number | null = null, owned = false, decided = false, start: [number, number] = [0, 0]
  el.addEventListener('touchstart', (e) => {
    // (not one on what a finger drags rather than scrolls: a handle, or a page being drawn on)
    if (e.touches.length !== 1 || dragsThere(e.target)) return void (touchY = null)
    const t = e.touches[0]!
    touchY = X ? t.clientX : t.clientY
    start = [t.clientX, t.clientY]
    touching = true
    owned = false
    decided = false
  }, { passive: true, signal })
  el.addEventListener('touchmove', (e) => {
    if (touchY === null || e.touches.length !== 1 || still.matches) return
    // (a finger holding a press (a row being carried): not a scroll, nor a pull, from then on)
    if (fingerHolds()) { if (!owned) { touchY = null; touching = false } return }
    const t = e.touches[0]!
    if (!decided) {
      const way = (X ? t.clientX : t.clientY) - (X ? start[0] : start[1]), along = Math.abs(way), across = Math.abs((X ? t.clientY : t.clientX) - (X ? start[1] : start[0]))
      if (Math.max(along, across) < LOCK) {
        // (not told yet; but pushing out past the end it's at, along its axis: held from the browser meanwhile, which would take the
        // touch for its own pan and leave the rest of it uncancellable: no pull then)
        if (e.cancelable && along >= across && way && past(-way)) e.preventDefault()
        return
      }
      // (across: let go of, for what scrolls that way)
      if (across > along) { touchY = null; touching = false; return }
      // (along: this one's, from where the finger started: a pull past the end begins on this very move)
      decided = true
      touchY = X ? start[0] : start[1]
    }
    const y = X ? t.clientX : t.clientY, dy = y - touchY
    touchY = y
    if (owned) {
      if (e.cancelable) e.preventDefault()
      if (pull && Math.sign(dy) !== Math.sign(pull)) {
        const r = unrub(pull) + dy
        if (Math.sign(r) === Math.sign(pull)) show(rub(r))
        else {
          show(0)
          setAt(at() - r)
        }
      } else if (past(-dy)) pullBy(dy)
      else setAt(at() - dy)
      return
    }
    if (!e.cancelable || !dy || !past(-dy)) return
    e.preventDefault()
    owned = true
    stop()
    pullBy(dy)
  }, { passive: false, signal })
  const lift = () => {
    touchY = null
    touching = false
    owned = false
    if (pull && !raf) spring()
  }
  el.addEventListener('touchend', lift, { signal })
  el.addEventListener('touchcancel', lift, { signal })

  // a fling (scroll events close together) that reaches an end bounces off it
  let lastTop = at(), lastAt = 0, run = 0, v = 0
  el.addEventListener('scroll', () => {
    const now = performance.now(), top = at(), dt = now - lastAt
    if (dt > 60) {
      run = 0
      v = 0
    } else if (dt > 0) {
      run++
      v = (top - lastTop) / dt
    }
    lastTop = top
    lastAt = now
    if (!gliding && run >= 2 && Math.abs(v) > 0.5 && past(v)) kick(-v * 380, true)
    wake()
    paint()
  }, { passive: true, signal })

  el.addEventListener('scrollend', () => { aim = null }, { signal })

  const feel = {
    bounce: (end: -1 | 1) => kick(-end * 520),
    toEnd: (end: -1 | 1) => glide(-end * 620),
    destroy() {
      gone.abort()
      resized.disconnect()
      for (const frame of [raf, gliding]) cancelAnimationFrame(frame)
      for (const timer of [releaseTimer, sleepTimer]) clearTimeout(timer)
      moves.style.translate = ''
      for (const e of stuck) e.style.translate = ''
    },
  }

  if (keys) el.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest('input, textarea')) return
    // (from inside something that moves its own pick with the keys (a list, a grid, a tree, a menu, or what says so: data-own-keys):
    // its keys, not the scroller's. This listener comes before a React onKeyDown (React listens at the page's root), so it would scroll,
    // and bounce at the ends, as well as the pick moving: the whole list jumping at each press (pdfcat, bibcat and dbcat found it).
    // What it moves to is kept in sight by it, and the bounce at an end is its to ask for: feel.bounce)
    const own = (e.target as Element).closest?.('[role=listbox], [role=grid], [role=tree], [role=menu], [data-own-keys]')
    if (own && el.contains(own)) return
    const by = (X ? { ArrowLeft: -60, ArrowRight: 60, Home: -Infinity, End: Infinity } as Record<string, number>
      : { ArrowUp: -60, ArrowDown: 60, PageUp: -seen() * 0.9, PageDown: seen() * 0.9, Home: -Infinity, End: Infinity } as Record<string, number>)[e.key]
    if (!by) return
    e.preventDefault()
    const end = by < 0 ? -1 : 1
    if (past(by)) feel.bounce(end)
    else if (by < 0 ? at() + by <= 0 : at() + by >= room()) feel.toEnd(end)
    else el.scrollBy({ [X ? 'left' : 'top']: by, behavior: e.repeat || still.matches ? 'instant' : 'smooth' })
  }, { signal })

  // The scrollbar: shown while the pointer is over the list or it scrolls; pulled past an end, it shrinks against it
  let hover = false, awake = false, sleepTimer = 0
  function paint() {
    const height = seen() - (X ? 0 : under), range = room(), gap = 2
    thumb.hidden = range <= 1
    if (thumb.hidden) return
    let size = Math.max(32, (height * height) / (range + seen())), y = Math.min(1, at() / range) * (height - size)
    // (by which end the list is at, not which way it's pulled: springing back, it goes a little the other way)
    const bottom = at() > range / 2
    // (a little, in proportion: a short one mustn't all but vanish)
    if (bottom && pull < 0) {
      size *= 1 + (0.25 * pull) / max
      y = height - size
    } else if (!bottom && pull > 0) {
      size *= 1 - (0.25 * pull) / max
      y = 0
    }
    if (X) {
      thumb.style.left = `${y + gap}px`
      thumb.style.width = `${size - 2 * gap}px`
    } else {
      thumb.style.top = `${under + y + gap}px`
      thumb.style.height = `${size - 2 * gap}px`
    }
  }
  const showBar = () => { thumb.dataset.shown = String(hover || awake || held) }
  function wake() {
    awake = true
    showBar()
    clearTimeout(sleepTimer)
    sleepTimer = window.setTimeout(() => {
      awake = false
      showBar()
    }, 900)
  }
  for (const n of [el, thumb]) {
    n.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return
      hover = true
      showBar()
    }, { signal })
    n.addEventListener('pointerleave', () => {
      hover = false
      showBar()
    }, { signal })
  }
  thumb.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    thumb.setPointerCapture(e.pointerId)
    held = true
    thumb.dataset.held = 'true'
    const y0 = X ? e.clientX : e.clientY, top0 = at(), per = room() / Math.max(1, seen() - (X ? 0 : under) - (X ? thumb.offsetWidth : thumb.offsetHeight))
    const drag = new AbortController()
    thumb.addEventListener('pointermove', (m) => to(top0 + ((X ? m.clientX : m.clientY) - y0) * per), { signal: drag.signal })
    const up = () => {
      drag.abort()
      held = false
      delete thumb.dataset.held
      wake()
    }
    thumb.addEventListener('pointerup', up, { signal: drag.signal })
    thumb.addEventListener('pointercancel', up, { signal: drag.signal })
  }, { signal })

  const resized = new ResizeObserver(paint)
  resized.observe(el)
  for (const child of el.children) resized.observe(child)
  paint()
  return feel
}
