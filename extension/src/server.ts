// An app's extension connecting the user's server itself. Its pages (chrome-extension://) aren't the hub's site, so they can't share the
// hub's connection (01_plan.md 3.5): the extension goes through the same sign-in (PKCE), in a window of the browser's
// (chrome.identity.launchWebAuthFlow), back to https://<its id>.chromiumapp.org/, and gets a token of its own, for its own app only (the
// server knows the apps' extensions: corecat's routes/connect.py). It keeps it in storage.local, and asks the server itself (the server's
// host allowed for it, that one only, as it's connected).
//
//   await connectServer('gh-desk.tailc37c06.ts.net:10010', 'pdfcat')   from a click (the host permission is asked then)
//   const r = await serverApi('GET', '/api/pdfcat/...')                 { status, body }
//   await serverUpload('/api/bibcat/files/<sha256>', blob, { onProgress })   a file, as it is; serverDownload(path, { onProgress }): a Blob
//   onServerChange((c) => ...)  ·  serverConnection()  ·  await disconnectServer()
export type ServerConnection = { server: string; token: string; app: string; user: { id: number; username: string; name: string } | null; apps: Record<string, string[]> }

const KEY = 'corecat:server'
export class ServerError extends Error { constructor(public reason: 'address' | 'permission' | 'cancelled' | 'denied' | 'server' | 'not-connected', message: string) { super(message) } }

const b64url = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)))

/** An address as typed, as the server's origin (https, or http on this computer) */
export function serverOrigin(typed: string): string {
  const a = typed.trim()
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(a) ? a : `https://${a}`) } catch { throw new ServerError('address', 'not an address') }
  if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new ServerError('address', 'https only')
  return u.origin
}

export async function serverConnection(): Promise<ServerConnection | null> {
  return ((await chrome.storage.local.get(KEY))[KEY] as ServerConnection | undefined) ?? null
}

/** Told as the connection changes (here, or in another of the extension's pages) */
export function onServerChange(fn: (c: ServerConnection | null) => void) {
  const heard = (changes: Record<string, chrome.storage.StorageChange>, area: string) => { if (area === 'local' && KEY in changes) fn((changes[KEY]!.newValue as ServerConnection | undefined) ?? null) }
  chrome.storage.onChanged.addListener(heard)
  return () => chrome.storage.onChanged.removeListener(heard)
}

/**
 * Connect a server, for `app` (this extension's). From a click: the server's host is asked for then (the browser asks the user, once).
 * The sign-in, in a window of the browser's: the server's own (signed in already: only "Connect <app>'s extension?").
 */
export async function connectServer(typed: string, app: string): Promise<ServerConnection> {
  const server = serverOrigin(typed)
  const host = `${server}/*`
  if (!(await chrome.permissions.contains({ origins: [host] })) && !(await chrome.permissions.request({ origins: [host] }))) throw new ServerError('permission', 'not allowed to reach the server')
  const verifier = random(48), state = random(16)
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const back = chrome.identity.getRedirectURL('connected')
  const url = `${server}/login?${new URLSearchParams({ return: back, state, challenge, apps: app })}`
  let landed: string | undefined
  try { landed = await chrome.identity.launchWebAuthFlow({ url, interactive: true }) } catch (e) { throw new ServerError('cancelled', e instanceof Error ? e.message : String(e)) }
  const q = new URL(landed ?? back).searchParams
  if (q.get('error') === 'access_denied') throw new ServerError('denied', 'turned down on the server')
  if (q.get('state') !== state || !q.get('code')) throw new ServerError('server', 'not the connection this started')
  const r = await fetch(`${server}/api/core/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: q.get('code'), verifier }) })
  const got = await r.json().catch(() => ({})) as { token?: string; user?: { id: number; username: string; name?: string }; server?: { apps?: Record<string, string[]> }; detail?: string }
  if (!r.ok || !got.token) throw new ServerError('server', got.detail || `the server said ${r.status}`)
  const c: ServerConnection = { server, token: got.token, app, user: got.user ? { id: got.user.id, username: got.user.username, name: got.user.name ?? '' } : null, apps: got.server?.apps ?? {} }
  await chrome.storage.local.set({ [KEY]: c })
  return c
}

/** Its app's API on the server (/api/<app>/..., and GET /api/core/me), with its token. Gone on the server (401): not connected any more. */
export async function serverApi(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const c = await serverConnection()
  if (!c) throw new ServerError('not-connected', 'not connected')
  const r = await fetch(c.server + path, {
    method, headers: { Authorization: `Bearer ${c.token}`, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (r.status === 401) { await chrome.storage.local.remove(KEY); throw new ServerError('not-connected', 'the connection ended') }
  return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() }
}

export type Progress = (loaded: number, total: number) => void

/**
 * A file to the server (its app's /api/<app>/...), as it is (not JSON), and how far it's got as it goes. From the extension's pages
 * (XMLHttpRequest, which tells); from its service worker, which has none, by fetch: told once, at its end.
 */
export async function serverUpload(path: string, data: Blob | ArrayBuffer | ArrayBufferView, { method = 'PUT', type = data instanceof Blob && data.type ? data.type : 'application/octet-stream', onProgress }: { method?: string; type?: string; onProgress?: Progress } = {}): Promise<{ status: number; body: unknown }> {
  const c = await serverConnection()
  if (!c) throw new ServerError('not-connected', 'not connected')
  const size = data instanceof Blob ? data.size : data.byteLength
  const r = await send(c, method, path, { body: data, type, onProgress, up: true })
  if (r.ok) onProgress?.(size, size)
  return { status: r.status, body: await r.read('json') }
}

/** A file from the server, as a Blob (`body` is the server's answer instead if it's not ok), and how far it's got as it comes */
export async function serverDownload(path: string, { onProgress }: { onProgress?: Progress } = {}): Promise<{ status: number; body: Blob | unknown }> {
  const c = await serverConnection()
  if (!c) throw new ServerError('not-connected', 'not connected')
  const r = await send(c, 'GET', path, { onProgress })
  if (!r.ok) return { status: r.status, body: await r.read('json') }
  const blob = await r.read('blob') as Blob
  onProgress?.(blob.size, blob.size)
  return { status: r.status, body: blob }
}

type Sent = { ok: boolean; status: number; read(as: 'json' | 'blob'): Promise<unknown> }
/** The request, by XMLHttpRequest where there is one (progress), else fetch; 401: not connected any more */
async function send(c: ServerConnection, method: string, path: string, o: { body?: Blob | ArrayBuffer | ArrayBufferView; type?: string; onProgress?: Progress; up?: boolean }): Promise<Sent> {
  let out: Sent
  if (typeof XMLHttpRequest !== 'undefined') {
    out = await new Promise<Sent>((done, fail) => {
      const x = new XMLHttpRequest()
      x.open(method, c.server + path)
      x.responseType = 'blob'
      x.setRequestHeader('Authorization', `Bearer ${c.token}`)
      if (o.body !== undefined) x.setRequestHeader('Content-Type', o.type ?? 'application/octet-stream')
      let last = 0
      const told = (e: ProgressEvent) => { if (o.onProgress && e.lengthComputable && (Date.now() - last >= 100 || e.loaded === e.total)) { last = Date.now(); o.onProgress(e.loaded, e.total) } }
      if (o.up) x.upload.onprogress = told; else x.onprogress = told
      x.onerror = () => fail(new ServerError('server', 'the server could not be reached'))
      x.onload = () => {
        const got = x.response as Blob
        done({ ok: x.status >= 200 && x.status < 300, status: x.status, read: async (as) => as === 'blob' ? got : (await got.text().then((t) => { try { return JSON.parse(t) } catch { return t } })) })
      }
      x.send((o.body ?? null) as XMLHttpRequestBodyInit | null)
    })
  } else {
    const r = await fetch(c.server + path, { method, headers: { Authorization: `Bearer ${c.token}`, ...(o.body !== undefined && { 'Content-Type': o.type ?? 'application/octet-stream' }) }, body: o.body as BodyInit | undefined })
    out = { ok: r.ok, status: r.status, read: async (as) => as === 'blob' ? r.blob() : r.headers.get('content-type')?.includes('json') ? r.json() : r.text() }
  }
  if (out.status === 401) { await chrome.storage.local.remove(KEY); throw new ServerError('not-connected', 'the connection ended') }
  return out
}

/** Let go of it: the token ended on the server (if it can be reached), forgotten here, and the server's host handed back */
export async function disconnectServer() {
  const c = await serverConnection()
  await chrome.storage.local.remove(KEY)
  if (!c) return
  await fetch(`${c.server}/api/core/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${c.token}` } }).catch(() => {})
  await chrome.permissions.remove({ origins: [`${c.server}/*`] }).catch(() => {})
}
