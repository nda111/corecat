// Going to another page (another app, a server's sign-in, the hub): the loading circle over the whole page at once, as the
// press is made, not on the page that comes. The browser keeps showing this page until the next one has drawn itself, and the next one
// shows the same circle first thing (index.html's `.corecat-loading`, there at once), so the wait looks like one.
//
//   leaving()                    then location.href = …   (or `leave(url)`, which does both)
//   const stay = leaving(); …    the going called off (it failed): stay() takes the circle away again
//
// Back to this page as the browser kept it (Back), the circle is gone. No words: a screen reader is told "Loading".

/** The circle and the logo in it, as Loading's Mark (components/loading.tsx) and the `.corecat-loading` markup in index.html */
export const MARK = '<span class="corecat-loading-mark" aria-hidden="true"><svg viewBox="0 0 24 24" class="corecat-circle"><circle cx="12" cy="12" r="11"></circle><path d="M12 1a11 11 0 0 1 11 11"></path></svg><i class="corecat-loading-logo"></i></span>'

let shown: HTMLElement | null = null

/** The circle over the whole page, now; returns what takes it away (if the going was called off) */
export function leaving(label = 'Loading'): () => void {
  if (!shown) {
    shown = Object.assign(document.createElement('div'), { className: 'corecat-loading corecat-loading-leaving', innerHTML: MARK })
    shown.setAttribute('role', 'status')
    shown.setAttribute('aria-label', label)
    document.body.append(shown)
  }
  const it = shown
  return () => { if (shown === it) { it.remove(); shown = null } }
}

/** `leaving()`, then to `url` (`replace`: in place of this page in the history) */
export function leave(url: string, replace = false) {
  leaving()
  if (replace) location.replace(url)
  else location.assign(url)
}

// (this page shown again as it was left: Back, from the browser's cache)
if (typeof window !== 'undefined') addEventListener('pageshow', (e) => { if (e.persisted) { shown?.remove(); shown = null } })
