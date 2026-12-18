// The CSW Studio apps and the hub: where each is, and its Chrome extension (for family protocol 1, when there's no server
// and no tab of it open). One place for these, for every app and the hub to read.
export type AppName = 'tabcat' | 'pdfcat' | 'bibcat' | 'dbcat' | 'askcat'

export type App = {
  name: AppName
  /** where it's always opened (decision 12: never at a server's address) */
  origin: string
  /** its extensions in the Chrome Web Store (and one built to be tried), newest first; none: it has none there yet */
  extensions: string[]
}

export const APPS: Record<AppName, App> = {
  tabcat: { name: 'tabcat', origin: 'https://tabcat.ghyeok.com', extensions: ['ojkddimicblompbmfelkfocpgmeflaib', 'hfokoomgbkgbhioifhmcdgnkblnaidhl'] },
  pdfcat: { name: 'pdfcat', origin: 'https://pdfcat.ghyeok.com', extensions: ['bpbdkmakflggdmadmhpgodbfncgbfacb'] },
  bibcat: { name: 'bibcat', origin: 'https://bibcat.ghyeok.com', extensions: [] }, // (refused by the store: the account's extension limit)
  dbcat: { name: 'dbcat', origin: 'https://dbcat.ghyeok.com', extensions: [] }, // (the files app, 1.6.0: the server's storage)
  askcat: { name: 'askcat', origin: 'https://askcat.ghyeok.com', extensions: [] }, // (LLMs, 1.8.0: no extension, by its plan)
}

/** The hub: its pages (/connect, /connected, /account) and the iframe every app page puts in (/hub/) */
export const HUB = 'https://hubcat.ghyeok.com'

/** Other addresses taken for apps (trying an app out somewhere else: never in what's released), each app's origins */
export type ExtraApps = Partial<Record<AppName, string[]>>

/**
 * Which app a page is, by its origin: the apps' own; those given in `extra` (an app tried out at another address, such as a
 * tailnet port: a page there may use the account's API of that app, so never in a released build); and (for trying things
 * out: `local`) any http://<app>.<anything>.localhost[:port], which Chrome takes for sites of their own as *.ghyeok.com are
 * (see hubcat's 01_hub_prototype_result.md).
 */
export function appAt(origin: string, local = false, extra?: ExtraApps): AppName | null {
  for (const a of Object.values(APPS)) if (a.origin === origin) return a.name
  for (const [name, origins] of Object.entries(extra ?? {})) if (name in APPS && origins?.includes(origin)) return name as AppName
  if (!local) return null
  try {
    const u = new URL(origin)
    const first = u.hostname.split('.')[0] as AppName
    if (u.protocol === 'http:' && u.hostname.endsWith('.localhost') && first in APPS) return first
  } catch { /* not an address */ }
  return null
}

/**
 * Other addresses for apps, as written in a build setting: 'tabcat=https://a:10011,pdfcat=https://a:10012' ->
 * { tabcat: ['https://a:10011'], pdfcat: ['https://a:10012'] }. An entry that isn't an app's name and an origin
 * (scheme, host, port; no path) is left out.
 */
export function extraApps(text: string | undefined | null): ExtraApps {
  const out: ExtraApps = {}
  for (const entry of (text ?? '').split(',')) {
    const at = entry.indexOf('=')
    if (at < 0) continue
    const name = entry.slice(0, at).trim()
    if (!(name in APPS)) continue
    let origin: string
    try {
      const u = new URL(entry.slice(at + 1).trim())
      if (!/^https?:$/.test(u.protocol) || u.pathname !== '/' || u.search || u.hash || u.username) continue
      origin = u.origin // (as the browser says it: https://a:443 is https://a)
    } catch { continue }
    const list = (out[name as AppName] ??= [])
    if (!list.includes(origin)) list.push(origin)
  }
  return out
}
