// @corecat/ui/ask (1.11.0): AskBox, a small box in an app's page for asking askcat about what's in it (a selection, a region of a
// page, a picture, some tabs), through @corecat/client's createAsk.
//
//   import { AskBox } from '@corecat/ui/ask'
//   <AskBox app="pdfcat" context={[{ kind: 'picture', file, label: '3쪽 선택 영역' }]} lang="ko" placement="popover" anchor={rect} onClose={...} />
//
// It is askcat's, wherever it is (the user, 2026-12-22): askcat's cornflower (#6495ed surfaces, #4a72d8 small text; lighter in the
// dark), not the host app's colour, and askcat's mark at its left saying where the answer comes from. A change askcat wants to make
// (a tool that isn't only reading) is always asked about first, in a card: never done by itself; "allow in this chat" isn't offered.
// The answer is drawn by @corecat/ui/markdown, loaded only as the first answer shows (an app with no box carries none of it).
//
// Not ready: no askcat on the server, or turned off by its admin, and the box isn't drawn (`ask.status()` lets an app hide its own
// button too); not for this account, or no model yet, and it says so instead of a field.
// Keys: Enter asks; Shift+Enter a new line; nothing while a Korean word is being composed; Esc stops an answer being written, else
// closes the box (`onClose`); focus goes to the field as it opens and back where it was as it closes.
//
// 1.12.0:
// - A card may have a view (AskView): rows to untick, a tree of what will change, a choice, fields. Allow sends what's still ticked
//   (`answer`); with nothing ticked there's nothing to allow. A card of kind 'question' is the model asking: Send / Skip. A view this
//   page can't draw: the card's text, as before.
// - placement 'panel': fills its parent's height (a side panel, 280–480 px): the turns scroll, the field stays at the bottom.
// - chat (go on in that chat; its earlier turns from askcat, else `said`, else none shown), onChat(id) (a new one started; '' after
//   New chat), quick (asks that send at once), prepare(opts) (to add to a question before it's asked: `first` on a chat's first),
//   refs (words of the answer made buttons: @corecat/ui/markdown's).
import { answerSays, AskError, appliedOf, canDraw, createAsk, pageLang, viewDefaults, viewMissing, type Ask, type AskCard, type AskEffort, type AskOptions, type AskPart, type AskRun, type AskState, type AskStatus, type AskStep, type AskUndone, type ViewAnswer } from '@corecat/client'
import { ArrowUp, Check, Copy, ExternalLink, FileText, Image as ImageIcon, Layers, Plus, Redo2, Square, Type, Undo2, X } from 'lucide-react'
import type { MarkdownRefs } from '../markdown'
import { AskView } from './view'
import { Timeline } from './timeline'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as KeyEvent, type ReactNode } from 'react'

export type Lang = 'en' | 'ko'

export const ASK_WORDS = {
  en: {
    placeholder: 'Ask about this…', placeholderNone: 'Ask anything…', send: 'Ask', stop: 'Stop', copy: 'Copy', copied: 'Copied',
    continue: 'Continue in askcat', remove: 'Remove', tabs: '{n} tabs', answeredBy: 'Answered by {model}', looking: 'Looking in {app}…',
    thinking: 'Thinking…', from: 'askcat',
    notForAccount: "askcat isn't turned on for your account. Ask the server's admin.",
    noModel: "No model to answer with yet. Choose one in askcat's Settings.",
    noSight: "This model can't see pictures. Choose one that can in askcat's Settings.",
    failed: 'The answer stopped: {why}', offline: "Can't reach your server.", tooMuch: 'Too much to ask about at once. Remove something.',
    wants: 'askcat wants to', allow: 'Allow', deny: "Don't allow", wantsMany: 'askcat wants to make {n} changes', applyAll: 'Apply all', applyPicked: 'Apply selected', discard: 'Discard', allowed: 'Allowed', denied: 'Not allowed', close: 'Close',
    asks: 'askcat asks', sendAnswer: 'Send', skip: 'Skip', sent: 'Sent', skipped: 'Skipped', nothing: 'Nothing is chosen, so nothing would be done.',
    missing: 'Fill in what is needed first.', newChat: 'New chat', lasting: "This can't be undone.",
    undo: 'Undo', redo: 'Redo', undone: 'Undone', redone: 'Done again', undoRest: 'Undo the rest', redoRest: 'Redo the rest', nothingMoved: 'Nothing could be changed', leftSince: '{n} changed since, so left as they are',
  },
  ko: {
    placeholder: '이것에 대해 물어보세요…', placeholderNone: '무엇이든 물어보세요…', send: '묻기', stop: '멈추기', copy: '복사', copied: '복사했어요',
    continue: 'askcat에서 이어 하기', remove: '빼기', tabs: '탭 {n}개', answeredBy: '{model}의 답', looking: '{app}에서 찾는 중…',
    thinking: '생각하는 중…', from: 'askcat',
    notForAccount: '이 계정에서는 askcat을 쓸 수 없어요. 서버 관리자에게 물어보세요.',
    noModel: '답할 모델이 아직 없어요. askcat 설정에서 골라 주세요.',
    noSight: '이 모델은 그림을 볼 수 없어요. askcat 설정에서 그림을 보는 모델을 골라 주세요.',
    failed: '답이 멈췄어요: {why}', offline: '서버에 연결할 수 없어요.', tooMuch: '한 번에 묻기에는 너무 많아요. 몇 가지를 빼 주세요.',
    wants: 'askcat이 이렇게 하려고 해요', allow: '허용', deny: '허용 안 함', wantsMany: 'askcat이 {n}가지를 바꾸려고 해요', applyAll: '모두 적용', applyPicked: '선택한 것만 적용', discard: '버리기', allowed: '허용했어요', denied: '허용하지 않았어요', close: '닫기',
    asks: 'askcat이 물어봐요', sendAnswer: '보내기', skip: '건너뛰기', sent: '보냈어요', skipped: '건너뛰었어요', nothing: '고른 것이 없어서 아무것도 하지 않아요.',
    missing: '필요한 것을 먼저 채워 주세요.', newChat: '새 대화', lasting: '되돌릴 수 없어요.',
    undo: '되돌리기', redo: '다시 하기', undone: '되돌렸어요', redone: '다시 했어요', undoRest: '나머지 되돌리기', redoRest: '나머지 다시 하기', nothingMoved: '바꿀 수 있는 게 없었어요', leftSince: '{n}개는 그사이 바뀌어서 그대로 두었어요',
  },
} as const
export type Words = { -readonly [K in keyof typeof ASK_WORDS.en]: string }
export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''))

// (loaded once the box is ready to be asked, so it's there by the time an answer's first words are: an app with no box loads none.
// Kept as it came, not through React's lazy: a Suspense boundary holds what it waited for back a while more, the Markdown's marks
// showing as they're typed meanwhile)
type MarkdownOf = typeof import('../markdown').Markdown
let markdown: MarkdownOf | null = null
const loadMarkdown = () => import('../markdown').then((m) => (markdown = m.Markdown))

/** askcat's mark (a cat-headed speech bubble), in the colour of the text around it */
export function AskcatMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M4 10 L4 3.5 L8.5 7 L15.5 7 L20 3.5 L20 10 C21.3 11 22 12.4 22 14 C22 17 19.6 19 16.5 19 L10.5 19 L5.5 22.5 L6.4 18.7 C3.9 18.1 2 16.3 2 14 C2 12.4 2.7 11 4 10 Z M6.8 13.6 A1.25 1.25 0 1 0 9.3 13.6 A1.25 1.25 0 1 0 6.8 13.6 Z M10.75 13.6 A1.25 1.25 0 1 0 13.25 13.6 A1.25 1.25 0 1 0 10.75 13.6 Z M14.7 13.6 A1.25 1.25 0 1 0 17.2 13.6 A1.25 1.25 0 1 0 14.7 13.6 Z" fillRule="evenodd" fill="currentColor" />
    </svg>
  )
}

/** A part of the context as a chip says it: its label, else its first words */
export function chipOf(p: AskPart, w: Words): { icon: ReactNode; text: string } {
  if (p.kind === 'tabs') return { icon: <Layers />, text: p.label || fill(w.tabs, { n: p.tabs.length }) }
  if (p.kind === 'picture') return { icon: <ImageIcon />, text: p.label || 'Picture' }
  if (p.kind === 'file') return { icon: <FileText />, text: p.label || 'File' }
  if (p.kind === 'scope') return { icon: <Layers />, text: p.label }
  const t = p.text.replace(/\s+/g, ' ').trim()
  return { icon: <Type />, text: p.label || (t.length > 40 ? t.slice(0, 40) + '…' : t) }
}

/** What a card says will be done: its own words, else the tool's name */
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/[.:]$/, '').toLowerCase()
export const cardText = (c: AskCard) => (typeof c.text === 'string' && c.text ? c.text : typeof c.tool === 'string' ? c.tool : typeof c.name === 'string' ? c.name : c.id)

/** What `doing` says, if it's something to show: a string, or a tool of an app's ("Looking in bibcat…") */
export function doingOf(d: unknown, w: Words): string {
  if (typeof d === 'string') return d
  if (d && typeof d === 'object') {
    const o = d as { text?: unknown; app?: unknown }
    if (typeof o.text === 'string') return o.text
    if (typeof o.app === 'string') return fill(w.looking, { app: o.app })
  }
  return ''
}

export function whyOf(e: unknown, w: Words): string {
  // (409: askcat's own words for why not now (a locked model, say), as they are; not one of the short codes the undo is told)
  if (e instanceof AskError && e.status === 409 && e.message && !/^[a-z-]+$/.test(e.message)) return e.message
  if (e instanceof AskError) return e.status === 413 ? w.tooMuch : e.status === 0 || e.status >= 502 ? w.offline : fill(w.failed, { why: e.message })
  return w.offline
}

type Said = { card: string; say: 'once' | 'no'; question?: boolean }
/** id, at (1.13.0): askcat's turn, and when, for going back to before it (/rewind) */
export type Turn = { asked: string; answer: string; id?: string; at?: number }

/** A question as `prepare` gets it: what will be asked, and whether it's the chat's first */
export type AskPrepare = AskOptions & { first: boolean }
export type AskQuick = { label: string; prompt: string; context?: AskPart[] }

export type AskBoxProps = {
  /** the app the box is in (its own path, /api/<app>/_ask, is what it asks at) */
  app: string
  /** what it's about: shown as chips, each with × */
  context?: AskPart[]
  lang?: Lang
  /** inline: as wide as its place, at most 720 px; popover: 420 px (a phone: its width less 16 px), by `anchor`, kept on screen;
   *  panel: its parent's height and width (a side panel), the turns scrolling, the field at the bottom */
  placement?: 'inline' | 'popover' | 'panel'
  anchor?: { left: number; top: number; right?: number; bottom: number; width?: number; height?: number } | null
  onClose?: () => void
  /** the context changed (a chip removed) */
  onContextChange?: (parts: AskPart[]) => void
  /** createAsk(app), if the page has one already (or a test's) */
  ask?: Ask
  className?: string
  /** go on in this chat (1.12.0): its earlier turns shown (askcat's, else `said`) */
  chat?: string
  /** a new chat was started (its id), or New chat pressed ('') */
  onChat?: (chat: string) => void
  /** earlier turns to show when askcat gives none */
  said?: Turn[]
  /** asks that send at once, as chips */
  quick?: AskQuick[]
  /** called before each question is asked, to add to it (a file part on a chat's first) */
  prepare?: (o: AskPrepare) => AskOptions | Promise<AskOptions>
  /** words of the answer made buttons (keep it the same object) */
  refs?: MarkdownRefs
}

export type AskRunOptions = {
  app: string; ask?: Ask; lang?: Lang; chat?: string; said?: Turn[]
  /** a new chat was started (its id; lost: askcat no longer had the one gone on in, so this is a new one: 1.13.0), or New chat ('') */
  onChat?: (chat: string, lost?: boolean) => void
  prepare?: (o: AskPrepare) => AskOptions | Promise<AskOptions>
  /** keep: false (1.13.0, the command window's): its questions not kept in askcat's chats unless gone on with there */
  keep?: boolean
  /** the model chosen (1.13.0, the command window's picker): sent with each question; askcat's default when not given */
  model?: string
  /** how hard it thinks (1.13.0, the window's /effort): sent with each question; the chat's, else askcat's default, when not given */
  effort?: AskEffort
  /** (1.13.0) askcat refusing a question as it starts (a 409: a locked model, say) taken by the caller: true, and nothing of it is
   *  kept here (the question not shown as asked, no error), send says 'refused' and the caller does what it will */
  refused?: (e: AskError) => boolean
}

/** A run's machinery (1.13.0, taken out of AskBox for the command window too): the status, the question asked and its answer as it
 *  comes, the cards and what was said to them, the chat gone on in; send, stop, a new chat, a card answered */
export function useAskRun({ app, ask: given, lang = pageLang(), chat: chatGiven, said: saidGiven, onChat, prepare, keep, model, effort, refused }: AskRunOptions) {
  const effortRef = useRef(effort)
  effortRef.current = effort
  const refusedRef = useRef(refused)
  refusedRef.current = refused
  const w: Words = ASK_WORDS[lang] ?? ASK_WORDS.en
  const ask = useMemo(() => given ?? createAsk(app), [given, app])
  const [status, setStatus] = useState<AskStatus | null>(null)
  const [state, setState] = useState<AskState | null>(null)
  const [asked, setAsked] = useState('')
  const [error, setError] = useState('')
  const [said, setSaid] = useState<Said[]>([])
  const [busy, setBusy] = useState(false)
  const run = useRef<AskRun | null>(null)
  const chat = useRef('')
  const following = useRef(true)
  const [Md, setMd] = useState<MarkdownOf | null>(() => markdown)
  const [past, setPast] = useState<Turn[]>([])
  const [chatId, setChatId] = useState(chatGiven ?? '')
  const [answers, setAnswers] = useState<Record<string, ViewAnswer>>({})
  const onChatRef = useRef(onChat)
  onChatRef.current = onChat
  const modelRef = useRef(model)
  modelRef.current = model

  // (go on in a chat given: its earlier turns, from askcat, else as the page gave them, else none: shown as continued all the same)
  useEffect(() => {
    if (!chatGiven || chatGiven === chat.current) return
    chat.current = chatGiven
    setChatId(chatGiven); setPast([]); setState(null); setAsked(''); setSaid([]); setError('')
    let live = true
    ask.turns(chatGiven).then((t) => { if (live && chat.current === chatGiven) setPast(t?.length ? t.map((x) => ({ asked: x.asked, answer: x.answer, ...(x.id && { id: x.id }), ...(x.at && { at: x.at }) })) : saidGiven ?? []) },
      () => { if (live) setPast(saidGiven ?? []) })
    return () => { live = false }
  }, [chatGiven, ask])

  useEffect(() => {
    let live = true
    ask.status().then((s) => live && setStatus(s), (e) => live && setStatus({ ready: false, why: e instanceof AskError && e.status === 503 ? 'none' : 'offline' }))
    return () => { live = false }
  }, [ask])
  useEffect(() => {
    if (!status?.ready) return
    let live = true
    if (!Md) loadMarkdown().then((m) => live && setMd(() => m), () => {})
    return () => { live = false }
  }, [status?.ready])

  const writing = busy && !state?.done && !error
  const sentAt = useRef(0)
  /** more (1.13.0): what else to ask with (a skill) */
  const send = useCallback(async (typed: string, firstContext: AskPart[] = [], extra?: AskPart[], shown?: string, more?: Pick<AskOptions, 'skill'>): Promise<boolean | 'refused'> => {
    const prompt = typed.trim()
    if (!prompt || writing) return false
    if (!Md) loadMarkdown().then((m) => setMd(() => m), () => {})
    const was = { asked, state }
    if (asked) setPast((p) => [...p, { asked, answer: state?.text ?? '', ...(state?.turn && { id: state.turn }), ...(sentAt.current && { at: sentAt.current }) }])
    sentAt.current = Date.now()
    setAsked((shown ?? prompt).trim()); setError(''); setSaid([]); setState(null); setBusy(true); following.current = true
    const first = !chat.current
    let o: AskOptions = { prompt, context: extra ?? (first ? firstContext : []), ...(chat.current && { chat: chat.current }), lang, can: ['view', 'question'],
      ...(keep === false && { keep: false }), ...(modelRef.current && { model: modelRef.current }),
      ...(effortRef.current && { effort: effortRef.current }), ...(more?.skill && { skill: more.skill }) }
    let r: AskRun
    // (a chat askcat no longer has (404 as it starts, nothing heard yet): asked again in a new one, and the page told it was lost)
    let lost = false
    for (;;) {
      try {
        if (prepare) o = await prepare({ ...o, first: first || lost })
        r = ask.start(o)
      } catch (e) {
        setError(whyOf(e, w)); setBusy(false)
        return true
      }
      run.current = r
      let heard = false, again = false, refusedNow = false
      try {
        for await (const s of r) {
          if (run.current !== r) return true
          heard = true
          if (s.chat && s.chat !== chat.current) { chat.current = s.chat; setChatId(s.chat); onChatRef.current?.(s.chat, lost) }
          setState(s)
          if (s.error) setError(fill(w.failed, { why: s.error }))
        }
      } catch (e) {
        if (run.current === r && !heard && !lost && o.chat && e instanceof AskError && e.status === 404) {
          lost = true
          chat.current = ''
          const { chat: _gone, ...rest } = o
          void _gone
          o = { ...rest, context: extra ?? firstContext }
          again = true
        } else if (run.current === r && !heard && e instanceof AskError && e.status === 409 && refusedRef.current?.(e)) {
          // (as if not asked: what was shown before, back)
          refusedNow = true
          setAsked(was.asked); setState(was.state)
          if (was.asked) setPast((p) => p.slice(0, -1))
        } else if (run.current === r) setError(whyOf(e, w))
      } finally {
        if (run.current === r && !again) setBusy(false)
      }
      if (refusedNow) return 'refused'
      if (!again) return true
    }
  }, [writing, ask, lang, w, Md, asked, state, prepare, keep])

  const newChat = useCallback(() => {
    const r = run.current
    if (r && busy) void r.stop().catch(() => {})
    run.current = null; chat.current = ''
    setChatId(''); setPast([]); setState(null); setAsked(''); setSaid([]); setError(''); setBusy(false); setAnswers({})
    onChatRef.current?.('')
  }, [busy])

  // (1.13.0, /rewind: the chat's turns from `from` on taken away here (askcat cut them from the chat itself), what was taken given
  // back for its Undo; put back by put)
  const cut = useCallback((from: number) => {
    const all: Turn[] = [...past, ...(asked ? [{ asked, answer: state?.text ?? '', ...(state?.turn && { id: state.turn }), ...(sentAt.current && { at: sentAt.current }) }] : [])]
    const was = { past, asked, state, said, at: sentAt.current }
    setPast(all.slice(0, from)); setAsked(''); setState(null); setSaid([]); setError('')
    return was
  }, [past, asked, state, said])
  const put = useCallback((was: ReturnType<typeof cut>) => {
    setPast(was.past); setAsked(was.asked); setState(was.state); setSaid(was.said); sentAt.current = was.at
  }, [])
  /** the chat's turns as shown, the one being asked last: for /rewind */
  const turnsNow: Turn[] = [...past, ...(asked ? [{ asked, answer: state?.text ?? '', ...(state?.turn && { id: state.turn }), ...(sentAt.current && { at: sentAt.current }) }] : [])]

  const stop = useCallback(() => { const r = run.current; if (r) void r.stop().catch(() => {}); setBusy(false) }, [])
  const answerCard = useCallback(async (card: AskCard, say: 'once' | 'no', answer?: ViewAnswer) => {
    const r = run.current
    if (!r) return
    setSaid((s) => [...s, { card: card.id, say, question: card.kind === 'question' }])
    try { await r.approve(card.id, say, '', say === 'once' ? answer : undefined) } catch (e) { setError(whyOf(e, w)) }
  }, [w])

  const card = state?.card && !said.some((x) => x.card === state.card!.id) ? state.card : null
  return { ask, w, status, state, asked, error, said, busy, writing, past, chatId, answers, setAnswers, Md, card, following, send, newChat, stop, answerCard, cut, put, turnsNow }
}

export function AskBox({ app, context = [], lang = pageLang(), placement = 'inline', anchor, onClose, onContextChange, ask: given, className, chat: chatGiven, onChat, said: saidGiven, quick, prepare, refs }: AskBoxProps) {
  const a = useAskRun({ app, ask: given, lang, chat: chatGiven, said: saidGiven, onChat, prepare })
  const { ask, w, status, state, asked, error, said, busy, writing, past, chatId, answers, setAnswers, Md, card, following, stop, answerCard } = a
  const [parts, setParts] = useState<AskPart[]>(context)
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const answer = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<CSSProperties>({})
  const panel = placement === 'panel'

  useEffect(() => setParts(context), [context])

  // (focus to the field as it opens, back where it was as it closes)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    return () => { if (before && document.contains(before)) before.focus({ preventScroll: true }) }
  }, [])
  useEffect(() => {
    if (status?.ready) field.current?.focus({ preventScroll: true })
  }, [status?.ready])

  // (the field: one line to start with, up to 8, then it scrolls)
  useLayoutEffect(() => {
    const f = field.current
    if (!f) return
    f.style.height = 'auto'
    const line = parseFloat(getComputedStyle(f).lineHeight) || 20
    f.style.height = `${Math.min(f.scrollHeight, line * 8 + 12)}px`
  }, [text, status?.ready])

  // (a popover: by its anchor, below it if there's room, else above; never off the screen)
  useLayoutEffect(() => {
    if (placement !== 'popover') return
    const at = () => {
      const width = Math.min(420, window.innerWidth - 16), b = box.current?.getBoundingClientRect()
      const height = b?.height ?? 120, an = anchor ?? { left: (window.innerWidth - width) / 2, top: window.innerHeight / 3, bottom: window.innerHeight / 3 }
      const left = Math.max(8, Math.min(an.left, window.innerWidth - width - 8))
      const below = an.bottom + 8, above = an.top - 8 - height
      const top = below + height <= window.innerHeight - 8 || above < 8 ? Math.max(8, Math.min(below, window.innerHeight - height - 8)) : above
      setPlace({ position: 'fixed', left, top, width, zIndex: 50 })
    }
    at()
    window.addEventListener('resize', at)
    const o = new ResizeObserver(at)
    if (box.current) o.observe(box.current)
    return () => { window.removeEventListener('resize', at); o.disconnect() }
  }, [placement, anchor])

  // (the answer follows its end while written, unless scrolled up)
  useLayoutEffect(() => {
    const el = answer.current
    if (el && following.current) el.scrollTop = el.scrollHeight
  }, [state?.text, state?.card, past.length])

  const send = useCallback(async (typed?: string, extra?: AskPart[]) => {
    const went = await a.send(typed ?? text, parts, extra)
    void went
  }, [a.send, text, parts])
  // (the field emptied as the question goes: only one typed, and only once it's taken)
  const sendTyped = () => { if (!text.trim() || writing) return; setText(''); void a.send(text, parts) }

  const newChat = useCallback(() => {
    a.newChat()
    field.current?.focus({ preventScroll: true })
  }, [a.newChat])

  const keys = (e: KeyEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendTyped() }
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || !box.current?.contains(document.activeElement)) return
      e.preventDefault()
      if (writing) stop()
      else if (placement === 'popover' || onClose) onClose?.()
      else field.current?.blur()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [writing, stop, onClose, placement])

  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t) }, [copied])

  if (!status || (!status.ready && (status.why === 'none' || status.why === 'off'))) return null
  const model = status.ready ? status.model : undefined
  const shell = `corecat-ask text-foreground bg-card flex flex-col gap-2 rounded-xl border p-2 text-sm shadow-sm ${placement === 'popover' ? 'max-h-[calc(100dvh-16px)] shadow-lg' : panel ? 'h-full min-h-0 w-full' : 'w-full max-w-[720px]'} ${className ?? ''}`
  const md = (t: string, writing = false) => (Md ? <Md text={t} writing={writing} lang={lang} refs={refs} /> : <div className="whitespace-pre-wrap">{t}</div>)

  if (!status.ready) {
    const why = status.why === 'account' ? w.notForAccount : status.why === 'no-model' ? w.noModel : status.why === 'no-sight' ? w.noSight : w.offline
    return (
      <div ref={box} className={shell} style={place} data-ask-box="" data-not-ready={status.why}>
        <div className="flex items-center gap-2 px-1 py-1"><AskcatMark className="text-[var(--ask-ink)] size-5 shrink-0" /><span className="text-muted-foreground" role="status">{why}</span>
          {onClose && <button type="button" aria-label={w.close} onClick={onClose} className="text-muted-foreground hover:text-foreground ml-auto grid size-6 place-items-center rounded-md [&_svg]:size-3.5"><X /></button>}</div>
      </div>
    )
  }

  const shown = asked || state || (panel && past.length > 0)
  const done = !!state?.done && !error
  const btn = 'hover:text-foreground hover:bg-accent inline-flex items-center gap-1 rounded-md px-1.5 py-1 [&_svg]:size-3.5'
  const continueIn = chatId && <button type="button" data-ask-continue="" onClick={() => void ask.openInAskcat(chatId).then((u) => window.open(u, '_blank', 'noopener'))} className={btn}><ExternalLink />{w.continue}</button>
  const newChatButton = chatId && !writing && <button type="button" data-ask-new="" onClick={newChat} className={btn}><Plus />{w.newChat}</button>
  return (
    <div ref={box} className={shell} style={place} data-ask-box="" data-placement={placement} role={placement === 'popover' ? 'dialog' : undefined} aria-label="askcat">
      {panel && chatId && (
        <div className="text-muted-foreground flex flex-wrap items-center gap-1 text-xs" data-ask-head="">{newChatButton}<span className="ml-auto">{continueIn}</span></div>
      )}
      {parts.length > 0 && !chatId && (
        <div className="flex flex-wrap gap-1.5 px-1 pt-1" data-ask-chips="">
          {parts.map((p, i) => { const c = chipOf(p, w); return (
            <span key={i} className="bg-[var(--ask-selected)] text-foreground inline-flex max-w-[240px] items-center gap-1 rounded-md py-0.5 pr-0.5 pl-1.5 text-xs [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-[var(--ask-ink)]" data-ask-chip={p.kind}>
              {c.icon}<span className="truncate">{c.text}</span>
              <button type="button" aria-label={`${w.remove}: ${c.text}`} title={w.remove} disabled={busy} onClick={() => { const n = parts.filter((_, j) => j !== i); setParts(n); onContextChange?.(n) }}
                className="text-muted-foreground hover:text-foreground grid size-5 place-items-center rounded [&_svg]:size-3"><X /></button>
            </span>) })}
        </div>
      )}
      {(shown || panel) && (
        <div ref={answer} onScroll={(e) => { const a = e.currentTarget; following.current = a.scrollHeight - a.scrollTop - a.clientHeight < 24 }}
          className={`${panel ? 'min-h-0 flex-1' : card ? 'max-h-[75vh] min-h-0' : 'max-h-[50vh] min-h-0'} overflow-y-auto px-1.5`} data-ask-answer="" aria-live="polite">
          {panel && past.map((t, i) => (
            <div key={i} className="mb-3 border-b pb-2" data-ask-turn={i}>
              <p className="text-muted-foreground mb-1.5 text-xs" data-ask-asked="">{t.asked}</p>
              {md(t.answer)}
            </div>
          ))}
          {asked && <p className="text-muted-foreground mb-1.5 text-xs" data-ask-asked="">{asked}</p>}
          {state?.text ? md(state.text, writing) : !error && !card && writing && (
            <p className="text-muted-foreground animate-pulse" data-ask-doing="">{doingOf(state?.doing, w) || w.thinking}</p>
          )}
          {state?.text && writing && doingOf(state.doing, w) && <p className="text-muted-foreground mt-1 text-xs" data-ask-doing="">{doingOf(state.doing, w)}</p>}
          {said.map((s) => <p key={s.card} className="text-muted-foreground mt-1 text-xs" data-ask-said={s.say}>{s.question ? (s.say === 'once' ? w.sent : w.skipped) : s.say === 'once' ? w.allowed : w.denied}</p>)}
          {card && <Card card={card} w={w} lang={lang} md={Md ? (t: string) => <Md text={t} lang={lang} /> : undefined}
            answer={answers[card.id]} setAnswer={(a) => setAnswers((x) => ({ ...x, [card.id]: a }))} onSay={answerCard} />}
          {error && <p className="text-destructive mt-1" role="alert" data-ask-error="">{error}</p>}
          {!writing && state?.steps?.some((x) => x.app === app) && (
            <div className="mt-2 flex flex-col gap-1" data-ask-steps="">
              {state.steps.filter((x) => x.app === app).map((x) => <StepRow key={x.id} step={x} ask={ask} w={w} lang={lang} />)}
            </div>
          )}
          {done && (
            <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-1 text-xs" data-ask-foot="">
              <button type="button" data-ask-copy="" onClick={() => void navigator.clipboard?.writeText(state.text).then(() => setCopied(true))} className={btn}>{copied ? <Check /> : <Copy />}{copied ? w.copied : w.copy}</button>
              {!panel && continueIn}
              {!panel && newChatButton}
              {model && <span className="ml-auto px-1" data-ask-model="">{fill(w.answeredBy, { model })}</span>}
            </div>
          )}
        </div>
      )}
      {quick && quick.length > 0 && !writing && (
        <div className="flex flex-wrap gap-1.5 px-1" data-ask-quick="">
          {quick.map((q, i) => (
            <button key={i} type="button" data-ask-quick-item={i} onClick={() => void send(q.prompt, q.context)}
              className="hover:bg-[var(--ask-selected)] rounded-full border px-2.5 py-0.5 text-xs text-[var(--ask-ink)] focus-visible:ring-2 focus-visible:ring-[var(--ask-ink)]/50 focus-visible:outline-none">{q.label}</button>
          ))}
        </div>
      )}
      <div className="focus-within:border-[var(--ask-ink)] flex shrink-0 items-end gap-1.5 rounded-lg border bg-[var(--background)] p-1 transition-colors">
        <span className="grid size-8 shrink-0 place-items-center text-[var(--ask-ink)]" title={w.from}><AskcatMark className="size-5" /></span>
        <textarea ref={field} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keys} data-ask-field=""
          placeholder={parts.length ? w.placeholder : w.placeholderNone} aria-label={parts.length ? w.placeholder : w.placeholderNone}
          className="placeholder:text-muted-foreground max-h-none min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1.5 leading-5 outline-none" />
        {writing ? (
          <button type="button" aria-label={w.stop} title={w.stop} onClick={stop} data-ask-stop=""
            className="grid size-8 shrink-0 place-items-center rounded-md bg-[var(--ask-surface)] text-white hover:bg-[var(--ask-ink)] focus-visible:ring-2 focus-visible:ring-[var(--ask-ink)]/50 focus-visible:outline-none [&_svg]:size-3.5 [&_svg]:fill-current"><Square /></button>
        ) : (
          <button type="button" aria-label={w.send} title={w.send} onClick={sendTyped} disabled={!text.trim()} data-ask-send=""
            className="grid size-8 shrink-0 place-items-center rounded-md bg-[var(--ask-surface)] text-white hover:bg-[var(--ask-ink)] focus-visible:ring-2 focus-visible:ring-[var(--ask-ink)]/50 focus-visible:outline-none disabled:opacity-40 [&_svg]:size-4"><ArrowUp /></button>
        )}
      </div>
    </div>
  )
}

const primary = 'rounded-md bg-[var(--ask-surface)] px-3 py-1 text-xs font-medium text-white hover:bg-[var(--ask-ink)] focus-visible:ring-2 focus-visible:ring-[var(--ask-ink)]/50 focus-visible:outline-none disabled:opacity-40 disabled:hover:bg-[var(--ask-surface)]'
const secondary = 'hover:bg-accent rounded-md border px-3 py-1 text-xs font-medium focus-visible:ring-2 focus-visible:ring-[var(--ask-ink)]/50 focus-visible:outline-none'

/** One step a tool did (1.12.0): undone at once, and redone; each press once (two tabs, or the model's undo too: the server does it once) */
export function StepRow({ step, ask, w, lang, bare }: { step: AskStep; ask: Ask; w: Words; lang: Lang; /** (1.13.0) just Undo, what it undoes said above it */ bare?: boolean }) {
  // (way: the last press's direction. Part-way (1.13.0), the button goes on that way with what's left)
  type Now = { state: AskUndone['state']; way: 'undo' | 'redo'; left: number; done: number; busy?: boolean; error?: string; pressed?: boolean }
  const [now, setNow] = useState<Now>({ state: 'done', way: 'undo', left: 0, done: 0 })
  const label = step.labels?.[lang] ?? step.label ?? ''
  const direction = now.state === 'done' ? 'undo' : now.state === 'undone' ? 'redo' : now.way
  const go = async () => {
    setNow((n) => ({ ...n, busy: true, error: undefined }))
    try {
      const r = await ask.undo(step, direction)
      setNow({ state: r.state, way: direction, left: r.skipped?.length ?? 0, done: r.done, pressed: true })
    } catch (e) {
      // (done already, from another tab or by the model: as it now is)
      if (e instanceof AskError && e.status === 409 && (e.message === 'already-undone' || e.message === 'already-done'))
        setNow({ state: e.message === 'already-undone' ? 'undone' : 'done', way: direction, left: 0, done: 0, pressed: true })
      else setNow((n) => ({ ...n, busy: false, error: whyOf(e, w) }))
    }
  }
  const moved = now.pressed || now.error
  const said = now.error ?? [
    !now.done && now.left ? w.nothingMoved : now.state === 'undone' || (now.state === 'partly' && now.way === 'undo') ? w.undone : w.redone,
    now.left ? fill(w.leftSince, { n: now.left }) : '',
  ].filter(Boolean).join(' · ')
  const says = now.state === 'partly' ? (direction === 'undo' ? w.undoRest : w.redoRest) : direction === 'undo' ? w.undo : w.redo
  return (
    <div className="text-muted-foreground flex flex-wrap items-center gap-1 text-xs" data-ask-step={step.id} data-ask-step-state={now.state}>
      <button type="button" data-ask-undo="" disabled={now.busy} onClick={() => void go()}
        className="hover:text-foreground hover:bg-accent inline-flex items-center gap-1 rounded-md border px-1.5 py-1 disabled:opacity-50 [&_svg]:size-3.5">
        {direction === 'undo' ? <Undo2 /> : <Redo2 />}{says}{label && !bare && <span className="text-foreground max-w-[260px] truncate">{label}</span>}
      </button>
      {moved && <span role="status" data-ask-step-said="">{said}</span>}
    </div>
  )
}

/** A card the run waits on: a change (Allow / Don't allow) or a question (Send / Skip), with its view if it has one this page can draw */
export function Card({ card, w, lang, md, answer, setAnswer, onSay }: {
  card: AskCard; w: Words; lang: Lang; md?: (t: string) => ReactNode
  answer?: ViewAnswer; setAnswer: (a: ViewAnswer) => void; onSay: (card: AskCard, say: 'once' | 'no', answer?: ViewAnswer) => void
}) {
  const view = canDraw(card.view) ? card.view : null
  const value = useMemo(() => (view ? answer ?? viewDefaults(view) : {}), [view, answer])
  const question = card.kind === 'question'
  const nothing = !!view && !question && answerSays(view, value) === 'no'
  const missing = view ? viewMissing(view, value) : []
  const text = cardText(card)
  // (the changes a run gathered, as one card (askcat's, 1.13.0): all of them, those still ticked, or none; one step to undo)
  const many = card.batch === true && !question && !!view
  const all = useMemo(() => (view ? viewDefaults(view) : {}), [view])
  const picked = many && JSON.stringify(value) !== JSON.stringify(all)
  const wants = many ? fill(w.wantsMany, { n: typeof card.count === 'number' ? card.count : '' }).replace(/ {2,}/g, ' ') : w.wants
  return (
    <div className="my-2 rounded-lg border border-[var(--ask-surface)]/50 bg-[var(--ask-selected)] p-2.5" role="group" aria-label={question ? w.asks : wants} data-ask-card={card.id} data-ask-kind={question ? 'question' : 'change'} data-ask-batch={many ? '' : undefined}>
      <p className="text-[var(--ask-ink)] mb-1 text-xs font-medium">{question ? w.asks : wants}</p>
      {(!view || !question) && !(many && Array.isArray(card.steps) && card.steps.length) && <p className="mb-2 break-words whitespace-pre-wrap" data-ask-card-text="">{view ? text.split('\n')[0] : text}</p>}
      {card.lasting === true && !question && !(many && Array.isArray(card.steps) && card.steps.length) && <p className="text-destructive -mt-1 mb-2 text-xs font-medium" data-ask-card-lasting="">{w.lasting}</p>}
      {view && many && Array.isArray(card.steps) && card.steps.length > 0
        ? <div className="bg-card mb-2 rounded-md border p-2.5"><Timeline steps={card.steps} view={view} value={value} onChange={setAnswer} lang={lang} markdown={md} done={appliedOf(card.applied)?.items ?? []} /></div>
        : view && <div className="bg-card mb-2 rounded-md border p-2"><AskView view={view} value={value} onChange={setAnswer} lang={lang} markdown={md}
        summary={question || !view.summary || norm(view.summary) !== norm(text.split('\n')[0] ?? '')} /></div>}
      {(nothing || missing.length > 0) && <p className="text-muted-foreground mb-2 text-xs" data-ask-card-note="">{nothing ? w.nothing : w.missing}</p>}
      {/* (its buttons kept in sight at the foot of the answer as a long card scrolls under them: 1.12.0) */}
      <div className="sticky bottom-0 z-[1] -mx-2.5 -mb-2.5 flex gap-2 rounded-b-lg bg-[var(--ask-selected)] px-2.5 pt-1 pb-2.5" data-ask-card-buttons="">
        {many ? (
          <>
            <button type="button" data-ask-allow="" data-ask-apply-all="" onClick={() => onSay(card, 'once', all)} className={primary}>{w.applyAll}</button>
            {picked && <button type="button" data-ask-apply-picked="" disabled={nothing || missing.length > 0} onClick={() => onSay(card, 'once', value)} className={secondary}>{w.applyPicked}</button>}
            <button type="button" data-ask-deny="" onClick={() => onSay(card, 'no')} className={secondary}>{w.discard}</button>
          </>
        ) : (
          <>
            <button type="button" data-ask-allow="" disabled={nothing || missing.length > 0} onClick={() => onSay(card, 'once', view ? value : undefined)} className={primary}>{question ? w.sendAnswer : w.allow}</button>
            <button type="button" data-ask-deny="" onClick={() => onSay(card, 'no')} className={secondary}>{question ? w.skip : w.deny}</button>
          </>
        )}
      </div>
    </div>
  )
}

export { AskView, VIEW_WORDS, type AskViewProps } from './view'
export { Timeline, type TimelineStep } from './timeline'
export { useSlash, SlashMenu, slashFind, SLASH_WORDS, type SlashCommand, type SlashItem, type SlashOptions } from './slash'
export { ModelMenu, EffortMenu, MODEL_WORDS, type ModelMenuProps } from './models'
export { AskCat, CAT_FACES, type AskCatProps, type CatFace, type CatItem } from './cat'
export { closesAfter, type CloseMode } from './close-after'
export { CommandWindow, openCommand, closeCommand, forgetRecentCommands, COMMAND_WORDS, type CommandWindowProps, type ScopeItem, type CommandSuggestion, type PreviewCard } from './command'
export { answerSays, canDraw, viewDefaults, viewMissing, type View, type ViewAnswer } from '@corecat/client'

export default AskBox
