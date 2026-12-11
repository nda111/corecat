import { cn } from 'cn'
import { RotateCcw } from 'lucide-react'
import { Button } from './button'
import { EditableText } from './editable-text'
import { Slider } from './slider'

type Props = {
  zoom: number
  min: number
  max: number
  /** what it's the size of */
  label: string
  /** what the number is, and the button back to 100% */
  text: { zoom: string; reset: string }
  className?: string
  onChange: (zoom: number) => void
}

/** A zoom in percent: a slider, the number (clicked to type one), and back to 100% */
export function ZoomControl({ zoom, min, max, label, text, className, onChange }: Props) {
  return (
    <div role="group" aria-label={label} className={cn('flex min-w-0 items-center gap-1', className)}>
      <Slider value={zoom} min={min} max={max} step={10} label={label} className="mr-1.5 w-40 min-w-0 shrink" onChange={onChange} />
      <EditableText
        value={String(zoom)} suffix="%" label={text.zoom} tip={text.zoom} numeric className="shrink-0 tabular-nums"
        onCommit={(typed) => {
          const number = Math.round(parseFloat(typed)) // ("150%" too)
          if (Number.isFinite(number)) onChange(Math.max(min, Math.min(max, number)))
        }}
      />
      <Button variant="ghost" size="icon-xs" aria-label={text.reset} title={text.reset} disabled={zoom === 100} onClick={() => onChange(100)}>
        <RotateCcw />
      </Button>
    </div>
  )
}
