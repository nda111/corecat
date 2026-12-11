// The CSW Studio apps and the hub: where each is, and its Chrome extension (for family protocol 1, when there's no server
// and no tab of it open). One place for these, for every app and the hub to read.
export type AppName = 'tabcat' | 'pdfcat' | 'bibcat'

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
}

/** The hub: its pages (/connect, /connected, /account) and the iframe every app page puts in (/hub/) */
export const HUB = 'https://hubcat.ghyeok.com'

/**
 * Which app a page is, by its origin: the apps' own, and (for trying things out: `local`) any http://<app>.<anything>.localhost[:port],
 * which Chrome takes for sites of their own as *.ghyeok.com are (see hubcat's 01_hub_prototype_result.md).
 */
export function appAt(origin: string, local = false): AppName | null {
  for (const a of Object.values(APPS)) if (a.origin === origin) return a.name
  if (!local) return null
  try {
    const u = new URL(origin)
    const first = u.hostname.split('.')[0] as AppName
    if (u.protocol === 'http:' && u.hostname.endsWith('.localhost') && first in APPS) return first
  } catch { /* not an address */ }
  return null
}
