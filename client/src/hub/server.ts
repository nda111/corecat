// Asking the server from the hub, and telling apart why it failed: the browser not letting this page reach a private address until
// the user allows it (Chrome's local network access: asked once per app, the top page's origin; fetch and WebSocket alike, see hubcat's
// 01_hub_prototype_result.md), or no answer at all.
import type { Reason } from '../wire'

/** fetch, as it is (kept apart so tests can stand in for it) */
export const serverFetch = (url: string, init?: RequestInit) => fetch(url, init)

/** A private address: LAN, the tailnet (100.64.0.0/10, *.ts.net), this computer (*.local, localhost) */
export function isPrivate(url: string): boolean {
  let h: string
  try { h = new URL(url).hostname } catch { return false }
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.ts.net') || h.endsWith('.internal') || h.endsWith('.lan')) return true
  const m = h.match(/^(\d+)\.(\d+)\.\d+\.\d+$/)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
  }
  return h.startsWith('[') && /^\[(fc|fd|fe80|::1)/i.test(h)
}

/**
 * Why a request to `url` got no answer: `local-network` if it's a private address and the browser hasn't been allowed to reach those
 * (the permission's state, where the browser says it; else a guess from the address alone), `unreachable` otherwise.
 */
export async function whyFailed(url: string): Promise<Reason> {
  if (!isPrivate(url)) return 'unreachable'
  try {
    const p = await navigator.permissions.query({ name: 'local-network-access' as PermissionName })
    return p.state === 'granted' ? 'unreachable' : 'local-network'
  } catch {
    return 'unreachable' // (a browser that doesn't ask: it wasn't that)
  }
}
