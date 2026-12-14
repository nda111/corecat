// What the sharing UI is given by the app (ShareUiConfig), and its words in the current language. Nothing here knows the app: what's
// shared is a "root" (a workspace, a library, …), named by the app's own words where it differs.
import { createContext, Fragment, useContext, useMemo, type ComponentProps, type ComponentType, type ReactNode } from 'react'
import { DialogContent } from '../components/dialog'
import { confirm } from '../components/confirm'
import { useSyncExternalStore } from 'react'
import type { Mail, ShareLive } from '@corecat/client/share'
import { fill, nounVars, NOUNS, WORDS, type ShareNouns, type WordKey } from './words'

export type ShareUiConfig = {
  live: ShareLive
  /** the language now (the provider is rendered again when it changes) */
  lang: 'en' | 'ko'
  /** what's shared, in the app's words in the current language ("collection"; default "workspace") */
  nouns?: ShareNouns
  /** the app's own words for some keys, in the current language already */
  words?: Partial<Record<WordKey, string>>
  /** a root's symbol (an emoji, a letter, a logo) as the app draws it; by default, the text */
  symbol?: (symbol: string) => ReactNode
  /** how the UI asks before what can't be undone (default: corecat's confirm, in the page's ConfirmHost) */
  confirm?(o: { title: string; text?: string; ok: string; danger?: boolean }): Promise<boolean>
  /** where `q` is in `text`, to mark it in the people found ([start, end) ranges); by default, as it is, case aside. (An app with Korean
   *  names gives a matcher that goes letter by letter, as the server's search does.) */
  find?: (text: string, q: string) => [number, number][]
  /** mail deleted: the app says so and offers Undo (its own history, say); by default, a toast with Undo */
  deleted?: (o: { message: string; undo: () => Promise<void>; redo: () => Promise<void> }) => void
  /** the app's own mail (kind 'app': what it carries is the app's), as the mailbox shows it: its line (`text`; default "{name} sent you
   *  this"), what can be done with it (`act`: its button; `run` does it and gives back the word kept for it, 'added', say: null, nothing
   *  done), and how that word reads once done (`done`) */
  appMail?: (m: Mail) => { text?: ReactNode; act?: { label: string; run: () => Promise<string | null | void> | string | null | void }; done?: (answer: string) => string }
  /** an invite answered (accepted: the app may want its data at once rather than at the next sync) */
  answered?: (mail: { id: number; share: string | null }, accept: boolean) => void
  /** the dialogs' box, in place of DialogContent (one that scrolls the app's way when taller than the window, say); given the same
   *  props. By default DialogContent, scrolling as the browser does */
  Content?: ComponentType<ComponentProps<typeof DialogContent>>
}

type Ui = {
  config: ShareUiConfig
  lang: 'en' | 'ko'
  /** a word, filled in */
  w: (key: WordKey, vars?: Record<string, string | number>) => string
  /** a word counted: its "1" form for one (`mail.deleted1`), where there is one */
  wn: (key: WordKey, n: number) => string
  /** asked before what can't be undone: the app's confirm, or corecat's */
  ask: (o: { title: string; text?: string; ok: string; danger?: boolean }) => Promise<boolean>
}

const Context = createContext<Ui | null>(null)

export function ShareUiProvider({ config, children }: { config: ShareUiConfig; children: ReactNode }) {
  const ui = useMemo<Ui>(() => {
    const word = (key: WordKey) => config.words?.[key] ?? WORDS[config.lang][key] ?? WORDS.en[key]
    const nouns = nounVars(config.nouns ?? NOUNS[config.lang] ?? NOUNS.en)
    const w = (key: WordKey, vars?: Record<string, string | number>) => fill(word(key), { ...nouns, ...vars })
    const wn = (key: WordKey, n: number) => {
      const one = `${key}1` as WordKey
      return w(n === 1 && one in WORDS.en ? one : key, { n })
    }
    return { config, lang: config.lang, w, wn, ask: config.confirm ?? confirm }
  }, [config])
  return <Context.Provider value={ui}>{children}</Context.Provider>
}

/** The sharing UI's config if there's a ShareUiProvider around (null if not: a part used on its own, as NodeShareDialog's) */
export const useShareUiMaybe = () => useContext(Context)

export function useShareUi() {
  const ui = useContext(Context)
  if (!ui) throw new Error('The sharing UI needs a ShareUiProvider around it')
  return ui
}

/** The dialogs' box: the app's (ShareUiConfig.Content), else DialogContent */
export const useContent = () => useShareUi().config.Content ?? DialogContent

/** A ShareLive's state, for a component: drawn again as it changes */
export const useShareLive = (live: ShareLive) => useSyncExternalStore(live.on, live.get)

/** The shares and the mailbox, as they are now */
export const useLive = () => useShareLive(useShareUi().config.live)

/** A word with parts in it that aren't text (a name in bold): `{key}` replaced by `parts[key]` */
export function fillNodes(text: string, parts: Record<string, ReactNode>): ReactNode[] {
  return text.split(/(\{\w+\})/).filter(Boolean).map((p, i) => {
    const k = /^\{(\w+)\}$/.exec(p)?.[1]
    return <Fragment key={i}>{k && k in parts ? parts[k] : p}</Fragment>
  })
}
