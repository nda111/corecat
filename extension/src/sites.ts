// The server's own site (its own domain, beside *.ghyeok.com: see corecat-server's site.py): an app's pages there reach its extension
// once the user allows that site, through a connection script the extension puts in that site's pages (./bridge). Asked for from a
// click, one site at a time (an optional host permission: nothing asked as it's installed); taken back the same way.
//
//   // allow.html (web accessible: the app's page opens it, family.allow in @corecat/client), on its button's click:
//   await allowSite(siteAsked()!)
//   // the extension's own page or popup: the sites allowed, and taking one back
//   await allowedSites(); await disallowSite(origin)
//   // its background (service worker), at its top: the scripts put back after an update, a reload or the browser starting
//   followSites()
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

/** The connection script registered for a site's pages (its host), if it isn't: false if it was there already */
async function register(pattern: string, script: string): Promise<boolean> {
  const id = scriptId(pattern)
  const there = await chrome.scripting.getRegisteredContentScripts({ ids: [id] })
  if (there.length) return false
  await chrome.scripting.registerContentScripts([{ id, matches: [pattern], js: [script], runAt: 'document_start', persistAcrossSessions: true }])
  return true
}

/**
 * The sites allowed, made to work again (1.4.0). An extension's update or reload, unpacked or from the store, keeps the list and the
 * permission but loses the scripts it registered, so an allowed site's pages stop reaching it. For each site allowed: its permission
 * still granted, its script registered again if it's gone, and put into its tabs open now (no reload needed); its permission gone
 * (taken back in the browser's settings), dropped from the list, as taking it back does. Gives the sites kept.
 */
export async function keepSites({ script = BRIDGE, tabs = true }: { script?: string; tabs?: boolean } = {}): Promise<string[]> {
  const sites = await allowedSites(), kept: string[] = []
  const granted = await chrome.permissions.getAll().then((p) => new Set(p.origins ?? []), () => new Set<string>())
  const done = new Set<string>()
  for (const site of sites) {
    const pattern = sitePattern(site)
    if (!granted.has(pattern) && !await chrome.permissions.contains({ origins: [pattern] }).catch(() => false)) continue
    kept.push(site)
    if (done.has(pattern)) continue
    done.add(pattern)
    const again = await register(pattern, script).catch((e) => { console.warn('corecat: the connection script not registered for', pattern, e); return false })
    if (!again || !tabs) continue
    // (its tabs open now: the script put in them too, rather than at their next load)
    const open = await chrome.tabs.query({ url: pattern }).catch(() => [] as chrome.tabs.Tab[])
    for (const t of open) {
      if (t.id === undefined || !t.url || !sites.includes(new URL(t.url).origin)) continue
      await chrome.scripting.executeScript({ target: { tabId: t.id }, files: [script] }).catch(() => {})
    }
  }
  if (kept.length !== sites.length) await chrome.storage.local.set({ [SITES_KEY]: kept })
  return kept
}

/** keepSites now, and each time the extension is installed or updated (or reloaded) and the browser starts. Call it at the top of the
 *  background (its listeners are added at once, as a service worker's must be) */
export function followSites(o: { script?: string } = {}) {
  const keep = () => void keepSites(o).catch((e) => console.warn('corecat: sites not kept', e))
  chrome.runtime.onInstalled.addListener(keep)
  chrome.runtime.onStartup.addListener(keep)
  keep()
}

/** Allow a site (from a click: the browser asks the user for it): its pages get the connection script, from now on (the browser
 *  started again too). False: not allowed (the user said no, or not an address). */
export async function allowSite(origin: string, { script = BRIDGE }: { script?: string } = {}): Promise<boolean> {
  const site = siteOrigin(origin)
  if (!site) return false
  const pattern = sitePattern(site)
  if (!await chrome.permissions.request({ origins: [pattern] })) return false
  await register(pattern, script)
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
