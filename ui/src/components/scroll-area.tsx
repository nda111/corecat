import { cn } from 'cn'
import { animate, motion } from 'motion/react'
import { createContext, useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref, type RefObject } from 'react'
import { scrollFeel, type ScrollFeel } from '../lib/scroll-feel'
import { stillNow, transitions } from '../motion'

const Scroller = createContext<RefObject<HTMLElement | null>>({ current: null })
/** The element that scrolls, for what's in a ScrollArea */
export const useScroller = () => useContext(Scroller)

export type ScrollAreaHandle = { element: HTMLElement; feel: ScrollFeel }

const feels = new WeakMap<Element, ScrollFeel>()
/** The feel of the ScrollArea whose scrolling element this is (its [data-scroller]): to bounce it at an end, say */
export const feelOf = (scroller: Element | null | undefined) => (scroller ? feels.get(scroller) : undefined)

type Props = {
  ref?: Ref<ScrollAreaHandle>
  className?: string
  /** its name, for a list that is scrolled by keyboard (it can be focused then) */
  label?: string
  /** it scrolls sideways too, when what's in it is wider, with a slim bar along its bottom as the one at its side (1.6.0) */
  sideways?: boolean
  /**
   * Something that changes when what's in it comes or goes. Scrolled down past where it then ends, it slides back to
   * the end (the browser would jump there, and all that's gliding to its new place with it).
   */
  settle?: string
  /** false: no scrollbar (something else shows where it is) */
  bar?: boolean
  /** px at its top, where something stays, that the scrollbar is below */
  under?: number
  /** its scrollbar is thinner, for a narrow list */
  slim?: boolean
  /** @deprecated (1.13.0) every ScrollArea bounces softly (the user, 2026-12-29: soft everywhere); kept so a page that passes it
   *  still builds, and it changes nothing */
  firm?: boolean
  children: ReactNode
}

/** A list that scrolls up and down (as high as its box, or with only a most given, as what's in it), with give at its ends and a slim scrollbar over it (see lib/scroll-feel.ts) */
export function ScrollArea({ ref, className, label, sideways, settle, bar = true, under = 0, slim, children }: Props) {
  const element = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLDivElement>(null), across = useRef<HTMLDivElement>(null)
  const feel = useRef<ScrollFeel>(null)
  const keys = label !== undefined

  useEffect(() => {
    feel.current = scrollFeel(element.current!, thumb.current!, { keys, under })
    feels.set(element.current!, feel.current)
    return () => { feels.delete(element.current!); feel.current?.destroy() }
  }, [keys, under])
  useEffect(() => {
    if (!sideways) return
    const along = scrollFeel(element.current!, across.current!, { keys: false, axis: 'x', inline: true })
    return () => along.destroy()
  }, [sideways])
  useImperativeHandle(ref, () => ({ element: element.current!, get feel() { return feel.current! } }), [])

  const scrolled = useRef(0)
  const settling = useRef<() => void>(undefined)
  useEffect(() => {
    const el = element.current!, listening = new AbortController(), on = { signal: listening.signal, passive: true }
    el.addEventListener('scroll', () => { scrolled.current = el.scrollTop }, on)
    for (const type of ['wheel', 'touchstart', 'keydown']) el.addEventListener(type, () => settling.current?.(), { ...on, capture: true })
    return () => {
      listening.abort()
      settling.current?.()
    }
  }, [])
  useLayoutEffect(() => {
    if (settle === undefined) return
    const el = element.current!, content = el.firstElementChild as HTMLElement, from = scrolled.current
    settling.current?.()
    const end = Math.max(0, content.offsetHeight - el.clientHeight)
    if (from <= end + 1) return
    // (held as tall as it was until it's there)
    content.style.minHeight = `${from + el.clientHeight}px`
    el.scrollTop = from
    const slide = animate(from, end, {
      ...transitions.base, duration: stillNow() ? 0 : transitions.base.duration,
      onUpdate: (y) => { el.scrollTop = y }, onComplete: () => settling.current?.(),
    })
    settling.current = () => {
      settling.current = undefined
      slide.stop()
      el.scrollTop = Math.min(el.scrollTop, end)
      content.style.minHeight = ''
      scrolled.current = el.scrollTop
    }
  }, [settle])

  return (
    <div className={cn('relative flex min-h-0 flex-col overflow-hidden', className)}>
      <motion.div
        ref={element} layoutScroll data-scroller
        {...(keys ? { role: 'region', 'aria-label': label, tabIndex: 0 } : { tabIndex: -1 })}
        className={cn('min-h-0 w-full flex-auto overflow-y-auto overscroll-contain outline-none [scrollbar-width:none]', sideways ? 'overflow-x-auto' : 'overflow-x-hidden')}
      >
        {/* (one box, whose size tells the scrollbar when the content changes) */}
        <div className="relative flex min-h-full flex-col" data-scroll-content>
          <Scroller value={element}>{children}</Scroller>
        </div>
      </motion.div>
      <div
        ref={thumb} hidden data-scroll-thumb
        className={cn(!bar && 'invisible', 'group pointer-events-none absolute right-0 z-10 flex w-3 touch-none justify-end px-[3px] opacity-0 transition-opacity duration-300 data-[shown=true]:pointer-events-auto data-[shown=true]:opacity-100 data-[shown=true]:duration-150 [&[hidden]]:hidden')}
      >
        <div className={cn('bg-muted-foreground/40 ease-out-soft group-hover:bg-primary/60 group-data-held:bg-primary/60 h-full rounded-full transition-all duration-200', slim ? 'w-0.5 group-hover:w-1 group-data-held:w-1' : 'w-1 group-hover:w-1.5 group-data-held:w-1.5')} />
      </div>
      {sideways && (
        <div
          ref={across} hidden data-scroll-thumb
          className={cn(!bar && 'invisible', 'group pointer-events-none absolute bottom-0 z-10 flex h-3 touch-none items-end py-[3px] opacity-0 transition-opacity duration-300 data-[shown=true]:pointer-events-auto data-[shown=true]:opacity-100 data-[shown=true]:duration-150 [&[hidden]]:hidden')}
        >
          <div className="bg-muted-foreground/40 ease-out-soft group-hover:bg-primary/60 group-data-held:bg-primary/60 h-1 w-full rounded-full transition-all duration-200 group-hover:h-1.5 group-data-held:h-1.5" />
        </div>
      )}
    </div>
  )
}
