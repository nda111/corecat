import { cn } from 'cn'
import { Check, Copy } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { pop } from '../motion'
import { Button } from './button'
import { ScrollArea } from './scroll-area'

type Props = { text: string; /** what the button says, before and right after */ label: string; done: string; className?: string; onFailed?: () => void }

/** Text as it is (an address, code), with a button at its top right that copies it */
export function CopyBox({ text, label, done, className, onFailed }: Props) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  const Icon = copied ? Check : Copy
  return (
    <div className={cn('bg-muted text-muted-foreground relative rounded-md border', className)}>
      <ScrollArea slim className="max-h-32"><p className="min-h-10 py-2.5 pr-11 pl-3 font-mono text-xs break-all select-text">{text}</p></ScrollArea>
      <Button
        type="button" variant="ghost" size="icon-sm" aria-label={copied ? done : label} title={copied ? done : label} className={cn('absolute top-1 right-1', copied && 'text-primary hover:text-primary')}
        onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), onFailed)}
      >
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span key={String(copied)} variants={pop} initial="hidden" animate="shown" exit="gone"><Icon /></motion.span>
        </AnimatePresence>
      </Button>
    </div>
  )
}
