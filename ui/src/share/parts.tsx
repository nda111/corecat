// The small pieces: someone's photo or letter, a root's symbol, "3 minutes ago", what was found marked; the mailbox's badge, the heading's
// people button and the role chip beside it.
import { AnimatePresence, motion } from 'motion/react'
import { Mail as MailSym, Users } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { Avatar as Person_ } from '../components/avatar'
import { RowButton, type RowProps } from '../account'
import { CountBadge } from '../components/badge'
import { ChangingText } from '../components/changing-text'
import { ChangingWord } from '../components/select'
import { pop, transitions } from '../motion'
import { photoOf, type Person, type Role, type ShareRow } from '@corecat/client/share'
import { useLive, useShareUi, useShareUiMaybe } from './context'
import type { WordKey } from './words'
import './share.css'

export const whoOf = (p: { name: string; username: string }) => p.name || p.username

/** Someone's photo, else the first letter of their name in their own colour (../components/avatar) */
export function Avatar({ p, size = 28 }: { p: Person; size?: number }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let on = true
    setSrc(null)
    void photoOf(p).then((s) => { if (on) setSrc(s) })
    return () => { on = false }
  }, [p.avatar])
  const name = whoOf(p)
  return <Person_ name={name} color={p.color} src={src} size={size} className="share-avatar" />
}

/** A root's symbol, as the app draws it */
export function Sym({ symbol }: { symbol: string }) {
  const { config } = useShareUi()
  if (!symbol) return null
  return <span className="sym">{config.symbol ? config.symbol(symbol) : symbol}</span>
}

/** "3 minutes ago", "yesterday", in the current language */
export function useTimeAgo() {
  const { lang, w } = useShareUi()
  return (at: number) => {
    const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
    const s = (at - Date.now()) / 1000
    for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]] as const) if (Math.abs(s) >= size) return rtf.format(Math.round(s / size), unit)
    return w('time.justNow') // (not "this minute", as the browser's own words would have it)
  }
}

/** The text, what `q` matched in it marked */
export function Marked({ text, q }: { text: string; q: string }) {
  const find = useShareUiMaybe()?.config.find
  if (!q) return <>{text}</>
  const ranges = find ? find(text, q) : plainFind(text, q)
  const out: ReactNode[] = []
  let i = 0
  ranges.forEach(([a, b], k) => { out.push(text.slice(i, a), <mark key={k}>{text.slice(a, b)}</mark>); i = b })
  out.push(text.slice(i))
  return <>{out}</>
}
function plainFind(text: string, q: string): [number, number][] {
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  return i < 0 ? [] : [[i, i + q.length]]
}

// ---------- the badge ----------

/** How many the mailbox has to say: mail not read yet, invites not answered yet (the server's count) */
export const useMailCount = () => useLive().asking

/** That number in a pill (99+ past that), popping in; none: not there */
export function MailBadge({ className }: { className?: string }) {
  const n = useMailCount(), { lang, wn } = useShareUi()
  return <CountBadge n={n} label={wn('mail.badge', n)} className={cn('mail-badge', className)} data-lang={lang} />
}

/** The mailbox's icon with its badge on its corner (placed by share.css, the same in every app), as big as the app's other icons
 *  (--side-icon) */
export function MailIcon({ className }: { className?: string }) {
  return <span className={cn('mail-sym corecat-side-icon', className)}><MailSym aria-hidden /><MailBadge /></span>
}

/** A button that opens the mailbox: its icon with the badge, and its name (`labelClassName`: the name's, a rail folding it away, say) */
export function MailButton({ onOpen, labelClassName, labelProps, id = 'btn-mail', ...rest }: { onOpen: () => void; id?: string } & RowProps) {
  const { w, wn } = useShareUi(), n = useMailCount()
  return (
    <RowButton id={id} {...rest} onClick={onOpen} aria-label={n ? `${w('mail.title')}: ${wn('mail.badge', n)}` : w('mail.title')}>
      <MailIcon />
      <span data-rail-label="" {...labelProps} className={cn(labelClassName, labelProps?.className)}>{w('mail.title')}</span>
    </RowButton>
  )
}

// ---------- a root's share ----------

/** The account's share of this root (of this share id, if it's known), as the list has it */
export function useShareRow(rootId: string, shareId?: string): ShareRow | null {
  const { rows } = useLive()
  return rows.find((r) => r.root === rootId && (!shareId || r.id === shareId)) ?? null
}
/** Someone else in it, or asked */
export const sharedWithOthers = (row: ShareRow | null | undefined) => !!row && (row.members > 1 || row.invited > 0)

/** The heading's button: people, and how many are in it or asked; there only while it's shared with someone else */
export function ShareButton({ root, onOpen, className }: { root: { id: string; share?: string }; onOpen: () => void; className?: string }) {
  const row = useShareRow(root.id, root.share), { w } = useShareUi()
  const on = sharedWithOthers(row), n = row ? row.members + row.invited : 0
  return (
    <AnimatePresence initial={false}>
      {on && (
        <motion.button
          key="share" type="button" className={`ws-share shared${className ? ` ${className}` : ''}`} title={w('share.tip')} aria-label={w('share.tip')} onClick={onOpen}
          variants={pop} initial="hidden" animate="shown" exit="gone" layout="size" transition={{ layout: transitions.base }}
        >
          <Users aria-hidden />
          <ChangingText className="ws-share-n" text={String(n)} keeps="digits" />
        </motion.button>
      )}
    </AnimatePresence>
  )
}

const CHIP: Partial<Record<Role, WordKey>> = { viewer: 'share.viewing', editor: 'share.canEdit', manager: 'share.chipManager' }
/** What the account may do in one shared with it (said beside its name; nothing for the owner). Another role: the words cross-fade. */
export function RoleChip({ role, className }: { role: Role | null | undefined; className?: string }) {
  const { w } = useShareUi(), key = role ? CHIP[role] : undefined
  return (
    <AnimatePresence initial={false}>
      {key && (
        <motion.span
          key="chip" className={`ws-readonly ws-role-${role}${className ? ` ${className}` : ''}`}
          initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.7, transition: transitions.fast }} transition={transitions.base}
        >
          <ChangingWord text={w(key)} />
        </motion.span>
      )}
    </AnimatePresence>
  )
}

/** For a part that comes, goes or changes size by animating its height (motion's `height: 'auto'`): marked `data-growing` while it
 *  moves, as Grows is, so the dialog it's in follows it rather than gliding to each new size on its own at the same time
 *  (dialog.tsx): the two together made the dialog jump. (Unmarked after the move, or a moment after showing if nothing moved.) */
export function grows() {
  let at: Element | null = null
  const mark = (on: boolean) => () => at?.toggleAttribute('data-growing', on)
  return {
    ref: (el: Element | null) => {
      at = el
      if (!el) return
      el.setAttribute('data-growing', '')
      setTimeout(() => { if (!el.getAnimations().length) el.removeAttribute('data-growing') }, 400)
    },
    onAnimationStart: mark(true),
    onAnimationComplete: mark(false),
  }
}
