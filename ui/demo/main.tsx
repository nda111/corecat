// Each component of @corecat/ui once, in the colours of the app asked for (?app=pdfcat|bibcat|tabcat; none: the hub's), light or
// dark (?mode=dark): to look at, and for Playwright to photograph beside the apps' own screens.
import './demo.css'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Bold, Italic, Underline } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, PALETTE } from '../src/components/avatar'
import { Button } from '../src/components/button'
import { Drawer } from '../src/components/drawer'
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
import { AnimatePresence } from 'motion/react'
import { Toaster } from '../src/components/toaster'
import { Tooltips } from '../src/components/tooltips'
import { setApp } from '../src/lib/app'
import { createDrag } from '../src/lib/drag'
import { useList, type ListTo } from '../src/lib/list'
import { createSelection } from '../src/lib/selection'
import { scrollFeel } from '../src/lib/scroll-feel'

const params = new URLSearchParams(location.search)
const app = params.get('app')
if (app === 'pdfcat') await import('../src/themes/pdfcat.css')
if (app === 'bibcat') await import('../src/themes/bibcat.css')
if (app === 'tabcat') await import('../src/themes/tabcat.css')
if (params.get('mode')) document.documentElement.dataset.theme = params.get('mode')!
setApp(app || 'hub')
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
function Words({ id, lists, setLists }: { id: string; lists: Record<string, string[]>; setLists: (f: (l: Record<string, string[]>) => Record<string, string[]>) => void }) {
  const list = useList({ drag, pick: words, id, keys: lists[id]!, payload: (keys) => ({ keys }), takes: (p) => p.keys.every((k) => !k.startsWith('#')), onMove: (p, to) => setLists((l) => moveIn(l, p.keys, to)) })
  return (
    <ul {...list.props} className="relative min-h-28 w-36 rounded-md border p-1 text-sm">
      {lists[id]!.map((w) => <li key={w} {...list.item(w)} className="cursor-default rounded px-2 py-1 select-none">{w}</li>)}
    </ul>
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
    </div>
  )
}

// (a part of the page on its way, in its place and over what's there; pressed, what it was for comes and it fades out)
function Loadings() {
  const [busy, setBusy] = useState(true)
  return (
    <div className="flex items-start gap-3">
      <div id="loading-fill" className="relative flex h-56 w-64 rounded-md border">
        <AnimatePresence>{busy ? <Loading key="l" label="Opening the workspace…" /> : null}</AnimatePresence>
        {!busy && <div className="bg-muted m-4 flex-1 rounded" />}
      </div>
      <div id="loading-cover" className="relative flex h-56 w-64 flex-col gap-2 rounded-md border p-3">
        {/* (what's there already, under the cover: a few bars standing for it) */}
        {[80, 60, 90, 45].map((w) => <div key={w} className="bg-muted h-3 rounded" style={{ width: `${w}%` }} />)}
        <AnimatePresence>{busy ? <Loading key="l" cover /> : null}</AnimatePresence>
      </div>
      <Button variant="outline" onClick={() => setBusy((b) => !b)}>{busy ? 'Done' : 'Again'}</Button>
    </div>
  )
}

// (a row of tabs that scrolls sideways, with give)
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
  const [sort, setSort] = useState<'name' | 'date'>('date')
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
        <Row label="Sideways scroll"><Sideways /></Row>
        <Row label="Lists"><Lists /></Row>
        <Row label="Drawer">
          <Button variant="outline" id="drawer-open" onClick={() => setDrawer(true)}>Open the drawer</Button>
          <Drawer open={drawer} onOpen={() => setDrawer(true)} onClose={() => setDrawer(false)} label="Menu">
            {() => <div className="p-4 text-sm" id="drawer-body">A side panel. Pull it with a finger; Back closes it.</div>}
          </Drawer>
        </Row>
        <Row label="Tooltips">
          <Button variant="outline" id="tip-plain" title={'Open all\nOpens every link of this group in a tab group'}>Plain</Button>
          <Button variant="outline" id="tip-icon" title={'Mia Kim\tmia\nShared with you'} data-tip-icon="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='7' fill='%238b5cf6'/%3E%3C/svg%3E">Icon</Button>
          <span id="tip-cut" data-tip-cut className="inline-block w-28 truncate text-sm">A name far too long to be shown whole here</span>
        </Row>
        <Row label="Input"><Input placeholder="Name" className="w-48" /><PasswordInput placeholder="Password" className="w-48" text={{ show: 'Show', hide: 'Hide' }} /></Row>
        <Row label="NumberInput"><NumberInput label="Pages" value={n} min={1} max={99} onChange={setN} className="w-28" /><NumberInput look="stepper" label="Columns" less="Fewer columns" more="More columns" value={n} min={1} max={99} onChange={setN} /></Row>
        <Row label="Checkbox, Radio">
          <label className="flex items-center gap-2 text-sm"><Checkbox defaultChecked /> Remember me</label>
          <Radio name="r" defaultChecked>First</Radio><Radio name="r">Second</Radio>
        </Row>
        <Row label="Select"><Select label="Size" value={size} onChange={setSize} options={[{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }]} /></Row>
        <Row label="ChoiceMenu">
          <ChoiceMenu label="Sort" value={sort} side="bottom" onChange={setSort} options={[{ value: 'name', label: 'By name' }, { value: 'date', label: 'By date' }]}>
            <Button variant="outline">Sort: {sort}</Button>
          </ChoiceMenu>
        </Row>
        <Row label="Segmented">
          <Segmented label="Style" value={style} onChange={setStyle} options={[{ value: 'b', label: 'Bold', icon: Bold }, { value: 'i', label: 'Italic', icon: Italic }, { value: 'u', label: 'Underline', icon: Underline }]} />
        </Row>
        <Row label="Slider"><Slider label="Zoom" value={zoom} min={25} max={400} onChange={setZoom} className="w-56" /><span className="text-sm tabular-nums">{zoom}%</span></Row>
        <Row label="Spinner"><Spinner /></Row>
        <Row label="Loading"><Loadings /></Row>
        <Row label="CopyBox"><CopyBox text="https://hubcat.ghyeok.com/connect" label="Copy" done="Copied" className="w-80" /></Row>
        <Row label="Fading"><div className="w-48 rounded border border-border px-2 py-1"><Fading>A rather long document name that does not fit.pdf</Fading></div></Row>
        <Row label="Dialog, toast">
          <Dialog>
            <DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Connect to a server?</DialogTitle><DialogDescription>Your data is kept there and passed between the apps.</DialogDescription></DialogHeader>
              <DialogFooter><Button variant="outline">Cancel</Button><Button>Connect</Button></DialogFooter>
            </DialogContent>
          </Dialog>
          <Button variant="outline" onClick={() => toast('Saved.')}>Show a toast</Button>
        </Row>
      </section>
      <Toaster />
      <Tooltips />
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Demo /></StrictMode>)
