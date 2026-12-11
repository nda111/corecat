import { flushSync } from 'react-dom'

/** Makes a change to much of the page at once, what there was fading into what there is (styled in styles.css). `words`: text is another, and what it's in grows or shrinks to that; without it, all only fades. */
export function changeSmoothly(change: () => void, words = true) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return change()
  const root = document.documentElement.classList
  if (words) root.add('changes-smoothly')
  const done = () => root.remove('changes-smoothly')
  const going = document.startViewTransition(() => flushSync(change))
  going.ready.catch(() => {}) // (not shown, in a window that isn't seen: the change is made all the same)
  going.finished.then(done, done)
}
