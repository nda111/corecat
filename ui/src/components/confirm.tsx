// Asking before something that can't be taken back at once (disconnecting, leaving a share, mail deleted): one dialog for the page,
// asked from anywhere. (tabcat's, pdfcat's and bibcat's Confirm.tsx, made one.)
//
//   <ConfirmHost lang="ko" />                                  once in the page
//   if (await confirm({ title, text, ok: 'Delete', danger: true })) …
//
// KeptAside (first-connect) takes `confirm` as it is.
import { useKept } from '../lib/kept'
import { useSyncExternalStore } from 'react'
import { Button } from './button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './dialog'

export type ConfirmAsk = {
  title: string
  /** (a line break in it is one: a list of things, one a line) */
  text?: string
  /** the button that says yes (what it does: "Delete", not "OK") */
  ok: string
  /** the other one (default: Cancel, in the host's language) */
  cancel?: string
  /** it can't be undone: the yes button in red */
  danger?: boolean
}

const CANCEL = { en: 'Cancel', ko: '취소' } as const

let ask: (ConfirmAsk & { done: (yes: boolean) => void }) | null = null
const listeners = new Set<() => void>()
const told = () => { for (const l of listeners) l() }

/** Asked in the page's ConfirmHost: true for yes; false for no, Escape or a click outside. Asked again before an answer: the first is
 *  answered no */
export function confirm(o: ConfirmAsk): Promise<boolean> {
  // (a frame later: a menu that asked, closing, would take the dialog for a click outside it and close it)
  return new Promise((done) => requestAnimationFrame(() => {
    ask?.done(false)
    ask = { ...o, done }
    told()
  }))
}

/** The dialog `confirm()` asks in: once in the page */
export function ConfirmHost({ lang = 'en', id = 'confirm' }: { lang?: 'en' | 'ko'; id?: string }) {
  const now = useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => ask, () => null)
  // (answered: the question as it was while the dialog fades out, not gone at once)
  const a = useKept(now, now !== null)
  if (!a) return null
  const close = (yes: boolean) => { if (ask !== a) return; ask = null; told(); a.done(yes) }
  return (
    <Dialog open={now !== null} onOpenChange={(on) => { if (!on) close(false) }}>
      <DialogContent id={id} className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="px-4 leading-snug break-keep sm:pl-0">{a.title}</DialogTitle>
          {a.text ? <DialogDescription className="break-keep whitespace-pre-line">{a.text}</DialogDescription> : null}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" id={`${id}-cancel`} onClick={() => close(false)}>{a.cancel ?? CANCEL[lang] ?? CANCEL.en}</Button>
          <Button variant={a.danger ? 'destructive' : 'default'} id={`${id}-ok`} onClick={() => close(true)}>{a.ok}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
