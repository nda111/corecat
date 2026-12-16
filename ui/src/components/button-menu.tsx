import { focusOutsideOf, outsideOf } from '../lib/swallow'
import { DropdownMenu } from 'radix-ui'
import { useRef, type ReactNode } from 'react'
import type { MenuItem } from './action-menu'
import { useThemed } from '../lib/themed'

/** The things a button can do, in a menu it opens */
export function ButtonMenu({ label, items, children }: { label: string; items: MenuItem[]; /** the button */ children: ReactNode }) {
  const after = useRef<() => void>(undefined)
  const menu = useRef<HTMLDivElement>(null), themed = useThemed()
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          ref={menu} onPointerDownOutside={outsideOf(() => menu.current)} onFocusOutside={focusOutsideOf(() => menu.current)}
          align="start" sideOffset={6} collisionPadding={8} aria-label={label}
          // (what puts the focus somewhere is done once the menu, which holds on to it, is gone)
          onCloseAutoFocus={(e) => { if (after.current) e.preventDefault(); after.current?.(); after.current = undefined }}
          className={`bg-popover text-popover-foreground data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 min-w-44 origin-(--radix-dropdown-menu-content-transform-origin) rounded-md border p-1 shadow-md ${themed ?? ''}`}
        >
          {items.map(({ label, icon: Icon, shortcut, focuses, run }) => (
            <DropdownMenu.Item key={label} disabled={!run} onSelect={() => { if (focuses) after.current = run; else run?.() }} className="focus:bg-accent transition-[background-color,color,padding] duration-150 ease-out focus:duration-75 [&_svg]:transition-transform [&_svg]:duration-200 focus:[&_svg]:scale-110 [&_svg]:text-muted-foreground flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none select-none data-disabled:opacity-50 [&_svg]:size-4">
              <Icon /> {label} {shortcut && <span className="text-muted-foreground ml-auto pl-4 text-xs">{shortcut}</span>}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
