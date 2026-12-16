// My files, small, in an app: its folders gone into, a list or icons, searched by name, what was used lately; folders made and files put
// in, renamed where they are, put in the trash (by the person's own hand: the server's by-hand calls). pdfcat's window is one, and the
// dialogs that pick a file or a folder (./pick) hold one. In dbcat's colours whichever app's page it's in. What it leaves to dbcat: the
// trash itself, sharing, versions (an app's `menu` may say "See in dbcat").
//
//   <DriveView files={files} lang="ko" type="application/pdf" onOpen={(n) => open(n)} menu={(ns) => [[{ label: 'Open', … }]]} />
import { hub } from '@corecat/client'
import type { Node } from '@corecat/client/files'
import { cn } from 'cn'
import { ArrowUp, ChevronRight, Clock, FolderPlus, Grid2x2, List, Lock, MoreVertical, Pencil, Search, Trash2, Upload, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'
import { ActionMenu, type MenuItem } from '../components/action-menu'
import { Button } from '../components/button'
import { ButtonMenu } from '../components/button-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/dialog'
import { Input } from '../components/input'
import { Loading } from '../components/loading'
import { ScrollArea, type ScrollAreaHandle } from '../components/scroll-area'
import { Segmented } from '../components/segmented'
import { Select } from '../components/select'
import { useBack } from '../lib/back'
import { createDrag, glide } from '../lib/drag'
import { useKept } from '../lib/kept'
import { isKey, isTyping } from '../lib/keys'
import { useList } from '../lib/list'
import { createSelection } from '../lib/selection'
import { DBCAT, Themed } from '../lib/themed'
import { transitions } from '../motion'
import { arrange, firstInSight } from './arrange'
import { badName, Name } from './naming'
import { day, KindIcon, Picture, sized, type DriveFiles } from './parts'
import { say, type Lang } from './words'

/** Where a DriveView is: a folder (`node`: not known yet, or with `rest`, the folders still to be made under it) */
export type DrivePlace = { node: Node | null; rest: string[] }
export type DriveViewHandle = { reload(): void; go(folder: string): void; place(): DrivePlace
  /** A name being written (a new folder's, one changed) kept first: the folder made by it, if one was; `open`: it couldn't be, and says why */
  settled(): Promise<{ made: Node | null; open: boolean }> }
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
  /** one with a locked name given another: how it's locked (sealName, with the vault's key). None: it keeps its name here */
  sealName?: (n: Node, name: string) => Promise<string>
  /** false: nothing in it is renamed nor put in the trash */
  edits?: boolean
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
let many = 0, drafts = 0
const isDraft = (id: string) => id.startsWith('new-folder-')

export function DriveView(p: DriveViewProps) {
  const { files, lang, type, foldersOnly, exclude, several, picking, upload = !foldersOnly, edits = true } = p
  const t = say(lang), now = useRef(p)
  now.current = p
  const touch = matchMedia('(pointer: coarse)').matches
  const [look, setLookNow] = useState(lookNow)
  const setLook = (to: Partial<Look>) => setLookNow((l) => { const next = { ...l, ...to }; try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* (kept for this page only) */ } return next })
  const [place, setPlace] = useState<DrivePlace>({ node: null, rest: [] })
  const [nodes, setNodes] = useState<Node[] | null>(null), [bad, setBad] = useState(false)
  const [q, setQ] = useState(''), [recent, setRecent] = useState(false)
  // (a new folder, in the list with its name being written: on the server only once that's kept; and whose name is being written)
  const [draft, setDraft] = useState<Node | null>(null), [naming, setNamingNow] = useState<string | null>(null), writing = useRef<string | null>(null), kept = useRef<Promise<Node | null>>(Promise.resolve(null))
  // (the new folder is over this one till it has its name, then where it belongs among them)
  const [spot, setSpot] = useState<{ over: string | null; index: number }>({ over: null, index: 0 }), area = useRef<ScrollAreaHandle>(null)
  const setNaming = (id: string | null) => { writing.current = id; setNamingNow(id) }
  const [asking, setAsking] = useState<{ title: string; lines: string[]; done: (yes: boolean) => void } | null>(null), asked_ = useKept(asking, asking !== null)
  const [answered, setAnswered] = useState(0)
  const box = useRef<HTMLDivElement>(null), keyed = useRef(new Map<string, string>()) // (a folder made has the place in the page its draft had)
  const [sending, setSending] = useState<{ name: string; part: number } | null>(null), [over, setOver] = useState(false)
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
      const there = (id: string) => whole(id).catch((e: { status?: number }) => { if (e.status === 404) return null; throw e })
      let got = await there(where.id)
      // (in the trash meanwhile: the nearest above that isn't; gone, the top)
      while (got?.folder.in_trash && got.folder.path?.length) { where.rest = []; got = await there(got.folder.path.at(-1)!.id) }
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
  const goto = (id: string) => { if (isDraft(id)) return; pick.clear(); setDraft(null); setNaming(null); void loading.current({ id }) }
  // (changed elsewhere, or connected again: read anew)
  useEffect(() => {
    let k: ReturnType<typeof setTimeout> | undefined
    const again = () => { clearTimeout(k); k = setTimeout(() => void loading.current(), 250) }
    const off = [hub.on('server', (kind, data) => { if (kind === 'files' && !(data as { recent?: boolean } | undefined)?.recent) again() }), hub.on('reset', again)]
    return () => { clearTimeout(k); off.forEach((f) => typeof f === 'function' && f()) }
  }, [])
  useImperativeHandle(p.ref, () => ({ reload: () => void loading.current(), go: goto, place: () => at.current,
    settled: async () => { box.current?.querySelector<HTMLElement>('[data-drive-naming]')?.blur(); const made = await kept.current; return { made, open: writing.current !== null } } }), [])

  const named = (n: Node) => (n.name_locked ? p.nameOf?.(n) || t('locked') : n.name)
  const shown = useMemo(() => {
    const some = (nodes ?? []).filter((n) => !exclude?.has(n.id) && (n.kind === 'folder' || (!foldersOnly && (!type || n.type === type))))
    const put = (all: Node[]) => {
      if (!draft) return all
      const k = all.findIndex((n) => n.id === spot.over), i = k < 0 ? Math.min(spot.index, all.length) : k
      return [...all.slice(0, i), draft, ...all.slice(i)]
    }
    if (recent && !q.trim()) return put(some) // (the latest first)
    const by = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' }), { sort } = look
    return put(some.sort((a, b) => (a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1)
      : sort === 'changed' ? b.changed - a.changed : sort === 'size' ? (b.size ?? 0) - (a.size ?? 0) : 0) || by.compare(named(a), named(b))))
  }, [nodes, draft, spot, exclude, foldersOnly, type, look.sort, recent, q, lang, p.nameOf])
  const byId = useMemo(() => new Map(shown.map((n) => [n.id, n])), [shown])

  // ---------- picked, opened ----------
  const open = (id: string) => { const n = byId.get(id); if (!n || isDraft(id) || writing.current === id) return; if (n.kind === 'folder') goto(n.id); else now.current.onOpen?.(n) }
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
    const keep = [...list.picked].filter((k) => byId.has(k) && !isDraft(k))
    const cursor = pick.cursor()
    if (!several && keep.length > 1) pick.set([cursor && keep.includes(cursor) ? cursor : keep.at(-1)!])
    else if (keep.length !== list.picked.size) pick.set(keep)
    else now.current.onPick?.(keep.map((k) => byId.get(k)!))
  }, [list.picked, byId, several])
  const pickedNow = () => [...pick.get()].flatMap((k) => byId.get(k) ?? [])
  const canRename = (n: Node) => edits && !n.fixed && !isDraft(n.id) && (!n.name_locked || !!p.sealName)
  const canTrash = (n: Node) => edits && !n.fixed && !isDraft(n.id)
  const commands = (ns: Node[]): MenuItem[][] => (edits ? [[
    { label: t('rename'), icon: Pencil, shortcut: 'F2', key: { key: 'f2' }, focuses: true, run: ns.length === 1 && canRename(ns[0]!) ? () => setNaming(ns[0]!.id) : undefined },
    { label: t('remove'), icon: Trash2, shortcut: 'D', key: { key: 'd' }, destructive: true, run: ns.length && ns.every(canTrash) ? () => void trash(ns) : undefined },
  ]] : [])
  const menuOf = (n: Node) => () => {
    if (isDraft(n.id)) return []
    if (!pick.has(n.id)) pick.set([n.id], n.id)
    return [...(now.current.menu?.(pickedNow()) ?? []), ...commands(pickedNow())]
  }
  // (as dbcat's: F2, D or Delete, Shift+N; not from a box being written in, nor from a menu or a question over it)
  const keys = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || isTyping(e.target) || !(e.currentTarget as Element).contains(e.target as Element) || e.repeat) return
    const ns = pickedNow(), is = (key: string, shift = false) => isKey(e.nativeEvent, { key, shift })
    const run = is('f2') ? commands(ns)[0]?.[0]?.run : is('d') || is('delete') ? commands(ns)[0]?.[1]?.run : is('n', true) && inside ? begin : undefined
    if (!run && !is('f2')) return
    e.preventDefault(); e.stopPropagation()
    run?.()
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
  /** `change` to what's shown, the rows gliding to where they then are */
  const gliding = (change: () => void) => glide([...(box.current?.querySelectorAll<HTMLElement>('[data-drive-node]') ?? [])], change)
  /** The same, `to` kept in sight as it goes to its place (arrange.ts) */
  const arranging = (change: () => void, how?: { to?: string; comes?: boolean }) => { const el = area.current?.element; if (el) arrange(el, change, how); else flushSync(change) }
  /** A new folder: the first one in sight, its name to be written */
  function begin() {
    if (draft) return
    const taken = new Set((nodes ?? []).filter((n) => !n.name_locked).map((n) => n.name.toLowerCase())), base = t('newFolder')
    let name = base
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} (${i})`
    const id = `new-folder-${++drafts}`, s = Date.now() / 1000
    const over = area.current ? firstInSight(area.current.element) : null
    pick.clear()
    arranging(() => { setSpot({ over, index: Math.max(0, shown.findIndex((n) => n.id === over)) }); setDraft({ id, kind: 'folder', name, name_locked: false, parent: null, space: 'files', made: s, changed: s, trashed: null, owner: 0, size: 0 }); setNaming(id) }, { to: id, comes: true })
  }
  const unwrite = () => arranging(() => { setDraft(null); setNaming(null); box.current?.querySelector<HTMLElement>('[data-list]')?.focus({ preventScroll: true }) })
  /** The name written for `n`: why it can't be that, or null: it's that now */
  async function written(n: Node, name: string, how: 'enter' | 'left'): Promise<string | null> {
    const was = named(n)
    if (!name && how === 'left') name = was // (left empty: as it was)
    if (!name) return t('needName')
    if (badName(name)) return t('badName')
    const draftOf = isDraft(n.id)
    if (!draftOf && name === was) { setNaming(null); return null }
    let done: (made: Node | null) => void = () => {}
    kept.current = new Promise((r) => { done = r })
    let made: Node | null = null
    try {
      if (draftOf) {
        made = await files.mkdir(name, { parent: (await here()).id })
        const node = { size: 0, ...made }
        keyed.current.set(made.id, n.id)
        arranging(() => { setNodes((all) => [...(all ?? []).filter((x) => x.id !== node.id), node]); setDraft(null); setNaming(null) }, { to: made!.id })
        pick.set([made.id], made.id)
      } else {
        const got = await files.byHand.rename(n.id, n.name_locked ? await p.sealName!(n, name) : name, n.name_locked)
        arranging(() => { setNodes((all) => (all ?? []).map((x) => (x.id === n.id ? { ...x, ...got } : x))); setNaming(null) }, { to: n.id })
      }
      if (how === 'enter') box.current?.querySelector<HTMLElement>('[data-list]')?.focus({ preventScroll: true })
      return null
    } catch (e) {
      const { status } = e as { status?: number }
      return t(status === 409 ? 'takenName' : status === 400 ? 'badName' : status === 507 ? 'full' : 'didFail')
    } finally { done(made) }
  }
  /** To the trash, asked first where any of them is used elsewhere; told, with the way back */
  async function trash(ns: Node[]) {
    try {
      const used = await Promise.all(ns.map((n) => files.byHand.uses(n.id))), total = used.reduce((sum, u) => sum + u.total, 0)
      if (total) {
        const own = used.flatMap((u) => u.uses.map((x) => `${x.app}: ${x.label || x.name}`)), others = new Map<string, number>()
        for (const u of used) for (const [app, k] of Object.entries(u.others)) others.set(app, (others.get(app) ?? 0) + k)
        const lines = [...own.slice(0, 6), ...[...others].map(([app, k]) => t('usedIn', { app, n: k }))]
        const more = total - Math.min(6, own.length) - [...others.values()].reduce((a, b) => a + b, 0)
        const yes = await new Promise<boolean>((done) => setAsking({ title: ns.length === 1 ? t('usedTitle', { name: named(ns[0]!) }) : t('usedTitleN', { n: ns.length }), lines: [...lines, ...(more > 0 ? [t('usedMore', { n: more })] : [])], done }))
        setAsking(null)
        if (!yes) return
      }
      const ids = new Set(ns.map((n) => n.id)), gone: Node[] = []
      gliding(() => setNodes((all) => (all ?? []).filter((x) => !ids.has(x.id))))
      try { for (const n of ns) { await files.byHand.trash(n.id); gone.push(n) } } finally {
        // (the folder being looked into, or one it's in: up to the one above)
        const path = at.current.node ? [...(at.current.node.path ?? []), at.current.node] : [], k = path.findIndex((x) => ids.has(x.id))
        if (k > 0) goto(path[k - 1]!.id)
        else void loading.current()
      }
      const undo = async () => { try { for (const n of gone) await files.byHand.restore(n.id) } catch (e) { told(e) } void loading.current() }
      toast(gone.length === 1 ? t('removed', { name: named(gone[0]!) }) : t('removedN', { n: gone.length }), { className: DBCAT, action: { label: t('undo'), onClick: () => void undo() } })
    } catch (e) { told(e) }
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
  useBack(false, p.back !== false && inside ? crumbs.length - 1 : 0, () => above && goto(above.id))
  // (the top: a space's root. In a folder shared with the account, the path begins at what's shared, by its own name)
  const crumb = (n: { id: string; name: string; name_locked: boolean }, i: number) => (i === 0 && (n.name === 'files' || n.name.startsWith('apps/')) ? t('files') : n.name_locked ? p.nameOf?.(n as Node) || t('locked') : n.name)
  // (the end of a long path kept in sight)
  const trail = useRef<HTMLElement>(null)
  useEffect(() => { const el = trail.current; if (el) el.scrollLeft = el.scrollWidth }, [place])

  const marks = (n: Node) => (n.locked ? <Lock aria-label={t('locked')} className="text-muted-foreground size-3 shrink-0" /> : null)
  const whereOf = (n: Node) => (n.path ?? []).map((x, i) => crumb(x, i)).join(' / ')
  const more = (n: Node) => (touch && (p.menu || edits) && !isDraft(n.id) ? (
    <span onPointerDown={(e) => e.stopPropagation()} className="-my-1 -mr-1 shrink-0">
      <ButtonMenu label={named(n)} items={[...(p.menu?.([n]) ?? []), ...commands([n])].flat()}>
        <button type="button" aria-label={t('more')} className="text-muted-foreground active:bg-accent grid size-9 place-items-center rounded-md"><MoreVertical className="size-4" /></button>
      </ButtonMenu>
    </span>
  ) : null)
  const nameOf = (n: Node, center?: boolean) => (
    <Name text={named(n)} file={n.kind === 'file'} naming={naming === n.id} label={t(n.kind === 'folder' ? 'folderName' : 'fileName')} center={center} className={center ? 'font-medium' : undefined}
      onName={(name, how) => written(n, name, how)} onEnd={unwrite}>{marks(n)}</Name>
  )
  const row = (n: Node) => (
    <div key={keyed.current.get(n.id) ?? n.id} {...list.item(n.id)} onDoubleClick={() => { if (!touch) open(n.id) }} data-drive-node={named(n)} data-kind={n.kind} title={naming === n.id ? undefined : named(n)}
      className={cn('hover:bg-accent/60 data-picked:bg-selected data-cursor:ring-primary/30 cursor-default rounded-md transition-colors duration-150 select-none data-cursor:ring-1', naming !== n.id && '[content-visibility:auto]',
        look.grid ? 'flex flex-col gap-1 p-2 [contain-intrinsic-size:auto_100px]' : 'flex min-h-9 items-center gap-2.5 px-2 py-1 [contain-intrinsic-size:auto_28px] pointer-coarse:min-h-12 pointer-coarse:[contain-intrinsic-size:auto_40px]')}>
      {look.grid ? (
        <>
          <Picture files={files} n={n} name={named(n)} />
          <span className="grid min-w-0 text-xs">{nameOf(n, true)}</span>
          {q.trim() ? <span className="text-muted-foreground truncate text-center text-[11px]">{whereOf(n)}</span> : null}
        </>
      ) : (
        <>
          <KindIcon n={n} name={named(n)} className="size-4 shrink-0" />
          <span className="grid min-w-0 flex-1">
            <span className="grid min-w-0 text-sm">{nameOf(n)}</span>
            {q.trim() || touch ? <span className="text-muted-foreground truncate text-[11px]">{q.trim() ? whereOf(n) : [sized(n), day(n.changed, lang)].filter(Boolean).join(' · ')}</span> : null}
          </span>
          {!touch && <span className="text-muted-foreground hidden w-24 shrink-0 text-right text-xs tabular-nums sm:block">{day(n.changed, lang)}</span>}
          {!touch && <span className="text-muted-foreground w-16 shrink-0 text-right text-xs tabular-nums">{sized(n)}</span>}
          {more(n)}
        </>
      )}
    </div>
  )

  return (
    <Themed value={DBCAT}>
    <div data-drive-view ref={box} onKeyDown={keys} className={cn(DBCAT, 'flex min-h-0 min-w-0 flex-col gap-2', p.className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="relative min-w-36 flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input ref={field} value={q} onChange={(e) => { setQ(e.target.value); setRecent(false) }} aria-label={t('search')} placeholder={t('search')} data-escapes={q ? '' : undefined} className="corecat-written h-8 pr-7 pl-8"
            onKeyDown={(e) => {
              if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ('') }
              if (e.key === 'ArrowDown' && shown[0]) { e.preventDefault(); pick.set([shown[0].id], shown[0].id); document.querySelector<HTMLElement>(`[data-list="${pick.name}"]`)?.focus() }
            }} />
          {q && <button type="button" aria-label={t('cancel')} onClick={() => { setQ(''); field.current?.focus() }} className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1.5 grid size-5 -translate-y-1/2 place-items-center rounded"><X className="size-3.5" /></button>}
        </label>
        {!foldersOnly && <Button variant={recent ? 'secondary' : 'ghost'} size="icon" className="size-8" aria-label={t('recent')} aria-pressed={recent} title={t('recent')} onClick={() => { setQ(''); pick.clear(); setRecent((x) => !x) }}><Clock /></Button>}
        <Button variant="ghost" size="icon" className="size-8" aria-label={t('newFolder')} title={`${t('newFolder')} (Shift+N)`} disabled={!inside} onClick={begin}><FolderPlus /></Button>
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
      <RoomMenu on={!touch && edits} groups={() => (inside ? [[{ label: t('newFolder'), icon: FolderPlus, shortcut: 'Shift+N', key: { key: 'n', shift: true }, focuses: true, run: begin }]] : [])}>
      <div className={cn('bg-card relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border transition-shadow duration-200', over && 'ring-primary/50 ring-2')}
        onDragOver={(e) => { if (upload && inside && e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true) } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setOver(false) }}
        onDrop={(e) => { if (!upload || !inside || !e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); setOver(false); void send([...e.dataTransfer.files]) }}>
        {nodes === null ? <Loading /> : (
          <ScrollArea ref={area} className="min-h-0 flex-1">
            <motion.div key={`${place.node?.id} ${recent}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={transitions.base}>
              <div {...list.props} aria-multiselectable={!!several} aria-label={t('files')} className={cn('min-h-40 p-1.5 outline-none', look.grid && 'grid grid-cols-[repeat(auto-fill,minmax(116px,1fr))] content-start gap-1')}>
                {shown.map((n) => ((p.menu || edits) && !touch ? <ActionMenu key={keyed.current.get(n.id) ?? n.id} groups={menuOf(n)}>{row(n)}</ActionMenu> : row(n)))}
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
      </RoomMenu>
      {asked_ && (
        <Dialog key={answered} open={asking !== null} onOpenChange={(on) => { if (!on) asking?.done(false) }}>
          <DialogContent id="drive-used" className="sm:max-w-sm" onEscapeKeyDown={(e) => {
            // (answered, and still fading out: it's the top one till it's gone, and would take the key for nothing. Gone at once, and
            // the key given to what's under it: the window)
            if (asking) return
            e.preventDefault()
            flushSync(() => setAnswered((n) => n + 1))
            setTimeout(() => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })), 50)
          }}>
            <DialogHeader>
              <DialogTitle className="px-4 leading-snug break-keep sm:pl-0">{asked_.title}</DialogTitle>
              <DialogDescription className="break-keep whitespace-pre-line">{[t('usedText'), ...asked_.lines].join('\n')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" id="drive-used-cancel" onClick={() => asking?.done(false)}>{t('cancel')}</Button>
              <Button variant="destructive" id="drive-used-ok" onClick={() => asking?.done(true)}>{t('remove')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
    </Themed>
  )
}

/** A right click where there are none: what can be done with the place itself */
function RoomMenu({ on, groups, children }: { on: boolean; groups: () => MenuItem[][]; children: ReactNode }) {
  return on ? <ActionMenu groups={groups}>{children}</ActionMenu> : <>{children}</>
}
