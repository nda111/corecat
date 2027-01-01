import { cn } from 'cn'
import { motion } from 'motion/react'
import { useRef, useState, type ComponentProps } from 'react'
import { transitions } from '../motion'
import { Button } from './button'
import { Input } from './input'
import { useRefs } from '../lib/refs'

/** A password, as dots or as it is: the one fades into the other, and the eye has a line through it, or not */
export function PasswordInput({ text, className, ref, ...props }: ComponentProps<typeof Input> & { text: { show: string; hide: string } }) {
  const [seen, setSeen] = useState(false), [last, setLast] = useState<{ said: string; n: number } | null>(null), field = useRef<HTMLInputElement>(null), label = seen ? text.hide : text.show
  const both = useRefs(field, ref) // (the caller's too: React 19's ref is a prop)
  return (
    <span className="relative block">
      {/* (not one for the browser to keep, or to fill in) */}
      <Input {...props} ref={both} type={seen ? 'text' : 'password'} autoComplete="new-password" spellCheck={false} className={cn('pr-9', last && 'animate-[password-in_.24s_ease-out]', className)} />
      {/* what it looked like before, going */}
      {last && (
        <span key={last.n} aria-hidden onAnimationEnd={() => setLast(null)} className="pointer-events-none animate-[password-out_.24s_ease-out_forwards] absolute inset-y-0 right-9 left-[13px] flex items-center overflow-hidden text-sm whitespace-pre">
          {last.said}
        </span>
      )}
      <Button
        type="button" variant="ghost" size="icon-xs" className="text-muted-foreground absolute top-1/2 right-1.5 -translate-y-1/2" aria-label={label} title={label} aria-pressed={seen}
        onClick={() => {
          const said = field.current!.value
          if (said) setLast((now) => ({ said: seen ? said : '•'.repeat([...said].length), n: (now?.n ?? 0) + 1 }))
          setSeen(!seen)
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-3.5!">
          <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" /><circle cx="12" cy="12" r="3" />
          {/* (with a little room around it, so it's seen to be in front) */}
          <motion.path d="M4 4l16 16" stroke="var(--background)" strokeWidth={5} strokeLinecap="butt" initial={false} animate={{ pathLength: seen ? 0 : 1 }} transition={transitions.base} />
          <motion.path d="M4 4l16 16" initial={false} animate={{ pathLength: seen ? 0 : 1, opacity: seen ? 0 : 1 }} transition={{ ...transitions.base, opacity: { duration: 0.1, delay: seen ? 0.2 : 0 } }} />
        </svg>
      </Button>
    </span>
  )
}
