import { cn } from 'cn'
import { Ban, Check, ChevronLeft } from 'lucide-react'
import { motion } from 'motion/react'
import { Popover } from 'radix-ui'
import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { fromHsv, toHsv, type Hsv } from '../lib/color'
import { press } from '../lib/press'
import { transitions } from '../motion'
import { Button } from './button'
import { Input } from './input'
import { Sizes } from './sizes'

// Rows of light to dark, a column for each hue
export const PALETTE = [
  ['#ffffff', '#ffb3ad', '#ffd199', '#fff08a', '#b7e8b0', '#a5e3e6', '#a9cdfb', '#d3bdf7', '#f8bcdc'],
  ['#c4c4c4', '#f2695f', '#f79a3b', '#ffd83b', '#62c25a', '#35b5bb', '#4a90e2', '#9a6ae0', '#e664a7'],
  ['#777777', '#c0322b', '#c96a10', '#c79a00', '#2f8a34', '#157d83', '#2459a8', '#6639b0', '#b02f74'],
  ['#111111', '#7a1712', '#7d3f06', '#755a00', '#185019', '#094a4e', '#12346a', '#3d1d70', '#6d1645'],
]
const RAINBOW = 'conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)'

/** What each thing in it is called */
export type ColorText = { custom: string; back: string; hue: string; saturation: string; brightness: string }
type Props<T extends string | null> = {
  /** null: none */
  value: T
  onChange: (color: string | T) => void
  /** the one it has to begin with (null: none, say), first among them */
  preset: { color: T; label: string }
  /** being chosen: it changes from moment to moment, until onChange tells which it is (null: no longer) */
  onLive?: (color: string | null) => void
  label: string
  text: ColorText
  /** what's on its button, rather than a spot of the colour */
  icon?: ComponentType<{ className?: string }>
  className?: string
}

const chip = 'ease-out-soft focus-visible:ring-ring relative grid size-5 place-items-center overflow-hidden rounded-full ring-1 ring-black/15 transition-transform duration-150 outline-none hover:scale-120 focus-visible:ring-2'

/** A colour: a spot of it opens a palette; in its corner, the one to begin with and a rainbow, behind which any other is mixed */
export function ColorPicker<T extends string | null>({ value, onChange, preset, onLive, label, text, icon: Icon, className }: Props<T>) {
  const [open, setOpen] = useState(false), [mixing, setMixing] = useState(false), [typed, setTyped] = useState<string | null>(null)
  const [live, setLive] = useState<string | null>(null), shown = live ?? value, spot = { background: shown ?? 'transparent' }
  const choose = (color: string | T, done = true) => {
    onChange(color)
    if (done) setOpen(false)
  }
  const none = <Ban className="text-muted-foreground size-3.5" />
  return (
    <Popover.Root
      open={open}
      onOpenChange={(now) => {
        setOpen(now)
        setTyped(null)
        if (now) setMixing(false)
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button" data-color={value ?? 'none'} aria-label={`${label}: ${value ?? preset.label}`} title={label}
          className={cn('border-input ease-out-soft focus-visible:ring-ring/50 hover:border-primary/60 flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-md border px-1.5 transition-[border-color,scale] duration-200 outline-none hover:scale-105 focus-visible:ring-3', className)}
        >
          {Icon && <Icon className="size-3.5" />}
          <span className="grid size-4.5 place-items-center rounded-full ring-1 ring-black/15 transition-colors duration-200" style={spot}>{shown ? null : none}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          role="dialog" aria-label={label} data-palette sideOffset={6} collisionPadding={8}
          className="bg-popover data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 w-[252px] origin-(--radix-popover-content-transform-origin) rounded-lg border p-3 shadow-lg outline-none"
        >
          <Sizes>
            <motion.div key={mixing ? 'mix' : 'palette'} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={transitions.fast}>
              {mixing ? (
                <Mixer
                  value={value ?? '#e60000'} text={text} onBack={() => setMixing(false)}
                  onLive={(color) => {
                    setLive(color)
                    onLive?.(color)
                  }}
                  onChange={(color) => {
                    setLive(null)
                    choose(color, false)
                  }}
                />
              ) : (
                <>
                  <div className="mb-2.5 flex gap-1.5 border-b pb-2.5">
                    <button type="button" aria-label={preset.label} aria-pressed={value === preset.color} onClick={() => choose(preset.color)} className="hover:bg-accent focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-xs transition-colors duration-200 outline-none focus-visible:ring-3">
                      <span className={chip} style={{ background: preset.color ?? 'transparent' }}>{preset.color ? value === preset.color && <Mark /> : none}</span> <span className="truncate">{preset.label}</span>
                    </button>
                    <button type="button" aria-label={text.custom} onClick={() => setMixing(true)} className="hover:bg-accent focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-xs transition-colors duration-200 outline-none focus-visible:ring-3">
                      <span className={chip} style={{ background: RAINBOW }} /> <span className="truncate">{text.custom}</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-9 gap-1.5">
                    {PALETTE.flat().map((color) => (
                      <button key={color} type="button" aria-label={color} aria-pressed={color === value?.toLowerCase()} style={{ background: color }} onClick={() => choose(color)} className={chip}>
                        {color === value?.toLowerCase() && <Mark />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </motion.div>
          </Sizes>
          <Input
            aria-label={label} value={typed ?? shown ?? ''} placeholder="#" spellCheck={false} className="mt-3 h-8 font-mono text-xs"
            onChange={(e) => {
              setTyped(e.target.value)
              const hex = /^#?([\da-f]{6})$/i.exec(e.target.value.trim())?.[1]
              if (hex) onChange(`#${hex.toLowerCase()}`)
            }}
            onBlur={() => setTyped(null)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              setOpen(false)
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

const Mark = () => <Check className="size-3 text-white mix-blend-difference" strokeWidth={3} />

/** Mixing one: its hue all around, and beside that how much of it there is and how bright */
function Mixer({ value, text, onLive, onChange, onBack }: { value: string; text: ColorText; onLive: (color: string | null) => void; onChange: (color: string) => void; onBack: () => void }) {
  const [hsv, set] = useState(() => toHsv(value)), color = fromHsv(hsv)
  // (typed meanwhile: that. A grey has no hue, black no saturation either: they stay as they were)
  const [was, setWas] = useState(value)
  if (was !== value) {
    setWas(value)
    if (value !== color) set(toHsv(value))
  }
  const now = useRef(hsv), stop = useRef<() => void>(undefined), held = useRef(false), tell = useRef(onLive)
  useEffect(() => { tell.current = onLive })
  useEffect(() => () => {
    stop.current?.()
    if (held.current) tell.current(null)
  }, [])
  const to = (part: Partial<Hsv>) => {
    now.current = { ...now.current, ...part }
    set(now.current)
    return fromHsv(now.current)
  }
  const drag = (e: PointerEvent<HTMLElement>, read: (x: number, y: number) => Partial<Hsv>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    now.current = hsv
    held.current = true
    let last = to(read(e.clientX, e.clientY))
    onLive(last)
    stop.current?.()
    stop.current = press(e, {
      slack: 0,
      move: ({ x, y }) => {
        const next = to(read(x, y))
        if (next !== last) onLive(last = next)
      },
      end: () => {
        held.current = false
        onLive(null)
        onChange(last)
      },
    })
  }
  const keys = (part: keyof Hsv, most: number, step: number) => ({
    onKeyDown: (e: KeyboardEvent) => {
      const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
      if (!way) return
      e.preventDefault()
      e.stopPropagation()
      now.current = hsv
      const next = hsv[part] + way * step * (e.shiftKey ? 10 : 1)
      onChange(to({ [part]: part === 'h' ? (next + most) % most : Math.max(0, Math.min(most, next)) }))
    },
  })
  const track = (part: 's' | 'v', label: string, from: string, full: string) => (
    <div
      role="slider" tabIndex={0} aria-orientation="vertical" aria-label={label} title={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv[part] * 100)} data-track={part} {...keys(part, 1, 0.01)}
      onPointerDown={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        drag(e, (_, y) => ({ [part]: Math.max(0, Math.min(1, 1 - (y - box.top) / box.height)) }))
      }}
      className="focus-visible:ring-ring/50 relative w-5 cursor-ns-resize touch-none rounded-full ring-1 ring-black/15 outline-none focus-visible:ring-3" style={{ background: `linear-gradient(to top, ${from}, ${full})` }}
    >
      <Knob style={{ left: '50%', top: `${(1 - hsv[part]) * 100}%`, background: color }} />
    </div>
  )
  const a = (hsv.h * Math.PI) / 180
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-1 border-b pb-2 text-xs"><Button type="button" variant="ghost" size="icon-xs" aria-label={text.back} title={text.back} onClick={onBack}><ChevronLeft /></Button> {text.custom}</div>
      <div className="flex justify-between gap-3 px-1">
        <div
          role="slider" tabIndex={0} aria-label={text.hue} title={text.hue} aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round(hsv.h)} data-track="h" {...keys('h', 360, 1)}
          onPointerDown={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            // (from the top, clockwise)
            drag(e, (x, y) => ({ h: ((Math.atan2(x - box.left - box.width / 2, box.top + box.height / 2 - y) * 180) / Math.PI + 360) % 360 }))
          }}
          className="focus-visible:ring-ring/50 relative size-36 shrink-0 cursor-crosshair touch-none rounded-full ring-1 ring-black/15 outline-none focus-visible:ring-3" style={{ background: RAINBOW }}
        >
          <span aria-hidden className="border-popover absolute inset-7 rounded-full border-4" style={{ background: color }} />
          <Knob style={{ left: `${50 + 40 * Math.sin(a)}%`, top: `${50 - 40 * Math.cos(a)}%`, background: fromHsv({ h: hsv.h, s: 1, v: 1 }) }} />
        </div>
        {track('s', text.saturation, fromHsv({ ...hsv, s: 0 }), fromHsv({ ...hsv, s: 1 }))}
        {track('v', text.brightness, '#000', fromHsv({ ...hsv, v: 1 }))}
      </div>
    </div>
  )
}

const Knob = ({ style }: { style: CSSProperties }) => <span aria-hidden className="pointer-events-none absolute size-4 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/.35),0_1px_3px_rgb(0_0_0/.4)]" style={style} />
