import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useState } from 'react'
import { transitions } from '../motion'

const SETTLE = 900 // (ms after a change: its pieces have glided and faded by then, and it's the text again)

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

/** Text with numbers that change: those that stay glide to their new place, new ones fade in, and those gone fade out. Still, it's
 *  the text itself (1.12.0): one piece of text, found, picked and clicked as any; in pieces only while it changes */
export function ChangingText({ text, keeps = 'numbers', className }: Props) {
  const [shown, setShown] = useState(text) // (what the pieces say)
  const [moving, setMoving] = useState(false)
  useLayoutEffect(() => {
    if (text === shown) return
    setMoving(true) // (the pieces of what it said, drawn first, then those of the new text: they glide from there)
    const go = requestAnimationFrame(() => setShown(text))
    return () => cancelAnimationFrame(go)
  }, [text, shown])
  useEffect(() => {
    if (!moving || text !== shown) return
    const still = setTimeout(() => setMoving(false), SETTLE)
    return () => clearTimeout(still)
  }, [moving, text, shown])
  if (!moving) return <span className={cn('relative whitespace-pre', className)}>{text}</span>
  return (
    <span className={cn('relative', className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        <AnimatePresence initial={false} mode="popLayout">
          {piecesOf(shown, keeps).map(({ key, piece }) => (
            <motion.span
              // (only for another text: not when what it's in moves or is resized)
              key={key} layout="position" layoutDependency={shown} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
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
