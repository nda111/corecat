// Picking from My files, the same in every app: a file (or several), or a folder to put something in. Asked from anywhere, in one dialog
// for the page (as confirm()).
//
//   <DriveHost files={files} lang="ko" />                                    once in the page
//   const got = await pickFile({ type: 'application/pdf', several: true })   the nodes (the app may read them from now on), or null
//   const to = await pickFolder({ name: 'paper.pdf', start: ['AppData', 'bibcat', 'PDFs'] })
//   if (to) await files.upload(blob, to.upload)                              (a new file there, or a new version of the one of that name)
import type { Node } from '@corecat/client/files'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { Button } from '../components/button'
import { Checkbox } from '../components/checkbox'
import { Dialog, DialogFooter, DialogHeader } from '../components/dialog'
import { Input } from '../components/input'
import { useKept } from '../lib/kept'
import { DriveView, type DrivePlace, type DriveViewHandle, type DriveViewProps } from './DriveView'
import type { DriveFiles } from './parts'
import { DriveTitle, DriveWindow } from './window'
import { say, type Lang } from './words'

type Common = {
  /** the dialog's title, and its button (what it does: "Attach", "Move") */
  title?: string
  ok?: string
  /** where it starts (DriveView's `start`) */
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

/** The dialog pickFile() and pickFolder() ask in: once in the page */
export function DriveHost({ files, lang, nameOf, sealName }: { files: DriveFiles; lang: Lang; nameOf?: DriveViewProps['nameOf']; sealName?: DriveViewProps['sealName'] }) {
  const now = useSyncExternalStore((f) => { listeners.add(f); return () => void listeners.delete(f) }, () => ask, () => null)
  const a = useKept(now, now !== null)
  if (!a) return null
  const end = (answer: () => void) => { if (ask !== a) return; ask = null; tell(); answer() }
  return (
    <Dialog open={now !== null} onOpenChange={(on) => { if (!on) end(() => a.done(null)) }}>
      <DriveWindow id="drive-pick" data-pick-kind={a.kind} aria-describedby={undefined} className="flex h-[min(620px,calc(100dvh-2rem))] flex-col gap-3 sm:max-w-2xl">
        <Asked key={serial(a)} a={a} files={files} lang={lang} nameOf={nameOf} sealName={sealName} end={end} />
      </DriveWindow>
    </Dialog>
  )
}
const serials = new WeakMap<Ask, number>()
let count = 0
const serial = (a: Ask) => { if (!serials.has(a)) serials.set(a, ++count); return serials.get(a)! }

function Asked({ a, files, lang, nameOf, sealName, end }: { a: Ask; files: DriveFiles; lang: Lang; nameOf?: DriveViewProps['nameOf']; sealName?: DriveViewProps['sealName']; end: (answer: () => void) => void }) {
  const t = say(lang), view = useRef<DriveViewHandle>(null)
  const [picked, setPicked] = useState<Node[]>([]), [place, setPlace] = useState<DrivePlace>({ node: null, rest: [] })
  const folder = a.kind === 'folder' ? a.o : null
  const [name, setName] = useState(folder?.name ?? ''), [busy, setBusy] = useState(false), [lock, setLock] = useState(folder?.lock === 'on'), [clash, setClash] = useState<{ there: Node; folder: Node } | null>(null)
  useEffect(() => setClash(null), [name, place.node?.id])
  const chosen = picked.filter((n) => n.kind === 'file')
  const tried = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try { await fn() } catch (e) { toast.error(t((e as { status?: number }).status === 507 ? 'full' : 'didFail')) } finally { setBusy(false) }
  }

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
    const label = name.trim()
    if (how === 'version' && clash) {
      const n = await files.pick(clash.there.id, 'write')
      return end(() => a.done({ folder: clash.folder, name: n.name, replace: n, locked: lock, upload: { replace: n.id, base: n.object } }))
    }
    // (picked in the list, not gone into: that one)
    let into = made ?? (picked.length === 1 && picked[0]!.kind === 'folder' ? picked[0]! : null)
    if (!into) {
      into = place.node
      for (const x of place.rest) into = await files.mkdir(x, { parent: into.id })
    }
    if (label && how !== 'both' && a.o.clash !== 'both') {
      const there = await named(files, into.id, label)
      if (there) return setClash({ there, folder: into })
    }
    const to = into
    end(() => a.done({ folder: to, name: label, locked: lock, upload: { parent: to.id, name: label || undefined } }))
  })
  const target = picked.length === 1 && picked[0]!.kind === 'folder' ? picked[0]!.id : place.rest.length ? null : place.node?.id
  const off = busy || (a.kind === 'file' ? !chosen.length : !place.node || (folder!.name !== undefined && !name.trim()) || (!!folder!.not && target === folder!.not))

  return (
    <>
      <DialogHeader><DriveTitle>{a.o.title ?? t(a.kind === 'folder' ? 'chooseFolder' : a.o.several ? 'chooseFiles' : 'chooseFile')}</DriveTitle></DialogHeader>
      {folder?.name !== undefined && (
        <label className="grid gap-1 text-xs font-medium">{t('fileName')}
          <Input id="drive-pick-name" className="corecat-written" value={name} aria-invalid={!name.trim()} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !off && !clash && !e.nativeEvent.isComposing) { e.preventDefault(); void takeFolder() } }} />
        </label>
      )}
      <DriveView ref={view} files={files} lang={lang} nameOf={nameOf} sealName={sealName} className="min-h-0 flex-1" back={false} picking start={a.o.start} exclude={a.o.exclude}
        foldersOnly={a.kind === 'folder'} {...(a.kind === 'file' ? { type: a.o.type, several: a.o.several, upload: a.o.upload } : {})}
        onPick={setPicked} onPlace={setPlace} onOpen={(n) => void takeFiles([n])} />
      {folder?.lock && (
        <label className="flex w-fit items-center gap-2 text-sm select-none"><Checkbox id="drive-pick-lock" checked={lock} onCheckedChange={(on) => setLock(on === true)} />{t('lock')}</label>
      )}
      {clash ? (
        <div role="alert" id="drive-pick-clash" className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <span className="min-w-0 flex-1 text-sm break-keep"><b className="font-medium">{t('clash', { name: clash.there.name })}</b><br /><span className="text-muted-foreground">{t(lock ? 'clashLocked' : 'clashText')}</span></span>
          <span className="flex shrink-0 justify-end gap-2">
            <Button variant="ghost" onClick={() => setClash(null)}>{t('back')}</Button>
            <Button variant="outline" id="drive-pick-both" disabled={busy} onClick={() => void takeFolder('both')}>{t('both')}</Button>
            <Button id="drive-pick-version" disabled={busy} onClick={() => void takeFolder('version')}>{t('version')}</Button>
          </span>
        </div>
      ) : (
        <DialogFooter className="sm:items-center">
          {a.kind === 'file' && a.o.several && chosen.length > 0 && <span className="text-muted-foreground mr-auto text-xs tabular-nums">{t('chosen', { n: chosen.length })}</span>}
          <Button variant="outline" id="drive-pick-cancel" onClick={() => end(() => a.done(null))}>{t('cancel')}</Button>
          <Button id="drive-pick-ok" disabled={off} onClick={() => void (a.kind === 'file' ? takeFiles(chosen) : takeFolder())}>{a.o.ok ?? t(a.kind === 'file' ? 'open' : folder?.name !== undefined ? 'save' : 'chooseFolder')}</Button>
        </DialogFooter>
      )}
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
