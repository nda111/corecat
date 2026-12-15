// The account's shares and mailbox as the page shows them, kept up to date: asked again whenever the server says they changed ('shares',
// 'mail' on the bus), and as the connection comes and goes. Every page of the app has its own (each has the hub's iframe).
//
//   const live = createShareLive(shareApi('tabcat'))
//   live.start()                     once the hub's there
//   live.get(), live.on(fn)             (React: useShareLive(live) in @corecat/ui/share)
import { hub } from '../app'
import type { Mail, ShareApi, ShareRow } from './api'

export type LiveState = {
  /** connected to a server, as an account */
  on: boolean
  /** the account's id (to tell "me" in lists) */
  me: number | null
  rows: ShareRow[]
  mail: Mail[]
  /** mail not read yet, and invites not answered yet (the badge) */
  asking: number
  /** the mailbox was asked at least once */
  mailLoaded: boolean
}

export function createShareLive(api: ShareApi) {
  let state: LiveState = { on: false, me: null, rows: [], mail: [], asking: 0, mailLoaded: false }
  const listeners = new Set<() => void>()
  const set = (patch: Partial<LiveState>) => { state = { ...state, ...patch }; listeners.forEach((f) => f()) }
  let seqRows = 0, seqMail = 0, tRows = 0, tMail = 0, started = false

  async function refreshShares() {
    if (!state.on) return
    const n = ++seqRows
    try {
      const rows = await api.list()
      if (n === seqRows && state.on) {
        const key = (l: ShareRow[]) => JSON.stringify(l)
        if (key(rows) !== key(state.rows)) set({ rows })
      }
    } catch { /* (asked again at the next change) */ }
  }
  async function refreshMail() {
    if (!state.on) return
    const n = ++seqMail
    try {
      const box = await api.mail()
      if (n === seqMail && state.on) set({ mail: box.mail, asking: box.asking, mailLoaded: true })
    } catch { /* (as above) */ }
  }
  const later = (which: 'rows' | 'mail', ms = 250) => {
    if (which === 'rows') { clearTimeout(tRows); tRows = window.setTimeout(() => void refreshShares(), ms) }
    else { clearTimeout(tMail); tMail = window.setTimeout(() => void refreshMail(), ms) }
  }
  let open = false
  function follow() {
    const s = hub.state, back = s.bus === 'open' && !open // (open again: not each 'change' while it is, as one comes of a failed question too)
    open = s.bus === 'open'
    const on = !!(s.server && s.user)
    const me = s.user?.id ?? null
    if (on !== state.on || me !== state.me) {
      set({ on, me, ...(on && me === state.me ? {} : { rows: [], mail: [], asking: 0, mailLoaded: false }) })
      if (on) { void refreshShares(); void refreshMail() }
    } else if (on && back) { later('rows'); later('mail') } // (the bus back: what was missed)
  }

  return {
    /** Followed from now on (the hub looked for first) */
    start() {
      if (started) return
      started = true
      hub.on('change', follow)
      hub.on('server', (kind) => { if (kind === 'shares') later('rows'); if (kind === 'mail') later('mail') })
      hub.on('reset', () => { later('rows'); later('mail') })
      follow()
    },
    get: () => state,
    on(fn: () => void) { listeners.add(fn); return () => void listeners.delete(fn) },
    refreshShares, refreshMail,
    /** Mail changed here (answered, read, deleted): shown so at once, before the server's word */
    patchMail(f: (mail: Mail[]) => Mail[], asking?: number) { set({ mail: f(state.mail), ...(asking !== undefined && { asking }) }) },
    /** The share of root `root` (and share id `share`, if it's known), as the list has it */
    rowOf(root: string, share?: string) { return state.rows.find((r) => r.root === root && (!share || r.id === share)) ?? null },
    api,
  }
}
export type ShareLive = ReturnType<typeof createShareLive>

