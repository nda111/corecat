import { cn } from 'cn'
import { useLayoutEffect, useRef, useState } from 'react'

type Props = {
  value: string
  /** what it is, for a screen reader */
  label: string
  /** its tooltip, if it needs one */
  tip?: string
  /** shown after it, not edited */
  suffix?: string
  numeric?: boolean
  className?: string
  /** being edited from the start, as when put in place of plain text; `onDone`: however that ended */
  autoFocus?: boolean
  onDone?: () => void
  /** (trimmed; not called when empty or as it was) */
  onCommit: (value: string) => void
}

/**
 * Text that can be edited in place. Enter or leaving it keeps what was typed, Escape doesn't.
 * (A field all along, looking like text until it's used: so nothing is swapped, and only its frame fades in and out.)
 */
export function EditableText({ value, label, tip, suffix, numeric, className, autoFocus, onDone, onCommit }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const dropped = useRef(false)
  const frame = useRef<HTMLSpanElement>(null)
  // (put in place of plain text, it looks like that at first, and its frame fades in)
  useLayoutEffect(() => {
    if (!autoFocus || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    frame.current!.animate([{ borderColor: 'transparent', backgroundColor: 'transparent', boxShadow: '0 0 0 3px transparent' }, {}], { duration: 220, easing: 'ease-out' })
  }, [])
  return (
    <span
      ref={frame} title={tip}
      className={cn(
        'ease-out-soft hover:border-input hover:bg-card focus-within:border-ring! focus-within:bg-card focus-within:ring-ring/25 inline-flex items-center rounded-md border border-transparent px-1.5 py-0.5 ring-3 ring-transparent transition-[color,background-color,border-color,box-shadow] duration-200',
        className,
      )}
    >
      <input
        autoFocus={autoFocus} value={draft ?? value} aria-label={label} inputMode={numeric ? 'numeric' : undefined} spellCheck={false} autoComplete="off"
        onPointerDown={(e) => {
          if (document.activeElement === e.currentTarget || e.button !== 0) return
          e.preventDefault() // (a click into it selects it all: the browser would put the caret there after)
          e.currentTarget.focus()
        }}
        onFocus={(e) => {
          dropped.current = false
          setDraft(value)
          e.target.select()
        }}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return // (Enter ends a Hangul syllable first)
          if (e.key === 'Escape') dropped.current = true
          if (e.key === 'Enter' || e.key === 'Escape') {
            e.stopPropagation()
            e.currentTarget.blur()
          }
        }}
        onBlur={() => {
          const typed = (draft ?? '').trim()
          if (!dropped.current && typed && typed !== value) onCommit(typed)
          setDraft(null)
          onDone?.()
        }}
        className="field-sizing-content max-w-full min-w-4 cursor-text bg-transparent text-ellipsis outline-none"
      />
      {suffix}
    </span>
  )
}
