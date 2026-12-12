// Each component of @corecat/ui once, in the colours of the app asked for (?app=pdfcat|bibcat|tabcat; none: the hub's), light or
// dark (?mode=dark): to look at, and for Playwright to photograph beside the apps' own screens.
import './demo.css'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Bold, Italic, Underline } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, PALETTE } from '../src/components/avatar'
import { Button } from '../src/components/button'
import { Drawer } from '../src/components/drawer'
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
import { Toaster } from '../src/components/toaster'
import { Tooltips } from '../src/components/tooltips'
import { setApp } from '../src/lib/app'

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

function Demo() {
  const [size, setSize] = useState<'s' | 'm' | 'l'>('m')
  const [style, setStyle] = useState<'b' | 'i' | 'u'>('b')
  const [n, setN] = useState(12)
  const [zoom, setZoom] = useState(100)
  const [sort, setSort] = useState<'name' | 'date'>('date')
  const [drawer, setDrawer] = useState(false)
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
        <Row label="NumberInput"><NumberInput label="Pages" value={n} min={1} max={99} onChange={setN} className="w-28" /></Row>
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
