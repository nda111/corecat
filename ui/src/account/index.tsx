// The account, as every CSW Studio app has it (tabcat's, pdfcat's and bibcat's Account.tsx, made one): the button (shown once the hub is
// there: the account's name and photo when connected, a dot on it when the sync or the server is in trouble; "Account" when not) and
// its dialog: who, which server, how the sync is going, why the server can't be reached (and how to allow it), the vault password,
// connecting, and switching account or disconnecting (the hub's, for every app at once). What's the app's own (its words for what
// connecting gives, its logo, what it keeps aside: KeptAside) comes in through props.
//
//   <AccountDialog open onClose conn={useConn()} lang="ko" logo={<Logo />} intro="…" photo={photo} onConnect={connect}
//     hubName={hubName()} manageUrl={manageUrl()} onAskAgain={() => sync.askAgain()}>
//     <KeptAside … />                                   (shown in it, below the rest)
//   </AccountDialog>
//   <AccountButton conn={useConn()} lang="ko" photo={photo} onOpen={…} />   (its icon as big as the app's others: --side-icon)
//   <ConfirmHost lang="ko" />                         (disconnecting is asked there, unless the app gives `confirm`)
//
// `conn` is the app's view of the hub (its hub.ts): `loaded` (the hub was looked for), the hub's state, the account (GET /api/core/me)
// and the sync's status ('waiting': the first-connect question put off: createSync's LATER).
import { AlertTriangle, Check, CloudOff, HardDrive, KeyRound, LogOut, Server, Shield, User, UserRoundCog } from 'lucide-react'
import { useEffect, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react'
import { accountPage, hub, type HubState } from '@corecat/client'
import type { SyncStatus } from '@corecat/client/sync'
import { cn } from 'cn'
import { Avatar as Circle } from '../components/avatar'
import { Button } from '../components/button'
import { CrossFade } from '../components/cross-fade'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/dialog'
import { Spinner } from '../components/spinner'
import { confirm as corecatConfirm, type ConfirmAsk } from '../components/confirm'

export type AccountMe = { id: number; username: string; name: string; avatar: string | null; color?: string; admin?: boolean }
export type AccountConn = { loaded: boolean; hub: HubState; me: AccountMe | null; sync?: SyncStatus }
export type AccountLang = 'en' | 'ko'

const WORDS = {
  en: {
    account: 'Account', close: 'Close', connect: 'Connect to a server',
    noHub: 'The connection service ({hub}) can’t be reached now: {app} works in this browser alone until it can.',
    server: 'Server', yours: 'Your account', admin: 'Server admin', switch: 'Switch account', disconnect: 'Disconnect',
    disconnectTitle: 'Disconnect from {server}?', disconnectText: 'Every CSW Studio app in this browser lets go of the server. Your data stays on the server.',
    cancel: 'Cancel', vault: 'Vault password',
    off: 'Not syncing', synced: 'Synced', sending: 'Syncing…', offline: 'Offline: changes made here wait, and go once the server can be reached',
    waiting: 'This browser’s data isn’t with your account’s yet', choose: 'Choose now',
    localNetwork: 'Chrome needs your permission for this page to reach your server, which is on your local network (or tailnet). Click the icon at the left of the address bar, turn on “Local network access”, then reload the page.',
    unreachable: 'Your server can’t be reached now. Changes made here wait, and go once it’s back.',
    problem: 'Your server can’t be asked now ({why}).',
    storage: 'Storage', storageUsed: '{used} of {quota}', storageUsedNoLimit: '{used} used', storageTrash: '{n} in the trash',
    storageUploading: 'Uploading {n}…', storageAllUp: 'Everything is on the server',
  },
  ko: {
    account: '계정', close: '닫기', connect: '서버에 연결',
    noHub: '연결 서비스({hub})에 지금 닿을 수 없어요. 닿을 때까지 {app}은 이 브라우저에서만 동작해요.',
    server: '서버', yours: '내 계정', admin: '서버 관리', switch: '계정 바꾸기', disconnect: '연결 끊기',
    disconnectTitle: '{server}와 연결을 끊을까요?', disconnectText: '이 브라우저의 모든 CSW Studio 앱이 서버와 연결을 끊어요. 데이터는 서버에 남아 있어요.',
    cancel: '취소', vault: '보관함 암호',
    off: '동기화 안 함', synced: '동기화됨', sending: '동기화 중…', offline: '오프라인: 여기서 바꾼 것은 기다렸다가 서버에 닿으면 보내요',
    waiting: '이 브라우저의 데이터를 아직 계정과 맞추지 않았어요', choose: '지금 정하기',
    localNetwork: '이 페이지가 로컬 네트워크(또는 tailnet)에 있는 서버에 닿으려면 크롬의 허락이 필요해요. 주소창 왼쪽의 아이콘을 눌러 “로컬 네트워크 접근”을 켠 뒤 페이지를 새로 고쳐 주세요.',
    unreachable: '지금 서버에 닿을 수 없어요. 여기서 바꾼 것은 기다렸다가 서버가 돌아오면 보내요.',
    problem: '지금 서버에 물을 수 없어요({why}).',
    storage: '저장 공간', storageUsed: '{quota} 중 {used}', storageUsedNoLimit: '{used} 사용', storageTrash: '휴지통에 {n}개',
    storageUploading: '{n}개 올리는 중…', storageAllUp: '모두 서버에 있어요',
  },
} as const
export type AccountWordKey = keyof typeof WORDS.en
export type AccountWords = Partial<Record<AccountWordKey, string>>
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m)
const wordsOf = (lang: AccountLang, words?: AccountWords) => (key: AccountWordKey, v: Record<string, string> = {}) =>
  fill(words?.[key] ?? WORDS[lang]?.[key] ?? WORDS.en[key], v)

const hostOf = (server: string | null) => { try { return new URL(server ?? '').host } catch { return server ?? '' } }
const nameOf = (c: AccountConn) => c.me?.name || c.me?.username || c.hub.user?.name || c.hub.user?.username || ''

/** The account's photo (`photo`: as an address the page can show, fetched through the hub), else its first letter in its colour */
function Photo({ me, name, size, photo, className }: { me: AccountMe | null; name: string; size: number; photo: (me: AccountMe | null) => Promise<string | null>; className?: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => { let on = true; void photo(me).then((s) => on && setSrc(s), () => {}); return () => { on = false } }, [me?.avatar])
  return <Circle name={name} color={me?.color} src={src} size={size} className={className} />
}

// Switching account and disconnecting are the hub's (for every app at once). A hub from before it could do them doesn't answer them:
// then its own page.
async function leaveBy(how: () => Promise<unknown>, manageUrl: string, before?: BeforeLeaving, going?: () => void) {
  // (the app's own first, waited for: what isn't saved put aside, a tab marked as connecting; what it gives back undoes it if the hub
  // can't. false, or failed: the account stays)
  let undo: unknown
  try { undo = await before?.() } catch (e) { console.error(e); return }
  if (undo === false) return
  going?.()
  try { await how() } catch { if (typeof undo === 'function') undo(); window.open(manageUrl, '_blank', 'noopener') }
}
/** The app's own before the account leaves this page: waited for. false, or a rejection: the account stays (the app says why). A
 *  function given back is called if the hub couldn't do it */
export type BeforeLeaving = () => void | boolean | (() => void) | Promise<void | boolean | (() => void)>

/** Off to a server's page (a new tab; or this one, switching account): the dialog gone at once, not closing as it does (a hidden tab
 *  holds its animation back, and it'd play when the person comes back; back from switching, the page as it was left, the dialog shrinking) */
function closeAtOnce(e: { currentTarget: Element }, close: () => void) {
  const box = e.currentTarget.closest<HTMLElement>('[role=dialog]'), shade = box?.previousElementSibling
  for (const el of [box, shade]) if (el instanceof HTMLElement) el.style.animation = 'none'
  close()
}

/** The sync or the server in trouble (a dot on the button) */
const trouble = (c: AccountConn) => !!c.hub.server && (c.sync === 'offline' || c.sync === 'waiting' || !!c.hub.problem)

export type AccountDialogProps = {
  open: boolean
  onClose: () => void
  conn: AccountConn
  lang: AccountLang
  /** the app's name, in the words ("tabcat") */
  app: string
  /** the app's logo, beside the title */
  logo?: ReactNode
  /** what connecting gives, in the app's words (shown before connecting, and read out as the dialog's description) */
  intro: string
  photo: (me: AccountMe | null) => Promise<string | null>
  /** to the hub's page to connect (the app's: it notes that this tab is connecting, say) */
  onConnect: () => void
  /** the hub's address as a person reads it (hubcat.ghyeok.com, or a server's own site's) */
  hubName: string
  /** the hub's own page for the connection (where a hub too old to switch or disconnect itself sends the person) */
  manageUrl: string
  /** just before going to switch account: what isn't saved put aside while the vault's key is still in this page, the tab marked as
   *  connecting so the page come back to waits for the data. Waited for */
  onSwitch?: BeforeLeaving
  /** the same, just before disconnecting (once the person has said yes) */
  onDisconnect?: BeforeLeaving
  /** the first-connect question put off (sync 'waiting'): asked again ("Choose now"); none: no button */
  onAskAgain?: () => void
  /** shown with the sync (none: no sync line) */
  sync?: boolean
  /** an app over the server's storage, with no sync of its own (the files app): what's kept there, in the sync's place. Bytes; quota
   *  -1: none; `uploading`: files on their way up from this page */
  storage?: { used: number; quota: number; trashed?: number; uploading?: number }
  /** how disconnecting is asked once more (default: corecat's confirm, in the page's ConfirmHost) */
  confirm?: (o: ConfirmAsk) => Promise<boolean>
  words?: AccountWords
  id?: string
  className?: string
  /** below the rest, connected or not: the app's own (KeptAside, say) */
  children?: ReactNode
}

function Body(p: AccountDialogProps) {
  const { conn: c, onClose } = p
  const w = wordsOf(p.lang, p.words)
  const [leaving, setLeaving] = useState(false)
  if (!c.loaded) return <div className="grid place-items-center py-6"><Spinner /></div>
  if (!c.hub.hub) return <><p id="account-nohub" className="text-muted-foreground text-sm leading-relaxed break-keep">{w('noHub', { hub: p.hubName, app: p.app })}</p>{p.children}</>
  if (!c.hub.server) return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm leading-relaxed break-keep">{p.intro}</p>
      <Button id="account-connect" className="self-start" onClick={p.onConnect}><Server />{w('connect')}</Button>
      {p.children}
    </div>
  )
  const name = nameOf(c), username = c.me?.username ?? c.hub.user?.username ?? '', server = c.hub.server
  const s = c.sync ?? 'off', vault = accountPage('vault')
  const problem = c.hub.problem
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 rounded-lg border p-3">
        <Photo me={c.me} name={name} size={44} photo={p.photo} />
        <span className="flex min-w-0 grow flex-col">
          <span id="account-name" className="truncate font-medium">{name}</span>
          {username !== name && <span className="text-muted-foreground truncate text-xs">{username}</span>}
        </span>
        {/* (the server's pages open in a new tab; this dialog goes behind them, at once) */}
        {c.me?.admin && <Button asChild variant="ghost" size="icon" title={w('admin')} aria-label={w('admin')}><a id="account-admin" href={`${server}/admin`} target="_blank" rel="noopener" onClick={(e) => closeAtOnce(e, onClose)}><Shield /></a></Button>}
        <Button asChild variant="ghost" size="icon" title={w('yours')} aria-label={w('yours')}><a id="account-yours" href={`${server}/account`} target="_blank" rel="noopener" onClick={(e) => closeAtOnce(e, onClose)}><User /></a></Button>
      </div>
      <div className="text-muted-foreground flex items-center gap-2 text-sm"><Server className="size-4" /><span>{w('server')}</span><span id="account-server" className="text-foreground grow truncate text-right">{hostOf(server)}</span></div>
      {p.sync && (
        <div id="account-sync" data-sync={s} className="text-muted-foreground flex min-h-8 items-center gap-2 text-sm [&_svg]:size-4">
          <span className="grid shrink-0 place-items-center">{s === 'synced' ? <Check /> : s === 'sending' ? <Spinner className="size-4" /> : s === 'waiting' ? <AlertTriangle /> : <CloudOff />}</span>
          <CrossFade of={s} className="relative grow">{w(s)}</CrossFade>
          {s === 'waiting' && p.onAskAgain && <Button size="sm" variant="outline" id="account-choose" onClick={() => { onClose(); p.onAskAgain!() }}>{w('choose')}</Button>}
        </div>
      )}
      {p.storage && !p.sync && <StorageLine s={p.storage} w={w} lang={p.lang} />}
      {/* (the vault password, changed or started anew on the account's page: one vault for every app) */}
      {vault && <Button asChild variant="outline" size="sm" className="self-start"><a id="account-vault" href={vault} target="_blank" rel="noopener" onClick={(e) => closeAtOnce(e, onClose)}><KeyRound />{w('vault')}</a></Button>}
      {problem && (
        <p className="text-destructive flex items-start gap-2 text-sm leading-relaxed break-keep" role="alert" data-reason={problem}>
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {problem === 'local-network' ? w('localNetwork') : problem === 'unreachable' || problem === 'timeout' ? w('unreachable') : w('problem', { why: problem })}
        </p>
      )}
      {p.children}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" id="account-switch" disabled={leaving} onClick={(e) => {
          const at = { currentTarget: e.currentTarget as Element }
          setLeaving(true)
          void leaveBy(() => hub.switchAccount(), p.manageUrl, p.onSwitch, () => closeAtOnce(at, onClose)).finally(() => setLeaving(false))
        }}><UserRoundCog />{w('switch')}</Button>
        {/* (asked once more: every app lets go) */}
        <Button type="button" variant="ghost" size="sm" id="account-disconnect" disabled={leaving} className="text-destructive" onClick={async () => {
          const ask = p.confirm ?? corecatConfirm
          if (await ask({ title: w('disconnectTitle', { server: hostOf(server) }), text: w('disconnectText'), ok: w('disconnect'), cancel: w('cancel'), danger: true })) { setLeaving(true); void leaveBy(() => hub.disconnect(), p.manageUrl, p.onDisconnect).finally(() => setLeaving(false)) }
        }}><LogOut />{w('disconnect')}</Button>
      </div>
    </div>
  )
}

/** The account's dialog */
export function AccountDialog(p: AccountDialogProps) {
  const w = wordsOf(p.lang, p.words)
  return (
    <Dialog open={p.open} onOpenChange={(now) => { if (!now) p.onClose() }}>
      <DialogContent id={p.id ?? 'account'} showCloseButton={false} className={cn('sm:max-w-md', p.className)}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">{p.logo}{w('account')}</DialogTitle>
          <DialogDescription className="sr-only">{p.intro}</DialogDescription>
        </DialogHeader>
        <Body {...p} />
        <DialogFooter><Button id="account-close" onClick={p.onClose}>{w('close')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** What a sidebar row of the app's own takes: its attributes on the button (`data-tip-at`, say), the name's (`labelProps`; the name is
 *  always `data-rail-label`, for <Rail>'s fade), and `unstyled`: a plain button, the app's row drawing it all (no Button look under it) */
export type RowProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'children'> & {
  labelClassName?: string
  labelProps?: HTMLAttributes<HTMLSpanElement> & Record<`data-${string}`, string | undefined>
  unstyled?: boolean
} & Record<`data-${string}`, string | undefined>

/** A row's button: corecat's ghost Button, or, `unstyled`, a plain one */
export function RowButton({ unstyled, className, ...rest }: Omit<RowProps, 'labelClassName' | 'labelProps'> & { onClick?: () => void; children: ReactNode }) {
  return unstyled ? <button type="button" className={className} {...rest} /> : <Button variant="ghost" className={className} {...rest} />
}

/** The account's button: its name and photo when connected ("Account" when not), a dot when the sync or the server is in trouble; shown
 *  once the hub is there. `labelClassName`: the name's (a rail folding its words away, say) */
export function AccountButton({ conn: c, lang, photo, onOpen, words, labelClassName, labelProps, id = 'btn-account', ...rest }: {
  conn: AccountConn; lang: AccountLang; photo: (me: AccountMe | null) => Promise<string | null>; onOpen: () => void
  words?: AccountWords; id?: string
} & RowProps) {
  const w = wordsOf(lang, words)
  if (!c.loaded || !c.hub.hub) return null
  const name = c.hub.server ? nameOf(c) : ''
  return (
    <RowButton id={id} {...rest} data-connected={c.hub.server ? '' : undefined} data-sync={c.sync} data-trouble={trouble(c) ? '' : undefined}
      aria-label={name || w('account')} title={c.hub.server ? [name, c.me?.username !== name ? c.me?.username : ''].filter(Boolean).join('\n') : w('account')} onClick={onOpen}>
      {/* (as big as the app's other icons beside it: --side-icon, 16px by default) */}
      <span className="corecat-side-icon relative grid shrink-0 place-items-center">
        {c.hub.server ? <Photo me={c.me} name={name} size={16} photo={photo} /> : <User />}
        {trouble(c) && <span className="bg-destructive ring-background absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2" data-sync-dot="" />}
      </span>
      <span data-rail-label="" {...labelProps} className={cn(labelClassName, labelProps?.className)}>{name || w('account')}</span>
    </RowButton>
  )
}

const bytesOf = (n: number, lang: AccountLang) => {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0, v = n
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: i === 0 || v >= 10 ? 0 : 1 }).format(v)} ${u[i]}`
}

/** The storage, in the sync's place, for an app with no sync of its own: how much of the account's quota is used (a bar), what's in
 *  the trash, and what's on its way up */
function StorageLine({ s, w, lang }: { s: NonNullable<AccountDialogProps['storage']>; w: (k: AccountWordKey, v?: Record<string, string>) => string; lang: AccountLang }) {
  const part = s.quota > 0 ? Math.min(1, s.used / s.quota) : 0
  const up = s.uploading ?? 0
  return (
    <div id="account-storage" className="flex flex-col gap-1.5 text-sm">
      <div className="text-muted-foreground flex items-center gap-2 [&_svg]:size-4">
        <span className="grid shrink-0 place-items-center">{up ? <Spinner className="size-4" /> : <HardDrive />}</span>
        <span className="grow">{w('storage')}</span>
        <span id="account-storage-used" className="text-foreground">{s.quota >= 0 ? w('storageUsed', { used: bytesOf(s.used, lang), quota: bytesOf(s.quota, lang) }) : w('storageUsedNoLimit', { used: bytesOf(s.used, lang) })}</span>
      </div>
      {s.quota >= 0 && (
        <div className="bg-muted h-1.5 overflow-hidden rounded-full" role="meter" aria-valuemin={0} aria-valuemax={s.quota} aria-valuenow={s.used} aria-label={w('storage')}>
          <div className={part > .9 ? 'bg-destructive h-full rounded-full transition-[width] duration-300' : 'bg-primary h-full rounded-full transition-[width] duration-300'} style={{ width: `${part * 100}%` }} />
        </div>
      )}
      <div className="text-muted-foreground flex flex-wrap gap-x-3 text-xs">
        <CrossFade of={up ? 'up' : 'done'} className="relative">{up ? w('storageUploading', { n: String(up) }) : w('storageAllUp')}</CrossFade>
        {!!s.trashed && <span>{w('storageTrash', { n: String(s.trashed) })}</span>}
      </div>
    </div>
  )
}
