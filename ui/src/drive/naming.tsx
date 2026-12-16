// A name in the drive, changed where it is. The letters stay where they are as its box fades in and out round them; a new name takes the
// old one's place letter by letter (those in both go to their new place, the others fade). `drive-name` (styles.css): without
// kerning, so a name in one piece, in the box and in single letters is as wide.
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChangingText } from '../components/changing-text'
import { stillNow, transitions } from '../motion'

export const MAX_NAME = 255
// (as the server has it: storage/store.py)
// eslint-disable-next-line no-control-regex
const BAD = /[\/\\\u0000-\u001f\u007f]/
export const badName = (name: string) => name.length > MAX_NAME || BAD.test(name) || name === '.' || name === '..'

/** Its row in sight in its own list (scrollIntoView would move the page the list is in too, under what's being measured) */
function inSight(el: HTMLElement) {
  const row = el.closest('[data-key]')?.getBoundingClientRect(), list = el.closest<HTMLElement>('[data-scroller]'), view = list?.getBoundingClientRect()
  if (!row || !list || !view) return
  if (row.top < view.top) list.scrollTop += row.top - view.top
  else if (row.bottom > view.bottom) list.scrollTop += row.bottom - view.bottom
}

/** `naming`: its box is open. `onName`: the new name (kept: the box goes; a string: why not, and it stays); `onEnd`: as it was */
export function Name({ text, shown, file, naming, label, className, center, onName, onEnd, children }: {
  text: string; /** as it's shown, if not just that (what was looked for marked) */ shown?: ReactNode; file: boolean; naming: boolean; label: string; className?: string; center?: boolean
  onName: (name: string, how: 'enter' | 'left') => Promise<string | null>; onEnd: () => void; /** after the name, on its line */ children?: ReactNode
}) {
  const [draft, setDraft] = useState(text), [why, setWhy] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null), over = useRef(false)
  // (another name than was drawn last: letter by letter, for a moment; then in one piece again, cut short where there's no room)
  const last = useRef(text), [change, setChange] = useState<{ from: string; to: string; on: boolean } | null>(null)
  useLayoutEffect(() => {
    if (last.current === text) return
    const from = last.current
    last.current = text
    if (stillNow()) return
    setChange({ from, to: text, on: false })
    const go = requestAnimationFrame(() => setChange((c) => c && { ...c, on: true })), done = setTimeout(() => setChange(null), 600)
    return () => { cancelAnimationFrame(go); clearTimeout(done); setChange(null) }
  }, [text])
  useLayoutEffect(() => {
    if (!naming) return
    over.current = false
    setDraft(text); setWhy(null); setBusy(false)
    const el = field.current
    if (!el) return
    el.value = text
    el.focus({ preventScroll: true })
    // (a file's ending isn't in what's picked)
    const dot = file ? text.lastIndexOf('.') : -1
    el.setSelectionRange(0, dot > 0 ? dot : text.length)
    el.scrollLeft = 0
    inSight(el)
  }, [naming])
  useEffect(() => { if (why) inSight(field.current!) }, [why])
  const keep = async (how: 'enter' | 'left') => {
    if (busy || over.current) return
    const name = draft.trim()
    setBusy(true)
    const no = await onName(name, how)
    setBusy(false)
    if (no) { setWhy(no); if (how === 'enter') field.current?.focus() } else over.current = true
  }
  return (
    <span className={cn('grid min-w-0', naming && 'w-full')}>
      <span className={cn('flex min-w-0 items-center gap-1.5', center && 'justify-center')}>
        <span className={cn('drive-name relative grid min-w-0', naming && 'flex-1', className)}>
          <AnimatePresence initial={false}>
            {naming && (
              <motion.span key="box" aria-hidden data-drive-name-box initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={stillNow() ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
                className={cn('corecat-written pointer-events-none absolute -inset-x-1.5 -inset-y-0.5 rounded-md border shadow-xs', why ? 'border-destructive' : 'border-primary')} />
            )}
          </AnimatePresence>
          {naming ? (
            <input ref={field} data-drive-naming data-escapes data-no-pick value={draft} aria-label={label} aria-invalid={!!why} spellCheck={false} autoComplete="off" readOnly={busy}
              onChange={(e) => { setDraft(e.target.value); setWhy(null) }}
              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.nativeEvent.isComposing) return // (Enter ends a Hangul syllable first)
                if (e.key === 'Enter') { e.preventDefault(); void keep('enter') }
                else if (e.key === 'Escape') { e.preventDefault(); over.current = true; onEnd() }
              }}
              // (pressed elsewhere: kept; another window gone to: still being written)
              onBlur={() => { if (document.hasFocus()) void keep('left') }}
              className={cn('relative w-full min-w-0 bg-transparent p-0 [font:inherit] [letter-spacing:inherit] outline-none', center && 'text-center')} />
          ) : (
            <span data-drive-name className={cn('relative truncate', center && 'text-center')}>
              {change ? <ChangingText keeps="letters" text={change.on ? change.to : change.from} /> : shown ?? text}
            </span>
          )}
        </span>
        {!naming && children}
      </span>
      {why && naming && <span role="alert" className="text-destructive pt-1 text-[11px] leading-tight whitespace-normal">{why}</span>}
    </span>
  )
}

/** Where a name's ending begins ('.pdf'), or its end: what's before it is what one writes over */
export const stemOf = (name: string) => { const dot = name.lastIndexOf('.'); return dot > 0 && name.length - dot <= 8 ? dot : name.length }
/** A long name cut in the middle: its beginning and its ending both seen */
export const cut = (name: string, most = 22) => (name.length <= most ? name : `${name.slice(0, Math.ceil(most * 0.6)).trimEnd()}…${name.slice(-Math.floor(most * 0.3)).trimStart()}`)
