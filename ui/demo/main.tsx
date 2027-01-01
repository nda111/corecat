// Each component of @corecat/ui once, in the colours of the app asked for (?app=pdfcat|bibcat|tabcat|dbcat; none: the hub's), light or
// dark (?mode=dark): to look at, and for Playwright to photograph beside the apps' own screens.
import './demo.css'
import { startTransition, StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { press } from '../src/lib/press'
import { createRoot } from 'react-dom/client'
import { Bold, Italic, Underline, Folder, Inbox, Star, Settings, PanelLeft, Plus, Eye, Image as ImageIcon } from 'lucide-react'
import { Rail, useRail } from '../src/components/rail'
import { TreePicker, type TreeItem } from '../src/components/tree-picker'
import { toast } from 'sonner'
import { Avatar, PALETTE } from '../src/components/avatar'
import { Button } from '../src/components/button'
import { Drawer } from '../src/components/drawer'
import { SideFoot, SideHead, SideRow } from '../src/components/app-sidebar'
import { Bulb, NEWS_WORDS, NewsDialog, useNews, type News, type NewsItem } from '../src/components/whats-new'
import { Search as SearchIcon, Folder as FolderIcon, Languages as LanguagesIcon, Mail as MailIcon2, Star as StarIcon, Trash2 as TrashIcon, UserRound } from 'lucide-react'
import { useBack } from '../src/lib/back'
import { useSettled } from '../src/lib/marquee'
import { FirstConnectDialog } from '../src/first-connect'
import { Checkbox } from '../src/components/checkbox'
import { ChoiceMenu } from '../src/components/choice-menu'
import { CopyBox } from '../src/components/copy-box'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '../src/components/dialog'
import { Fading } from '../src/components/fading'
import { Input } from '../src/components/input'
import { NumberInput } from '../src/components/number-input'
import { PasswordInput } from '../src/components/password-input'
import { Radio } from '../src/components/radio'
import { Segmented } from '../src/components/segmented'
import { Select } from '../src/components/select'
import { Slider } from '../src/components/slider'
import { Spinner } from '../src/components/spinner'
import { Loading } from '../src/components/loading'
import { Drive } from './drive-demo'
import { AskPage, CatTurnPage, CommandPage } from './ask-demo'
import { CardsDemo, LongDemo } from './long-demo'
import { LateField, NodeSharing, Sharing } from './share-demo'
import { ActionMenu, type MenuItem } from '../src/components/action-menu'
import { ButtonMenu } from '../src/components/button-menu'
import { Copy as CopyIcon, FileDown, FileImage, FileText, FolderOpen, MoreHorizontal as MoreIcon, Pencil as PencilIcon } from 'lucide-react'
import { Trash2 as RemoveIcon } from 'lucide-react'
import { AccountButton, AccountDialog, type AccountConn } from '../src/account'
import { confirm, ConfirmHost } from '../src/components/confirm'
import { AnimatePresence, motion } from 'motion/react'
import { Toaster } from '../src/components/toaster'
import { ChangingText } from '../src/components/changing-text'
import { setMotion } from '../src/motion'
import { Tooltips } from '../src/components/tooltips'
import { setApp } from '../src/lib/app'
import { createDrag } from '../src/lib/drag'
import { useList, useListBox, type DropKeys, type ListTo } from '../src/lib/list'
import { GlideList } from '../src/components/glide-list'
import { askVault, useVaultField, VaultDialog, VaultField } from '../src/components/vault-dialog'
import { create, openText, sealText, unlock, type VaultSetup, type VaultStore } from '@corecat/client/vault'
import { ScrollArea } from '../src/components/scroll-area'
import { createSelection } from '../src/lib/selection'
import { scrollFeel } from '../src/lib/scroll-feel'
import { leave } from '../src/lib/leaving'
import '../src/lib/arrive'
import { SortableTree } from '../src/components/sortable-tree'
import { cn } from 'cn'
import { moveIn as treeMoveIn } from '../src/lib/tree'
import { ChevronRight, MessageSquare } from 'lucide-react'

const params = new URLSearchParams(location.search)
// (?writes: the app keeps its settings and opens its database as soon as it loads, as an app does: a first visit stays one)
if (params.has('writes')) { localStorage.setItem('demo:settings', '{}'); localStorage.setItem('corecat:device', 'd-new'); indexedDB.open('demo-app') }
const app = params.get('app')
if (app === 'pdfcat') await import('../src/themes/pdfcat.css')
if (app === 'bibcat') await import('../src/themes/bibcat.css')
if (app === 'dbcat') await import('../src/themes/dbcat.css')
if (app === 'tabcat') await import('../src/themes/tabcat.css')
if (params.get('mode')) document.documentElement.dataset.theme = params.get('mode')!
if (params.get('motion')) setMotion(params.get('motion'))
setApp(app || 'hub')
if (params.get('seen')) localStorage.setItem(`corecat-news-seen:${app || 'hub'}`, params.get('seen')!)
document.title = `@corecat/ui · ${app || 'hub'}`

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] items-center gap-4 border-b border-border py-3 last:border-0">
      <div className="text-muted-foreground text-sm">{label}</div>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  )
}

// (lists: two down that pick together and things go between, one across, a grid; picked by clicks, keys or a box, dragged)
type Moved = { keys: string[] }
const drag = createDrag<Moved>({ kind: () => 'thing' })
const words = createSelection('words'), tabs = createSelection('tabs'), tiles = createSelection('tiles')
/** `keys` taken out of wherever they are in `lists`, and put in `to` at `index` among the rest */
function moveIn(lists: Record<string, string[]>, keys: string[], to: ListTo) {
  const out = Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, l.filter((x) => !keys.includes(x))]))
  out[to.list]!.splice(to.index, 0, ...keys)
  return out
}
/** copies of `keys` (new keys of their own) put in `to` at `index` among all, what was copied staying where it is */
let copies = 0
function copyIn(lists: Record<string, string[]>, keys: string[], to: ListTo) {
  const out = { ...lists, [to.list]: [...lists[to.list]!] }
  out[to.list]!.splice(to.index, 0, ...keys.map((k) => `${k.replace(/ \+\d+$/, '')} +${++copies}`))
  return out
}
/** what the last drop was told (for Playwright) */
const said = (to: ListTo, keys: DropKeys) => { (window as unknown as { __dropped: unknown[] }).__dropped ??= []; (window as unknown as { __dropped: unknown[] }).__dropped.push({ ...to, ...keys }) }
/** (what hangs on how many are picked, as an app's bar: held while a box is drawn) */
function PickedBar() {
  const n = useSettled(words.use().size)
  return <span id="picked-bar" data-n={n} className={n ? 'opacity-100' : 'opacity-30'}>{n === 1 ? 'one' : n ? 'some' : 'none'}</span>
}
function Words({ id, lists, setLists }: { id: string; lists: Record<string, string[]>; setLists: (f: (l: Record<string, string[]>) => Record<string, string[]>) => void }) {
  const list = useList({ drag, pick: words, id, keys: lists[id]!, copy: true, payload: (keys) => ({ keys }), takes: (p) => p.keys.every((k) => !k.startsWith('#') && !/^[AB]-/.test(k)), onMove: (p, to, keys) => { said(to, keys); setLists((l) => (keys.ctrl ? copyIn : moveIn)(l, p.keys, to)) } })
  return (
    <ul {...list.props} className="relative min-h-28 w-36 rounded-md border p-1 text-sm">
      {lists[id]!.map((w) => <li key={w} {...list.item(w)} className="cursor-default rounded px-2 py-1 select-none">{w}</li>)}
    </ul>
  )
}
// (a board: columns of cards that pick together, one box across them; each card's rows a list of their own, links; the cards' heads
// clicked as tabcat 1.x did: a plain click folds it, Ctrl or Shift turns its pick over; a bin to drop cards into, which leave slowly)
const cards = createSelection('cards'), rowsPick = createSelection('rows')
type Board = { cols: Record<string, string[]>; rows: Record<string, string[]> }
function Card({ name, list, board, setBoard, leaving }: { name: string; list: ReturnType<typeof useList<Moved>>; board: Board; setBoard: (f: (b: Board) => Board) => void; leaving?: boolean }) {
  const [folded, setFolded] = useState(false)
  const rows = useList({ drag, pick: rowsPick, id: `rows:${name}`, keys: board.rows[name]!, controls: 'button', payload: (keys) => ({ keys }), takes: (p) => p.keys.every((k) => k.includes('.')), onMove: (p, to) => setBoard((b) => ({ ...b, rows: moveIn(b.rows, p.keys, { ...to, list: to.list.slice(5) }) })) })
  return (
    <li {...(leaving ? { 'data-leaving': '' } : list.item(name))} data-folded={folded ? '' : undefined} className="bg-card w-40 rounded-md border p-1.5 text-xs select-none" onClickCapture={(e) => { if ((e.target as Element).closest('.card-head') && !e.ctrlKey && !e.metaKey && !e.shiftKey) setFolded((f) => !f) }}>
      <div className="card-head px-1 font-semibold">{name}</div>
      {!folded && (
        <ul {...rows.props} className="min-h-6 pt-1 pb-3">
          {board.rows[name]!.map((r) => r.endsWith('1')
            ? <a key={r} href={`#${r}`} {...rows.item(r)} onClick={(e) => e.preventDefault()} className="block rounded px-1 py-0.5">{r}</a>
            : <li key={r} {...rows.item(r)} className="rounded px-1 py-0.5"><a href={`#${r}`} onClick={(e) => e.preventDefault()}>{r}</a></li>)}
        </ul>
      )}
    </li>
  )
}
function Column({ id, board, setBoard, gone }: { id: string; board: Board; setBoard: (f: (b: Board) => Board) => void; gone: string[] }) {
  const list = useList({
    drag, pick: cards, id, keys: board.cols[id]!, box: false, payload: (keys) => ({ keys }), takes: (p) => p.keys.every((k) => k.startsWith('Card')),
    onMove: (p, to) => setBoard((b) => ({ ...b, cols: moveIn(b.cols, p.keys, to) })),
    // (1.x: a plain click is the head's (it folds); Ctrl or Shift turns this one's pick over, no range)
    click: (key, keys) => { if (keys.ctrl || keys.shift) cards.toggle(key) },
  })
  return (
    <ul {...list.props} id={`col-${id}`} className="flex min-h-40 w-44 flex-col gap-1.5 rounded-md border border-dashed p-1.5">
      {board.cols[id]!.map((c) => <Card key={c} name={c} list={list} board={board} setBoard={setBoard} />)}
      {gone.map((c) => <Card key={c} name={c} list={list} board={board} setBoard={setBoard} leaving />)}
    </ul>
  )
}
/** Rail's demo: a heading and counts only open; rows square in the rail, a + at the list's end there */
function RailBody({ onFold }: { onFold: () => void }) {
  const { shut } = useRail()
  const rows = [{ name: 'Inbox', icon: Inbox, n: 12 }, { name: 'Reading list for the long weekend', icon: Star, n: 3 }, { name: 'Projects', icon: Folder, n: 40 }]
  return (
    <div className={shut ? 'flex h-full flex-col items-center gap-1 py-2' : 'flex h-full flex-col gap-1 p-2'} id="rail-body">
      <button data-rail-glide id="rail-toggle" title={shut ? 'Open' : 'Fold'} data-tip-at="side" onClick={onFold} className="hover:bg-accent grid size-9 shrink-0 place-items-center rounded-md"><PanelLeft className="size-4" /></button>
      {!shut && <h4 className="text-muted-foreground px-2 pt-1 text-xs font-semibold">Workspaces</h4>}
      {rows.map((r) => (
        <button key={r.name} data-rail-glide title={shut ? r.name : undefined} data-tip-at="side" className={shut ? 'hover:bg-accent grid size-9 shrink-0 place-items-center rounded-md' : 'hover:bg-accent flex h-9 items-center gap-2 rounded-md px-2 text-left text-sm'}>
          <r.icon className="size-4 shrink-0" />
          <span data-rail-label className="min-w-0 flex-1 truncate">{r.name}</span>
          <span data-rail-label className="text-muted-foreground text-xs">{r.n}</span>
        </button>
      ))}
      {shut && <button data-rail-glide title="New" data-tip-at="side" className="hover:bg-accent grid size-9 shrink-0 place-items-center rounded-md"><Plus className="size-4" /></button>}
      <button data-rail-glide className={shut ? 'hover:bg-accent mt-auto grid size-9 place-items-center rounded-md' : 'hover:bg-accent mt-auto flex h-9 items-center gap-2 rounded-md px-2 text-sm'} title={shut ? 'Settings' : undefined} data-tip-at="side"><Settings className="size-4 shrink-0" /><span data-rail-label>Settings</span></button>
    </div>
  )
}
// (?slow: the app takes a while to draw a press, as a big one does: for the tests of Rail's frames)
const SLOW = new URLSearchParams(location.search).has('slow')
function RailDemo() {
  const [open, setOpen] = useState(true)
  if (SLOW) for (const t = performance.now(); performance.now() - t < 12;);
  return <div className="border-border flex h-64 w-[420px] overflow-hidden rounded-lg border"><Rail open={open} width={240} label="Workspaces" className="border-border border-r" ><RailBody onFold={() => setOpen((o) => !o)} /></Rail><div className="text-muted-foreground flex-1 p-3 text-sm">The page beside it.</div></div>
}

/** TreePicker's demo: two workspaces' groups and folders, one name too long, a folder deep in */
const PLACES: TreeItem[] = [
  { value: 'g1', label: 'Reading', icon: '📚', heading: 'Work › Research' },
  { value: 'f1', label: 'Papers', icon: <Folder className="size-4 text-muted-foreground" />, heading: 'Work › Research', trail: ['Reading'], small: true },
  { value: 'f2', label: 'Surveys', icon: <Folder className="size-4 text-muted-foreground" />, heading: 'Work › Research', trail: ['Reading', 'Papers'], small: true },
  { value: 'f3', label: 'Deep', icon: <Folder className="size-4 text-muted-foreground" />, heading: 'Work › Research', trail: ['Reading', 'Papers', 'Surveys', 'Older', 'Oldest'], small: true },
  { value: 'g2', label: 'Tools', icon: <span className="bg-selected text-primary grid size-[18px] place-items-center rounded-[5px] text-[11px] font-semibold">T</span>, heading: 'Work › Research' },
  { value: 'g3', label: 'A group with a name much too long to be shown whole in the button or the list', icon: '🗂️', heading: 'Work › Admin' },
  ...Array.from({ length: 14 }, (_, i) => ({ value: `h${i}`, label: `Recipes ${i + 1}`, icon: '🍲', heading: 'Home › Kitchen' })),
]
function TreeDemo() {
  const [to, setTo] = useState<string | null>(null)
  return <div className="w-80" id="tree-demo"><TreePicker label="Save to" items={PLACES} value={to} onChange={setTo} text={{ search: 'Search groups and folders', empty: 'Nothing found', none: 'Inbox (a new group)', noneHint: 'A new group in the first workspace', noneIcon: '📥' }}
    // (for the tests: each time it's laid out, the list's height)
    onLaidOut={(p) => { const w = window as unknown as { __laid: (number | null)[] }; (w.__laid ??= []).push(p ? Math.round(p.firstElementChild!.getBoundingClientRect().height) : null) }} /></div>
}

function BoardDemo() {
  const [board, setBoard] = useState<Board>({
    cols: { c1: ['Card A', 'Card B'], c2: ['Card C'] },
    rows: { 'Card A': ['a.1', 'a.2', 'a.3'], 'Card B': ['b.1', 'b.2'], 'Card C': ['c.1', 'c.2'] },
  })
  const [gone, setGone] = useState<Record<string, string[]>>({ c1: [], c2: [] })
  const box = useListBox({ pick: cards })
  const bin = useRef<HTMLDivElement>(null)
  useEffect(() => drag.addResolver((p, _at, el) => {
    if (!bin.current?.contains(el) || !p.keys.every((k) => k.startsWith('Card'))) return null
    return {
      key: 'bin', into: bin.current,
      // (they leave slowly, as an exit animation would have them: still in the page, marked)
      run: () => setBoard((b) => {
        const was = Object.fromEntries(Object.entries(b.cols).map(([c, l]) => [c, l.filter((k) => p.keys.includes(k))]))
        setGone(was)
        setTimeout(() => setGone({ c1: [], c2: [] }), 600)
        return { ...b, cols: Object.fromEntries(Object.entries(b.cols).map(([c, l]) => [c, l.filter((k) => !p.keys.includes(k))])) }
      }),
    }
  }), [])
  return (
    <div className="flex items-start gap-3">
      <div {...box.props} id="board" className="flex gap-6 rounded-md bg-muted/40 p-3">
        <Column id="c1" board={board} setBoard={setBoard} gone={gone.c1!} />
        <Column id="c2" board={board} setBoard={setBoard} gone={gone.c2!} />
      </div>
      <div ref={bin} id="bin" className="grid size-16 place-items-center rounded-md border text-xs">Bin</div>
      <span id="cards-picked" className="text-muted-foreground text-xs">{[...cards.use()].join(', ')}</span>
      <span id="rows-picked" className="text-muted-foreground text-xs">{[...rowsPick.use()].join(', ')}</span>
    </div>
  )
}
function Lists() {
  const [lists, setLists] = useState<Record<string, string[]>>({ a: ['Cats', 'Dogs', 'Owls', 'Foxes', 'Bees'], b: ['Fish', 'Crabs'] })
  const [row, setRow] = useState(['Home', 'Papers', 'Reading list', 'Work', 'Later'])
  const [grid, setGrid] = useState(Array.from({ length: 10 }, (_, i) => `#${i + 1}`))
  const across = useList({ drag, pick: tabs, id: 'row', axis: 'x', keys: row, payload: (keys) => ({ keys }), takes: (p) => p.keys.every((k) => row.includes(k)), onMove: (p, to) => setRow((r) => moveIn({ r }, p.keys, { ...to, list: 'r' }).r!) })
  const tiled = useList({ drag, pick: tiles, id: 'grid', axis: 'grid', keys: grid, payload: (keys) => ({ keys }), takes: (p) => p.keys.every((k) => k.startsWith('#')), onMove: (p, to) => setGrid((g) => moveIn({ g }, p.keys, { ...to, list: 'g' }).g!) })
  return (
    <div className="flex flex-col gap-3 p-2">
      <div className="flex gap-3">
        <Words id="a" lists={lists} setLists={setLists} />
        <Words id="b" lists={lists} setLists={setLists} />
        <ul {...tiled.props} className="grid w-56 grid-cols-4 gap-1.5 rounded-md border p-1.5 text-xs">
          {grid.map((t) => <li key={t} {...tiled.item(t)} className="bg-muted grid h-10 cursor-default place-items-center rounded select-none">{t}</li>)}
        </ul>
      </div>
      <ul {...across.props} className="flex w-fit gap-1 rounded-md border p-1 text-sm">
        {row.map((t) => <li key={t} {...across.item(t)} className="cursor-default rounded px-2.5 py-1 whitespace-nowrap select-none">{t}</li>)}
      </ul>
      <span id="picked" className="text-muted-foreground text-xs">{[...words.use()].join(', ')}</span>
      <PickedBar />
    </div>
  )
}

// (a document's pages, as pdfcat's page grid: two documents, each its own list, in a GlideList (only pages near sight in the page), in
// one area that scrolls; pages move between them, Ctrl copies)
const pagesPick = createSelection('pages')
const PAGE = { w: 40, h: 52, gap: 6, cols: 5 }
function PagesDoc({ id, docs, setDocs, area }: { id: string; docs: Record<string, string[]>; setDocs: (f: (d: Record<string, string[]>) => Record<string, string[]>) => void; area: React.RefObject<HTMLDivElement | null> }) {
  const keys = docs[id]!
  const places = useMemo(() => keys.map((key, i) => ({ key, x: (i % PAGE.cols) * (PAGE.w + PAGE.gap), y: Math.floor(i / PAGE.cols) * (PAGE.h + PAGE.gap), width: PAGE.w, height: PAGE.h })), [keys])
  const list = useList({
    drag, pick: pagesPick, id: `doc-${id}`, keys, axis: 'grid', copy: true, places: () => places, area: () => area.current, label: (k) => `${k.length} pages`,
    payload: (keys) => ({ keys }), takes: (p) => p.keys.every((k) => /^[AB]-/.test(k)),
    onMove: (p, to, k) => { said(to, k); setDocs((d) => (k.ctrl ? copyIn : moveIn)(d, p.keys, { ...to, list: to.list.slice(4) })) },
  })
  const rows = Math.max(1, Math.ceil(keys.length / PAGE.cols))
  return (
    <section className="flex flex-col gap-1 py-2">
      <h4 className="text-muted-foreground px-1 text-xs">Document {id} · {keys.length} pages</h4>
      <GlideList items={places} width={PAGE.cols * (PAGE.w + PAGE.gap)} height={rows * (PAGE.h + PAGE.gap)} list={{ ...list.props, 'data-doc': id } as never} item={(it) => list.item(it.key) as never}>
        {(it) => (
          // (a page as pdfcat draws one: on a canvas, in a rounded cell whose look is its own, the item itself see-through)
          <div className="bg-muted relative size-full cursor-default overflow-hidden rounded-lg text-[10px] select-none in-data-picked:outline-primary in-data-picked:outline-2">
            <canvas width={40} height={52} className="absolute inset-0 size-full" ref={(c) => { const g = c?.getContext('2d'); if (g) { g.fillStyle = '#d31510'; g.fillRect(6, 30, 28, 4); g.fillStyle = '#888'; g.fillText(it.key, 4, 16) } }} />
          </div>
        )}
      </GlideList>
    </section>
  )
}
// (a list in a dialog: a box drawn on it shows over the dialog)
const inDialog = createSelection('in-dialog')
// (its useList is here, in what holds the dialog, called before the list is in the page: it takes drops once it's there. A drag carries
// what's pressed alone, the app's own rule (`carried`): what's picked stays picked)
function ListInDialog() {
  const [keys, setKeys] = useState(['One', 'Two', 'Three', 'Four'])
  const list = useList({
    drag, pick: inDialog, id: 'in-dialog', keys, carried: (k) => [k], payload: (keys) => ({ keys }),
    onMove: (p, to) => setKeys((ks) => { const rest = ks.filter((k) => !p.keys.includes(k)); const at = to.before ? rest.indexOf(to.before) : rest.length; return [...rest.slice(0, at), ...p.keys, ...rest.slice(at)] }),
  })
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="outline" id="list-dialog-open">A list in a dialog</Button></DialogTrigger>
      {/* (a ref of the caller's own: kept beside the dialog's, askcat's finding, 1.13.0) */}
      <DialogContent ref={(e) => { (window as unknown as { __dialogRef?: Element | null }).__dialogRef = e }}>
        <DialogHeader><DialogTitle>Pick by a box</DialogTitle><DialogDescription>Draw a box on the list's empty space.</DialogDescription></DialogHeader>
        <ul {...list.props} id="list-in-dialog" className="min-h-48 rounded-md border p-1 pb-24 text-sm">
          {keys.map((k) => <li key={k} {...list.item(k)} className="cursor-default rounded px-2 py-1 select-none data-picked:bg-accent">{k}</li>)}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
// The account's button and dialog, as an app has them: connected (made up here: no hub), or not; the sync put off ('waiting')
function AccountDemo() {
  const [open, setOpen] = useState(false), [on, setOn] = useState(true)
  const conn: AccountConn = {
    loaded: true, sync: on ? 'waiting' : 'off',
    hub: { server: on ? 'https://cats.example' : null, user: on ? { id: 1, username: 'ann', name: 'Ann Lee' } : null, apps: {}, hub: true, bus: 'open', problem: null },
    me: on ? { id: 1, username: 'ann', name: 'Ann Lee', avatar: null, color: 'teal', admin: true } : null,
  }
  const photo = async () => null
  const before = async () => { const w = window as unknown as { __left?: string[] }; (w.__left ??= []).push('asked'); await new Promise((r) => setTimeout(r, 400)); w.__left.push('done'); return params.get('leave') !== 'no' }
  return (
    <>
      <AccountButton conn={conn} lang="en" photo={photo} onOpen={() => setOpen(true)} className="gap-2" data-tip-at="side" />
      <Button variant="outline" id="account-toggle" onClick={() => setOn((x) => !x)}>{on ? 'Disconnected' : 'Connected'}</Button>
      <AccountDialog open={open} onClose={() => setOpen(false)} conn={conn} lang="en" app="demo" intro="The demo keeps your data in this browser. Connect it to your server to have it in all your browsers."
        photo={photo} onConnect={() => toast('To the hub…')} hubName="hubcat.ghyeok.com" manageUrl="#" onAskAgain={() => toast('Asked again')}
        // (?leave=no: the app says the account stays; yes: a moment later, it may go)
        {...(params.get('leave') ? { onSwitch: before, onDisconnect: before } : {})}
        // (?storage: as the files app has it, the storage in the sync's place)
        {...(params.get('storage') !== null ? { storage: { used: 3.2 * 1024 ** 3, quota: 5 * 1024 ** 3, trashed: 4, uploading: +(params.get('storage') || 0) } } : { sync: true })} />
    </>
  )
}
function Pages() {
  const [docs, setDocs] = useState<Record<string, string[]>>({ A: Array.from({ length: 120 }, (_, i) => `A-${i + 1}`), B: Array.from({ length: 20 }, (_, i) => `B-${i + 1}`) })
  const area = useRef<HTMLDivElement>(null)
  return (
    <ScrollArea className="h-80 w-64 rounded-md border" label="Pages">
      <div ref={area} id="pages-area" className="flex flex-col gap-6 px-2">
        <PagesDoc id="A" docs={docs} setDocs={setDocs} area={area} />
        <PagesDoc id="B" docs={docs} setDocs={setDocs} area={area} />
      </div>
    </ScrollArea>
  )
}

// (the vault: its setup kept here, in the page, in place of the account's on its server; `__vaultElsewhere(pw)`: made meanwhile in
// another browser)
let vaultKept: VaultSetup | null = null
const pageVault: VaultStore = {
  read: async () => vaultKept,
  make: async (password) => {
    if (vaultKept) return { setup: vaultKept, key: await unlock(vaultKept, password) }
    const made = await create(password)
    vaultKept = made.setup
    return made
  },
  reset: async () => { vaultKept = null },
}
Object.assign(window, { __vaultElsewhere: async (pw: string) => { vaultKept = (await create(pw)).setup }, __vaultKept: () => vaultKept })
function Vault() {
  const lang = (params.get('lang') as 'ko') || 'en'
  const [said, setSaid] = useState(''), [locks, setLocks] = useState(false), [saved, setSaved] = useState('')
  const field = useVaultField({ shown: locks, store: pageVault })
  // (a key is good if what it locks opens again with it)
  const tried = async (key: CryptoKey | null) => key ? await openText(key, await sealText(key, 'a cat', 'demo'), 'demo') === 'a cat' ? 'opened' : 'bad' : 'none'
  return (
    <div className="flex w-80 flex-col gap-3">
      <div className="flex items-center gap-3">
        <Button variant="outline" id="vault-ask" onClick={async () => setSaid(await tried(await askVault()))}>Open the vault</Button>
        <span id="vault-said" className="text-muted-foreground text-xs">{said}</span>
      </div>
      <form className="flex flex-col gap-2 rounded-md border p-3" onSubmit={async (e) => { e.preventDefault(); setSaved(locks ? await tried(await field.key()) : 'plain') }}>
        <label className="flex items-center gap-2 text-sm"><Checkbox id="vault-lock" checked={locks} onCheckedChange={(on) => setLocks(on === true)} /> Lock with my vault</label>
        <VaultField field={field} lang={lang} id="vault-field" />
        <div className="flex items-center gap-3"><Button id="vault-save" type="submit" size="sm">Save</Button><span id="vault-saved" className="text-muted-foreground text-xs">{saved}</span></div>
      </form>
      <VaultDialog lang={lang} store={pageVault} />
    </div>
  )
}

// (a part of the page on its way, in its place and over what's there; pressed, what it was for comes and it fades out)
function Loadings() {
  const [busy, setBusy] = useState(true)
  return (
    <div className="flex items-start gap-3">
      <div id="loading-fill" className="relative flex h-56 w-64 rounded-md border">
        {/* (a page's main content: the circle gone at once, what it waited for fading in) */}
        {busy ? <Loading label="Opening the workspace…" /> : <div id="fill-content" className="corecat-arrive bg-muted m-4 flex-1 rounded" />}
      </div>
      <div id="loading-cover" className="relative flex h-56 w-64 flex-col gap-2 rounded-md border p-3">
        {/* (what's there already, under the cover: a few bars standing for it) */}
        {[80, 60, 90, 45].map((w) => <div key={w} className="bg-muted h-3 rounded" style={{ width: `${w}%` }} />)}
        <AnimatePresence>{busy ? <Loading key="l" cover /> : null}</AnimatePresence>
      </div>
      <Button variant="outline" onClick={() => setBusy((b) => !b)}>{busy ? 'Done' : 'Again'}</Button>
      {/* (to another page: the circle over this one at once, then a slow page, as a server far away would be) */}
      <Button id="leave" variant="outline" onClick={() => leave(`${location.pathname}?left=${Date.now()}`)}>Leave the page</Button>
    </div>
  )
}

// (the progress version: a value said by the buttons, or by window.__progress(p) for the tests)
function ProgressLoading() {
  const [p, setP] = useState(0)
  useEffect(() => { (window as unknown as { __progress: (to: number) => void }).__progress = setP }, [])
  return (
    <div className="flex items-start gap-3">
      <div id="progress-box" className="relative flex h-64 w-64 rounded-md border"><Loading progress={p} name="corecat" label="Opening the document" /></div>
      <div className="flex flex-col gap-2">
        {[0, 0.07, 0.42, 0.99, 1].map((to) => <Button key={to} variant="outline" onClick={() => setP(to)}>{Math.round(to * 100)}%</Button>)}
        <Button variant="outline" onClick={() => setP((x) => Math.min(1, x + 0.03))}>+3%</Button>
      </div>
    </div>
  )
}

// (a row of tabs that scrolls sideways, with give)
// (a sideways row inside a page that scrolls up and down: each takes only its own way, the wheel's up and down the page's)
function InlineRow() {
  const row = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null)
  useEffect(() => { const f = scrollFeel(row.current!, bar.current!, { axis: 'x', inline: true }); return () => f.destroy() }, [])
  return (
    <ScrollArea className="h-56 w-72 rounded-md border" label="Inline page">
      <div id="inline-page" className="flex flex-col gap-3 p-3 text-sm">
        <p>Above the row.</p>
        <div className="relative overflow-hidden rounded-md border">
          <div ref={row} id="inline-row" className="flex gap-2 overflow-x-auto p-2 [scrollbar-width:none]">
            {Array.from({ length: 14 }, (_, i) => <span key={i} className="bg-muted shrink-0 rounded-full px-3 py-3 text-xs">Card {i + 1}</span>)}
          </div>
          <div ref={bar} className="corecat-thumb" hidden><div /></div>
        </div>
        {Array.from({ length: 12 }, (_, i) => <p key={i}>A line of the page, {i + 1}.</p>)}
      </div>
    </ScrollArea>
  )
}
// (a ScrollArea both ways: a tree's deep rows, wider than it)
function BothWays() {
  return (
    <ScrollArea sideways className="h-32 w-56 rounded border" label="Both ways">
      <div id="both-ways" className="w-max p-2 text-xs">{Array.from({ length: 20 }, (_, i) => <div key={i} style={{ paddingLeft: i * 16 }} className="whitespace-nowrap">A folder in a folder {i + 1}</div>)}</div>
    </ScrollArea>
  )
}
function Sideways() {
  const row = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null)
  useEffect(() => { const f = scrollFeel(row.current!, bar.current!, { axis: 'x' }); return () => f.destroy() }, [])
  return (
    <div className="relative w-72 overflow-hidden rounded-md border">
      <div ref={row} id="sideways" tabIndex={0} className="flex gap-2 overflow-x-auto p-2 [scrollbar-width:none]">
        {Array.from({ length: 14 }, (_, i) => <span key={i} className="bg-muted shrink-0 rounded-full px-3 py-1 text-xs">Tab {i + 1}</span>)}
      </div>
      <div ref={bar} className="corecat-thumb" hidden><div /></div>
    </div>
  )
}

function Demo() {
  const [size, setSize] = useState<'s' | 'm' | 'l'>('m')
  const [style, setStyle] = useState<'b' | 'i' | 'u'>('b')
  const [n, setN] = useState(12)
  const [zoom, setZoom] = useState(100)
  const [sort, setSort] = useState<'name' | 'date' | 'size'>('date')
  const [into, setInto] = useState('inbox')
  const [drawer, setDrawer] = useState(false)
  const [first, setFirst] = useState(false)
  return (
    <main className="bg-background text-foreground mx-auto min-h-screen max-w-3xl p-8 font-sans">
      <h1 className="mb-1 flex items-center gap-2 text-xl font-semibold">
        <span aria-hidden className="bg-foreground inline-block size-7 [mask:url(../../brand/corecat.svg)_center/contain_no-repeat]" />
        @corecat/ui <span className="text-primary">{app || 'hub'}</span>
      </h1>
      <p className="text-muted-foreground mb-6 text-sm">Each component once, in this app's colours.</p>
      <section className="bg-card rounded-xl border border-border px-5">
        <Row label="Button">
          <Button>Default</Button><Button variant="outline">Outline</Button><Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button><Button variant="destructive">Delete</Button><Button variant="link">Link</Button><Button disabled>Disabled</Button>
        </Row>
        <Row label="Avatar">
          {PALETTE.map((c, i) => <Avatar key={c} name={['Mia', 'Leo', '김', 'Otto', 'yuna', 'Q', 'jo', 'Bee', 'Hana', 'zed'][i]} color={c} size={i === 0 ? 44 : 32} />)}
          <Avatar name="none" size={32} /><Avatar name="g" color="teal" size={18} />
        </Row>
        <Row label="First connect">
          <Button variant="outline" id="first-open" onClick={() => setFirst(true)}>Ask</Button>
          <FirstConnectDialog open={first} lang={(params.get('lang') as 'ko') || 'en'} nouns={params.get('lang') === 'ko' ? { root: '워크스페이스', roots: '워크스페이스' } : { root: 'workspace', roots: 'workspaces' }}
            mine="2 workspaces, 40 links" theirs="5 workspaces, 310 links" server="cats.example.com" onChoose={() => setFirst(false)} onLater={() => setFirst(false)} />
        </Row>
        <Row label="Sideways scroll"><Sideways /><BothWays /></Row>
        <Row label="Lists"><Lists /></Row>
        <Row label="Pages"><Pages /><ListInDialog /></Row>
        <Row label="Vault"><Vault /></Row>
        <Row label="Board"><BoardDemo /></Row>
        <Row label="Sidebar"><SidebarDemo /></Row>
        <Row label="Drawer">
          <Button variant="outline" id="drawer-open" onClick={() => setDrawer(true)}>Open the drawer</Button>
          <Drawer open={drawer} onOpen={() => setDrawer(true)} onClose={() => setDrawer(false)} label="Menu">
            {() => <div className="p-4 text-sm" id="drawer-body">A side panel. Pull it with a finger; Back closes it.</div>}
          </Drawer>
          <PanelWithBack /><DeepWithBack /><HoldWithBack /><OpensUnderFinger /><OpensUnderFinger late />
        </Row>
        <Row label="Tooltips">
          <Button variant="outline" id="tip-plain" title={'Open all\nOpens every link of this group in a tab group'}>Plain</Button>
          <Button variant="outline" id="tip-icon" title={'Mia Kim\tmia\nShared with you'} data-tip-icon="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='7' fill='%238b5cf6'/%3E%3C/svg%3E">Icon</Button>
          <span id="tip-cut" data-tip-cut className="inline-block w-28 truncate text-sm">A name far too long to be shown whole here</span>
        </Row>
        <Row label="Input"><Input placeholder="Name" className="w-48" /><PasswordInput placeholder="Password" className="w-48" ref={(e) => { (window as unknown as { __passwordRef?: Element | null }).__passwordRef = e }} text={{ show: 'Show', hide: 'Hide' }} /></Row>
        <Row label="NumberInput"><NumberInput label="Pages" value={n} min={1} max={99} onChange={setN} className="w-28" /><NumberInput look="stepper" label="Columns" less="Fewer columns" more="More columns" value={n} min={1} max={99} onChange={setN} /></Row>
        <Row label="Checkbox, Radio">
          <label className="flex items-center gap-2 text-sm"><Checkbox defaultChecked /> Remember me</label>
          <Radio name="r" defaultChecked>First</Radio><Radio name="r">Second</Radio>
        </Row>
        <Row label="TreePicker"><TreeDemo /></Row>
        <Row label="Rail"><span id="rail-demo"><RailDemo /></span></Row>
        <Row label="Select">
          <Select label="Size" value={size} onChange={setSize} options={[{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }]} />
          {/* (a tree: headings, symbols, set in, long names cut, the same heading twice) */}
          <span id="select-tree"><Select label="Save to" value={into} onChange={setInto} className="max-w-56" options={[
            { value: 'inbox', label: 'Inbox', icon: '📥', group: 'Work' },
            { value: 'papers', label: 'Papers to read before the deadline of the conference next spring, and the ones after', icon: <span className="bg-primary text-primary-foreground grid size-4 place-items-center rounded-full text-[10px] font-semibold">P</span>, group: 'Work' },
            { value: 'drafts', label: 'Drafts', icon: '📝', depth: 1, group: 'Work' },
            { value: 'old', label: 'Old drafts', icon: '🗂', depth: 2, group: 'Work', hint: 'Drafts from before 2025' },
            { value: 'home', label: 'Home', icon: '🏠', group: 'A workspace with a name much too long to be shown whole in a menu like this one' },
            { value: 'later', label: 'Later', group: 'Work' },
          ]} /></span>
        </Row>
        <Row label="ChoiceMenu">
          <ChoiceMenu label="Sort" value={sort} side="bottom" onChange={setSort} options={[{ value: 'name', label: 'By name', marks: [null, { icon: ImageIcon, label: 'Makes pictures' }] }, { value: 'date', label: 'By date', marks: [{ icon: Eye, label: 'Sees pictures' }, { icon: ImageIcon, label: 'Makes pictures' }] }, { value: 'size', label: 'By size, a choice whose name is much too long', disabled: true, hint: 'Not here yet', marks: [{ icon: Eye, label: 'Sees pictures' }, null] }]}>
            <Button id="choice-open" variant="outline">Sort: {sort}</Button>
          </ChoiceMenu>
        </Row>
        <Row label="Segmented">
          <Segmented label="Style" value={style} onChange={setStyle} options={[{ value: 'b', label: 'Bold', icon: Bold }, { value: 'i', label: 'Italic', icon: Italic }, { value: 'u', label: 'Underline', icon: Underline }]} />
        </Row>
        <Row label="Slider"><Slider label="Zoom" value={zoom} min={25} max={400} onChange={setZoom} className="w-56" /><span className="text-sm tabular-nums">{zoom}%</span></Row>
        <Row label="Spinner"><Spinner /></Row>
        <Row label="Loading"><Loadings /></Row>
        <Row label="Loading with progress"><ProgressLoading /></Row>
        <Row label="Sharing"><Sharing /></Row>
        <Row label="Sharing a file"><NodeSharing /></Row>
        <Row label="My files"><Drive /></Row>
        <Row label="Autofocus"><LateField /></Row>
        <Row label="A menu removing its row"><RemovableRows /></Row>
        <Row label="Arrows in a list"><ArrowList /></Row>
        <Row label="1 or 2 a row"><GlideColumns /></Row>
        <Row label="Inline row"><InlineRow /></Row>
        <Row label="Account"><AccountDemo /></Row>
        <Row label="Confirm"><Button variant="outline" id="confirm-open" onClick={async () => toast((await confirm({ title: 'Delete this?', text: 'It can’t be brought back.', ok: 'Delete', danger: true })) ? 'Deleted' : 'Kept')}>Ask</Button></Row>
        <Row label="CopyBox"><CopyBox text="https://hubcat.ghyeok.com/connect" label="Copy" done="Copied" className="w-80" /></Row>
        <Row label="Fading"><div className="w-48 rounded border border-border px-2 py-1"><Fading ref={(e) => { (window as unknown as { __fadingRef?: Element | null }).__fadingRef = e }}>A rather long document name that does not fit.pdf</Fading></div></Row>
        <Row label="Dialog, toast">
          <Dialog>
            <DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Connect to a server?</DialogTitle><DialogDescription>Your data is kept there and passed between the apps.</DialogDescription></DialogHeader>
              <DialogFooter><Button variant="outline">Cancel</Button><Button>Connect</Button></DialogFooter>
            </DialogContent>
          </Dialog>
          <Button variant="outline" onClick={() => toast('Saved.')}>Show a toast</Button>
          <Button variant="outline" id="toast-undo" onClick={() => toast('Closed 3 tabs.', { action: { label: 'Undo', onClick: () => toast('Opened them again.') } })}>With Undo</Button>
          <Button variant="outline" id="toast-long" onClick={() => toast('“A rather long document name that does not fit anywhere at all.pdf” was moved to another folder.')}>Long</Button>
        </Row>
        <Row label="Changing text"><ChangingDemo /></Row>
      </section>
      <Toaster />
      <Tooltips />
      <ConfirmHost lang="en" />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode>{params.get('only') === 'ask' ? <AskPage /> : params.get('only') === 'command' ? <CommandPage /> : params.get('only') === 'catturn' ? <CatTurnPage /> : params.get('only') === 'drive' ? <div className="p-3"><Drive /></div> : params.get('only') === 'sidebar' ? <SidebarPage /> : params.get('only') === 'menus' ? <MenusPage /> : params.get('only') === 'tree' ? <TreePage /> : params.has('cards') ? <CardsDemo count={+params.get('long')!} heavy={params.has('heavy')} /> : params.get('long') ? <LongDemo count={+params.get('long')!} grid={params.has('grid')} narrow={params.has('narrow')} /> : <Demo />}</StrictMode>)

// (a right-click menu whose choice takes away the row it was opened on: the menu goes with it, nothing of it left in the page)
function RemovableRows() {
  const [rows, setRows] = useState(['First', 'Second', 'Third'])
  return (
    <ScrollArea slim className="h-32 w-56 rounded border">
      <div id="demo-removable" className="grid gap-1 p-1">
        <AnimatePresence initial={false}>
          {rows.map((r) => (
            <motion.div key={r} layout="position" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
              <ActionMenu groups={[[{ label: 'Remove', icon: RemoveIcon, run: () => { setTimeout(() => setRows((x) => x.filter((y) => y !== r)), +(new URLSearchParams(location.search).get('wait') ?? 60)) } }]]}>
                <div data-row={r}><button type="button" className="w-full rounded border px-2 py-1 text-left">{r}</button></div>
              </ActionMenu>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ScrollArea>
  )
}

// (gone into, deeper and deeper: each Back goes one up)
function DeepWithBack() {
  const [deep, setDeep] = useState(0)
  useBack(true, deep, () => setDeep((n) => n - 1))
  return <Button variant="outline" id="deeper" data-deep={deep} onClick={() => setDeep((n) => n + 1)}>Deeper ({deep})</Button>
}

// (picked by holding it, as a row in dbcat and bibcat: a phone may end that touch with touchcancel)
function HoldWithBack() {
  const [held, setHeld] = useState(false), timer = useRef(0)
  useBack(true, held, () => setHeld(false))
  return (
    <button type="button" id="hold-me" data-held={held || undefined} className="touch-none rounded border px-3 py-1 text-sm select-none" onContextMenu={(e) => e.preventDefault()}
      onPointerDown={() => { timer.current = window.setTimeout(() => setHeld(true), 350) }} onPointerUp={() => clearTimeout(timer.current)} onPointerCancel={() => clearTimeout(timer.current)}>{held ? 'Held' : 'Hold me'}</button>
  )
}

// (a tap that opens something over where the finger is, with a button under it: the tap's click isn't that button's; `late`: drawn a moment
// after the tap, as an answer awaited)
function OpensUnderFinger({ late }: { late?: boolean }) {
  const [open, setOpen] = useState(false), [pressed, setPressed] = useState(0), name = late ? 'late' : 'under'
  useBack(true, open, () => setOpen(false))
  const show = () => { if (late) setTimeout(() => startTransition(() => setOpen(true)), 120); else setOpen(true) }
  return (
    <>
      <div id={`${name}-open`} data-pressed={pressed} className="rounded border px-3 py-1 text-sm select-none" onPointerDown={(e) => press(e, { click: show })}>Opens {late ? 'late' : 'under the finger'}</div>
      {open && createPortal(<div id={`${name}-sheet`} className="bg-background fixed inset-0 z-50"><button type="button" className="size-full" onClick={() => setPressed((n) => n + 1)}>Move to trash</button></div>, document.body)}
    </>
  )
}

// (a panel of the app's own, closed by Back as the drawer is: both useBack in one page, one step of history between them)
function PanelWithBack() {
  const [open, setOpen] = useState(false)
  useBack(true, open, () => setOpen(false))
  return (
    <>
      <Button variant="outline" id="panel-open" onClick={() => setOpen(true)}>Open a panel</Button>
      {open && <span id="panel" className="text-sm">The app's own panel: Back closes it</span>}
    </>
  )
}

// (made-up news for "What's new": ?news=long for many releases, so its window scrolls)
const SAID = (en: string, ko: string, text: string, kotext: string): NewsItem => ({ en: { title: en, text }, ko: { title: ko, text: kotext } })
// (a made-up picture: folders in colours, as an app's news would show its own)
const PICTURE = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#eef3fb"/>
${['#e5484d', '#f5a524', '#30a46c', '#1d5fbf', '#8e4ec6', '#12a594'].map((c, i) => `<g transform="translate(${70 + (i % 3) * 230} ${70 + Math.floor(i / 3) * 190})"><path d="M0 22a14 14 0 0 1 14-14h52l18 18h96a14 14 0 0 1 14 14v82a14 14 0 0 1-14 14H14A14 14 0 0 1 0 122z" fill="${c}"/><rect y="146" width="${110 + (i * 17) % 60}" height="14" rx="7" fill="#c9d4e5"/></g>`).join('')}</svg>`)
const NEWS: News[] = [
  { version: '1.2.0', date: '2026-12-20', items: [
    { ...SAID('Folders by colour', '폴더 색', 'Give a folder a colour, and find it at a glance among the others.', '폴더에 색을 입혀 여러 폴더 사이에서 한눈에 찾을 수 있어요.'), picture: PICTURE },
    { ...SAID('Faster search', '더 빠른 검색', 'Thousands of files are searched as you type.', '파일이 수천 개여도 입력하는 대로 찾아요.'), icon: SearchIcon },
    SAID('Tidier trash', '깔끔한 휴지통', 'Each thing in the trash says how long it stays.', '휴지통의 항목마다 언제까지 남는지 알려 줘요.'),
  ] },
  { version: '1.1.0', date: '2026-11-02', items: [SAID('Stars', '즐겨찾기', 'Star what you use most; it stays at hand in the sidebar.', '자주 쓰는 것에 별을 달면 사이드바에 늘 있어요.')] },
]
const LONG_NEWS: News[] = [...NEWS, ...Array.from({ length: 8 }, (_, i) => ({
  version: `1.0.${8 - i}`, date: `2026-10-${String(28 - i * 3).padStart(2, '0')}`,
  items: [SAID(`A small fix, ${8 - i}`, `작은 고침 ${8 - i}`, 'Something that sometimes went wrong now goes right.', '가끔 잘못되던 것이 이제 제대로 돼요.'),
    SAID('A word made clearer', '더 분명한 말', 'A message says plainly what happened.', '알림이 무슨 일인지 분명히 말해요.')],
}))]

// (a right-click menu and a button's, with a submenu, ?only=menus: what was run is said in #menu-said)
function MenusPage() {
  const [lang, setLang] = useState<'en' | 'ko'>('en')
  const [said, say] = useState('')
  const groups: MenuItem[][] = [
    [{ label: 'Open', icon: FolderOpen, run: () => say('Open') }],
    [{ label: 'Rename', icon: PencilIcon, shortcut: 'F2', key: { key: 'f2' }, run: () => say('Rename') }],
    [{ label: 'Copy', icon: CopyIcon, run: () => say('Copy') },
      { label: 'Export', icon: FileDown, items: [
        { label: 'As PDF', icon: FileText, shortcut: 'Shift+P', key: { key: 'p', shift: true }, run: () => say('As PDF') },
        { label: 'As PNG', icon: FileImage, run: () => say('As PNG') },
      ] },
      { label: 'Nothing in it', icon: FileDown, items: [] }],
    [{ label: 'Delete', icon: TrashIcon, destructive: true, run: () => say('Delete') }],
  ]
  return (
    <div className="flex flex-col items-start gap-4 p-6">
      <ActionMenu groups={groups}><div id="menu-box" className="grid h-40 w-72 place-items-center rounded-lg border">Right-click or long-press here</div></ActionMenu>
      <ButtonMenu label="More" items={groups}><Button variant="outline" id="menu-button"><MoreIcon /> More</Button></ButtonMenu>
      <ChoiceMenu label="Language" value={lang} side="bottom" onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ko', label: '한국어' }]}><Button variant="outline" id="menu-choice">Language: {lang}</Button></ChoiceMenu>
      <span id="menu-said">{said}</span>
      <div className="flex gap-2">
        <ButtonMenu label="Focuses" items={[{ label: 'Name it', icon: PencilIcon, focuses: true, run: () => document.getElementById('menu-field')?.focus() }]}><Button variant="outline" id="menu-focuses">Focuses</Button></ButtonMenu>
        <ChoiceMenu label="Keeps" returnFocus={false} value={lang} side="bottom" onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ko', label: '한국어' }]}><Button variant="outline" id="menu-keeps">Gives no focus back</Button></ChoiceMenu>
        <input id="menu-field" aria-label="A field" className="rounded-md border px-2" />
      </div>
    </div>
  )
}

// (the sidebar by itself, ?only=sidebar: in a Rail, ?folded; ?news=none|long|one (only the newest); ?known (the app has data here); "What's new" lit by ?seen=<an older version>)
function SidebarPage() {
  const [open, setOpen] = useState(!params.has('folded'))
  return (
    <div className="flex gap-4 p-4">
      <div className="bg-sidebar h-[560px] overflow-hidden rounded-lg border">
        <Rail open={open} width={240} label="Sidebar" className="h-full"><SidebarDemo bare /></Rail>
      </div>
      <Button variant="outline" id="fold" onClick={() => setOpen((o) => !o)}><PanelLeft /></Button>
      <HeadNews />
    </div>
  )
}

// (the three parts by themselves, as a page with no sidebar has them: hubcat's site, in its header beside the language)
function HeadNews() {
  const [open, setOpen] = useState(false)
  const { lit, seen } = useNews(NEWS, params.has('known') ? () => true : undefined)
  return (
    <>
      <Button variant="ghost" id="head-news" aria-label={NEWS_WORDS.en.row} onClick={() => { setOpen(true); seen() }}><Bulb lit={lit} /></Button>
      <NewsDialog open={open} onOpenChange={setOpen} lang="en" news={NEWS} releases="https://github.com/nda111/hubcat/releases" />
    </>
  )
}

// (the apps' one sidebar: its head, the app's own rows, its foot in the one order, as every app has it)
function SidebarDemo({ bare }: { bare?: boolean }) {
  const [at, setAt] = useState('files')
  const lang = (params.get('lang') as 'ko') || 'en'
  const ko = lang === 'ko'
  return (
    <aside id="demo-sidebar" className={bare ? 'flex h-full w-full flex-col p-2' : 'bg-sidebar flex h-[520px] w-60 flex-col rounded-lg border p-2'}>
      <SideHead logo={<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="3" fill="currentColor" /></svg>} name="dbcat" />
      <div className="flex flex-1 flex-col gap-0.5">
        {[['files', <FolderIcon key="i" />, ko ? '내 파일' : 'My files'], ['stars', <StarIcon key="i" />, ko ? '즐겨찾기' : 'Favourites'], ['trash', <TrashIcon key="i" />, ko ? '휴지통' : 'Trash']].map(([k, icon, label]) => (
          <SideRow key={k as string} icon={icon} label={label} active={at === k} onClick={() => setAt(k as string)} />
        ))}
      </div>
      <SideFoot lang={lang} install={() => toast('Install')} news={params.get('news') === 'none' ? null : params.get('news') === 'long' ? LONG_NEWS : params.get('news') === 'one' ? NEWS.slice(0, 1) : NEWS}
        releases="https://github.com/nda111/dbcat/releases" known={params.has('known') ? () => true : undefined} mail={<SideRow icon={<MailIcon2 />} label={ko ? '메일함' : 'Mailbox'} />}
        account={<SideRow icon={<UserRound />} label="Ann Lee" />} language={<SideRow icon={<LanguagesIcon />} label={ko ? '한국어' : 'English'} />}
        settings={() => toast('Settings')} about={() => toast('About')} />
    </aside>
  )
}

// (a list moving its own pick with ↑/↓ (a React onKeyDown) inside a scroller with keys: the scroller leaves its keys to it, so only
// the pick moves, the list scrolling only as far as keeps it in sight)
function ArrowList() {
  const [at, setAt] = useState(0)
  const items = Array.from({ length: 30 }, (_, i) => `Item ${i + 1}`)
  return (
    <ScrollArea slim label="Items" className="h-40 w-56 rounded border">
      <div role="listbox" tabIndex={0} id="arrow-list" aria-activedescendant={`arrow-${at}`} className="grid p-1 outline-none"
        onKeyDown={(e) => {
          const to = e.key === 'ArrowDown' ? Math.min(items.length - 1, at + 1) : e.key === 'ArrowUp' ? Math.max(0, at - 1) : null
          if (to === null) return
          e.preventDefault(); setAt(to)
          requestAnimationFrame(() => document.getElementById(`arrow-${to}`)?.scrollIntoView({ block: 'nearest' }))
        }}>
        {items.map((x, i) => <div key={x} id={`arrow-${i}`} role="option" aria-selected={i === at} className={i === at ? 'bg-selected rounded px-2 py-1' : 'px-2 py-1'}>{x}</div>)}
      </div>
    </ScrollArea>
  )
}

// (a grid going from one a row to two, as pdfcat's page grid on a phone: those far below, out of the page before, come in gliding from
// where they were, as the others do)
function GlideColumns() {
  const [cols, setCols] = useState(1)
  const W = 180, H = 90, G = 6
  const places = Array.from({ length: 40 }, (_, i) => ({ key: `g${i}`, x: (i % cols) * (W / cols), y: Math.floor(i / cols) * (H / cols * (cols === 1 ? 1 : 1) + G), width: W / cols - G, height: H }))
  const rows = Math.ceil(40 / cols)
  return (
    <div className="flex items-start gap-2">
      <Button variant="outline" id="glide-cols" onClick={() => setCols((c) => (c === 1 ? 2 : 1))}>{cols} a row</Button>
      <ScrollArea slim className="h-72 w-48 rounded border">
        <GlideList items={places} width={W} height={rows * (H + G)}>
          {(it) => <div data-g={it.key} className="bg-muted size-full rounded text-xs">{it.key}</div>}
        </GlideList>
      </ScrollArea>
    </div>
  )
}

// (a sidebar's tree of chats in groups, ?only=tree, as askcat's: the order now in #tree-order ("id<parent" each), the one shown in
// #tree-current)
type Chat = { id: string; parent: string | null; name: string; group?: boolean }
const CHATS: Chat[] = [
  { id: 'work', parent: null, name: 'Work', group: true }, { id: 'a', parent: 'work', name: 'Plan' }, { id: 'b', parent: 'work', name: 'Budget' },
  { id: 'old', parent: 'work', name: 'Old', group: true }, { id: 'c', parent: 'old', name: 'Notes' },
  { id: 'ideas', parent: null, name: 'Ideas', group: true }, { id: 'd', parent: null, name: 'Hello' }, { id: 'e', parent: null, name: 'Recipes' },
]
type TreeCarried = { kind: 'chats'; ids: string[] }
const treeDrag = createDrag<TreeCarried>({ kind: (p) => p.kind }), chatsPick = createSelection('chats')
function TreePage() {
  const [chats, setChats] = useState(CHATS), [open, setOpen] = useState<Set<string>>(new Set(['work'])), [current, setCurrent] = useState<string | null>('d')
  return (
    <div className="flex gap-6 p-4">
      <div className="bg-sidebar flex h-[460px] w-64 flex-col rounded-lg border p-2">
        <ScrollArea className="flex-1" label="Chats">
        <SortableTree id="chats" aria-label="Chats" nodes={chats} group={(c) => !!c.group} open={open} drag={treeDrag} pick={chatsPick} current={current}
          onOpenChange={(id, to) => setOpen((s) => { const n = new Set(s); if (to) n.add(id); else n.delete(id); return n })}
          payload={(ids) => ({ kind: 'chats', ids })} carried={(p) => (p.kind === 'chats' ? p.ids : null)}
          onMove={(ids, to) => setChats((all) => treeMoveIn(all, ids, to))} onActivate={(id) => setCurrent(id)} className="flex-1"
          row={(c, s) => (
            <div style={{ paddingLeft: 12 + s.inset }} className={cn('text-muted-foreground hover:bg-accent/70 flex h-9 items-center gap-2.5 rounded-md pr-2 text-sm', s.current && 'bg-selected text-foreground font-medium', s.picked && !s.current && 'bg-selected/60 ring-primary/30 ring-1 ring-inset')}>
              {c.group ? <Folder className="size-4 shrink-0" /> : <MessageSquare className="size-4 shrink-0" />}
              <span className="flex-1 truncate">{c.name}</span>
              {s.hasChildren && <button type="button" tabIndex={-1} aria-label={s.open ? 'Close' : 'Open'} data-toggle={c.id} onClick={(e) => { e.stopPropagation(); s.toggle() }} className={cn('grid size-5 place-items-center transition-[rotate]', s.open && 'rotate-90')}><ChevronRight className="size-3.5" /></button>}
            </div>
          )} />
        </ScrollArea>
      </div>
      <div className="flex flex-col gap-2 text-sm"><span id="tree-order">{chats.map((c) => `${c.id}<${c.parent ?? ''}`).join(' ')}</span><span id="tree-current">{current}</span></div>
    </div>
  )
}

/** A title that changes letter by letter (askcat's chat titles), then is its plain text again */
function ChangingDemo() {
  const [t, setT] = useState('New chat')
  return (<>
    <span id="changing" className="text-sm"><ChangingText keeps="letters" text={t} /></span>
    <Button variant="outline" id="changing-go" onClick={() => setT((x) => (x === 'New chat' ? 'Notes on attention' : 'New chat'))}>Change</Button>
  </>)
}
