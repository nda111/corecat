import { focusOutsideOf, outsideOf } from '../lib/swallow'
import { DropdownMenu } from 'radix-ui'
import { ChevronRight } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import type { MenuItem } from './action-menu'
import { MenuRows, shown, type MenuKit } from './menu-rows'
import { useThemed } from '../lib/themed'

const ROW = 'focus:bg-accent data-[state=open]:bg-accent transition-[background-color,color,padding] duration-150 ease-out focus:duration-75 [&_svg]:transition-transform [&_svg]:duration-200 focus:[&_svg]:scale-110 [&_svg]:text-muted-foreground flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0'
const BOX = 'bg-popover text-popover-foreground data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 rounded-md border p-1 shadow-md'
const kit = (themed: string): MenuKit => ({
  Item: ({ destructive, ...p }: { destructive?: boolean }) => <DropdownMenu.Item className={`${ROW} ${destructive ? 'text-destructive [&_svg]:text-destructive!' : ''}`} {...p} />,
  Separator: () => <DropdownMenu.Separator className="bg-border -mx-1 my-1 h-px" />,
  Sub: DropdownMenu.Sub,
  SubTrigger: ({ destructive: _, children, ...p }: { destructive?: boolean; children?: ReactNode }) => <DropdownMenu.SubTrigger className={ROW} {...p}>{children}<ChevronRight className="ml-auto" /></DropdownMenu.SubTrigger>,
  SubContent: (p: object) => <DropdownMenu.SubContent className={`${BOX} min-w-44 origin-(--radix-dropdown-menu-content-transform-origin) ${themed}`} collisionPadding={8} {...p} />,
  Portal: DropdownMenu.Portal,
})

/** The things a button can do, in a menu it opens: in groups, or one list; a row with `items` opens a submenu (beside it, or in its
 *  place when a finger opened the menu: see menu-rows.tsx) */
export function ButtonMenu({ label, items, children }: { label: string; items: MenuItem[] | MenuItem[][]; /** the button */ children: ReactNode }) {
  const after = useRef<() => void>(undefined)
  const menu = useRef<HTMLDivElement>(null), themed = useThemed() ?? '', parts = useMemo(() => kit(themed), [themed])
  const by = useRef('mouse'), [finger, setFinger] = useState(false)
  const groups = shown(items.length && Array.isArray(items[0]) ? (items as MenuItem[][]) : [items as MenuItem[]])
  return (
    <DropdownMenu.Root onOpenChange={(o) => { if (o) setFinger(by.current === 'touch' || by.current === 'pen') }}>
      <DropdownMenu.Trigger asChild onPointerDown={(e) => { by.current = e.pointerType }} onKeyDown={() => { by.current = 'keys' }}>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          ref={menu} onPointerDownOutside={outsideOf(() => menu.current)} onFocusOutside={focusOutsideOf(() => menu.current)}
          align="start" sideOffset={6} collisionPadding={8} aria-label={label} data-by={finger ? 'finger' : 'mouse'}
          // (what puts the focus somewhere is done once the menu, which holds on to it, is gone)
          onCloseAutoFocus={(e) => { if (after.current) e.preventDefault(); after.current?.(); after.current = undefined }}
          className={`${BOX} min-w-44 origin-(--radix-dropdown-menu-content-transform-origin) ${themed}`}
        >
          <MenuRows groups={groups} kit={parts} finger={finger} pick={(i) => { if (i.focuses) after.current = i.run; else i.run?.() }} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
