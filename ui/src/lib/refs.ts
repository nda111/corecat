import { useCallback, type Ref } from 'react'

// One ref out of several: a component's own and its caller's. In React 19 `ref` is a prop like any other, so a component that puts its
// own ref on an element and spreads the caller's props after it loses its own to the caller's (askcat's finding, 1.13.0: a dialog
// given a ref took no focus as it opened on a touch screen, and Back's Escape came from elsewhere). A callback ref's cleanup is kept.
export function setRef<T>(ref: Ref<T> | undefined, value: T | null): (() => void) | void {
  if (typeof ref === 'function') {
    const out = ref(value)
    return typeof out === 'function' ? out : () => ref(null)
  }
  if (ref) {
    ref.current = value
    return () => { ref.current = null }
  }
}

export function useRefs<T>(...refs: (Ref<T> | undefined)[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback((value: T | null) => {
    const undo = refs.map((r) => setRef(r, value))
    return () => undo.forEach((u) => u?.())
  }, refs)
}
