// My files, small, in an app: its folders gone into, a list or icons, searched by name, what was used lately; folders made and files put
// in, renamed where they are, put in the trash (by the person's own hand: the server's by-hand calls). pdfcat's window is one, and the
// dialogs that pick a file or a folder (./pick) hold one. In dbcat's colours whichever app's page it's in. What it leaves to dbcat: the
// trash itself, sharing, versions (an app's `menu` may say "See in dbcat").
//
//   <DriveView files={files} lang="ko" type="application/pdf" onOpen={(n) => open(n)} menu={(ns) => [[{ label: 'Open', … }]]} />
import { hub } from '@corecat/client'
import type { Node } from '@corecat/client/files'
import { cn } from 'cn'
import { ArrowDown, ArrowDownUp, ArrowUp, Check, ChevronRight, Clock, FolderPlus, Grid2x2, List, MoreHorizontal, Pencil, Search, Trash2, Upload, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'
import { ActionMenu, type MenuItem } from '../components/action-menu'
import { Button } from '../components/button'
import { ButtonMenu } from '../components/button-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/dialog'
import { Input } from '../components/input'
import { Loading } from '../components/loading'
import { RollingNumber } from '../components/rolling-number'
import { Segmented } from '../components/segmented'
import { Select } from '../components/select'
import { Spinner } from '../components/spinner'
import { useBack } from '../lib/back'
import { createDrag } from '../lib/drag'
import { useKept } from '../lib/kept'
import { isKey, isTyping } from '../lib/keys'
import { createSelection } from '../lib/selection'
import { DBCAT, Themed } from '../lib/themed'
import { stillNow, transitions } from '../motion'
import { arrange, firstInSight } from './arrange'
import { useEscape } from './escape'
import { badName, cut } from './naming'
import type { DriveFiles } from './parts'
import { Rows, type RowDoes, type RowLook, type RowsHandle, type Way } from './rows'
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
  /** with foldersOnly: the files in them are seen too, faint, not to be picked; one pressed is told (where a file is being saved: its name) */
  onBeside?: (n: Node) => void
  /** renamed, put in the trash, brought back, by the person in it: what the app shows of them can follow */
  onRenamed?: (n: Node) => void
  onTrashed?: (nodes: Node[]) => void
  onRestored?: (nodes: Node[]) => void
  /** put in: their nodes (a dialog picks them) */
  onUploaded?: (nodes: Node[]) => void
  /** the app's own, at the end of the bar */
  tools?: ReactNode
  /** false: the system's Back doesn't go back the way one went in it */
  back?: boolean
}

type Sort = 'name' | 'changed' | 'size'
type Look = { grid: boolean; sort: Sort; /** turned round: not as that order is usually wanted (names from A, the latest and the biggest first) */ turned?: boolean }
const KEY = 'corecat-drive'
const lookNow = (): Look => { try { return { grid: false, sort: 'name', ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { grid: false, sort: 'name' } } }
const drag = createDrag<never>()
const PAGE = 500, MOST = 200
/** A folder that takes longer than this to be read says so (ms) */
const SLOW = 200
let many = 0, drafts = 0
const isDraft = (id: string) => id.startsWith('new-folder-')
/** 'application/pdf' → PDF */
const kindWord = (type: string) => (type.split('/').pop() ?? type).replace(/^x-|^vnd\..*\./, '').toUpperCase()
type Got = { nodes: Node[]; /** what they are: a folder's, what a search found (`q`), what was used lately */ of: 'folder' | 'find' | 'recent'; q?: string; more?: boolean }
type Sending = { name: string; part: number; i: number; n: number }

export function DriveView(p: DriveViewProps) {
  const { files, lang, type, foldersOnly, exclude, several, picking, upload = !foldersOnly, edits = true } = p
  const t = useMemo(() => say(lang), [lang]), now = useRef(p)
  now.current = p
  const touch = matchMedia('(pointer: coarse)').matches
  const [kept_, setLookNow] = useState(lookNow), look = useMemo(() => ({ ...kept_, grid: kept_.grid && !foldersOnly }), [kept_, foldersOnly]) // (only folders: a list, always)
  const setLook = (to: Partial<Look>) => setLookNow((l) => { const next = { ...l, ...to }; try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* (kept for this page only) */ } return next })
  const [place, setPlace] = useState<DrivePlace>({ node: null, rest: [] }), [way, setWay] = useState<Way>('over')
  const [got, setGot] = useState<Got | null>(null), [bad, setBad] = useState(false)
  const [q, setQ] = useState(''), [recent, setRecent] = useState(false), text = q.trim()
  // (a new folder, in the list with its name being written: on the server only once that's kept; and whose name is being written)
  const [draft, setDraft] = useState<Node | null>(null), [naming, setNamingNow] = useState<string | null>(null), writing = useRef<string | null>(null), kept = useRef<Promise<Node | null>>(Promise.resolve(null))
  // (the new folder is over this one till it has its name, then where it belongs among them; `still`: they're moved by arrange.ts just now)
  const [spot, setSpot] = useState<{ over: string | null; index: number }>({ over: null, index: 0 }), [still, setStill] = useState(false)
  const setNaming = (id: string | null) => { writing.current = id; setNamingNow(id) }
  const [asking, setAsking] = useState<{ title: string; lines: string[]; done: (yes: boolean) => void } | null>(null), asked_ = useKept(asking, asking !== null)
  const box = useRef<HTMLDivElement>(null), rows = useRef<RowsHandle>(null), keyed = useRef(new Map<string, string>()) // (a folder made has the place in the page its draft had)
  const keyOf = useCallback((id: string) => keyed.current.get(id) ?? id, [])
  const [sending, setSending] = useState<Sending | null>(null), [over, setOver] = useState<string | null>(null), [wide, setWide] = useState(600)
  const [heard, setHeard] = useState('')
  const pick = useMemo(() => createSelection(`drive-${++many}`), []), picked = pick.use()
  const root = useRef<Node | null>(null), at = useRef(place), asked = useRef(0), field = useRef<HTMLInputElement>(null)
  at.current = place
  const put = (to: DrivePlace) => { at.current = to; setPlace(to); now.current.onPlace?.(to) }
  useEscape()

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
  /** A folder as it is now; in the trash meanwhile: the nearest above that isn't; gone: the top */
  const found = async (where: { id: string; rest: string[] }) => {
    const there = (id: string) => whole(id).catch((e: { status?: number }) => { if (e.status === 404) return null; throw e })
    let { rest } = where, got = await there(where.id)
    while (got?.folder.in_trash && got.folder.path?.length) { rest = []; got = await there(got.folder.path.at(-1)!.id) }
    if (!got || got.folder.in_trash) { rest = []; got = await whole((await top()).id) }
    return { ...got, rest }
  }
  type There = Awaited<ReturnType<typeof found>>
  // (what's to be shown: a search, what was used lately, or the folder; and what is)
  const want = text ? `find ${text}` : recent ? 'recent' : 'folder', wanted = useRef(want), have = useRef('')
  wanted.current = want
  const going = useRef<string | null>(null), [slow, setSlow] = useState<string | null>(null)
  /** Read what's wanted (again: changed elsewhere). With something shown already, a failure leaves that */
  const read = useCallback(async () => {
    const n = ++asked.current, what = wanted.current, has = have.current
    going.current = null; setSlow(null)
    const mine = () => n === asked.current
    const show = (next: Got) => {
      const was = rows.current, other = !!has && has !== what, crosses = !!was && another.current(next)
      have.current = what
      if (!crosses) {
        if (other && was) was.area.element.scrollTop = 0 // (another kind of list: from its top)
        setGot(next); setBad(false)
        return
      }
      // (almost none of those in sight stay: nothing to follow with the eye, so it's as another place: the new ones where they are, whole, at once)
      const held = !!was.list()?.contains(document.activeElement)
      coming.current = { id: at.current.node?.id ?? '', top: other ? 0 : was.area.element.scrollTop }
      flushSync(() => { setWay('over'); setTurn((n) => n + 1); setGot(next); setBad(false) })
      if (held) rows.current?.focus()
      const one = [...pick.get()].at(-1)
      if (one) rows.current?.long.show(keyOf(one))
    }
    try {
      if (what.startsWith('find ')) {
        const words = what.slice(5), all = await files.find(words, { type: now.current.foldersOnly ? undefined : now.current.type, limit: MOST })
        if (mine()) show({ nodes: all, of: 'find', q: words, more: all.length >= MOST })
      } else if (what === 'recent') {
        const all = await files.recent(100)
        if (mine()) show({ nodes: all.filter((x) => x.kind === 'file'), of: 'recent' })
      } else {
        const got = await found(at.current.node ? { id: at.current.node.id, rest: at.current.rest } : await first())
        if (!mine()) return
        show({ nodes: got.rest.length ? [] : got.all, of: 'folder' })
        put({ node: got.folder, rest: got.rest })
      }
    } catch { if (mine() && has !== what) { have.current = what; setBad(true); setGot((x) => x ?? { nodes: [], of: 'folder' }) } }
  }, [files, whole])
  useEffect(() => {
    if (have.current === want) { if (!going.current) asked.current++; return } // (typed, and taken back before it was looked for)
    const k = setTimeout(() => void read(), text ? 200 : 0)
    return () => clearTimeout(k)
  }, [want, read])

  // ---------- gone to ----------
  // (the way one went, for Back; and each folder as it was left: how far it was scrolled, what was picked in it)
  const went = useRef<string[]>([]), [steps, setSteps] = useState(0), left = useRef(new Map<string, { top: number; picked: string[] }>())
  type How = { back?: boolean; pick?: string }
  function goto(id: string, how: How = {}) {
    if (isDraft(id)) return
    if (draft) { setDraft(null); setNaming(null) }
    void going_(id, how)
  }
  async function going_(id: string, how: How) {
    const n = ++asked.current, mine = () => n === asked.current
    going.current = id
    setSlow(null)
    const late = setTimeout(() => { if (mine()) setSlow(id) }, SLOW)
    let got: There
    try { got = await found({ id, rest: [] }) } catch {
      if (!mine()) return
      going.current = null
      const name = byId.get(id) ?? crumbsNow().find((c) => c.id === id)
      toast.error(t('failedFolder', { name: name ? cut(crumb(name)) : '…' }), { className: DBCAT, action: { label: t('again'), onClick: () => goto(id, how) } })
      return
    } finally { clearTimeout(late); if (mine()) setSlow(null) }
    if (!mine()) return
    going.current = null
    arrive(got, how)
  }
  const crumbsNow = () => (at.current.node ? [...(at.current.node.path ?? []), at.current.node] : [])
  function arrive(got: There, { back, pick: one }: How) {
    const was = at.current.node, to = got.folder, held = box.current?.contains(document.activeElement)
    if (was && was.id !== to.id) {
      left.current.set(was.id, { top: rows.current?.area.element.scrollTop ?? 0, picked: [...pick.get()] })
      if (back) went.current.pop(); else went.current.push(was.id)
      setSteps(went.current.length)
    }
    const inwards = !!was && !!to.path?.some((x) => x.id === was.id), out = !!was && !!was.path?.some((x) => x.id === to.id)
    // (gone back to, or up: as it was left; else what one came out of is the one picked)
    const as = back || out ? left.current.get(to.id) : undefined
    have.current = 'folder'
    coming.current = { id: to.id, top: one ? 0 : as?.top ?? 0 }
    flushSync(() => {
      setWay(inwards ? 'in' : out ? 'out' : 'over')
      setGot({ nodes: got.all, of: 'folder' }); setBad(false)
      put({ node: to, rest: [] })
      setQ(''); setRecent(false)
    })
    const there = new Set(got.all.map((x) => x.id)), from = out ? [...(was.path ?? []), was].find((x) => there.has(x.id))?.id : undefined
    const ids = one ? [one] : (as?.picked.filter((x) => there.has(x)) ?? []).length ? as!.picked.filter((x) => there.has(x)) : from ? [from] : []
    // (where folders are picked to put something in, the one come out of is only where the keys go on from: up is where it's to go)
    if (foldersOnly && !one) pick.set([], ids.at(-1) ?? null); else pick.set(ids, ids.at(-1) ?? null)
    if (ids.length) rows.current?.long.show(keyOf(ids.at(-1)!))
    // (the keys go on in the list that's come: the one before is on its way out)
    if (held && !isTyping(document.activeElement)) rows.current?.focus()
    setHeard(t('heard', { name: crumb(to), n: got.all.filter(fits).length }))
  }
  const coming = useRef<{ id: string; top: number }>({ id: '', top: 0 })
  const goBack = () => { if (text || recent) { setQ(''); setRecent(false) } else if (went.current.length) goto(went.current.at(-1)!, { back: true }) }
  // (changed elsewhere, or connected again: read anew; not while going somewhere, which reads that)
  const again = useRef(read)
  again.current = async () => { if (!going.current) await read() }
  useEffect(() => {
    let k: ReturnType<typeof setTimeout> | undefined
    const later = () => { clearTimeout(k); k = setTimeout(() => void again.current(), 250) }
    const off = [hub.on('server', (kind, data) => { if (kind === 'files' && !(data as { recent?: boolean } | undefined)?.recent) later() }), hub.on('reset', later)]
    return () => { clearTimeout(k); off.forEach((f) => typeof f === 'function' && f()) }
  }, [])
  const latest = useRef({ goto, goBack })
  latest.current = { goto, goBack }
  useImperativeHandle(p.ref, () => ({ reload: () => void read(), go: (id) => latest.current.goto(id), place: () => at.current,
    settled: async () => { box.current?.querySelector<HTMLElement>('[data-drive-naming]')?.blur(); const made = await kept.current; return { made, open: writing.current !== null } } }), [read])

  const named = useCallback((n: Node) => (n.name_locked ? p.nameOf?.(n) || t('locked') : n.name), [p.nameOf, t])
  const fits = (n: Node) => !exclude?.has(n.id) && (n.kind === 'folder' || (!foldersOnly && (!type || n.type === type)))
  /** (a search's, Recent's, a change from elsewhere) Is it another list altogether: under a third of those in sight stay, or were there before? */
  const another = useRef<(next: Got) => boolean>(() => false), [turn, setTurn] = useState(0)
  another.current = (next) => {
    const r = rows.current!, seen = r.seen(), before = new Set(shown.map((n) => n.id)), to = listOf(next).shown.map((n) => n.id), now = new Set(to)
    const room = Math.max(1, seen.length, look.grid ? 12 : Math.ceil(r.area.element.clientHeight / (touch ? 48 : 36))), first = to.slice(0, room)
    if (writing.current || (!seen.length && !first.length)) return false // (a name being written stays where it is)
    const share = (all: string[], there: Set<string>) => (all.length ? all.filter((k) => there.has(k)).length / all.length : 0)
    return Math.min(share(seen, now), share(first, before)) < 1 / 3
  }
  const listOf = (got: Got | null) => {
    const some = (got?.nodes ?? []).filter(fits)
    const put = (all: Node[]) => {
      if (!draft) return all
      const k = all.findIndex((n) => n.id === spot.over), i = k < 0 ? Math.min(spot.index, all.length) : k
      return [...all.slice(0, i), draft, ...all.slice(i)]
    }
    const by = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' }), { sort } = look, turn = look.turned ? -1 : 1
    const order = (a: Node, b: Node) => (a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1)
      : turn * (sort === 'changed' ? b.changed - a.changed : sort === 'size' ? (b.size ?? 0) - (a.size ?? 0) : by.compare(named(a), named(b))) || by.compare(named(a), named(b)))
    const files = foldersOnly && p.onBeside && got?.of === 'folder' ? got.nodes.filter((n) => n.kind === 'file' && !exclude?.has(n.id)).sort(order) : []
    return { shown: put(got?.of === 'recent' ? some : some.sort(order)), aside: files } // (recent: the latest first)
  }
  const { shown, aside } = useMemo(() => listOf(got), [got, draft, spot, exclude, foldersOnly, type, look.sort, look.turned, lang, named, !p.onBeside])
  const byId = useMemo(() => new Map(shown.map((n) => [n.id, n])), [shown])

  // ---------- picked, opened ----------
  const open = (id: string) => { const n = byId.get(id); if (!n || isDraft(id) || writing.current === id) return; if (n.kind === 'folder') goto(n.id); else now.current.onOpen?.(n) }
  // (one at a time: the last of them; and what's no longer shown isn't picked)
  useEffect(() => {
    const keep = [...picked].filter((k) => byId.has(k) && !isDraft(k)), cursor = pick.cursor()
    if (!several && keep.length > 1) pick.set([cursor && keep.includes(cursor) ? cursor : keep.at(-1)!])
    else if (keep.length !== picked.size) pick.set(keep)
    else now.current.onPick?.(keep.map((k) => byId.get(k)!))
  }, [picked, byId, several])
  const pickedNow = () => [...pick.get()].flatMap((k) => byId.get(k) ?? [])
  const canRename = (n: Node) => edits && !n.fixed && !isDraft(n.id) && (!n.name_locked || !!p.sealName)
  const canTrash = (n: Node) => edits && !n.fixed && !isDraft(n.id)
  // (as every app's menus have it, csw-studio task 07: Rename with what changes a thing, then Remove last, alone, red. A row that can't
  // be used here isn't shown)
  const renameOf = (ns: Node[]): MenuItem => ({ label: t('rename'), icon: Pencil, shortcut: 'F2', key: { key: 'f2' }, focuses: true, run: ns.length === 1 && canRename(ns[0]!) ? () => setNaming(ns[0]!.id) : undefined })
  const removeOf = (ns: Node[]): MenuItem => ({ label: t('remove'), icon: Trash2, shortcut: 'D', key: { key: 'd' }, destructive: true, focuses: true, run: ns.length && ns.every(canTrash) ? () => void trash(ns) : undefined })
  const commands = (ns: Node[]): MenuItem[][] => (edits ? [[renameOf(ns)], [removeOf(ns)]].map((g) => g.filter((i) => i.run)) : [])
  const placeMenu = (): MenuItem[][] => (inside && edits ? [[{ label: t('newFolder'), icon: FolderPlus, shortcut: 'Shift+N', key: { key: 'n', shift: true }, focuses: true, run: begin }]] : [])
  // (a right click: on one, what's done with those picked, it among them; where there are none, with the place)
  const under = useRef<string | null>(null)
  const menu = () => {
    const n = under.current ? byId.get(under.current) : null
    if (!n) return placeMenu()
    if (isDraft(n.id)) return []
    if (!pick.has(n.id)) pick.set([n.id], n.id)
    return [...(now.current.menu?.(pickedNow()) ?? []), ...commands(pickedNow())]
  }
  // (as dbcat's: F2, D or Delete, Shift+N, Backspace or Alt+↑ up, Alt+← back; not from a box being written in, nor from a menu or a question over it)
  const keys = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || isTyping(e.target) || !(e.currentTarget as Element).contains(e.target as Element) || e.repeat) return
    const ns = pickedNow(), is = (key: string, shift = false) => isKey(e.nativeEvent, { key, shift })
    const run = (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) || (e.altKey && e.key === 'ArrowUp') ? goUp
      : e.altKey && e.key === 'ArrowLeft' ? (went.current.length || text || recent ? goBack : () => closes())
      : is('f2') && edits ? renameOf(ns).run : (is('d') || is('delete')) && edits ? removeOf(ns).run : is('n', true) && inside ? begin : undefined
    if (!run && !is('f2') && !(e.altKey && e.key.startsWith('Arrow'))) return
    e.preventDefault(); e.stopPropagation()
    run?.()
  }
  /** Back with nowhere left to go back to: what it's in (a dialog) closes */
  const closes = () => box.current?.closest('[role=dialog]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
  // (the mouse's Back button, over the window it's in: the same; never the browser's, which would leave the page)
  useEffect(() => {
    const press = (e: MouseEvent) => {
      if ((e.button !== 3 && e.button !== 4) || now.current.back === false || !box.current) return
      if (!(box.current.closest('[role=dialog]') ?? box.current).contains(e.target as globalThis.Node | null)) return
      e.preventDefault()
      if (e.type === 'mouseup' && e.button === 3) { if (went.current.length || wanted.current !== 'folder') latest.current.goBack(); else closes() }
    }
    for (const type of ['mousedown', 'mouseup', 'auxclick'] as const) window.addEventListener(type, press, true)
    return () => { for (const type of ['mousedown', 'mouseup', 'auxclick'] as const) window.removeEventListener(type, press, true) }
  }, [])
  // (Escape, asked by the window it's in (./window) before it closes: what's looked for is cleared first)
  useEffect(() => {
    const el = box.current!
    const first = (e: Event) => { if (wanted.current === 'folder') return; e.preventDefault(); setQ(''); setRecent(false); rows.current?.focus() }
    el.addEventListener('corecat-drive-escape', first)
    return () => el.removeEventListener('corecat-drive-escape', first)
  }, [])

  // ---------- made, put in ----------
  /** The folder it's in, those still to be made, made */
  const here = async () => {
    const { node, rest } = at.current
    let n = node ?? await top()
    for (const name of rest) n = await files.mkdir(name, { parent: n.id })
    if (rest.length) { const got = await found({ id: n.id, rest: [] }); asked.current++; arrive(got, {}); went.current.pop(); setSteps(went.current.length) }
    return n
  }
  const told = (e: unknown) => toast.error(t((e as { status?: number }).status === 507 || (e as { status?: number }).status === 413 ? 'full' : 'didFail'))
  /** `change` to what's shown, `to` kept in sight as it goes to its place (arrange.ts; the list's own gliding off meanwhile) */
  const arranging = (change: () => void, how?: { to?: string; comes?: boolean }) => {
    const r = rows.current
    if (!r) return flushSync(change)
    arrange(r.area.element, () => { setStill(true); change() }, { ...how, look: () => r.long.look() })
    setStill(false)
  }
  /** These, in sight and picked: what came just now */
  const reveal = (ids: string[]) => {
    pick.set(ids, ids.at(-1) ?? null)
    const show = () => { for (const id of [ids.at(-1), ids[0]]) if (id) rows.current?.long.show(keyOf(id)) }
    show()
    if (!stillNow()) setTimeout(show, transitions.base.duration * 1000 + 30) // (its room fully open)
  }
  /** A new folder: the first one in sight, its name to be written */
  function begin() {
    if (draft) return
    const taken = new Set((got?.nodes ?? []).filter((n) => !n.name_locked).map((n) => n.name.toLowerCase())), base = t('newFolder')
    let name = base
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} (${i})`
    const id = `new-folder-${++drafts}`, s = Date.now() / 1000
    const first = rows.current ? firstInSight(rows.current.area.element) : null
    pick.clear()
    arranging(() => { setSpot({ over: first, index: Math.max(0, shown.findIndex((n) => n.id === first)) }); setDraft({ id, kind: 'folder', name, name_locked: false, parent: null, space: 'files', made: s, changed: s, trashed: null, owner: 0, size: 0 }); setNaming(id) }, { to: id, comes: true })
  }
  const unwrite = () => { flushSync(() => { setDraft(null); setNaming(null) }); rows.current?.focus() }
  /** The name written for `n`: why it can't be that, or null: it's that now */
  async function written(n: Node, name: string, how: 'enter' | 'left'): Promise<string | null> {
    const was = named(n)
    if (!name && how === 'left') name = was // (left empty: as it was)
    if (!name) return t('needName')
    if (badName(name)) return t('badName')
    const draftOf = isDraft(n.id)
    if (!draftOf && name === was) { setNaming(null); if (how === 'enter') rows.current?.focus(); return null }
    let done: (made: Node | null) => void = () => {}
    kept.current = new Promise((r) => { done = r })
    let made: Node | null = null
    try {
      if (draftOf) {
        made = await files.mkdir(name, { parent: (await here()).id })
        const node = { size: 0, ...made }
        keyed.current.set(made.id, n.id)
        arranging(() => { setGot((g) => g && { ...g, nodes: [...g.nodes.filter((x) => x.id !== node.id), node] }); setDraft(null); setNaming(null) }, { to: made!.id })
        pick.set([made.id], made.id)
        setHeard(t('heardMade', { name }))
      } else {
        const got = await files.byHand.rename(n.id, n.name_locked ? await p.sealName!(n, name) : name, n.name_locked)
        arranging(() => { setGot((g) => g && { ...g, nodes: g.nodes.map((x) => (x.id === n.id ? { ...x, ...got } : x)) }); setNaming(null) }, { to: n.id })
        setHeard(t('heardRenamed', { name }))
        now.current.onRenamed?.({ ...n, ...got })
      }
      if (how === 'enter') rows.current?.focus()
      return null
    } catch (e) {
      const { status } = e as { status?: number }
      return t(status === 409 ? 'takenName' : status === 400 ? 'badName' : status === 507 ? 'full' : 'didFail')
    } finally { done(made) }
  }
  /** To the trash, asked first where any of them is used elsewhere; told, with the way back. The next one is picked then, the keys going on */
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
      const ids = new Set(ns.map((n) => n.id)), gone: Node[] = [], where = at.current.node?.id
      const order = listed.current, last = order.findLastIndex((k) => ids.has(k)), next = order.slice(last + 1).find((k) => !ids.has(k)) ?? order.slice(0, Math.max(0, last)).findLast((k) => !ids.has(k))
      flushSync(() => setGot((g) => g && { ...g, nodes: g.nodes.filter((x) => !ids.has(x.id)) }))
      if (next && last >= 0) pick.set(foldersOnly ? [] : [next], next)
      rows.current?.focus()
      try { for (const n of ns) { await files.byHand.trash(n.id); gone.push(n) } } finally {
        // (the folder being looked into, or one it's in: up to the one above)
        const path = crumbsNow(), k = path.findIndex((x) => ids.has(x.id))
        if (k > 0) goto(path[k - 1]!.id)
        else void again.current()
        if (gone.length) now.current.onTrashed?.(gone)
      }
      const undo = async () => {
        const back: Node[] = []
        try { for (const n of gone) { await files.byHand.restore(n.id); back.push(n) } } catch (e) { told(e) }
        if (!back.length) return
        await again.current()
        if (at.current.node?.id === where && wanted.current === 'folder') reveal(back.map((n) => n.id))
        now.current.onRestored?.(back)
      }
      toast(gone.length === 1 ? t('removed', { name: named(gone[0]!) }) : t('removedN', { n: gone.length }), { className: DBCAT, action: { label: t('undo'), onClick: () => void undo() } })
    } catch (e) { told(e) }
  }
  const listed = useRef<string[]>([])
  listed.current = useMemo(() => shown.map((n) => n.id), [shown])

  // (one after another, those dropped meanwhile after them; one that fails, or isn't of the kind, stops none of the others)
  const queue = useRef<{ file: File; to: Promise<Node> }[]>([]), running = useRef(false), stopper = useRef<AbortController | null>(null), count = useRef({ i: 0, n: 0 })
  async function send(all: File[]) {
    const some = all.filter((f) => !type || f.type === type || (!f.type && type === 'application/pdf' && /\.pdf$/i.test(f.name))), wrong = all.filter((f) => !some.includes(f))
    if (wrong.length) toast.error(wrong.length === 1 ? t('wrongKind', { name: cut(wrong[0]!.name, 40), kind: kindWord(type!) }) : t('wrongKindN', { n: wrong.length, kind: kindWord(type!) }), { className: DBCAT })
    if (!some.length) return
    const to = here()
    to.catch(() => {})
    queue.current.push(...some.map((file) => ({ file, to })))
    count.current.n += some.length
    if (running.current) { setSending((s) => s && { ...s, n: count.current.n }); return }
    running.current = true
    const done: Node[] = [], failed: { name: string; full: boolean }[] = [], stop = stopper.current = new AbortController()
    let into: Node | null = null
    for (let next = queue.current.shift(); next && !stop.signal.aborted; next = queue.current.shift()) {
      const { file: f } = next, i = ++count.current.i
      setSending({ name: f.name, part: 0, i, n: count.current.n })
      try {
        into = await next.to
        const node = await files.upload(f, { parent: into.id, signal: stop.signal, onProgress: (stage, d, a) => { if (stage === 'send') setSending({ name: f.name, part: a ? d / a : 1, i, n: count.current.n }) } })
        done.push(node)
        setSending({ name: f.name, part: 1, i, n: count.current.n })
        // (there as soon as it's up, where one's looking at that folder)
        if (at.current.node?.id === into.id && have.current === 'folder' && !going.current) setGot((g) => g && (g.nodes.some((x) => x.id === node.id) ? g : { ...g, nodes: [...g.nodes, node] }))
      } catch (e) { if (!stop.signal.aborted) failed.push({ name: f.name, full: [507, 413].includes((e as { status?: number }).status ?? 0) }) }
    }
    running.current = false; queue.current = []; count.current = { i: 0, n: 0 }
    setTimeout(() => { if (!running.current) setSending(null) }, stop.signal.aborted ? 0 : 600)
    if (failed.length) toast.error([failed.length === 1 ? t('notSent', { name: cut(failed[0]!.name, 40) }) : t('notSentN', { n: failed.length }), ...(failed.some((f) => f.full) ? [t('notSentFull')] : [])].join(' '), { className: DBCAT })
    if (!done.length) return
    await again.current()
    if (into && at.current.node?.id === into.id && wanted.current === 'folder') reveal(done.map((n) => n.id))
    if (into) setHeard(t('uploaded', { name: crumb(into) }))
    now.current.onUploaded?.(done)
  }
  const choose = () => {
    const ask = Object.assign(document.createElement('input'), { type: 'file', multiple: !picking || !!several, accept: type ?? '' })
    ask.onchange = () => void send([...(ask.files ?? [])])
    ask.click()
  }

  // ---------- where it is ----------
  const inside = !text && !recent && place.node
  const crumbs = crumbsNow(), above = crumbs.length > 1 ? crumbs.at(-2)! : null
  const goUp = () => { if (text || recent) goBack(); else if (place.rest.length) void read_(); else if (above) goto(above.id) }
  // (out of folders still to be made: the last one there is)
  const read_ = async () => { const got = await found({ id: place.node!.id, rest: [] }).catch(() => null); if (got) { asked.current++; arrive(got, {}) } }
  useBack(false, p.back !== false ? steps + (text || recent ? 1 : 0) : 0, goBack, box)
  // (the top: a space's root. In a folder shared with the account, the path begins at what's shared, by its own name)
  const crumb = (n: { name: string; name_locked: boolean; parent?: string | null; id: string }) => (n.id === root.current?.id || (n.name === 'files' && n.id === crumbs[0]?.id) || n.name.startsWith('apps/') ? t('files') : n.name_locked ? p.nameOf?.(n as Node) || t('locked') : n.name)
  const placeName = place.rest.at(-1) ?? (place.node ? crumb(place.node) : '')
  // (the end of a long path kept in sight)
  const trail = useRef<HTMLElement>(null)
  useLayoutEffect(() => { const el = trail.current; if (el) el.scrollTo({ left: el.scrollWidth, behavior: stillNow() || way === 'out' ? 'auto' : 'smooth' }) }, [place, !!inside])

  const narrow = wide < 460
  useLayoutEffect(() => {
    const el = box.current!, look = () => setWide(el.clientWidth)
    look()
    const seen = new ResizeObserver(look)
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  const does = useRef<RowDoes>(null!)
  does.current = {
    written, unwrite, open,
    menu: (n) => [...(p.menu?.([n]) ?? []), ...commands([n])],
    goWhere: (n) => { const to = n.path?.at(-1); if (to) goto(to.id, { pick: n.id }) },
    beside: (n) => p.onBeside?.(n),
  }
  const of = got?.of ?? 'folder', finding = of === 'find' ? got!.q! : ''
  const rowLook = useMemo<RowLook>(() => ({
    t, files, lang, touch, grid: look.grid, narrow, finding, found: of === 'find', menus: touch && (!!p.menu || edits), does,
    whereOf: (n) => (n.path ?? []).map(crumb).join(' / '),
  }), [t, files, lang, touch, look.grid, narrow, finding, of, !p.menu, edits, p.nameOf])
  // (a finger: a folder is gone into; a file opened, or where files are picked, picked: several, one after another)
  const tap = useRef<(key: string) => 'pick' | void>(null!)
  tap.current = (key) => {
    const n = byId.get(key)
    if (!touch) return 'pick'
    if (n?.kind === 'folder' || !picking) return open(key)
    if (several) pick.toggle(key)
    else pick.set([key], key)
  }
  const click = useCallback((key: string) => tap.current(key), [])
  // (list or icons: what's picked, or else what was first, stays in sight)
  const shownAs = useRef(look.grid), hold = useRef<string | null>(null)
  const showAs = (grid: boolean) => { hold.current = [...pick.get()][0] ?? (rows.current ? firstInSight(rows.current.area.element) : null); setWay('over'); coming.current = { id: '', top: 0 }; setLook({ grid }) }
  useLayoutEffect(() => {
    if (shownAs.current === look.grid) return
    shownAs.current = look.grid
    const id = hold.current
    if (id) queueMicrotask(() => rows.current?.long.show(keyOf(id)))
  }, [look.grid])

  const sortBy = (sort: Sort) => setLook(look.sort === sort ? { turned: !look.turned } : { sort, turned: false })
  const loaded = got !== null, done = have.current === want
  const message = !loaded || shown.length || aside.length || (!done && !bad) ? null : bad ? 'failed' : of === 'find' ? 'none' : of === 'recent' ? 'noRecent' : place.rest.length ? 'willMake' : foldersOnly ? 'emptyFolders' : type ? 'emptyFiles' : 'empty'
  const total = shown.filter((n) => !isDraft(n.id)).length
  useEffect(() => { if (done && of === 'find') setHeard(t('heardFound', { n: total })) }, [got])
  const may = (e: React.DragEvent): string => {
    if (!upload) return t('dropNone')
    if (!inside) return t('dropNotHere')
    const kinds = [...e.dataTransfer.items].map((x) => x.type)
    return type && kinds.length && kinds.every((k) => k && k !== type) ? t('dropKind', { kind: kindWord(type) }) : ''
  }
  const asItem = (label: string, icon: MenuItem['icon'], run?: () => void): MenuItem => ({ label, icon, run })
  const None = () => <span className="size-4" />
  // (a narrow window's tools, in csw-studio task 07's groups: what's shown; what's made; how it's laid out, the sorts in "Sort by ▸")
  const tools: MenuItem[][] = !narrow ? [] : [
    !foldersOnly ? [asItem(t('recent'), recent ? Check : Clock, () => toggleRecent())] : [],
    upload && inside ? [asItem(t('upload'), Upload, choose)] : [],
    [
      ...(!foldersOnly ? [asItem(t(look.grid ? 'list' : 'grid'), look.grid ? List : Grid2x2, () => showAs(!look.grid))] : []),
      { label: t('sort'), icon: ArrowDownUp, items: (['name', 'changed', 'size'] as const).map((s) => asItem(t(s), look.sort === s ? (look.turned ? ArrowUp : ArrowDown) : None, () => sortBy(s))) },
    ],
  ]
  const toggleRecent = () => { setQ(''); pick.clear(); setRecent((x) => !x) }
  const heads = !touch && !look.grid && loaded

  return (
    <Themed value={DBCAT}>
    <div data-drive-view ref={box} onKeyDown={keys} className={cn(DBCAT, 'flex min-h-0 min-w-0 flex-col gap-2', p.className)}>
      <span role="status" aria-live="polite" className="sr-only" data-drive-heard>{heard}</span>
      <div className="flex items-center gap-1.5">
        <label className="relative min-w-0 flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input ref={field} value={q} onChange={(e) => { setQ(e.target.value); setRecent(false) }} aria-label={t('search')} placeholder={t('search')} data-escapes={q ? '' : undefined} className="corecat-written h-8 pr-7 pl-8"
            onKeyDown={(e) => {
              if (e.key === 'Escape' && q) { e.preventDefault(); e.stopPropagation(); setQ('') }
              if (e.nativeEvent.isComposing) return
              // (to the first one found, by Enter too, once they're those of what's written)
              if ((e.key === 'ArrowDown' || (e.key === 'Enter' && q && done)) && shown[0]) { e.preventDefault(); pick.set([shown[0].id], shown[0].id); rows.current?.focus(); rows.current?.long.show(keyOf(shown[0].id)) }
            }} />
          <AnimatePresence initial={false}>
            {q && <motion.button key="x" type="button" aria-label={t('cancel')} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={transitions.fast} onClick={() => { setQ(''); field.current?.focus() }} className="text-muted-foreground hover:text-foreground absolute inset-y-0 right-1.5 my-auto grid size-5 place-items-center rounded"><X className="size-3.5" /></motion.button>}
          </AnimatePresence>
        </label>
        {!foldersOnly && !narrow && <Button variant={recent ? 'secondary' : 'ghost'} size="icon" className="size-8" aria-label={t('recent')} aria-pressed={recent} title={t('recent')} onClick={toggleRecent}><Clock /></Button>}
        <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={t('newFolder')} title={`${t('newFolder')} (Shift+N)`} disabled={!inside} onClick={begin}><FolderPlus /></Button>
        {upload && !narrow && <Button variant="ghost" size="icon" className="size-8" aria-label={t('upload')} title={t('upload')} disabled={!inside} onClick={choose}><Upload /></Button>}
        {!narrow && (
          <AnimatePresence initial={false}>
            {(look.grid || touch) && (
              <motion.span key="sort" initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: 'auto' }} exit={{ opacity: 0, width: 0 }} transition={transitions.base} className="-my-1 overflow-hidden py-1">
                <Select label={t('sort')} value={look.sort} options={(['name', 'changed', 'size'] as const).map((s) => ({ value: s, label: t(s) }))} onChange={(sort) => setLook({ sort, turned: false })} />
              </motion.span>
            )}
          </AnimatePresence>
        )}
        {!foldersOnly && !narrow && <Segmented label={t('view')} value={look.grid ? 'grid' : 'list'} onChange={(v) => { if ((v === 'grid') !== look.grid) showAs(v === 'grid') }} options={[{ value: 'list', label: t('list'), icon: List }, { value: 'grid', label: t('grid'), icon: Grid2x2 }]} />}
        {narrow && <ButtonMenu label={t('tools')} items={tools}><Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={t('tools')} title={t('tools')} data-drive-tools><MoreHorizontal /></Button></ButtonMenu>}
        {p.tools}
      </div>
      <div className="flex h-7 min-w-0 items-center gap-1">
        <Button variant="ghost" size="icon" className="size-7 shrink-0" aria-label={inside ? t('up') : t('back')} title={inside ? t('up') : t('back')} disabled={!!inside && !above && !place.rest.length} onClick={goUp}><ArrowUp className={cn('transition-transform duration-200', !inside && '-rotate-90')} /></Button>
        <div className="relative h-full min-w-0 flex-1">
          <AnimatePresence initial={false}>
            {text || recent ? (
              <motion.span key={text ? 'find' : 'recent'} data-drive-finding initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast} className="absolute inset-0 flex items-center gap-1.5 px-1.5 text-sm">
                <span className="font-medium">{t(text ? 'results' : 'recent')}</span>
                {done && <span className="text-muted-foreground text-xs"><RollingNumber value={total} format={(n) => (got?.more ? `${n}+` : String(n))} /></span>}
                {done && got?.more && <span className="text-muted-foreground truncate text-xs">{t('manyMore')}</span>}
              </motion.span>
            ) : (
              <motion.nav key="path" ref={trail} data-drive-path initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast} className="absolute inset-0 flex items-center overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
                <AnimatePresence initial={false} mode="popLayout">
                  {crumbs.map((c, i) => (
                    <motion.span key={c.id} initial={stillNow() ? { opacity: 0 } : { opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={stillNow() ? { opacity: 0 } : { opacity: 0, x: 10 }} transition={transitions.base} className="flex shrink-0 items-center">
                      {i > 0 && <ChevronRight className="text-muted-foreground/60 size-3.5 shrink-0" />}
                      <button type="button" onClick={() => goto(c.id)} className={cn('hover:bg-accent/70 relative max-w-52 truncate rounded-md px-1.5 py-0.5 text-sm transition-colors', i === crumbs.length - 1 && !place.rest.length ? 'font-medium' : 'text-muted-foreground')}>
                        <span className={cn('transition-opacity duration-150', slow === c.id && 'opacity-40')}>{crumb(c)}</span>{slow === c.id && <Spinner className="absolute inset-0 m-auto size-4 delay-0" />}
                      </button>
                    </motion.span>
                  ))}
                  {place.rest.map((name, i) => <motion.span key={`rest ${i}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast} className="flex shrink-0 items-center"><ChevronRight className="text-muted-foreground/60 size-3.5" /><span className="text-muted-foreground px-1.5 text-sm italic">{name}</span></motion.span>)}
                </AnimatePresence>
              </motion.nav>
            )}
          </AnimatePresence>
        </div>
      </div>
      <RoomMenu on={!touch && (edits || !!p.menu)} groups={menu}>
      <div data-drive-card className="bg-card relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border" onContextMenuCapture={(e) => { under.current = (e.target as Element).closest<HTMLElement>('[data-drive-place=here] [data-pick]')?.dataset.key ?? null }}
        onDragOver={(e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); const no = may(e); if (no) e.dataTransfer.dropEffect = 'none'; setOver(no || 'yes') }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as globalThis.Node | null)) setOver(null) }}
        onDrop={(e) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); setOver(null); if (upload && inside) void send([...e.dataTransfer.files]) }}>
        <AnimatePresence initial={false}>
          {heads && (
            <motion.div key="heads" initial={{ height: 0, opacity: 0 }} animate={{ height: 29, opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.base} className="shrink-0 overflow-hidden">
              <div role="group" aria-label={t('sort')} data-drive-heads className="text-muted-foreground flex h-7 items-center gap-2.5 border-b pr-3.5 pl-3.5 text-xs">
                <Head label={t('name')} on={of !== 'recent' && look.sort === 'name'} up={!look.turned} onPress={of === 'recent' ? undefined : () => sortBy('name')} className="flex-1 pl-[26px]" />
                {!narrow && (of === 'find' ? <span className="w-40 text-right">{t('where')}</span> : <Head label={t('changed')} on={of !== 'recent' && look.sort === 'changed'} up={!!look.turned} onPress={of === 'recent' ? undefined : () => sortBy('changed')} className="w-24 justify-end" />)}
                <Head label={t('size')} on={of !== 'recent' && look.sort === 'size'} up={!!look.turned} onPress={of === 'recent' ? undefined : () => sortBy('size')} className="w-16 justify-end" />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="relative min-h-0 flex-1">
          <AnimatePresence initial={true} custom={way}>
            {!loaded ? <Loading key="first" className="absolute inset-0" /> : (
              <Rows key={`${place.node?.id ?? ''} ${turn} ${look.grid ? 'icons' : 'list'}`} at={rows} way={way} look={rowLook} nodes={shown} aside={aside} named={named} keyOf={keyOf} naming={naming} slow={slow} still={still} several={!!several}
                drag={drag} pick={pick} click={click} wide={wide} top={coming.current.id === place.node?.id ? coming.current.top : 0} />
            )}
          </AnimatePresence>
          <AnimatePresence>
            {message && (
              <motion.div key={message} data-drive-message={message} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { ...transitions.base, delay: stillNow() ? 0 : 0.08 } }} exit={{ opacity: 0 }} transition={transitions.fast} className="text-muted-foreground pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-2 p-6 text-center text-sm break-keep">
                {t(message)}{message === 'failed' && <Button variant="outline" size="sm" className="pointer-events-auto" onClick={() => { have.current = ''; void read() }}>{t('again')}</Button>}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <AnimatePresence initial={false}>
          {sending && (
            <motion.div key="sending" role="status" data-drive-sending initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.base} className="shrink-0 overflow-hidden">
              <div className="bg-muted/40 flex items-center gap-3 border-t py-2 pr-2 pl-3.5 text-xs">
                <span className="grid min-w-0 flex-1 gap-1.5">
                  <span className="flex min-w-0 gap-2"><span className="truncate">{t('uploading', { name: sending.name })}</span>{sending.n > 1 && <span className="text-muted-foreground ml-auto shrink-0 tabular-nums">{t('ofN', { i: sending.i, n: sending.n })}</span>}</span>
                  <span className="bg-muted h-1 overflow-hidden rounded-full"><span className="bg-primary block h-full rounded-full transition-[width] duration-200" style={{ width: `${Math.round(((sending.i - 1 + sending.part) / sending.n) * 100)}%` }} /></span>
                </span>
                <Button variant="ghost" size="icon" className="size-7" aria-label={t('stop')} title={t('stop')} onClick={() => { queue.current = []; stopper.current?.abort(); setSending(null) }}><X /></Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {over && (
            <motion.div key="over" data-drive-drop={over === 'yes' ? 'yes' : 'no'} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast}
              className={cn('bg-card/94 pointer-events-none absolute inset-0 z-10 grid place-content-center justify-items-center gap-2 rounded-lg border-2 p-6 text-center text-sm font-medium break-keep', over === 'yes' ? 'border-primary/60 text-primary' : 'border-border text-muted-foreground')}>
              {over === 'yes' && <Upload className="size-6" />}{over === 'yes' ? t('dropHere', { name: cut(placeName) }) : over}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      </RoomMenu>
      {asked_ && (
        <Dialog open={asking !== null} onOpenChange={(on) => { if (!on) asking?.done(false) }}>
          <DialogContent id="drive-used" className="sm:max-w-sm">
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

/** A column's head: pressed, they're sorted by it; again, the other way round */
function Head({ label, on, up, onPress, className }: { label: string; on: boolean; up: boolean; onPress?: () => void; className?: string }) {
  return (
    <span className={cn('flex min-w-0 shrink-0 items-center', className)}>
      <button type="button" disabled={!onPress} aria-pressed={on} onClick={onPress} className={cn('flex min-w-0 items-center gap-1 rounded transition-colors duration-150', onPress && 'hover:text-foreground', on && 'text-foreground font-medium')}>
        <span className="truncate">{label}</span><ArrowUp aria-hidden className={cn('size-3 shrink-0 transition-[transform,opacity] duration-200', !on && 'opacity-0', !up && 'rotate-180')} />
      </button>
    </span>
  )
}

/** A right click: what can be done with what's picked, or where there are none, with the place itself */
function RoomMenu({ on, groups, children }: { on: boolean; groups: () => MenuItem[][]; children: ReactNode }) {
  return on ? <ActionMenu groups={groups}>{children}</ActionMenu> : <>{children}</>
}
