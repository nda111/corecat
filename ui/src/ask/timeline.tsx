// The changes a run gathered, as a timeline (1.13.0, the user's: "여러 변경이 필요하면 … 타임라인"): one step per change, or per list
// of the same kind, in the order they'll be done, on a rail; each step's node its tick (filled: in, hollow: left out), its kind's
// colour on the node and its little label only (changes the app's accent, additions green, deletions and what can't be undone red,
// what goes off the server with a globe), the words neutral, all to the right of the rail. Upright (the window taller than wide, or
// roomy): down the side, scrolling within the card past its height, a soft fade at its foot; a short wide window (a phone on its side):
// across, the words under each node, scrolled sideways step by step, a step's rows folded to "+n" till opened. Chosen by the card's
// own size, as it changes. The steps are askcat's (corecat's views.batch_steps): {label, kind, summary, count, blocks}; each step's
// rows are its blocks of the card's view, drawn as AskView draws them.
import { Globe } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { viewDefaults, type AskApplied, type View, type ViewAnswer } from '@corecat/client'
import { AskView } from './view'
import type { Lang } from './index'

export type TimelineStep = { label: string; kind?: 'change' | 'add' | 'delete' | 'lasting' | 'outside'; summary?: string; count?: number; blocks: string[] }

const WORDS = {
  en: { change: 'Change', add: 'Add', delete: 'Delete', lasting: "Can't be undone", outside: 'Leaves the server', more: 'Show {n}', less: 'Fewer', lasting_note: "This can't be undone.", step: 'Step {i} of {n}', inStep: 'Include', items: '{n} items', applied: 'Done' },
  ko: { change: '바꾸기', add: '추가', delete: '삭제', lasting: '되돌릴 수 없음', outside: '서버 밖으로', more: '+{n}개 보기', less: '접기', lasting_note: '되돌릴 수 없어요.', step: '{n}단계 중 {i}단계', inStep: '포함', items: '{n}개', applied: '적용됨' },
} as const
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''))

/** Its kind's colour (the node and the little label): the app's accent, green, red */
const tone = (k: TimelineStep['kind']) =>
  k === 'add' ? 'light-dark(#15803d, #4ade80)' : k === 'delete' || k === 'lasting' ? 'var(--destructive)' : k === 'outside' ? 'var(--ask-ink)' : 'var(--primary)'

type B = View['blocks'][number]
const answered = (b: B) => b.type === 'checks' || b.type === 'changes' || (b.type === 'tree' && !!(b as { checks?: boolean }).checks)

export function Timeline({ steps, view, value, onChange, lang = 'en', disabled, markdown, done = [] }: {
  steps: TimelineStep[]; view?: View; value?: ViewAnswer; onChange?: (v: ViewAnswer) => void; lang?: Lang; disabled?: boolean
  markdown?: (text: string) => ReactNode
  /** (1.13.0) small changes done at once already: first, filled, "Done", not to be ticked */
  done?: AskApplied[]
}) {
  const t = WORDS[lang] ?? WORDS.en
  view = view ?? ({ v: 1, blocks: [] } as unknown as View)
  value = value ?? {}
  const change = onChange ?? (() => {})
  const byId = useMemo(() => new Map(view!.blocks.filter((b) => 'id' in b).map((b) => [(b as { id: string }).id, b])), [view])
  const root = useRef<HTMLDivElement>(null)
  // (across only in a short, wide card: a phone on its side; else down, as on a computer however wide)
  const [across, setAcross] = useState(false)
  useEffect(() => {
    const el = root.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const look = () => setAcross(el.clientWidth >= 460 && innerHeight < 480 && innerWidth > innerHeight)
    const seen = new ResizeObserver(look)
    seen.observe(el); addEventListener('resize', look); look()
    return () => { seen.disconnect(); removeEventListener('resize', look) }
  }, [])
  const [opened, setOpened] = useState<Set<number>>(new Set())

  const blocksOf = (st: TimelineStep) => st.blocks.map((id) => byId.get(id)).filter((b): b is B => !!b)
  const isOn = (st: TimelineStep) => blocksOf(st).filter(answered).some((b) => {
    const x = value[(b as { id: string }).id]
    return Array.isArray(x) ? x.length > 0 : !!x && typeof x === 'object' && Object.values(x).some((y) => (Array.isArray(y) ? y.length > 0 : y != null))
  })
  // (a node pressed: the whole step in, as the card stood, or out)
  const toggle = (st: TimelineStep) => {
    const mine = blocksOf(st), next = { ...value }
    if (isOn(st)) {
      for (const b of mine.filter(answered)) {
        const id = (b as { id: string }).id
        next[id] = b.type === 'changes' ? Object.fromEntries((b as { rows: { id: string; choice?: unknown }[] }).rows.map((r) => [r.id, r.choice ? null : []])) : []
      }
    } else Object.assign(next, viewDefaults({ v: 1, blocks: mine } as View))
    change(next)
  }
  // (a step's own rows, as AskView draws them: its list's heading is the step's, so not said again)
  const rows = (st: TimelineStep) => {
    const mine = blocksOf(st).map((b) => (b.type === 'checks' ? { ...b, label: undefined } : b)) as B[]
    return mine.length ? <AskView view={{ v: 1, blocks: mine } as View} value={value} onChange={change} lang={lang} disabled={disabled} markdown={markdown} summary={false} /> : null
  }
  // (a node: a small circle, 10 px, its press 32 px: filled in its kind's colour when in, a ring when left out; done, filled: no check
  // mark on either, the user's)
  const dot = (kind: TimelineStep['kind'], filled: boolean, muted = false) => (
    <span className="block size-2.5 rounded-full transition-[background-color,opacity] duration-150 group-focus-visible:ring-2 group-focus-visible:ring-[var(--ask-ink)] group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-[var(--card)] motion-reduce:transition-none"
      style={{ background: filled ? tone(kind) : 'transparent', boxShadow: filled ? undefined : `inset 0 0 0 1.5px ${tone(kind)}`, opacity: muted ? 0.55 : 1 }} aria-hidden="true" />
  )
  const node = (st: TimelineStep, i: number, on: boolean) => (
    <button type="button" role="checkbox" aria-checked={on} disabled={disabled} onClick={() => toggle(st)}
      aria-label={`${t.inStep}: ${st.label || t[st.kind ?? 'change']}${st.summary ? `, ${st.summary}` : ''} (${fill(t.step, { i: i + 1, n: steps.length })})`}
      className="group relative z-[1] grid size-8 shrink-0 place-items-center rounded-full outline-none disabled:opacity-60" data-timeline-node={i} data-on={on ? '' : undefined}>
      {dot(st.kind, on, !on)}
    </button>
  )
  const doneNode = (st: AskApplied, i: number) => (
    <span role="img" aria-label={`${st.label}${st.summary ? `, ${st.summary}` : ''}: ${t.applied}`} className="relative z-[1] grid size-8 shrink-0 place-items-center" data-timeline-done={i}>{dot(st.kind, true)}</span>
  )
  const head = (st: TimelineStep | AskApplied, applied = false) => (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: tone(st.kind) }} data-timeline-kind={st.kind ?? 'change'}>
      {st.kind === 'outside' && <Globe className="size-3" aria-hidden="true" />}{st.label || t[st.kind ?? 'change']}
      {(st.count ?? 1) > 1 && <span className="text-muted-foreground font-normal">· {fill(t.items, { n: st.count ?? 0 })}</span>}
      {applied && <span className="text-muted-foreground font-normal">· {t.applied}</span>}
    </span>
  )

  if (across) return (
    <div ref={root} className="-mx-1" data-timeline="across">
      <ol className="flex snap-x snap-mandatory gap-0 overflow-x-auto pb-1" style={{ scrollbarWidth: 'thin' }}>
        {done.map((st, i) => (
          <li key={`d${i}`} className="flex w-[200px] shrink-0 snap-start flex-col gap-1.5 [&>:not(:first-child)]:pr-3" data-timeline-step-done={i}>
            <div className="relative flex items-center">{doneNode(st, i)}{(i < done.length - 1 || steps.length > 0) && <span className="absolute top-1/2 right-[-16px] left-4 h-0.5 -translate-y-1/2 rounded-full" style={{ background: tone(st.kind), opacity: 0.45 }} aria-hidden="true" />}</div>
            {head(st, true)}
            {st.summary && <p className="text-muted-foreground text-sm leading-snug">{st.summary}</p>}
          </li>
        ))}
        {steps.map((st, i) => {
          const on = isOn(st), next = steps[i + 1]
          return (
            <li key={i} className="flex w-[200px] shrink-0 snap-start flex-col gap-1.5 [&>:not(:first-child)]:pr-3" data-timeline-step={i}>
              <div className="relative flex items-center">
                {next && <span className="absolute top-1/2 right-[-16px] left-4 h-0.5 -translate-y-1/2 rounded-full" style={{ background: tone(st.kind), opacity: on ? 0.45 : 0.15 }} aria-hidden="true" />}
                {node(st, i, on)}
              </div>
              {head(st)}
              {st.summary && <p className={`text-sm leading-snug ${on ? '' : 'text-muted-foreground line-through'}`}>{st.summary}</p>}
              {st.kind === 'lasting' && <p className="text-destructive text-[11px]" data-timeline-lasting="">{t.lasting_note}</p>}
              {blocksOf(st).length > 0 && !((st.count ?? 1) === 1 && st.summary) && (opened.has(i)
                ? <div className="text-xs">{rows(st)}<button type="button" className="text-muted-foreground mt-1 text-xs underline-offset-2 hover:underline" onClick={() => setOpened((o) => { const n = new Set(o); n.delete(i); return n })}>{t.less}</button></div>
                : <button type="button" className="text-muted-foreground hover:bg-accent inline-flex min-h-8 items-center self-start rounded-md border px-2.5 text-xs" onClick={() => setOpened((o) => new Set(o).add(i))} data-timeline-more={i}>{fill(t.more, { n: st.count ?? 1 })}</button>)}
            </li>
          )
        })}
      </ol>
    </div>
  )
  return (
    <div ref={root} className="max-h-[min(52vh,440px)] overflow-y-auto pr-1 [mask-image:linear-gradient(to_bottom,#000_calc(100%-18px),transparent)]" data-timeline="down">
      <ol className="flex flex-col pb-3">
        {done.map((st, i) => (
          <li key={`d${i}`} className="relative flex gap-2 pb-3 last:pb-0" data-timeline-step-done={i}>
            {(i < done.length - 1 || steps.length > 0) && <span className="absolute top-[10px] bottom-[-10px] left-[15px] w-0.5 rounded-full" style={{ background: tone(st.kind), opacity: 0.4 }} aria-hidden="true" />}
            <div className="-my-1.5">{doneNode(st, i)}</div>
            <div className="flex min-w-0 flex-1 flex-col gap-1">{head(st, true)}{st.summary && <p className="text-muted-foreground leading-snug break-words">{st.summary}</p>}</div>
          </li>
        ))}
        {steps.map((st, i) => {
          const on = isOn(st), last = i === steps.length - 1
          return (
            <li key={i} className="relative flex gap-2 pb-3 last:pb-0" data-timeline-step={i}>
              {/* (the rail: from this node to the next, dimmed after a step left out) */}
              {!last && <span className="absolute top-[10px] bottom-[-10px] left-[15px] w-0.5 rounded-full" style={{ background: tone(st.kind), opacity: on ? 0.4 : 0.12 }} aria-hidden="true" />}
              <div className="-my-1.5">{node(st, i, on)}</div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {head(st)}
                {st.summary && <p className={`leading-snug break-words ${on ? '' : 'text-muted-foreground line-through'}`}>{st.summary}</p>}
                {st.kind === 'lasting' && <p className="text-destructive text-[11px]" data-timeline-lasting="">{t.lasting_note}</p>}
                {(st.count ?? 1) > 1 || !st.summary ? <div className="text-xs">{rows(st)}</div> : blocksOf(st).some((b) => b.type !== 'checks') ? <div className="text-xs">{rows(st)}</div> : null}
              </div>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
