// The vault password (@corecat/client/vault), asked each time something locked is opened or something is locked: made the first time
// (typed twice, with what losing it means), else typed to open it. One vault for every app of the account (its server's core keeps
// it). Its words always say "vault password" and "lock with my vault", never a bare "password" or "lock": a PDF has a password of its
// own. pdfcat's VaultDialog (2026-12-13), made corecat's.
//
//   <VaultDialog lang="ko" />                       once in the page
//   const key = await askVault()                    from anywhere: the key for the task at hand; null: called off, or not connected
//
// In a form that locks as it saves (pdfcat's signing dialog): the vault password there, fading in while it's needed.
//
//   const vault = useVaultField({ shown: locking })
//   <VaultField field={vault} lang="ko" />
//   on saving: const key = await vault.key()        null: what's wrong is said under the field
//
// The key isn't kept here; a caller may keep it for the task at hand.
import { serverVault, unlock, VaultError, type VaultKey, type VaultSetup, type VaultStore } from '@corecat/client/vault'
import { hub } from '@corecat/client'
import { cn } from 'cn'
import { LockKeyhole } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { transitions } from '../motion'
import { Button } from './button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './dialog'
import { PasswordInput } from './password-input'
import { Spinner } from './spinner'

export type VaultLang = 'en' | 'ko'
const WORDS = {
  en: {
    make: 'A vault password',
    makeText: 'What you lock is locked in this browser with your vault password before it goes to your server. Your server never sees the vault password, nor what it locks. One vault password serves all your CSW Studio apps.',
    open: 'Open your vault',
    openText: 'What you locked on your server is locked with your vault password. Type it to use it here.',
    password: 'Vault password',
    again: 'The same vault password again',
    lost: 'Keep it safe: if it’s lost, what it locked can’t be opened again, by anyone. It isn’t your account’s password. Forgotten, your vault can only be started anew, empty.',
    here: 'Your vault password: asked each time something locked is used. It isn’t your account’s password.',
    empty: 'Type your vault password.',
    mismatch: 'The two aren’t the same.',
    wrong: 'That isn’t your vault password.',
    failed: 'It couldn’t be done. Try again.',
    reading: 'Looking for your vault…',
    makeGo: 'Make it',
    openGo: 'Open',
    cancel: 'Cancel',
    show: 'Show the vault password',
    hide: 'Hide the vault password',
  },
  ko: {
    make: '보관함 암호 만들기',
    makeText: '잠그는 것은 보관함 암호로 이 브라우저에서 잠근 뒤에 서버로 보냅니다. 서버는 보관함 암호도, 잠근 내용도 볼 수 없습니다. 보관함 암호 하나로 CSW Studio의 모든 앱에서 씁니다.',
    open: '보관함 열기',
    openText: '서버에 잠가 둔 것은 보관함 암호로 잠겨 있습니다. 여기서 쓰려면 보관함 암호를 입력하세요.',
    password: '보관함 암호',
    again: '같은 보관함 암호 한 번 더',
    lost: '잘 보관하세요. 잊으면 이 암호로 잠근 것은 누구도 다시 열 수 없습니다. 계정 비밀번호와 따로입니다. 잊으면 보관함을 빈 채로 새로 시작할 수밖에 없습니다.',
    here: '보관함 암호입니다. 잠근 것을 쓸 때마다 묻습니다. 계정 비밀번호와는 다릅니다.',
    empty: '보관함 암호를 입력하세요.',
    mismatch: '두 암호가 같지 않습니다.',
    wrong: '보관함 암호가 맞지 않습니다.',
    failed: '하지 못했습니다. 다시 해 보세요.',
    reading: '보관함을 찾는 중…',
    makeGo: '만들기',
    openGo: '열기',
    cancel: '취소',
    show: '보관함 암호 보기',
    hide: '보관함 암호 숨기기',
  },
}
export type VaultWordKey = keyof typeof WORDS.en
/** An app's own words, over corecat's (pdfcat: what it locks, said in its own way) */
export type VaultWords = Partial<Record<VaultWordKey, string>>
const wordsOf = (lang: VaultLang, words?: VaultWords) => (key: VaultWordKey) => words?.[key] ?? WORDS[lang]?.[key] ?? WORDS.en[key]

/** Whether the vault can be had at all: connected to a server (the account's), or a store of another kind */
const reachable = (store: VaultStore) => store !== serverVault || !!hub.state.server

// ---------- the dialog, asked for from anywhere ----------
let asking: ((key: VaultKey | null) => void) | null = null
let mounted: VaultStore | null = null
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())

/** The vault's key for the task at hand: its vault password asked for (or the vault made, the first time). null: called off, not
 *  connected, or no VaultDialog in the page */
export function askVault(): Promise<VaultKey | null> {
  if (!mounted || !reachable(mounted)) return Promise.resolve(null)
  asking?.(null)
  return new Promise((done) => { asking = done; tell() })
}
const finish = (key: VaultKey | null) => { const a = asking; asking = null; tell(); a?.(key) }

/** The dialog askVault() opens: once in the page. `store`: where the vault's setup is (default: the account's, on its server) */
export function VaultDialog({ lang, words, store = serverVault, id = 'vault' }: { lang: VaultLang; words?: VaultWords; store?: VaultStore; id?: string }) {
  const on = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => asking !== null)
  useEffect(() => { mounted = store; return () => { if (mounted === store) mounted = null } }, [store])
  const w = wordsOf(lang, words)
  // (undefined: being looked for; null: none yet, made here)
  const [setup, setSetup] = useState<VaultSetup | null | undefined>(undefined)
  const [password, setPassword] = useState(''), [again, setAgain] = useState(''), [wrong, setWrong] = useState(''), [busy, setBusy] = useState(false)
  const making = setup === null
  const read = () => store.read().then(setSetup, () => { setSetup(undefined); setWrong(w('failed')) })
  useEffect(() => {
    if (!on) return
    setSetup(undefined); setWrong('')
    void read()
  }, [on])
  const reset = () => { setPassword(''); setAgain(''); setWrong(''); setBusy(false) }
  async function go() {
    setWrong('')
    if (setup === undefined) return
    if (!password) return setWrong(w('empty'))
    if (making && password !== again) return setWrong(w('mismatch'))
    setBusy(true)
    try {
      const key = making ? (await store.make(password)).key : await unlock(setup, password)
      reset(); finish(key)
    } catch (e) {
      setBusy(false)
      setWrong(e instanceof VaultError ? w('wrong') : w('failed'))
      // (made meanwhile elsewhere, with another vault password: it's that one's to type now)
      if (making && e instanceof VaultError) { setAgain(''); void read() }
    }
  }
  const text = { show: w('show'), hide: w('hide') }
  return (
    <Dialog open={on} onOpenChange={(now) => { if (!now) { reset(); finish(null) } }}>
      <DialogContent id={id} showCloseButton={false} className="sm:max-w-md" data-vault={setup === undefined ? 'reading' : making ? 'make' : 'open'}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5"><LockKeyhole className="text-primary size-5" /> {w(making ? 'make' : 'open')}</DialogTitle>
          <DialogDescription className="leading-relaxed break-keep">{setup === undefined ? w('reading') : w(making ? 'makeText' : 'openText')}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (!busy) void go() }}>
          <PasswordInput text={text} id={`${id}-password`} autoFocus aria-label={w('password')} placeholder={w('password')} value={password} onChange={(e) => { setPassword(e.target.value); setWrong('') }} />
          {making && <PasswordInput text={text} id={`${id}-again`} aria-label={w('again')} placeholder={w('again')} value={again} onChange={(e) => { setAgain(e.target.value); setWrong('') }} />}
          {making && <p className="text-muted-foreground text-xs leading-relaxed break-keep">{w('lost')}</p>}
          {wrong && <p id={`${id}-wrong`} role="alert" className="text-destructive text-sm">{wrong}</p>}
          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => { reset(); finish(null) }}>{w('cancel')}</Button>
            <Button id={`${id}-go`} type="submit" disabled={busy || setup === undefined}>{(busy || setup === undefined) && <Spinner className="size-4" />}{w(making ? 'makeGo' : 'openGo')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- in a form that locks as it saves ----------
export type VaultFieldState = ReturnType<typeof useVaultField>

/** The vault password in a form, while `shown` (locking is on): the vault looked for as it's first shown. `key()` on saving: the key,
 *  the vault made with it the first time; null if it can't be (what's wrong is said under the field) */
export function useVaultField({ shown, store = serverVault }: { shown: boolean; store?: VaultStore }) {
  const [setup, setSetup] = useState<VaultSetup | null | undefined>(undefined)
  const [password, setPassword] = useState(''), [again, setAgain] = useState(''), [wrong, setWrong] = useState<VaultWordKey | ''>('')
  const asked = useRef(false)
  const read = () => store.read().then(setSetup, () => { asked.current = false; setWrong('failed') })
  useEffect(() => {
    if (!shown || asked.current || !reachable(store)) return
    asked.current = true
    void read()
  }, [shown])
  return {
    shown, setup, password, again, wrong,
    /** none yet: made with what's typed (typed twice) */
    making: setup === null,
    setPassword: (v: string) => { setPassword(v); setWrong('') },
    setAgain: (v: string) => { setAgain(v); setWrong('') },
    async key(): Promise<VaultKey | null> {
      setWrong('')
      if (setup === undefined) { setWrong('failed'); return null }
      if (!password) { setWrong('empty'); return null }
      if (setup === null && password !== again) { setWrong('mismatch'); return null }
      try {
        if (setup) return await unlock(setup, password)
        const made = await store.make(password)
        setSetup(made.setup)
        return made.key
      } catch (e) {
        setWrong(e instanceof VaultError ? 'wrong' : 'failed')
        if (setup === null && e instanceof VaultError) { setAgain(''); void read() }
        return null
      }
    },
    /** typed in again from the start (after a save, say) */
    clear: () => { setPassword(''); setAgain(''); setWrong('') },
  }
}

/** The vault password's field(s) for useVaultField: fading in and out with `shown`; the second typing the first time; under them,
 *  what it is (or what losing it means, the first time), or what's wrong */
export function VaultField({ field, lang, words, id = 'vault-field', className }: { field: VaultFieldState; lang: VaultLang; words?: VaultWords; id?: string; className?: string }) {
  const w = wordsOf(lang, words), text = { show: w('show'), hide: w('hide') }
  return (
    <AnimatePresence initial={false}>
      {field.shown && (
        <motion.div key="vault" data-vault-field initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={transitions.base} className={cn('-mx-1 overflow-hidden px-1', className)}>
          <div className="flex flex-col gap-2 pt-1">
            <PasswordInput text={text} id={`${id}-password`} aria-label={w('password')} placeholder={w('password')} value={field.password} onChange={(e) => field.setPassword(e.target.value)} />
            {field.making && <PasswordInput text={text} id={`${id}-again`} aria-label={w('again')} placeholder={w('again')} value={field.again} onChange={(e) => field.setAgain(e.target.value)} />}
            <p id={`${id}-said`} role={field.wrong ? 'alert' : undefined} className={cn('text-xs leading-relaxed break-keep', field.wrong ? 'text-destructive' : 'text-muted-foreground')}>
              {field.wrong ? w(field.wrong) : w(field.making ? 'lost' : 'here')}
            </p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
