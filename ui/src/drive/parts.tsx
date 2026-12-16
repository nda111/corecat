// What a file looks like in the drive: its kind's picture, its small picture, its size and its day
import { File, FileArchive, FileCode, FileImage, FileLock, FileMusic, FileSpreadsheet, FileText, FileVideo, Folder, Presentation, type LucideIcon } from 'lucide-react'
import { cn } from 'cn'
import { useEffect, useRef, useState } from 'react'
import type { Files, Node } from '@corecat/client/files'
import type { Lang } from './words'

/** What the drive asks of the storage: `createFiles(app)` is one (@corecat/client/files) */
export type DriveFiles = Pick<Files, 'list' | 'find' | 'get' | 'recent' | 'mkdir' | 'spaces' | 'upload' | 'pick' | 'thumb' | 'byHand'>

const KINDS: [LucideIcon, string, RegExp][] = [
  [FileText, 'text-[color:light-dark(#d23b30,#f07a70)]', /\.pdf$/i],
  [FileImage, 'text-[color:light-dark(#8b4fd8,#b998f0)]', /\.(png|jpe?g|gif|webp|avif|hei[cf]|bmp|tiff?|svg|ico|psd|ai)$/i],
  [FileText, 'text-[color:light-dark(#2f6fd0,#7aa9ee)]', /\.(docx?|odt|rtf|pages|hwpx?)$/i],
  [FileSpreadsheet, 'text-[color:light-dark(#1f8a4c,#6fcf97)]', /\.(xlsx?|ods|numbers|csv|tsv)$/i],
  [Presentation, 'text-[color:light-dark(#d4721c,#f2a65a)]', /\.(pptx?|odp|key)$/i],
  [FileVideo, 'text-[color:light-dark(#c2407e,#ee8fbd)]', /\.(mp4|m4v|mov|mkv|webm|avi)$/i],
  [FileMusic, 'text-[color:light-dark(#13867f,#5fcfc6)]', /\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i],
  [FileArchive, 'text-[color:light-dark(#b7791f,#e8b65a)]', /\.(zip|rar|7z|tar|gz|bz2|xz|zst)$/i],
  [FileCode, 'text-[color:light-dark(#4c55c8,#9aa1f2)]', /\.(bib|ris|md|tex|json|xml|ya?ml|html?|css|[jt]sx?|py|c|cpp|h|java|rs|go|sh)$/i],
]
/** Its kind's picture; `name`: as shown (a locked one opened) */
export function KindIcon({ n, name = n.name, className }: { n: Pick<Node, 'kind' | 'name' | 'type' | 'name_locked'>; name?: string; className?: string }) {
  if (n.kind === 'folder') return <Folder className={cn('text-primary', className)} />
  const [Icon, tone] = KINDS.find(([, , of]) => of.test(name)) ?? (n.type === 'application/pdf' ? KINDS[0]! : n.name_locked && name === n.name ? [FileLock, 'text-muted-foreground'] : [File, 'text-muted-foreground'])
  return <Icon className={cn(tone, className)} />
}

// (the small pictures, kept for the page: by their content. The oldest go, with a few hundred kept)
const thumbs = new Map<string, Promise<string | null>>()
const KEEP = 300
function thumbOf(files: DriveFiles, n: Node): Promise<string | null> {
  const key = n.object ?? `${n.id} ${n.changed}`
  const had = thumbs.get(key)
  if (had) { thumbs.delete(key); thumbs.set(key, had); return had }
  const made = files.thumb(n.id).then((b) => URL.createObjectURL(b), () => { thumbs.delete(key); return null })
  thumbs.set(key, made)
  for (const [k, old] of thumbs) { if (thumbs.size <= KEEP) break; thumbs.delete(k); void old.then((u) => u && URL.revokeObjectURL(u)) }
  return made
}

/** Its small picture, read once it's in sight; till then, or with none, its kind's */
export function Picture({ files, n, name }: { files: DriveFiles; n: Node; name: string }) {
  const at = useRef<HTMLSpanElement>(null)
  const [src, setSrc] = useState<string | null>(null), [drawn, setDrawn] = useState(false)
  useEffect(() => {
    setSrc(null); setDrawn(false)
    if (!n.thumb || n.locked) return
    let on = true
    const seen = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return
      seen.disconnect()
      void thumbOf(files, n).then((s) => { if (on) setSrc(s) })
    }, { rootMargin: '200px' })
    seen.observe(at.current!)
    return () => { on = false; seen.disconnect() }
  }, [files, n.id, n.object, n.thumb, n.locked])
  return (
    <span ref={at} className="relative grid aspect-[4/3] w-full place-items-center">
      <KindIcon n={n} name={name} className={cn('size-12 stroke-[1.25] transition-opacity duration-200', drawn && 'opacity-0')} />
      {src && <img src={src} alt="" draggable={false} onLoad={() => setDrawn(true)} onError={() => setSrc(null)} data-drive-thumb
        className={cn('absolute inset-0 m-auto max-h-full max-w-full rounded-md border object-contain shadow-xs transition-opacity duration-200', drawn ? 'opacity-100' : 'opacity-0')} />}
    </span>
  )
}

export const bytes = (n: number) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1000 && i < 4) { n /= 1024; i++ } return `${i && n < 10 ? n.toFixed(1) : Math.round(n)} ${u[i]}` }
/** A file's size, or a folder's where the server says it (an app that only looks through My files isn't told) */
export const sized = (n: Pick<Node, 'kind' | 'size'>) => (n.kind === 'file' || n.size !== undefined ? bytes(n.size ?? 0) : '')
const formats = new Map<string, Intl.DateTimeFormat>()
const format = (lang: Lang, how: 'time' | 'date') => { const k = `${lang} ${how}`; if (!formats.has(k)) formats.set(k, new Intl.DateTimeFormat(lang, how === 'time' ? { timeStyle: 'short' } : { dateStyle: 'medium' })); return formats.get(k)! }
export const day = (s: number, lang: Lang) => { const d = new Date(s * 1000); return format(lang, d.toDateString() === new Date().toDateString() ? 'time' : 'date').format(d) }
