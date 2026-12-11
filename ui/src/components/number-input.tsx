import { cn } from 'cn'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useRef, type ComponentProps } from 'react'

type Props = Omit<ComponentProps<'input'>, 'type' | 'value' | 'onChange'> & { value: number; min?: number; max?: number; step?: number; label: string; onChange: (value: number) => void }

/** A number typed, or stepped up and down by its arrows (held, on and on), or the keys */
export function NumberInput({ value, min = -Infinity, max = Infinity, step = 1, label, disabled, className, onChange, ...rest }: Props) {
  const timer = useRef(0), now = useRef(value)
  now.current = value
  const digits = String(step).split('.')[1]?.length ?? 0, fit = (v: number) => Math.max(min, Math.min(max, Number(v.toFixed(digits))))
  const by = (k: number) => onChange((now.current = fit((Number.isFinite(now.current) ? now.current : 0) + k * step)))
  const hold = (k: number) => {
    by(k)
    const again = (wait: number) => { timer.current = window.setTimeout(() => { by(k); again(60) }, wait) }
    again(400)
    window.addEventListener('pointerup', () => clearTimeout(timer.current), { once: true })
  }
  const arrow = 'text-muted-foreground hover:bg-accent hover:text-foreground grid flex-1 place-items-center px-1 transition-colors duration-150 disabled:pointer-events-none'
  return (
    <span className={cn('border-input focus-within:border-ring focus-within:ring-ring/50 inline-flex h-8 items-stretch overflow-hidden rounded-md border bg-transparent shadow-xs transition-[color,box-shadow] focus-within:ring-[3px] dark:bg-input/30', disabled && 'opacity-50', className)}>
      <input
        {...rest} type="text" inputMode="decimal" aria-label={label} role="spinbutton" aria-valuenow={value} aria-valuemin={Number.isFinite(min) ? min : undefined} aria-valuemax={Number.isFinite(max) ? max : undefined} disabled={disabled}
        value={Number.isFinite(value) ? value : ''} className="min-w-0 flex-1 bg-transparent px-2 text-sm tabular-nums outline-none"
        onChange={(e) => { const v = parseFloat(e.target.value.replace(',', '.')); if (Number.isFinite(v)) onChange(fit(v)); else if (!e.target.value.trim()) onChange(NaN) }}
        onKeyDown={(e) => { const k = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key]; if (k) { e.preventDefault(); by(k) } }}
      />
      <span className="border-input flex w-5 shrink-0 flex-col border-l">
        <button type="button" tabIndex={-1} aria-label="+" disabled={disabled || value >= max} className={arrow} onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); hold(1) } }}><ChevronUp className="size-3" /></button>
        <button type="button" tabIndex={-1} aria-label="−" disabled={disabled || value <= min} className={cn(arrow, 'border-input border-t')} onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); hold(-1) } }}><ChevronDown className="size-3" /></button>
      </span>
    </span>
  )
}
