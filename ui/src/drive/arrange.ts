// The rows of the drive put in another order (a folder made, a name changed): each in sight glides from where it was to where it is, and
// the one it's about is kept in sight: where its place is further up or down, the list scrolls there with it, as one movement.
import { flushSync } from 'react-dom'
import { easeOutSoft, stillNow, transitions } from '../motion'

const rows = (scroller: HTMLElement) => [...scroller.querySelectorAll<HTMLElement>('[data-drive-node]:not(.corecat-lifted)')]
const going = new WeakMap<HTMLElement, Animation>()
const drawn = new Set<HTMLElement>()
let latest = 0

/** The first row seen whole, from the top: its key */
export function firstInSight(scroller: HTMLElement): string | null {
  const top = scroller.getBoundingClientRect().top
  return rows(scroller).find((el) => el.getBoundingClientRect().top >= top - 1)?.dataset.key ?? null
}

/** `change` done at once (React drawn with it). `to`: the key of the one it's about; `comes`: it's new, and fades in where it is */
export function arrange(scroller: HTMLElement, change: () => void, { to, comes }: { to?: string; comes?: boolean } = {}) {
  const at = scroller.scrollTop, view = scroller.getBoundingClientRect(), me = ++latest
  const before = new Map(rows(scroller).map((el) => [el, el.getBoundingClientRect()]))
  // (the browser would scroll to keep what's under the new one where it was)
  scroller.style.overflowAnchor = 'none'
  flushSync(change)
  const all = rows(scroller), one = to === undefined ? undefined : all.find((el) => el.dataset.key === to)
  for (const el of all) { going.get(el)?.cancel(); going.delete(el) }
  scroller.scrollTop = at
  if (one) {
    // (with a little of what's next to it, where there's room. Rows never seen yet are as high as they were guessed to be
    // (content-visibility): those round its place are drawn first, and looked again)
    for (let turn = 0; turn < 8; turn++) {
      const r = one.getBoundingClientRect(), room = comes ? 0 : Math.max(0, Math.min(r.height, (view.height - r.height) / 2))
      if (r.top < view.top) scroller.scrollTop += r.top - view.top - room
      else if (r.bottom > view.bottom) scroller.scrollTop += r.bottom - view.bottom + room
      const near = all.filter((el) => { if (drawn.has(el)) return false; const x = el.getBoundingClientRect(); return x.bottom > view.top - view.height && x.top < view.bottom + view.height })
      if (!near.length) break
      for (const el of near) { el.style.contentVisibility = 'visible'; drawn.add(el) }
    }
  }
  const done = () => {
    if (me !== latest) return
    scroller.style.overflowAnchor = ''
    for (const el of drawn) el.style.contentVisibility = ''
    drawn.clear()
  }
  if (stillNow()) return void requestAnimationFrame(done)
  const seen = (r: DOMRect) => r.bottom > view.top && r.top < view.bottom
  const scrolled = scroller.scrollTop - at
  // (scrolled further than it's high: none is seen both before and after. What was there goes, and what's there comes, by one height)
  const far = Math.abs(scrolled) >= view.height ? Math.sign(scrolled) * view.height : 0
  const { duration } = transitions.base, how = { duration: duration * 1000, easing: `cubic-bezier(${easeOutSoft.join(', ')})` }
  // (all measured first, then moved)
  for (const [el, was, is] of all.map((el) => [el, before.get(el), el.getBoundingClientRect()] as const)) {
    const move = (x: number, y: number, x1 = 0, y1 = 0, more?: [Keyframe, Keyframe]) => {
      if (Math.abs(x - x1) < 0.5 && Math.abs(y - y1) < 0.5) return
      going.set(el, el.animate([{ translate: `${x}px ${y}px`, ...more?.[0] }, { translate: `${x1}px ${y1}px`, ...more?.[1] }], how))
    }
    if (!was) { if (comes && el === one) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' }); continue }
    const x = was.left - is.left, y = was.top - is.top
    if (el === one) {
      // (over the others, which it passes: not seen through)
      const over = { position: 'relative', zIndex: '1', backgroundImage: 'linear-gradient(var(--selected), var(--selected)), linear-gradient(var(--card), var(--card))' }
      move(x, Math.max(-view.height, Math.min(view.height, y)), 0, 0, [over, over])
    } else if (!far) { if (seen(was) || seen(is)) move(x, y) }
    else if (seen(was)) move(x, y, x, y - far)
    else if (seen(is)) move(0, far)
  }
  setTimeout(done, how.duration)
}
