// Connecting a server, for the hub's own pages (/connect, /connected, /account): OAuth's authorization code with PKCE, as the server
// has it (corecat's server/corecat/routes/connect.py).
//   /connect:   const url = await startConnect(address, back); location.href = url
//   /connected: const { back } = await finishConnect(location.search); location.replace(back)
//   /account:   await disconnect()
// (An app's page asks the hub's iframe the same, for its own account menu: hub.disconnect(), hub.switchAccount() in ../app.)
import { connection, keep, keepPending, pending, type Connection } from './store'
import { serverFetch } from './server'

const b64url = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)))

/** An address as typed (`gh-desk.tailc37c06.ts.net:10000`, with or without https://) as the server's origin; throws if it's none */
export function serverOrigin(typed: string): string {
  const a = typed.trim()
  const u = new URL(/^https?:\/\//i.test(a) ? a : `https://${a}`)
  if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname) && !u.hostname.endsWith('.localhost')) throw new Error('https only')
  return u.origin
}

/** Is a corecat server there? Its name and version, and the apps it has; null: no (or unreachable). */
export async function look(server: string): Promise<{ name: string; version: string; apps: Record<string, string[]> } | null> {
  const r = await serverFetch(`${server}/api/core/hello`).catch(() => null)
  if (!r || !r.ok) return null
  const got = await r.json().catch(() => null) as { corecat?: boolean; name?: string; version?: string; apps?: Record<string, string[]> } | null
  return got?.corecat ? { name: String(got.name ?? ''), version: String(got.version ?? ''), apps: got.apps ?? {} } : null
}

/**
 * Where to send the browser to connect `server`: its sign-in page, which comes back to `returnTo` (the hub's /connected) with a code.
 * `back`: where /connected goes after (the app the user came from). `apps`: the token's apps (none: all).
 */
export async function startConnect(server: string, returnTo: string, back: string, apps: string[] = []): Promise<string> {
  const verifier = random(48), state = random(16)
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  keepPending({ server, state, verifier, back, at: Date.now() })
  const q = new URLSearchParams({ return: returnTo, state, challenge, ...(apps.length && { apps: apps.join(',') }) })
  return `${server}/login?${q}`
}

export class ConnectError extends Error {
  /** `back`: where the connecting was started from, when it's known to be this browser's (turned down on the server: to go back there) */
  constructor(public reason: 'denied' | 'state' | 'expired' | 'server', message: string, public back?: string) { super(message) }
}

/** Back from the server's sign-in (`search`: /connected's ?code=...&state=...): the code for a token, kept. Where to go next: `back`. */
export async function finishConnect(search: string): Promise<{ back: string; connection: Connection }> {
  const q = new URLSearchParams(search), p = pending()
  keepPending(null)
  // (turned down: back where it was started from, if it was this browser's connecting (its state), so the page can go back there)
  if (q.get('error') === 'access_denied')
    throw new ConnectError('denied', 'turned down on the server', p && p.state === q.get('state') ? p.back : undefined)
  if (!p || p.state !== q.get('state')) throw new ConnectError('state', 'not the connection this browser started')
  if (Date.now() - p.at > 10 * 60_000) throw new ConnectError('expired', 'started too long ago: start again')
  const r = await serverFetch(`${p.server}/api/core/token`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: q.get('code'), verifier: p.verifier }) })
  const got = await r.json().catch(() => ({})) as { token?: string; user?: { id: number; username: string; name?: string }; server?: { apps?: Record<string, string[]> }; detail?: string }
  if (!r.ok || !got.token) throw new ConnectError('server', got.detail || `the server said ${r.status}`)
  const c: Connection = { server: p.server, token: got.token, user: got.user ? { id: got.user.id, username: got.user.username, name: got.user.name ?? '' } : null, apps: got.server?.apps ?? {} }
  const before = connection()
  keep(c)
  // (connected again, another account say: the token before ended on its server, not left behind)
  if (before && before.token !== c.token)
    await serverFetch(`${before.server}/api/core/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${before.token}` } }).catch(() => {})
  return { back: p.back, connection: c }
}

/** Let go of the connection: the token ended on the server (if it can be reached), and forgotten here, for every app at once */
export async function disconnect() {
  const c = connection()
  keep(null)
  if (c) await serverFetch(`${c.server}/api/core/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${c.token}` } }).catch(() => {})
}
