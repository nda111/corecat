// The server's storage, for an app's pages (corecat 1.6.0; the server: server/corecat/routes/files.py, the design: .claude/tasks/63).
//
//   const files = createFiles('bibcat')
//   const node = await files.upload(file, { parent, onProgress })    cut, hashed, only the blocks the server lacks sent; resumable
//   location.href = await files.url(node.id, { download: true })     a download straight from the server, not through the hub
//   await files.list(folder); files.mkdir(...); files.rename/move/copy/remove/restore(...); files.versions(...)
//   await files.grant(node.id, 'pdfcat')                             "open in pdfcat": handed, not copied
//   await files.link(folder.id, { password, expires })               anyone with it may read it
//
// What an app reaches: its own space and what it made (wherever the person moved it), what's handed to it, and what others shared
// with the account through it. The files app (App(drive=True) on the server) reaches all of the account's.
//
// Uploads go in blocks (chunk.ts): each request small, through the hub, at most a few at once. Cut by content, so an upload begun
// again (a reload, another tab) sends only what the server doesn't have yet. Locked files: the app's `seal` locks each block before
// it's hashed and sent; it must give the same bytes for the same block (its nonce from the block itself), or a resumed upload sends
// all again.
import { hub, type Progress } from '../app'
import { cut, type Block } from './chunk'
import { blockLocker, openBlocks } from './lock'
import { sealText, type VaultKey } from '../vault/seal'

export { cut, MAX, MIN, AVG, type Block, type Cut } from './chunk'
export { blockLocker, openBlocks, LockedError } from './lock'

export type Node = {
  id: string; kind: 'folder' | 'file'; name: string; name_locked: boolean; parent: string | null; space: string
  made: number; changed: number; trashed: number | null; owner: number
  size?: number; type?: string; locked?: boolean; sha256?: string | null; object?: string; versions?: number
  role?: 'viewer' | 'editor'; from?: string
  /** (in lists, `get` and `starred`: what this account may know of it) starred by it; a link to it that hasn't ended; shared with someone */
  starred?: boolean; linked?: boolean; shared?: boolean
  /** it has a small picture (an image, a PDF's first page): files.url(id, { thumb: true }) */
  thumb?: boolean
}
export type Listing = { folder: Node; nodes: Node[]; total: number }
export type Usage = { used: number; quota: number; spaces: Record<string, number>; trashed: number }
export type Change = { seq: number; at: number; kind: string; node: string }

export class FilesError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

type Call = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: unknown }>
type UploadOptions = {
  /** the folder it goes in (default: the app's own space; the files app's: My files) */
  parent?: string
  /** its name (default: the file's own, if it's a File) */
  name?: string
  /** a new version of this file, made from the version `base` (a newer one there meanwhile: a FilesError 409) */
  replace?: string
  base?: string
  type?: string
  /** a name taken: 'rename' (default: "name (2).pdf") or 'fail' */
  conflict?: 'rename' | 'fail'
  /** locked in the browser with the account's vault: its key, and the app's words for what it is (`about`, as pdfcat's 'file:<id>':
   *  bound in, the same to open it). The name is locked too unless `sealedName` says otherwise */
  lock?: { key: VaultKey; about: string }
  /** (or a sealer of the app's own: each block sealed before it's sent, the same bytes for the same block) */
  seal?: (block: Uint8Array) => Promise<Uint8Array>
  sealedName?: string
  /** how far: reading and hashing ('hash'), then sending ('send'), in bytes */
  onProgress?: (stage: 'hash' | 'send', done: number, all: number) => void
  signal?: AbortSignal
  /** blocks sent at once (default 3) */
  at?: number
}

export function createFiles(app: string, call: Call = (m, p, b) => hub.api(m, p, b)) {
  const base = `/api/${app}/store`
  async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await call(method, base + path, body)
    if (r.status >= 400) {
      const d = (r.body as { detail?: unknown } | null)?.detail
      throw new FilesError(r.status, typeof d === 'string' ? d : `${method} ${path}: ${r.status}`)
    }
    return r.body as T
  }
  const q = (o: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') p.set(k, String(v))
    const s = p.toString()
    return s ? `?${s}` : ''
  }

  /** Sealed blocks: cut by the plain bytes, each sealed, hashed and sized as sealed */
  async function sealed(file: Blob, blocks: Block[], seal: NonNullable<UploadOptions['seal']>): Promise<{ hash: string; size: number; start: number; plain: number }[]> {
    const out = []
    for (const b of blocks) {
      const s = await seal(new Uint8Array(await file.slice(b.start, b.start + b.size).arrayBuffer()))
      const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', s as unknown as ArrayBuffer)), (x) => x.toString(16).padStart(2, '0')).join('')
      out.push({ hash: h, size: s.length, start: b.start, plain: b.size })
    }
    return out
  }

  async function upload(file: Blob, o: UploadOptions = {}): Promise<Node> {
    const plainName = o.name ?? (file instanceof File ? file.name : '')
    const c = await cut(file, { onProgress: (d, a) => o.onProgress?.('hash', d, a) })
    if (o.lock) {
      o = { ...o, seal: await blockLocker(o.lock.key, o.lock.about, c.sha256), sealedName: o.sealedName ?? await sealName(o.lock.key, plainName, o.lock.about) }
    }
    const name = o.sealedName ?? plainName
    const parts = o.seal ? await sealed(file, c.blocks, o.seal) : c.blocks.map((b) => ({ ...b, plain: b.size }))
    const size = parts.reduce((s, b) => s + b.size, 0)
    const begun = await ask<{ upload: string; missing: string[] }>('POST', '/uploads', {
      parent: o.parent, replace: o.replace, base: o.base, name, size, type: o.type ?? file.type ?? '', locked: !!o.seal,
      sha256: o.seal ? undefined : c.sha256, blocks: parts.map((b) => [b.hash, b.size]), name_locked: o.sealedName !== undefined,
      conflict: o.conflict ?? 'rename',
    })
    const missing = new Set(begun.missing)
    const todo = parts.filter((b, i, all) => missing.has(b.hash) && all.findIndex((x) => x.hash === b.hash) === i)
    const all = todo.reduce((s, b) => s + b.size, 0)
    let sent = 0
    o.onProgress?.('send', 0, all)
    const queue = [...todo]
    const send = async () => {
      for (let b = queue.shift(); b; b = queue.shift()) {
        if (o.signal?.aborted) throw new FilesError(0, 'called off')
        const plain = new Uint8Array(await file.slice(b.start, b.start + b.plain).arrayBuffer())
        const body = o.seal ? await o.seal(plain) : plain
        let r: { status: number; body: unknown } | null = null
        for (let tries = 0; tries < 4; tries++) {
          try {
            r = await hub.upload(`${base}/uploads/${begun.upload}/blocks/${b.hash}`, body, { type: 'application/octet-stream' })
            if (r.status < 500) break
          } catch (e) { if (tries === 3) throw e }
          await new Promise((done) => setTimeout(done, 1000 * 2 ** tries))
        }
        if (!r || r.status >= 400) throw new FilesError(r?.status ?? 0, String((r?.body as { detail?: string } | null)?.detail ?? 'a block was not taken'))
        sent += b.size
        o.onProgress?.('send', sent, all)
      }
    }
    await Promise.all(Array.from({ length: Math.max(1, o.at ?? 3) }, send))
    return ask<Node>('POST', `/uploads/${begun.upload}/done`, {})
  }

  /** A short-lived address of the file's own on the server, for the browser itself (a download, a player, a PDF viewer reading its
   *  pages): it doesn't go through the hub, and needs no sign-in. Valid 10 minutes, for that content only */
  async function url(node: string, o: { version?: string; download?: boolean; preview?: boolean; thumb?: boolean } = {}): Promise<string> {
    // (`thumb`: its small picture (a WebP, 512 px; Node.thumb says whether it has one); `preview`: a look, not a use (not in Recent))
    const r = await ask<{ path: string }>('POST', `/${node}/url`, { version: o.version, preview: o.preview || undefined, thumb: o.thumb || undefined })
    const server = hub.state.server?.replace(/\/$/, '') ?? ''
    return `${server}${r.path}${o.download ? '?download=1' : ''}`
  }

  /** A locked file, opened in the browser (the vault's key, and the `about` it was locked with): its plain bytes, as a Blob, read
   *  straight from the server and opened block by block as they come. LockedError: another key or `about`, or not a locked file */
  async function openLocked(node: string, key: VaultKey, about: string, o: { version?: string; onProgress?: (done: number, all: number) => void } = {}): Promise<Blob> {
    const at = await url(node, { version: o.version })
    // (fetched by this page itself, which an app's CSP must let reach https: (servers are anyone's): so only ever the server this browser
    // is connected to, at its signed address; nothing of the page's sent with it (no cookie, no referrer), nothing kept, no redirect
    // followed elsewhere)
    const server = hub.state.server ? new URL(hub.state.server).origin : null
    if (!server || new URL(at).origin !== server || !new URL(at).pathname.startsWith('/api/core/files/blob/')) throw new FilesError(0, 'not the server connected')
    const r = await fetch(at, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error', mode: 'cors' })
    if (!r.ok || !r.body) throw new FilesError(r.status, 'not read')
    const all = +(r.headers.get('content-length') ?? 0)
    return openBlocks(key, about, r.body, (d) => o.onProgress?.(d, all))
  }

  return {
    app,
    upload,
    url,
    openLocked,
    /** A small file's bytes through the hub (for a big one, `url`) */
    read: async (node: string, o: { version?: string; onProgress?: Progress } = {}) => {
      const r = await hub.download(`${base}/${node}/content${q({ version: o.version })}`, { onProgress: o.onProgress })
      if (r.status >= 400 || !(r.body instanceof Blob)) throw new FilesError(r.status, 'not read')
      return r.body
    },
    list: (folder?: string, o: { offset?: number; limit?: number } = {}) => ask<Listing>('GET', q({ folder, offset: o.offset, limit: o.limit })),
    get: (node: string) => ask<Node & Partial<Listing>>('GET', `/${node}`),
    /** The spaces this app reaches (the files app: My files and each app's; another app: its own), each its root and its bytes */
    spaces: () => ask<{ spaces: { space: string; root: Node; bytes: number }[] }>('GET', '/spaces').then((r) => r.spaces),
    usage: () => ask<Usage>('GET', '/usage'),
    changes: (after: number) => ask<{ changes: Change[]; head: number; more: boolean }>('GET', `/changes${q({ after })}`),
    trash: () => ask<{ nodes: Node[] }>('GET', '/trash').then((r) => r.nodes),
    shared: () => ask<{ nodes: Node[] }>('GET', '/shared').then((r) => r.nodes),
    /** What the account used lately (opened or read by any app, made, changed, renamed, moved), the latest first */
    recent: (limit = 50) => ask<{ nodes: Node[] }>('GET', `/recent?limit=${limit}`).then((r) => r.nodes),
    /** The account's starred nodes it still reaches, the latest starred first */
    starred: () => ask<{ nodes: Node[] }>('GET', '/starred').then((r) => r.nodes),
    /** Starred by this account, or not (any node it reaches); the node as a list shows it */
    star: (node: string, on = true) => ask<Node>(on ? 'PUT' : 'DELETE', `/${node}/star`),
    mkdir: (name: string, o: { parent?: string; conflict?: 'rename' | 'fail'; sealed?: boolean } = {}) =>
      ask<Node>('POST', '/folders', { parent: o.parent, name, conflict: o.conflict ?? 'fail', name_locked: !!o.sealed }),
    rename: (node: string, name: string, sealed = false) => ask<Node>('PATCH', `/${node}`, { name, name_locked: sealed }),
    move: (node: string, parent: string, conflict: 'rename' | 'fail' = 'fail') => ask<Node>('PATCH', `/${node}`, { parent, conflict }),
    copy: (node: string, to?: string) => ask<Node>('POST', `/${node}/copy`, { to }),
    /** To the trash (restorable for the server's days) */
    remove: (node: string) => ask<Node>('DELETE', `/${node}`),
    restore: (node: string) => ask<Node>('POST', `/${node}/restore`),
    /** Out of the trash, for good */
    purge: (node: string) => ask<{ ok: true }>('DELETE', `/${node}/forever`),
    versions: (node: string) => ask<{ versions: { object: string; at: number; size: number }[] }>('GET', `/${node}/versions`).then((r) => r.versions),
    restoreVersion: (node: string, object: string) => ask<Node>('POST', `/${node}/versions/${object}/restore`),
    /** Handed to another app (read, or write), and taken back */
    grant: (node: string, to: string, mode: 'read' | 'write' = 'read') => ask<{ ok: true }>('PUT', `/${node}/grants/${to}`, { mode }),
    ungrant: (node: string, to: string) => ask<{ ok: true }>('DELETE', `/${node}/grants/${to}`),
    shares: (node: string) => ask<{ shares: Shared[] }>('GET', `/${node}/shares`).then((r) => r.shares),
    share: (node: string, username: string, role: 'viewer' | 'editor' = 'viewer') => ask('PUT', `/${node}/shares/${encodeURIComponent(username)}`, { role }),
    unshare: (node: string, username: string) => ask('DELETE', `/${node}/shares/${encodeURIComponent(username)}`),
    links: (node: string) => ask<{ links: { id: string; expires: number | null; password: boolean; at: number; opened: number }[] }>('GET', `/${node}/links`).then((r) => r.links),
    /** A link anyone may open (read only): its token is said once, here */
    link: (node: string, o: { expires?: number; password?: string } = {}) => ask<{ id: string; token: string; expires: number | null; password: boolean }>('POST', `/${node}/links`, o),
    unlink: (link: string) => ask<{ ok: true }>('DELETE', `/links/${link}`),
  }
}
export type Files = ReturnType<typeof createFiles>

/** A name locked with the vault, as a node keeps it (name_locked: the server never reads it): 'v1.' and the sealed text */
export async function sealName(key: VaultKey, name: string, about: string): Promise<string> {
  const s = await sealText(key, name, `name|${about}`)
  return `v1.${s.iv}.${s.data}`
}
/** A locked name opened (VaultError: another key or `about`) */
export async function openName(key: VaultKey, sealed: string, about: string): Promise<string> {
  const [v, iv, data] = sealed.split('.')
  if (v !== 'v1' || !iv || !data) throw new Error('not a locked name')
  const { openText } = await import('../vault/seal')
  return openText(key, { iv, data }, `name|${about}`)
}

/** Someone a node is shared with */
export type Shared = { user: number; username: string; name: string; role: 'viewer' | 'editor'; app: string | null; at: number; color: string; avatar: string | null }
/** Who a node is shared with, as @corecat/ui/share's NodeShareDialog asks it (its `backend`): `<NodeShareDialog backend={nodeShares(files, id)} />` */
export function nodeShares(files: Files, node: string, call: Call = (m, p, b) => hub.api(m, p, b)) {
  const people = (list: Shared[]) => list.map((s) => ({ id: s.user, username: s.username, name: s.name, avatar: s.avatar, color: s.color, twofa: false, role: s.role }))
  const now = () => files.shares(node).then(people)
  return {
    list: now,
    add: (username: string, role: 'viewer' | 'editor') => files.share(node, username, role).then(now),
    setRole: (username: string, role: 'viewer' | 'editor') => files.share(node, username, role).then(now),
    remove: (username: string) => files.unshare(node, username).then(now),
    search: async (q: string) => {
      const r = await call('GET', `/api/core/users/search?${new URLSearchParams({ q })}`)
      return r.status < 300 ? (r.body as { users: { id: number; username: string; name: string; avatar: string | null; color: string; twofa: boolean }[] }).users : []
    },
  }
}
