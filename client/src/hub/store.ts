// The hub's own storage (hubcat.ghyeok.com's, shared by its iframes in every app's page: they're the same site, so the browser doesn't
// part them, see hubcat's 01_hub_prototype_result.md): the server's address, the token, who it is. Nothing of these goes to an app's
// page but what HubState says.
import type { HubState } from '../wire'

const K = { server: 'corecat.hub.server', token: 'corecat.hub.token', user: 'corecat.hub.user', apps: 'corecat.hub.apps', pending: 'corecat.hub.pending' }

export type Connection = { server: string; token: string; user: HubState['user']; apps: HubState['apps'] }
/** A connection being made: what the server's login page sends back to /connected is checked against this */
export type Pending = { server: string; state: string; verifier: string; back: string; at: number }

const get = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const put = (k: string, v: string | null) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* storage unavailable: not kept */ } }
const json = <T>(k: string): T | null => { try { return JSON.parse(get(k) ?? 'null') as T | null } catch { return null } }

export function connection(): Connection | null {
  const server = get(K.server), token = get(K.token)
  return server && token ? { server, token, user: json(K.user), apps: json(K.apps) ?? {} } : null
}

export function keep(c: Connection | null) {
  put(K.server, c?.server ?? null)
  put(K.token, c?.token ?? null)
  put(K.user, c ? JSON.stringify(c.user) : null)
  put(K.apps, c ? JSON.stringify(c.apps) : null)
}

export function pending(): Pending | null { return json<Pending>(K.pending) }
export function keepPending(p: Pending | null) { put(K.pending, p ? JSON.stringify(p) : null) }

/** Told when the connection changes in another tab or iframe of the hub (storage's own event, in each but the one that changed it) */
export function onChanged(fn: () => void) {
  addEventListener('storage', (e) => { if (e.key === K.token || e.key === K.server || e.key === null) fn() })
}
