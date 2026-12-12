// The server's own site (its own domain, beside *.ghyeok.com: see corecat-server's site.py): an app's pages there reach its extension
// once the user allows that site, through a connection script the extension puts in that site's pages (./bridge). Asked for from a
// click, one site at a time (an optional host permission: nothing asked as it's installed); taken back the same way.
//
//   // allow.html (web accessible: the app's page opens it, family.allow in @corecat/client), on its button's click:
//   await allowSite(siteAsked()!)
//   // the extension's own page or popup: the sites allowed, and taking one back
//   await allowedSites(); await disallowSite(origin)
//
// Its manifest: SITE_PERMISSIONS and allow.html web accessible (./wxt).

/** Where the sites allowed are kept (chrome.storage.local) */
export const SITES_KEY = 'corecat:sites'
/** The connection script, as WXT builds entrypoints/corecat-bridge.content.ts */
export const BRIDGE = 'content-scripts/corecat-bridge.js'

/** An origin as the browser says it (https://host[:port]), or null */
export function siteOrigin(text: string | null | undefined): string | null {
  try {
    const u = new URL(String(text ?? ''))
    return /^https?:$/.test(u.protocol) && !u.username && u.pathname === '/' && !u.search && !u.hash ? u.origin : null
  } catch { return null }
}

/** The site allow.html was opened for (?site=<origin>), or null */
export const siteAsked = (search = globalThis.location?.search ?? '') => siteOrigin(new URLSearchParams(search).get('site'))

/** The pattern a site's pages match: its host, every port (a match pattern can't say one); the origin itself is checked as asked */
export const sitePattern = (origin: string) => { const u = new URL(origin); return `${u.protocol}//${u.hostname}/*` }
const scriptId = (pattern: string) => `corecat-bridge-${pattern.replace(/[^a-z0-9]+/gi, '-')}`

export async function allowedSites(): Promise<string[]> {
  const got = await chrome.storage.local.get(SITES_KEY)
  return Array.isArray(got[SITES_KEY]) ? (got[SITES_KEY] as string[]).filter((x) => siteOrigin(x) === x) : []
}

/** May a page at this origin ask the extension (through the connection script)? */
export const siteAllowed = async (origin: string) => (await allowedSites()).includes(origin)

/** Allow a site (from a click: the browser asks the user for it): its pages get the connection script, from now on (the browser
 *  started again too). False: not allowed (the user said no, or not an address). */
export async function allowSite(origin: string, { script = BRIDGE }: { script?: string } = {}): Promise<boolean> {
  const site = siteOrigin(origin)
  if (!site) return false
  const pattern = sitePattern(site)
  if (!await chrome.permissions.request({ origins: [pattern] })) return false
  const id = scriptId(pattern)
  const there = await chrome.scripting.getRegisteredContentScripts({ ids: [id] })
  if (!there.length) await chrome.scripting.registerContentScripts([{ id, matches: [pattern], js: [script], runAt: 'document_start', persistAcrossSessions: true }])
  const sites = await allowedSites()
  if (!sites.includes(site)) await chrome.storage.local.set({ [SITES_KEY]: [...sites, site] })
  return true
}

/** Take a site back: its pages no longer reach the extension; the host given back once no site allowed is on it */
export async function disallowSite(origin: string): Promise<void> {
  const site = siteOrigin(origin)
  if (!site) return
  const rest = (await allowedSites()).filter((x) => x !== site)
  await chrome.storage.local.set({ [SITES_KEY]: rest })
  const pattern = sitePattern(site)
  if (rest.some((x) => sitePattern(x) === pattern)) return // (another port of that host still allowed)
  await chrome.scripting.unregisterContentScripts({ ids: [scriptId(pattern)] }).catch(() => {})
  await chrome.permissions.remove({ origins: [pattern] }).catch(() => false)
}
