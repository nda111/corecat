// The sharing dialogs against a server kept in the page (no hub): people to find, invites that come in at once, mail.
import { useMemo, useState } from 'react'
import { createShareLive, shareApi, type Call, type Mail, type Person, type ShareInfo } from '@corecat/client/share'
import { Button } from '../src/components/button'
import { Dialog, DialogContent, DialogTitle } from '../src/components/dialog'
import { MailboxDialog, MailButton, NodeShareDialog, ShareDialog, ShareUiProvider, type ShareUiConfig } from '../src/share'

const person = (id: number, username: string, name: string, color: string): Person => ({ id, username, name, avatar: null, color, twofa: false })
const PEOPLE = [person(2, 'ann', 'Ann Lee', 'teal'), person(3, 'bob', 'Bob Kim', 'amber'), person(4, 'cat', 'Cat Park', 'rose'), person(5, 'dan', '', 'sky')]
const ME = { ...person(1, 'me', 'Me', 'violet'), role: 'owner' as const, me: true }

function fakeServer(): Call {
  let info: ShareInfo | null = null, mailId = 100
  const mail: Mail[] = [{
    id: 99, kind: 'app', from: PEOPLE[0]!, share: null, root: { name: '', symbol: '' }, workspace: { name: '', symbol: '' }, role: null, answer: null,
    at: Date.now() / 1000 - 60, answered_at: null, seen: null, body: { works: [{ title: 'Cats and their ways' }, { title: 'On dogs' }] }, note: 'The two papers I mentioned.', via: 'askcat',
  }, ...Array.from({ length: 14 }, (_, i): Mail => ({
    id: i + 1, kind: i % 3 ? 'reply' : 'invite', from: PEOPLE[i % 4]!, share: 's1', workspace: { name: `Plans ${i + 1}`, symbol: '📁' },
    role: 'editor', answer: i % 3 ? 'accepted' : null, at: Date.now() / 1000 - i * 3600, answered_at: null, seen: null,
  }))]
  // (?mail=few: three that can all be deleted, to see the mailbox empty)
  if (new URLSearchParams(location.search).get('mail') === 'few') mail.splice(0, mail.length, ...mail.filter((m) => m.kind === 'reply').slice(0, 3))
  const ok = (body: unknown) => Promise.resolve({ status: 200, body })
  return async (method, path, body) => {
    const b = body as Record<string, string>
    if (path.startsWith('/api/core/users/search')) {
      const q = new URL(path, 'http://x').searchParams.get('q')!.toLowerCase()
      return ok({ users: PEOPLE.filter((p) => p.username.includes(q) || p.name.toLowerCase().includes(q)) })
    }
    if (path.endsWith('/sync/shares') && method === 'POST') { info ??= { id: 's1', root: b.root!, role: 'owner', members: [ME], invites: [] }; return ok({ id: 's1', created: true }) }
    if (path.endsWith('/invites') && method === 'POST') {
      const user = PEOPLE.find((p) => p.username === b.username)
      if (!user) return { status: 404, body: { detail: 'no such account' } }
      info = { ...info!, invites: [...info!.invites, { mail: ++mailId, role: b.role as 'editor', at: Date.now() / 1000, user }] }
      return ok(info)
    }
    if (path.includes('/invites/') && method === 'DELETE') { const m = +path.split('/').pop()!; info = { ...info!, invites: info!.invites.filter((i) => i.mail !== m) }; return ok(info) }
    if (path.endsWith('/end')) { info = { ...info!, members: [ME], invites: [] }; return ok(info) }
    if (/\/shares\/s1$/.test(path)) return info ? ok(info) : { status: 404, body: {} }
    if (path.endsWith('/shares')) return ok({ shares: [] })
    if (path.endsWith('/mail')) return ok({ mail, asking: mail.filter((m) => !m.answer && m.kind !== 'reply').length })
    if (path.endsWith('/mail/seen')) return ok({ ok: true })
    if (path.endsWith('/mail/delete')) { const ids = (body as { ids: number[] }).ids; mail.splice(0, mail.length, ...mail.filter((m) => !ids.includes(m.id))); return ok({ ids }) }
    if (/\/mail\/\d+\/answer$/.test(path)) {
      const m = mail.find((x) => x.id === +path.split('/').at(-2)!)!
      Object.assign(m, { answer: (body as { answer?: string }).answer ?? ((body as { accept?: boolean }).accept ? 'accepted' : 'declined'), answered_at: Date.now() / 1000 })
      return ok(m)
    }
    return { status: 404, body: {} }
  }
}

export function Sharing() {
  const [open, setOpen] = useState<'' | 'share' | 'mail'>('')
  const config = useMemo<ShareUiConfig>(() => {
    const live = createShareLive(shareApi('demo', fakeServer()))
    // (no hub here: on, as account 1, by hand)
    ;(live as unknown as { start(): void }).start = () => {}
    void live.api.mail().then((box) => live.patchMail(() => box.mail, box.asking))
    // (bibcat's way: its things are collections; its own mail carries references, added as the person chooses)
    return {
      live, lang: 'en', nouns: { root: 'collection', roots: 'collections' },
      appMail: (m) => {
        const n = (m.body as { works?: unknown[] } | undefined)?.works?.length ?? 0
        return { text: <><b>{m.from.name || m.from.username}</b> sent you {n} reference{n === 1 ? '' : 's'}</>, act: { label: 'Add', run: async () => 'added' }, done: () => 'Added' }
      },
    }
  }, [])
  return (
    <ShareUiProvider config={config}>
      <Button id="open-share" variant="outline" onClick={() => setOpen('share')}>Share…</Button>
      <Button id="open-mail" variant="outline" onClick={() => { void config.live.api.mail().then((box) => config.live.patchMail(() => box.mail)); setOpen('mail') }}>Mailbox…</Button>
      <ShareDialog open={open === 'share'} onClose={() => setOpen('')} root={{ id: 'r1', name: 'Plans', symbol: '📁' }} onShare={async () => (await config.live.api.create('r1', {})).id} onLeave={async () => {}} />
      <MailButton onOpen={() => setOpen('mail')} className="gap-2" />
      <MailboxDialog open={open === 'mail'} onClose={() => setOpen('')} />
    </ShareUiProvider>
  )
}

// A file or folder of the server's storage shared (NodeShareDialog): the same people, kept in the page
export function NodeSharing() {
  const [open, setOpen] = useState(false)
  const backend = useMemo(() => {
    let members: (Person & { role: 'viewer' | 'editor' })[] = []
    const later = <T,>(x: T) => new Promise<T>((r) => setTimeout(() => r(x), 120))
    return {
      list: () => later(members),
      add: (username: string, role: 'viewer' | 'editor') => {
        const p = PEOPLE.find((x) => x.username === username)
        if (!p) return Promise.reject(Object.assign(new Error('no such account'), { status: 404 }))
        members = [...members.filter((m) => m.username !== username), { ...p, role }]
        return later(members)
      },
      setRole: (username: string, role: 'viewer' | 'editor') => { members = members.map((m) => (m.username === username ? { ...m, role } : m)); return later(members) },
      remove: (username: string) => { members = members.filter((m) => m.username !== username); return later(members) },
      search: (q: string) => later(PEOPLE.filter((p) => p.username.includes(q.toLowerCase()) || p.name.toLowerCase().includes(q.toLowerCase()))),
    }
  }, [])
  const lang = new URLSearchParams(location.search).get('lang') === 'ko' ? 'ko' : 'en'
  return (
    <>
      <Button variant="outline" id="demo-node-share" onClick={() => setOpen(true)}>Share a file</Button>
      <NodeShareDialog open={open} onClose={() => setOpen(false)} name={open ? "Holiday photos" : ""} lang={lang} backend={backend} />
    </>
  )
}

// (a dialog whose text field has its own autoFocus, drawn a moment after it opens (as bibcat's Add): on a touch screen, still no keyboard)
export function LateField() {
  const [open, setOpen] = useState(false), [late, setLate] = useState(false)
  return (
    <>
      <Button variant="outline" id="demo-late-open" onClick={() => { setOpen(true); setLate(false); setTimeout(() => setLate(true), 120) }}>A field drawn late</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent id="late-dialog">
          <DialogTitle>Add</DialogTitle>
          <input autoFocus id="late-now" className="rounded border px-2 py-1" placeholder="at once" />
          {late && <textarea autoFocus id="late-field" className="rounded border px-2 py-1" placeholder="a moment later" />}
        </DialogContent>
      </Dialog>
    </>
  )
}
