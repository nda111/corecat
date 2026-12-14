import { useRef } from 'react'

// What a dialog shows, kept as it was while it closes: its title and words stay as they fade out, even when the app has already let go
// of what they came from (a node set to null with the dialog, an answer given). Changed, or gone, mid-fade, the dialog's box jumps.
//
//   const shown = useKept(name, open)
export function useKept<T>(value: T, open: boolean): T {
  const kept = useRef(value)
  if (open || kept.current === undefined || kept.current === null) kept.current = value
  return kept.current
}
