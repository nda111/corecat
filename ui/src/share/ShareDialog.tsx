// The share manager (1.x's #share): who's in a root (the owner first, then the others; whoever is asked and hasn't answered yet after
// them), each with their photo or letter, their name and role. The owner invites by username (the people found as it's typed, in a list
// under the field), changes roles, lets someone go or everyone at once; a manager changes the roles of anyone but the owner; anyone but
// the owner may leave. Not shared yet, it shows this account alone, and the invite: the first one makes it a share.
import { AnimatePresence, motion } from 'motion/react'
import { X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { hub } from '@corecat/client'
import { Button } from '../components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/dialog'
import { Input } from '../components/input'
import { Select } from '../components/select'
import { transitions } from '../motion'
import { ShareError, type Member, type Person, type Role, type ShareInfo } from '@corecat/client/share'
import { fillNodes, useLive, useShareUi } from './context'
import { Avatar, Marked, Sym, whoOf } from './parts'
import type { WordKey } from './words'
import './share.css'

export type ShareRoot = { id: string; name: string; symbol: string; share?: string }
type Props = {
  open: boolean
  onClose: () => void
  root: ShareRoot
  /** the root shared from now on (asked again: the same share): its share id */
  onShare: (rootId: string) => Promise<string>
  /** leaving it (the app asks first, and leaves) */
  onLeave: (shareId: string) => Promise<void>
}

// (the server's reasons, said as the app says things)
const INVITE_ERRORS: Record<string, WordKey> = { 'no such account': 'share.errNoUser', 'that is you': 'share.errSelf', 'already in it': 'share.errMember', 'already asked': 'share.errAsked' }
const SEARCH_WAIT = 120

/** One row of the list: a member, or someone asked */
type Item = { key: string; p: Person & { me?: boolean }; role: Role; invite?: number }

export function ShareDialog({ open, onClose, root, onShare, onLeave }: Props) {
  const { config, w } = useShareUi(), live = config.live, api = live.api
  const { rows, me } = useLive()
  const row = rows.find((r) => r.root === root.id && (!root.share || r.id === root.share)) ?? null
  const [shareId, setShareId] = useState<string | null>(null)
  const [info, setInfo] = useState<ShareInfo | null>(null)
  const [user, setUser] = useState(''), [role, setRole] = useState<Role>('editor')
  const [error, setError] = useState(''), [inviting, setInviting] = useState(false)
  const seq = useRef(0), input = useRef<HTMLInputElement>(null)
  const id = root.share ?? row?.id ?? shareId

  // Opened: as it is now
  useEffect(() => {
    if (!open) return
    setUser(''); setError(''); setInfo(null); setShareId(null); setFound([])
  }, [open, root.id])
  // The share as the server has it: asked as it opens, and again whenever the account's shares change
  async function load(of = id) {
    if (!of) { setInfo(null); return }
    const n = ++seq.current
    try {
      const got = await api.info(of)
      if (n === seq.current) setInfo(got)
    } catch (e) {
      if (n === seq.current && e instanceof ShareError && e.status === 404) setInfo(null) // (no longer: as not shared)
    }
  }
  useEffect(() => { if (open) void load() }, [open, id, rows])
  const took = (got: ShareInfo) => { seq.current++; setInfo(got); void live.refreshShares() }

  const mine: Role = info ? info.role : 'owner', owner = mine === 'owner'
  const others = !!info && (info.members.length > 1 || info.invites.length > 0)
  const self = hub.state.user
  const members: Member[] = info ? info.members
    : self ? [{ id: self.id, username: self.username, name: self.name, avatar: null, color: '', twofa: false, role: 'owner', me: true }] : []
  // (keyed by who: someone asked who accepts, their row becomes theirs as a member, in place)
  const items: Item[] = [
    ...members.map((p) => ({ key: `u${p.id}`, p: { ...p, me: p.me || (me !== null && p.id === me) }, role: p.role })),
    ...(info?.invites ?? []).map((i) => ({ key: `u${i.user.id}`, p: i.user, role: i.role, invite: i.mail })),
  ]

  // ---------- whom to invite ----------
  const [found, setFound] = useState<Person[]>([]), [at, setAt] = useState(-1)
  const timer = useRef(0), askSeq = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  // (what they are in it already: a role, 'invited', or nothing)
  const tagOf = (p: Person): Role | 'invited' | '' => {
    const m = info?.members.find((x) => x.id === p.id)
    return m ? m.role : info?.invites.some((i) => i.user.id === p.id) ? 'invited' : ''
  }
  const free = (i: number) => !!found[i] && !tagOf(found[i]!)
  function showFound(people: Person[]) {
    const was = found[at]?.id
    setFound(people)
    const ok = people.map((p, i) => [p, i] as const).filter(([p]) => !tagOf(p))
    setAt((ok.find(([p]) => p.id === was) ?? ok[0])?.[1] ?? -1)
  }
  // (the share changed while the list is open: one just taken no longer picked)
  useEffect(() => { if (at >= 0 && !free(at)) setAt(-1) }, [info])
  function typed(v: string) {
    setUser(v)
    setError('')
    clearTimeout(timer.current)
    const q = v.trim()
    if (!q) { askSeq.current++; showFound([]); return }
    timer.current = window.setTimeout(async () => {
      const n = ++askSeq.current
      const people = await api.search(q, id ?? undefined).catch(() => [] as Person[])
      if (n === askSeq.current && input.current?.value.trim() === q) showFound(people)
    }, SEARCH_WAIT)
  }
  function pickPerson(p: Person) {
    setUser(p.username)
    askSeq.current++
    showFound([])
    input.current?.focus()
  }
  function keys(e: KeyboardEvent<HTMLInputElement>) {
    const listed = found.length > 0
    if (listed && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      // (from one that can be picked to the next, round the end; those in it already passed over)
      const ok = found.map((_, i) => i).filter(free)
      if (!ok.length) return
      const k = ok.indexOf(at), down = e.key === 'ArrowDown'
      const next = k < 0 ? (down ? 0 : ok.length - 1) : (k + (down ? 1 : ok.length - 1)) % ok.length
      setAt(ok[next]!)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (listed && at >= 0 && free(at)) pickPerson(found[at]!)
      else void invite()
    }
  }
  useEffect(() => { document.querySelector('#share-found .share-found-row.on')?.scrollIntoView({ block: 'nearest' }) }, [at])

  async function invite() {
    const username = user.trim()
    if (inviting) return
    if (!username) { input.current?.focus(); return }
    setInviting(true)
    try {
      // (the first invite: shared first)
      let to = id
      if (!to || !others) {
        try { to = await onShare(root.id) } catch { setError(w('share.errFailed')); return }
        setShareId(to)
      }
      const got = await api.invite(to, username, role, { name: root.name, symbol: root.symbol || '' })
      setUser('')
      setError('')
      showFound([])
      took(got)
    } catch (e) {
      setError(w((e instanceof ShareError && INVITE_ERRORS[e.detail]) || 'share.errFailed'))
    } finally {
      setInviting(false)
    }
  }

  // ---------- the list ----------
  // (its role: for the owner, a choice for each of the others, handing it on among them; for a manager, for anyone but the owner
  // (themselves too: down only), never making anyone the owner; else as words)
  const choices = (it: Item): Role[] | null => (it.invite ? null : mine === 'owner' ? (it.p.me ? null : ['manager', 'editor', 'viewer', 'owner'])
    : mine === 'manager' && it.role !== 'owner' ? ['manager', 'editor', 'viewer'] : null)
  async function changeRole(it: Item, to: Role) {
    if (!id || to === it.role || it.p.id === null) return
    if (to === 'owner' && !(await config.confirm({ title: w('share.ownerTitle', { name: whoOf(it.p) }), text: w('share.ownerText'), ok: w('share.ownerOk') }))) return
    // (a manager stepping down: told what they give up first)
    if (it.p.me && it.role === 'manager' && !(await config.confirm({ title: w('share.demoteTitle', { role: w(`role.${to}`) }), ok: w('share.demoteOk') }))) return
    try { took(await api.setRole(id, it.p.id, to)) } catch { toast(w('share.failed')) }
  }
  // (the ×: an invite taken back, or someone let go, asked first)
  async function cross(it: Item) {
    if (!id) return
    if (!it.invite && !(await config.confirm({ title: w('share.removeTitle', { name: whoOf(it.p) }), text: w('share.removeText'), ok: w('share.remove'), danger: true }))) return
    try {
      const got = it.invite ? await api.cancelInvite(id, it.invite) : it.p.id !== null ? await api.remove(id, it.p.id) : null
      if (got && 'members' in got) took(got); else { void load(); void live.refreshShares() }
    } catch { toast(w('share.failed')) }
  }
  // The owner: everyone else let go at once (each told by mail; it stays the owner's); anyone else: leaving
  async function end() {
    if (!id) return
    if (!owner) { await onLeave(id); return }
    if (!(await config.confirm({ title: w('share.removeAllTitle'), text: w('share.removeAllText'), ok: w('share.removeAll'), danger: true }))) return
    try { took(await api.end(id)) } catch { toast(w('share.failed')) }
  }

  const listed = found.length > 0
  const showEnd = !!info && (!owner || others)
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent
        id="share" className="share-dialog sm:max-w-[500px]" showCloseButton={false}
        // (Escape with the people found open: only they go)
        onEscapeKeyDown={(e) => { if (listed) { e.preventDefault(); askSeq.current++; showFound([]) } }}
      >
        <DialogHeader>
          <DialogTitle id="share-title">{fillNodes(w('share.title'), { ws: <><Sym symbol={root.symbol} /><span className="share-ws">{root.name}</span></> })}</DialogTitle>
        </DialogHeader>
        <AnimatePresence initial={false}>
          {(!info || !others) && owner && (
            <motion.p key="note" id="share-note" className="share-note" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={transitions.base}>{w('share.note')}</motion.p>
          )}
        </AnimatePresence>
        <AnimatePresence initial={false}>
          {owner && (
            <motion.div key="invite" id="share-invite" className="share-invite" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={transitions.base}>
              <div className="share-ask">
                <Input
                  ref={input} id="share-user" autoComplete="off" spellCheck={false} placeholder={w('share.username')} aria-label={w('share.username')}
                  value={user} onChange={(e) => typed(e.target.value)} onKeyDown={keys} onBlur={() => window.setTimeout(() => { askSeq.current++; showFound([]) }, 100)}
                />
                <span id="share-role" className="share-role-pick">
                  <Select<Role> label={w('share.role')} value={role} onChange={setRole} className="share-select"
                    options={(['manager', 'editor', 'viewer'] as const).map((r) => ({ value: r, label: w(`role.${r}`) }))} />
                </span>
                <Button type="button" id="share-go" disabled={inviting} onClick={() => void invite()}>{w('share.invite')}</Button>
              </div>
              <AnimatePresence initial={false}>
                {listed && (
                  <motion.ul key="found" id="share-found" className="share-found" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={transitions.base}>
                    {found.map((p, i) => {
                      const tag = tagOf(p), q = user.trim()
                      return (
                        <li
                          key={p.id ?? p.username} className={`share-found-row${tag ? ' taken' : ''}${i === at ? ' on' : ''}`}
                          // (pressed: picked, the field keeping the focus; the pointer over one picks it, as the arrows do)
                          onPointerDown={(e) => { e.preventDefault(); if (!tag) pickPerson(p) }}
                          onPointerMove={() => { if (!tag && i !== at) setAt(i) }}
                        >
                          <Avatar p={p} />
                          <span className="account-who">
                            <span className="account-name"><Marked text={whoOf(p)} q={q} /></span>
                            {p.name ? <span className="account-role"><Marked text={p.username} q={q} /></span> : null}
                          </span>
                          {tag ? <span className="share-found-tag">{w(tag === 'invited' ? 'share.chipInvited' : `role.${tag}`)}</span> : null}
                        </li>
                      )
                    })}
                  </motion.ul>
                )}
              </AnimatePresence>
              <AnimatePresence initial={false} mode="wait">
                <motion.p key={error} id="share-error" className="share-error" role={error ? 'alert' : undefined} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast}>{error}</motion.p>
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
        <ul id="share-list">
          <AnimatePresence initial={false}>
            {items.map((it) => {
              const can = choices(it)
              return (
                <motion.li
                  key={it.key} layout="position" className={`share-row${it.invite ? ' pending' : ''}`}
                  initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0, marginTop: 0 }} transition={transitions.base}
                >
                  <Avatar p={it.p} />
                  <span className="account-who">
                    <span className="account-name">{whoOf(it.p)}{it.p.me ? <span className="share-me">{w('share.me')}</span> : null}</span>
                    {it.p.name || it.invite ? (
                      <span className="account-role">{[it.p.name ? it.p.username : '', it.invite ? w('share.invited', { role: w(`role.${it.role}`) }) : ''].filter(Boolean).join(' · ')}</span>
                    ) : null}
                  </span>
                  <span className="share-role">
                    {it.invite ? null : can ? (
                      <Select<Role> label={w('share.roleOf', { name: whoOf(it.p) })} value={it.role} onChange={(to) => void changeRole(it, to)} className="share-select"
                        options={can.map((r) => ({ value: r, label: w(`role.${r}`) }))} />
                    ) : <span className="share-role-name">{w(`role.${it.role}`)}</span>}
                  </span>
                  {owner && !it.p.me ? (
                    <Button type="button" variant="ghost" size="icon-xs" className="share-x" title={w(it.invite ? 'share.cancelInvite' : 'share.remove')} aria-label={w(it.invite ? 'share.cancelInvite' : 'share.remove')} onClick={() => void cross(it)}><X /></Button>
                  ) : null}
                </motion.li>
              )
            })}
          </AnimatePresence>
        </ul>
        <DialogFooter className="share-foot">
          <Button type="button" variant="outline" id="share-end" className={`share-danger${showEnd ? '' : ' gone'}`} disabled={!showEnd} aria-hidden={!showEnd} onClick={() => void end()}>
            {w(owner ? 'share.removeAll' : 'share.leave')}
          </Button>
          <span className="mail-gap" />
          <Button type="button" id="share-close" onClick={onClose}>{w('common.close')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
