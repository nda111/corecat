/** A shortcut: the key as keyOf gives it, and what's held with it (ctrl: or Command) */
export type Key = { key: string; ctrl?: boolean; shift?: boolean; alt?: boolean }

/** The key pressed, as a Latin letter too with the keyboard set to Hangul */
export function keyOf(e: KeyboardEvent) {
  if (e.key === 'Backspace') return 'delete'
  return /^[\x20-\x7e]$|^\w{2,}$/.test(e.key) && e.key !== 'Process' ? e.key.toLowerCase() : e.code.replace(/^Key/, '').toLowerCase()
}

export const isKey = (e: KeyboardEvent, key: Key) =>
  e.altKey === !!key.alt && keyOf(e) === key.key && (e.ctrlKey || e.metaKey) === !!key.ctrl && e.shiftKey === !!key.shift

/** Whether keys pressed there are for a field, not shortcuts */
export const isTyping = (target: EventTarget | null) => target instanceof Element && !!target.closest('input:not([type=checkbox], [type=radio]), textarea, [contenteditable]')
