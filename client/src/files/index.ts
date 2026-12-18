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
import { blockLocker, LockedError, openBlocks } from './lock'
import { b64, isSealedFile, openFile, openText, sealText, unb64, type VaultKey } from '../vault/seal'

export { cut, MAX, MIN, AVG, type Block, type Cut } from './chunk'
export { blockLocker, openBlocks, LockedError } from './lock'

export type Node = {
  id: string; kind: 'folder' | 'file'; name: string; name_locked: boolean; parent: string | null; space: string
  made: number; changed: number; trashed: number | null; owner: number
  /** (in the trash) when it's gone for good, in seconds, by the server's setting as it is now: its folder's time, if that goes first.
   *  Past: at the next tidying, within the hour. Not there: not in the trash, or an older server */
  goes?: number
  /** AppData, or an app's folder in it: not renamed nor deleted in corecat's window */
  fixed?: boolean
  size?: number; type?: string; locked?: boolean; sha256?: string | null; object?: string; versions?: number
  role?: 'viewer' | 'editor'; from?: string
  /** (in lists, `get` and `starred`: what this account may know of it) starred by it; a link to it that hasn't ended; shared with someone */
  starred?: boolean; linked?: boolean; shared?: boolean
  /** it has a small picture (an image, a PDF's first page): files.url(id, { thumb: true }) */
  thumb?: boolean
  /** the browser shows it itself, opened at its address (a picture, a video, a PDF, a text); else that's a download */
  opens?: boolean
  /** (`get`, `find`) the folders it's in now, from My files down (shared with the account: from what's shared down, itself not): what an app shows as where it is, never a path it kept */
  path?: { id: string; name: string; name_locked: boolean }[]
  /** (`get`) it, or a folder it's in, is in the trash: an app that uses it says so, and offers `restore` */
  in_trash?: boolean
  /** (the files app) which apps use it, and where in them */
  uses?: { app: string; ref: string; label: string }[]
  /** its content's other places in the account, as far as this app reaches */
  also?: { node: string; space: string }[]
  /** a locked file: what it was locked as (openLocked takes it from here) */
  about?: string
  /** (`upload` with `join`) the file that was there already, not a new one */
  joined?: boolean
}
/** Where this app uses a file (`ref`: its own place for it), and how the file is now: 'trash', it may be restored; 'gone', deleted for
 *  good: let go of it in the app, then `unuse` */
export type Use = { node: string; ref: string; label: string; state: 'ok' | 'trash' | 'gone'; file?: Node }
/** Who uses a file, or the files in a folder (the first 50; `total` of them all, in `files` files) */
export type UsedBy = { total: number; files: number; uses: { node: string; name: string; name_locked: boolean; app: string; ref: string; label: string }[] }
/** What files are locked as from now on, in every app, so one vault opens them all (what one was locked as is kept with it) */
export const DRIVE = 'drive'
const ABOUTS = [DRIVE, 'dbcat'] // (dbcat's, before there was one for all)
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
  /** a file of the same content in My files already (the account's own, open, not in the trash): that one is the answer, `joined`, and
   *  no second one made. The app may read it from then on, as if the person had picked it; its name and folder stay its own. Not for a
   *  new version (`replace`) nor a locked upload. A server before 1.8.0 makes a new file all the same */
  join?: boolean
  /** locked in the browser with the account's vault: its key, and the app's words for what it is (`about`, as pdfcat's 'file:<id>':
   *  bound in, the same to open it). The name is locked too unless `sealedName` says otherwise */
  lock?: { key: VaultKey; about?: string }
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
      const about = o.lock.about ?? DRIVE
      o = { ...o, seal: await blockLocker(o.lock.key, about, c.sha256), sealedName: o.sealedName ?? await sealName(o.lock.key, plainName, about) }
    }
    const name = o.sealedName ?? plainName
    const parts = o.seal ? await sealed(file, c.blocks, o.seal) : c.blocks.map((b) => ({ ...b, plain: b.size }))
    const size = parts.reduce((s, b) => s + b.size, 0)
    const begun = await ask<{ upload: string; missing: string[] }>('POST', '/uploads', {
      parent: o.parent, replace: o.replace, base: o.base, name, size, type: o.type ?? file.type ?? '', locked: !!o.seal,
      sha256: o.seal ? undefined : c.sha256, blocks: parts.map((b) => [b.hash, b.size]), name_locked: o.sealedName !== undefined,
      conflict: o.conflict ?? 'rename', about: o.lock ? o.lock.about ?? DRIVE : undefined,
      join: (o.join && !o.seal && !o.replace) || undefined,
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
  async function openLocked(node: string, key: VaultKey, about?: string, o: { version?: string; onProgress?: (done: number, all: number) => void } = {}): Promise<Blob> {
    // (what it was locked as: said, kept with it, or one of those there have been)
    const abouts = about ? [about] : [...new Set([(await ask<Node>('GET', `/${node}`)).about, ...ABOUTS].filter((x) => x !== undefined))]
    const at = await url(node, { version: o.version })
    // (fetched by this page itself, which an app's CSP must let reach https: (servers are anyone's): so only ever the server this browser
    // is connected to, at its signed address; nothing of the page's sent with it (no cookie, no referrer), nothing kept, no redirect
    // followed elsewhere)
    const server = hub.state.server ? new URL(hub.state.server).origin : null
    if (!server || new URL(at).origin !== server || !new URL(at).pathname.startsWith('/api/core/files/blob/')) throw new FilesError(0, 'not the server connected')
    for (const [i, as] of abouts.entries()) {
      const r = await fetch(at, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error', mode: 'cors' })
      if (!r.ok || !r.body) throw new FilesError(r.status, 'not read')
      const all = +(r.headers.get('content-length') ?? 0)
      try { return await openAny(key, as, r.body, (d) => o.onProgress?.(d, all)) }
      catch (e) { if (i === abouts.length - 1 || !(e instanceof LockedError)) throw e } // (locked as another: the next)
    }
    throw new LockedError('it does not open')
  }

  /** Locked block by block (CCBLK001), or whole, as pdfcat's 2.0 did (CCVAULT1): told by its first bytes */
  async function openAny(key: VaultKey, about: string, stream: ReadableStream<Uint8Array>, onProgress: (done: number) => void): Promise<Blob> {
    const reader = stream.getReader(), head: Uint8Array[] = []
    let n = 0, ended = false
    while (n < 64 && !ended) { const { value, done } = await reader.read(); ended = done; if (value) { head.push(value); n += value.length } }
    const first = new Uint8Array(n)
    let at = 0
    for (const h of head) { first.set(h, at); at += h.length }
    const rest = new ReadableStream<Uint8Array>({
      start(c) { if (n) c.enqueue(first); if (ended) c.close() },
      async pull(c) { if (ended) return; const { value, done } = await reader.read(); if (done) c.close(); else c.enqueue(value) },
      cancel: (why) => reader.cancel(why),
    })
    if (!isSealedFile(first)) return openBlocks(key, about, rest, onProgress)
    const whole = new Uint8Array(await new Response(rest as ReadableStream<Uint8Array<ArrayBuffer>>).arrayBuffer())
    onProgress(whole.length)
    try { return new Blob([await openFile(key, whole, about) as Uint8Array<ArrayBuffer>]) } catch { throw new LockedError('it does not open') }
  }

  return {
    app,
    upload,
    url,
    openLocked,
    /** Its small picture (Node.thumb: whether it has one), through the hub: a Blob, for a page whose CSP lets no other site's pictures in
     *  (url(id, { thumb: true }): its address, for one that does) */
    thumb: async (node: string): Promise<Blob> => {
      const r = await hub.download(`${base}/${node}/thumb`)
      if (r.status >= 400 || !(r.body instanceof Blob)) throw new FilesError(r.status, 'no picture of it')
      return r.body
    },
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
    /** Files and folders whose name has `q` in it, each with its `path`; `type`: only files of it ('application/pdf') */
    find: (text: string, o: { type?: string; limit?: number } = {}) => ask<{ nodes: Node[] }>('GET', `/find${q({ q: text, type: o.type, limit: o.limit })}`).then((r) => r.nodes),
    /** The files app's: files and folders by name in all the account reaches: every space, and what's shared with it (`role`, `from`), each
     *  with its `path` (what's shared: from that down). `more`: there were more than `limit` (100; 500 at most) */
    search: (text: string, o: { type?: string; limit?: number } = {}) => ask<{ nodes: Node[]; more: boolean }>('GET', `/find${q({ q: text, type: o.type, limit: o.limit, everywhere: 1 })}`),
    /** The person picked this file in the app: it may read it from now on ('write': save new versions of it) */
    pick: (node: string, mode: 'read' | 'write' = 'read') => ask<Node>('POST', `/${node}/pick`, { mode }),
    /** The app uses this file at `ref` (its own place for it, a reference's id), `label` what a person calls that: dbcat says so before the
     *  file is trashed. Asked again with the label as it is now */
    use: (node: string, ref: string, label = '') => ask<Node>('PUT', `/${node}/uses`, { ref, label }),
    /** Not used there any more (or, gone for good, let go of in the app). `left`: uses it still has in any app; `trash`: with none left, to
     *  the trash with it (the person said so) */
    unuse: (node: string, ref: string, trash = false) => ask<{ left: number; trashed: boolean }>('DELETE', `/${node}/uses${q({ ref, trash: trash ? 1 : undefined })}`),
    /** Every use this app has, and how its file is now */
    uses: () => ask<{ uses: Use[] }>('GET', '/uses').then((r) => r.uses),
    /** Who uses a file, or the files in a folder (the files app: every app; another: its own) */
    usedBy: (node: string) => ask<UsedBy>('GET', `/${node}/uses`),
    /** By the person's own hand, in corecat's window on My files (@corecat/ui/drive): renamed, or to the trash and back, whoever made it.
     *  For that window alone: an app's code has `rename`, `remove` and `restore`, held to the files it made */
    byHand: {
      rename: (node: string, name: string, sealed = false) => ask<Node>('POST', `/${node}/by-hand`, { do: 'rename', name, name_locked: sealed }),
      trash: (node: string) => ask<Node>('POST', `/${node}/by-hand`, { do: 'trash' }),
      restore: (node: string) => ask<Node>('POST', `/${node}/by-hand`, { do: 'restore' }),
      /** Who uses it, or what's in it: this app's uses as `usedBy`; of the `others`, how many */
      uses: (node: string) => ask<UsedBy & { others: Record<string, number> }>('GET', `/${node}/by-hand`),
    },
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

/** A name locked with the vault, as a node keeps it (name_locked: the server never reads it): 'v2.', what it was locked as (no secret:
 *  any app with the vault opens it), and the sealed text */
export async function sealName(key: VaultKey, name: string, about: string = DRIVE): Promise<string> {
  const s = await sealText(key, name, `name|${about}`)
  return `v2.${b64(new TextEncoder().encode(about))}.${s.iv}.${s.data}`
}
/** A locked name opened (VaultError: another key). `about`: for one locked before it was kept with the name ('v1.'), what it may have
 *  been locked as (the node's `about`) */
export async function openName(key: VaultKey, sealed: string, about?: string): Promise<string> {
  const part = sealed.split('.')
  if (part[0] === 'v2' && part.length === 4) return openText(key, { iv: part[2]!, data: part[3]! }, `name|${new TextDecoder().decode(unb64(part[1]!))}`)
  if (part[0] !== 'v1' || part.length !== 3) throw new Error('not a locked name')
  const tries = [...new Set([about, ...ABOUTS].filter((x) => x !== undefined))]
  for (const [i, as] of tries.entries()) {
    try { return await openText(key, { iv: part[1]!, data: part[2]! }, `name|${as}`) } catch (e) { if (i === tries.length - 1) throw e }
  }
  throw new Error('not a locked name')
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
