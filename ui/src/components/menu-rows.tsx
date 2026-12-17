// The rows of corecat's menus (ActionMenu's right-click menu, ButtonMenu's), with submenus (1.7.0, csw-studio task 07): a row with
// `items` opens them, one level only. Opened by a mouse or the keys, beside it: on hover (Radix's short wait, and its safe triangle
// toward it), a click, → or Enter; ← and Esc go back to the row. Opened by a finger (a long press, a tap on a menu button), in place:
// the submenu takes the menu's room, a Back row (‹ and its name) at its top; the same fade as the menu's own. What counts is how the
// menu was opened, never the screen.
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { Fragment, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { fade } from '../motion'
import type { MenuItem } from './action-menu'

/** Radix's parts of one kind of menu (ContextMenu's or DropdownMenu's: the same), each styled as that menu has it. Item and SubTrigger
 *  take `destructive` */
export type MenuKit = {
  Item: ComponentType<any>
  Separator: ComponentType<any>
  Sub: ComponentType<any>
  SubTrigger: ComponentType<any>
  SubContent: ComponentType<any>
  Portal: ComponentType<any>
}

/** What's left to show: a submenu with nothing in it isn't shown, nor a group left empty */
export const shown = (groups: MenuItem[][]): MenuItem[][] =>
  groups.map((g) => g.filter((i) => !i.items || i.items.length)).filter((g) => g.length)

/** Every row, those in submenus too: for the keys shown, which work with the menu open */
export const everyRow = (groups: MenuItem[][]): MenuItem[] => groups.flat().flatMap((i) => (i.items ? i.items : [i]))

const fading = { variants: fade, initial: 'hidden', animate: 'shown', exit: 'gone' } as const

/** The rows, in their groups. `pick`: a row's command chosen. `finger`: the menu was opened by a finger, so a submenu opens in its place */
export function MenuRows({ groups, kit, finger, pick }: { groups: MenuItem[][]; kit: MenuKit; finger: boolean; pick: (i: MenuItem) => void }) {
  const { Item, Separator, Sub, SubTrigger, SubContent, Portal } = kit
  const [into, setInto] = useState<string | null>(null)
  const [beside, setBesideState] = useState<string | null>(null)
  // (known at once, before it's drawn: an Esc may come in the same moment the submenu was asked for)
  const open = useRef<string | null>(null), shut = useRef({ label: '', at: 0 })
  const setBeside = (to: string | null | ((b: string | null) => string | null)) => {
    open.current = typeof to === 'function' ? to(open.current) : to
    setBesideState(open.current)
  }
  const inside = finger ? groups.flat().find((i) => i.items && i.label === into) : undefined
  // (Esc with a submenu open closes it first, back to its row, whatever has the focus: its row, clicked, keeps it, and a submenu just
  // opening hasn't taken its own Esc yet. Before Radix's, which would close the whole menu, or do nothing then)
  useEffect(() => {
    if (finger) return
    const esc = (e: KeyboardEvent) => {
      const was = open.current
      if (e.key !== 'Escape' || !was) return
      e.preventDefault()
      e.stopPropagation()
      setBeside(null)
      // (Radix's own opening on hover, asked for as the pointer came over the row, may come just after: not then)
      shut.current = { label: was, at: performance.now() }
      const t = document.querySelector<HTMLElement>(`[data-sub="${CSS.escape(was)}"]`)
      requestAnimationFrame(() => t?.focus())
    }
    addEventListener('keydown', esc, true)
    return () => removeEventListener('keydown', esc, true)
  }, [finger])
  const row = (i: MenuItem, extra?: Record<string, unknown>, end?: ReactNode) => {
    const Icon = i.icon
    return (
      <Item key={i.label} data-item={i.label} destructive={i.destructive} disabled={!i.run && !i.items}
        onSelect={() => pick(i)} {...extra}>
        <Icon /> {i.label} {end ?? (i.shortcut && <span data-shortcut className="text-muted-foreground ml-auto pl-4 text-xs tracking-widest">{i.shortcut}</span>)}
      </Item>
    )
  }
  const list = (gs: MenuItem[][]) => gs.map((items, g) => (
    <Fragment key={items[0]!.label}>
      {g > 0 && <Separator />}
      {items.map((i) => {
        if (!i.items) return row(i)
        // (by a finger: in place)
        if (finger) return row(i, { 'data-sub': i.label, 'aria-haspopup': 'menu', onSelect: (e: Event) => { e.preventDefault(); setInto(i.label) } }, <ChevronRight className="ml-auto" />)
        const Icon = i.icon
        return (
          <Sub key={i.label} open={beside === i.label} onOpenChange={(o: boolean) => {
            if (o && shut.current.label === i.label && performance.now() - shut.current.at < 300) return
            setBeside((b) => (o ? i.label : b === i.label ? null : b))
          }}>
            <SubTrigger data-sub={i.label}>
              <Icon /> {i.label}
            </SubTrigger>
            <Portal>
              <SubContent sideOffset={2} alignOffset={-5}
                // (Esc goes back to its row, as ← does, not out of the whole menu: above, before this is told)
                onEscapeKeyDown={(e: KeyboardEvent) => e.preventDefault()}>
                {list([i.items])}
              </SubContent>
            </Portal>
          </Sub>
        )
      })}
    </Fragment>
  ))
  if (!finger) return <>{list(groups)}</>
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={inside?.label ?? ''} {...fading} data-menu-level={inside ? 'sub' : 'top'}>
        {inside ? <>
          <Item data-back onSelect={(e: Event) => { e.preventDefault(); setInto(null) }}>
            <ChevronLeft /> <span className="font-medium">{inside.label}</span>
          </Item>
          <Separator />
          {list([inside.items!])}
        </> : list(groups)}
      </motion.div>
    </AnimatePresence>
  )
}
