// My files, small, in an app: its folders gone into, a list or icons, searched by name, what was used lately; folders made and files put
// in. pdfcat's shelf is one, and the dialogs that pick a file or a folder (./pick) hold one. What it leaves to dbcat: the trash,
// deleting, sharing, versions (an app's `menu` may say "See in dbcat").
//
//   <DriveView files={files} lang="ko" type="application/pdf" onOpen={(n) => open(n)} menu={(ns) => [[{ label: 'Open', … }]]} />
import { hub } from '@corecat/client'
import type { Node } from '@corecat/client/files'
import { cn } from 'cn'
import { ArrowUp, ChevronRight, Clock, FolderPlus, Grid2x2, List, Lock, MoreVertical, Search, Upload, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { toast } from 'sonner'
import { ActionMenu, type MenuItem } from '../components/action-menu'
import { Button } from '../components/button'
import { ButtonMenu } from '../components/button-menu'
import { Input } from '../components/input'
import { Loading } from '../components/loading'
import { ScrollArea } from '../components/scroll-area'
import { Segmented } from '../components/segmented'
import { Select } from '../components/select'
import { useBack } from '../lib/back'
import { createDrag } from '../lib/drag'
import { useList } from '../lib/list'
import { createSelection } from '../lib/selection'
import { transitions } from '../motion'
import { bytes, day, KindIcon, Picture, type DriveFiles } from './parts'
import { say, type Lang } from './words'

/** Where a DriveView is: a folder (`node`: not known yet, or with `rest`, the folders still to be made under it) */
export type DrivePlace = { node: Node | null; rest: string[] }
export type DriveViewHandle = { reload(): void; go(folder: string): void; place(): DrivePlace }
export type DriveViewProps = {
  ref?: Ref<DriveViewHandle>
  files: DriveFiles
  lang: Lang
  className?: string
  /** only files of this type ('application/pdf'), and the folders */
  type?: string
  /** only the folders */
  foldersOnly?: boolean
  /** these aren't shown, nor gone into (what's being moved) */
  exclude?: ReadonlySet<string>
  /** where it starts: a folder's id; or names from My files' top (['AppData', 'bibcat', 'PDFs']), those not there yet to be made */
  start?: string | readonly string[]
  /** several picked at once (default: one) */
  several?: boolean
  /** a click or a tap on a file picks it, a double click opens it (the dialogs); else, on a touch screen, a tap opens it */
  picking?: boolean
  /** a file opened (double click, Enter; a tap on a touch screen) */
  onOpen?: (n: Node) => void
  /** what's picked now */
  onPick?: (nodes: Node[]) => void
  /** where it is now */
  onPlace?: (at: DrivePlace) => void
  /** the right-click menu (a touch screen: the button on its row) of what's picked */
  menu?: (nodes: Node[]) => MenuItem[][]
  /** a locked name, opened (openName); none: "Locked" */
  nameOf?: (n: Node) => string | null | undefined
  /** files may be put in, from this computer (a button; dropped on it): default yes, but with foldersOnly */
  upload?: boolean
  /** put in: their nodes (a dialog picks them) */
  onUploaded?: (nodes: Node[]) => void
  /** the app's own, at the end of the bar */
  tools?: ReactNode
  /** false: the system's Back doesn't go up a folder (in a dialog, it closes that) */
  back?: boolean
}

type Sort = 'name' | 'changed' | 'size'
type Look = { grid: boolean; sort: Sort }
const KEY = 'corecat-drive'
const lookNow = (): Look => { try { return { grid: false, sort: 'name', ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { grid: false, sort: 'name' } } }
const drag = createDrag<never>()
const PAGE = 500
let many = 0

export function DriveView(p: DriveViewProps) {
  const { files, lang, type, foldersOnly, exclude, several, picking, upload = !foldersOnly } = p
  const t = say(lang), now = useRef(p)
  now.current = p
  const touch = matchMedia('(pointer: coarse)').matches
  const [look, setLookNow] = useState(lookNow)
  const setLook = (to: Partial<Look>) => setLookNow((l) => { const next = { ...l, ...to }; try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* (kept for this page only) */ } return next })
  const [place, setPlace] = useState<DrivePlace>({ node: null, rest: [] })
  const [nodes, setNodes] = useState<Node[] | null>(null), [bad, setBad] = useState(false)
  const [q, setQ] = useState(''), [recent, setRecent] = useState(false)
  const [making, setMaking] = useState<string | null>(null), [sending, setSending] = useState<{ name: string; part: number } | null>(null), [over, setOver] = useState(false)
  const pick = useMemo(() => createSelection(`drive-${++many}`), [])
  const root = useRef<Node | null>(null), at = useRef(place), asked = useRef(0), field = useRef<HTMLInputElement>(null)
  at.current = place
  const put = (to: DrivePlace) => { at.current = to; setPlace(to); now.current.onPlace?.(to) }

  // ---------- what's shown ----------
  /** A folder, all of it (page by page) */
  const whole = useCallback(async (id: string) => {
    const got = await files.get(id), all = [...(got.nodes ?? [])]
    while (all.length < (got.total ?? 0)) {
      const more = await files.list(id, { offset: all.length, limit: PAGE })
      if (!more.nodes.length) break
      all.push(...more.nodes)
    }
    return { folder: got as Node, all }
  }, [files])
  const top = async () => (root.current ??= (await files.spaces()).find((s) => s.space === 'files')!.root)
  /** The start: an id, or names followed as far as they're there */
  const first = async (): Promise<{ id: string; rest: string[] }> => {
    const from = now.current.start, home = await top()
    if (typeof from === 'string') {
      const n = await files.get(from).catch(() => null)
      return { id: n?.kind === 'folder' && !n.in_trash ? n.id : home.id, rest: [] }
    }
    let id = home.id
    const names = [...(from ?? [])]
    while (names.length) {
      const here = (await whole(id)).all.find((n) => n.kind === 'folder' && !n.name_locked && n.name.toLowerCase() === names[0]!.toLowerCase())
      if (!here) break
      id = here.id
      names.shift()
    }
    return { id, rest: names }
  }
  const load = useCallback(async (to?: { id: string; rest?: string[] }) => {
    const n = ++asked.current, text = q.trim()
    try {
      if (!to && text) {
        const got = await files.find(text, { type: now.current.foldersOnly ? undefined : now.current.type })
        if (n === asked.current) { setNodes(got); setBad(false) }
        return
      }
      if (!to && recent) {
        const got = await files.recent(100)
        if (n === asked.current) { setNodes(got.filter((x) => x.kind === 'file')); setBad(false) }
        return
      }
      const where = to ?? (at.current.node ? { id: at.current.node.id, rest: at.current.rest } : await first())
      let got = await whole(where.id).catch((e: { status?: number }) => { if (e.status === 404) return null; throw e })
      // (gone meanwhile, or in the trash: the top)
      if (!got || got.folder.in_trash) { where.rest = []; got = await whole((await top()).id) }
      if (n !== asked.current) return
      if (to) { setQ(''); setRecent(false) }
      setNodes(where.rest?.length ? [] : got.all)
      put({ node: got.folder, rest: where.rest ?? [] })
      setBad(false)
    } catch { if (n === asked.current) { setBad(true); setNodes((x) => x ?? []) } }
  }, [files, q, recent, whole])
  const loading = useRef(load)
  loading.current = load
  useEffect(() => { const k = setTimeout(() => void load(), q ? 200 : 0); return () => clearTimeout(k) }, [load])
  const goto = (id: string) => { pick.clear(); setMaking(null); void loading.current({ id }) }
  // (changed elsewhere, or connected again: read anew)
  useEffect(() => {
    let k: ReturnType<typeof setTimeout> | undefined
    const again = () => { clearTimeout(k); k = setTimeout(() => void loading.current(), 250) }
    const off = [hub.on('server', (kind, data) => { if (kind === 'files' && !(data as { recent?: boolean } | undefined)?.recent) again() }), hub.on('reset', again)]
    return () => { clearTimeout(k); off.forEach((f) => typeof f === 'function' && f()) }
  }, [])
  useImperativeHandle(p.ref, () => ({ reload: () => void loading.current(), go: goto, place: () => at.current }), [])

  const named = (n: Node) => (n.name_locked ? p.nameOf?.(n) || t('locked') : n.name)
  const shown = useMemo(() => {
    const some = (nodes ?? []).filter((n) => !exclude?.has(n.id) && (n.kind === 'folder' || (!foldersOnly && (!type || n.type === type))))
    if (recent && !q.trim()) return some // (the latest first)
    const by = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' }), { sort } = look
    return some.sort((a, b) => (a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1)
      : sort === 'changed' ? b.changed - a.changed : sort === 'size' ? (b.size ?? 0) - (a.size ?? 0) : 0) || by.compare(named(a), named(b)))
  }, [nodes, exclude, foldersOnly, type, look.sort, recent, q, lang, p.nameOf])
  const byId = useMemo(() => new Map(shown.map((n) => [n.id, n])), [shown])

  // ---------- picked, opened ----------
  const open = (id: string) => { const n = byId.get(id); if (!n) return; if (n.kind === 'folder') goto(n.id); else now.current.onOpen?.(n) }
  const list = useList<never>({
    drag, pick, id: pick.name, keys: shown.map((n) => n.id), axis: look.grid ? 'grid' : 'y', onOpen: open, box: !!several, back: p.back,
    // (a finger: a folder is gone into; a file opened, or where files are picked, picked: several, one after another)
    click: (key) => {
      const n = byId.get(key)
      if (!touch) return 'pick'
      if (n?.kind === 'folder' || !picking) return open(key)
      if (several) pick.toggle(key)
      else pick.set([key], key)
    },
  })
  // (one at a time: the last of them; and what's no longer shown isn't picked)
  useEffect(() => {
    const keep = [...list.picked].filter((k) => byId.has(k))
    const cursor = pick.cursor()
    if (!several && keep.length > 1) pick.set([cursor && keep.includes(cursor) ? cursor : keep.at(-1)!])
    else if (keep.length !== list.picked.size) pick.set(keep)
    else now.current.onPick?.(keep.map((k) => byId.get(k)!))
  }, [list.picked, byId, several])
  const menuOf = (n: Node) => () => {
    if (!now.current.menu) return []
    if (!pick.has(n.id)) pick.set([n.id], n.id)
    return now.current.menu([...pick.get()].flatMap((k) => byId.get(k) ?? []))
  }

  // ---------- made, put in ----------
  /** The folder it's in, those still to be made, made */
  const here = async () => {
    let n = at.current.node ?? await top()
    for (const name of at.current.rest) n = await files.mkdir(name, { parent: n.id })
    if (at.current.rest.length) await loading.current({ id: n.id })
    return n
  }
  const told = (e: unknown) => toast.error(t((e as { status?: number }).status === 507 || (e as { status?: number }).status === 413 ? 'full' : 'didFail'))
  async function make() {
    const name = making?.trim()
    if (!name) return setMaking(null)
    try {
      const made = await files.mkdir(name, { parent: (await here()).id })
      setMaking(null)
      if (foldersOnly) goto(made.id)
      else { await loading.current(); pick.set([made.id], made.id) }
    } catch (e) { if ((e as { status?: number }).status === 409) toast.error(t('taken')); else told(e) }
  }
  async function send(all: File[]) {
    const some = all.filter((f) => !type || f.type === type)
    if (!some.length || sending) return
    const done: Node[] = []
    try {
      const to = await here()
      for (const f of some) {
        setSending({ name: f.name, part: 0 })
        done.push(await files.upload(f, { parent: to.id, onProgress: (stage, d, a) => { if (stage === 'send') setSending({ name: f.name, part: a ? d / a : 1 }) } }))
      }
    } catch (e) { told(e) }
    setSending(null)
    if (!done.length) return
    await loading.current(at.current.node ? { id: at.current.node.id } : undefined)
    pick.set(done.map((n) => n.id), done.at(-1)!.id)
    now.current.onUploaded?.(done)
  }

  // ---------- where it is ----------
  const inside = !q.trim() && !recent && place.node
  const crumbs = place.node ? [...(place.node.path ?? []), place.node] : []
  const above = crumbs.length > 1 ? crumbs.at(-2)! : null
  useBack(p.back !== false && touch, !!inside && !!above, () => above && goto(above.id))
  const crumb = (n: { id: string; name: string; name_locked: boolean }, i: number) => (i === 0 ? t('files') : n.name_locked ? p.nameOf?.(n as Node) || t('locked') : n.name)
  // (the end of a long path kept in sight)
  const trail = useRef<HTMLElement>(null)
  useEffect(() => { const el = trail.current; if (el) el.scrollLeft = el.scrollWidth }, [place])

  const marks = (n: Node) => (n.locked ? <Lock aria-label={t('locked')} className="text-muted-foreground size-3 shrink-0" /> : null)
  const whereOf = (n: Node) => (n.path ?? []).map((x, i) => crumb(x, i)).join(' / ')
  const more = (n: Node) => (touch && p.menu ? (
    <span onPointerDown={(e) => e.stopPropagation()} className="-my-1 -mr-1 shrink-0">
      <ButtonMenu label={named(n)} items={p.menu([n]).flat()}>
        <button type="button" aria-label={t('more')} className="text-muted-foreground active:bg-accent grid size-9 place-items-center rounded-md"><MoreVertical className="size-4" /></button>
      </ButtonMenu>
    </span>
  ) : null)
  const row = (n: Node) => (
    <div key={n.id} {...list.item(n.id)} onDoubleClick={() => { if (!touch) open(n.id) }} data-drive-node={named(n)} data-kind={n.kind} title={named(n)}
      className={cn('hover:bg-accent/60 data-picked:bg-selected data-cursor:ring-primary/30 cursor-default rounded-md transition-colors duration-150 select-none [content-visibility:auto] data-cursor:ring-1',
        look.grid ? 'flex flex-col gap-1 p-2 [contain-intrinsic-size:auto_132px]' : 'flex min-h-9 items-center gap-2.5 px-2 py-1 [contain-intrinsic-size:auto_36px] pointer-coarse:min-h-12')}>
      {look.grid ? (
        <>
          <Picture files={files} n={n} name={named(n)} />
          <span className="flex min-w-0 items-center justify-center gap-1 text-xs"><span className="truncate font-medium">{named(n)}</span>{marks(n)}</span>
          {q.trim() ? <span className="text-muted-foreground truncate text-center text-[11px]">{whereOf(n)}</span> : null}
        </>
      ) : (
        <>
          <KindIcon n={n} name={named(n)} className="size-4 shrink-0" />
          <span className="grid min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5 text-sm"><span className="truncate">{named(n)}</span>{marks(n)}</span>
            {q.trim() || touch ? <span className="text-muted-foreground truncate text-[11px]">{q.trim() ? whereOf(n) : [n.kind === 'file' ? bytes(n.size ?? 0) : '', day(n.changed, lang)].filter(Boolean).join(' · ')}</span> : null}
          </span>
          {!touch && <span className="text-muted-foreground hidden w-24 shrink-0 text-right text-xs tabular-nums sm:block">{day(n.changed, lang)}</span>}
          {!touch && <span className="text-muted-foreground w-16 shrink-0 text-right text-xs tabular-nums">{n.kind === 'file' ? bytes(n.size ?? 0) : ''}</span>}
          {more(n)}
        </>
      )}
    </div>
  )

  return (
    <div data-drive-view className={cn('flex min-h-0 min-w-0 flex-col gap-2', p.className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="relative min-w-36 flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input ref={field} value={q} onChange={(e) => { setQ(e.target.value); setRecent(false) }} aria-label={t('search')} placeholder={t('search')} className="h-8 pr-7 pl-8"
            onKeyDown={(e) => {
              if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ('') }
              if (e.key === 'ArrowDown' && shown[0]) { e.preventDefault(); pick.set([shown[0].id], shown[0].id); document.querySelector<HTMLElement>(`[data-list="${pick.name}"]`)?.focus() }
            }} />
          {q && <button type="button" aria-label={t('cancel')} onClick={() => { setQ(''); field.current?.focus() }} className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1.5 grid size-5 -translate-y-1/2 place-items-center rounded"><X className="size-3.5" /></button>}
        </label>
        {!foldersOnly && <Button variant={recent ? 'secondary' : 'ghost'} size="icon" className="size-8" aria-label={t('recent')} aria-pressed={recent} title={t('recent')} onClick={() => { setQ(''); pick.clear(); setRecent((x) => !x) }}><Clock /></Button>}
        <Button variant="ghost" size="icon" className="size-8" aria-label={t('newFolder')} title={t('newFolder')} disabled={!inside} onClick={() => setMaking('')}><FolderPlus /></Button>
        {upload && (
          <Button variant="ghost" size="icon" className="size-8" aria-label={t('upload')} title={t('upload')} disabled={!inside || !!sending} onClick={() => {
            const ask = Object.assign(document.createElement('input'), { type: 'file', multiple: !picking || !!several, accept: type ?? '' })
            ask.onchange = () => void send([...(ask.files ?? [])])
            ask.click()
          }}><Upload /></Button>
        )}
        <Select label={t('sort')} value={look.sort} options={(['name', 'changed', 'size'] as const).map((s) => ({ value: s, label: t(s) }))} onChange={(sort) => setLook({ sort })} />
        {!foldersOnly && <Segmented label={t('view')} value={look.grid ? 'grid' : 'list'} onChange={(v) => setLook({ grid: v === 'grid' })} options={[{ value: 'list', label: t('list'), icon: List }, { value: 'grid', label: t('grid'), icon: Grid2x2 }]} />}
        {p.tools}
      </div>
      {!q.trim() && !recent && (
        <div className="flex min-w-0 items-center gap-1">
          <Button variant="ghost" size="icon" className="size-7 shrink-0" aria-label={t('up')} title={t('up')} disabled={!above && !place.rest.length} onClick={() => (place.rest.length ? goto(place.node!.id) : above && goto(above.id))}><ArrowUp /></Button>
          <nav ref={trail} data-drive-path className="flex min-w-0 items-center overflow-x-auto [scrollbar-width:none]">
            {crumbs.map((c, i) => (
              <span key={c.id} className="flex shrink-0 items-center">
                {i > 0 && <ChevronRight className="text-muted-foreground/60 size-3.5 shrink-0" />}
                <button type="button" onClick={() => goto(c.id)} className={cn('hover:bg-accent/70 max-w-52 truncate rounded-md px-1.5 py-0.5 text-sm transition-colors', i === crumbs.length - 1 && !place.rest.length ? 'font-medium' : 'text-muted-foreground')}>{crumb(c, i)}</button>
              </span>
            ))}
            {place.rest.map((name, i) => <span key={i} className="flex shrink-0 items-center"><ChevronRight className="text-muted-foreground/60 size-3.5" /><span className="text-muted-foreground px-1.5 text-sm italic">{name}</span></span>)}
          </nav>
        </div>
      )}
      {making !== null && (
        <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void make() }}>
          <Input autoFocus value={making} onChange={(e) => setMaking(e.target.value)} aria-label={t('folderName')} placeholder={t('folderName')} className="h-8" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMaking(null) } }} />
          <Button type="submit" size="sm" disabled={!making.trim()}>{t('make')}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMaking(null)}>{t('cancel')}</Button>
        </form>
      )}
      <div className={cn('bg-card relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border transition-shadow duration-200', over && 'ring-primary/50 ring-2')}
        onDragOver={(e) => { if (upload && inside && e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true) } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setOver(false) }}
        onDrop={(e) => { if (!upload || !inside || !e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); setOver(false); void send([...e.dataTransfer.files]) }}>
        {nodes === null ? <Loading /> : (
          <ScrollArea className="min-h-0 flex-1">
            <motion.div key={`${place.node?.id} ${recent}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={transitions.base}>
              <div {...list.props} aria-multiselectable={!!several} aria-label={t('files')} className={cn('min-h-40 p-1.5 outline-none', look.grid && 'grid grid-cols-[repeat(auto-fill,minmax(116px,1fr))] content-start gap-1')}>
                {shown.map((n) => (p.menu && !touch ? <ActionMenu key={n.id} groups={menuOf(n)}>{row(n)}</ActionMenu> : row(n)))}
              </div>
            </motion.div>
          </ScrollArea>
        )}
        {nodes !== null && !shown.length && (
          <div className="text-muted-foreground pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-2 p-6 text-center text-sm break-keep">
            {bad ? <>{t('failed')}<Button variant="outline" size="sm" className="pointer-events-auto" onClick={() => void loading.current()}>{t('again')}</Button></>
              : q.trim() ? t('none') : recent ? t('noRecent') : place.rest.length ? t('willMake') : foldersOnly ? t('emptyFolders') : type ? t('emptyFiles') : t('empty')}
          </div>
        )}
        {sending && (
          <div role="status" className="bg-popover absolute inset-x-2 bottom-2 grid gap-1.5 rounded-md border px-3 py-2 text-xs shadow-md">
            <span className="truncate">{t('uploading', { name: sending.name })}</span>
            <span className="bg-muted h-1 overflow-hidden rounded-full"><span className="bg-primary block h-full rounded-full transition-[width] duration-200" style={{ width: `${Math.round(sending.part * 100)}%` }} /></span>
          </div>
        )}
      </div>
    </div>
  )
}
