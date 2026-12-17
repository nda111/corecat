// One place's rows or cards: a folder's, what a search found, what was used lately. Two of them for a moment as one place gives way to
// another, so each has its own list, its own scrolling and all that hangs on them. Only those near sight have anything in them
// (components/long-list): thousands open, sort and search as ten do.
import type { Node } from '@corecat/client/files'
import { cn } from 'cn'
import { Lock, MoreVertical } from 'lucide-react'
import { AnimatePresence, motion, useIsPresent, type Variants } from 'motion/react'
import { createContext, memo, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { MenuItem } from '../components/action-menu'
import { ButtonMenu } from '../components/button-menu'
import { LongList, LongRow, type LongListHandle } from '../components/long-list'
import { ScrollArea, type ScrollAreaHandle } from '../components/scroll-area'
import { Spinner } from '../components/spinner'
import type { Dragging } from '../lib/drag'
import { useList, type ListOptions } from '../lib/list'
import type { Selection } from '../lib/selection'
import { easeOutSoft, stillNow, transitions } from '../motion'
import { Name } from './naming'
import { day, KindIcon, Picture, sized, type DriveFiles } from './parts'
import type { DriveWord, Lang } from './words'

/** Which way it's come to: into a folder, up out of one, or over it (elsewhere; another list in the same place): no direction, both crossing */
export type Way = 'in' | 'out' | 'over'
const CROSS = 0.18
const GO: Variants = {
  hidden: (way: Way) => (stillNow() ? { opacity: 0 } : { opacity: 0, x: way === 'in' ? 24 : way === 'out' ? -24 : 0 }),
  shown: (way: Way) => ({ opacity: 1, x: 0, transition: way === 'over' ? { duration: CROSS, ease: 'easeInOut' } : { duration: 0.24, ease: easeOutSoft } }),
  gone: (way: Way) => ({ opacity: 0, x: stillNow() ? 0 : way === 'in' ? -16 : way === 'out' ? 16 : 0, transition: way === 'over' ? { duration: CROSS, ease: 'easeInOut' } : transitions.fast }),
}

/** What a row does, as it is at the press (not as it was drawn) */
export type RowDoes = {
  written: (n: Node, name: string, how: 'enter' | 'left') => Promise<string | null>
  unwrite: () => void
  open: (id: string) => void
  menu: (n: Node) => MenuItem[][]
  goWhere: (n: Node) => void
  beside: (n: Node) => void
}
export type RowLook = {
  t: (key: DriveWord, vars?: Record<string, string | number>) => string
  files: DriveFiles; lang: Lang; touch: boolean; grid: boolean; narrow: boolean
  /** what's looked for: marked in the names */
  finding: string
  /** they're what a search found: each with where it is */
  found: boolean
  whereOf: (n: Node) => string
  /** its ⋮, on a touch screen */
  menus: boolean
  does: RefObject<RowDoes>
}
const Look = createContext<RowLook | null>(null)

/** A path as far as it fits: its end is what tells where something is */
const endOf = (path: string, most = 26) => { const all = path.split(' / '); let k = all.length - 1; while (k > 0 && all.slice(k - 1).join(' / ').length <= most) k--; return (k ? '… / ' : '') + all.slice(k).join(' / ') }

/** A name with what was looked for marked in it */
export function marked(name: string, text: string): ReactNode {
  const q = text.trim().toLowerCase(), low = name.toLowerCase()
  if (!q || low.length !== name.length) return name
  const out: ReactNode[] = []
  let at = 0
  for (let k = low.indexOf(q); k >= 0; k = low.indexOf(q, at)) { out.push(name.slice(at, k), <mark key={k} className="text-primary bg-transparent font-semibold">{name.slice(k, k + q.length)}</mark>); at = k + q.length }
  return at ? [...out, name.slice(at)] : name
}

const Row = memo(function Row({ n, name, naming, slow, aside }: { n: Node; name: string; naming: boolean; /** being read, for a while now */ slow: boolean; /** only seen: not one of the list's */ aside: boolean }) {
  const { t, files, lang, touch, grid, narrow, finding, found, whereOf, menus, does } = useContext(Look)!
  const title = (
    <Name text={name} shown={finding && !n.name_locked ? marked(name, finding) : undefined} file={n.kind === 'file'} naming={naming} label={t(n.kind === 'folder' ? 'folderName' : 'fileName')} center={grid} className={grid ? 'font-medium' : undefined}
      onName={(to, how) => does.current.written(n, to, how)} onEnd={() => does.current.unwrite()}>{n.locked ? <Lock aria-label={t('locked')} className="text-muted-foreground size-3 shrink-0" /> : null}</Name>
  )
  const wait = (className: string) => <AnimatePresence>{slow && <motion.span key="wait" data-drive-slow role="status" aria-label={t('opening')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast} className="absolute inset-0 grid place-items-center"><Spinner className={cn('delay-0', className)} /></motion.span>}</AnimatePresence>
  const where = found && n.path ? (
    <button type="button" title={`${whereOf(n)}\n${t('goWhere')}`} tabIndex={-1} data-drive-where onClick={() => does.current.goWhere(n)} className="hover:text-foreground min-w-0 truncate rounded underline-offset-2 hover:underline">{endOf(whereOf(n))}</button>
  ) : null
  if (grid) return (
    <span className={cn('flex flex-col gap-1 p-2', aside && 'opacity-45')}>
      <span className="relative"><span className={cn('block transition-opacity duration-150', slow && 'opacity-30')}><Picture files={files} n={n} name={name} /></span>{wait('size-6')}</span>
      <span className="grid min-w-0 text-xs">{title}</span>
      <span className="text-muted-foreground grid h-4 min-w-0 justify-center text-center text-[11px] leading-4">{where ?? <span className="truncate">{sized(n)}</span>}</span>
    </span>
  )
  return (
    <span className={cn('flex min-h-9 items-center gap-2.5 px-2 py-1 pointer-coarse:min-h-12', aside && 'opacity-45')}>
      <span className="relative shrink-0"><KindIcon n={n} name={name} className={cn('size-4 transition-opacity duration-150', slow && 'opacity-0')} />{wait('size-4')}</span>
      <span className="grid min-w-0 flex-1">
        <span className="grid min-w-0 text-sm">{title}</span>
        {touch ? <span className="text-muted-foreground grid h-4 min-w-0 justify-start text-[11px] leading-4">{where ?? <span className="truncate">{[sized(n), day(n.changed, lang)].filter(Boolean).join(' · ')}</span>}</span> : null}
      </span>
      {!touch && !narrow && <span className={cn('text-muted-foreground grid shrink-0 text-right text-xs tabular-nums', found ? 'w-40 justify-end' : 'w-24')}>{where ?? day(n.changed, lang)}</span>}
      {!touch && <span className="text-muted-foreground w-16 shrink-0 text-right text-xs tabular-nums">{sized(n)}</span>}
      {menus && !aside && !naming && (
        <span onPointerDown={(e) => e.stopPropagation()} className="-my-1 -mr-1 shrink-0"><RowMenu n={n} name={name} /></span>
      )}
    </span>
  )
})
/** What's in it is made as it's pressed */
function RowMenu({ n, name }: { n: Node; name: string }) {
  const { t, does } = useContext(Look)!, [items, setItems] = useState<MenuItem[][]>([]), make = () => setItems(does.current.menu(n))
  return (
    <span onPointerDownCapture={make} onKeyDownCapture={make}>
      <ButtonMenu label={name} items={items}>
        <button type="button" aria-label={t('more')} className="text-muted-foreground active:bg-accent grid size-9 place-items-center rounded-md"><MoreVertical className="size-4" /></button>
      </ButtonMenu>
    </span>
  )
}

export type RowsHandle = { area: ScrollAreaHandle; long: LongListHandle; focus(): void; list(): HTMLElement | null; /** those in sight */ seen(): string[] }
type Props = {
  /** how it's reached, while it's the place shown (one going out is there too) */
  at: RefObject<RowsHandle | null>
  way: Way; look: RowLook
  nodes: Node[]
  /** under them, only seen: the files where one is being saved */
  aside: Node[]
  named: (n: Node) => string
  /** the key a row has in the page (a folder made keeps its draft's) */
  keyOf: (id: string) => string
  naming: string | null; slow: string | null
  still: boolean; several: boolean
  drag: Dragging<never>; pick: Selection
  click: ListOptions<never>['click']
  /** how far it's scrolled as it comes */
  top?: number
  /** (in a ScrollArea's room: how wide it is) */
  wide: number
}

const GAP = 4, PAD = 6, CARD = 116
/** How high a card is in a list this wide: rows not seen yet are thought to be so */
const cardHigh = (wide: number) => { const room = wide - 2 * PAD, n = Math.max(1, Math.floor((room + GAP) / (CARD + GAP))), w = (room - GAP * (n - 1)) / n; return 16 + ((w - 16) * 3) / 4 + 4 + 16 + 4 + 16 }

/** (drawn again only as what's in the place changes, not for each thing said beside it) */
export const Rows = memo(function Rows({ at, way, look, nodes, aside, named, keyOf, naming, slow, still, several, drag, pick, click, top, wide }: Props) {
  const here = useIsPresent(), area = useRef<ScrollAreaHandle>(null), long = useRef<LongListHandle>(null), { grid, touch, does } = look
  const all = useMemo(() => [...nodes, ...aside], [nodes, aside]), ids = useMemo(() => nodes.map((n) => n.id), [nodes]), keys = useMemo(() => all.map((n) => keyOf(n.id)), [all])
  const list = useList<never>({
    drag, pick, id: pick.name, keys: ids, axis: grid ? 'grid' : 'y', onOpen: (id) => does.current.open(id), box: several, back: here, click,
    reveal: (id) => void long.current?.show(keyOf(id)),
  })
  const element = () => area.current?.element.querySelector<HTMLElement>('[data-list]') ?? null
  useLayoutEffect(() => {
    if (!here) return
    const own = at.current = { area: area.current!, long: long.current!, focus: () => element()?.focus({ preventScroll: true }), list: element, seen: () => {
      const view = area.current!.element.getBoundingClientRect()
      return [...element()?.querySelectorAll<HTMLElement>('[data-key]:not([data-leaving])') ?? []].filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > view.top && r.top < view.bottom }).map((el) => el.dataset.key!)
    } }
    return () => { if (at.current === own) at.current = null }
  }, [here])
  useLayoutEffect(() => { if (top) { area.current!.element.scrollTop = top; queueMicrotask(() => long.current?.look()) } }, [])
  return (
    <motion.div custom={way} variants={GO} initial="hidden" animate="shown" exit="gone" data-drive-place={here ? 'here' : 'left'} inert={!here} aria-hidden={!here || undefined} className="absolute inset-0 flex flex-col">
      <Look value={look}>
        <ScrollArea ref={area} className="min-h-0 flex-1">
          <div {...list.props} aria-multiselectable={several} aria-label={look.t('files')} className={cn('relative min-h-40 flex-1 p-1.5 outline-none', grid && 'grid content-start gap-1')} style={grid ? { gridTemplateColumns: `repeat(auto-fill, minmax(${CARD}px, 1fr))` } : undefined}>
            <LongList ref={long} keys={keys} grid={grid} still={still} estimate={grid ? cardHigh(wide) : touch ? 48 : 36}>
              {all.map((n, i) => {
                const seen = i >= nodes.length, name = named(n), node = { 'data-drive-node': name, 'data-kind': n.kind }
                return seen ? (
                  <LongRow key={keys[i]} id={keys[i]!} {...node} data-drive-aside="" aria-hidden onClick={() => does.current.beside(n)} className="cursor-default overflow-clip rounded-md select-none">
                    <Row n={n} name={name} naming={false} slow={false} aside />
                  </LongRow>
                ) : (
                  <LongRow key={keys[i]} id={keys[i]!} {...list.item(n.id)} {...node} aria-label={name} onDoubleClick={() => { if (!touch) does.current.open(n.id) }}
                    // (its whole name, only where it's cut short)
                    onPointerEnter={(e) => { const shown = e.currentTarget.querySelector<HTMLElement>('[data-drive-name]'); e.currentTarget.title = shown && shown.scrollWidth > shown.clientWidth ? name : '' }}
                    className={cn('hover:bg-accent/60 data-picked:bg-selected data-cursor:ring-primary/30 cursor-default rounded-md transition-[background-color,box-shadow] duration-150 select-none data-cursor:ring-1 data-cursor:ring-inset', naming !== n.id && 'overflow-clip')}>
                    <Row n={n} name={name} naming={naming === n.id} slow={slow === n.id} aside={false} />
                  </LongRow>
                )
              })}
            </LongList>
          </div>
        </ScrollArea>
      </Look>
    </motion.div>
  )
})
