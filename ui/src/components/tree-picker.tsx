// One place out of many, in a tree (tabcat's "Save to": a workspace › category, its groups and folders in them; bibcat's collections):
// a search field over the list, headings, each one set in under what it's in, a symbol before its name. Arrows move, Page Up / Down
// by eight, Enter picks, Esc closes; typing on the button searches for that. Searching, the matches are listed flat, each with where
// it is beside it.
//
//   TreePicker   a button showing the one chosen (its symbol, its name, where it is), opening under it, over what's below
//   TreeList     the search field and the list alone (for a panel or a dialog of the app's own)
//
//   <TreePicker label="Save to" value={to} onChange={setTo} items={places} text={{ search: 'Search', empty: 'Nothing found', none: 'Inbox' }} />
//
// A name or a place too long for the button is cut short ([data-tip-cut]); corecat's <Tooltips> in the page shows it whole on hover.
import { cn } from 'cn'
import { Check, ChevronDown } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { stillNow, transitions } from '../motion'
import { Input } from './input'
import { ScrollArea, type ScrollAreaHandle } from './scroll-area'

export type TreeItem<T extends string = string> = {
  value: T
  label: string
  /** before its name, in a box of its own (an emoji, a letter badge, an app's logo, a picture) */
  icon?: ReactNode
  /** the heading it's under ("Workspace › Category"): one over it and those after it with the same */
  heading?: string
  /** the names of what it's in, outermost first: it's set in a step for each (up to `maxIndent`), and they're searched too */
  trail?: string[]
  /** smaller, as a folder's is beside a group's */
  small?: boolean
}
export type TreeText = { search: string; empty: string }

const STEP = 14 // (px a level in)
/** Where it is, all the way (without itself): "Workspace › Category › Group" */
export const whereOf = (i: TreeItem) => [...(i.heading ? [i.heading] : []), ...(i.trail ?? [])].join(' › ')

/** The search field and the list (the field focused as it comes) */
export function TreeList<T extends string>({ label, items, value, onPick, text, query: start = '', maxIndent = 4, listMax = 'min(50vh, 20rem)', onClose, onList, ref, className }: {
  label: string
  items: TreeItem<T>[]
  value: T | null
  onPick: (value: T) => void
  text: TreeText
  /** what's searched for as it comes (typed on a button, say) */
  query?: string
  /** deeper than this, set in no further, so the names keep their room */
  maxIndent?: number
  /** the list's most height (a CSS length); it scrolls past that */
  listMax?: string
  /** Esc (or Tab: `focus` false, the focus going on by itself) */
  onClose?: (focus: boolean) => void
  /** the list drawn anew (as it comes, and on each search), before it's shown */
  onList?: () => void
  ref?: Ref<HTMLDivElement>
  className?: string
}) {
  const [query, setQuery] = useState(start)
  const [active, setActive] = useState(0)
  const list = useRef<ScrollAreaHandle>(null), search = useRef<HTMLInputElement>(null), byMouse = useRef(false)
  const id = useId()
  const q = query.trim().toLowerCase()
  const hits = useMemo(() => items.filter((i) => !q || `${i.label} ${whereOf(i)}`.toLowerCase().includes(q)), [items, q])
  useEffect(() => { setActive(Math.max(0, hits.findIndex((i) => i.value === value))) }, [hits, value])
  const told = useRef(onList)
  told.current = onList
  useLayoutEffect(() => { told.current?.() }, [hits])
  useEffect(() => {
    const field = search.current
    if (!field) return
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }, [])
  // (the one moved to by keys, kept in sight; not under the mouse: the list would jump)
  useEffect(() => {
    if (byMouse.current) return
    list.current?.element.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const move = (to: number) => { byMouse.current = false; setActive(Math.max(0, Math.min(hits.length - 1, to))) }
  const keys = (e: KeyboardEvent) => {
    const k = e.key
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); move(active + (k === 'ArrowDown' ? 1 : -1)) }
    else if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); move(active + (k === 'PageDown' ? 8 : -8)) }
    else if (k === 'Enter') { e.preventDefault(); const i = hits[active]; if (i) onPick(i.value) }
    // (Esc closes the list, not what it's in: a popup, a dialog)
    else if (k === 'Escape' && onClose) { e.preventDefault(); e.stopPropagation(); onClose(true) }
    else if (k === 'Tab') onClose?.(false)
  }

  let head: string | undefined
  return (
    <div ref={ref} className={cn('corecat-tree bg-popover flex flex-col overflow-hidden rounded-md border shadow-lg', className)} style={{ '--tree-max': listMax } as React.CSSProperties}>
      <Input
        ref={search} type="text" role="searchbox" enterKeyHint="go" autoComplete="off" spellCheck={false} placeholder={text.search} aria-label={text.search}
        aria-controls={`${id}list`} aria-activedescendant={hits[active] ? `${id}${active}` : undefined}
        value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={keys}
        className="h-8 rounded-none border-0 border-b px-2.5 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <ScrollArea ref={list} className="max-h-(--tree-max)" slim settle={q}>
        <div id={`${id}list`} role="listbox" aria-label={label} className="flex flex-col p-1" onPointerMove={() => { byMouse.current = true }}>
          {hits.map((it, i) => {
            const first = it.heading !== undefined && it.heading !== head
            head = it.heading
            const chosen = it.value === value, trail = it.trail ?? []
            return [
              first && <div key={`h:${i}`} data-tip-cut className="corecat-tree-head text-muted-foreground truncate px-1.5 pt-2 pb-0.5 text-[11px] font-medium first:pt-1">{it.heading}</div>,
              <div
                key={it.value} id={`${id}${i}`} role="option" aria-selected={chosen} data-index={i} data-value={it.value}
                title={[...trail, it.label].join(' › ')}
                onPointerEnter={() => { byMouse.current = true; setActive(i) }} onClick={() => onPick(it.value)}
                style={{ paddingLeft: 6 + (q ? 0 : Math.min(trail.length, maxIndent) * STEP) }}
                className={cn('corecat-tree-item flex min-w-0 cursor-default items-center gap-2 rounded-sm py-1 pr-1.5 text-sm transition-colors duration-150',
                  i === active && 'bg-accent', chosen && 'text-primary font-medium', it.small && 'text-[13px]')}
              >
                {it.icon != null && <span aria-hidden className="grid size-5 flex-none place-items-center text-[15px] leading-none [&_img]:size-4 [&_img]:object-contain">{it.icon}</span>}
                <span className="min-w-0 flex-[0_1_auto] truncate">{it.label}</span>
                {q && trail.length > 0 && <span className="corecat-tree-where text-muted-foreground min-w-[38%] flex-1 truncate text-xs font-normal">{trail.join(' › ')}</span>}
                {chosen && <Check className="ml-auto size-4 shrink-0" />}
              </div>,
            ]
          })}
          {!hits.length && <div className="corecat-tree-empty text-muted-foreground p-2 text-center text-sm">{text.empty}</div>}
        </div>
      </ScrollArea>
    </div>
  )
}

/** A button showing the one chosen, opening the list under it, over what's below (a click elsewhere closes it) */
export function TreePicker<T extends string>({ label, items, value, onChange, text, maxIndent, listMax, onLaidOut, disabled, id, className }: {
  label: string
  items: TreeItem<T>[]
  value: T | null
  onChange: (value: T) => void
  /** `none`, `noneHint`: shown on the button when none of them is chosen (a new group, say) */
  text: TreeText & { none?: string; noneHint?: string; noneIcon?: ReactNode }
  maxIndent?: number
  /** the list's most height: a CSS length, or reckoned from the panel as it opens (the room left in an extension's popup, say) */
  listMax?: string | ((panel: HTMLElement) => string)
  /** the panel laid out (opened, or its list changed), or gone (null): an extension's popup grows to hold it, say */
  onLaidOut?: (panel: HTMLElement | null) => void
  disabled?: boolean
  /** the button's */
  id?: string
  className?: string
}) {
  // (`n`: each opening its own panel, so one opened again while the last is still closing starts afresh, the other fading out beside it)
  const [open, setOpen] = useState<{ query: string; n: number } | null>(null)
  const opened = useRef(0)
  const [max, setMax] = useState<string | undefined>(typeof listMax === 'string' ? listMax : undefined)
  const root = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement | null>(null)
  // (the newest panel's: a closing one going away doesn't take it)
  const setPanel = useCallback((el: HTMLDivElement | null) => { if (el) panel.current = el }, [])
  const isOpen = useRef(false)
  isOpen.current = !!open
  const laidOut = useRef(onLaidOut)
  laidOut.current = onLaidOut
  const chosen = items.find((i) => i.value === value) ?? null

  useLayoutEffect(() => {
    if (!open || !panel.current) return
    if (typeof listMax === 'function') setMax(listMax(panel.current))
  }, [open?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (open && panel.current) onLaidOut?.(panel.current) })
  const listed = useCallback(() => { if (isOpen.current && panel.current) laidOut.current?.(panel.current) }, [])
  // (a click anywhere else closes it)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(null) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [!!open]) // eslint-disable-line react-hooks/exhaustive-deps

  const show = (query = '') => setOpen({ query, n: ++opened.current })
  const shut = (focus = true) => { setOpen(null); if (focus) button.current?.focus() }
  const onButtonKey = (e: KeyboardEvent) => {
    if (!items.length || open) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show() }
    // (typing on it: a search for that)
    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); show(e.key) }
  }
  const where = chosen ? whereOf(chosen) : text.noneHint
  return (
    <div ref={root} className={cn('corecat-tree-picker relative flex flex-col', className)}>
      <button
        ref={button} type="button" id={id} aria-haspopup="listbox" aria-expanded={!!open} aria-label={`${label}: ${chosen ? chosen.label : text.none ?? ''}`}
        disabled={disabled || !items.length} onClick={() => (open ? shut() : show())} onKeyDown={onButtonKey}
        className="border-input bg-card hover:border-primary/45 hover:bg-selected/40 aria-expanded:border-primary aria-expanded:bg-selected/60 focus-visible:ring-ring/50 flex w-full min-w-0 items-center gap-2 rounded-md border px-2 py-1.5 text-left shadow-xs transition-colors duration-200 outline-none focus-visible:ring-3 disabled:cursor-default disabled:opacity-70"
      >
        {(chosen ? chosen.icon : text.noneIcon) != null && <span aria-hidden className="grid size-5 flex-none place-items-center text-[15px] leading-none [&_img]:size-4 [&_img]:object-contain">{chosen ? chosen.icon : text.noneIcon}</span>}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="corecat-tree-name truncate text-sm font-medium" data-tip-cut>{chosen ? chosen.label : text.none}</span>
          {where && <span className="corecat-tree-path text-muted-foreground truncate text-xs" data-tip-cut>{where}</span>}
        </span>
        <ChevronDown className={cn('text-muted-foreground ease-out-soft size-4 shrink-0 transition-[rotate,color] duration-200', open && 'text-primary rotate-180')} />
      </button>
      <AnimatePresence initial={false} onExitComplete={() => { if (!isOpen.current) onLaidOut?.(null) }}>
        {open && (
          <motion.div
            ref={setPanel} key={open.n} className="absolute -inset-x-1 top-full z-20 overflow-hidden px-1 pb-2"
            initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={stillNow() ? { duration: 0 } : { ...transitions.panel, duration: 0.26 }}
          >
            <TreeList
              label={label} items={items} value={value} text={text} query={open.query} maxIndent={maxIndent} listMax={max} className="mt-1"
              onPick={(v) => { onChange(v); shut() }} onClose={shut} onList={listed}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
