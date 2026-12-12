import { Toaster as Sonner } from 'sonner'
import { Spinner } from './spinner'

/** Short messages at the bottom: put one in the app, then call toast() from 'sonner' anywhere. */
export function Toaster() {
  return (
    <Sonner
      icons={{ loading: <Spinner className="size-4.5" /> }}
      position="bottom-center" offset={{ bottom: 52 }} mobileOffset={{ bottom: 52 }} // (clear of the line at the bottom of the window)
      style={{
        '--normal-bg': 'var(--popover)', '--normal-text': 'var(--popover-foreground)',
        '--normal-border': 'var(--border)', '--border-radius': 'var(--radius)',
        fontFamily: 'inherit', // (sonner names the system's fonts: the app's own, Archivo and Pretendard, instead)
        pointerEvents: 'auto', // (with a dialog open too, which takes the pointer from all else)
      } as React.CSSProperties}
    />
  )
}
