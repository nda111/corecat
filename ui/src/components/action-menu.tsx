import { outsideOf } from '../lib/swallow'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuPortal, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from './context-menu'
import { useRef, useState, type ComponentType, type ReactNode } from 'react'
import { isKey, type Key } from '../lib/keys'
import { everyRow, MenuRows, shown, type MenuKit } from './menu-rows'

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
  /** a submenu (1.7.0): its rows, one level only (theirs have none). With none left in it, the row isn't shown */
  items?: MenuItem[]
}

const KIT: MenuKit = {
  Item: ({ destructive, ...p }: { destructive?: boolean }) => <ContextMenuItem variant={destructive ? 'destructive' : 'default'} {...p} />,
  Separator: ContextMenuSeparator, Sub: ContextMenuSub,
  SubTrigger: ({ destructive: _, ...p }: { destructive?: boolean }) => <ContextMenuSubTrigger className="gap-2" {...p} />,
  SubContent: (p: object) => <ContextMenuSubContent className="min-w-44" {...p} />, Portal: ContextMenuPortal,
}

/** The menu a right click (or a long press) opens, in groups; a row with `items` opens a submenu (beside it, or in its place when a
 *  finger opened the menu: see menu-rows.tsx). `groups` may be a function: made as it opens, not each time the row's drawn. With
 *  nothing in it, it doesn't open (nor the browser's own). */
export function ActionMenu({ groups, onOpenChange, children }: { groups: MenuItem[][] | (() => MenuItem[][]); onOpenChange?: (open: boolean) => void; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null)
  const after = useRef<() => void>(undefined)
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<MenuItem[][]>([])
  // (how it was opened: by a finger's long press, or a mouse's right click or the menu key)
  const by = useRef('mouse'), [finger, setFinger] = useState(false)
  const made = () => shown(typeof groups === 'function' ? groups() : groups)
  const pick = (i: MenuItem) => { if (i.focuses) after.current = i.run; else i.run?.() }
  return (
    <ContextMenu open={open} onOpenChange={(o) => {
      if (o) {
        const g = made()
        if (!g.length) return // (an empty menu: not opened)
        setList(g)
        setFinger(by.current === 'touch' || by.current === 'pen')
      }
      setOpen(o)
      onOpenChange?.(o)
    }}>
      <ContextMenuTrigger asChild onPointerDown={(e) => { by.current = e.pointerType }} onKeyDown={() => { by.current = 'keys' }}
        onContextMenu={(e) => { if (!made().length) e.preventDefault() }}>{children}</ContextMenuTrigger>
      <ContextMenuContent
          onPointerDownOutside={outsideOf(() => content.current)}
        ref={content} className="min-w-52" data-by={finger ? 'finger' : 'mouse'}
        // (the button that opened it let go, over whichever item came up there: that's no choice)
        onPointerUpCapture={(e) => { if (e.button === 2) e.stopPropagation() }}
        // (the keys shown work with the menu open too: as if the item were clicked; one in a submenu not open, run as it is)
        onKeyDownCapture={(e) => {
          const item = everyRow(list).find((i) => i.run && i.key && isKey(e.nativeEvent, i.key))
          if (!item) return
          e.preventDefault()
          e.stopPropagation()
          const row = content.current?.ownerDocument.querySelector<HTMLElement>(`[data-slot^="context-menu"] [data-item="${CSS.escape(item.label)}"]`)
          if (row) return row.click()
          pick(item)
          setOpen(false)
          onOpenChange?.(false)
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          after.current?.()
          after.current = undefined
        }}
      >
        <MenuRows groups={list} kit={KIT} finger={finger} pick={pick} />
      </ContextMenuContent>
    </ContextMenu>
  )
}
