// A name on one line that, where there's no room for all of it, fades out at its end rather than being cut with "…": only then (from pdfcat)
import { cn } from 'cn'
import { useLayoutEffect, useRef, type ComponentProps } from 'react'
import { useRefs } from '../lib/refs'

export function Fading({ children, className, ref, ...rest }: ComponentProps<'span'>) {
  const box = useRef<HTMLSpanElement>(null), both = useRefs(box, ref) // (the caller's too: React 19's ref is a prop)
  useLayoutEffect(() => {
    const e = box.current!, look = () => e.toggleAttribute('data-overflows', e.scrollWidth > e.clientWidth + 1)
    look()
    const seen = new ResizeObserver(look)
    seen.observe(e)
    return () => seen.disconnect()
  }, [children])
  return <span ref={both} className={cn('block min-w-0 overflow-hidden whitespace-nowrap data-overflows:mask-r-from-[calc(100%-2em)]', className)} {...rest}>{children}</span>
}
