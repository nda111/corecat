import { cn } from 'cn'
import { ChevronDown, ChevronUp, Minus, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { RollingNumber } from './rolling-number'

type Props = Omit<ComponentProps<'input'>, 'type' | 'value' | 'onChange'> & {
  value: number; min?: number; max?: number; step?: number; label: string; onChange: (value: number) => void
  /** 'arrows' (default): typed, with up and down arrows on its right; 'stepper': −, the number, + (not typed) */
  look?: 'arrows' | 'stepper'
  /** what its − and + say, for a screen reader and a tip (stepper) */
  less?: string
  more?: string
}

/**
 * A number typed, or stepped up and down by its arrows or − and + (held, on and on), or the keys (↑↓, Page Up and Down). Stepped, it
 * rolls, as an odometer: a bigger number comes up from below, pushing the last one up; a smaller one from above. Typed, it doesn't.
 */
export function NumberInput({ value, min = -Infinity, max = Infinity, step = 1, label, disabled, className, onChange, look = 'arrows', less = '−', more = '+', ...rest }: Props) {
  const timer = useRef(0), now = useRef(value)
  now.current = value
  // (stepped just now: it rolls, over the box's own text, which is hidden meanwhile)
  const [rolling, setRolling] = useState(false)
  const rolled = useRef(0)
  useEffect(() => () => { clearTimeout(rolled.current); clearTimeout(timer.current) }, [])
  const digits = String(step).split('.')[1]?.length ?? 0, fit = (v: number) => Math.max(min, Math.min(max, Number(v.toFixed(digits))))
  const by = (k: number) => {
    const next = fit((Number.isFinite(now.current) ? now.current : 0) + k * step)
    if (next === now.current) return
    setRolling(true)
    clearTimeout(rolled.current)
    rolled.current = window.setTimeout(() => setRolling(false), 400)
    onChange((now.current = next))
  }
  const hold = (k: number) => {
    by(k)
    const again = (wait: number) => { timer.current = window.setTimeout(() => { by(k); again(60) }, wait) }
    again(400)
    const stop = () => clearTimeout(timer.current)
    window.addEventListener('pointerup', stop, { once: true })
    window.addEventListener('pointercancel', stop, { once: true })
  }
  const press = (k: number) => (e: React.PointerEvent) => { if (e.button === 0) { e.preventDefault(); hold(k) } }
  const keys = (e: React.KeyboardEvent) => { const k = { ArrowUp: 1, ArrowDown: -1, ArrowRight: look === 'stepper' ? 1 : 0, ArrowLeft: look === 'stepper' ? -1 : 0, PageUp: 10, PageDown: -10 }[e.key]; if (k) { e.preventDefault(); by(k) } }
  const aria = { role: 'spinbutton', 'aria-label': label, 'aria-valuenow': Number.isFinite(value) ? value : undefined, 'aria-valuemin': Number.isFinite(min) ? min : undefined, 'aria-valuemax': Number.isFinite(max) ? max : undefined } as const

  if (look === 'stepper') {
    const button = 'text-muted-foreground hover:bg-accent hover:text-foreground grid size-7 shrink-0 place-items-center rounded-md transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40'
    return (
      <span className={cn('inline-flex items-center gap-0.5', disabled && 'opacity-50', className)} data-number-input="stepper">
        <button type="button" tabIndex={-1} aria-label={less} title={less} disabled={disabled || value <= min} className={button} onPointerDown={press(-1)}><Minus className="size-3.5" /></button>
        <span
          {...aria} tabIndex={disabled ? -1 : 0} onKeyDown={keys}
          className="focus-visible:ring-ring/50 min-w-[2ch] rounded-sm px-0.5 text-center text-sm outline-none focus-visible:ring-[3px]"
        >
          <RollingNumber value={value} />
        </span>
        <button type="button" tabIndex={-1} aria-label={more} title={more} disabled={disabled || value >= max} className={button} onPointerDown={press(1)}><Plus className="size-3.5" /></button>
      </span>
    )
  }

  const arrow = 'text-muted-foreground hover:bg-accent hover:text-foreground grid flex-1 place-items-center px-1 transition-colors duration-150 disabled:pointer-events-none'
  return (
    <span data-number-input="arrows" className={cn('border-input focus-within:border-ring focus-within:ring-ring/50 inline-flex h-8 items-stretch overflow-hidden rounded-md border bg-transparent shadow-xs transition-[color,box-shadow] focus-within:ring-[3px] dark:bg-input/30', disabled && 'opacity-50', className)}>
      <span className="relative flex min-w-0 flex-1">
        <input
          {...rest} {...aria} type="text" inputMode="decimal" disabled={disabled}
          value={Number.isFinite(value) ? value : ''} className={cn('min-w-0 flex-1 bg-transparent px-2 text-sm tabular-nums outline-none', rolling && 'text-transparent')}
          onChange={(e) => { setRolling(false); const v = parseFloat(e.target.value.replace(',', '.')); if (Number.isFinite(v)) onChange(fit(v)); else if (!e.target.value.trim()) onChange(NaN) }}
          onKeyDown={keys}
        />
        {/* (what rolls, just where the box's own text is) */}
        <span aria-hidden className={cn('pointer-events-none absolute inset-y-0 left-0 flex items-center px-2 text-sm', !rolling && 'invisible')}>
          <RollingNumber value={value} />
        </span>
      </span>
      <span className="border-input flex w-5 shrink-0 flex-col border-l">
        <button type="button" tabIndex={-1} aria-label={more} disabled={disabled || value >= max} className={arrow} onPointerDown={press(1)}><ChevronUp className="size-3" /></button>
        <button type="button" tabIndex={-1} aria-label={less} disabled={disabled || value <= min} className={cn(arrow, 'border-input border-t')} onPointerDown={press(-1)}><ChevronDown className="size-3" /></button>
      </span>
    </span>
  )
}
