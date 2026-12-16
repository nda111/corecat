// A part of the page in another app's colours, whoever's page it is (corecat's window on My files: dbcat's blue everywhere). The class
// (styles.css) sets the colours for what's in its element; menus and dialogs are drawn elsewhere in the page (portals), so they ask
// for it here and have it too. Nothing behind changes.
//
//   <Themed value={DBCAT}><DialogContent>…</DialogContent></Themed>       (menus, questions asked in it as well)
import { createContext, useContext } from 'react'

export const DBCAT = 'corecat-dbcat'
const Theme = createContext<string | undefined>(undefined)
export const Themed = Theme.Provider
/** The class what's drawn in a portal here is to have */
export const useThemed = () => useContext(Theme)
