import { cn } from 'cn'
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { press } from '../lib/press'

/** Where it is, in parts of what it's on (0 to 1) */
export type Frame = { left: number; top: number; width: number; height: number }

type Props = {
  value: Frame
  onChange: (value: Frame) => void
  /** how small it may be */
  min?: { width: number; height: number }
  label: string
  /** said beside it while it's dragged, and with the pointer on it */
  note?: string
  /** it's changed from elsewhere: it glides there */
  glides?: boolean
  /** being dragged: the spot of it that is (in parts, as `value`), and the pointer on the screen; null: no longer */
  onDrag?: (spot: { at: { x: number; y: number }; pointer: { x: number; y: number }; width: number } | null) => void
  className?: string
}

const SIDES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] as const
const CURSORS = ['cursor-nwse-resize', 'cursor-ns-resize', 'cursor-nesw-resize', 'cursor-ew-resize'] as const
const clamp = (n: number, from: number, to: number) => Math.max(from, Math.min(to, n))

/**
 * A frame to choose part of something with: put in a box (`relative`) as big as that, outside of it all is dimmed. Its edges and
 * corners are dragged, and within it all of it; from outside, or while it's around everything, a new one is drawn. By keys:
 * arrows move it, with Shift its lower right corner.
 */
export function SelectionFrame({ value, onChange, min = { width: 0.05, height: 0.05 }, label, note, glides, onDrag, className }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const group = useRef<HTMLDivElement>(null)
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  const latest = useRef(onChange)
  useEffect(() => { latest.current = onChange })

  const whole = value.width > 0.999 && value.height > 0.999
  const right = value.left + value.width, bottom = value.top + value.height

  function drag(e: PointerEvent, how: readonly [number, number] | 'move' | 'new') {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    group.current!.focus({ preventScroll: true }) // (what keys are pressed next is for this)
    const area = box.current!.getBoundingClientRect()
    const at = (x: number, y: number) => [clamp((x - area.left) / area.width, 0, 1), clamp((y - area.top) / area.height, 0, 1)] as const
    const [fromX, fromY] = at(e.clientX, e.clientY), scrolled = () => box.current!.getBoundingClientRect().top - area.top
    let last = ''
    stop.current?.()
    stop.current = press(e, {
      slack: how === 'new' ? 4 : 1,
      move: ({ x, y }) => {
        const [nowX, nowY] = at(x, y - scrolled()), dx = nowX - fromX, dy = nowY - fromY
        let next: Frame
        if (how === 'move') next = { ...value, left: clamp(value.left + dx, 0, 1 - value.width), top: clamp(value.top + dy, 0, 1 - value.height) }
        else if (how === 'new') {
          const width = Math.max(min.width, Math.abs(dx)), height = Math.max(min.height, Math.abs(dy))
          next = { width, height, left: clamp(dx < 0 ? fromX - width : fromX, 0, 1 - width), top: clamp(dy < 0 ? fromY - height : fromY, 0, 1 - height) }
        } else {
          const [h, v] = how
          const l = h < 0 ? clamp(value.left + dx, 0, right - min.width) : value.left, r = h > 0 ? clamp(right + dx, value.left + min.width, 1) : right
          const t = v < 0 ? clamp(value.top + dy, 0, bottom - min.height) : value.top, b = v > 0 ? clamp(bottom + dy, value.top + min.height, 1) : bottom
          next = { left: l, top: t, width: r - l, height: b - t }
        }
        const [h, v] = typeof how === 'string' ? [0, 0] : how
        const spot = { x: h < 0 ? next.left : h > 0 ? next.left + next.width : nowX, y: v < 0 ? next.top : v > 0 ? next.top + next.height : nowY }
        if (last !== `${x} ${y}`) onDrag?.({ at: spot, pointer: { x, y }, width: area.width })
        if (last === `${x} ${y}`) return
        last = `${x} ${y}`
        latest.current(next)
      },
      end: () => {
        delete box.current?.dataset.held
        onDrag?.(null)
      },
      start: () => { box.current!.dataset.held = '' },
    })
  }
  function keys(e: KeyboardEvent) {
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (!way) return
    e.preventDefault()
    e.stopPropagation()
    const [dx, dy] = way.map((w) => w * 0.01) as [number, number]
    onChange(e.shiftKey
      ? { ...value, width: clamp(value.width + dx, min.width, 1 - value.left), height: clamp(value.height + dy, min.height, 1 - value.top) }
      : { ...value, left: clamp(value.left + dx, 0, 1 - value.width), top: clamp(value.top + dy, 0, 1 - value.height) })
  }
  const part = (n: number) => `${n * 100}%`
  const place = { left: part(value.left), top: part(value.top), width: part(value.width), height: part(value.height) }
  const gliding = glides && 'ease-out-soft transition-[left,top,width,height] duration-[420ms]'
  return (
    <div ref={box} data-frame className={cn('group/frame absolute inset-0 cursor-crosshair touch-none select-none', className)} onPointerDown={(e) => drag(e, 'new')}>
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className={cn('absolute shadow-[0_0_0_100vmax_rgb(0_0_0/.45)]', gliding)} style={place} />
      </div>
      <div
        ref={group} role="group" tabIndex={0} aria-label={label} onKeyDown={keys} onPointerDown={(e) => drag(e, whole ? 'new' : 'move')}
        className={cn('border-primary focus-visible:ring-primary/30 absolute border-[1.5px] outline-none focus-visible:ring-4', whole ? 'cursor-crosshair' : 'cursor-move', gliding)}
        style={place}
      >
        {SIDES.map(([h, v], i) => (
          <span
            key={i} data-handle={`${h} ${v}`} onPointerDown={(e) => drag(e, [h, v])}
            className={cn(
              'after:bg-primary after:ease-out-soft absolute grid -translate-1/2 place-items-center after:rounded-full after:ring-2 after:ring-white after:transition-transform after:duration-200 hover:after:scale-125', CURSORS[i % 4],
              h && v ? 'z-10 size-5 after:size-2.5' : h ? 'h-full w-3 after:h-6 after:w-1' : 'h-3 w-full after:h-1 after:w-6',
            )}
            style={{ left: part((h + 1) / 2), top: part((v + 1) / 2) }}
          />
        ))}
        {note && (
          <span className="bg-primary text-primary-foreground pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap tabular-nums opacity-0 transition-opacity duration-200 group-hover/frame:opacity-100 group-data-held/frame:opacity-100">{note}</span>
        )}
      </div>
    </div>
  )
}
