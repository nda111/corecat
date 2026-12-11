// A name on one line that, where there's no room for all of it, fades out at its end rather than being cut with "…": only then (from pdfcat)
import { cn } from 'cn'
import { useLayoutEffect, useRef, type ComponentProps } from 'react'

export function Fading({ children, className, ...rest }: ComponentProps<'span'>) {
  const box = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const e = box.current!, look = () => e.toggleAttribute('data-overflows', e.scrollWidth > e.clientWidth + 1)
    look()
    const seen = new ResizeObserver(look)
    seen.observe(e)
    return () => seen.disconnect()
  }, [children])
  return <span ref={box} className={cn('block min-w-0 overflow-hidden whitespace-nowrap data-overflows:mask-r-from-[calc(100%-2em)]', className)} {...rest}>{children}</span>
}
