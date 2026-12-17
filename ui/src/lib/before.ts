// What the browser had of the site before anything of the page could keep something (1.7.0): its localStorage keys, and the
// IndexedDB databases it has (asked now, before the page can open its own). corecatUi() imports this first in every page, in the
// first of its scripts, before the app's (scripts of a page run in order, each once it has all it imports). "What's new"
// (components/whats-new.tsx) tells someone who used the app before from a first visit by it, though the app and corecat's client
// keep things as soon as they load.
type Before = { keys: string[]; databases: Promise<string[] | null> | null }
const w = globalThis as { __corecatBefore?: Before }
if (!w.__corecatBefore) {
  const keys: string[] = []
  let databases: Before['databases'] = null
  try {
    for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)!)
  } catch { /* (storage refused) */ }
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function')
      databases = indexedDB.databases().then((d) => d.map((x) => x.name ?? ''), () => null)
  } catch { /* (none) */ }
  w.__corecatBefore = { keys, databases }
}
export {}
