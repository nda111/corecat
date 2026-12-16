// A long list by itself (?long=2000; &grid, a grid of cards; &narrow, rows of one line or two), for test/long.py: as an app has one, each
// row with a good many elements in it, picked by corecat's useList, dragged within it, with things coming, going and put in another order.
import { Trash2 } from 'lucide-react'
import { motion } from 'motion/react'
import { memo, useMemo, useRef, useState } from 'react'
import { ActionMenu } from '../src/components/action-menu'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../src/components/dialog'
import { LongList, LongRow, NearList, useNear, type LongListHandle } from '../src/components/long-list'
import { ScrollArea } from '../src/components/scroll-area'
import { useList } from '../src/lib/list'
import { createDrag } from '../src/lib/drag'
import { createSelection } from '../src/lib/selection'

type Thing = { id: string; n: number; name: string }
const make = (n: number): Thing => ({ id: `t${n}`, n, name: n % 7 === 3 ? `Thing ${n}, whose name is so long that a narrow list has it on a second line` : `Thing ${n}` })
const drag = createDrag<string[]>(), picks = createSelection('long')
let drawn = 0
Object.assign(window, { __drawn: () => drawn, __picked: () => [...picks.get()] })

const Content = memo(function Content({ it, grid, narrow }: { it: Thing; grid: boolean; narrow: boolean }) {
  drawn++
  const on = picks.useHas(it.id)
  return (
    <div data-item={it.id} className={`${on ? 'bg-selected' : 'hover:bg-accent/60'} ${grid ? 'flex h-24 flex-col' : 'flex items-center gap-2'} rounded px-2 py-1.5 text-sm`}>
      <span className={narrow ? 'min-w-0 flex-1' : 'min-w-0 flex-1 truncate'}>{it.name}</span>
      {Array.from({ length: grid ? 4 : 14 }, (_, i) => <span key={i} className="flex"><span><b className="text-muted-foreground text-xs font-normal">{i}</b></span></span>)}
      <input aria-label={`Note ${it.n}`} className="w-10 border text-xs" data-no-pick />
    </div>
  )
})

export function LongDemo({ count, grid, narrow }: { count: number; grid: boolean; narrow: boolean }) {
  const [things, setThings] = useState(() => Array.from({ length: count }, (_, i) => make(i))), next = useRef(count)
  const [open, setOpen] = useState<string | null>(null), long = useRef<LongListHandle>(null), [menu, setMenu] = useState<string | null>(null)
  const keys = useMemo(() => things.map((t) => t.id), [things])
  const dragging = drag.useDragging()
  const list = useList({
    drag, pick: picks, id: 'long', keys, axis: grid ? 'grid' : 'y', payload: (k) => k, onOpen: setOpen,
    reveal: (key) => long.current?.show(key), scroller: () => document.querySelector<HTMLElement>('#long [data-scroller]'),
    onMove: (moved, to) => setThings((now) => { const set = new Set(moved), rest = now.filter((t) => !set.has(t.id)); rest.splice(to.index, 0, ...now.filter((t) => set.has(t.id))); return rest }),
  })
  Object.assign(window, {
    __long: long, __keys: () => keys,
    __add: (at: number, n = 1) => setThings((now) => [...now.slice(0, at), ...Array.from({ length: n }, () => make(next.current++)), ...now.slice(at)]),
    __remove: (ids: string[]) => setThings((now) => { const set = new Set(ids); return now.filter((t) => !set.has(t.id)) }),
    __turn: () => setThings((now) => [...now].reverse()), __only: (n: number) => setThings((now) => now.slice(0, n)),
  })
  return (
    <div id="long" className="flex h-screen flex-col" style={narrow ? { width: 380 } : undefined}>
      <ActionMenu groups={[[{ label: `Delete ${menu}`, icon: Trash2, run: () => void (menu && setThings((now) => now.filter((t) => t.id !== menu))) }]]}>
        <div className="flex min-h-0 flex-1 flex-col" onContextMenuCapture={(e) => setMenu((e.target as Element).closest<HTMLElement>('[data-key]')?.dataset.key ?? null)}>
          <ScrollArea className="flex-1" label="Things">
            <div {...list.props} aria-label="Things" className={`relative outline-none ${grid ? 'grid grid-cols-[repeat(auto-fill,148px)] justify-between gap-x-2 gap-y-1 px-4 pt-3 pb-16' : 'flex min-h-full flex-col pt-1 pb-16'}`}>
              <LongList ref={long} keys={keys} estimate={grid ? 96 : 32} grid={grid} still={!!dragging}>
                {things.map((t) => (
                  <LongRow key={t.id} id={t.id} {...list.item(t.id)} className="shrink-0 overflow-clip" far={{ 'aria-label': t.name }}>
                    <Content it={t} grid={grid} narrow={narrow} />
                  </LongRow>
                ))}
              </LongList>
            </div>
          </ScrollArea>
        </div>
      </ActionMenu>
      <Dialog open={!!open} onOpenChange={(o) => { if (!o) setOpen(null) }}><DialogContent><DialogTitle>{open}</DialogTitle><DialogDescription>Opened</DialogDescription></DialogContent></Dialog>
    </div>
  )
}

// (cards, only their bodies left out far from sight: ?long=200&cards; &heavy: four columns of them, level, each of fifty rows with a menu)
function Line({ i }: { i: number }) {
  return (
    <ActionMenu groups={[[{ label: 'Copy', icon: Trash2, run: () => {} }]]}>
      <motion.p layout="position" data-line className="flex h-6 gap-1 px-2 text-sm">{Array.from({ length: 5 }, (_, k) => <span key={k}><b>{i}</b></span>)}</motion.p>
    </ActionMenu>
  )
}
function Card({ id, heavy }: { id: string; heavy: boolean }) {
  const { ref, near, room } = useNear(id, heavy ? 1200 : 200), [open, setOpen] = useState(true)
  return (
    <section data-card={id} className="m-2 rounded border">
      <button type="button" className="p-2" onClick={() => setOpen(!open)}>{id}</button>
      <div ref={ref} style={near ? undefined : { height: room }}>{near && open && Array.from({ length: heavy ? 50 : 5 + (+id.slice(1) % 9) }, (_, i) => (heavy ? <Line key={i} i={i} /> : <p key={i} data-line className="h-6 px-2">{i}</p>))}</div>
    </section>
  )
}
function Cards({ keys, heavy, name }: { keys: string[]; heavy: boolean; name: string }) {
  const long = useRef<LongListHandle>(null)
  Object.assign(window, { [name]: long })
  return <div><NearList ref={long} keys={keys}>{keys.map((k) => <Card key={k} id={k} heavy={heavy} />)}</NearList></div>
}
export function CardsDemo({ count, heavy }: { count: number; heavy: boolean }) {
  const columns = useMemo(() => Array.from({ length: heavy ? 4 : 1 }, (_, c) => Array.from({ length: count }, (_, i) => `c${i}`).filter((_, i) => !heavy || i % 4 === c)), [count, heavy])
  return <div id="long" className="flex h-screen flex-col"><ScrollArea className="flex-1" label="Cards"><div className={heavy ? 'grid grid-cols-4' : undefined}>{columns.map((keys, c) => <Cards key={c} keys={keys} heavy={heavy} name={c ? `__long${c}` : '__long'} />)}</div></ScrollArea></div>
}
