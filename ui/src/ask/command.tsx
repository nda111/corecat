// CommandWindow (1.13.0): askcat in every app, one design (the user's, 2026-12-28; .claude/tasks/135 and csw-studio's 04): askcat's cat
// always sitting at the bottom right; a click on it, or ⌘K / Ctrl+K, opens a box in the upper third (a sheet from the bottom on a phone)
// with what it's about (scope chips), suggestions and the commands asked before. Asked, the box flies into the cat, which works where
// it sits, its face and its bubble's words following what askcat is doing; a change grows out of its bubble as a card, the things it
// would change marked in the page (`preview`); done, it says so with an Undo for a while, then rests. A click opens the box again,
// with the last of it. Every change of state moves on a spring; with less motion asked, plain fades.
//
//   <CommandWindow app="bibcat" lang="ko" item={{ at: 'head', svg: <Mortarboard /> }} account={me.id}
//     scope={() => [{ id: 'picked', of: 'picked', label: '참고문헌 3개', items }, { id: 'lib', of: 'app', label: '서재 전체' }]}
//     suggestions={(scope) => [{ label: '중복 찾기', prompt: '중복된 참고문헌을 찾아 줘' }]}
//     preview={(card) => markRows(card.marks)} />          (returns the function that clears the marks)
//   openCommand({ scope: 'picked', prompt: '…' })        from anywhere in the page: the window opens so
//
// What the apps give: scope (called each time it opens), suggestions (their words, in the page's language), the item the cat holds
// (`item`, drawn in the cat's 120×140 box: see cat.tsx), preview. The cat's words are corecat's. No cat where askcat isn't on the server
// or its admin turned it off; for an account without askcat or a model, the cat is there and its box says how to set it up.
// pinned (pdfcat's reader): the box stays open at the right while the person reads (no dimming, no closing on a click outside), the
// answers and cards in it; it says its width (--corecat-ask-pinned-width on the page's root, and onPlace) for the page to fit beside it.
// The cat's place: --corecat-cat-right and --corecat-cat-bottom on the page (or `place`), and its bubble and card go with it.
// Questions are asked with keep: false (not filling askcat's chats); "Continue in askcat" keeps one and opens it there.
// Recent commands: the person's own words only, in the browser, per app and account; forgetRecentCommands() (signing out) clears them.
import type { AskCard, AskPart, AskStep, ViewAnswer } from '@corecat/client'
import { canDraw, pageLang, viewDefaults } from '@corecat/client'
import { ArrowDown, ArrowDownRight, ArrowUp, Check, ChevronDown, Clock, Gauge, RotateCcw, Download, ExternalLink, FileText, FolderOpen, Globe, Lock, Monitor, Paperclip, Pin, Plus, Sparkles, Square, Star, X } from 'lucide-react'
import { toast } from 'sonner'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react'
import type { MarkdownRefs } from '../markdown'
import { useStill } from '../motion'
import { driveHere, onDriveHere } from '../drive/here'
import { touchScreen, useBack } from '../lib/back'
import { Themed } from '../lib/themed'
import { createFiles } from '@corecat/client/files'
import { AskCat, type CatFace, type CatItem } from './cat'
import { ChoiceMenu } from '../components/choice-menu'
import { closesAfter, type CloseMode } from './close-after'
import { Card, StepRow, Timeline, chipOf, doingOf, fill, useAskRun, type AskPrepare, type Lang } from './index'
import type { Ask, AskChatInfo, AskEffort, AskModel, AskOtherProvider, AskNeed, AskOptions, AskRewindView, AskSkill } from '@corecat/client'
import { useSlash } from './slash'
import { EffortMenu, ModelMenu } from './models'
import { AskError } from '@corecat/client'

export const COMMAND_WORDS = {
  en: {
    cat: 'askcat', open: 'Ask askcat', shortcut: '⌘K', placeholder: 'What should askcat do?', scope: 'About', suggestions: 'Try',
    recent: 'Asked before', done: 'Done', answered: 'Answered', open_: 'Open', failed: "That didn't work", newCommand: 'New', newBelow: 'New', appliedN: 'Made {n} changes', earlier: 'Earlier chats', findChat: 'Find a chat', chatsHere: 'Here', chatsElsewhere: 'Elsewhere', untitled: 'A chat',
    close: 'Close', setUp: 'Set askcat up', waiting: 'Shall I?', kept: "Couldn't keep this chat in askcat.",
    attach: 'Attach a file', myFiles: 'From My files', computer: 'From this computer', notSent: "The file couldn't be put in.", sendingFile: 'Putting in {name}…',
    download: 'Download', remove: 'Remove', model: 'Model', byDefault: 'Default', answeredBy: 'Answered by {name}',
    outside: "This model runs outside your server ({provider}). What you're looking at may leave it.", outsideSome: 'e.g. OpenAI', openAskcat: 'Open askcat', unlocking: 'Unlocking…', lockedHeld: 'To use {provider}, open askcat once', lockedFree: 'Ready now', sendAgain: 'Send again', locked: 'Locked: open askcat once to use it',
    emptyTitle: 'What shall I do?', emptyHint: "Ask about what you're looking at",
    closeWhen: 'After sending', closeAlways: 'Always close', closeAuto: 'Auto', closeNever: 'Keep open',
    closeAutoHint: 'Closes for a change to the page, stays open for a question', closeShort: { always: 'Close', auto: 'Auto', never: 'Open' },
    closedNote: 'Closed the window', keepOpen: 'Keep open',
    thisServer: 'This server', cloud: 'Cloud', otherServices: 'Others', connect: 'Connect',
    effort: 'Effort', effortAuto: 'Default', effortLevels: { low: 'Low', medium: 'Medium', high: 'High' }, effortNone: "This model doesn't take it",
    rewind: 'Go back', rewindHint: 'Pick a question: it and everything after it go, and its words come back to the field', rewindTo: 'Go back to here',
    rewindGone: '{n} questions go', rewindChanges: 'Undo the changes too', rewindKept: "Can't be undone: stays as it is", rewindDone: 'Went back {n} questions',
    rewindNone: 'Nothing asked yet in this chat', rewindUndone: '{n} changes undone', rewindFailed: "{n} couldn't be undone", cancel: 'Cancel', undoIt: 'Undo', undoNone: 'Nothing to undo',
    historyNone: 'No earlier chats', modelNone: 'Only one model here', noSuchModel: 'No model like "{name}"',
    cmd: { new: 'Start a new chat', history: 'Earlier chats', model: 'Choose the model (/model name)', effort: 'How hard it thinks (/effort low, medium, high)',
      rewind: 'Go back to an earlier question', undo: 'Undo the last change', close: 'Close the window after sending?', skills: 'Open the skills page', help: 'Every command and skill' },
  },
  ko: {
    cat: 'askcat', open: 'askcat에게 묻기', shortcut: 'Ctrl+K', placeholder: 'askcat에게 시킬 일을 적어 주세요', scope: '대상', suggestions: '이렇게 해 보세요',
    recent: '전에 물은 것', done: '다 했어요', answered: '답했어요', open_: '열기', failed: '앗, 잘 안 됐어요', newCommand: '새로', newBelow: '새 내용', appliedN: '{n}가지를 바꿨어요', earlier: '이전 대화', findChat: '대화 찾기', chatsHere: '여기서 한 대화', chatsElsewhere: '다른 곳에서', untitled: '대화',
    close: '닫기', setUp: 'askcat 설정하기', waiting: '이렇게 할까요?', kept: '이 대화를 askcat에 남기지 못했어요.',
    attach: '파일 첨부', myFiles: '내 파일에서', computer: '이 컴퓨터에서', notSent: '파일을 넣지 못했어요.', sendingFile: '{name} 넣는 중…',
    download: '내려받기', remove: '빼기', model: '모델', byDefault: '기본', answeredBy: '{name}이(가) 답했어요',
    outside: '이 모델은 서버 밖({provider})에서 돌아요. 보고 있는 내용이 밖으로 나갈 수 있어요.', outsideSome: 'OpenAI 등', openAskcat: 'askcat 열기', unlocking: '여는 중…', lockedHeld: '{provider} 모델을 쓰려면 askcat을 한 번 열어 주세요', lockedFree: '이제 쓸 수 있어요', sendAgain: '다시 보내기', locked: '잠겨 있어요: askcat을 한 번 열면 쓸 수 있어요',
    emptyTitle: '무엇을 할까요?', emptyHint: '지금 보고 있는 것에 대해 시켜 보세요',
    closeWhen: '보낸 뒤 창', closeAlways: '항상 닫기', closeAuto: '자동', closeNever: '닫지 않기',
    closeAutoHint: '페이지를 바꾸는 일이면 닫고, 묻는 말이면 열어 둬요', closeShort: { always: '닫기', auto: '자동', never: '열어 둠' },
    closedNote: '창을 닫았어요', keepOpen: '열어 두기',
    thisServer: '이 서버', cloud: '클라우드', otherServices: '다른 서비스', connect: '연결',
    effort: '생각 깊이', effortAuto: '기본', effortLevels: { low: '낮게', medium: '보통', high: '깊게' }, effortNone: '이 모델은 지원하지 않아요',
    rewind: '되돌아가기', rewindHint: '질문을 고르면 그 질문부터 뒤가 지워지고, 그 질문은 입력칸으로 돌아와요', rewindTo: '여기로 되돌아가기',
    rewindGone: '질문 {n}개가 지워져요', rewindChanges: '변경도 되돌리기', rewindKept: '되돌릴 수 없어서 그대로 둬요', rewindDone: '질문 {n}개 전으로 돌아갔어요',
    rewindNone: '이 대화에서 아직 물은 게 없어요', rewindUndone: '변경 {n}개를 되돌렸어요', rewindFailed: '{n}개는 되돌리지 못했어요', cancel: '취소', undoIt: '되돌리기', undoNone: '되돌릴 변경이 없어요',
    historyNone: '이전 대화가 없어요', modelNone: '여기서 쓸 수 있는 모델이 하나예요', noSuchModel: '"{name}" 같은 모델이 없어요',
    cmd: { new: '새 대화를 시작해요', history: '이전 대화를 열어요', model: '모델을 골라요 (/model 이름)', effort: '얼마나 깊이 생각할지 정해요 (/effort low, medium, high)',
      rewind: '앞의 질문으로 되돌아가요', undo: '마지막 변경을 되돌려요', close: '보낸 뒤 창을 닫을지 정해요', skills: '스킬 페이지를 열어요', help: '모든 커맨드와 스킬을 보여 줘요' },
  },
} as const
type CWords = { -readonly [K in Exclude<keyof typeof COMMAND_WORDS.en, 'closeShort' | 'effortLevels' | 'cmd'>]: string } & { closeShort: Record<CloseMode, string>; effortLevels: Record<AskEffort, string>; cmd: Record<CommandName, string> }
/** The window's own commands (1.13.0): English names after "/", what each does in the page's language */
const COMMANDS = ['new', 'history', 'model', 'effort', 'rewind', 'undo', 'close', 'skills', 'help'] as const
type CommandName = typeof COMMANDS[number]
const EFFORTS: AskEffort[] = ['low', 'medium', 'high']
/** A menu of the window's (a ChoiceMenu's button) opened as a key on it would */
const openMenuOf = (el: Element | null | undefined) => {
  if (!(el instanceof HTMLElement)) return false
  el.focus({ preventScroll: true })
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
  return true
}

/** What the cat says as it works, by what it's doing: some playful, some what's really running (doing's own words) */
const PLAY: Record<Lang, Partial<Record<CatFace, string[]>>> = {
  en: {
    thinking: ['Purring…', 'Thinking it over…', 'Mulling…', 'Tail swishing, pondering…'],
    reading: ['Sniffing the pages…', 'Reading line by line…', 'Turning pages…'],
    searching: ['Feeling around with whiskers…', 'Searching every corner…', 'Peeking under things…'],
    writing: ['Kneading it into place…', 'Tidying up…', 'Writing…'],
  },
  ko: {
    thinking: ['골골대는 중…', '곰곰이 생각하는 중…', '꼬리 흔들며 궁리하는 중…'],
    reading: ['논문 냄새 맡는 중…', '한 줄 한 줄 꼼꼼히 읽는 중…', '책장 넘기는 중…'],
    searching: ['수염으로 더듬는 중…', '구석구석 찾는 중…', '밑에 뭐가 있나 보는 중…'],
    writing: ['꾹꾹이로 옮기는 중…', '정리하는 중…', '쓰는 중…'],
  },
}
const KINDS: Record<string, CatFace> = { think: 'thinking', read: 'reading', search: 'searching', write: 'writing', change: 'writing' }

/** A scope chip: what the command is about. Its context, by default, a scope part (a reference, not the contents) */
/** needs (1.13.0): what of a skill's needs it gives (pdfcat's open document: ['document', 'page']; picked rows: ['items']; chosen text:
 *  ['selection']): the "/" menu shows the skills these fit, and picking one that needs what another chip gives chooses that chip */
export type ScopeItem = { id: string; label: string; of: 'picked' | 'place' | 'app'; items?: { id: string; label: string }[]; more?: number; context?: AskPart[]; ref?: string; needs?: AskNeed[] }
/** prompt: what's sent; shown (1.13.0): the words shown as asked and kept among the commands asked before (else the prompt) */
export type CommandSuggestion = { label: string; prompt: string | (() => Promise<{ prompt: string; context?: AskPart[] }>); shown?: string; /** (1.13.0) a skill's name: run as it */ skill?: string }
/** A card as `preview` gets it: the app and tool it's of, its arguments, the ids it would change (marks), its view */
export type PreviewCard = { id: string; app: string; tool: string; args: Record<string, unknown>; marks: string[]; view: AskCard['view'] }

export type CommandWindowProps = {
  app: string
  lang?: Lang
  /** the cat holds this (the app's own thing, in its colour); none in askcat itself */
  item?: CatItem
  /** what it may be about, called each time it opens: the first is chosen */
  scope?: () => ScopeItem[]
  suggestions?: (scope: ScopeItem | null) => CommandSuggestion[]
  /** mark in the page what a card would change; called again as its ticks change; returns the function clearing the marks */
  preview?: (card: PreviewCard, answer: ViewAnswer | null) => (() => void) | void
  /** the account (its id), for the commands asked before to be its own */
  account?: string | number
  /** the cat's place, px from the right and the bottom (else --corecat-cat-right / --corecat-cat-bottom, else 20 and 16) */
  place?: { right?: number; bottom?: number }
  /** pdfcat's reader: the box kept open at the right, the answers in it (see this module's doc) */
  pinned?: boolean
  onPlace?: (rect: DOMRect | null) => void
  /** told as it opens and closes (1.13.0) */
  onOpen?: (open: boolean) => void
  /** earlier turns to show when askcat gives none (as AskBox's) */
  said?: { asked: string; answer: string }[]
  /** its questions kept in askcat's chats (false: only once gone on with there; pdfcat's reader keeps its chat per PDF) */
  keep?: boolean
  /** Attach (1.13.0): a file the person gives, from My files (where the page has a DriveHost) or from the computer (put in the app's
   *  own place first), sent as a `file` part with its name as its ref. false: none */
  attach?: boolean
  /** ⌘K / Ctrl+K opens it (true) */
  shortcut?: boolean
  /** 'fields' (1.13.0): ⌘K / Ctrl+K opens it from the page's own fields too (an app whose main field nearly always has the focus:
   *  askcat's message box, a search). Else an app's field may call openCommand() from its own key handler */
  shortcutIn?: 'fields'
  /** "Continue in askcat", the chat kept: the page goes there itself (askcat's own page, routing in place), not a new tab. Called
   *  as soon as askcat has kept it (its id): the chat may not have come to the page by its sync yet, so a page waits for it */
  onContinue?: (chat: string) => void
  /** as AskBox's: a chat to go on in, told of a new one (lost: askcat no longer had the one given), each question added to, refs */
  chat?: string
  onChat?: (chat: string, lost?: boolean) => void
  prepare?: (o: AskPrepare) => AskOptions | Promise<AskOptions>
  refs?: MarkdownRefs
  /** in the box's head, from the last answer (pdfcat's "Keep as a note") */
  actions?: (last: { text: string } | null) => ReactNode
  /** in place of the field: why nothing can be asked here now (a locked file) */
  unavailable?: ReactNode
  ask?: Ask
}

// ---------- openCommand: from anywhere in the page ----------
type Opening = { scope?: string | ScopeItem; prompt?: string }
const openers = new Set<(o: Opening) => void>()
const closers = new Set<() => void>()
/** Close the page's command window (as Esc would) */
export function closeCommand() {
  pendingOpen = null
  for (const fn of closers) fn()
}
/** Open the page's command window (as the cat or ⌘K would), about this scope, with these words typed */
export function openCommand(o: Opening = {}) {
  // (none there yet, as a page starts: the window opens so as it comes)
  if (!openers.size) { pendingOpen = o; return }
  for (const fn of openers) fn(o)
}
let pendingOpen: Opening | null = null

// ---------- the commands asked before: the person's own words, per app and account ----------
const RECENT = 'corecat:recent-commands:'
const RECENT_MOST = 20
// (the model chosen in the window, per account and app, in this browser: 1.13.0)
const MODEL = 'corecat-command-model:'
function modelKept(key: string): string {
  try { return localStorage.getItem(key) ?? '' } catch { return '' }
}
function keepModel(key: string, id: string) {
  try { if (id) localStorage.setItem(key, id); else localStorage.removeItem(key) } catch { /* (private mode: for this page only) */ }
}

const CLOSE = 'corecat-command-close:'
function closeKept(key: string): CloseMode {
  const v = modelKept(key)
  return v === 'always' || v === 'never' ? v : 'auto'
}

function recentOf(key: string): string[] {
  try { const x = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(x) ? x.filter((s) => typeof s === 'string').slice(0, RECENT_MOST) : [] } catch { return [] }
}
function remember(key: string, prompt: string) {
  try { localStorage.setItem(key, JSON.stringify([prompt, ...recentOf(key).filter((s) => s !== prompt)].slice(0, RECENT_MOST))) } catch { /* (full, or not allowed) */ }
}
/** Every app's commands asked before, gone from this browser (as the account's data goes on signing out: csw-studio's CLAUDE.md) */
export function forgetRecentCommands() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(RECENT)) localStorage.removeItem(k) } catch { /* (not allowed) */ }
}

// (on a Mac ⌘K, never Ctrl+K: in a field there it cuts to the end of the line (askcat's finding); elsewhere Ctrl+K)
const mac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

const phoneNow = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches
function usePhone() {
  const [phone, setPhone] = useState(phoneNow)
  useEffect(() => {
    const m = window.matchMedia('(max-width: 639px)'), on = () => setPhone(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return phone
}

/** Is the key someone else's: focus in a field or an editor (unless the app said its fields too), or a dialog not ours open. A
 *  dialog is open as drawn (its rects: a fixed one has no offsetParent, askcat's finding) and not said closed (data-state) */
function busyElsewhere(e: KeyboardEvent, ours: Element | null, inFields: boolean) {
  const t = e.target as HTMLElement | null
  if (!inFields && t?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]') && !ours?.contains(t)) return true
  const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')]
  return dialogs.some((d) => !ours?.contains(d) && d.getClientRects().length > 0 && (d.getAttribute('data-state') ?? 'open') !== 'closed'
    && getComputedStyle(d).visibility !== 'hidden')
}

const SPRING = { type: 'spring', stiffness: 380, damping: 26, mass: 0.9 } as const
const CHEWY = { type: 'spring', stiffness: 300, damping: 18, mass: 0.8 } as const

/** A dialog or a menu of the page's open over ours (not inside it): Escape is its own then */
function otherOver(ours: Element | null) {
  return [...document.querySelectorAll('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]')]
    .some((d) => !ours?.contains(d) && !d.contains(ours) && d.getClientRects().length > 0)
}

export function CommandWindow({
  app, lang = pageLang(), item, scope: scopeOf, suggestions: suggestionsOf, preview, account, place, pinned = false, onPlace, shortcut = true,
  chat: chatGiven, onChat, prepare, refs, actions, unavailable, ask: given, onOpen, said: saidGiven, keep = false, attach = true,
  shortcutIn, onContinue,
}: CommandWindowProps) {
  const cw: CWords = { ...(COMMAND_WORDS[lang] ?? COMMAND_WORDS.en), shortcut: mac() ? '⌘K' : 'Ctrl+K' }
  // (the models askcat says can answer here, and the one chosen: kept per account and app; one not in the list any more, the default.
  // None listed (an askcat without models()): no chip, nothing sent)
  const modelKey = `${MODEL}${app}:${account ?? ''}`
  const [models, setModels] = useState<{ models: AskModel[]; default: string | null; others?: AskOtherProvider[] }>({ models: [], default: null })
  const [picked, setPicked] = useState(() => modelKept(modelKey))
  // (the one picked before, else the default, even locked (askcat's: a plan's, till askcat's page is opened once in this browser):
  // then its chip says so, it's unlocked quietly if it can be, and a question isn't sent with it till it is (hubcat's finding))
  const model = models.models.some((m) => m.id === picked) ? picked : models.default ?? models.models[0]?.id ?? ''
  // (a question askcat refused as it started (409: the model locked after all): given back to the window, not lost)
  // (an earlier chat gone back to from the history (1.13.0, the user's): asked on in it, kept (it's one of askcat's already))
  const [resumed, setResumed] = useState('')
  // (how hard it thinks (1.13.0, /effort): the person's choice, per chat (a new one's under '' till askcat names it); none: askcat's)
  const [efforts, setEfforts] = useState<Record<string, AskEffort>>({})
  const effortChat = useRef('')
  const effortNow: AskEffort | undefined = efforts[effortChat.current]
  const a = useAskRun({ effort: effortNow, app, ask: given, lang, chat: resumed || chatGiven, said: resumed ? undefined : saidGiven, onChat, prepare, keep: resumed ? true : keep, model: model || undefined, refused: () => true })
  const { ask, w, status, state, asked, error, said, writing, chatId, answers, setAnswers, Md, card, stop, answerCard, past } = a
  // (a new chat's choice kept as askcat names it; another chat gone to, its own)
  if (chatId !== effortChat.current) {
    if (!effortChat.current && chatId && efforts[''] && !efforts[chatId]) setEfforts((x) => { const { '': mine, ...rest } = x; return mine ? { ...rest, [chatId]: mine } : x })
    effortChat.current = chatId
  }
  const chooseEffort = (e: AskEffort | '') => setEfforts((x) => { const { [chatId]: _was, ...rest } = x; void _was; return e ? { ...rest, [chatId]: e } : rest })
  useEffect(() => {
    if (!status?.ready) return
    let live = true
    const get = () => ask.models(lang).then((m) => {
      if (!live) return
      setModels(m)
      // (one locked: unlocked quietly, once while the page is open (askcat's /unlock/ in a hidden frame), then asked again)
      if (m.models.some((x) => x.locked) && !triedUnlock.current) {
        triedUnlock.current = true
        void unlockNow().then((ok) => { if (ok && live) void ask.models(lang).then((n) => { if (live) setModels(n) }, () => {}) })
      }
    }, () => {})
    void get()
    // (back on the page while the window is open (from askcat's own page, opened to unlock a model, say): asked again, so it unlocks
    // without a reload)
    const back = () => {
      if (document.visibilityState !== 'visible' || !openRef.current) return
      void get()
      // (back on the page, most likely from askcat's: a question it refused may go again now)
      setHeld((h) => (h?.refused ? { ...h, refused: false } : h))
    }
    document.addEventListener('visibilitychange', back)
    return () => { live = false; document.removeEventListener('visibilitychange', back) }
  }, [ask, status?.ready, lang])
  useEffect(() => setPicked(modelKept(modelKey)), [modelKey])
  const triedUnlock = useRef(false)
  // (askcat's /unlock/ at it now: the locked group says so)
  const [unlocking, setUnlocking] = useState(false)
  const unlockNow = async () => { setUnlocking(true); try { return await ask.unlock() } finally { setUnlocking(false) } }
  // (a question not sent for a locked model, kept to send again: its words (they're back in the field too))
  // refused: askcat refused it though its list says the model is usable (so the list alone can't say it's unlocked)
  const [appliedOpen, setAppliedOpen] = useState(false)
  const [held, setHeld] = useState<{ prompt: string; refused?: boolean } | null>(null)
  /** The model usable now? Locked: unlocked quietly if it can be, and the list asked again; true when it's usable after that */
  const usable = async (id: string, refused = false): Promise<boolean> => {
    const m = models.models.find((x) => x.id === id)
    if (m && !m.locked && !refused) return true
    const ok = await unlockNow()
    const n = await ask.models(lang).catch(() => null)
    if (n) setModels(n)
    const now = n?.models.find((x) => x.id === id)
    return ok && (!now || !now.locked)
  }
  // (a model run outside this server picked (a change to it, not one already chosen as the window opens): warned once, as it's picked,
  // that what's asked, the page's things with it, goes there (the user's, 1.13.0))
  const choose = (id: string) => {
    const m = models.models.find((x) => x.id === id)
    if (m?.external && id !== model) toast.warning(fill(cw.outside, { provider: m.provider || cw.outsideSome }), { duration: 6000 })
    setPicked(id); keepModel(modelKey, id === models.default ? '' : id); setHeld(null)
  }
  // (when the window closes after a question is sent (1.13.0, the user's): always, by the words (Auto: closesAfter), or never; kept per
  // account and app as the model is. Pinned, it never closes by itself)
  const closeKey = `${CLOSE}${app}:${account ?? ''}`
  const [closeMode, setCloseMode] = useState<CloseMode>(() => closeKept(closeKey))
  useEffect(() => setCloseMode(closeKept(closeKey)), [closeKey])
  const chooseClose = (m: CloseMode) => { setCloseMode(m); keepModel(closeKey, m === 'auto' ? '' : m) }
  // (Auto closed it: said by the cat a few seconds, with "Keep open" (it opens again, and is kept so))
  const [closedNote, setClosedNote] = useState(0)
  useEffect(() => {
    if (!closedNote) return
    const t = setTimeout(() => setClosedNote(0), 6000)
    return () => clearTimeout(t)
  }, [closedNote])
  // (asked with one, answered by another (askcat's default standing in): the chip says so till the next question)
  const askedWith = useRef('')
  const still = useStill(), phone = usePhone()
  const [short, setShort] = useState(() => typeof innerHeight === 'number' && innerHeight < 480)
  useEffect(() => { const look = () => setShort(innerHeight < 480); addEventListener('resize', look); return () => removeEventListener('resize', look) }, [])
  const [open, setOpen] = useState(false)
  const waitingCard = !!card && (pinned || open)  // (a card waiting in the window: its scopes left out, the field one line)
  const [scopes, setScopes] = useState<ScopeItem[]>([])
  const [chosen, setChosen] = useState<string>('')
  const byHand = useRef(false)  // (a chip the person chose: kept as the scope changes; else the first)
  const [text, setText] = useState('')
  // (the account's recent chats, this app's first: asked as the window opens, for its history and "asked before")
  const [chats, setChats] = useState<AskChatInfo[]>([])
  useEffect(() => {
    if (!open || !status?.ready) return
    let live = true
    ask.chats().then((x) => { if (live) setChats(x) }, () => {})
    return () => { live = false }
  }, [open, ask, status?.ready])
  // ---------- "/": the commands and skills (1.13.0) ----------
  // (the skills askcat has for this app and what its scopes give: asked as the window opens; typed after "/", asked again by those
  // words too (askcat finds them in both languages), with those found here among the ones known)
  const needs = useMemo(() => [...new Set(scopes.flatMap((x) => x.needs ?? []))] as AskNeed[], [scopes])
  const [skills, setSkills] = useState<AskSkill[]>([])
  useEffect(() => {
    if (!open || !status?.ready) return
    let live = true
    ask.skills({ needs, lang }).then((x) => { if (live) setSkills(x) }, () => {})
    return () => { live = false }
  }, [open, ask, status?.ready, needs.join(','), lang])
  // (said: a short answer told in the bubble itself, the window left closed (1.13.0, the user's: "1페이지로 이동해줘" shouldn't open it))
  const [bubble, setBubble] = useState<{ words: string; face: CatFace; said?: string } | null>(null)
  const hadCard = useRef(false)  // (this run asked something on a card: its answer opens the window as ever)
  const tailClip = `corecat-tail-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const [restAt, setRestAt] = useState(0)
  const [recent, setRecent] = useState<string[]>([])
  const [attached, setAttached] = useState<(AskPart & { kind: 'file' })[]>([])
  const [drive, setDrive] = useState(driveHere)
  // (looked at again as it starts to hear: a DriveHost before it in the page says it came before this listens)
  useEffect(() => { setDrive(driveHere()); return onDriveHere(() => setDrive(driveHere())) }, [])
  const [attachOpen, setAttachOpen] = useState(false)
  const attachMenu = useRef<HTMLDivElement>(null), attachButton = useRef<HTMLButtonElement>(null)
  // (open, a press anywhere else closes it: elsewhere in the window, only it; on the page or the scrim, the window's own rule after it
  // (a modal one closes, a pinned one stays): the user's, on a phone, 1.13.0)
  useEffect(() => {
    if (!attachOpen) return
    const away = (e: PointerEvent) => {
      const t = e.target as Node | null
      if (t && (attachMenu.current?.contains(t) || attachButton.current?.contains(t))) return
      // (outside a modal window: it closes, and the menu with it (two changes at once held its going away up))
      if (!pinnedRef.current && t && !box.current?.contains(t)) return
      setAttachOpen(false)
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [attachOpen])
  useEffect(() => { if (!open) setAttachOpen(false) }, [open])
  const [sending, setSending] = useState('')
  const computer = useRef<HTMLInputElement>(null)
  const files = useMemo(() => createFiles(app), [app])
  const field = useRef<HTMLTextAreaElement>(null)
  const box = useRef<HTMLDivElement>(null)
  // (its height eased as what's in it grows or shrinks (an answer coming, a card, the suggestions, the field): 200 ms, from where it
  // was, the bubble growing up from its tail, a phone's sheet the same; measured as it changes, the next change taken once one ends;
  // less motion asked: at once. Pinned on a computer it's the screen's height: nothing to ease. The user's, 1.13.0)
  useEffect(() => {
    const el = box.current
    if (!open || !el || still || (pinned && !phone) || typeof ResizeObserver === 'undefined') return
    let last = 0, anim: Animation | null = null, again = false
    const ease = () => {
      const h = el.offsetHeight
      if (!last || Math.abs(h - last) < 2) { last = h; return }
      const from = last
      last = h
      anim = el.animate([{ height: `${from}px` }, { height: `${h}px` }], { duration: 200, easing: 'ease-out' })
      anim.onfinish = anim.oncancel = () => { anim = null; if (again) { again = false; ease() } }
    }
    const seen = new ResizeObserver(() => { if (anim) again = true; else ease() })
    seen.observe(el)
    return () => { seen.disconnect(); anim?.cancel() }
  }, [open, still, pinned, phone])
  // (the answer kept in sight as it comes, a card or a turn added: at the foot unless the person scrolled up (40 px of it counts as
  // there); then a small "New" to go down. Sending: down, always)
  const atFoot = useRef(true), [fresh, setFresh] = useState(false), unwatch = useRef<(() => void) | null>(null)
  const scroller = useCallback((el: HTMLDivElement | null) => {
    unwatch.current?.(); unwatch.current = null
    if (!el) return
    const grew = () => { if (atFoot.current) el.scrollTop = el.scrollHeight; else setFresh(true) }
    const changes = new MutationObserver(grew), sizes = new ResizeObserver(grew)
    changes.observe(el, { childList: true, subtree: true, characterData: true }); sizes.observe(el)
    el.scrollTop = el.scrollHeight
    unwatch.current = () => { changes.disconnect(); sizes.disconnect() }
  }, [])
  const scrolled = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget, at = el.scrollHeight - el.scrollTop - el.clientHeight < 40
    atFoot.current = at
    if (at) setFresh(false)
  }
  const toFoot = (el?: HTMLElement | null) => { atFoot.current = true; setFresh(false); if (el) el.scrollTo({ top: el.scrollHeight, behavior: still ? 'auto' : 'smooth' }) }
  const pinnedRef = useRef(pinned)
  pinnedRef.current = pinned
  const cat = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const before = useRef<HTMLElement | null>(null)
  const recentKey = `${RECENT}${app}:${account ?? ''}`
  const right = place?.right !== undefined ? `${place.right}px` : 'var(--corecat-cat-right, 20px)'
  const bottom = `calc(${place?.bottom !== undefined ? `${place.bottom}px` : 'var(--corecat-cat-bottom, 16px)'} + env(safe-area-inset-bottom, 0px))`

  // ---------- opening and closing ----------
  const openWith = useCallback((o: Opening = {}) => {
    before.current = document.activeElement as HTMLElement | null
    const got = scopeOf?.() ?? []
    let list = got
    if (o.scope && typeof o.scope === 'object') list = [o.scope, ...got.filter((s) => s.id !== (o.scope as ScopeItem).id)]
    setScopes(list)
    setChosen(typeof o.scope === 'string' && list.some((s) => s.id === o.scope) ? o.scope : list[0]?.id ?? '')
    byHand.current = typeof o.scope === 'string' || (!!o.scope && typeof o.scope === 'object')
    if (o.prompt !== undefined) setText(o.prompt)
    setRecent(recentOf(recentKey))
    setOpen(true)
  }, [scopeOf, recentKey])
  const close = useCallback(() => {
    setOpen(false)
    const b = before.current
    requestAnimationFrame(() => (b && document.contains(b) ? b : cat.current)?.focus({ preventScroll: true }))
  }, [])
  useLayoutEffect(() => {
    openers.add(openWith); closers.add(close)
    if (pendingOpen) { const o = pendingOpen; pendingOpen = null; openWith(o) }
    return () => { openers.delete(openWith); closers.delete(close) }
  }, [openWith, close])
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const wasOpen = useRef(false)
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => { if (wasOpen.current !== open) { wasOpen.current = open; onOpenRef.current?.(open) } }, [open])
  useEffect(() => {
    if (!shortcut) return
    const key = (e: KeyboardEvent) => {
      const mod = mac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
      if (e.key.toLowerCase() !== 'k' || !mod || e.altKey || e.shiftKey || e.isComposing || e.defaultPrevented) return
      if (busyElsewhere(e, root.current, shortcutIn === 'fields')) return
      e.preventDefault()
      if (open) close()
      else openWith()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [shortcut, shortcutIn, open, openWith, close])
  useEffect(() => {
    if (!open) return
    // (a dialog of the page's over ours (My files' picker, opened from it) takes its own Escape: ours stays open. Looked at as the key
    // comes, before anything hears it: the picker, closed by it, may be drawn closed before this hears it. Not whether something took
    // it (defaultPrevented): a menu of the page's that just opened this, still fading out, takes every Escape: dbcat's finding, dev.5)
    let over = false
    const first = (e: KeyboardEvent) => { if (e.key === 'Escape') over = otherOver(box.current) }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      if (over) return
      if (pinned && !box.current?.contains(document.activeElement)) return
      e.preventDefault()
      // (/rewind's panel open: Escape is its Cancel)
      if (rewindingRef.current) { const r = rewindingRef.current; setRewinding(r.at >= 0 ? { at: -1, undo: true } : null); return }
      if (writing && pinned) stop()
      else close()
    }
    window.addEventListener('keydown', first, { capture: true })
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('keydown', first, { capture: true }); window.removeEventListener('keydown', esc) }
  }, [open, pinned, writing, stop, close])
  // (opened: the field has the focus, to type at once; on a touch screen the box has it instead, so no keyboard comes up by itself (it
  // comes as the field is tapped), and one Back closes the window rather than only putting the keyboard away: the user's finding on a
  // phone, dev.5. Escape still finds the focus in it)
  useLayoutEffect(() => { if (open) (touchScreen() ? box.current : field.current)?.focus({ preventScroll: true }) }, [open])

  // (pinned: its width on the page's root, and told, for the page to fit beside it. Measured as laid out (offsetWidth/Height: not
  // shrunk by its grow, a transform the ResizeObserver doesn't see), once the box is drawn: opened before askcat said it's ready,
  // it comes later (pdfcat's findings, dev.1))
  const drawn = open && !!status && !(!status.ready && (status.why === 'none' || status.why === 'off'))

  // (open, the cat at the bottom right looks at the window: toward its middle, turning as it opens and back as it closes (AskCat's look:
  // transitions, so opened or closed again mid-turn it goes on from where it is). The user's, 1.13.0)
  const [look, setLook] = useState<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    if (!drawn || pinned) return setLook(null)  // (pinned, the window is over the cat in its corner: it stays as it sits (pdfcat's finding))
    const say = () => {
      const b = box.current?.getBoundingClientRect(), c = cat.current?.getBoundingClientRect()
      if (!b || !c || !c.width) return
      const dx = b.left + b.width / 2 - (c.left + c.width / 2), dy = b.top + b.height / 2 - (c.top + c.height / 2), n = Math.max(1, Math.hypot(dx, dy))
      setLook({ x: Math.round((dx / n) * 100) / 100, y: Math.round((dy / n) * 100) / 100 })
    }
    say()
    window.addEventListener('resize', say)
    return () => window.removeEventListener('resize', say)
  }, [drawn, pinned, phone])

  // (the system's Back on a touch screen, as a dialog's or a menu's: the attach menu first, then the window (pinned or not, the sheet
  // on a phone), then a card grown out of the bubble (put away into the bubble, not answered); only then the app's own things and the
  // page. Each held by its own useBack, so the latest opened goes first: the user's finding on the dev server, 1.13.0-dev.4)
  const [tucked, setTucked] = useState('')
  const showCardFromBubble = !!card && !pinned && !open && tucked !== card.id && !!status && !(!status.ready && (status.why === 'none' || status.why === 'off'))
  useBack(false, drawn, close)
  useBack(false, drawn && attachOpen, () => setAttachOpen(false))
  useBack(false, showCardFromBubble && !open, () => card && setTucked(card.id))
  useLayoutEffect(() => {
    if (!pinned) return
    const el = box.current
    const root = document.documentElement.style
    const say = () => {
      const on = drawn && el ? el : null
      const size = on ? (phone ? on.offsetHeight : on.offsetWidth + 16) : 0
      root.setProperty(phone ? '--corecat-ask-sheet-height' : '--corecat-ask-pinned-width', `${Math.round(size)}px`)
      if (!on) return onPlace?.(null)
      const r = on.getBoundingClientRect(), w = on.offsetWidth, h = on.offsetHeight
      onPlace?.(new DOMRect(r.right - w, phone ? r.bottom - h : r.top, w, h))
    }
    say()
    if (!el || !drawn) return
    const o = new ResizeObserver(say)
    o.observe(el)
    window.addEventListener('resize', say)
    return () => { o.disconnect(); window.removeEventListener('resize', say); root.removeProperty('--corecat-ask-pinned-width'); root.removeProperty('--corecat-ask-sheet-height'); onPlace?.(null) }
  }, [pinned, drawn, phone])

  // (open, the scope looked at again as the page's selection changes (pdfcat's reader, pinned: text chosen while it's open), not as
  // our own field takes the focus. The chip chosen by hand kept if it's still there, else the first)
  useEffect(() => {
    if (!open || !scopeOf) return
    let timer = 0
    const again = () => {
      const sel = document.getSelection(), at = sel?.anchorNode
      if (at && root.current?.contains(at instanceof Element ? at : at.parentElement)) return
      clearTimeout(timer)
      timer = window.setTimeout(() => {
        const list = scopeOf()
        setScopes((was) => {
          const kept = was.filter((x) => !list.some((y) => y.id === x.id) && x.id === chosen && byHand.current)
          return [...kept, ...list]
        })
        setChosen((c) => (byHand.current && (list.some((x) => x.id === c) || c === chosen) ? c : list[0]?.id ?? c))
      }, 250)
    }
    document.addEventListener('selectionchange', again)
    return () => { document.removeEventListener('selectionchange', again); clearTimeout(timer) }
  }, [open, scopeOf, chosen])

  // ---------- asking ----------
  const scope = scopes.find((s) => s.id === chosen) ?? null
  const contextOf = (s: ScopeItem | null): AskPart[] => (!s ? [] : s.context ?? [{
    kind: 'scope', of: s.of, label: s.label, ...(s.items && { items: s.items.slice(0, 50) }),
    ...((s.more || (s.items && s.items.length > 50)) && { more: (s.more ?? 0) + Math.max(0, (s.items?.length ?? 0) - 50) }), ...(s.ref && { ref: s.ref }),
  }])
  // (what this chat was last told it's about: a scope chosen since, another one or the same with other items, is sent with the next
  // question, the chat going on; the same again, not: bibcat's and tabcat's finding, dev.1)
  const told = useRef('')
  useEffect(() => { if (!chatId) told.current = '' }, [chatId])
  const go = useCallback(async (prompt: string, extra?: AskPart[], shown?: string, skill?: { name: string; input: string }) => {
    const p = prompt.trim()
    if (!p || writing) return
    // (a locked model: never sent with silently: unlocked first if it can be, else the question kept in the field, and said why)
    if (models.models.find((x) => x.id === model)?.locked) {
      setHeld({ prompt: p })  // (while it's unlocking: said so, the words still in the field)
      if (!(await usable(model))) { setText(p); setOpen(true); return }
    }
    setHeld(null)
    remember(recentKey, (shown ?? p).trim())
    setText('')
    setBubble(null)
    if (!pinned && (closeMode === 'always' || (closeMode === 'auto' && closesAfter(p)))) {
      setOpen(false)
      if (closeMode === 'auto') setClosedNote(Date.now())
    }
    const ctx = contextOf(scope), key = JSON.stringify(ctx)
    const fresh = key !== told.current
    told.current = key
    const parts = [...(fresh ? ctx : []), ...attached, ...(extra ?? [])]
    setAttached([])
    askedWith.current = model
    toFoot(box.current?.querySelector<HTMLElement>('[data-command-answer]'))
    const sent = await a.send(p, ctx, parts.length || fresh || extra ? parts : undefined, shown, skill && { skill })
    if (sent !== 'refused') return
    // (refused as it started (askcat: the model is locked after all): unlocked if it can be and sent again, once; else given back)
    told.current = ''
    setText(p); setHeld({ prompt: p, refused: true }); setOpen(true)
    if (await usable(model, true)) {
      setText(''); setHeld(null)
      if ((await a.send(p, ctx, parts.length || fresh || extra ? parts : undefined, shown, skill && { skill })) !== 'refused') return
      setText(p); setHeld({ prompt: p, refused: true })
    }
    setAttached((x) => (x.length ? x : attached))
  }, [writing, recentKey, pinned, a.send, scope, attached, model, closeMode, models])

  // ---------- "/": what's picked, typed or sent (1.13.0) ----------
  const focusField = () => { if (!touchScreen()) requestAnimationFrame(() => field.current?.focus()) }
  /** A skill picked: the scope it needs chosen if another chip gives it */
  const skillPicked = (sk: AskSkill) => {
    if (sk.needs && !scope?.needs?.includes(sk.needs)) {
      const fits = scopes.find((x) => x.needs?.includes(sk.needs!))
      if (fits) { setChosen(fits.id); byHand.current = true }
    }
  }
  const [rewinding, setRewinding] = useState<null | { at: number; view?: AskRewindView; undo: boolean; busy?: boolean; error?: string }>(null)
  useEffect(() => { if (!open) setRewinding(null) }, [open])
  useEffect(() => setRewinding(null), [chatId])
  const rewindingRef = useRef(rewinding)
  rewindingRef.current = rewinding
  // (Back on a touch screen: one step back (a question picked: the list), as Cancel)
  useBack(false, !!rewinding, () => setRewinding((r) => (r && r.at >= 0 ? { at: -1, undo: true } : null)))
  const turnsNow = a.turnsNow
  const undoButton = () => box.current?.querySelector<HTMLButtonElement>('[data-ask-steps] [data-ask-step]:last-child [data-ask-undo]')
  const offOf = (c: CommandName): string | undefined =>
    c === 'history' ? (chats.length ? undefined : cw.historyNone)
    : c === 'model' ? (models.models.length > 1 ? undefined : cw.modelNone)
    : c === 'effort' ? (models.models.find((m) => m.id === model)?.effort ? undefined : cw.effortNone)
    : c === 'rewind' ? (chatId && turnsNow.length && !writing ? undefined : cw.rewindNone)
    : c === 'undo' ? (steps.length ? undefined : cw.undoNone)
    : undefined
  /** A command run, with what was typed after it */
  const runCommand = (c: CommandName, arg = '') => {
    const off = offOf(c)
    if (off) { toast(off, { duration: 3000 }); focusField(); return }
    if (c === 'new') { a.newChat(); setResumed(''); told.current = ''; slash.setSkill(null); focusField() }
    else if (c === 'history') requestAnimationFrame(() => openMenuOf(box.current?.querySelector('[data-command-history]')))
    else if (c === 'model') {
      const q = arg.trim().toLowerCase()
      if (!q) { requestAnimationFrame(() => openMenuOf(box.current?.querySelector('button[data-command-model]'))); return }
      const usable = models.models.filter((m) => !m.locked)
      const hit = usable.find((m) => m.name.toLowerCase() === q || m.id.toLowerCase() === q)
        ?? usable.find((m) => m.name.toLowerCase().startsWith(q)) ?? usable.find((m) => `${m.name} ${m.id}`.toLowerCase().includes(q))
        ?? usable.find((m) => { let i = 0; for (const ch of m.name.toLowerCase()) if (ch === q[i]) i++; return i === q.length })
      if (hit) { choose(hit.id); toast(`${cw.model}: ${hit.name}`, { duration: 2500 }) } else toast(fill(cw.noSuchModel, { name: arg.trim() }), { duration: 3000 })
      focusField()
    } else if (c === 'effort') {
      const lv = arg.trim().toLowerCase() as AskEffort
      const has = models.models.find((m) => m.id === model)?.effort ?? []
      if (has.includes(lv)) { chooseEffort(lv); toast(`${cw.effort}: ${cw.effortLevels[lv]}`, { duration: 2500 }); focusField() }
      else requestAnimationFrame(() => openMenuOf(box.current?.querySelector('[data-command-effort]')))
    } else if (c === 'rewind') setRewinding({ at: -1, undo: true })
    else if (c === 'undo') { undoButton()?.click(); focusField() }
    else if (c === 'close') requestAnimationFrame(() => openMenuOf(box.current?.querySelector('[data-command-close-mode]')))
    else if (c === 'skills') openAskcatAt('skills')
    else if (c === 'help') { setText('/'); focusField() }
  }
  const makeSkill = () => { setText(''); openAskcatAt('skills/new') }
  const manageSkills = () => { setText(''); openAskcatAt('skills') }

  // ---------- /rewind: back to before a question ----------
  const rewindPick = async (at: number) => {
    const t = turnsNow[at]
    if (!t || !chatId) return
    setRewinding({ at, undo: true, busy: true })
    try {
      const view = await ask.rewindView(chatId, t.id ?? at)
      const can = view.steps.filter((x) => x.undoable)
      setRewinding({ at, view, undo: can.length > 0 && can.length === view.steps.length })
    } catch (e) { setRewinding({ at, undo: false, error: e instanceof Error ? e.message : String(e) }) }
  }
  const rewindDo = async () => {
    const r = rewinding, t = r && turnsNow[r.at]
    if (!r || !t || !chatId || !r.view) return
    setRewinding({ ...r, busy: true, error: undefined })
    const undo = r.undo ? r.view.steps.filter((x) => x.undoable).map((x) => x.id) : []
    let got
    try { got = await ask.rewind(chatId, t.id ?? r.at, undo) } catch (e) {
      setRewinding({ ...r, busy: false, error: e instanceof AskError ? e.message : String(e) }); return
    }
    const chat = chatId, was = a.cut(r.at)
    told.current = ''
    setRewinding(null); slash.setSkill(null); setText(t.asked); focusField()
    const lines = [got.undone.length ? fill(cw.rewindUndone, { n: got.undone.length }) : '', got.failed.length ? fill(cw.rewindFailed, { n: got.failed.length }) : ''].filter(Boolean)
    toast(fill(cw.rewindDone, { n: got.removed || turnsNow.length - r.at }), {
      duration: 8000, ...(lines.length && { description: lines.join(' · ') }),
      action: { label: cw.undoIt, onClick: () => void (async () => {
        try {
          await ask.restore(chat, got.restore)
          // (the changes undone with it, done again: the oldest first, as they were done)
          for (const id of [...got.undone].reverse()) await ask.undo(id, 'redo').catch(() => {})
          a.put(was); setText('')
        } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
      })() },
    })
  }
  const fromMyFiles = async () => {
    setAttachOpen(false)
    const { pickFile } = await import('../drive')
    const got = await pickFile({ several: true })
    if (got?.length) setAttached((x) => [...x, ...got.map((n) => ({ kind: 'file' as const, node: n.id, label: n.name, ref: n.name }))])
    if (!touchScreen()) field.current?.focus() // (on a touch screen no keyboard comes up by itself: one Back closes the window)
  }
  const fromComputer = async (list: FileList | null) => {
    setAttachOpen(false)
    for (const f of [...(list ?? [])]) {
      setSending(f.name)
      try {
        const n = await files.upload(f, { name: f.name })
        setAttached((x) => [...x, { kind: 'file', node: n.id, label: n.name, ref: n.name }])
      } catch { setBubble({ words: cw.notSent, face: 'puzzled' }) }
    }
    setSending('')
    if (computer.current) computer.current.value = ''
    if (!touchScreen()) field.current?.focus()
  }
  const download = async (f: { node: string; name?: string }) => {
    try {
      const blob = await files.read(f.node)
      const url = URL.createObjectURL(blob), el = document.createElement('a')
      el.href = url; el.download = f.name || 'file'; document.body.append(el); el.click(); el.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } catch { setBubble({ words: cw.notSent, face: 'puzzled' }) }
  }
  const pick = async (sg: CommandSuggestion) => {
    if (sg.skill) return go(`/${sg.skill}`, undefined, undefined, { name: sg.skill, input: '' })
    if (typeof sg.prompt === 'string') return go(sg.prompt, undefined, sg.shown)
    const got = await sg.prompt()
    return go(got.prompt, got.context, sg.shown)
  }

  // ---------- the cat's face and words, from the run ----------
  const doing = state?.doing as { kind?: string; tool?: string; app?: string; text?: string } | string | undefined
  const kind = doing && typeof doing === 'object' && typeof doing.kind === 'string' ? KINDS[doing.kind] : undefined
  const done = !!state?.done && !error
  const steps: AskStep[] = done ? state?.steps?.filter((x) => x.app === app) ?? [] : []
  const applied = done ? state?.applied ?? null : null
  const face: CatFace = error ? 'puzzled' : card ? 'waiting' : writing ? kind ?? (state?.text ? 'writing' : 'thinking') : done && Date.now() < restAt ? 'happy' : 'resting'
  useEffect(() => {
    if (!writing || card) return
    const real = doingOf(doing, w)
    const play = PLAY[lang]?.[face] ?? PLAY.en[face] ?? []
    let n = 0
    const say = () => {
      const words = real && n % 2 === 0 ? real : play[Math.floor(Math.random() * play.length)] ?? real ?? '…'
      setBubble({ words, face })
      n++
    }
    say()
    const t = setInterval(say, 2600)
    return () => clearInterval(t)
  }, [writing, card, face, JSON.stringify(doing), lang])
  // (done: happy and saying so a while, its Undo there; then resting. An answer in words opens the box with it)
  useEffect(() => {
    if (!done && !error) return
    if (error) { setBubble({ words: cw.failed, face: 'puzzled' }); return }
    // (the window closed, a short answer of a run that asked nothing on a card (it went somewhere, read, or did small changes): told in
    // the bubble, the window left closed; longer, or after a card, the window opens with it as ever)
    const text = state?.text?.trim() ?? '', short = !!text && text.length <= 160 && text.split('\n').filter((l) => l.trim()).length <= 2
    const inBubble = !pinned && !openRef.current && short && !hadCard.current
    const ms = inBubble ? Math.min(15_000, 4500 + text.length * 60) : 9000
    setRestAt(Date.now() + ms)
    setBubble(inBubble ? { words: '', face: 'happy', said: text } : { words: steps.length ? cw.done : cw.answered, face: 'happy' })
    if (!inBubble && !steps.length && text && !pinned && !openRef.current) openWith()
    bubbleFor(ms)
  }, [done, error])
  useEffect(() => { if (card) hadCard.current = true }, [card])
  useEffect(() => { if (writing && !card) hadCard.current = !!state?.card }, [writing])

  // (the bubble's time: then it fades; the pointer over it holds it, and it goes on once the pointer leaves)
  const bubbleTimer = useRef(0), bubbleLeft = useRef(0)
  const bubbleFor = (ms: number) => {
    clearTimeout(bubbleTimer.current); bubbleLeft.current = ms
    bubbleTimer.current = window.setTimeout(() => { setBubble(null); setRestAt(0) }, ms)
  }
  useEffect(() => () => clearTimeout(bubbleTimer.current), [])
  const dismissSaid = () => { clearTimeout(bubbleTimer.current); setBubble((b) => (b?.said ? null : b)); setRestAt(0) }
  // (a short answer in the bubble: Escape, and Back on a touch screen, put it away)
  useBack(false, !!bubble?.said && !open, dismissSaid)
  useEffect(() => {
    if (!bubble?.said || open) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !otherOver(null)) dismissSaid() }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [bubble?.said, open])
  // (Auto: what askcat does has the last word. A card comes while the window's open: it tucks into the cat, the card by it; an answer
  // in words opens it again (below))
  useEffect(() => {
    if (card && openRef.current && !pinned && closeMode === 'auto') setOpen(false)
  }, [card?.id])

  // ---------- the card: its marks in the page as its ticks change ----------
  const value = useMemo(() => (card && canDraw(card.view) ? answers[card.id] ?? viewDefaults(card.view) : null), [card, answers])
  useEffect(() => {
    if (!card || !preview) return
    const pc: PreviewCard = { id: card.id, app: typeof card.app === 'string' ? card.app : app, tool: typeof card.tool === 'string' ? card.tool : '',
      args: card.args && typeof card.args === 'object' ? card.args as Record<string, unknown> : {}, marks: Array.isArray(card.marks) ? card.marks.filter((m): m is string => typeof m === 'string') : [], view: card.view }
    const clear = preview(pc, value)
    return () => { if (typeof clear === 'function') clear() }
  }, [card?.id, value, preview])

  // (askcat's page in a new tab: the tab opened at the press (so no popup blocker takes it), then sent there once its address is known)
  const openAskcat = () => {
    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    ask.openInAskcat().then((u) => { if (tab) tab.location.href = u; else window.open(u, '_blank', 'noopener') }, () => tab?.close())
  }
  /** askcat's page at one of its places (#skills, #skills/new), in a new tab opened at the press */
  const openAskcatAt = (at: string) => {
    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    ask.openInAskcat().then((u) => { const to = `${u.replace(/#.*$/, '')}#${at}`; if (tab) tab.location.href = to; else window.open(to, '_blank', 'noopener') }, () => tab?.close())
  }
  // (askcat's page at this chat, in a new tab opened at the press itself (after an await a popup blocker takes it: the user's finding,
  // 1.13.0), sent there once the chat is kept as one of askcat's (a window's chat isn't, till then: askcat would say it isn't there))
  const continueIn = async () => {
    const tab = onContinue ? null : window.open('about:blank', '_blank')
    try {
      const kept = chatId ? await ask.keep(chatId) : ''
      if (onContinue) { close(); onContinue(kept); return }
      const url = await ask.openInAskcat(kept)
      if (tab) { tab.opener = null; tab.location.href = url } else window.open(url, '_blank', 'noopener')
    } catch { tab?.close(); setBubble({ words: cw.kept, face: 'puzzled' }) }
  }

  const slash = useSlash({
    text, setText, lang, id: `${tailClip}-slash`,
    commands: COMMANDS.map((c) => ({ name: c, about: cw.cmd[c], off: offOf(c), run: (arg: string) => runCommand(c, arg) })),
    skills, find: status?.ready ? (q) => ask.skills({ needs, q, lang }) : undefined,
    onSend: (t, skill) => void go(t, undefined, undefined, skill), onPickSkill: skillPicked, onMake: makeSkill, onManage: manageSkills, focus: focusField,
  })
  if (!status || (!status.ready && (status.why === 'none' || status.why === 'off'))) return null
  const md = (t: string, writingNow = false) => (Md ? <Md text={t} writing={writingNow} lang={lang} refs={refs} /> : <div className="whitespace-pre-wrap">{t}</div>)
  // (not pinned, the window is the cat's speech bubble (the user's, 1.13.0): over the cat, its right edge by the cat's, its tail down to
  // the cat's head; it grows up and to the left, as far as the screen lets it. On a phone, as wide as the screen less its margins.
  // Pinned: at the right as before (a phone's sheet there, which pdfcat's reader fits itself to))
  const bubbleBox = !pinned
  // (up and to the left of the cat, its tail's tip a clear gap off the cat's head: off the head's top left quarter, where the cat turns
  // its face up to look, never at or past its right side. The head, in the cat's 120x140 box: centred at (60, 64), 48 by 38 across;
  // headX, headY: that quarter's point, from the cat's right and bottom edges. TAIL: the tail's box (its tip at w - 2, h), its base's
  // ends along the window's bottom edge (from its left, x0..x1), and its tip's place in from the window's right edge (desktop: fixed,
  // the window placed by it; a phone: the window's edge fixed 12 px in, the tip placed by the cat))
  const catW = phone ? 56 : 76, catH = (catW * 140) / 120
  const headX = catW - ((60 - 48 * 0.71) / 120) * catW, headY = catH - ((64 - 38 * 0.71) / 140) * catH
  const gap = phone ? 15 : 19  // (each way, from the head's quarter point, so clear of its ear; the head, raised to look, comes a little nearer)
  const TAIL = phone
    ? { w: 44, h: 24, x1: 32, d: 'M0 0 C8 11 24 20 42 24 C35 17 32 9 32 0 Z', edge: 'M0 0 C8 11 24 20 42 24 C35 17 32 9 32 0' }
    : { w: 60, h: 30, x1: 42, d: 'M0 0 C10 14 32 26 58 30 C48 22 43 12 42 0 Z', edge: 'M0 0 C10 14 32 26 58 30 C48 22 43 12 42 0' }
  const tipFromRight = `${right} + ${Math.round(headX + gap)}px`  // (the tip, from the screen's right edge)
  const tipIn = phone ? `(${tipFromRight} - 12px)` : '6px'  // (the tip, in from the window's right edge)
  // (a short screen (a phone on its side): beside the cat, to its left, the screen's whole height, no tail: above it there'd be no room)
  const beside = bubbleBox && short && !phone
  const boxRight = phone ? '12px' : beside ? `calc(${right} + ${catW + 12}px)` : `calc(${tipFromRight} - 6px)`
  const above = beside ? 'calc(12px + env(safe-area-inset-bottom, 0px))' : `calc(${bottom} + ${Math.round(headY + gap + TAIL.h)}px)`
  const fly = still ? { opacity: 0 } : { opacity: 0, scale: 0.1, x: 0, y: 40 }
  // (pinned skills among the suggestions (1.13.0): "/name", sent at once)
  const sugg: CommandSuggestion[] = [...(suggestionsOf?.(scope) ?? []), ...skills.filter((x) => x.pinned).slice(0, 4).map((x) => ({ label: `/${x.name}`, prompt: `/${x.name}`, skill: x.name }))]
  const ready = status.ready
  const why = !ready ? (status.why === 'account' ? w.notForAccount : status.why === 'no-model' ? w.noModel : w.offline) : ''
  const last = state?.text ? { text: state.text } : null

  // (the model: a chip beside Attach that opens a menu of them, the default marked; one only, its name, no menu. A tap on it never puts
  // the keyboard up (no field focused), and its menu closes first on Back, as every menu)
  const named = models.models.find((m) => m.id === model)
  const stoodIn = state?.model && askedWith.current === model && state.model.id !== model ? state.model : null
  const chipText = stoodIn?.name ?? named?.name ?? ''
  // (they give way first, their words cut short, so Send never leaves the box: 320 px in Korean, askcat's finding)
  const chipClass = 'text-muted-foreground inline-flex h-8 min-w-0 max-w-[10rem] shrink items-center gap-1 overflow-hidden rounded-[10px] px-2 text-xs [&>span]:min-w-0'
  // (locked ones (askcat's: a plan's, till askcat's page is opened once here): each a compact greyed row with a lock; why, said once
  // under their group's heading with a way to askcat's page on the same line (a reason they don't share: under each); while it's
  // unlocking quietly, that it is. The chip, the picked one locked: a lock, greyed)
  const lockedNote = (why: string) => unlocking ? cw.unlocking : (
    <>{why}{' · '}<button type="button" className="text-primary underline-offset-2 hover:underline" onClick={openAskcat} data-command-open-askcat="">{cw.openAskcat}</button></>
  )
  const groupNotes: Record<string, ReactNode> = {}, shared = new Set<string>()
  for (const g of new Set(models.models.filter((m) => m.locked).map((m) => m.provider))) {
    const whys = new Set(models.models.filter((m) => m.locked && m.provider === g).map((m) => m.reason || ''))
    if (g && whys.size === 1) { groupNotes[g] = lockedNote([...whys][0] || cw.locked); shared.add(g) }
  }
  const chipLock = named?.locked ? <Lock className="size-3.5 shrink-0" aria-label={cw.locked} /> : null
  // (1.13.0, the user's: this server's first, flat; then the cloud, a submenu a company; then the known ones not connected, each to
  // its connect step in askcat's page, in a new tab (the window stays open, and the list is asked again as the page comes back))
  const others = models.others ?? []
  const modelChip = !named ? null : models.models.length === 1 && !others.length ? (
    <span className={`${chipClass} ${named.locked ? 'opacity-60' : ''}`} title={named.provider ? `${named.name} · ${named.provider}` : named.name} data-command-model="" data-command-model-one="" data-command-model-locked={named.locked ? '' : undefined}>{chipLock}<span className="truncate">{chipText}</span></span>
  ) : (
    <ModelMenu models={models.models} others={others} value={model} onChange={choose} onConnect={(o) => openAskcatAt(o.connect)} lang={lang} notes={groupNotes}
      // (no group: a way to askcat's page under the list)
      foot={models.models.some((m) => m.locked && !shared.has(m.provider)) ? { label: unlocking ? cw.unlocking : cw.openAskcat, icon: ExternalLink, onSelect: openAskcat } : undefined}>
      <button type="button" aria-label={`${cw.model}: ${chipText}`} title={named.locked ? cw.locked : stoodIn ? fill(cw.answeredBy, { name: stoodIn.name }) : `${cw.model}: ${named.name}`}
        className={`${chipClass} hover:bg-accent hover:text-foreground ${named.locked ? 'opacity-60' : ''}`} data-command-model="" data-command-model-stood-in={stoodIn ? '' : undefined} data-command-model-locked={named.locked ? '' : undefined}>
        {chipLock}<span className="truncate">{chipText}</span><ChevronDown className="size-3.5 shrink-0" />
      </button>
    </ModelMenu>
  )

  // (after sending: closed always, by a guess (Auto: closesAfter, then what askcat does), or never: a small chip by the model's, its
  // icon only on a phone. Pinned, it never closes by itself, so none)
  // (how hard it thinks (1.13.0): for a model that takes it, beside its chip; the person's choice for this chat, else what askcat said)
  const levels = named?.effort ?? []
  const effortShown = effortNow ?? (state?.effort && levels.includes(state.effort) ? state.effort : undefined)
  const effortChip = <EffortMenu levels={levels} value={effortNow ?? ''} onChange={chooseEffort} lang={lang} shown={effortShown} className={`${chipClass} hover:bg-accent hover:text-foreground`} />
  const closeIcon = closeMode === 'always' ? <ArrowDownRight /> : closeMode === 'never' ? <Pin /> : <Sparkles />
  const closeName = closeMode === 'always' ? cw.closeAlways : closeMode === 'never' ? cw.closeNever : cw.closeAuto
  const closeChip = pinned ? null : (
    <ChoiceMenu label={cw.closeWhen} value={closeMode} onChange={chooseClose} returnFocus={!touchScreen()} fit
      options={[{ value: 'auto', label: cw.closeAuto, hint: cw.closeAutoHint }, { value: 'always', label: cw.closeAlways }, { value: 'never', label: cw.closeNever }]}>
      <button type="button" aria-label={`${cw.closeWhen}: ${closeName}`} title={`${cw.closeWhen}: ${closeName}`} data-command-close-mode={closeMode}
        className={`${chipClass.replace(' shrink ', ' shrink-0 ')} hover:bg-accent hover:text-foreground [&>svg]:size-3.5 [&>svg]:shrink-0`}>
        {closeIcon}{!phone && <span>{cw.closeShort[closeMode]}</span>}
      </button>
    </ChoiceMenu>
  )

  // (the conversation as it stands: the question, the answer, what was said to cards, the steps, an error)
  // (files a tool of this app gave back, as askcat says them: an export, to download)
  const given_files = (done ? state?.files ?? [] : []).filter((f) => !!f && typeof f.node === 'string' && (f.app === undefined || f.app === app))
  // (as a small chat (the user's pick of the drafts, 1.13.0: C's window with A's field): the question a bubble on the right, the answer
  // beside the cat's face; what was said to cards, a card (pinned), an error, the steps and files under it, beside the face too)
  const face_ = (f: CatFace, n = 24) => (
    <span className="corecat-command-face grid shrink-0 place-items-end justify-center overflow-hidden rounded-full" style={{ width: n + 4, height: n + 4 }} aria-hidden="true">
      <AskCat face={f} size={n} />
    </span>
  )
  const ago = (ms: number | null) => {
    if (!ms) return ''
    const m = Math.round((ms - Date.now()) / 60000), f = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
    return Math.abs(m) < 60 ? f.format(m, 'minute') : Math.abs(m) < 60 * 24 ? f.format(Math.round(m / 60), 'hour') : f.format(Math.round(m / 1440), 'day')
  }
  // (/rewind: the chat's questions, newest first, each its time and its start; one picked, what going back does (the questions that go,
  // the changes it and those after made, done, with "Undo the changes too", on when every one can be), then done; one Undo brings it back)
  const rewindTurn = rewinding && rewinding.at >= 0 ? turnsNow[rewinding.at] : null
  const rewindPanel = rewinding && (
    <div className="flex min-h-0 flex-1 flex-col" data-command-rewind="">
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-2">
      <div className="flex items-center gap-2 text-sm font-semibold [&_svg]:size-4"><RotateCcw />{cw.rewind}</div>
      {!rewindTurn ? (
        <>
          <p className="text-muted-foreground text-xs">{cw.rewindHint}</p>
          <ul className="flex flex-col">
            {turnsNow.map((t, i) => ({ t, i })).reverse().map(({ t, i }) => (
              <li key={i}><button type="button" onClick={() => void rewindPick(i)} data-command-rewind-turn={i}
                className="hover:bg-accent flex w-full items-center gap-2 rounded-xl px-1.5 py-1.5 text-start text-[13px]">
                <span className="min-w-0 flex-1 truncate">{t.asked}</span>{t.at ? <span className="text-muted-foreground shrink-0 text-xs">{ago(t.at)}</span> : null}</button></li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="corecat-command-me self-start" data-command-rewind-picked="">{rewindTurn.asked}</p>
          {rewinding.view && <p className="text-xs" data-command-rewind-gone="">{fill(cw.rewindGone, { n: rewinding.view.removed || turnsNow.length - rewinding.at })}</p>}
          {rewinding.view && rewinding.view.steps.length > 0 && (
            <div className="bg-card flex flex-col gap-2 rounded-md border p-2.5" data-command-rewind-steps="">
              <Timeline steps={[]} done={rewinding.view.steps.map((x) => ({ label: x.label || x.id, kind: (x.undoable ? x.kind : 'lasting') as never }))} lang={lang} />
              {rewinding.view.steps.some((x) => !x.undoable) && <p className="text-muted-foreground text-xs">{cw.rewindKept}: {rewinding.view.steps.filter((x) => !x.undoable).map((x) => x.label || x.id).join(', ')}</p>}
              {rewinding.view.steps.some((x) => x.undoable) && (
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={rewinding.undo} onChange={(e) => setRewinding({ ...rewinding, undo: e.target.checked })} data-command-rewind-undo="" />{cw.rewindChanges}</label>
              )}
            </div>
          )}
          {rewinding.error && <p className="text-destructive text-xs" role="alert">{rewinding.error}</p>}
        </>
      )}
    </div>
      {/* (its foot, always in sight: Cancel (Escape, Back), and once a question's picked, Go back to here) */}
      <div className="flex shrink-0 justify-end gap-1.5 border-t px-3 py-2" data-command-rewind-foot="">
        {rewindTurn ? (
          <>
            <button type="button" className="hover:bg-accent rounded-lg border px-3 py-1.5 text-[13px]" onClick={() => setRewinding({ at: -1, undo: true })} data-command-rewind-back="">{cw.cancel}</button>
            <button type="button" disabled={rewinding.busy || !rewinding.view} className="corecat-command-send rounded-lg px-3 py-1.5 text-[13px] text-white disabled:opacity-50" onClick={() => void rewindDo()} data-command-rewind-do="">{cw.rewindTo}</button>
          </>
        ) : <button type="button" className="hover:bg-accent rounded-lg border px-3 py-1.5 text-[13px]" onClick={() => { setRewinding(null); focusField() }} data-command-rewind-cancel="">{cw.cancel}</button>}
      </div>
    </div>
  )
  const conversation = (asked || state || past.length > 0) && (
    <div ref={scroller} onScroll={scrolled} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-2" data-command-answer="" aria-live="polite">
      {past.map((t, i) => (
        <div key={i} className="flex shrink-0 flex-col gap-3" data-ask-turn={i}>
          <p className="corecat-command-me" data-ask-asked="">{t.asked}</p>
          <div className="corecat-command-it">{face_('resting')}<div className="corecat-command-said">{md(t.answer)}</div></div>
        </div>
      ))}
      {asked && <p className="corecat-command-me shrink-0" data-ask-asked="">{asked}</p>}
      {(state?.text || (writing && !card)) && (
        <div className="corecat-command-it shrink-0">{face_(face)}
          <div className="corecat-command-said">{state?.text ? md(state.text, writing) : <p className="text-muted-foreground animate-pulse" data-ask-doing="">{doingOf(state?.doing, w) || w.thinking}</p>}</div>
        </div>
      )}
      <div className="flex shrink-0 flex-col gap-2 ps-9 empty:hidden">
        {said.map((x) => <p key={x.card} className="text-muted-foreground text-xs" data-ask-said={x.say}>{x.question ? (x.say === 'once' ? w.sent : w.skipped) : x.say === 'once' ? w.allowed : w.denied}</p>)}
        {card && (pinned || open) && <Card card={card} w={w} lang={lang} md={Md ? (t: string) => <Md text={t} lang={lang} /> : undefined}
          answer={answers[card.id]} setAnswer={(x) => setAnswers((y) => ({ ...y, [card.id]: x }))} onSay={answerCard} />}
        {error && <p className="text-destructive" role="alert" data-ask-error="">{error}</p>}
        {/* (small changes done at once, without a card (askcat's, 1.13.0): one line, how many, the run's Undo; pressed, the timeline of them) */}
        {/* (what the page's view tools did (1.13.0): a done line each, no Undo (nothing was changed; Back goes back where it was)) */}
        {(state?.viewed?.length ?? 0) > 0 && (
          <div className="flex flex-col gap-0.5" data-command-viewed="">
            {state!.viewed!.map((v, i) => <p key={i} className="text-muted-foreground inline-flex items-center gap-1 text-xs [&_svg]:size-3.5 [&_svg]:shrink-0" data-command-viewed-line={v.tool}><Check />{v.text}</p>)}
          </div>
        )}
        {applied && (applied.count > 0 || applied.items.length > 0) && (
          <div className="flex flex-col gap-1" data-command-applied="">
            <button type="button" className="text-foreground inline-flex items-center gap-1 self-start text-xs font-medium [&_svg]:size-3.5" aria-expanded={appliedOpen}
              onClick={() => setAppliedOpen((x) => !x)} data-command-applied-toggle="">{applied.line || fill(cw.appliedN, { n: applied.count })}{applied.items.length > 0 && <ChevronDown className={appliedOpen ? 'rotate-180' : ''} />}</button>
            {appliedOpen && applied.items.length > 0 && <div className="bg-card rounded-md border p-2.5"><Timeline steps={[]} done={applied.items} lang={lang} /></div>}
          </div>
        )}
        {steps.length > 0 && <div className="flex flex-col gap-1" data-ask-steps="">{steps.map((x) => <StepRow key={x.id} step={x} ask={ask} w={w} lang={lang} bare={!!applied} />)}</div>}
        {given_files.length > 0 && (
          <div className="flex flex-col gap-1" data-command-files="">
            {given_files.map((f) => (
              <div key={f.node} className="text-muted-foreground flex items-center gap-1.5 text-xs [&_svg]:size-3.5 [&_svg]:shrink-0" data-command-file={f.node}>
                <FileText /><span className="text-foreground min-w-0 truncate">{f.name || f.node}</span>
                <button type="button" onClick={() => void download(f)} className="hover:bg-accent hover:text-foreground inline-flex items-center gap-1 rounded-full border px-2 py-0.5" data-command-download=""><Download />{cw.download}</button>
              </div>
            ))}
          </div>
        )}
      </div>
      {fresh && !waitingCard && (
        <button type="button" className="bg-card text-foreground sticky bottom-1 z-[1] -mt-1 inline-flex shrink-0 items-center gap-1 self-center rounded-full border px-2.5 py-1 text-xs shadow-md [&_svg]:size-3.5"
          onClick={(e) => toFoot(e.currentTarget.closest<HTMLElement>('[data-command-answer]'))} data-command-new-below=""><ArrowDown />{cw.newBelow}</button>
      )}
    </div>
  )
  // (the history: the account's recent chats (this app's first, then elsewhere), each its title, where and when; found by name past
  // 10; picked, its turns shown and asked on in it, with what's here now. Back closes it first, as every menu)
  const resume = (id: string) => { if (!id || id === chatId) return; setResumed(id); told.current = ''; setHeld(null) }

  const history = chats.length > 0 && !writing && (
    <ChoiceMenu label={cw.earlier} value={chatId} onChange={resume} returnFocus={!touchScreen()} side="bottom" find={cw.findChat}
      options={chats.map((x) => ({ value: x.id, label: x.title || cw.untitled, group: x.app === app ? cw.chatsHere : cw.chatsElsewhere,
        note: [x.app && x.app !== app ? x.app : !x.app ? 'askcat' : '', ago(x.updated)].filter(Boolean).join(' · ') || undefined }))}>
      <button type="button" aria-label={cw.earlier} title={cw.earlier} className={`corecat-command-round text-muted-foreground hover:text-foreground inline-flex h-8 w-8 items-center justify-center rounded-full [&_svg]:size-4`} data-command-history=""><Clock /></button>
    </ChoiceMenu>
  )
  const roundBtn = 'corecat-command-round text-muted-foreground hover:text-foreground inline-flex h-8 items-center justify-center gap-1 rounded-full [&_svg]:size-4'

  return (
    <Themed value="corecat-ask">
    <div ref={root} className="corecat-ask corecat-command" data-command="" data-command-open={open ? '' : undefined} data-command-face={face}>
      {/* the box: a scrim behind it (none when pinned) */}
      <AnimatePresence>
        {open && !pinned && (
          <motion.div key="scrim" className="fixed inset-0 z-[60] bg-black/[.06]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: still ? 0 : 0.2 }} onPointerDown={close} data-command-scrim="" />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {open && (
          <motion.div
            key="box" ref={box} tabIndex={-1} role="dialog" aria-modal={!pinned} aria-label={cw.cat} data-command-box="" data-pinned={pinned ? '' : undefined} data-command-sheet={phone ? '' : undefined}
            className={`corecat-command-box text-foreground bg-card fixed z-[61] flex flex-col text-sm outline-none ${bubbleBox
              ? `corecat-command-bubbled rounded-2xl ${phone ? 'left-3' : 'w-[min(560px,calc(100vw-140px))]'}`
              : phone ? 'corecat-command-sheet inset-x-0 bottom-0 max-h-[85dvh] overflow-hidden rounded-t-[20px] pb-[env(safe-area-inset-bottom,0px)]' : 'top-4 right-4 bottom-4 w-[min(520px,40vw)] overflow-hidden rounded-2xl'}`}
            style={bubbleBox
              ? { right: boxRight, bottom: above, maxHeight: `calc(100dvh - ${above} - 12px)`, transformOrigin: `calc(100% - ${tipIn}) calc(100% + ${TAIL.h}px)` }
              : { transformOrigin: phone ? '50% 100%' : '50% 0%' }}
            initial={still ? { opacity: 0 } : bubbleBox ? { opacity: 0, scale: 0.6, y: 16 } : phone ? { opacity: 0, y: 80 } : { opacity: 0, scale: 0.94, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0, x: 0 }}
            exit={asked && writing ? fly : still ? { opacity: 0 } : bubbleBox ? { opacity: 0, scale: 0.6, y: 16 } : phone ? { opacity: 0, y: 80 } : { opacity: 0, scale: 0.96, y: -8 }}
            transition={still ? { duration: 0.15 } : asked && writing ? { type: 'tween', duration: 0.45, ease: [0.55, 0, 0.75, 0.2] } : CHEWY}
          >
            {/* (its tail, down to the cat's head: one shape with the window, of its surface and edge, its base 2 px into the window over
                 the window's edge there, so no seam; the window's shadow, a filter, follows both) */}
            {bubbleBox && !beside && (
              <svg className="corecat-command-tail" width={TAIL.w} height={TAIL.h + 2} viewBox={`0 -2 ${TAIL.w} ${TAIL.h + 2}`}
                style={{ right: `calc(${tipIn} - 2px)`, top: 'calc(100% - 2px)' }} aria-hidden="true" data-command-tail="">
                <clipPath id={tailClip}><rect x="-4" y="1" width={TAIL.w + 8} height={TAIL.h + 4} /></clipPath>
                <path d={TAIL.d} className="corecat-command-tail-fill" />
                <path d={`M0 -2 L${TAIL.x1} -2 L${TAIL.x1} 0 L0 0 Z`} className="corecat-command-tail-fill" />
                <path d={TAIL.edge} className="corecat-command-tail-edge" fill="none" clipPath={`url(#${tailClip})`} />
              </svg>
            )}
            <div className={`corecat-command-head relative flex shrink-0 items-center gap-2.5 rounded-t-[inherit] px-3.5 text-xs ${phone && !bubbleBox ? 'pt-5 pb-2.5' : 'py-3'}`} data-command-head="">
              {phone && !bubbleBox && <span className="bg-foreground/15 absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full" aria-hidden="true" />}
              {face_(face, 30)}
              <div className="min-w-0"><b className="block text-sm font-semibold">{cw.cat}</b>
                {/* (the model's name here only where the field has no chip for it) */}
                {!named && status.ready && status.model && <span className="text-[var(--ask-ink)] block truncate">{status.model}</span>}</div>
              <div className="ml-auto flex min-w-0 items-center gap-1">
                {actions?.(last)}
                {chatId && <button type="button" className={`${roundBtn} px-2.5`} onClick={() => void continueIn()} data-command-continue=""><ExternalLink />{!phone && w.continue}</button>}
                {history}
                {(asked || chatId) && !writing && <button type="button" aria-label={cw.newCommand} title={cw.newCommand} className={`${roundBtn} ${phone ? 'w-8' : 'px-2.5'}`} onClick={() => { a.newChat(); setResumed(''); told.current = ''; if (!touchScreen()) field.current?.focus() }} data-command-new=""><Plus />{!phone && cw.newCommand}</button>}
                <button type="button" aria-label={cw.close} title={cw.close} onClick={close} className={`${roundBtn} w-8`} data-command-close=""><X /></button>
              </div>
            </div>
            {!ready ? (
              <p className="text-muted-foreground px-4 pb-4" role="status" data-not-ready={status.why}>{why}</p>
            ) : (
              <>
                {rewinding ? rewindPanel : conversation || (
                  <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 pt-3 pb-4 text-center" data-command-empty="">
                    {face_(face, 60)}
                    <b className="mt-2 text-[15px] font-semibold">{cw.emptyTitle}</b>
                    <p className="text-muted-foreground text-[13px]">{cw.emptyHint}</p>
                    {!writing && sugg.length > 0 && (
                      <div className="mt-3 flex flex-wrap justify-center gap-1.5" data-command-suggestions="">
                        {sugg.map((sg, i) => (
                          <button key={i} type="button" onClick={() => void pick(sg)} data-command-suggestion={i}
                            className="hover:bg-[var(--ask-selected)] rounded-xl border px-3 py-1.5 text-[12.5px]">{sg.label}</button>
                        ))}
                      </div>
                    )}
                    {!writing && chats.length > 0 && (
                      <div className="mt-3 w-full text-start" data-command-recent="" data-command-recent-chats="">
                        <p className="text-muted-foreground mb-1 px-1.5 text-xs">{cw.recent}</p>
                        <ul className="flex flex-col">
                          {chats.slice(0, 5).map((x) => (
                            <li key={x.id}><button type="button" onClick={() => resume(x.id)} className="hover:bg-accent flex w-full items-center gap-2 rounded-xl px-1.5 py-1.5 text-start [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground" data-command-recent-chat={x.id}>
                              <Clock /><span className="min-w-0 flex-1 truncate">{x.title || cw.untitled}</span><span className="text-muted-foreground shrink-0 text-xs">{ago(x.updated)}</span></button></li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {!writing && chats.length === 0 && recent.length > 0 && (
                      <div className="mt-3 w-full text-start" data-command-recent="">
                        <p className="text-muted-foreground mb-1 px-1.5 text-xs">{cw.recent}</p>
                        <ul className="flex flex-col">
                          {recent.slice(0, 5).map((r) => (
                            <li key={r}><button type="button" onClick={() => { setText(r); field.current?.focus() }} className="hover:bg-accent flex w-full items-center gap-2 rounded-xl px-1.5 py-1.5 text-start [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground" data-command-recent-item="">
                              <Clock /><span className="truncate">{r}</span></button></li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                {/* (an answer there: the app's suggestions again, to go on: pinned or as the bubble (pdfcat's viewer, 1.13.0)) */}
                {conversation && !rewinding && !card && !writing && sugg.length > 0 && (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pb-2" data-command-suggestions="">
                    {sugg.map((sg, i) => (
                      <button key={i} type="button" onClick={() => void pick(sg)} data-command-suggestion={i}
                        className="hover:bg-[var(--ask-selected)] rounded-xl border px-3 py-1 text-xs">{sg.label}</button>
                    ))}
                  </div>
                )}
                {/* (a question kept back for a locked model: why, and a way to askcat's page; unlocked since (back from it), Send again) */}
                {held && (
                  <p className="flex shrink-0 flex-wrap items-center gap-x-1.5 px-4 pb-2 text-xs" role="status" data-command-held="">
                    {named?.locked || held.refused
                      ? <span className="text-destructive">{unlocking ? cw.unlocking : <>{fill(cw.lockedHeld, { provider: named?.provider || 'askcat' })}{' · '}<button type="button" className="font-medium underline underline-offset-2" onClick={openAskcat} data-command-open-askcat="">{cw.openAskcat}</button></>}</span>
                      : <span className="text-muted-foreground">{cw.lockedFree}{' · '}<button type="button" className="text-primary font-medium underline-offset-2 hover:underline" onClick={() => void go(held.prompt)} data-command-send-again="">{cw.sendAgain}</button></span>}
                  </p>
                )}
                {(attached.length > 0 || sending) && (
                  <div className="flex shrink-0 flex-wrap gap-1.5 px-3 pb-2" data-command-attached="">
                    {attached.map((f, i) => (
                      <span key={f.node} className="bg-[var(--ask-selected)] inline-flex max-w-[240px] items-center gap-1 rounded-md py-0.5 pr-0.5 pl-1.5 text-xs [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-[var(--ask-ink)]" data-command-attached-file={f.node}>
                        <FileText /><span className="truncate">{f.label}</span>
                        <button type="button" aria-label={`${cw.remove}: ${f.label}`} onClick={() => setAttached((x) => x.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-foreground grid size-5 place-items-center rounded [&_svg]:size-3"><X /></button>
                      </span>
                    ))}
                    {sending && <span className="text-muted-foreground animate-pulse text-xs" role="status">{fill(cw.sendingFile, { name: sending })}</span>}
                  </div>
                )}
                {/* (a short window, a phone on its side, with a card waiting: the card's the room, the scopes left out till it's answered) */}
                {scopes.length > 0 && !waitingCard && !rewinding && (
                  <div role="radiogroup" aria-label={cw.scope} className="flex shrink-0 flex-wrap gap-1.5 px-3 pb-2" data-command-scopes="">
                    {scopes.map((s) => {
                      const c = chipOf({ kind: 'scope', of: s.of, label: s.label }, w), on = s.id === chosen
                      return (
                        <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => { setChosen(s.id); byHand.current = true }} data-command-scope={s.id}
                          className={`inline-flex h-7 max-w-[260px] items-center gap-1.5 rounded-full border px-3 text-xs [&>svg]:size-3.5 [&>svg]:shrink-0 ${on ? 'border-[var(--ask-surface)] bg-[var(--ask-surface)] text-white' : 'text-muted-foreground hover:bg-accent'}`}>
                          {c.icon}<span className="truncate">{s.label}</span>
                        </button>
                      )
                    })}
                  </div>
                )}
                {rewinding ? null : unavailable ? <div className="px-3 pb-3" data-command-unavailable="">{unavailable}</div> : (
                  // (a short window with a card waiting: the field too left out till the card's answered, so the card has the room)
                  // (a card waiting: the field one line, just it and Send (its tools back once the card's answered))
                  <div className={`corecat-command-composer relative mx-3 mb-3 flex shrink-0 gap-1 rounded-[14px] border px-2 focus-within:border-[var(--ask-ink)] ${waitingCard && short ? 'hidden' : waitingCard ? 'flex-row items-center py-1' : 'flex-col pt-2 pb-1.5'}`}
                    data-command-composer="" data-compact={waitingCard ? '' : undefined}>
                    {slash.menu}
                    <div className={`flex min-w-0 items-start gap-1 ${waitingCard ? 'flex-1' : ''}`}>
                    {/* (a skill picked: its chip, what's typed after it its input; Backspace at the start takes it back to words) */}
                    {slash.chip}
                    <textarea ref={field} rows={1} value={text} data-command-field="" aria-label={cw.placeholder} placeholder={slash.placeholder ?? cw.placeholder}
                      {...slash.field}
                      className="placeholder:text-muted-foreground max-h-40 min-h-7 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-[15px] leading-6 outline-none" />
                    </div>
                    <div className="flex min-w-0 items-center gap-0.5">
                    {attach && (
                      <>
                        <button ref={attachButton} type="button" aria-label={cw.attach} title={cw.attach} aria-expanded={attachOpen} onClick={() => (drive ? setAttachOpen((x) => !x) : computer.current?.click())}
                          className="text-muted-foreground hover:text-foreground hover:bg-accent grid size-8 shrink-0 place-items-center rounded-[10px] [&_svg]:size-4" data-command-attach=""><Paperclip /></button>
                        <input ref={computer} type="file" multiple hidden onChange={(e) => void fromComputer(e.target.files)} data-command-attach-input="" />
                        {attachOpen && (
                          <div ref={attachMenu} role="menu" className="bg-popover absolute bottom-full left-1 z-10 mb-1 flex min-w-44 flex-col rounded-xl border p-1 shadow-md" data-command-attach-menu="">
                            <button type="button" role="menuitem" onClick={() => void fromMyFiles()} className="hover:bg-accent flex items-center gap-2 rounded px-2 py-1.5 text-start [&_svg]:size-4"><FolderOpen />{cw.myFiles}</button>
                            <button type="button" role="menuitem" onClick={() => computer.current?.click()} className="hover:bg-accent flex items-center gap-2 rounded px-2 py-1.5 text-start [&_svg]:size-4"><Monitor />{cw.computer}</button>
                          </div>
                        )}
                      </>
                    )}
                    {modelChip}
                    {effortChip}
                    {closeChip}
                    {writing ? (
                      <button type="button" aria-label={w.stop} title={w.stop} onClick={stop} data-command-stop="" className="corecat-command-send ml-auto grid size-[34px] shrink-0 place-items-center rounded-full text-white [&_svg]:size-3.5 [&_svg]:fill-current"><Square /></button>
                    ) : (
                      <button type="button" aria-label={w.send} title={w.send} onClick={slash.submit} disabled={!text.trim() && !slash.skill} data-command-send="" className="corecat-command-send ml-auto grid size-[34px] shrink-0 place-items-center rounded-full text-white disabled:opacity-40 [&_svg]:size-4 [&_svg]:stroke-[2.4]"><ArrowUp /></button>
                    )}
                    </div>
                  </div>
                )}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* the cat, its bubble, and the card growing out of the bubble */}
      {/* (on a phone, hidden behind the sheet while it's open: askcat's finding) */}
      <div className={`fixed z-[59] flex flex-col items-end ${phone && open && pinned ? 'invisible' : ''}`} style={{ right, bottom }} data-command-dock="" aria-hidden={phone && open && pinned ? true : undefined}>
        <AnimatePresence>
          {showCardFromBubble && card && (
            <motion.div
              key={`card-${card.id}`} className="corecat-command-cardbox bg-card text-foreground mb-2 max-h-[70vh] w-[min(440px,calc(100vw-24px))] overflow-y-auto rounded-2xl text-sm"
              style={{ transformOrigin: '90% 100%' }} data-command-card=""
              initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.3, y: 30 }} animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.3, y: 30 }} transition={still ? { duration: 0.15 } : CHEWY}
            >
              <Card card={card} w={w} lang={lang} md={Md ? (t: string) => <Md text={t} lang={lang} /> : undefined}
                answer={answers[card.id]} setAnswer={(x) => setAnswers((y) => ({ ...y, [card.id]: x }))} onSay={answerCard} />
            </motion.div>
          )}
        </AnimatePresence>
        <div className="flex items-end gap-1.5">
          <AnimatePresence mode="popLayout">
            {(bubble || (card && !pinned) || closedNote > 0) && !open && !showCardFromBubble && (
              <motion.div
                key="bubble" role="status" data-command-bubble="" data-face={bubble?.face ?? face} data-command-tucked={card && !pinned ? '' : undefined}
                className={`corecat-command-bubble text-foreground bg-card relative mb-14 mr-1 max-w-[min(300px,calc(100vw-120px))] rounded-[14px] px-3 py-2 text-xs ${bubble?.said ? 'cursor-pointer' : ''}`}
                data-command-said={bubble?.said ? '' : undefined}
                // (a short answer: the pointer over it holds it; a click (not on its links or buttons) opens the window at it)
                onPointerEnter={bubble?.said ? () => clearTimeout(bubbleTimer.current) : undefined}
                onPointerLeave={bubble?.said ? () => bubbleFor(Math.max(2500, bubbleLeft.current / 2)) : undefined}
                onClick={bubble?.said ? (e) => { if (!(e.target as Element).closest('a, button')) { clearTimeout(bubbleTimer.current); setBubble(null); openWith() } } : undefined}
                style={{ transformOrigin: 'calc(100% + 14px) calc(100% + 12px)' }}
                initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.4 }}
                transition={still ? { duration: 0.15 } : SPRING}
              >
                {/* (its tail, down and to the right to the cat's face, as the window's: one shape with it, its base over its edge) */}
                <svg className="corecat-command-tail" width="24" height="16" viewBox="0 -2 24 16" style={{ right: -12, top: 'calc(100% - 2px)' }} aria-hidden="true">
                  <clipPath id={`${tailClip}-b`}><rect x="-4" y="1" width="32" height="18" /></clipPath>
                  <path d="M0 0 C4 6 12 11 22 14 C17 9 15 5 15 0 Z" className="corecat-command-tail-fill" />
                  <path d="M0 -2 L15 -2 L15 0 L0 0 Z" className="corecat-command-tail-fill" />
                  <path d="M0 0 C4 6 12 11 22 14 C17 9 15 5 15 0" className="corecat-command-tail-edge" fill="none" clipPath={`url(#${tailClip}-b)`} />
                </svg>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span key={bubble?.words ?? cw.waiting} className={`block ${face === 'puzzled' ? '' : 'font-semibold'}`} data-command-words=""
                    initial={still ? { opacity: 0 } : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={still ? { opacity: 0 } : { opacity: 0, y: -6 }}
                    transition={{ duration: still ? 0.1 : 0.22 }}>{card && !pinned ? cw.waiting : bubble?.said ? <span className="corecat-command-said-small block font-normal text-[13px]">{md(bubble.said)}</span> : bubble?.words}</motion.span>
                </AnimatePresence>
                {face === 'happy' && steps.length > 0 && <div className="mt-1.5 flex flex-col gap-1">{steps.map((x) => <StepRow key={x.id} step={x} ask={ask} w={w} lang={lang} />)}</div>}
                {card && !pinned && <button type="button" className="corecat-command-round text-foreground mt-1.5 inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-medium" onClick={() => setTucked('')} data-command-show-card="">{cw.open_}</button>}
                {closedNote > 0 && !card && (
                  <span className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]" data-command-closed-note="">
                    {cw.closedNote}<button type="button" className="corecat-command-round text-foreground inline-flex h-6 items-center rounded-md px-2 text-[11px] font-medium" data-command-keep-open=""
                      onClick={() => { chooseClose('never'); setClosedNote(0); openWith() }}>{cw.keepOpen}</button>
                  </span>
                )}
                {face === 'puzzled' && !card && <button type="button" className="corecat-command-round text-foreground mt-1.5 inline-flex h-7 items-center rounded-lg px-2.5 text-xs font-medium" onClick={() => openWith()}>{cw.open_}</button>}
              </motion.div>
            )}
          </AnimatePresence>
          <motion.button
            ref={cat} type="button" data-command-cat="" aria-label={`${cw.open} (${cw.shortcut})`} title={`${cw.open} (${cw.shortcut})`}
            aria-expanded={open} onClick={() => (open ? close() : card && !pinned && tucked === card.id ? setTucked('') : openWith())}
            className="grid place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[var(--ask-ink)]/60"
            initial={still ? false : { scale: 0, y: 30 }} animate={{ scale: 1, y: 0 }} transition={still ? { duration: 0 } : { ...CHEWY, delay: 0.2 }}
            whileHover={still ? undefined : { y: -4 }} whileTap={still ? undefined : { scale: 0.92 }}
          >
            <AskCat face={face} item={item} size={phone ? 56 : 76} look={look} />
          </motion.button>
        </div>
      </div>
    </div>
    </Themed>
  )
}

export default CommandWindow
