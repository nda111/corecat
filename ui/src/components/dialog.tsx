import * as React from "react"
import { cn } from "cn"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "./button"
import { stillNow } from '../motion'
import { useThemed } from '../lib/themed'
import { setRef } from '../lib/refs'

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props}
    />
  )
}

/** Another size, because of what's in it: it goes there, rather than being there at once */
function useGlidingSize() {
  return React.useCallback((element: HTMLDivElement | null) => {
    if (!element) return
    const sizeOf = () => ({ width: element.offsetWidth, height: element.offsetHeight })
    let last = sizeOf(), going: Animation | undefined
    const look = () => {
      if (going) return
      const now = sizeOf(), from = last
      last = now
      if (element.querySelector('[data-growing]')) return // (something in it is on its way already, and it with that)
      if (Math.abs(now.width - from.width) < 2 && Math.abs(now.height - from.height) < 2) return
      if (!from.height || stillNow()) return
      const px = (s: typeof now) => ({ width: `${s.width}px`, height: `${s.height}px`, maxWidth: 'none', minWidth: '0', overflow: 'clip' })
      going = element.animate([px(from), px(now)], { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' })
      const end = () => {
        going = undefined
        look() // (changed again on the way)
      }
      going.finished.then(end, end)
    }
    const resized = new ResizeObserver(look)
    resized.observe(element)
    return () => resized.disconnect()
  }, [])
}

const TEXT = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, [contenteditable]'
/** On a touch screen, a dialog just opened: no text field takes the focus by itself (the keyboard would come up over half of it: the
 *  user's word, 2026-12-15). Radix's first field is kept from it in onOpenAutoFocus; this is for a field's own autoFocus, which may
 *  come before that (as the dialog's content is made) or after it (a field drawn a moment later): for half a second after opening,
 *  focus coming to a field that no finger pressed is taken back to the dialog. A field tapped types at once. */
function keyboardDown(element: HTMLElement) {
  if (!matchMedia('(pointer: coarse)').matches) return
  const t0 = performance.now()
  let pressed: EventTarget | null = null
  const back = (field: Element | null) => {
    if (!(field instanceof HTMLElement) || !element.contains(field) || !field.matches(TEXT) || field === pressed) return
    field.blur()
    element.focus({ preventScroll: true })
  }
  const press = (e: Event) => { pressed = (e.target as Element).closest?.(TEXT) ?? null }
  const came = (e: FocusEvent) => {
    if (performance.now() - t0 > 500) { element.removeEventListener('focusin', came, true); return }
    back(e.target as Element)
  }
  element.addEventListener('pointerdown', press, true)
  element.addEventListener('focusin', came, true)
  back(document.activeElement)
  requestAnimationFrame(() => back(document.activeElement))
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  closeLabel,
  ref,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  /** the close button's name for screen readers (1.13.0); by default in the page's language (<html lang>): "Close", "닫기" */
  closeLabel?: string
}) {
  const themed = useThemed(), size = useGlidingSize(), content = React.useRef<HTMLDivElement>(null)
  // (the caller's own ref too: in React 19 it's a prop, and spread after ours it took our place: askcat's finding, 1.13.0)
  const both = React.useCallback((element: HTMLDivElement | null) => {
    content.current = element
    if (element) keyboardDown(element)
    const theirs = setRef(ref, element), ours = size(element)
    return () => { theirs?.(); ours?.() }
  }, [size, ref])
  // (opened again while the one before is still closing, what's behind it may be put there anew, and would be over it)
  const behind = React.useCallback((element: HTMLDivElement | null) => {
    if (element && content.current && content.current.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) content.current.before(element)
  }, [])
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay ref={behind} />
      <DialogPrimitive.Content
        ref={both}
        data-slot="dialog-content"
        // (a message over it isn't outside of it)
        onInteractOutside={(e) => { if ((e.detail.originalEvent.target as Element | null)?.closest?.('[data-sonner-toaster]')) e.preventDefault() }}
        className={cn(
          "fixed top-[50%] left-[50%] z-50 grid w-full grid-cols-[minmax(0,1fr)] content-start max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border bg-background p-6 shadow-lg duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-lg",
          themed, className
        )}
        {...props}
        // (on a touch screen, opened: no text field takes the focus by itself (Radix's first field, or a field's own autoFocus), which
        // would put the keyboard up over half of it (the user's word, 2026-12-15: rename and new folder too). The dialog has it; a tap
        // on a field types. The app's own onOpenAutoFocus first; if it prevents, it's the app's)
        onOpenAutoFocus={(e) => {
          props.onOpenAutoFocus?.(e)
          if (e.defaultPrevented || !matchMedia('(pointer: coarse)').matches) return
          e.preventDefault()
          const at = document.activeElement as HTMLElement | null
          if (at && content.current?.contains(at) && at.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, [contenteditable]')) at.blur()
          content.current?.focus({ preventScroll: true })
        }}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">{closeLabel ?? closeWord()}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

/** "Close" in the page's language (its <html lang>; the dialog itself is put at the end of the body) */
function closeWord() {
  return typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('ko') ? '닫기' : 'Close'
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold [overflow-wrap:anywhere]", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground [overflow-wrap:anywhere]", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
