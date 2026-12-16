import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { transitions } from '../motion'

type Props = {
  text: string
  /** what stays the same from one text to the next: a number that's in both (a list of pages), or a digit at its place (a count), or each letter (a name changed) */
  keeps?: 'numbers' | 'digits' | 'letters'
  className?: string
}

/** The text in pieces, each with a name of its own: one of the same name in the next text is the same piece, gone elsewhere */
function piecesOf(text: string, keeps: 'numbers' | 'digits' | 'letters') {
  const seen = new Map<string, number>()
  const named = (name: string, piece: string) => {
    const n = seen.get(name) ?? 0
    seen.set(name, n + 1)
    return { key: `${name} ${n}`, piece }
  }
  if (keeps === 'letters') return [...text].map((letter) => named(`l${letter}`, letter))
  const all = text.split(/(\d+)/).filter(Boolean)
  return all.flatMap((piece, i) => {
    if (!/^\d/.test(piece)) return named(i === 0 || i === all.length - 1 ? piece : `${piece}${all[i + 1]}`, piece) // (a comma goes with the number after it)
    if (keeps === 'numbers') return named(`n${piece}`, piece)
    return [...piece].map((digit, j) => named(`d${piece.length - j}${digit}`, digit))
  })
}

/** Text with numbers that change: those that stay glide to their new place, new ones fade in, and those gone fade out */
export function ChangingText({ text, keeps = 'numbers', className }: Props) {
  return (
    <span className={cn('relative', className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        <AnimatePresence initial={false} mode="popLayout">
          {piecesOf(text, keeps).map(({ key, piece }) => (
            <motion.span
              // (only for another text: not when what it's in moves or is resized)
              key={key} layout="position" layoutDependency={text} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              transition={{ layout: transitions.move, opacity: transitions.fast }} className="inline-block whitespace-pre"
            >
              {piece}
            </motion.span>
          ))}
        </AnimatePresence>
      </span>
    </span>
  )
}
