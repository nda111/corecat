import { cn } from 'cn'

/** Something is on its way. (Seen only after a moment: what comes at once needs none.) */
export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden data-spinner className={cn('text-primary animate-in fade-in fill-mode-both size-7 delay-200 duration-300', className)}>
      <g className="origin-center animate-spin">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.5" opacity=".18" />
        <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </g>
    </svg>
  )
}
