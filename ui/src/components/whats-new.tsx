// "What's new" (1.7.0, the user's word, 2026-12-17): a row in the sidebar's foot, right under "Install the app", with a lightbulb.
// The app gives its news, in any order; the row is lit (a warm, slow glow, as a light) while the newest of it is newer than the
// newest this browser has seen of this app, and goes out once the window is opened. Nothing ever opens by itself, and the window opens
// at any time. A first visit isn't lit: what's there then counts as seen. Kept in this browser only (localStorage), per app.
//
//   <SideFoot … news={NEWS} releases="https://github.com/nda111/bibcat/releases" />   (app-sidebar.tsx: the row and its window)
//   const NEWS: News[] = [{ version: '2.2.0', date: '2026-12-20', items: [{ en: { title, text }, ko: { title, text }, picture?, icon? }] }]
//
// Its window is paged, as a phone's "what's new" is: the newest version's features one a page (a picture, or a large icon, its title
// and a sentence or two), dots below, ‹ › and ←/→, a swipe on a touch screen that the page follows; pages slide and cross-fade. The last page, "Earlier",
// lists the versions before it, newest first, and only it scrolls; the releases' link at its end.
import { ChevronLeft, ChevronRight, Lightbulb, type LucideIcon } from 'lucide-react'
import { animate, motion, useMotionValue, useTransform, type MotionValue } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { stillNow } from '../motion'
import { Button } from './button'
import { appName } from '../lib/app'
import { useKept } from '../lib/kept'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './dialog'
import { feelOf, ScrollArea } from './scroll-area'

type Said = { title: string; text: string }
/** A feature: its title and a sentence or two in both languages; `picture` (16:10, made at 800×500: .webp/.png/.jpg, or a short
 *  silent .webm/.mp4, looped) or else `icon`, shown large (a lightbulb without either). On "Earlier" only the words show */
export type NewsItem = { en: Said; ko: Said; picture?: string; icon?: LucideIcon }
/** One release's news: its version, its date (YYYY-MM-DD) and its features (3 to 5 for the newest, which is paged) */
export type News = { version: string; date: string; items: NewsItem[] }

export const NEWS_WORDS = {
  en: { row: "What's new", title: "What's new", unseen: 'new', all: 'Every release on GitHub', earlier: 'Earlier', back: 'Back', next: 'Next', page: 'Page' },
  ko: { row: '새 소식', title: '새 소식', unseen: '새 소식 있음', all: 'GitHub에서 모든 릴리스 보기', earlier: '지난 소식', back: '이전', next: '다음', page: '페이지' },
} as const

/** -1, 0, 1: versions as numbers, part by part ("2.10.0" after "2.9.1"; "2.2.0-dev.1" before "2.2.0") */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => { const [main, pre] = v.replace(/^v/, '').split('-', 2); return { n: main!.split('.').map((x) => +x || 0), pre } }
  const x = parts(a), y = parts(b)
  for (let i = 0; i < Math.max(x.n.length, y.n.length); i++) {
    const d = (x.n[i] ?? 0) - (y.n[i] ?? 0)
    if (d) return Math.sign(d)
  }
  if (x.pre === y.pre) return 0
  return x.pre === undefined ? 1 : y.pre === undefined ? -1 : x.pre < y.pre ? -1 : 1
}

const newestOf = (news: News[]) => news.reduce<string | null>((m, n) => (m === null || compareVersions(n.version, m) > 0 ? n.version : m), null)
const SEEN = 'corecat-news-seen:'
const keyOf = () => `${SEEN}${appName() || location.host}`
const read = () => { try { return localStorage.getItem(keyOf()) } catch { return null } }
const write = (v: string) => {
  try { localStorage.setItem(keyOf(), v) } catch { /* (storage refused: lit again next time) */ }
  dispatchEvent(new Event(SAID_SEEN))  // (another bulb in this page: out too)
}
const SAID_SEEN = 'corecat-news-seen'

// (what this browser had of the site before the page's own code could keep anything: corecat's Vite plugin looks first thing, in
// the first of the page's scripts (lib/before.ts); without it (a page not built so), as this is first loaded. Anything kept but a
// record of news seen and this browser's id (corecat's keys: My files' view, a panel's width; the app's own: language, theme, its
// data in IndexedDB) means someone has used it here, before 1.7.0 too)
type Before = { keys: string[]; databases: Promise<string[] | null> | null }
// (corecat:device: corecat's sync keeps it as the app loads, a first visit too: never a sign of use by itself)
const MINE = (k: string | null) => !k || k.startsWith(SEEN) || k === 'corecat:device'
const before = (globalThis as { __corecatBefore?: Before }).__corecatBefore
const hadKeys = (() => {
  if (before) return before.keys.some((k) => !MINE(k))
  try {
    for (let i = 0; i < localStorage.length; i++) if (!MINE(localStorage.key(i))) return true
  } catch { /* (storage refused) */ }
  return false
})()
const hadData: Promise<boolean> = before
  ? Promise.resolve(before.databases).then((d) => !!d?.length, () => false)
  : typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function'
    ? indexedDB.databases().then((d) => d.length > 0, () => false) : Promise.resolve(false)
/** Nothing seen yet, by someone who has used the app: every version is newer */
const NONE = '0'

/** Whether there's news not yet opened here, and `seen()` to say it's been opened. A first visit (this browser has nothing of the
 *  site, and the app's `known` says nothing either) has nothing unseen: the newest is noted as seen. Someone who used the app before,
 *  with no record of news yet, has the newest unseen. Where a page has more than one (a header's and a sidebar's), give each the
 *  same `known`: they go out together */
export function useNews(news: News[] | null | undefined, known?: () => boolean) {
  const newest = useMemo(() => (news?.length ? newestOf(news) : null), [news])
  const [seen, setSeen] = useState<string | null>(() => read())
  const knownRef = useRef(known)
  knownRef.current = known
  useEffect(() => {
    if (!newest) return
    let gone = false
    const had = read()
    if (had !== null) setSeen(had)
    else if (hadKeys || knownRef.current?.()) setSeen(NONE)
    else void hadData.then((data) => {
      if (gone || read() !== null) return setSeen(read() ?? NONE)
      if (data) setSeen(NONE)
      else { write(newest); setSeen(newest) }
    })
    // (opened in another tab of this app, or by another bulb in this page: out here too)
    const on = (e: StorageEvent) => { if (e.key === keyOf()) setSeen(e.newValue) }
    const here = () => { const v = read(); if (v !== null) setSeen(v) }
    addEventListener('storage', on)
    addEventListener(SAID_SEEN, here)
    return () => { gone = true; removeEventListener('storage', on); removeEventListener(SAID_SEEN, here) }
  }, [newest])
  const lit = !!newest && seen !== null && compareVersions(newest, seen) > 0
  const markSeen = useCallback(() => {
    if (!newest) return
    // (never back: a browser that saw a newer version, in a newer page, keeps it)
    const had = read()
    if (had === null || compareVersions(newest, had) > 0) write(newest)
    setSeen(read() ?? newest)
  }, [newest])
  return { lit, seen: markSeen }
}

/** The lightbulb, lit or not: the icon with a soft light behind it, breathing slowly (still where less motion is asked) */
export function Bulb({ lit }: { lit: boolean }) {
  return (
    <span className="corecat-bulb" data-lit={lit || undefined} aria-hidden>
      <span className="corecat-bulb-light" />
      <Lightbulb />
    </span>
  )
}

const day = (date: string, lang: 'en' | 'ko') => {
  const d = new Date(`${date}T12:00:00`)
  return isNaN(+d) ? date : d.toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-GB', { year: 'numeric', month: 'long', day: 'numeric' })
}
const moving = /\.(webm|mp4)(\?|#|$)/i

/** A feature's picture: the app's image or short video, or its icon large, in a 16:10 box */
function Picture({ item }: { item: NewsItem }) {
  const Icon = item.icon ?? Lightbulb
  return (
    <div className="corecat-news-picture">
      {item.picture ? (moving.test(item.picture)
        ? <video src={item.picture} muted loop playsInline autoPlay={!stillNow()} preload="auto" aria-hidden />
        : <img src={item.picture} alt="" decoding="async" draggable={false} />)
        : <span className="corecat-news-icon"><Icon /></span>}
    </div>
  )
}

function Feature({ item, lang }: { item: NewsItem; lang: 'en' | 'ko' }) {
  const s = item[lang] ?? item.en
  return (
    <div className="corecat-news-feature">
      <Picture item={item} />
      <div className="corecat-news-words">
        <h3 className="text-base font-semibold sm:text-lg">{s.title}</h3>
        <p className="text-muted-foreground sm:text-base">{s.text}</p>
      </div>
    </div>
  )
}

function Earlier({ news, lang, releases }: { news: News[]; lang: 'en' | 'ko'; releases?: string }) {
  const w = NEWS_WORDS[lang] ?? NEWS_WORDS.en
  return (
    <ScrollArea className="corecat-news-earlier" label={w.earlier} firm>
      <div className="flex flex-col gap-5 pr-3 pb-1">
        {news.map((n) => (
          <section key={n.version} className="flex flex-col gap-2" data-news-version={n.version}>
            <h3 className="flex items-baseline gap-2">
              <span className="text-primary font-semibold">{n.version}</span>
              <span className="text-muted-foreground text-xs">{day(n.date, lang)}</span>
            </h3>
            <ul className="flex flex-col gap-2">
              {n.items.map((it, i) => {
                const s = it[lang] ?? it.en
                return <li key={i} className="corecat-news-item"><span className="font-medium">{s.title}</span><span className="text-muted-foreground">{s.text}</span></li>
              })}
            </ul>
          </section>
        ))}
        {releases && <Releases href={releases} lang={lang} />}
      </div>
    </ScrollArea>
  )
}

const Releases = ({ href, lang }: { href: string; lang: 'en' | 'ko' }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="corecat-news-releases text-primary fades-underline text-sm">{(NEWS_WORDS[lang] ?? NEWS_WORDS.en).all}</a>
)

/** The window: the newest version's features a page each, then "Earlier". It opens at the first page.
 *  The pages lie side by side on a track. A finger moves it 1:1, as a phone's pages: let go past a third of the width, or flicked,
 *  it goes on to that page, else it springs back; past the first and the last it gives, with resistance. A move that starts up or
 *  down stays the scroll's. ‹ ›, the dots and ←/→ slide it too, and the page coming fades in as the one going fades out */
export function NewsDialog({ open, onOpenChange, lang, news, releases }: {
  open: boolean; onOpenChange: (open: boolean) => void; lang: 'en' | 'ko'; news: News[]; releases?: string
}) {
  const w = NEWS_WORDS[lang] ?? NEWS_WORDS.en
  const sorted = useKept(useMemo(() => [...news].sort((a, b) => compareVersions(b.version, a.version)), [news]), open)
  const newest = sorted[0], older = sorted.slice(1)
  const features = newest?.items.length ?? 0
  const pages = features + (older.length ? 1 : 0)
  const [at, setAt] = useState(0)
  const x = useMotionValue(0), stage = useRef<HTMLDivElement>(null), width = useRef(0), going = useRef<ReturnType<typeof animate> | null>(null)
  const atRef = useRef(0)
  const slideTo = useCallback((to: number, velocity = 0) => {
    to = Math.max(0, Math.min(pages - 1, to))
    atRef.current = to
    setAt(to)
    going.current?.stop()
    const end = -to * width.current
    if (stillNow()) { x.set(end); return }
    going.current = animate(x, end, { type: 'spring', stiffness: 380, damping: 40, velocity })
  }, [pages, x])
  useEffect(() => { if (open) { going.current?.stop(); atRef.current = 0; setAt(0); x.set(0) } }, [open, x])
  // (the stage's width: a page's; on a change, the track where its page is)
  const measure = useCallback((el: HTMLDivElement | null) => {
    stage.current = el
    if (!el) return
    const ro = new ResizeObserver(() => { width.current = el.clientWidth; going.current?.stop(); x.set(-atRef.current * width.current) })
    ro.observe(el)
    width.current = el.clientWidth
    const wheel = pager(el, (dir) => turnRef.current(dir))
    wheelRef.current = wheel
    return () => { ro.disconnect(); wheel.destroy(); wheelRef.current = null }
  }, [x])
  // (turned by the wheel or its keys: a page that scrolls is come to at the end it's come in by)
  const turnRef = useRef<(dir: 1 | -1) => boolean>(() => false)
  turnRef.current = (dir) => {
    const to = atRef.current + dir
    if (to < 0 || to >= pages) return false
    slideTo(to)
    const s = stage.current?.querySelectorAll<HTMLElement>('.corecat-news-page')[to]?.querySelector<HTMLElement>('[data-scroller]')
    if (s) s.scrollTop = dir > 0 ? 0 : s.scrollHeight
    return true
  }
  const wheelRef = useRef<ReturnType<typeof pager> | null>(null)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); slideTo(atRef.current + (e.key === 'ArrowRight' ? 1 : -1)) }
  }
  // (PageDown, PageUp and Space as the wheel's turns; ↑/↓ scroll a page that scrolls, and at its edge are the wheel's too. Before the
  // scroller's own keys, which would bounce at its ends)
  const onKeyFirst = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const t = e.target as Element
    const dir = e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey) ? 1 : e.key === 'PageUp' || (e.key === ' ' && e.shiftKey) ? -1
      : e.key === 'ArrowDown' ? 2 : e.key === 'ArrowUp' ? -2 : 0
    if (!dir || (e.key === ' ' && t.closest('button, a, input, textarea'))) return
    if (wheelRef.current?.key(dir)) e.preventDefault()
  }
  // (a finger or a pen: the track follows it once it's gone sideways; a mouse has the buttons)
  const held = useRef<{ id: number; x0: number; y0: number; from: number; way: 'x' | 'y' | null; trail: [number, number][] } | null>(null)
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || held.current) return
    going.current?.stop()
    held.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: x.get(), way: null, trail: [[e.timeStamp, e.clientX]] }
  }
  const move = (e: PointerEvent) => {
    const h = held.current
    if (!h || h.id !== e.pointerId) return
    const dx = e.clientX - h.x0, dy = e.clientY - h.y0
    if (!h.way) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return
      h.way = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      if (h.way === 'y') { slideTo(atRef.current); return }  // (the scroll's: the track back where it was)
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    }
    if (h.way !== 'x') return
    h.trail.push([e.timeStamp, e.clientX])
    if (h.trail.length > 6) h.trail.shift()
    // (past the first page or the last it gives, less the further it's pulled: a rubber band, as a phone's)
    const min = -(pages - 1) * width.current, raw = h.from + dx
    x.set(raw > 0 ? band(raw, width.current) : raw < min ? min - band(min - raw, width.current) : raw)
  }
  const up = (e: PointerEvent) => {
    const h = held.current
    if (!h || h.id !== e.pointerId) return
    held.current = null
    if (h.way !== 'x') return
    const [t0, x0] = h.trail[0]!, [t1, x1] = h.trail[h.trail.length - 1]!
    const v = t1 > t0 ? (x1 - x0) / (t1 - t0) : 0  // (px/ms)
    const dx = e.clientX - h.x0, W = width.current || 1
    const flick = Math.abs(v) > 0.45 && Math.sign(v) === Math.sign(dx)
    const step = Math.abs(dx) > W / 3 || flick ? (dx < 0 ? 1 : -1) : 0
    slideTo(atRef.current + step, v * 1000)
  }
  const cancel = () => { if (held.current) { held.current = null; slideTo(atRef.current) } }
  const earlier = older.length > 0 && at === features
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent id="corecat-news" className="corecat-news-dialog sm:max-w-[min(720px,92vw)]" onKeyDown={onKey} onKeyDownCapture={onKeyFirst} data-page={at}
        // (opened, the window itself has the focus, not its first dot: Space and the page keys turn its pages, Tab goes to its buttons)
        onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement | null)?.focus({ preventScroll: true }) }}>
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2"><Lightbulb className="text-primary size-5" />{w.title}</DialogTitle>
          <DialogDescription className="corecat-news-version">
            {earlier ? w.earlier : newest && <><span className="text-primary font-medium">{newest.version}</span> · {day(newest.date, lang)}</>}
          </DialogDescription>
        </DialogHeader>
        <div ref={measure} className="corecat-news-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
          // (a finger's capture moving from what it touched to the stage is lost there too: only the stage's own counts)
          onLostPointerCapture={(e) => { if (e.target === e.currentTarget) cancel() }}>
          <motion.div className="corecat-news-track" style={{ x }}>
            {Array.from({ length: pages }, (_, i) => (
              <Page key={i} i={i} x={x} width={width} current={i === at} count={pages}>
                {i < features ? <>
                  <Feature item={newest!.items[i]!} lang={lang} />
                  {!older.length && i === features - 1 && releases && <Releases href={releases} lang={lang} />}
                </> : <Earlier news={older} lang={lang} releases={releases} />}
              </Page>
            ))}
          </motion.div>
        </div>
        {pages > 1 && (
          <div className="corecat-news-nav">
            <Button variant="ghost" size="icon" id="news-back" aria-label={w.back} disabled={at === 0} onClick={() => slideTo(at - 1)}><ChevronLeft /></Button>
            <div className="corecat-news-dots">
              {Array.from({ length: pages }, (_, i) => (
                <button key={i} type="button" aria-label={`${w.page} ${i + 1}`} aria-current={i === at || undefined} data-at={i === at || undefined} onClick={() => slideTo(i)} />
              ))}
            </div>
            <Button variant="ghost" size="icon" id="news-next" aria-label={w.next} disabled={at === pages - 1} onClick={() => slideTo(at + 1)}><ChevronRight /></Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// The wheel over the window (1.7.0, the user's: "경계는 단단하고 쫀득해야 돼"). A page that doesn't scroll: a notch of a mouse wheel turns
// a page; a trackpad's deltas add up to about a notch's worth, then one page, and nothing more till the gesture and its momentum have
// stopped: one flick, one page. A page that scrolls ("Earlier"): the wheel is its ScrollArea's, as anywhere, every delta at once
// (dev.5 took them all here, and a smooth scroll begun at each notch cut the one before short: half of it was lost). At its edge too
// the give is the ScrollArea's own (`firm`: the page's, stiffer), moving what's in it and not its bar (dev.7 moved the whole page,
// the bar with it, a jump at each notch). Here only: what ran into the edge in this gesture is held there (a trackpad's momentum, a
// wheel spun on, so none carries on); a fresh push past it, about three notches' worth, turns the page that way. The first page's top
// and the last's bottom give and come back, with the same spring. Less motion asked: no give; it turns on the push at once.
const NOTCH = 50, PUSH = 300, GIVE_MOST = 60, GIVE_K = 250, QUIET = 200, LET_GO = 120, KEY_STEP = 60, KEY_NOTCH = 100
// (as scroll-feel's firm spring: stiffness, damping; and how hard a notch throws the give, px/s)
const SPRING = { stiffness: 520, damping: 30 }, THROW = 960

function pager(stage: HTMLElement, turn: (dir: 1 | -1) => boolean) {
  let last = 0, lastSize = 0, gesture = { locked: false, sum: 0, atEdge: 0 as 0 | 1 | -1 }
  let pushed = 0, pushWay: 0 | 1 | -1 = 0, give = 0, timer = 0
  let back: ReturnType<typeof animate> | null = null
  // (the keys' scrolling: where it's headed, so a key pressed while it moves goes on from there, not from where it is)
  let aim: { s: HTMLElement; top: number } | null = null
  const page = () => stage.querySelector<HTMLElement>('.corecat-news-page[data-current]')
  const scroller = () => { const s = page()?.querySelector<HTMLElement>('[data-scroller]'); return s && s.scrollHeight > s.clientHeight + 1 ? s : null }
  const edge = (s: HTMLElement, dir: 1 | -1) => (dir > 0 ? s.scrollTop >= s.scrollHeight - s.clientHeight - 1 : s.scrollTop <= 0)
  const show = (px: number) => { give = px; const p = page(); if (p) p.style.translate = Math.abs(px) < .1 ? '' : `0 ${-px.toFixed(1)}px` }
  const spring = (velocity = 0) => {
    back?.stop()
    back = animate(give, 0, { type: 'spring', ...SPRING, velocity, restDelta: .2, onUpdate: show, onComplete: () => show(0) })
  }
  const settle = () => { pushed = 0; pushWay = 0; if (give) spring() }
  /** A push past the edge `dir` by `d` px. `give`: shown here (a page with no ScrollArea); else its ScrollArea shows its own. A notch
   *  throws the give out and it springs back, as the ScrollArea's bounce; a trackpad's stream is followed, and springs back once let go */
  const push = (dir: 1 | -1, d: number, notch: boolean, showGive = true): boolean => {
    if (pushWay !== dir) { pushed = 0; pushWay = dir }
    pushed += d
    clearTimeout(timer)
    timer = window.setTimeout(settle, LET_GO + (notch ? 180 : 0))
    if (pushed >= PUSH && turn(dir)) { back?.stop(); gesture.locked = true; show(0); pushed = 0; pushWay = 0; return true }
    if (!showGive || stillNow()) return false
    if (notch) spring(dir * THROW)
    else { back?.stop(); show(dir * GIVE_MOST * (1 - Math.exp(-pushed / GIVE_K))) }
    return true
  }
  /** The wheel, down (dir 1) or up by `size` px; `notch`: a mouse wheel's turn, not a trackpad's stream. True: taken here */
  const step = (dir: 1 | -1, size: number, notch: boolean): boolean => {
    const s = scroller()
    if (s) {
      // (in the middle: the ScrollArea's, as anywhere. At the edge: a gesture begun there pushes; one that ran into it is held there
      // till it stops (a quiet 200 ms) or turns back, which scrolls at once)
      if (!edge(s, dir)) { if (gesture.atEdge === dir) gesture.atEdge = 0; return false }
      if (gesture.locked || gesture.atEdge !== dir) { gesture.locked = true; return true }
      // (the give is its ScrollArea's: taken here only when it turns the page)
      return push(dir, notch ? KEY_NOTCH : size, notch, false)
    }
    if (gesture.locked && !notch) return true
    if (!notch) { gesture.sum += size; if (gesture.sum < NOTCH) return true }
    gesture.sum = 0
    if (turn(dir)) { gesture.locked = !notch; return true }
    push(dir, notch ? KEY_NOTCH : size, notch)
    return true
  }
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1)
    if (!dy) return
    const now = performance.now(), size = Math.abs(dy), dir = Math.sign(dy) as 1 | -1
    // (a new gesture: the one before has stopped, its momentum too; or a trackpad's swipe begun again before its momentum died away,
    // its deltas growing where they were dying down; or the other way)
    const gap = now - last
    if (gap > QUIET || dir !== gesture.atEdge && gesture.atEdge !== 0 || (size > lastSize * 1.6 + 2 && lastSize < 12)) {
      const s = scroller()
      gesture = { locked: false, sum: 0, atEdge: s && edge(s, dir) ? dir : 0 }
    }
    // (a mouse wheel's turn: a line or a page at once, or a big step of the same size as the one before, or the first)
    const notch = e.deltaMode !== 0 || (size >= NOTCH && (gap > QUIET || Math.abs(size - lastSize) < .5))
    last = now
    lastSize = size
    if (step(dir, size, notch)) e.preventDefault()
  }
  stage.addEventListener('wheel', onWheel, { passive: false, capture: true })
  return {
    /** A key: ±1 a page's worth (PageDown, Space; PageUp), ±2 a line (↓, ↑): true if taken */
    key(k: number) {
      const dir = Math.sign(k) as 1 | -1, s = scroller()
      if (!s) {
        if (Math.abs(k) === 2) return false
        if (!turn(dir)) push(dir, KEY_NOTCH, true)
        return true
      }
      if (edge(s, dir) && (!aim || aim.s !== s || Math.abs(aim.top - s.scrollTop) < 2)) {
        aim = null
        // (the ScrollArea's bounce, as its own keys have it at an end)
        if (!push(dir, KEY_NOTCH, true, false)) feelOf(s)?.bounce(dir)
        return true
      }
      const room = s.scrollHeight - s.clientHeight, from = aim?.s === s ? aim.top : s.scrollTop
      const top = Math.max(0, Math.min(room, from + dir * (Math.abs(k) === 2 ? KEY_STEP : s.clientHeight * .9)))
      aim = { s, top }
      s.scrollTo({ top, behavior: stillNow() ? 'instant' : 'smooth' })
      s.addEventListener('scrollend', () => { if (aim?.s === s) aim = null }, { once: true })
      return true
    },
    destroy() { stage.removeEventListener('wheel', onWheel, { capture: true }); clearTimeout(timer); back?.stop(); show(0) },
  }
}

/** How far a pull of `d` past the end goes: about half of it at first, less and less after, never the page's width (iOS's and a
 *  Galaxy's rubber band, (1 - 1/(d·c/w + 1))·w) */
const band = (d: number, w: number, c = 0.55) => (w > 0 ? (1 - 1 / ((d * c) / w + 1)) * w : 0)

/** A page on the track: fading as it leaves the middle (a page away: gone), only the one shown reachable by keys and readers */
function Page({ i, x, width, current, count, children }: {
  i: number; x: MotionValue<number>; width: RefObject<number>; current: boolean; count: number; children: ReactNode
}) {
  const opacity = useTransform(x, (v) => { const W = width.current || 1; return Math.max(0, 1 - Math.abs(v + i * W) / W) })
  return (
    <motion.div className="corecat-news-page" style={{ opacity }} data-current={current || undefined} inert={!current}
      role="group" aria-roledescription="slide" aria-label={`${i + 1} / ${count}`} aria-hidden={!current || undefined}>
      {children}
    </motion.div>
  )
}
