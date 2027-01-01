// My files in an app (the shelf, and the dialogs that pick from it), against a storage kept in the page
import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { FilesError, type Node } from '@corecat/client/files'
import { Button } from '../src/components/button'
import { setMotion } from '../src/motion'
import { DriveHost, DriveView, pickFile, pickFolder, type DriveFiles } from '../src/drive'

const params = new URLSearchParams(location.search), lang = params.get('lang') === 'ko' ? 'ko' : 'en'
if (params.has('motion')) setMotion(params.get('motion'))
const all = new Map<string, Node>()
let count = 0
const now = Date.now() / 1000
const add = (name: string, parent: string | null, o: Partial<Node> = {}): Node => {
  const id = o.id ?? `n${++count}`
  const n: Node = { id, kind: o.type ? 'file' : 'folder', name, name_locked: false, parent, space: 'files', made: now, changed: now - count * 4000, trashed: null, owner: 1, ...(o.type ? { size: 120000 * (count + 1), object: `o-${id}-1` } : {}), ...o }
  all.set(id, n)
  return n
}
add('files', null, { id: 'root' })
const PDF = { type: 'application/pdf' }
const papers = add('Papers', 'root'), deep = add('A rather long name for a folder of old things', papers.id), data = add('AppData', 'root', { fixed: true })
add('bibcat', data.id, { fixed: true })
add('car check.pdf', 'root', { ...PDF, thumb: true }); add('holiday.jpg', 'root', { type: 'image/jpeg', thumb: true }); add('v1.x.y', 'root', { ...PDF, name_locked: true, locked: true })
for (const i of [1, 2, 10]) add(`Paper ${i}.pdf`, papers.id, { ...PDF, thumb: true })
add('oldest.pdf', deep.id, PDF)
for (let i = 0; i < +(params.get('folders') ?? 0); i++) add(`Box ${i}`, 'root')
for (let i = 0; i < +(params.get('many') ?? 0); i++) add(`Scan ${i}.pdf`, 'root', { ...PDF, thumb: true })

// (?slow=<ms>: every answer that late; `__slow` and `__bad` (a folder's id that can't be read) while it runs)
const test = Object.assign(window as unknown as { __slow: number; __bad: string }, { __slow: +(params.get('slow') ?? 60), __bad: '' })
const later = <T,>(x: T) => new Promise<T>((r) => setTimeout(() => r(x), test.__slow))
const path = (n: Node) => { const out = []; for (let p = n.parent && all.get(n.parent); p; p = p.parent && all.get(p.parent)) out.unshift({ id: p.id, name: p.name, name_locked: false }); return out }
const inside = (id: string) => [...all.values()].filter((n) => n.parent === id)
const said: string[] = [], gone = new Map<string, Node>()
export const files: DriveFiles = {
  spaces: () => later([{ space: 'files', root: all.get('root')!, bytes: 0 }]),
  get: async (id) => { const n = all.get(id); if (!n) throw new FilesError(404, 'no such file'); if (id === test.__bad) { await later(0); throw new FilesError(500, 'no') } const nodes = inside(id).slice(0, 500); return later({ ...n, path: path(n), in_trash: false, folder: n, nodes, total: inside(id).length }) },
  list: (id = 'root', o = {}) => later({ folder: all.get(id)!, nodes: inside(id).slice(o.offset ?? 0, (o.offset ?? 0) + (o.limit ?? 500)), total: inside(id).length }),
  find: (q, o = {}) => later([...all.values()].filter((n) => n.parent && !n.name_locked && n.name.toLowerCase().includes(q.toLowerCase()) && (!o.type || n.type === o.type)).slice(0, o.limit ?? 100).map((n) => ({ ...n, path: path(n) }))),
  recent: () => later([...all.values()].filter((n) => n.kind === 'file').sort((a, b) => b.changed - a.changed)),
  mkdir: async (name, o = {}) => {
    if (inside(o.parent ?? 'root').some((n) => n.kind === 'folder' && n.name.toLowerCase() === name.toLowerCase())) throw new FilesError(409, 'taken')
    said.push(`mkdir ${name}`)
    return later(add(name, o.parent ?? 'root'))
  },
  upload: async (f, o = {}) => { for (let i = 1; i < 4; i++) { o.onProgress?.('send', i, 4); await later(0); if (o.signal?.aborted) throw new FilesError(0, 'called off') } if ((f as File).name.startsWith('bad')) throw new FilesError(500, 'no'); return add(o.name ?? (f as File).name, o.parent ?? 'root', { type: f.type, size: f.size }) },
  pick: async (id, mode = 'read') => { said.push(`pick ${all.get(id)!.name} ${mode}`); return later(all.get(id)!) },
  byHand: {
    rename: async (id, name) => {
      const n = all.get(id)!
      if (inside(n.parent!).some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) throw new FilesError(409, 'taken')
      said.push(`rename ${n.name} → ${name}`); n.name = name
      return later({ ...n })
    },
    trash: async (id) => { const n = all.get(id)!; said.push(`trash ${n.name}`); gone.set(id, n); all.delete(id); return later(n) },
    restore: async (id) => { const n = gone.get(id)!; said.push(`restore ${n.name}`); all.set(id, n); return later(n) },
    uses: async (id) => later<{ total: number; files: number; uses: { node: string; name: string; name_locked: boolean; app: string; ref: string; label: string }[]; others: Record<string, number> }>(all.get(id)!.name === 'Paper 2.pdf' ? { total: 3, files: 1, uses: [{ node: id, name: 'Paper 2.pdf', name_locked: false, app: 'pdfcat', ref: 'r', label: 'Open in a tab' }], others: { bibcat: 2 } } : { total: 0, files: 0, uses: [], others: {} }),
  },
  thumb: async (id) => {
    const c = new OffscreenCanvas(180, 240), g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, 180, 240); g.fillStyle = '#888'
    for (let y = 30; y < 210; y += 14) g.fillRect(20, y, 90 + ((y * 7 + id.length * 13) % 50), 4)
    return c.convertToBlob({ type: 'image/webp' })
  },
}
Object.assign(window, { __drive: said })

const secret = () => 'A secret.pdf'
export function Drive() {
  const [last, setLast] = useState('')
  return (
    <div className="grid w-full max-w-2xl gap-3">
      <DriveHost files={files} lang={lang} nameOf={secret} />
      <div className="flex flex-wrap gap-2">
        <Button id="drive-file" variant="outline" onClick={async () => { const got = await pickFile({ type: 'application/pdf', several: true, ok: 'Attach' }); setLast(got ? got.map((n) => n.name).join(', ') : 'called off') }}>Choose PDFs…</Button>
        <Button id="drive-save" variant="outline" onClick={async () => { const to = await pickFolder({ name: 'Paper 1.pdf', start: ['AppData', 'bibcat', 'PDFs'], lock: true }); setLast(to ? `${to.folder.name}/${to.name}${to.replace ? ' (version)' : ''}${to.locked ? ' locked' : ''} ${Object.keys(to.upload).filter((k) => to.upload[k as 'name']).join(' ')}` : 'called off') }}>Save to My files…</Button>
        <Button id="drive-move" variant="outline" onClick={async () => { const to = await pickFolder({ title: 'Move to', ok: 'Move', exclude: new Set([papers.id]), not: 'root' }); setLast(to ? to.folder.name : 'called off') }}>Move “Papers”…</Button>
      </div>
      <p id="drive-said" className="text-muted-foreground min-h-5 text-sm">{last}</p>
      <DriveView files={files} lang={lang} type="application/pdf" several className="h-96" nameOf={secret} onOpen={(n) => setLast(`open ${n.name}`)}
        menu={(ns) => [[{ label: 'Open', icon: BookOpen, run: () => setLast(`open ${ns.length}`) }]]} />
    </div>
  )
}
