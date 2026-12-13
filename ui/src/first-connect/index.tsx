// The first connect (tabcat 2.0's, for every app with sync): this browser has data of its own and the account has some too; how to put
// them together. The question (FirstConnectDialog: import as a new root, don't import (kept aside), merge, replace the account's (asked
// again)), and what was kept aside then (KeptAside, for the app's settings). The words are corecat's, the app's nouns in them ("workspace",
// "collection"); what each choice does to the data is the app's (`onChoose`), and so is its sync's (createSync's onFirst).
//
//   <FirstConnectDialog open lang="ko" nouns={{ root: '워크스페이스', roots: '워크스페이스' }} mine="워크스페이스 2개, 링크 40개" theirs="…" server="…"
//     onChoose={(how) => …} onLater={() => …} />
//   const how = await askFirst({ mine, theirs, server })       from createSync's onFirst: null, put off (give back LATER, say)
//   <FirstConnectHost lang="ko" nouns={…} size={(doc) => '…'} />   once in the page (beside the account's dialog): where it's asked
//   <KeptAside store={kept} lang="ko" size={(doc) => '…'} use={(a) => …} />      (asked before deleting in corecat's ConfirmHost)
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Aside, AsideStore } from '@corecat/client/aside'
import { Button } from '../components/button'
import { ChoiceDialog, type Choice } from '../components/choice-dialog'
import { confirm as asked } from '../components/confirm'
import { fade } from '../motion'

export type FirstChoice = 'import' | 'keep' | 'merge' | 'replace'
export type Lang = 'en' | 'ko'
/** The app's word for what its data is made of at the top ("workspace", "collection"), one and many */
export type Nouns = { root: string; roots: string }

const WORDS = {
  en: {
    title: 'Your data here and in your account',
    intro: 'This browser has data of its own ({mine}), and your account on {server} has some too ({theirs}). What should happen to this browser’s?',
    ok: 'Continue', later: 'Decide later', back: 'Back', recommended: 'Recommended',
    import: 'Import', importText: 'This browser’s {roots} go into your account as a new {root}, “Imported from this browser”. Nothing is deleted.',
    keep: 'Don’t import', keepText: 'Use your account’s data. This browser’s is kept aside, here: you can import it later from Settings.',
    merge: 'Merge', mergeText: 'What has the same name, at the same place, becomes one; what’s already there isn’t added again.',
    replace: 'Replace your account’s data', replaceText: 'Your account, on all your devices, gets this browser’s data in place of its own.',
    sureTitle: 'Replace your account’s data?',
    sureText: 'Everything in your account now, on every device connected to it, is replaced by this browser’s data, and your other devices lose what they have. Your account’s current data is kept in this browser (Settings) to put back.',
    sureOk: 'Replace it',
    asideTitle: 'Kept aside in this browser',
    asideBrowser: 'This browser’s data from before it was connected, {date}', asideAccount: 'Your account’s data before it was replaced, {date}',
    asideImport: 'Import', asidePutBack: 'Put back', asideDelete: 'Delete',
    asideDeleteTitle: 'Delete what was kept aside?', asideDeleteText: 'It isn’t anywhere else: it can’t be brought back.',
  },
  ko: {
    title: '이 브라우저의 데이터와 계정의 데이터',
    intro: '이 브라우저에 데이터가 있고({mine}), {server}의 계정에도 데이터가 있어요({theirs}). 이 브라우저의 데이터를 어떻게 할까요?',
    ok: '계속', later: '나중에 정하기', back: '뒤로', recommended: '추천',
    import: '가져오기', importText: '이 브라우저의 {roots}를 계정에 새 {root} “이 브라우저에서 가져옴”으로 넣어요. 아무것도 지워지지 않아요.',
    keep: '가져오지 않기', keepText: '계정의 데이터를 써요. 이 브라우저의 데이터는 여기에 보관해 두고, 나중에 설정에서 가져올 수 있어요.',
    merge: '합치기', mergeText: '같은 자리에 이름이 같은 것은 하나로 합쳐요. 이미 있는 것은 다시 넣지 않아요.',
    replace: '계정의 데이터를 바꾸기', replaceText: '모든 기기의 계정 데이터를 이 브라우저의 데이터로 바꿔요.',
    sureTitle: '계정의 데이터를 바꿀까요?',
    sureText: '지금 계정에 있는 모든 것이, 연결된 모든 기기에서, 이 브라우저의 데이터로 바뀌고 다른 기기에 있던 것은 사라져요. 계정의 지금 데이터는 이 브라우저에 보관해 두어(설정) 되돌릴 수 있어요.',
    sureOk: '바꾸기',
    asideTitle: '이 브라우저에 보관한 데이터',
    asideBrowser: '연결하기 전 이 브라우저의 데이터, {date}', asideAccount: '바꾸기 전 계정의 데이터, {date}',
    asideImport: '가져오기', asidePutBack: '되돌리기', asideDelete: '삭제',
    asideDeleteTitle: '보관한 데이터를 삭제할까요?', asideDeleteText: '다른 곳에는 없어서 되살릴 수 없어요.',
  },
} as const
export type FirstWordKey = keyof typeof WORDS.en
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m)

/** The words, in `lang`, the app's nouns and its own words (`words`) over corecat's */
export function firstWords(lang: Lang, nouns: Nouns, words?: Partial<Record<FirstWordKey, string>>) {
  return (key: FirstWordKey, vars: Record<string, string> = {}) => fill(words?.[key] ?? WORDS[lang][key] ?? WORDS.en[key], { ...nouns, ...vars })
}

/** The question. `mine`, `theirs`: how much each has, as the app says it ("2 workspaces, 40 links"); `choices`: which of the four (all) */
export function FirstConnectDialog({ open, lang, nouns, words, mine, theirs, server, choices = ['import', 'keep', 'merge', 'replace'], onChoose, onLater, id = 'first-connect' }: {
  open: boolean; lang: Lang; nouns: Nouns; words?: Partial<Record<FirstWordKey, string>>
  mine: string; theirs: string; server: string; choices?: FirstChoice[]
  onChoose: (how: FirstChoice) => void; onLater: () => void; id?: string
}) {
  const w = firstWords(lang, nouns, words)
  const all: Record<FirstChoice, Choice<FirstChoice>> = {
    import: { key: 'import', title: w('import'), text: w('importText'), recommended: true },
    keep: { key: 'keep', title: w('keep'), text: w('keepText') },
    merge: { key: 'merge', title: w('merge'), text: w('mergeText') },
    replace: { key: 'replace', title: w('replace'), text: w('replaceText'), danger: { title: w('sureTitle'), text: w('sureText'), ok: w('sureOk') } },
  }
  return (
    <ChoiceDialog
      id={id} open={open} choices={choices.map((c) => all[c])} onChoose={onChoose} onLater={onLater}
      words={{ title: w('title'), intro: w('intro', { mine, theirs, server }), ok: w('ok'), later: w('later'), back: w('back'), recommended: w('recommended') }}
    />
  )
}

const fading = { variants: fade, initial: 'hidden', animate: 'shown', exit: 'gone' } as const

/** What the question is about: this browser's data, the account's, and the server (as a person reads it) */
export type FirstInfo<D> = { mine: D; theirs: D; server: string }
let asking: { info: FirstInfo<unknown>; done: (c: FirstChoice | null) => void } | null = null
const askers = new Set<() => void>()
const toldAsk = () => { for (const l of askers) l() }

/** The first-connect question, asked in the page's FirstConnectHost (asked before it's there: it waits). Its answer; null: put off
 *  ("Decide later", or closed). Asked again before an answer: the first is put off */
export function askFirst<D>(info: FirstInfo<D>): Promise<FirstChoice | null> {
  return new Promise((done) => {
    asking?.done(null)
    asking = { info, done }
    toldAsk()
  })
}

/** Where askFirst's question is shown: once in the page. `size`: how much a side holds, as the app says it */
export function FirstConnectHost<D>({ lang, nouns, words, size, choices, id }: {
  lang: Lang; nouns: Nouns; words?: Partial<Record<FirstWordKey, string>>; size: (doc: D) => string; choices?: FirstChoice[]; id?: string
}) {
  const a = useSyncExternalStore((fn) => { askers.add(fn); return () => { askers.delete(fn) } }, () => asking, () => null)
  // (what was asked, kept while the dialog closes)
  const [shown, setShown] = useState<FirstInfo<D> | null>(null)
  useEffect(() => { if (a) setShown(a.info as FirstInfo<D>) }, [a])
  const answer = (c: FirstChoice | null) => { const x = asking; asking = null; toldAsk(); x?.done(c) }
  const info = (a?.info as FirstInfo<D> | undefined) ?? shown
  if (!info) return null
  return (
    <FirstConnectDialog
      open={!!a} lang={lang} nouns={nouns} words={words} choices={choices} id={id}
      mine={size(info.mine)} theirs={size(info.theirs)} server={info.server}
      onChoose={(k) => answer(k)} onLater={() => answer(null)}
    />
  )
}

/** What a first connect kept aside in this browser, each to put in (`use`: import it, or put the account's back) or delete; none: nothing */
export function KeptAside<D>({ store, lang, nouns, words, size, use, confirm }: {
  store: AsideStore<D>; lang: Lang; nouns: Nouns; words?: Partial<Record<FirstWordKey, string>>
  /** how much it holds, as the app says it */
  size: (doc: D) => string
  use: (a: Aside<D>) => void | Promise<void>
  /** how it's asked before one's deleted (default: corecat's confirm, in the page's ConfirmHost) */
  confirm?: (o: { title: string; text?: string; ok: string; danger?: boolean }) => Promise<boolean>
}) {
  const w = firstWords(lang, nouns, words)
  const [list, setList] = useState<Aside<D>[]>([])
  useEffect(() => { const look = () => void store.list().then((x) => setList([...x])); look(); return store.on(look) }, [store])
  const date = (at: number) => new Date(at).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })
  if (!list.length) return null
  return (
    <section className="corecat-kept" id="kept-aside">
      <h4>{w('asideTitle')}</h4>
      <AnimatePresence initial={false}>
        {list.map((a) => (
          <motion.div key={a.id} className="corecat-kept-row" data-kind={a.kind} layout {...fading}>
            <span className="corecat-kept-words">
              <span>{w(a.kind === 'browser' ? 'asideBrowser' : 'asideAccount', { date: date(a.at) })}</span>
              <span className="corecat-kept-size">{size(a.doc)}</span>
            </span>
            <Button size="sm" variant="outline" className="kept-use" onClick={() => void use(a)}>{w(a.kind === 'browser' ? 'asideImport' : 'asidePutBack')}</Button>
            <Button size="sm" variant="ghost" className="kept-drop" onClick={async () => {
              if (await (confirm ?? asked)({ title: w('asideDeleteTitle'), text: w('asideDeleteText'), ok: w('asideDelete'), danger: true })) await store.drop(a.id)
            }}>{w('asideDelete')}</Button>
          </motion.div>
        ))}
      </AnimatePresence>
    </section>
  )
}
