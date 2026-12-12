// One of several ways, asked in a dialog: each with what it does, the recommended one picked at first, a dangerous one asked again with its
// warning before it's taken. (tabcat 2.0's first-connect question, made one: see ../first-connect for that question itself.)
import { AlertTriangle } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import { fade } from '../motion'
import { Button } from './button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './dialog'
import { Radio } from './radio'

const fading = { variants: fade, initial: 'hidden', animate: 'shown', exit: 'gone' } as const

export type Choice<K extends string> = {
  key: K
  title: string
  text: string
  /** shown as the one to take (and picked at first) */
  recommended?: boolean
  /** taken only once this is said and agreed to as well */
  danger?: { title: string; text: string; ok: string }
}
export type ChoiceWords = { title: string; intro: ReactNode; ok: string; later: string; back: string; recommended: string }

/** The question: one of `choices` (the recommended one picked at first); a dangerous one asked again. Closed without a choice: `onLater` */
export function ChoiceDialog<K extends string>({ open, words: t, choices, onChoose, onLater, id }: {
  open: boolean; words: ChoiceWords; choices: Choice<K>[]; onChoose: (key: K) => void; onLater: () => void; id?: string
}) {
  const first = (choices.find((c) => c.recommended) ?? choices[0])!.key
  const [picked, setPicked] = useState<K>(first)
  const [sure, setSure] = useState(false)
  useEffect(() => { if (open) { setPicked(first); setSure(false) } }, [open])
  const c = choices.find((x) => x.key === picked)!
  const go = () => (c.danger && !sure ? setSure(true) : onChoose(picked))
  return (
    <Dialog open={open} onOpenChange={(on) => { if (!on) onLater() }}>
      <DialogContent id={id} className="sm:max-w-lg corecat-choice-dialog" data-step={sure ? 'sure' : 'choose'}>
        <AnimatePresence mode="wait" initial={false}>
          {sure && c.danger ? (
            <motion.div key="sure" {...fading} className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle className="corecat-choice-danger"><AlertTriangle className="size-5" />{c.danger.title}</DialogTitle>
                <DialogDescription>{c.danger.text}</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setSure(false)}>{t.back}</Button>
                <Button variant="destructive" id="choice-sure" onClick={() => onChoose(picked)}>{c.danger.ok}</Button>
              </DialogFooter>
            </motion.div>
          ) : (
            <motion.div key="choose" {...fading} className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>{t.title}</DialogTitle>
                <DialogDescription asChild><div>{t.intro}</div></DialogDescription>
              </DialogHeader>
              <div className="corecat-choices" role="radiogroup">
                {choices.map((x) => (
                  <Radio key={x.key} name="choice" value={x.key} checked={picked === x.key} onChange={() => setPicked(x.key)}
                    className={`corecat-choice${picked === x.key ? ' picked' : ''}${x.danger ? ' danger' : ''}`} data-choice={x.key}>
                    <span className="corecat-choice-words">
                      <span className="corecat-choice-title">{x.title}{x.recommended && <span className="corecat-choice-badge">{t.recommended}</span>}</span>
                      <span className="corecat-choice-text">{x.text}</span>
                    </span>
                  </Radio>
                ))}
              </div>
              <DialogFooter>
                <Button variant="outline" id="choice-later" onClick={onLater}>{t.later}</Button>
                <Button variant={c.danger ? 'destructive' : 'default'} id="choice-ok" onClick={go}>{t.ok}</Button>
              </DialogFooter>
            </motion.div>
          )}
        </AnimatePresence>
      </DialogContent>
    </Dialog>
  )
}

