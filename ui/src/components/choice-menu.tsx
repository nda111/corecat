import { focusOutsideOf, outsideOf } from '../lib/swallow'
import { Check } from 'lucide-react'
import { motion, AnimatePresence } from 'motion/react'
import { DropdownMenu } from 'radix-ui'
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { fade } from '../motion'
import { useMenuPress } from '../lib/menu-press'
import { useThemed } from '../lib/themed'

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
 * muted, not to be chosen (its marks and hint still told)
 */
export type Choice<T extends string> = { value: T; label: string; aside?: Aside; marks?: (Mark | null)[]; disabled?: boolean; group?: string; icon?: ReactNode; depth?: number; hint?: string }
type Props<T extends string> = { label: string; value: T; options: Choice<T>[]; onChange: (value: T) => void; side?: 'top' | 'bottom'; /** as wide as its longest, not as the button */ fit?: boolean; /** closed, focus goes back to the button (unless false: a button that takes no focus) */ returnFocus?: boolean; /** the button that opens it */ children: ReactNode }

const WIDTH = 320, GAP = 8
/** A level of `depth` in (rem): about an icon's width */
const STEP = 0.875
/** One of several, in a menu a button opens */
export function ChoiceMenu<T extends string>({ label, value, options, onChange, side = 'top', fit, returnFocus = true, children }: Props<T>) {
  const [told, setTold] = useState<{ aside: Aside; at: DOMRect; stays: boolean } | null>(null), list = useRef<HTMLDivElement>(null), gone = useRef(0), themed = useThemed()
  const press = useMenuPress((open) => { if (!open) setTold(null) })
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
  const marked = options.some((c) => c.marks?.length), asides = marked && options.some((c) => c.aside)
  return (
    <DropdownMenu.Root {...press.root}>
      <DropdownMenu.Trigger asChild {...press.trigger}>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          onPointerDownOutside={outsideOf(() => list.current)} onFocusOutside={focusOutsideOf(() => list.current)}
          onCloseAutoFocus={(e) => { if (!returnFocus) e.preventDefault() }}
          ref={list} side={side} align="start" sideOffset={6} collisionPadding={8} aria-label={label} onInteractOutside={(e) => { if ((e.detail.originalEvent.target as Element).closest('[data-told]')) e.preventDefault() }}
          className={`bg-popover text-popover-foreground data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 ${fit ? 'w-max min-w-36' : 'min-w-[max(9rem,var(--radix-dropdown-menu-trigger-width))]'} max-w-[min(26rem,calc(100vw-16px))] origin-(--radix-dropdown-menu-content-transform-origin) max-h-[min(60vh,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto overscroll-contain rounded-md border p-1 shadow-md ${themed ?? ''}`}
        >
          <DropdownMenu.RadioGroup value={value} onValueChange={(to) => onChange(to as T)}>
            {options.map(({ value: each, label: name, aside, marks, disabled, group, icon, depth, hint }, i) => [
              group && group !== options[i - 1]?.group
                ? <DropdownMenu.Label key={`group:${i}:${group}`} data-tip-cut className="text-muted-foreground truncate px-2 pt-2 pb-1 text-xs font-medium first:pt-1">{group}</DropdownMenu.Label>
                : null,
              <DropdownMenu.RadioItem
                key={each} value={each} title={hint} disabled={disabled} style={depth ? { paddingLeft: `calc(0.5rem + ${depth * STEP}rem)` } : undefined}
                className="focus:bg-accent transition-[background-color,color,padding] duration-150 ease-out focus:duration-75 [&_svg]:transition-transform [&_svg]:duration-200 focus:[&_svg]:scale-110 data-[state=checked]:bg-selected data-[state=checked]:text-primary mb-0.5 flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 transition-colors duration-150 last:mb-0 text-sm outline-none select-none data-[state=checked]:font-medium data-[disabled]:text-muted-foreground"
              >
                {icon != null && <span aria-hidden className="grid size-4 shrink-0 place-items-center overflow-hidden text-[0.8125rem] leading-none [&_img]:size-full [&_img]:object-contain">{icon}</span>}
                <span data-tip-cut={hint ? undefined : ''} className="min-w-0 flex-1 truncate pr-2">{name}</span>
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
              </DropdownMenu.RadioItem>,
            ])}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
      {createPortal(
        <AnimatePresence>
          {told && (
            <motion.div
              key={told.aside.label} data-told role="note" variants={fade} initial="hidden" animate="shown" exit="gone" onPointerEnter={() => clearTimeout(gone.current)} onPointerLeave={leave}
              className="bg-popover text-popover-foreground pointer-events-auto fixed z-[60] max-h-[70vh] overflow-y-auto rounded-lg border p-4 text-sm shadow-xl"
              style={{ width: Math.min(WIDTH, innerWidth - 16), left: told.at.right + GAP + WIDTH < innerWidth ? told.at.right + GAP : Math.max(8, told.at.left - GAP - WIDTH), ...(told.at.top < innerHeight / 2 ? { top: Math.max(8, told.at.top) } : { bottom: Math.max(8, innerHeight - told.at.bottom) }) }}
            >
              {told.aside.content}
            </motion.div>
          )}
        </AnimatePresence>, document.body,
      )}
    </DropdownMenu.Root>
  )
}
