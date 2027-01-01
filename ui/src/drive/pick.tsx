// Picking from My files, the same in every app: a file (or several), or a folder to put something in. Asked from anywhere, in one dialog
// for the page (as confirm()).
//
//   <DriveHost files={files} lang="ko" />                                    once in the page
//   const got = await pickFile({ type: 'application/pdf', several: true })   the nodes (the app may read them from now on), or null
//   const to = await pickFolder({ name: 'paper.pdf', start: ['AppData', 'bibcat', 'PDFs'] })
//   if (to) await files.upload(blob, to.upload)                              (a new file there, or a new version of the one of that name)
import { hub } from '@corecat/client'
import type { Node } from '@corecat/client/files'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { Button } from '../components/button'
import { Checkbox } from '../components/checkbox'
import { Dialog, DialogFooter, DialogHeader } from '../components/dialog'
import { Input } from '../components/input'
import { Resizes } from '../components/resizes'
import { RollingNumber } from '../components/rolling-number'
import { ChangingWord } from '../components/select'
import { Spinner } from '../components/spinner'
import { useKept } from '../lib/kept'
import { transitions } from '../motion'
import { DriveView, type DrivePlace, type DriveViewHandle, type DriveViewProps } from './DriveView'
import { badName, cut, stemOf } from './naming'
import type { DriveFiles } from './parts'
import { DriveTitle, DriveWindow } from './window'
import { hostCame } from './here'
import { say, type Lang } from './words'

type Common = {
  /** the dialog's title, and its button (what it does: "Attach", "Move") */
  title?: string
  ok?: string
  /** where it starts (DriveView's `start`). None, where something's saved: where this app last saved */
  start?: DriveViewProps['start']
  exclude?: ReadonlySet<string>
}
export type PickFile = Common & {
  type?: string
  several?: boolean
  /** 'write': the app saves new versions of it too (default: it reads it) */
  mode?: 'read' | 'write'
  /** files may be put in here from this computer, and picked (default: yes) */
  upload?: boolean
}
export type PickFolder = Common & {
  /** what's put there: a name the person may change. None: only the folder's picked (a move) */
  name?: string
  /** not this folder (where what's moved is already): the button is off in it */
  not?: string
  /** a file of that name there already: 'ask' (default: a new version of it, or both kept), or 'both' (kept, the new one "name (2)") */
  clash?: 'ask' | 'both'
  /** "Lock with my vault" offered, off at first (true) or on ('on'); none: not offered. The app asks for the vault and locks it
   *  (`upload`'s `lock`), as the answer's `locked` says */
  lock?: boolean | 'on'
}
export type PickedFolder = {
  folder: Node
  /** as the person has it (with no name asked for: '') */
  name: string
  /** the file it's to be a new version of, if the person said so */
  replace?: Node
  /** to be locked with the vault (only where `lock` offered it) */
  locked: boolean
  /** for files.upload(): the folder and the name, or the file it's a new version of */
  upload: { parent?: string; name?: string; replace?: string; base?: string }
}

type Ask = { kind: 'file'; o: PickFile; done: (got: Node[] | null) => void } | { kind: 'folder'; o: PickFolder; done: (got: PickedFolder | null) => void }
let ask: Ask | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())
// (a frame later: a menu that asked, closing, would take the dialog for a click outside it and close it)
const begin = (next: Ask) => requestAnimationFrame(() => { ask?.done(null); ask = next; tell() })

/** A file of My files picked (several: `several`), which the app may read from then on; null: called off */
export const pickFile = (o: PickFile = {}) => new Promise<Node[] | null>((done) => { begin({ kind: 'file', o, done }) })
/** A folder of My files picked (with `name`: a name for what's put there), made if it wasn't there; null: called off */
export const pickFolder = (o: PickFolder = {}) => new Promise<PickedFolder | null>((done) => { begin({ kind: 'folder', o, done }) })

// ---- where this app last put something, for the account it was (a browser's: forgotten as it's signed out)
const LAST = 'corecat-drive-last'
const account = () => hub.state.user?.id ?? 0
const lastPlace = (): string | undefined => { try { const k = JSON.parse(localStorage.getItem(LAST) ?? 'null') as { account: number; folder: string } | null; return k?.account === account() ? k.folder : undefined } catch { return undefined } }
const keepPlace = (folder: string | null) => { try { if (folder) localStorage.setItem(LAST, JSON.stringify({ account: account(), folder })); else localStorage.removeItem(LAST) } catch { /* (not kept) */ } }

/** The dialog pickFile() and pickFolder() ask in: once in the page. `onRenamed`, `onTrashed`, `onRestored`: DriveView's */
export function DriveHost({ files, lang, ...more }: { files: DriveFiles; lang: Lang } & Pick<DriveViewProps, 'nameOf' | 'sealName' | 'onRenamed' | 'onTrashed' | 'onRestored'>) {
  const now = useSyncExternalStore((f) => { listeners.add(f); return () => void listeners.delete(f) }, () => ask, () => null)
  useEffect(() => hostCame(), [])
  const a = useKept(now, now !== null), working = useRef(false), back = useRef<(() => boolean) | null>(null)
  // (signed out, as the hub says: not merely out of reach)
  useEffect(() => { let was = !!hub.state.server; const off = hub.on('change', (s) => { if (was && s.hub && !s.server) keepPlace(null); was = !!s.server }); return () => { off() } }, [])
  if (!a) return null
  const end = (answer: () => void) => { if (ask !== a) return; ask = null; tell(); answer() }
  return (
    <Dialog open={now !== null} onOpenChange={(on) => { if (!on) end(() => a.done(null)) }}>
      <DriveWindow id="drive-pick" data-pick-kind={a.kind} aria-describedby={undefined} className="flex h-[min(620px,calc(100dvh-2rem))] flex-col gap-3 sm:max-w-2xl"
        // (a question of its own answered first)
        onEscapeKeyDown={(e) => { if (back.current?.()) e.preventDefault() }}
        // (while it's at work, a press beside it isn't "never mind"; Cancel is)
        onInteractOutside={(e) => { if (working.current || (e.detail.originalEvent.target as Element | null)?.closest?.('[data-sonner-toaster]')) e.preventDefault() }}
        // (the name to save under: written over, but for its ending)
        onOpenAutoFocus={(e) => {
          const name = document.querySelector<HTMLInputElement>('#drive-pick-name')
          if (!name || matchMedia('(pointer: coarse)').matches) return
          e.preventDefault()
          name.focus({ preventScroll: true })
          name.setSelectionRange(0, stemOf(name.value))
        }}>
        <Asked key={serial(a)} a={a} files={files} lang={lang} {...more} end={end} working={working} back={back} />
      </DriveWindow>
    </Dialog>
  )
}
const serials = new WeakMap<Ask, number>()
let count = 0
const serial = (a: Ask) => { if (!serials.has(a)) serials.set(a, ++count); return serials.get(a)! }

function Asked({ a, files, lang, end, working, back, ...more }: { a: Ask; files: DriveFiles; lang: Lang; end: (answer: () => void) => void; working: { current: boolean }; back: { current: (() => boolean) | null } } & Pick<DriveViewProps, 'nameOf' | 'sealName' | 'onRenamed' | 'onTrashed' | 'onRestored'>) {
  const t = say(lang), view = useRef<DriveViewHandle>(null), field = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<Node[]>([]), [place, setPlace] = useState<DrivePlace>({ node: null, rest: [] })
  const folder = a.kind === 'folder' ? a.o : null, saves = folder?.name !== undefined
  const [name, setName] = useState(folder?.name ?? ''), [busy, setBusyNow] = useState(false), [lock, setLock] = useState(folder?.lock === 'on'), [clash, setClash] = useState<{ there: Node; folder: Node } | null>(null)
  const setBusy = (on: boolean) => { working.current = on; setBusyNow(on) }
  const [start] = useState(() => a.o.start ?? (saves ? lastPlace() : undefined))
  useEffect(() => setClash(null), [name, place.node?.id, picked])
  useEffect(() => { back.current = () => { if (!clash) return false; setClash(null); field.current?.focus(); return true }; return () => { back.current = null } }, [clash])
  useEffect(() => () => { working.current = false }, [])
  const chosen = picked.filter((n) => n.kind === 'file')
  const tried = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try { await fn() } catch (e) { toast.error(t((e as { status?: number }).status === 507 ? 'full' : 'didFail')) } finally { setBusy(false) }
  }
  // (a name that lost the ending it had gets it back: the file would be of no kind else)
  const ending = folder?.name ? folder.name.slice(stemOf(folder.name)) : ''
  const label = () => { const x = name.trim(); return x && ending && !x.toLowerCase().endsWith(ending.toLowerCase()) ? `${x}${ending}` : x }
  const wrong = saves && !!name.trim() && badName(name.trim())

  const takeFiles = (ns: Node[]) => tried(async () => {
    if (a.kind !== 'file') return
    const got: Node[] = []
    for (const n of ns) got.push(await files.pick(n.id, a.o.mode ?? 'read'))
    if (got.length) end(() => a.done(got))
  })
  const takeFolder = (how?: 'version' | 'both') => tried(async () => {
    if (a.kind !== 'folder' || !place.node) return
    // (a new folder whose name was still being written: made first, and it's that one)
    const { made, open } = await view.current!.settled()
    if (open) return
    const as = label()
    if (as !== name.trim()) setName(as)
    const done = (to: PickedFolder) => end(() => { if (saves) keepPlace(to.folder.id); a.done(to) })
    if (how === 'version' && clash) {
      const n = await files.pick(clash.there.id, 'write')
      return done({ folder: clash.folder, name: n.name, replace: n, locked: lock, upload: { replace: n.id, base: n.object } })
    }
    // (picked in the list, not gone into: that one, as the button says)
    let into = made ?? (picked.length === 1 && picked[0]!.kind === 'folder' ? picked[0]! : null)
    if (!into) {
      into = place.node
      for (const x of place.rest) into = await files.mkdir(x, { parent: into.id })
    }
    if (as && how !== 'both' && a.o.clash !== 'both') {
      const there = await named(files, into.id, as)
      if (there) { const to = into; return void setTimeout(() => setClash({ there, folder: to })) } // (after the name's own change, which takes a clash away)
    }
    done({ folder: into, name: as, locked: lock, upload: { parent: into.id, name: as || undefined } })
  })
  const one = picked.length === 1 && picked[0]!.kind === 'folder' ? picked[0]! : null
  const target = one ? one.id : place.rest.length ? null : place.node?.id
  const off = busy || (a.kind === 'file' ? !chosen.length : !place.node || (saves && (!name.trim() || wrong)) || (!!folder!.not && target === folder!.not))
  // (where it goes: the folder picked in the list, else the one it's in)
  const nameOf = (n: Node) => (!n.parent || n.name === 'files' ? t('files') : n.name_locked ? more.nameOf?.(n) || t('locked') : n.name)
  const where = a.kind !== 'folder' || !place.node ? '' : cut(one ? nameOf(one) : place.rest.at(-1) ?? nameOf(place.node))
  const does = a.o.ok ?? (a.kind === 'file' ? t('open') : saves ? (where ? t('saveIn', { name: where }) : t('save')) : t('chooseFolder'))

  return (
    <>
      <DialogHeader><DriveTitle>{a.o.title ?? t(a.kind === 'folder' ? 'chooseFolder' : a.o.several ? 'chooseFiles' : 'chooseFile')}</DriveTitle></DialogHeader>
      {saves && (
        <label className="grid gap-1 text-xs font-medium">{t('fileName')}
          <Input ref={field} id="drive-pick-name" className="corecat-written" value={name} aria-invalid={!name.trim() || wrong} spellCheck={false} autoComplete="off" onChange={(e) => setName(e.target.value)} onBlur={() => { if (!wrong && name.trim()) setName(label()) }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !off && !clash && !e.nativeEvent.isComposing) { e.preventDefault(); void takeFolder() } }} />
          <AnimatePresence initial={false}>{wrong && <motion.span key="bad" role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={transitions.fast} className="text-destructive overflow-hidden font-normal">{t('badName')}</motion.span>}</AnimatePresence>
        </label>
      )}
      <DriveView ref={view} files={files} lang={lang} {...more} className="min-h-0 flex-1" picking start={start} exclude={a.o.exclude}
        foldersOnly={a.kind === 'folder'} {...(a.kind === 'file' ? { type: a.o.type, several: a.o.several, upload: a.o.upload } : {})}
        // (the files where one's being saved: pressed, its name is taken, as computers do)
        {...(saves ? { onBeside: (n: Node) => { if (!n.name_locked) { setName(n.name); requestAnimationFrame(() => { if (!matchMedia('(pointer: coarse)').matches) { field.current?.focus(); field.current?.setSelectionRange(0, stemOf(n.name)) } }) } } } : {})}
        onPick={setPicked} onPlace={setPlace} onOpen={(n) => void takeFiles([n])} />
      {folder?.lock && (
        <label className="flex w-fit items-center gap-2 text-sm select-none"><Checkbox id="drive-pick-lock" checked={lock} onCheckedChange={(on) => setLock(on === true)} />{t('lock')}</label>
      )}
      <div className="shrink-0">
        <Resizes>
          <AnimatePresence initial={false} mode="popLayout">
            {clash ? (
              <motion.div key="clash" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast} role="alert" id="drive-pick-clash" className="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
                <span className="min-w-0 flex-1 text-sm break-keep"><b className="font-medium break-words">{t('clash', { name: cut(clash.there.name, 44) })}</b><br /><span className="text-muted-foreground">{t(lock ? 'clashLocked' : 'clashText')}</span></span>
                <span className="flex shrink-0 justify-end gap-2">
                  <Button variant="ghost" onClick={() => setClash(null)}>{t('back')}</Button>
                  <Button variant="outline" id="drive-pick-both" disabled={busy} onClick={() => void takeFolder('both')}>{t('both')}</Button>
                  <Button id="drive-pick-version" disabled={busy} onClick={() => void takeFolder('version')}>{t('version')}</Button>
                </span>
              </motion.div>
            ) : (
              <motion.div key="foot" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast} className="w-full">
                <DialogFooter className="flex-row items-center justify-end">
                  <span className="text-muted-foreground mr-auto min-w-0 truncate text-xs" data-drive-pick-said>
                    <AnimatePresence initial={false}>
                      {a.kind === 'file' && a.o.several && chosen.length > 0 && <motion.span key="n" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast}>{t('chosen', { n: '\u0001' }).split('\u0001').flatMap((x, i) => (i ? [<RollingNumber key="n" value={chosen.length} />, x] : [x]))}</motion.span>}
                      {a.kind === 'folder' && a.o.ok && where && <motion.span key="where" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={transitions.fast}><ChangingWord text={t('into', { name: where })} /></motion.span>}
                    </AnimatePresence>
                  </span>
                  <Button variant="outline" id="drive-pick-cancel" onClick={() => end(() => a.done(null))}>{t('cancel')}</Button>
                  <Button id="drive-pick-ok" disabled={off} aria-busy={busy} className="relative min-w-0" onClick={() => void (a.kind === 'file' ? takeFiles(chosen) : takeFolder())}>
                    <span className={cn('grid min-w-0 transition-opacity', busy ? 'opacity-30 delay-200' : '')}><ChangingWord text={does} /></span>
                    {busy && <Spinner className="text-primary-foreground absolute inset-0 m-auto size-4" />}
                  </Button>
                </DialogFooter>
              </motion.div>
            )}
          </AnimatePresence>
        </Resizes>
      </div>
    </>
  )
}

/** The file of this name in a folder, if there is one */
async function named(files: DriveFiles, folder: string, name: string): Promise<Node | null> {
  for (let offset = 0; ;) {
    const { nodes, total } = await files.list(folder, { offset, limit: 500 })
    const there = nodes.find((n) => n.kind === 'file' && !n.name_locked && n.name.toLowerCase() === name.toLowerCase())
    if (there) return there
    offset += nodes.length
    if (!nodes.length || offset >= total) return null
  }
}
