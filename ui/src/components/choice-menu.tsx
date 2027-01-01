import { focusOutsideOf, outsideOf } from '../lib/swallow'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { motion, AnimatePresence } from 'motion/react'
import { DropdownMenu } from 'radix-ui'
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { fade } from '../motion'
import { useMenuPress } from '../lib/menu-press'
import { useThemed } from '../lib/themed'
import { ScrollArea } from './scroll-area'

/** Something to know about one of them: a sign at its end, with more beside the menu while the pointer is on it, or once it's clicked */
type Aside = { icon: ComponentType<{ className?: string }>; label: string; content: ReactNode }
/** A small sign at its end, muted: what it is or can do (a model that sees pictures). `label` is said, and told as the pointer rests
 *  on it */
type Mark = { icon: ComponentType<{ className?: string }>; label: string }
/**
 * One of them. `group`: a heading over it and those after it with the same (an optgroup). `icon`: before its name, in a box of its own
 * so the names line up (an emoji, a letter badge, an app's logo, a picture). `depth`: set in under what's before it, a step a level (a
 * tree: folders). `hint`: told as the pointer rests on it (else its whole name, only while it's cut short). `marks`: small signs at its end, in
 * their order, lined up with the others' (null: an empty place, for the same sign to be in the same place in each). `disabled`: shown,
 * muted, not to be chosen (its marks and hint still told). `sub` (1.13.0): it's in a submenu of that name, one row in its group opening
 * it (beside it, by a mouse or the keys: on hover, → or Enter; in its place, a back row at its top, when a finger opened the menu;
 * Escape, and Back, go back up first)
 */
export type Choice<T extends string> = { value: T; label: string; aside?: Aside; marks?: (Mark | null)[]; disabled?: boolean; group?: string; icon?: ReactNode; depth?: number; hint?: string; /** muted, under its name (why it's disabled, say) */ note?: string; sub?: string; /** the submenu's row's icon (its first's) */ subIcon?: ReactNode }
/** A plain item under the choices (to go somewhere, say): not one of them */
type Foot = { label: string; icon?: ComponentType<{ className?: string }>; onSelect: () => void }
type Props<T extends string> = { label: string; value: T; options: Choice<T>[]; onChange: (value: T) => void; side?: 'top' | 'bottom'; /** as wide as its longest, not as the button */ fit?: boolean; /** closed, focus goes back to the button (unless false: a button that takes no focus) */ returnFocus?: boolean; /** the button that opens it */ children: ReactNode; foot?: Foot; /** a muted line under a group's heading (said once for all its choices: why they're disabled, say) */ groupNotes?: Record<string, ReactNode>; /** (1.13.0) a field to find a choice by its name, past 10 of them: its placeholder */ find?: string
  /** (1.13.0) rows that aren't choices, under a heading at the foot (providers to connect, say): each a hint at its end */
  more?: { heading: string; items: { label: string; hint?: string; icon?: ReactNode; onSelect: () => void }[] } }

const WIDTH = 320, GAP = 8
/** A level of `depth` in (rem): about an icon's width */
const STEP = 0.875
/** One of several, in a menu a button opens */
export function ChoiceMenu<T extends string>({ label, value, options, onChange, side = 'top', fit, returnFocus = true, children, foot, groupNotes, find, more }: Props<T>) {
  // (how it was opened: by a finger, a submenu opens in its place; and the one gone into, by a finger, or open beside)
  const [finger, setFinger] = useState(false), [into, setInto] = useState<string | null>(null), [beside, setBeside] = useState<string | null>(null)
  const [finding, setFinding] = useState('')
  const seek = finding.trim().toLowerCase()
  const found = find && options.length > 10 && seek ? options.filter((c) => c.label.toLowerCase().includes(seek) || c.note?.toLowerCase().includes(seek) || c.sub?.toLowerCase().includes(seek)) : options
  // (finding: every one found, flat, its submenu's name its note; gone into by a finger: that submenu's only)
  const flat = !!(find && seek)
  const shown = flat ? found.map((c) => (c.sub ? { ...c, note: c.note ?? c.sub, sub: undefined } : c)) : into ? found.filter((c) => c.sub === into) : found
  const [told, setTold] = useState<{ aside: Aside; at: DOMRect; stays: boolean } | null>(null), list = useRef<HTMLDivElement>(null), gone = useRef(0), themed = useThemed()
  const press = useMenuPress((open, by) => { if (!open) { setTold(null); setInto(null); setBeside(null) } else setFinger(by) }, { menu: () => list.current, back: () => returnFocus })
  useEffect(() => () => clearTimeout(gone.current), [])
  const tell = (aside: Aside, stays: boolean) => {
    clearTimeout(gone.current)
    setTold((now) => ({ aside, at: list.current!.getBoundingClientRect(), stays: stays || (!!now?.stays && now.aside.label === aside.label) }))
  }
  // (a moment to get over to it)
  const leave = () => {
    clearTimeout(gone.current)
    gone.current = window.setTimeout(() => setTold((now) => (now?.stays ? now : null)), 160)
  }
  // (where any has marks, each row keeps the tick's place and the sign's, so the marks are in one column)
  const radio = ({ value: each, label: name, aside, marks, disabled, icon, depth, hint, note }: Choice<T>) => (
              <DropdownMenu.RadioItem
                key={each} value={each} title={hint} disabled={disabled} style={depth ? { paddingLeft: `calc(0.5rem + ${depth * STEP}rem)` } : undefined}
                className="focus:bg-accent transition-[background-color,color,padding] duration-150 ease-out focus:duration-75 [&_svg]:transition-transform [&_svg]:duration-200 focus:[&_svg]:scale-110 data-[state=checked]:bg-selected data-[state=checked]:text-primary mb-0.5 flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 transition-colors duration-150 last:mb-0 text-sm outline-none select-none data-[state=checked]:font-medium data-[disabled]:text-muted-foreground"
              >
                {icon != null && <span aria-hidden className="grid size-4 shrink-0 place-items-center overflow-hidden text-[0.8125rem] leading-none [&_img]:size-full [&_img]:object-contain">{icon}</span>}
                {note
                  ? <span className="flex min-w-0 flex-1 flex-col pr-2"><span data-tip-cut={hint ? undefined : ''} className="truncate">{name}</span><span data-note className="text-muted-foreground text-xs">{note}</span></span>
                  : <span data-tip-cut={hint ? undefined : ''} className="min-w-0 flex-1 truncate pr-2">{name}</span>}
                {!!marks?.length && (
                  <span data-marks className="flex shrink-0 items-center gap-1">
                    {marks.map((m, j) => m
                      ? <span key={j} role="img" aria-label={m.label} title={m.label} data-mark className="text-muted-foreground grid size-3.5 shrink-0 place-items-center"><m.icon className="size-3.5" /></span>
                      : <span key={j} aria-hidden className="size-3.5 shrink-0" />)}
                  </span>
                )}
                {marked
                  ? <span className="grid size-4 shrink-0 place-items-center"><DropdownMenu.ItemIndicator><Check className="size-4" /></DropdownMenu.ItemIndicator></span>
                  : <DropdownMenu.ItemIndicator><Check className="size-4" /></DropdownMenu.ItemIndicator>}
                {asides && !aside && <span aria-hidden className="-my-1 -mr-1 size-7 shrink-0" />}
                {aside && (
                  <span
                    role="img" aria-label={aside.label} data-aside className="text-muted-foreground hover:text-primary -my-1 -mr-1 grid size-7 shrink-0 cursor-help place-items-center rounded-sm transition-colors duration-200"
                    onPointerEnter={() => tell(aside, false)} onPointerLeave={leave} onPointerUp={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      // (it isn't chosen by that)
                      e.preventDefault()
                      e.stopPropagation()
                      tell(aside, true)
                    }}
                  >
                    <aside.icon className="size-4" />
                  </span>
                )}
              </DropdownMenu.RadioItem>
  )
  const marked = options.some((c) => c.marks?.length), asides = marked && options.some((c) => c.aside)
  return (
    <DropdownMenu.Root {...press.root}>
      <DropdownMenu.Trigger asChild {...press.trigger}>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          onPointerDownOutside={outsideOf(() => list.current)} onFocusOutside={focusOutsideOf(() => list.current)}
          onCloseAutoFocus={press.closed}
          // (gone into a submenu by a finger: Escape, and Back (which says Escape), go back up first)
          onEscapeKeyDown={(e) => { if (into) { e.preventDefault(); setInto(null) } }}
          ref={list} side={side} align="start" sideOffset={6} collisionPadding={8} aria-label={label} onInteractOutside={(e) => { if ((e.detail.originalEvent.target as Element).closest('[data-told]')) e.preventDefault() }}
          className={`bg-popover text-popover-foreground data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 ${fit ? 'w-max min-w-36' : 'min-w-[max(9rem,var(--radix-dropdown-menu-trigger-width))]'} max-w-[min(26rem,calc(100vw-16px))] origin-(--radix-dropdown-menu-content-transform-origin) max-h-[min(60vh,var(--radix-dropdown-menu-content-available-height))] flex flex-col overflow-hidden rounded-md border shadow-md ${themed ?? ''}`}
        >
          {/* (its own soft give at the ends, as every list's, 1.13.0) */}
          {find && options.length > 10 && (
            // (its keys its own: typed, not the menu's type-to-go; Escape and the arrows still the menu's)
            <input type="search" value={finding} onChange={(e) => setFinding(e.target.value)} placeholder={find} aria-label={find} data-choice-find=""
              onKeyDown={(e) => { if (!['Escape', 'ArrowDown', 'ArrowUp', 'Tab'].includes(e.key)) e.stopPropagation() }}
              className="border-b bg-transparent px-3 py-2 text-sm outline-none" />
          )}
          <ScrollArea slim className="min-h-0 flex-auto"><div className="p-1">
          <DropdownMenu.RadioGroup value={value} onValueChange={(to) => onChange(to as T)}>
            {into && (
              <DropdownMenu.Item data-back="" onSelect={(e) => { e.preventDefault(); setInto(null) }}
                className="focus:bg-accent mb-0.5 flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium outline-none select-none [&_svg]:size-4"><ChevronLeft />{into}</DropdownMenu.Item>
            )}
            {into && groupNotes?.[into] != null && <p data-group-note="" className="text-muted-foreground px-2 pb-1 text-xs">{groupNotes[into]}</p>}
            {shown.map((c, i) => {
              const { group, sub } = c
              // (a submenu's: one row for them all, where its first is)
              if (sub && !into && shown.findIndex((x) => x.sub === sub && x.group === group) !== i) return null
              const heading = group && group !== shown[i - 1]?.group && !into
                ? <DropdownMenu.Label key={`group:${i}:${group}`} className="px-2 pt-2 pb-1 first:pt-1">
                    <span data-tip-cut className="text-muted-foreground block truncate text-xs font-medium">{group}</span>
                    {groupNotes?.[group] != null && <span data-group-note="" className="text-muted-foreground mt-0.5 block text-xs font-normal">{groupNotes[group]}</span>}
                  </DropdownMenu.Label>
                : null
              if (!sub || into) return [heading, radio(c)]
              const inIt = shown.filter((x) => x.sub === sub && x.group === group), chosen = inIt.find((x) => x.value === value)
              const rowClass = `focus:bg-accent data-[state=open]:bg-accent mb-0.5 flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none [&>svg]:size-4 ${chosen ? 'text-primary font-medium' : ''}`
              const rowInside = <>
                {c.subIcon != null && <span aria-hidden className="grid size-4 shrink-0 place-items-center overflow-hidden text-[0.8125rem] leading-none">{c.subIcon}</span>}
                <span className="min-w-0 flex-1 truncate">{sub}</span>
                {chosen && <span className="text-muted-foreground max-w-[45%] truncate text-xs font-normal" data-sub-chosen="">{chosen.label}</span>}
                <ChevronRight className="text-muted-foreground" />
              </>
              if (finger) return [heading, <DropdownMenu.Item key={`sub:${sub}`} data-sub={sub} aria-haspopup="menu" onSelect={(e) => { e.preventDefault(); setInto(sub) }} className={rowClass}>{rowInside}</DropdownMenu.Item>]
              return [heading, (
                <DropdownMenu.Sub key={`sub:${sub}`} open={beside === sub} onOpenChange={(o) => setBeside((b) => (o ? sub : b === sub ? null : b))}>
                  <DropdownMenu.SubTrigger data-sub={sub} className={rowClass}>{rowInside}</DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.SubContent sideOffset={2} alignOffset={-5} collisionPadding={8}
                      // (Escape goes back to its row, not out of the whole menu)
                      onEscapeKeyDown={(e) => { e.preventDefault(); setBeside(null); requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-sub="${CSS.escape(sub)}"]`)?.focus()) }}
                      className={`bg-popover text-popover-foreground z-50 max-h-[min(60vh,var(--radix-dropdown-menu-content-available-height))] min-w-44 max-w-[min(22rem,calc(100vw-16px))] overflow-y-auto rounded-md border p-1 shadow-md ${themed ?? ''}`} data-sub-menu={sub}>
                      {groupNotes?.[sub] != null && <p data-group-note="" className="text-muted-foreground px-2 pt-1 pb-1 text-xs">{groupNotes[sub]}</p>}
                      <DropdownMenu.RadioGroup value={value} onValueChange={(to) => onChange(to as T)}>{inIt.map((x) => radio(x))}</DropdownMenu.RadioGroup>
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>
              )]
            })}
          </DropdownMenu.RadioGroup>
          {more && !into && more.items.length > 0 && (
            <>
              <DropdownMenu.Label className="text-muted-foreground px-2 pt-2 pb-1 text-xs font-medium">{more.heading}</DropdownMenu.Label>
              {more.items.map((m) => (
                <DropdownMenu.Item key={m.label} onSelect={m.onSelect} data-choice-more={m.label}
                  className="focus:bg-accent mb-0.5 flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none">
                  {m.icon != null && <span aria-hidden className="grid size-4 shrink-0 place-items-center">{m.icon}</span>}
                  <span className="min-w-0 flex-1 truncate">{m.label}</span>
                  {m.hint && <span className="text-primary shrink-0 text-xs">{m.hint}</span>}
                </DropdownMenu.Item>
              ))}
            </>
          )}
          {foot && !into && (
            <>
              <DropdownMenu.Separator className="bg-border -mx-1 my-1 h-px" />
              <DropdownMenu.Item onSelect={foot.onSelect} data-choice-foot=""
                className="focus:bg-accent text-primary flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none [&_svg]:size-4">
                {foot.icon && <foot.icon />}{foot.label}
              </DropdownMenu.Item>
            </>
          )}
          </div></ScrollArea>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
      {createPortal(
        <AnimatePresence>
          {told && (
            <motion.div
              key={told.aside.label} data-told role="note" variants={fade} initial="hidden" animate="shown" exit="gone" onPointerEnter={() => clearTimeout(gone.current)} onPointerLeave={leave}
              className="bg-popover text-popover-foreground pointer-events-auto fixed z-[60] flex max-h-[70vh] flex-col overflow-hidden rounded-lg border text-sm shadow-xl"
              style={{ width: Math.min(WIDTH, innerWidth - 16), left: told.at.right + GAP + WIDTH < innerWidth ? told.at.right + GAP : Math.max(8, told.at.left - GAP - WIDTH), ...(told.at.top < innerHeight / 2 ? { top: Math.max(8, told.at.top) } : { bottom: Math.max(8, innerHeight - told.at.bottom) }) }}
            >
              <ScrollArea slim className="min-h-0 flex-auto"><div className="p-4">{told.aside.content}</div></ScrollArea>
            </motion.div>
          )}
        </AnimatePresence>, document.body,
      )}
    </DropdownMenu.Root>
  )
}
