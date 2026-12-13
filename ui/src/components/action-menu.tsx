import { outsideOf } from '../lib/swallow'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from './context-menu'
import { Fragment, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { isKey, type Key } from '../lib/keys'

export type MenuItem = {
  label: string
  icon: ComponentType<{ className?: string }>
  /** its key as shown, and as told when pressed */
  shortcut?: string
  key?: Key
  destructive?: boolean
  /** it puts the focus somewhere: done once the menu, which holds on to it, is gone */
  focuses?: boolean
  /** without one it's off */
  run?: () => void
}

/** The menu a right click (or a long press) opens, in groups. `groups` may be a function: made as it opens, not each time the row's
 *  drawn. With nothing in it, it doesn't open (nor the browser's own). */
export function ActionMenu({ groups, onOpenChange, children }: { groups: MenuItem[][] | (() => MenuItem[][]); onOpenChange?: (open: boolean) => void; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null)
  const after = useRef<() => void>(undefined)
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<MenuItem[][]>([])
  const made = () => (typeof groups === 'function' ? groups() : groups).filter((g) => g.length)
  return (
    <ContextMenu open={open} onOpenChange={(o) => {
      if (o) {
        const g = made()
        if (!g.length) return // (an empty menu: not opened)
        setList(g)
      }
      setOpen(o)
      onOpenChange?.(o)
    }}>
      <ContextMenuTrigger asChild onContextMenu={(e) => { if (!made().length) e.preventDefault() }}>{children}</ContextMenuTrigger>
      <ContextMenuContent
          onPointerDownOutside={outsideOf(() => content.current)}
        ref={content} className="min-w-52"
        // (the button that opened it let go, over whichever item came up there: that's no choice)
        onPointerUpCapture={(e) => { if (e.button === 2) e.stopPropagation() }}
        // (the keys shown work with the menu open too: as if the item were clicked)
        onKeyDownCapture={(e) => {
          const item = list.flat().find((i) => i.run && i.key && isKey(e.nativeEvent, i.key))
          if (!item) return
          e.preventDefault()
          e.stopPropagation()
          content.current?.querySelector<HTMLElement>(`[data-item="${CSS.escape(item.label)}"]`)?.click()
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          after.current?.()
          after.current = undefined
        }}
      >
        {list.map((items, i) => (
          <Fragment key={items[0]!.label}>
            {i > 0 && <ContextMenuSeparator />}
            {items.map(({ label, icon: Icon, shortcut, destructive, focuses, run }) => (
              <ContextMenuItem key={label} data-item={label} variant={destructive ? 'destructive' : 'default'} disabled={!run} onSelect={() => { if (focuses) after.current = run; else run?.() }}>
                <Icon /> {label} {shortcut && <ContextMenuShortcut>{shortcut}</ContextMenuShortcut>}
              </ContextMenuItem>
            ))}
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  )
}
