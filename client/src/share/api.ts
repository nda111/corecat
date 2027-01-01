// Shared data and the mailbox, as the server has them (corecat's server/corecat/routes/shares.py, mounted for each app with sync=True under
// /api/<app>/): what one asks of it, typed. Nothing here knows the app's data; `app` says whose shares and mailbox these are.
//
//   const s = shareApi('tabcat')
//   await s.list()                         the account's shares (each: its root, what the account may do, how many are in it, its owner)
//   await s.info(id)                       who's in one and as what, and who's asked
//   await s.create(root, body, { name })   one of the account's roots shared from now on (body: the share's whole data, in the app's
//                                          form; name, symbol: what mail about it calls it)
//   await s.about(id, { name })            its root renamed (or its symbol changed): mail calls it so
//   await s.sendMail('ann', body, note)    the app's own mail to another account (what it carries: the app's)
//   await s.invite(id, 'ann', 'editor')    asked by mail
//   await s.mail()                         the mailbox, newest first ({ mail, asking })
import { hub } from '../app'

export type Role = 'owner' | 'manager' | 'editor' | 'viewer'
export const ROLES: Role[] = ['owner', 'manager', 'editor', 'viewer']
/** May change the shared data */
export const canEdit = (r: Role | null | undefined) => r === 'owner' || r === 'manager' || r === 'editor'

/** Someone, as another account sees them (no admin, no last seen) */
export type Person = { id: number | null; username: string; name: string; avatar: string | null; color: string; twofa: boolean }
export type Member = Person & { role: Role; me: boolean }
export type Invite = { mail: number; role: Role; at: number; user: Person }
/** One share as its members see it */
export type ShareInfo = { id: string; root: string; role: Role; members: Member[]; invites: Invite[] }
/** One of the account's shares, in the list (`members`, `invited`: how many) */
export type ShareRow = { id: string; root: string; /** its root's name and symbol as last changed (for the mailbox and tooltips, without its data) */ name?: string; symbol?: string; role: Role; members: number; invited: number; owner: { name: string; username: string } | null }
/** For the sync: which shares, and how far each has come */
export type ShareRef = { id: string; root: string; role: Role; head?: number }

/** ('app': the app's own mail, what it carries in `body`, with the sender's `note`: 1.3.0) */
export type MailKind = 'invite' | 'reply' | 'removed' | 'left' | 'app'
export type Mail = {
  id: number; kind: MailKind; from: Person; share: string | null
  /** the root it's about, named as it was (the share may be gone; a server before 1.3.0 says only `workspace`) */
  root?: { name: string; symbol: string }
  /** the same as `root` (its name before 1.3.0) */
  workspace: { name: string; symbol: string }
  /** an invite's, a reply's: 'accepted' | 'declined'. The app's mail: the app's word for what was done with it ('added', say) */
  role: Role | null; answer: string | null; at: number; answered_at: number | null; seen: number | null
  /** the app's mail: what it carries, and the sender's note */
  body?: unknown; note?: string
  /** the app's mail written on the sender's word by another app (1.11.0): 'askcat', for mail a model wrote */
  via?: string
}
export type Mailbox = { mail: Mail[]; asking: number }

/** An answer that isn't a yes: its status, and the server's word for why (`detail`) */
export class ShareError extends Error {
  constructor(public status: number, public detail: string, message: string) { super(message) }
}

export type Call = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: unknown }>

export function shareApi(app: string, call: Call = (m, p, b, h) => hub.api(m, p, b, h)) {
  async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await call(method, path, body)
    if (r.status >= 400) {
      const detail = (r.body as { detail?: unknown } | null)?.detail
      throw new ShareError(r.status, typeof detail === 'string' ? detail : '', `${method} ${path}: ${r.status}`)
    }
    return r.body as T
  }
  const a = `/api/${app}`
  return {
    app,
    // ---------- shares ----------
    list: () => ask<{ shares: ShareRow[] }>('GET', `${a}/shares`).then((r) => r.shares),
    info: (id: string) => ask<ShareInfo>('GET', `${a}/shares/${id}`),
    /** For the sync: the shares the account is in */
    refs: () => ask<{ shares: ShareRef[] }>('GET', `${a}/sync/shares`).then((r) => r.shares),
    /** `root` shared from now on: `body` is the share's data as it starts (its one root). Asked again for the same root: the same share */
    create: (root: string, body: unknown, named: { name?: string; symbol?: string } = {}) => ask<{ id: string; created: boolean }>('POST', `${a}/sync/shares`, { root, body, ...named }),
    /** Its root renamed, or its symbol changed (an owner or an editor): mail about it calls it so */
    about: (id: string, named: { name?: string; symbol?: string }) => ask<{ ok: true }>('PUT', `${a}/sync/shares/${id}/about`, named),
    invite: (id: string, username: string, role: Role, named: { name?: string; symbol?: string } = {}) =>
      ask<ShareInfo>('POST', `${a}/shares/${id}/invites`, { username, role, ...named }),
    cancelInvite: (id: string, mail: number) => ask<ShareInfo>('DELETE', `${a}/shares/${id}/invites/${mail}`),
    setRole: (id: string, user: number, role: Role) => ask<ShareInfo>('PUT', `${a}/shares/${id}/members/${user}`, { role }),
    /** The owner lets someone go; anyone else, `user` themselves: leaving */
    remove: (id: string, user: number) => ask<ShareInfo | { ok: true }>('DELETE', `${a}/shares/${id}/members/${user}`),
    /** The owner: deleted for everyone. Anyone else: leaving */
    drop: (id: string) => ask<{ ok: true }>('DELETE', `${a}/sync/shares/${id}`),
    /** The owner stops sharing it: everyone else let go, invites taken back; still the owner's (a share with them alone) */
    end: (id: string) => ask<ShareInfo>('POST', `${a}/shares/${id}/end`),
    // ---------- the mailbox ----------
    mail: () => ask<Mailbox>('GET', `${a}/mail`),
    seen: (ids: number[]) => ask<{ ok: true }>('POST', `${a}/mail/seen`, { ids }),
    answer: (id: number, accept: boolean) => ask<Mail>('POST', `${a}/mail/${id}/answer`, { accept }),
    /** The app's own mail to another account (by username): `body`, what it carries; `note`, a few words from the sender */
    sendMail: (to: string, body: unknown, note = '') => ask<{ ok: true; id: number; to: Person }>('POST', `${a}/mail/send`, { to, body, note }),
    /** The app's own mail, answered: what was done with it, in the app's word ('added', say) */
    answerMail: (id: number, word: string) => ask<Mail>('POST', `${a}/mail/${id}/answer`, { answer: word }),
    deleteMail: (ids: number[]) => ask<{ ids: number[] }>('POST', `${a}/mail/delete`, { ids }),
    restoreMail: (ids: number[]) => ask<{ ids: number[] }>('POST', `${a}/mail/restore`, { ids }),
    // ---------- people ----------
    /** Accounts to invite, the closest first (username or name; Korean letter by letter and by initials too); not oneself */
    /** accounts to ask; with `share`, each says if they're in it already (`in`: a role, or 'invited') */
    search: (q: string, share?: string) => ask<{ users: (Person & { in?: Role | 'invited' })[] }>('GET', `/api/core/users/search?${new URLSearchParams({ q, ...(share && { share }) })}`).then((r) => r.users),
  }
}
export type ShareApi = ReturnType<typeof shareApi>

/** Someone's photo, as an address the page can show (fetched through the hub, kept); null: none */
const photos = new Map<string, Promise<string | null>>()
export function photoOf(p: { avatar: string | null } | null | undefined): Promise<string | null> {
  if (!p?.avatar) return Promise.resolve(null)
  if (!photos.has(p.avatar)) photos.set(p.avatar, hub.download(p.avatar).then((r) => (r.status < 300 && r.body instanceof Blob ? URL.createObjectURL(r.body) : null), () => null))
  return photos.get(p.avatar)!
}
