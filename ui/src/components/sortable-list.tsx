import { cn } from 'cn'
import { GripVertical } from 'lucide-react'
import { Reorder, useDragControls } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { transitions } from '../motion'
import { ScrollArea } from './scroll-area'

type Props<T extends { id: string }> = {
  items: T[]
  /** what an item's handle is for, for a screen reader */
  handleLabel: (item: T) => string
  className?: string
  onChange: (items: T[]) => void
  children: (item: T) => ReactNode
}

/** A short list put in order by hand: each item has a handle to drag it up and down by (or the arrow keys, on it) */
export function SortableList<T extends { id: string }>({ items, handleLabel, className, onChange, children }: Props<T>) {
  const byId = new Map(items.map((i) => [i.id, i]))
  const [held, setHeld] = useState<string | null>(null)
  return (
    <ScrollArea className={cn('rounded-md border', className)}>
      {/* (clipped: an item dragged past an end doesn't make the list longer) */}
      <Reorder.Group
        axis="y" values={items.map((i) => i.id)} onReorder={(ids: string[]) => onChange(ids.map((id) => byId.get(id)!))}
        className="flex flex-col overflow-clip p-1"
      >
        {items.map((item, i) => (
          <Item
            key={item.id} id={item.id} label={handleLabel(item)} held={held === item.id} quiet={held !== null} onHold={(on) => setHeld(on ? item.id : null)}
            onStep={(way) => {
              const to = i + way
              if (to < 0 || to >= items.length) return
              const next = [...items]
              next.splice(to, 0, ...next.splice(i, 1))
              onChange(next)
            }}
          >
            {children(item)}
          </Item>
        ))}
      </Reorder.Group>
    </ScrollArea>
  )
}

function Item({ id, label, held, quiet, onHold, onStep, children }: { id: string; label: string; held: boolean; quiet: boolean; onHold: (on: boolean) => void; onStep: (way: 1 | -1) => void; children: ReactNode }) {
  const controls = useDragControls()
  return (
    <Reorder.Item
      value={id} tabIndex={-1} /* (the handle has the focus) */ dragListener={false} dragControls={controls} transition={{ layout: transitions.move }} data-sortable={id}
      whileDrag={{ boxShadow: '0 6px 18px rgb(0 0 0 / .18)', zIndex: 1 }}
      onDragStart={() => onHold(true)} onDragEnd={() => onHold(false)}
      // (while one is dragged the others pass under the pointer: they don't answer to it)
      className={cn('relative flex min-h-9 shrink-0 items-center gap-1 rounded-sm pr-2 transition-colors duration-200', held ? 'bg-accent' : quiet ? 'bg-background' : 'bg-background hover:bg-accent')}
    >
      <button
        type="button" aria-label={label} onPointerDown={(e) => controls.start(e)}
        onKeyDown={(e) => {
          const way = { ArrowUp: -1 as const, ArrowDown: 1 as const }[e.key]
          if (!way) return
          e.preventDefault()
          onStep(way)
        }}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring grid h-8 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-sm transition-colors outline-none focus-visible:ring-2 active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
      {children}
    </Reorder.Item>
  )
}
