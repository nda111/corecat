import { cn } from 'cn'

const THUMB = 12

type Props = { value: number; min: number; max: number; step?: number; label: string; disabled?: boolean; className?: string; onChange: (value: number) => void
  /** let go of (the pointer up, a key up): the value it was left at, for what's costly to do at every step (saving, say) */
  onCommit?: (value: number) => void }

/** A number chosen along a line. (The browser's own range, unseen, takes the pointer and the keys; what's seen lies under it.) */
export function Slider({ value, min, max, step = 1, label, disabled, className, onChange, onCommit }: Props) {
  const at = (Math.max(min, Math.min(max, value)) - min) / (max - min)
  const middle = `calc(${THUMB / 2}px + ${at} * (100% - ${THUMB}px))`
  // (dragged, it's where the pointer is; changed from elsewhere, it glides there)
  const glides = 'group-active/slider:transition-none ease-out-soft duration-200', line = cn('absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full transition-[background-color,width]', glides)
  return (
    <span data-slider title={label} className={cn('group/slider relative block h-5 touch-none', disabled && 'pointer-events-none opacity-60 grayscale', className)}>
      <span aria-hidden className={cn(line, 'bg-muted-foreground/25 group-hover/slider:bg-muted-foreground/45 inset-x-0')} />
      <span aria-hidden className={cn(line, 'bg-primary/45 group-hover/slider:bg-primary/75 left-0')} style={{ width: middle }} />
      <input
        type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label} onChange={(e) => onChange(e.target.valueAsNumber)}
        onPointerUp={(e) => onCommit?.(e.currentTarget.valueAsNumber)} onKeyUp={(e) => onCommit?.(e.currentTarget.valueAsNumber)}
        className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0"
      />
      <span aria-hidden className={cn('pointer-events-none absolute top-1/2 size-0 transition-[left]', glides)} style={{ left: middle }}>
        <span
          className={cn(
            'bg-primary/80 ease-out-soft absolute rounded-full ring-0 ring-transparent transition-[scale,background-color,box-shadow] duration-200',
            'group-hover/slider:bg-primary group-hover/slider:ring-primary/15 group-hover/slider:scale-115 group-hover/slider:ring-4',
            'group-active/slider:ring-primary/25 group-active/slider:scale-125 group-has-focus-visible/slider:ring-primary/30 group-has-focus-visible/slider:ring-4',
          )}
          style={{ width: THUMB, height: THUMB, left: -THUMB / 2, top: -THUMB / 2 }}
        />
      </span>
    </span>
  )
}
