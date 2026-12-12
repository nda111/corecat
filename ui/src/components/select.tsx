import { cn } from 'cn'
import { ChevronDown } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { transitions } from '../motion'
import { ChoiceMenu } from './choice-menu'

/** A word that changes: one fades into the next, and the room it takes goes along */
export function ChangingWord({ text, className }: { text: string; className?: string }) {
  const measure = useRef<HTMLSpanElement>(null), [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const seen = new ResizeObserver(() => { if (measure.current) setWidth(measure.current.offsetWidth + 1) })
    seen.observe(measure.current!)
    setWidth(measure.current!.offsetWidth + 1)
    return () => seen.disconnect()
  }, [text])
  return (
    <motion.span initial={false} animate={width === null ? undefined : { width }} transition={transitions.base} className={cn('relative inline-grid max-w-full overflow-hidden whitespace-nowrap *:[grid-area:1/1]', className)}>
      <span ref={measure} aria-hidden className="invisible w-max">{text}</span>
      <AnimatePresence initial={false}><motion.span key={text} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base} className="truncate">{text}</motion.span></AnimatePresence>
    </motion.span>
  )
}

type Props<T extends string> = { label: string; value: T; options: { value: T; label: string; group?: string }[]; onChange: (value: T) => void; className?: string }
/** One of several, in a field: it shows which, and opens to the others */
export function Select<T extends string>({ label, value, options, onChange, className }: Props<T>) {
  return (
    <ChoiceMenu label={label} value={value} options={options} side="bottom" onChange={onChange}>
      <button
        type="button" aria-label={label}
        className={cn('group/select border-input bg-card hover:border-primary/45 hover:bg-selected/40 data-[state=open]:border-primary data-[state=open]:bg-selected/60 data-[state=open]:text-primary focus-visible:ring-ring/50 inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border pr-1.5 pl-2.5 text-xs font-medium shadow-xs transition-colors duration-200 outline-none focus-visible:ring-3', className)}
      >
        <ChangingWord text={options.find((o) => o.value === value)?.label ?? ''} />
        <ChevronDown className="text-muted-foreground ease-out-soft group-data-[state=open]/select:text-primary size-3.5 shrink-0 transition-[rotate,color] duration-200 group-data-[state=open]/select:rotate-180" />
      </button>
    </ChoiceMenu>
  )
}
