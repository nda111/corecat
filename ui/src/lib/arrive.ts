// Not needed any more: ./pages.ts (put in every page by corecatUi()) fades a page's content in as it comes, by itself. Kept for pages
// that import it: it does nothing more. `corecat-arrive` (styles.css) is still there, for a box an app wants faded in on its own.
import './pages'

/** The class for a box faded in as it's first drawn (styles.css) */
export const ARRIVE = 'corecat-arrive'
