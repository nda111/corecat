// The mailbox (1.x's #mail): newest first, ten to a page. An invite not answered yet has Accept and Decline (answered, what was said
// takes their place); mail is deleted by its ×, or ticked and deleted together, once answered (undoable). Mail is read once the mailbox
// has been open with it in; read mail has a darker row from the next time it opens (which were read is noted as it opens).
import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '../components/button'
import { Checkbox } from '../components/checkbox'
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from '../components/dialog'
import { ScrollArea, type ScrollAreaHandle } from '../components/scroll-area'
import { slide, transitions } from '../motion'
import { ShareError, type Mail } from '@corecat/client/share'
import { fillNodes, useContent, useLive, useShareUi } from './context'
import { Avatar, grows, Sym, useTimeAgo, whoOf } from './parts'
import './share.css'

const PAGE = 10
const deletable = (m: Mail) => m.kind !== 'invite' || !!m.answer

export function MailboxDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { config, w, wn, ask } = useShareUi(), live = config.live, api = live.api
  const { mail } = useLive()
  const [page, setPage] = useState(0), [way, setWay] = useState(1)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  // (read as it opened, and those clicked meanwhile)
  const [read, setRead] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState<Set<number>>(new Set())
  const told = useRef(new Set<number>())
  const Content = useContent()
  // (another page: from its top, once the one before has gone)
  const scroller = useRef<ScrollAreaHandle>(null)
  const toTop = () => { const el = scroller.current?.element; if (el) el.scrollTop = 0 }

  // Opened: nothing ticked, the first page, which were read noted
  useEffect(() => {
    if (!open) return
    setPicked(new Set())
    setPage(0)
    setRead(new Set(live.get().mail.filter((m) => m.seen).map((m) => m.id)))
    void live.refreshMail()
  }, [open])
  // Open with it in: read (what's there as it opens, and what comes while it's open)
  useEffect(() => {
    if (!open) return
    const ids = mail.filter((m) => !m.seen && !told.current.has(m.id)).map((m) => m.id)
    if (!ids.length) return
    ids.forEach((id) => told.current.add(id))
    const now = Date.now() / 1000
    live.patchMail((l) => l.map((m) => (ids.includes(m.id) && !m.seen ? { ...m, seen: now } : m)))
    void api.seen(ids).then(() => live.refreshMail(), () => {})
  }, [open, mail])

  const pages = Math.max(1, Math.ceil(mail.length / PAGE)), at = Math.min(page, pages - 1)
  const shown = mail.slice(at * PAGE, (at + 1) * PAGE)
  // (ticked ones gone, or no longer to be deleted: not ticked)
  const ticked = [...picked].filter((id) => { const m = mail.find((x) => x.id === id); return !!m && deletable(m) })
  const here = shown.filter(deletable), hereTicked = here.filter((m) => picked.has(m.id)).length
  const all = here.length > 0 && hereTicked === here.length ? true : ticked.length ? 'indeterminate' : false

  const pick = (id: number, on: boolean) => setPicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
  const pickPage = (on: boolean) => setPicked((s) => { const n = new Set(s); for (const m of here) { if (on) n.add(m.id); else n.delete(m.id) } return n })
  const turn = (by: number) => { setWay(by); setPage(Math.max(0, Math.min(pages - 1, at + by))) }

  async function remove(ids: number[]) {
    ids = ids.filter((id) => { const m = mail.find((x) => x.id === id); return !!m && deletable(m) })
    if (!ids.length) return
    setPicked((s) => { const n = new Set(s); ids.forEach((id) => n.delete(id)); return n })
    live.patchMail((l) => l.filter((m) => !ids.includes(m.id)))
    try {
      const done = (await api.deleteMail(ids)).ids
      if (done.length) {
        const message = wn('mail.deleted', done.length)
        const undo = () => api.restoreMail(done).then(() => live.refreshMail())
        const redo = () => api.deleteMail(done).then(() => live.refreshMail())
        if (config.deleted) config.deleted({ message, undo, redo })
        else toast(message, { action: { label: w('common.undo'), onClick: () => void undo() } })
      }
    } catch { toast(w('mail.failed')) }
    void live.refreshMail()
  }
  async function clearAll() {
    if (!(await ask({ title: w('mail.clearTitle'), ok: w('mail.clear'), danger: true }))) return
    void remove(live.get().mail.filter(deletable).map((m) => m.id))
  }
  /** The app's own mail: its act done, and the word it gives kept */
  async function act(m: Mail, run: () => Promise<string | null | void> | string | null | void) {
    if (busy.has(m.id)) return
    setBusy((s) => new Set(s).add(m.id))
    try {
      const word = await run()
      if (word) {
        const got = await api.answerMail(m.id, word)
        live.patchMail((l) => l.map((x) => (x.id === m.id ? got : x)))
      }
    } catch (e) {
      console.warn(e)
      toast(w('mail.failed'))
    } finally {
      setBusy((s) => { const n = new Set(s); n.delete(m.id); return n })
    }
    void live.refreshMail()
  }
  async function answer(m: Mail, accept: boolean) {
    if (busy.has(m.id)) return
    setBusy((s) => new Set(s).add(m.id))
    try {
      const got = await api.answer(m.id, accept)
      live.patchMail((l) => l.map((x) => (x.id === m.id ? got : x)))
      config.answered?.(got, accept)
    } catch (e) {
      const status = e instanceof ShareError ? e.status : 0
      toast(w(status === 410 ? 'mail.gone' : status === 409 ? 'mail.answered' : 'mail.failed'))
    } finally {
      setBusy((s) => { const n = new Set(s); n.delete(m.id); return n })
    }
    void live.refreshMail()
    void live.refreshShares()
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <Content id="mail" className="share-dialog sm:max-w-[560px]" showCloseButton={false}>
        <DialogHeader><DialogTitle>{w('mail.title')}</DialogTitle></DialogHeader>
        {/* (the head, the list and "No mail" in one box: what comes and goes in it folds its height and the room after it together, so
            the dialog's height glides one way, never jumping by the gap between them) */}
        <div className="mail-body">
        <AnimatePresence initial={false}>
          {mail.length > 0 && (
            // (what folds: a box of its own, the head's padding, border and least height inside it, so it goes all the way to 0)
            <motion.div key="head" className="mail-head-room" {...grows()} initial={{ opacity: 0, height: 0, marginBottom: 0 }} animate={{ opacity: 1, height: 'auto', marginBottom: 14 }} exit={{ opacity: 0, height: 0, marginBottom: 0 }} transition={transitions.base}>
            <div id="mail-head" className="mail-head">
              <label className="mail-check">
                <Checkbox id="mail-all" checked={all} disabled={!here.length} onCheckedChange={(v) => pickPage(v === true)} />
                <span>{w('mail.selectAll')}</span>
              </label>
              <span className="mail-gap" />
              <AnimatePresence initial={false}>
                {ticked.length > 0 && (
                  <motion.span key="del" layout="size" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={transitions.fast}>
                    <Button type="button" size="sm" variant="outline" id="mail-del" onClick={() => void remove(ticked)}>{w('mail.deleteN', { n: ticked.length })}</Button>
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="mail-pages">
          <ScrollArea ref={scroller} slim className="mail-scroll">
          <AnimatePresence initial={false} mode="wait" custom={way} onExitComplete={toTop}>
            <motion.ul key={at} id="mail-list" custom={way} variants={pages > 1 ? slide : undefined} initial="hidden" animate="shown" exit="gone">
              <AnimatePresence initial={false}>
                {shown.map((m) => (
                  <Row
                    key={m.id} m={m} read={read.has(m.id)} picked={picked.has(m.id)} busy={busy.has(m.id)}
                    onRead={() => setRead((s) => new Set(s).add(m.id))} onPick={(on) => pick(m.id, on)}
                    onAnswer={(yes) => void answer(m, yes)} onAct={(run) => void act(m, run)} onDelete={() => void remove([m.id])}
                  />
                ))}
              </AnimatePresence>
            </motion.ul>
          </AnimatePresence>
          </ScrollArea>
        </div>
        <AnimatePresence initial={false}>
          {!mail.length && <motion.p key="none" id="mail-none" className="mail-none" {...grows()} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={transitions.base}>{w('mail.none')}</motion.p>}
        </AnimatePresence>
        </div>
        <DialogFooter className="share-foot">
          <Button type="button" variant="outline" id="mail-clear" className={`share-danger${mail.some(deletable) ? '' : ' gone'}`} disabled={!mail.some(deletable)} aria-hidden={!mail.some(deletable)} onClick={() => void clearAll()}>{w('mail.clear')}</Button>
          <span className="mail-gap" />
          <AnimatePresence initial={false}>
            {pages > 1 && (
              <motion.span key="pager" id="mail-pager" className="mail-pager" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast}>
                <Button type="button" variant="ghost" size="icon-sm" id="mail-prev" title={w('mail.prev')} aria-label={w('mail.prev')} disabled={at === 0} onClick={() => turn(-1)}><ChevronLeft /></Button>
                <span id="mail-at">{at + 1} / {pages}</span>
                <Button type="button" variant="ghost" size="icon-sm" id="mail-next" title={w('mail.next')} aria-label={w('mail.next')} disabled={at >= pages - 1} onClick={() => turn(1)}><ChevronRight /></Button>
              </motion.span>
            )}
          </AnimatePresence>
          <Button type="button" id="mail-close" onClick={onClose}>{w('common.close')}</Button>
        </DialogFooter>
      </Content>
    </Dialog>
  )
}

/**
 * What can be done with a mail, or what was: answered, its buttons fade into the word ("Accepted"), as the app's other swaps fade
 * (transitions.base), the box's width gliding from the buttons' to the word's, the row's words beside it going along.
 */
function Acts({ of, children }: { of: string; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null), [width, setWidth] = useState<number | 'auto'>('auto')
  useLayoutEffect(() => {
    const measure = () => { if (inner.current) setWidth(inner.current.offsetWidth) }, seen = new ResizeObserver(measure)
    measure()
    seen.observe(inner.current!)
    return () => seen.disconnect()
  }, [])
  return (
    <motion.div className="mail-acts" initial={false} animate={{ width }} transition={transitions.base}>
      <div ref={inner} className="mail-acts-in">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div key={of} className="mail-acts-now" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base}>{children}</motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  )
}

type RowProps = {
  m: Mail; read: boolean; picked: boolean; busy: boolean
  onRead: () => void; onPick: (on: boolean) => void; onAnswer: (accept: boolean) => void; onDelete: () => void
  onAct: (run: () => Promise<string | null | void> | string | null | void) => void
}
function Row({ m, read, picked, busy, onRead, onPick, onAnswer, onAct, onDelete }: RowProps) {
  const { w, config } = useShareUi(), ago = useTimeAgo(), ok = deletable(m)
  const about = m.root ?? m.workspace
  const ws = <span className="mail-ws"><Sym symbol={about.symbol} />{about.name}</span>
  const key = m.kind === 'app' ? 'mail.app' : m.kind === 'invite' ? 'mail.invite' : m.kind === 'removed' ? 'mail.removed' : m.kind === 'left' ? 'mail.left' : m.answer === 'accepted' ? 'mail.accepted' : 'mail.declined'
  const own = m.kind === 'app' ? config.appMail?.(m) : undefined
  // (let go: by the owner's username, "ann/Plans")
  // (answering: no more clicks meanwhile, though not greyed)
  const still = busy ? { pointerEvents: 'none' as const } : undefined
  const name = <b>{m.kind === 'removed' ? m.from.username : whoOf(m.from)}</b>
  return (
    // (the li grows, with no padding of its own so it goes all the way to 0; the row in it has the look)
    <motion.li layout="position" className="mail-item" {...grows()} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={transitions.base}>
    <div
      className={`mail-row${read ? ' read' : ''}`} data-id={m.id}
      // (one not shaded as read yet, clicked: read from now on)
      onClick={(e) => { if (!read && !(e.target as Element).closest('button, input, a, [role=checkbox]')) onRead() }}
    >
      <Checkbox className="mail-pick" aria-label={w('mail.select')} checked={picked && ok} disabled={!ok} onCheckedChange={(v) => onPick(v === true)} />
      <Avatar p={m.from} />
      <span className="mail-text">
        <span className="mail-line">{own?.text ?? fillNodes(w(key), { name, ws })}{m.kind === 'invite' && m.role ? ` · ${w(`role.${m.role}`)}` : ''}</span>
        {m.kind === 'app' && m.note ? <span className="mail-note">{m.note}</span> : null}
        {m.kind === 'app' && m.via ? <span className="mail-via" data-via={m.via}>{fillNodes(w('mail.via'), { app: m.via })}</span> : null}
        <span className="mail-when">{ago(m.at * 1000)}</span>
      </span>
      <Acts of={`${m.answer}`}>
        {m.kind === 'app' ? (
          m.answer ? <span className={`mail-answer done`} data-answer={m.answer}>{own?.done?.(m.answer) ?? w('mail.done')}</span>
            : own?.act ? <Button type="button" size="sm" className="mail-act" style={still} onClick={() => onAct(own.act!.run)}>{own.act.label}</Button> : null
        ) : m.kind !== 'invite' ? null : m.answer ? (
          <span className={`mail-answer ${m.answer}`}>{w(m.answer === 'accepted' ? 'mail.didAccept' : 'mail.didDecline')}</span>
        ) : (
          <>
            <Button type="button" size="sm" className="mail-accept" style={still} onClick={() => onAnswer(true)}>{w('mail.accept')}</Button>
            <Button type="button" size="sm" variant="outline" className="mail-decline" style={still} onClick={() => onAnswer(false)}>{w('mail.decline')}</Button>
          </>
        )}
      </Acts>
      {ok && (
        <Button type="button" variant="ghost" size="icon-xs" className="mail-x" title={w('mail.delete')} aria-label={w('mail.delete')} onClick={onDelete}><X /></Button>
      )}
    </div>
    </motion.li>
  )
}
