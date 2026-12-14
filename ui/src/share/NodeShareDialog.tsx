// Sharing a file or a folder of the server's storage (corecat 1.6: a node), with the look and feel of ShareDialog (a workspace's, a
// collection's): the people found as a username is typed, each with their photo or letter, a role picked for each, rows that grow in
// and out. What differs: no invites (shared at once: they see it under Shared with me), no manager, nobody leaving from here; the
// owner, this account, first. It needs no ShareUiProvider: what it asks goes through `backend` (@corecat/client/files' nodeShares).
//
//   <NodeShareDialog open onClose name="Holiday photos" lang="ko" backend={nodeShares(files, node.id)} />
import { AnimatePresence, motion } from 'motion/react'
import { X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { hub } from '@corecat/client'
import type { Person } from '@corecat/client/share'
import { Button } from '../components/button'
import { confirm } from '../components/confirm'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/dialog'
import { Grows } from '../components/grows'
import { Input } from '../components/input'
import { ScrollArea } from '../components/scroll-area'
import { Select } from '../components/select'
import { useKept } from '../lib/kept'
import { transitions } from '../motion'
import { Avatar, grows, Marked, whoOf } from './parts'
import { fill, WORDS, type WordKey } from './words'
import './share.css'

export type NodeRole = 'viewer' | 'editor'
export type NodeMember = Person & { role: NodeRole }
/** What the dialog asks of the server (@corecat/client/files' `nodeShares(files, id)` makes one) */
export type NodeShares = {
  list(): Promise<NodeMember[]>
  add(username: string, role: NodeRole): Promise<NodeMember[]>
  setRole(username: string, role: NodeRole): Promise<NodeMember[]>
  remove(username: string): Promise<NodeMember[]>
  search(q: string): Promise<Person[]>
}
type Props = {
  open: boolean
  onClose: () => void
  /** what's shared, as the app shows it */
  name: string
  lang: 'en' | 'ko'
  backend: NodeShares
  /** the app's own words for some keys */
  words?: Partial<Record<WordKey, string>>
  /** asked before letting someone go (default: corecat's confirm) */
  ask?: (o: { title: string; text?: string; ok: string; danger?: boolean }) => Promise<boolean>
  /** told when who it's shared with changed (the app's list marks it shared, say) */
  onChange?: (members: NodeMember[]) => void
}

const SEARCH_WAIT = 120
const ROLES: NodeRole[] = ['editor', 'viewer']

export function NodeShareDialog({ open, onClose, name: named, lang, backend, words, ask = confirm, onChange }: Props) {
  const name = useKept(named, open) // (closing: the title as it was, whatever the app has let go of)
  const w = (key: WordKey, vars: Record<string, string | number> = {}) => fill(words?.[key] ?? WORDS[lang][key] ?? WORDS.en[key], vars)
  const [members, setMembers] = useState<NodeMember[] | null>(null)
  const [user, setUser] = useState(''), [role, setRole] = useState<NodeRole>('viewer')
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null), seq = useRef(0)

  const took = (m: NodeMember[]) => { seq.current++; setMembers(m); onChange?.(m) }
  useEffect(() => {
    if (!open) return
    setUser(''); setError(''); setFound([]); setMembers(null)
    const n = ++seq.current
    backend.list().then((m) => { if (n === seq.current) setMembers(m) }, () => { if (n === seq.current) setMembers([]) })
  }, [open, backend])

  // ---------- whom to share with ----------
  const [found, setFound] = useState<Person[]>([]), [at, setAt] = useState(-1)
  const timer = useRef(0), askSeq = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const tagOf = (p: Person): NodeRole | '' => members?.find((m) => m.username === p.username)?.role ?? ''
  const free = (i: number) => !!found[i] && !tagOf(found[i]!)
  function showFound(people: Person[]) {
    setFound(people)
    setAt(people.findIndex((p) => !tagOf(p)))
  }
  function typed(v: string) {
    setUser(v); setError('')
    clearTimeout(timer.current)
    const q = v.trim()
    if (!q) { askSeq.current++; showFound([]); return }
    timer.current = window.setTimeout(async () => {
      const n = ++askSeq.current
      const people = await backend.search(q).catch(() => [] as Person[])
      if (n === askSeq.current && input.current?.value.trim() === q) showFound(people)
    }, SEARCH_WAIT)
  }
  function pickPerson(p: Person) { setUser(p.username); askSeq.current++; showFound([]); input.current?.focus() }
  function keys(e: KeyboardEvent<HTMLInputElement>) {
    if (found.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      const ok = found.map((_, i) => i).filter(free)
      if (!ok.length) return
      const k = ok.indexOf(at), down = e.key === 'ArrowDown'
      setAt(ok[k < 0 ? (down ? 0 : ok.length - 1) : (k + (down ? 1 : ok.length - 1)) % ok.length]!)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (found.length && at >= 0 && free(at)) pickPerson(found[at]!)
      else void add()
    }
  }
  useEffect(() => { document.querySelector('#node-share-found .share-found-row.on')?.scrollIntoView({ block: 'nearest' }) }, [at])

  async function add() {
    const username = user.trim()
    if (busy) return
    if (!username) { input.current?.focus(); return }
    setBusy(true)
    try {
      took(await backend.add(username, role))
      setUser(''); setError(''); showFound([])
    } catch (e) {
      setError(w((e as { status?: number }).status === 404 ? 'node.errNoUser' : 'node.errFailed'))
    } finally { setBusy(false) }
  }
  async function changeRole(m: NodeMember, to: NodeRole) {
    if (to === m.role) return
    try { took(await backend.setRole(m.username, to)) } catch { toast(w('share.failed')) }
  }
  async function cross(m: NodeMember) {
    if (!(await ask({ title: w('node.removeTitle', { name: whoOf(m) }), text: w('node.removeText'), ok: w('share.remove'), danger: true }))) return
    try { took(await backend.remove(m.username)) } catch { toast(w('share.failed')) }
  }

  const self = hub.state.user
  const rows = [
    ...(self ? [{ key: `u${self.id}`, p: { id: self.id, username: self.username, name: self.name, avatar: null, color: '', twofa: false } as Person, role: null as NodeRole | null, me: true, m: undefined as NodeMember | undefined }] : []),
    ...(members ?? []).map((m) => ({ key: `u${m.id ?? m.username}`, p: m as Person, role: m.role as NodeRole | null, me: false, m })),
  ]
  const listed = found.length > 0
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent id="node-share" className="share-dialog sm:max-w-[500px]" showCloseButton={false}
        onEscapeKeyDown={(e) => { if (listed) { e.preventDefault(); askSeq.current++; showFound([]) } }}>
        <DialogHeader>
          <DialogTitle id="node-share-title">{w('node.title', { name })}</DialogTitle>
        </DialogHeader>
        <Grows when={!!members && members.length === 0} gap={14}>
          <p className="share-note">{w('node.note')}</p>
        </Grows>
        <div className="share-invite">
          <div className="share-ask">
            <Input ref={input} id="node-share-user" autoComplete="off" spellCheck={false} placeholder={w('share.username')} aria-label={w('share.username')}
              value={user} onChange={(e) => typed(e.target.value)} onKeyDown={keys} onBlur={() => window.setTimeout(() => { askSeq.current++; showFound([]) }, 100)} />
            <span className="share-role-pick">
              <Select<NodeRole> label={w('share.role')} value={role} onChange={setRole} className="share-select" options={ROLES.map((r) => ({ value: r, label: w(`role.${r}`) }))} />
            </span>
            <Button type="button" id="node-share-go" disabled={busy} onClick={() => void add()}>{w('node.add')}</Button>
          </div>
          <Grows when={listed} gap={0}>
            <ScrollArea slim className="share-found-scroll">
              <ul id="node-share-found" className="share-found">
                {found.map((p, i) => {
                  const tag = tagOf(p), q = user.trim()
                  return (
                    <li key={p.id ?? p.username} className={`share-found-row${tag ? ' taken' : ''}${i === at ? ' on' : ''}`}
                      onPointerDown={(e) => { e.preventDefault(); if (!tag) pickPerson(p) }} onPointerMove={() => { if (!tag && i !== at) setAt(i) }}>
                      <Avatar p={p} />
                      <span className="account-who">
                        <span className="account-name"><Marked text={whoOf(p)} q={q} /></span>
                        {p.name ? <span className="account-role"><Marked text={p.username} q={q} /></span> : null}
                      </span>
                      {tag ? <span className="share-found-tag">{w(`role.${tag}`)}</span> : null}
                    </li>
                  )
                })}
              </ul>
            </ScrollArea>
          </Grows>
          <AnimatePresence initial={false} mode="wait">
            <motion.p key={error} id="node-share-error" className="share-error" role={error ? 'alert' : undefined} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast}>{error}</motion.p>
          </AnimatePresence>
        </div>
        <ScrollArea slim className="share-list-scroll">
          <ul id="node-share-list">
            <AnimatePresence initial={false}>
              {rows.map((r) => (
                <motion.li key={r.key} layout="position" className="share-item" {...grows()} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={transitions.base}>
                  <div className="share-row" data-username={r.p.username}>
                    <Avatar p={r.p} />
                    <span className="account-who">
                      <span className="account-name">{whoOf(r.p)}{r.me ? <span className="share-me">{w('share.me')}</span> : null}</span>
                      {r.p.name ? <span className="account-role">{r.p.username}</span> : null}
                    </span>
                    <span className="share-role">
                      {r.me || !r.role ? <span className="share-role-name">{w('role.owner')}</span> : (
                        <Select<NodeRole> label={w('share.roleOf', { name: whoOf(r.p) })} value={r.role} onChange={(to) => void changeRole(r.m!, to)} className="share-select"
                          options={ROLES.map((x) => ({ value: x, label: w(`role.${x}`) }))} />
                      )}
                    </span>
                    {!r.me ? (
                      <Button type="button" variant="ghost" size="icon-xs" className="share-x" title={w('share.remove')} aria-label={w('share.remove')} onClick={() => void cross(r.m!)}><X /></Button>
                    ) : null}
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </ScrollArea>
        <DialogFooter className="share-foot">
          <span className="mail-gap" />
          <Button type="button" id="node-share-close" onClick={onClose}>{w('common.close')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
