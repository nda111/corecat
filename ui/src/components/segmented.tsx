import { cn } from 'cn'
import { Popover } from 'radix-ui'
import { cloneElement, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type PointerEvent } from 'react'
import { press } from '../lib/press'

type Icon = ComponentType<{ className?: string }>
/** Several kinds of it: a list its button is pulled down for, or pressed long */
export type Kinds = { label: string; /** how many there are side by side (1: each with its name) */ across: number; value: string; options: { value: string; label: string; icon: Icon }[]; onChoose: (value: string) => void }
type Props<T extends string> = { label: string; value: T; options: { value: T; label: string; /** its tooltip, if that says more */ title?: string; icon: Icon; kinds?: Kinds }[]; className?: string; style?: React.CSSProperties; onChange: (value: T) => void }

/** One of a few, as icons side by side in a pill; what each is, its tooltip says */
export function Segmented<T extends string>({ label, value, options, className, style, onChange }: Props<T>) {
  // What marks the one chosen glides to it when another is, and only then: placed within the pill, it goes wherever that goes
  const pill = useRef<HTMLDivElement>(null), spot = useRef<HTMLSpanElement>(null), placed = useRef<T>(undefined)
  useLayoutEffect(() => {
    const place = (glides: boolean) => {
      const on = pill.current?.querySelector<HTMLElement>('[aria-checked=true]'), mark = spot.current!
      mark.style.opacity = on ? '1' : '0'
      if (!on) return
      mark.style.transitionDuration = glides ? '' : '0s'
      mark.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`
      mark.style.width = `${on.offsetWidth}px`
      mark.style.height = `${on.offsetHeight}px`
    }
    place(placed.current !== undefined && placed.current !== value)
    placed.current = value
    let size = ''
    const resized = new ResizeObserver(([e]) => {
      const now = `${e!.contentRect.width} ${e!.contentRect.height}`
      if (size && size !== now) place(false) // (its buttons may be in other lines now)
      size = now
    })
    resized.observe(pill.current!)
    return () => resized.disconnect()
  }, [value, options.length])
  return (
    <div ref={pill} role="radiogroup" aria-label={label} style={style} className={cn('bg-secondary relative flex h-7 shrink-0 items-stretch rounded-full p-0.5', className)}>
      <span ref={spot} aria-hidden className="bg-card ease-out-soft absolute top-0 left-0 rounded-full shadow-sm transition-[transform,width,height,opacity] duration-300 motion-reduce:transition-none" />
      {options.map(({ value: each, label: text, title = text, icon: Icon, kinds }, i) => {
        const button = (
        <button
          key={each} type="button" role="radio" aria-checked={each === value} aria-label={text} title={title} tabIndex={each === value ? 0 : -1}
          onClick={kinds ? undefined : () => onChange(each)}
          onKeyDown={(e) => {
            const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
            if (!way) return
            e.preventDefault()
            const next = (i + way + options.length) % options.length
            onChange(options[next]!.value)
            e.currentTarget.parentElement!.querySelectorAll<HTMLElement>('[role=radio]')[next]!.focus()
          }}
          className={cn('focus-visible:ring-ring relative grid min-h-6 w-8 place-items-center rounded-full transition-colors duration-200 outline-none focus-visible:ring-2', each === value ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}
        >
          <Icon className="relative size-3.5" />
          {kinds && <span aria-hidden className="absolute right-1 bottom-1 border-[2.5px] border-transparent border-r-current border-b-current opacity-60" />}
        </button>
        )
        return kinds ? <Pulled key={each} kinds={kinds} on={each === value} onChange={() => onChange(each)}>{button}</Pulled> : button
      })}
    </div>
  )
}

function Pulled({ kinds: { label, across, value, options, onChoose }, on, onChange, children }: { kinds: Kinds; on: boolean; onChange: () => void; children: React.ReactElement<React.ComponentProps<'button'>> }) {
  const [open, setOpen] = useState(false), [under, setUnder] = useState<string | null>(null), list = useRef<HTMLDivElement>(null), stop = useRef<() => void>(undefined), timer = useRef(0), byHand = useRef(false)
  useEffect(() => () => {
    stop.current?.()
    clearTimeout(timer.current)
  }, [])
  const at = (x: number, y: number) => document.elementsFromPoint(x, y).map((e) => e.closest<HTMLElement>('[data-kind]')).find((e) => e && list.current?.contains(e))?.dataset.kind ?? null
  function down(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return
    const was = open, button = e.currentTarget
    byHand.current = true
    e.preventDefault()
    button.focus({ preventScroll: true })
    setUnder(null)
    let long = false
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { long = true; setOpen(true) }, 380)
    stop.current?.()
    stop.current = press({ button: 0, clientX: e.clientX, clientY: e.clientY, pointerType: 'mouse' }, {
      slack: 5,
      start: () => setOpen(true),
      move: ({ x, y }) => setUnder(at(x, y)),
      click: () => {
        if (long) return // (it stays, to be clicked in)
        if (was) setOpen(false)
        else onChange() // (the one chosen too: what that means is up to whoever has it)
      },
      drop: ({ x, y }) => {
        const chosen = at(x, y), r = button.getBoundingClientRect()
        if (chosen) onChoose(chosen)
        // (let go of where it was pressed, it stays)
        if (chosen || x < r.left || x > r.right || y < r.top || y > r.bottom) setOpen(false)
      },
      end: () => {
        clearTimeout(timer.current)
        setUnder(null)
      },
    })
  }
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        {cloneElement(children, {
          ...{ 'data-pulled': '' }, 'aria-haspopup': 'dialog', 'aria-expanded': open, onPointerDown: down,
          onKeyDown: (e) => {
            byHand.current = false
            if (e.key !== 'ArrowDown' && e.key !== 'Enter' && e.key !== ' ') return children.props.onKeyDown?.(e)
            e.preventDefault()
            if (e.key === 'ArrowDown' || on) setOpen(true)
            else onChange()
          },
        })}
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          ref={list} role="dialog" aria-label={label} align="start" sideOffset={6} collisionPadding={8} onOpenAutoFocus={(e) => { if (byHand.current) e.preventDefault() }} onCloseAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => { if ((e.detail.originalEvent.target as Element).closest('[data-pulled]')) e.preventDefault() }}
          className="bg-popover data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 grid origin-(--radix-popover-content-transform-origin) gap-1 rounded-lg border p-1.5 shadow-lg outline-none"
          style={{ gridTemplateColumns: `repeat(${across}, auto)` }}
        >
          {options.map(({ value: each, label: name, icon: Icon }) => (
            <button
              key={each} type="button" data-kind={each} aria-label={name} title={across > 1 ? name : undefined} aria-pressed={value === each}
              onClick={() => {
                onChoose(each)
                setOpen(false)
              }}
              className={cn(
                'focus-visible:ring-ring/50 hover:bg-accent flex h-9 items-center gap-2.5 rounded-md text-sm transition-colors duration-150 outline-none focus-visible:ring-3', across > 1 ? 'w-9 justify-center' : 'px-2.5',
                value === each && 'bg-selected text-primary hover:bg-selected', under === each && (value === each ? 'ring-primary/50 ring-2' : 'bg-accent'),
              )}
            >
              <Icon className="size-4.5" />{across === 1 && name}
            </button>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
