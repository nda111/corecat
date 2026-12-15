// What's picked among things in a list (or in several lists that pick together, as cards across a board's columns), as a desktop has
// it: a click picks one; Ctrl (⌘) and a click picks or unpicks one more; Shift and a click, all from the last one clicked to it (with
// Ctrl too: those added); a box drawn (./marquee) picks what it covers (Ctrl: added, Shift: each turned over, as tabcat 1.x had it);
// by keys, see ./list. Knows only keys: which there are, and in what order, is asked each time.
//
//   const cards = createSelection('cards')            one for the things that are picked together
//   const picked = cards.use()                         (a Set, drawn again as it changes)
//   cards.click(key, e, keysInOrder)
import { useSyncExternalStore } from 'react'

export type Keys = { ctrl: boolean; shift: boolean }
/** Ctrl (or ⌘) and Shift, from a pointer or key event, or from ./press's point */
export const keysOf = (e: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; ctrl?: boolean; shift?: boolean }): Keys =>
  ({ ctrl: !!(e.ctrl ?? (e.ctrlKey || e.metaKey)), shift: !!(e.shift ?? e.shiftKey) })

export type Selection = ReturnType<typeof createSelection>

/** `name`: what tells its things in the page (each has data-pick={name}) from those of another */
export function createSelection(name: string) {
  let picked: ReadonlySet<string> = new Set()
  let anchor: string | null = null // (where a Shift-click's range starts: the last one clicked)
  let cursor: string | null = null // (where the keys are)
  let boxing: ReadonlySet<string> | null = null // (what was picked as a box began)
  const heard = new Set<() => void>()
  const tell = () => heard.forEach((f) => f())
  const subscribe = (f: () => void) => { heard.add(f); return () => void heard.delete(f) }
  const put = (next: Iterable<string>) => {
    const set = new Set(next)
    if (set.size === picked.size && [...set].every((k) => picked.has(k))) return
    picked = set
    tell()
  }
  const range = (order: readonly string[], from: string | null, to: string) => {
    const a = from == null ? -1 : order.indexOf(from), b = order.indexOf(to)
    if (a < 0 || b < 0) return [to]
    return order.slice(Math.min(a, b), Math.max(a, b) + 1)
  }

  return {
    name,
    get: () => picked,
    has: (key: string) => picked.has(key),
    subscribe,
    /** What's picked, for a component */
    use: () => useSyncExternalStore(subscribe, () => picked, () => picked),
    /** Whether `key` is picked, for one thing (drawn again only as that changes) */
    useHas: (key: string) => useSyncExternalStore(subscribe, () => picked.has(key), () => false),
    /** Where the keys are, for a component */
    useCursor: () => useSyncExternalStore(subscribe, () => cursor, () => null),
    cursor: () => cursor,
    anchor: () => anchor,
    /** Picks just these (none: nothing); `at`: where the keys and a Shift-click's range are from now */
    set(keys: Iterable<string>, at?: string | null) {
      if (at !== undefined) { anchor = cursor = at; tell() }
      put(keys)
    },
    clear() { put([]) },
    /** A click on `key` (with the keys it was made with) among `order` */
    click(key: string, keys: Keys, order: readonly string[]) {
      if (keys.shift) {
        const span = range(order, anchor, key)
        cursor = key
        put(keys.ctrl ? [...picked, ...span] : span)
        tell()
        return
      }
      anchor = cursor = key
      if (keys.ctrl) {
        const next = new Set(picked)
        if (!next.delete(key)) next.add(key)
        put(next)
      } else put([key])
      tell()
    },
    /** Pressed to be dragged: if it isn't picked, it is (alone, or with Ctrl added); what's carried is then what's picked */
    grab(key: string, keys: Keys) {
      if (picked.has(key)) return
      anchor = cursor = key
      put(keys.ctrl ? [...picked, key] : [key])
    },
    /** Keys moved the cursor to `key`: with Shift, the range from where it started to there is picked; otherwise just it */
    step(key: string, keys: Keys, order: readonly string[]) {
      cursor = key
      if (keys.shift) put(range(order, anchor, key))
      else { anchor = key; if (!keys.ctrl) put([key]) }
      tell()
    },
    /** The one at the cursor picked or not (Space; Ctrl+Space) */
    toggle(key: string) {
      anchor = cursor = key
      const next = new Set(picked)
      if (!next.delete(key)) next.add(key)
      put(next)
      tell()
    },
    /** A box is being drawn over these, with these keys held (see `box`); it begins with what's picked as it began */
    box(covered: Iterable<string>, keys: Keys) {
      boxing ??= picked
      const over = new Set(covered)
      if (keys.shift) put([...[...boxing].filter((k) => !over.has(k)), ...[...over].filter((k) => !boxing!.has(k))])
      else if (keys.ctrl) put([...boxing, ...over])
      else put(over)
    },
    /** The box called off (Escape): what was picked as it began */
    unbox() {
      if (boxing) put(boxing)
      boxing = null
    },
    /** The box is done (drawn: false, a click on nothing, which unpicks all) */
    boxed(drawn: boolean) {
      boxing = null
      if (!drawn) put([])
    },
  }
}
