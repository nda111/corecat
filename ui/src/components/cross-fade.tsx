import { Component, createRef, type ReactNode } from 'react'

type Props = {
  /** what's in it is about this: once that's another, what was there fades away over what is there now */
  of: string
  /** (parts that aren't seen, which needn't be copied) */
  without?: string
  /** whether what's there now can be seen already: it's waited for, if only a moment */
  ready?: (box: HTMLElement) => boolean
  className?: string
  children: ReactNode
}
const WAIT = 70, LASTS = 90
// (a copy isn't found by what the page looks for)
const STRIPPED = ['id', 'role', 'name', 'data-preview', 'aria-label']
const seeThrough = (colour: string) => colour === 'transparent' || /[,/]\s*0\)$/.test(colour)

/** A copy of what's seen there, its drawings and how far it's scrolled too */
function copyOf(box: HTMLElement, without?: string) {
  const copy = box.cloneNode(true) as HTMLElement, at = box.getBoundingClientRect(), from = [...box.querySelectorAll<HTMLElement>('*')], to = [...copy.querySelectorAll<HTMLElement>('*')], scrolled: [HTMLElement, number, number][] = [], drawings: [HTMLCanvasElement, HTMLCanvasElement][] = []
  from.forEach((e, i) => {
    const twin = to[i]!
    if (e.scrollTop || e.scrollLeft) scrolled.push([twin, e.scrollTop, e.scrollLeft])
    for (const name of STRIPPED) twin.removeAttribute(name)
    if (!(e instanceof HTMLCanvasElement) || !e.width) return
    const r = e.getBoundingClientRect()
    if (r.bottom > at.top && r.top < at.bottom) drawings.push([e, twin as HTMLCanvasElement])
  })
  copy.querySelectorAll('[data-fading]').forEach((e) => e.remove())
  if (without) copy.querySelectorAll(without).forEach((e) => e.remove())
  let under: HTMLElement | null = box
  while (under && seeThrough(getComputedStyle(under).backgroundColor)) under = under.parentElement
  for (const name of STRIPPED) copy.removeAttribute(name)
  copy.dataset.fading = ''
  copy.inert = true
  copy.ariaHidden = 'true'
  copy.classList.add('**:animate-none!', '**:transition-none!')
  Object.assign(copy.style, { position: 'absolute', inset: '0', zIndex: '15', pointerEvents: 'none', margin: '0', width: 'auto', height: 'auto', backgroundColor: under ? getComputedStyle(under).backgroundColor : '' })
  return { copy, scrolled, drawings }
}

/** One thing fades into the next where it's put in the other's place at once (two files in one view, say). The box has to be placed itself ("relative"). */
export class CrossFade extends Component<Props> {
  box = createRef<HTMLDivElement>()
  override getSnapshotBeforeUpdate(before: Props) {
    return before.of === this.props.of || matchMedia('(prefers-reduced-motion: reduce)').matches ? null : copyOf(this.box.current!, this.props.without)
  }
  override componentDidUpdate(_: Props, __: unknown, was: ReturnType<typeof copyOf> | null) {
    if (!was) return
    const box = this.box.current!, { copy, scrolled, drawings } = was, start = performance.now()
    box.querySelectorAll(':scope > [data-fading]').forEach((e) => e.remove())
    // (a drawing no longer needed there goes along itself: copying a big one takes longer than all the rest)
    for (const [e, twin] of drawings) if (e.isConnected) twin.getContext('2d')!.drawImage(e, 0, 0); else twin.replaceWith(e)
    box.append(copy)
    for (const [e, top, left] of scrolled) { e.scrollTop = top; e.scrollLeft = left }
    const go = () => {
      if (!copy.isConnected) return
      if (performance.now() - start < WAIT && this.props.ready && !this.props.ready(box)) return void requestAnimationFrame(go)
      const done = () => copy.remove()
      copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LASTS, easing: 'ease-out', fill: 'forwards' }).finished.then(done, done)
    }
    requestAnimationFrame(go)
  }
  override render() {
    return <div ref={this.box} className={this.props.className}>{this.props.children}</div>
  }
}
