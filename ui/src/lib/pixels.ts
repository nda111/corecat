import { useSyncExternalStore } from 'react'

// How many of the screen's pixels one of the page's is: another when the browser is zoomed, or the window is moved to another screen
const listeners = new Set<() => void>()
let stop: (() => void) | undefined
function watch() {
  const now = matchMedia(`(resolution: ${devicePixelRatio}dppx)`), changed = () => { watch(); listeners.forEach((l) => l()) }
  stop?.()
  now.addEventListener('change', changed, { once: true })
  stop = () => now.removeEventListener('change', changed)
}
/** (drawn again when that changes, what's drawn pixel by pixel stays sharp) */
export const usePixels = () => useSyncExternalStore((tell) => {
  if (!listeners.size) watch()
  listeners.add(tell)
  return () => {
    listeners.delete(tell)
    if (!listeners.size) stop?.()
  }
}, () => devicePixelRatio)
