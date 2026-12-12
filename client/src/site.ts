// Where the hub and the apps are, for this page. At *.ghyeok.com: hubcat.ghyeok.com and <app>.ghyeok.com. At a server's own site (its
// own domain: see corecat-server's site.py), what it says at /_corecat/site.json, read as the page runs (not built in). Elsewhere: no
// hub ("web only"), the apps at *.ghyeok.com.
//
//   await hubOrigin()           the hub this page puts in, or null
//   await appOrigin('bibcat')   where another app opens, from here
//   await site()                { hub, apps, server } at a server's own site, else null
import { APPS, HUB, type AppName } from './apps'

export type SiteInfo = { hub: string; apps: Partial<Record<AppName, string>>; server: string | null }

export const SITE_JSON = '/_corecat/site.json'

/** Is this page (or `host`) at *.ghyeok.com? */
export const atGhyeok = (host = globalThis.location?.hostname ?? '') => host === 'ghyeok.com' || host.endsWith('.ghyeok.com')

const isOrigin = (x: unknown): x is string => {
  if (typeof x !== 'string') return false
  try { const u = new URL(x); return /^https?:$/.test(u.protocol) && u.origin === x } catch { return false }
}

/** site.json as it should be, or null: the hub an origin, each app known and an origin, the server an origin or null */
export function readSite(x: unknown): SiteInfo | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  if (!isOrigin(o.hub)) return null
  const apps: Partial<Record<AppName, string>> = {}
  for (const [name, at] of Object.entries((o.apps && typeof o.apps === 'object' ? o.apps : {}) as Record<string, unknown>))
    if (name in APPS && isOrigin(at)) apps[name as AppName] = at
  return { hub: o.hub, apps, server: isOrigin(o.server) ? o.server : null }
}

let asked: Promise<SiteInfo | null> | null = null

/** The server's own site this page is at: what it says of itself; null at *.ghyeok.com, or where there's none (asked once) */
export function site(): Promise<SiteInfo | null> {
  if (asked) return asked
  if (!globalThis.location || atGhyeok() || !/^https?:$/.test(location.protocol)) return (asked = Promise.resolve(null))
  asked = fetch(SITE_JSON, { cache: 'no-cache', credentials: 'omit' })
    .then((r) => (r.ok ? r.json() : null))
    .then(readSite, () => null)
  return asked
}

/** The hub for this page: hubcat.ghyeok.com at *.ghyeok.com; its site's own at a server's site; else none (null: "web only") */
export async function hubOrigin(): Promise<string | null> {
  if (atGhyeok()) return HUB
  return (await site())?.hub ?? null
}

/** Where another app opens, from this page: its site's address for it at a server's site (if it's there), else <app>.ghyeok.com */
export async function appOrigin(app: AppName): Promise<string> {
  return (await site())?.apps[app] ?? APPS[app].origin
}
