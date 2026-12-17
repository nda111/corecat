// The apps' sidebar, one for every CSW Studio app (decided 2026-12-14): its head (the logo and the app's name), the app's own rows, and
// its foot, always in the same order with the same words:
//
//   Install the app      (only while it can be installed)
//   What's new           (an app that gives its news: lit while there's some not yet opened, see whats-new.tsx)
//   Mailbox              (an app with a mailbox)
//   Account
//   Language
//   Settings             (an app with settings)
//   About                ("About", never "About <app>")
//
// An app leaves out what it hasn't; what's left keeps this order. Each row is as tall, as coloured and as spaced as every other app's;
// the app's own rows (folders, views, collections) are SideRows too, between the head and the foot.
//
//   <aside className="flex flex-col">
//     <SideHead logo={<Logo />} name="dbcat" />
//     …<SideRow icon={<Folder />} label="My files" active onClick={…} />…
//     <SideFoot lang={lang} install={installable ? install : null} news={NEWS} releases="https://github.com/nda111/<app>/releases" mail={<MailButton className={SIDE_ROW} />}
//       account={<AccountButton className={SIDE_ROW} … />} language={<LanguageMenu>{(label) => <SideRow icon={<Languages />} label={label} />}</LanguageMenu>}
//       settings={openSettings} about={openAbout} />
//   </aside>
//
// In a folding sidebar (components/rail), a row's words are its data-rail-label: they fade as it folds to its icons.
import { forwardRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from './button'
import { Info, MonitorDown, Settings } from 'lucide-react'
import { Bulb, NEWS_WORDS, NewsDialog, useNews, type News } from './whats-new'

/** A row's look, for the parts an app draws with corecat's own buttons (MailButton, AccountButton: their `className`) */
export const SIDE_ROW = 'text-muted-foreground hover:text-foreground h-9 w-full justify-start gap-2.5 rounded-md px-3! text-sm font-normal [&_svg]:size-4 [&_svg]:shrink-0'
/** What a label in a row is (truncated, the rail's fading words) */
export const SIDE_LABEL = 'min-w-0 flex-1 truncate text-left'

const WORDS = {
  en: { install: 'Install the app', settings: 'Settings', about: 'About' },
  ko: { install: '앱 설치', settings: '설정', about: '정보' },
} as const

/** The sidebar's head: the app's logo (whatever it is, an svg or a masked span: its own colour, 28px) and its name beside it (its colour, 18px, bold), 8px apart, 48px tall */
export function SideHead({ logo, name, className, children }: { logo: ReactNode; name: string; className?: string; children?: ReactNode }) {
  return (
    <div className={cn('text-primary flex h-12 shrink-0 items-center gap-2 px-3 [&>:first-child]:size-7 [&>:first-child]:shrink-0', className)} data-side-head="">
      {logo}
      <span className="text-lg font-bold" data-rail-label="">{name}</span>
      {children}
    </div>
  )
}

type RowProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  icon: ReactNode
  label: ReactNode
  /** where the app is now: lit */
  active?: boolean
  /** after the words (a count, a badge) */
  end?: ReactNode
}

/** A row of the sidebar: an icon (16px), its words, lit when it's where the app is */
export const SideRow = forwardRef<HTMLButtonElement, RowProps>(function SideRow({ icon, label, active, end, className, ...rest }, ref) {
  return (
    <Button ref={ref} type="button" variant="ghost" {...rest} data-active={active || undefined} aria-current={active ? 'page' : undefined}
      className={cn(SIDE_ROW, active && 'bg-selected text-foreground font-medium', className)}>
      {icon}
      <span className={SIDE_LABEL} data-rail-label="">{label}</span>
      {end}
    </Button>
  )
})

/** The sidebar's foot, in the one order every app has. `install`, `settings`, `about`: what pressing it does (null or none: the row
 *  isn't there); `news`: the app's news, for "What's new" (none: no row), `releases` the address of all its releases, `known` whether
 *  the app has something of its own kept in this browser that corecat can't see (anything in localStorage or IndexedDB it sees
 *  itself): someone who's used it isn't on a first visit; `mail`, `account`, `language`: the app's own (corecat's MailButton and AccountButton with className={SIDE_ROW}; the
 *  language a menu around a SideRow whose label is the language's own name) */
export function SideFoot({ lang, install, news, releases, known, mail, account, language, settings, about, className }: {
  lang: 'en' | 'ko'
  install?: (() => void) | null
  news?: News[] | null
  releases?: string
  known?: () => boolean
  mail?: ReactNode
  account?: ReactNode
  language?: ReactNode
  settings?: (() => void) | null
  about?: (() => void) | null
  className?: string
}) {
  const w = WORDS[lang] ?? WORDS.en
  return (
    <div className={cn('flex shrink-0 flex-col gap-0.5', className)} data-side-foot="">
      {install && <SideRow id="side-install" icon={<MonitorDown />} label={w.install} onClick={install} />}
      {!!news?.length && <NewsRow lang={lang} news={news} releases={releases} known={known} />}
      {mail}
      {account}
      {language}
      {settings && <SideRow id="side-settings" icon={<Settings />} label={w.settings} onClick={settings} />}
      {about && <SideRow id="side-about" icon={<Info />} label={w.about} onClick={about} />}
    </div>
  )
}

/** "What's new": the bulb, lit while there's news not yet opened, and its window; opened, it goes out */
function NewsRow({ lang, news, releases, known }: { lang: 'en' | 'ko'; news: News[]; releases?: string; known?: () => boolean }) {
  const [open, setOpen] = useState(false)
  const { lit, seen } = useNews(news, known)
  const w = NEWS_WORDS[lang] ?? NEWS_WORDS.en
  return (
    <>
      <SideRow id="side-news" icon={<Bulb lit={lit} />} data-news-lit={lit || undefined} onClick={() => { setOpen(true); seen() }}
        label={<>{w.row}{lit && <span className="sr-only"> ({w.unseen})</span>}</>} />
      <NewsDialog open={open} onOpenChange={setOpen} lang={lang} news={news} releases={releases} />
    </>
  )
}
