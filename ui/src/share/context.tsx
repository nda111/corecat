// What the sharing UI is given by the app (ShareUiConfig), and its words in the current language. Nothing here knows the app: what's
// shared is a "root" (a workspace, a library, …), named by the app's own words where it differs.
import { createContext, Fragment, useContext, useMemo, type ReactNode } from 'react'
import { useSyncExternalStore } from 'react'
import type { ShareLive } from '@corecat/client/share'
import { fill, WORDS, type WordKey } from './words'

export type ShareUiConfig = {
  live: ShareLive
  /** the language now (the provider is rendered again when it changes) */
  lang: 'en' | 'ko'
  /** the app's own words for some keys, in the current language already ("workspace" said otherwise, say) */
  words?: Partial<Record<WordKey, string>>
  /** a root's symbol (an emoji, a letter, a logo) as the app draws it; by default, the text */
  symbol?: (symbol: string) => ReactNode
  /** the app's confirm dialog */
  confirm(o: { title: string; text?: string; ok: string; danger?: boolean }): Promise<boolean>
  /** where `q` is in `text`, to mark it in the people found ([start, end) ranges); by default, as it is, case aside. (An app with Korean
   *  names gives a matcher that goes letter by letter, as the server's search does.) */
  find?: (text: string, q: string) => [number, number][]
  /** mail deleted: the app says so and offers Undo (its own history, say); by default, a toast with Undo */
  deleted?: (o: { message: string; undo: () => Promise<void>; redo: () => Promise<void> }) => void
  /** an invite answered (accepted: the app may want its data at once rather than at the next sync) */
  answered?: (mail: { id: number; share: string | null }, accept: boolean) => void
}

type Ui = {
  config: ShareUiConfig
  lang: 'en' | 'ko'
  /** a word, filled in */
  w: (key: WordKey, vars?: Record<string, string | number>) => string
  /** a word counted: its "1" form for one (`mail.deleted1`), where there is one */
  wn: (key: WordKey, n: number) => string
}

const Context = createContext<Ui | null>(null)

export function ShareUiProvider({ config, children }: { config: ShareUiConfig; children: ReactNode }) {
  const ui = useMemo<Ui>(() => {
    const word = (key: WordKey) => config.words?.[key] ?? WORDS[config.lang][key] ?? WORDS.en[key]
    const w = (key: WordKey, vars?: Record<string, string | number>) => fill(word(key), vars)
    const wn = (key: WordKey, n: number) => {
      const one = `${key}1` as WordKey
      return w(n === 1 && one in WORDS.en ? one : key, { n })
    }
    return { config, lang: config.lang, w, wn }
  }, [config])
  return <Context.Provider value={ui}>{children}</Context.Provider>
}

export function useShareUi() {
  const ui = useContext(Context)
  if (!ui) throw new Error('The sharing UI needs a ShareUiProvider around it')
  return ui
}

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
