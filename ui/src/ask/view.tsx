// AskView (1.12.0): a card's or a question's view (@corecat/client's views.ts; the server's views.py), drawn by corecat only, from
// JSON: no HTML of the view's own is ever put in the page. Every control is a real one (checkbox, radio, select, date, a labelled
// field), a tree a role=tree moved in with the arrow keys; long lists scroll inside the card (40vh) and are drawn only as they come into
// sight; a tree past 100 nodes starts closed below its first level. Marks are words as well as colour.
//
//   <AskView view={card.view} value={answer} onChange={setAnswer} lang="ko" />      answer: viewDefaults(view) to start
import { eachNode, type View, type ViewAnswer, type ViewBlock, type ViewChanges, type ViewChangesValue, type ViewChecks, type ViewChoice, type ViewField, type ViewNode, type ViewTable, type ViewTree } from '@corecat/client'
import { ChevronRight } from 'lucide-react'
import { useId, useMemo, useRef, useState, type KeyboardEvent as KeyEvent, type ReactNode } from 'react'

type Lang = 'en' | 'ko'

export const VIEW_WORDS = {
  en: { more: 'and {n} more', all: 'All', kept: '{k} of {n}', needed: 'needed', added: 'added', removed: 'removed', renamed: 'renamed from',
        moved: 'moved from', none: '(none)', changes: 'Changes', empty: '(empty)', choose: 'What to do' },
  ko: { more: '외 {n}개', all: '전체', kept: '{n}개 중 {k}개', needed: '필수', added: '추가', removed: '삭제', renamed: '원래 이름', moved: '옮김, 원래',
        none: '(없음)', changes: '바뀌는 곳', empty: '(비어 있음)', choose: '어떻게 할지' },
} as const
type Words = { -readonly [K in keyof typeof VIEW_WORDS.en]: string }
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''))

const LAZY = { contentVisibility: 'auto', containIntrinsicSize: 'auto 28px' } as const
const BIG_TREE = 100

export type AskViewProps = {
  view: View
  value: ViewAnswer
  onChange: (next: ViewAnswer) => void
  lang?: Lang
  disabled?: boolean
  /** draws a text block's Markdown (AskBox gives @corecat/ui/markdown once loaded); else as plain text */
  markdown?: (text: string) => ReactNode
  /** its summary shown (true): a card whose head line says the same leaves it out (1.13.0) */
  summary?: boolean
}

export function AskView({ view, value, onChange, lang = 'en', disabled, markdown, summary = true }: AskViewProps) {
  const w: Words = VIEW_WORDS[lang] ?? VIEW_WORDS.en
  const set = (id: string, v: ViewAnswer[string]) => onChange({ ...value, [id]: v })
  return (
    <div className="corecat-ask-view flex flex-col gap-3" data-ask-view="">
      {summary && view.summary && <p className="font-medium" data-ask-view-summary="">{view.summary}</p>}
      {view.blocks.map((b, i) => <Block key={('id' in b && b.id) || i} b={b} value={value} set={set} w={w} disabled={disabled} markdown={markdown} />)}
    </div>
  )
}

function More({ n, w }: { n?: number; w: Words }) {
  return n ? <p className="text-muted-foreground text-xs" data-ask-more={n}>{fill(w.more, { n })}</p> : null
}

function Block({ b, value, set, w, disabled, markdown }: { b: ViewBlock; value: ViewAnswer; set: (id: string, v: ViewAnswer[string]) => void; w: Words; disabled?: boolean; markdown?: (t: string) => ReactNode }) {
  switch (b.type) {
    case 'text': return <div className="break-words" data-ask-view-text="">{markdown ? markdown(b.text) : <p className="whitespace-pre-wrap">{b.text}</p>}</div>
    case 'table': return <Table b={b} w={w} />
    case 'checks': return <Checks b={b} value={(value[b.id] as string[]) ?? []} set={(v) => set(b.id, v)} w={w} disabled={disabled} />
    case 'tree': return <Tree b={b} value={b.id ? (value[b.id] as string[]) ?? [] : []} set={(v) => b.id && set(b.id, v)} w={w} disabled={disabled} />
    case 'choice': return <Choice b={b} value={value[b.id] ?? null} set={(v) => set(b.id, v)} w={w} disabled={disabled} />
    case 'field': return <Field b={b} value={value[b.id] ?? null} set={(v) => set(b.id, v)} w={w} disabled={disabled} />
    case 'changes': return <Changes b={b} value={(value[b.id] as ViewChangesValue) ?? {}} set={(v) => set(b.id, v)} w={w} disabled={disabled} />
    default: return null
  }
}

function Table({ b, w }: { b: ViewTable; w: Words }) {
  return (
    <div data-ask-view-table="">
      {b.label && <p className="mb-1 text-xs font-medium">{b.label}</p>}
      <div className="max-h-[40vh] max-w-full overflow-auto rounded-md border">
        <table className="w-full border-collapse text-xs">
          <thead className="bg-[var(--ask-selected)] sticky top-0"><tr>{b.columns.map((c) => <th key={c.key} scope="col" className={`px-2 py-1 font-medium ${c.align === 'end' ? 'text-end' : 'text-start'}`}>{c.label}</th>)}</tr></thead>
          <tbody>{b.rows.map((r, i) => (
            <tr key={i} className="border-t" style={LAZY}>{b.columns.map((c) => {
              const x = r[c.key]
              return <td key={c.key} className={`px-2 py-1 align-top break-words ${c.align === 'end' ? 'text-end tabular-nums' : ''}`}>{x == null ? '' : typeof x === 'boolean' ? (x ? '✓' : '—') : String(x)}</td>
            })}</tr>))}
          </tbody>
        </table>
      </div>
      <More n={b.more} w={w} />
    </div>
  )
}

const box = 'size-4 shrink-0 accent-[var(--ask-ink)] disabled:opacity-60'

function Checks({ b, value, set, w, disabled }: { b: ViewChecks; value: string[]; set: (v: string[]) => void; w: Words; disabled?: boolean }) {
  const on = useMemo(() => new Set(value), [value])
  const free = b.rows.filter((r) => !r.locked)
  const allOn = free.every((r) => on.has(r.id)), someOn = free.some((r) => on.has(r.id))
  const toggleAll = () => {
    const locked = b.rows.filter((r) => r.locked && on.has(r.id)).map((r) => r.id)
    set(allOn ? locked : b.rows.filter((r) => on.has(r.id) || !r.locked).map((r) => r.id))
  }
  const toggle = (id: string) => set(b.rows.filter((r) => (r.id === id ? !on.has(id) : on.has(r.id))).map((r) => r.id))
  const head = useId()
  return (
    <fieldset className="min-w-0" data-ask-view-checks={b.id} aria-labelledby={b.label ? head : undefined}>
      <div className="mb-1 flex items-center gap-2 text-xs">
        {b.label && <span id={head} className="font-medium">{b.label}</span>}
        <span className="text-muted-foreground" data-ask-kept="">{fill(w.kept, { k: value.length, n: b.rows.length })}</span>
        {free.length > 1 && (
          <label className="ml-auto inline-flex items-center gap-1.5">
            <input type="checkbox" className={box} checked={allOn} disabled={disabled} data-ask-all=""
              ref={(el) => { if (el) el.indeterminate = someOn && !allOn }} onChange={toggleAll} />{w.all}
          </label>
        )}
      </div>
      <ul className="max-h-[40vh] overflow-y-auto rounded-md border" data-ask-rows="">
        {b.rows.map((r) => (
          <li key={r.id} className="border-t first:border-t-0" style={LAZY}>
            <label className="hover:bg-accent/60 flex cursor-pointer items-start gap-2 px-2 py-1.5" data-ask-row={r.id}>
              <input type="checkbox" className={`${box} mt-0.5`} checked={on.has(r.id)} disabled={disabled || r.locked} onChange={() => toggle(r.id)} />
              <span className="min-w-0 flex-1">
                <span className={`block break-words ${on.has(r.id) ? '' : 'text-muted-foreground line-through'}`}>{r.text}</span>
                {r.detail && <span className="text-muted-foreground block text-xs break-words">{r.detail}</span>}
              </span>
              {r.aside && <span className="text-muted-foreground shrink-0 text-xs tabular-nums" data-ask-aside="">{r.aside}</span>}
            </label>
          </li>
        ))}
      </ul>
      <More n={b.more} w={w} />
    </fieldset>
  )
}

/** Many things × their fields (1.13.0): a row, its own tick (all its fields) and each change as it was → as it would be, ticked one by
 *  one; a row with a choice (merge, overwrite, keep…), its options as radios */
function Changes({ b, value, set, w, disabled }: { b: ViewChanges; value: ViewChangesValue; set: (v: ViewChangesValue) => void; w: Words; disabled?: boolean }) {
  const label = useMemo(() => new Map(b.fields.map((f) => [f.key, f.label])), [b])
  const cells = b.rows.filter((r) => r.cells)
  const n = cells.reduce((t, r) => t + Object.keys(r.cells!).length, 0)
  const k = cells.reduce((t, r) => t + ((value[r.id] as string[] | undefined)?.length ?? 0), 0)
  const allOn = k === n, someOn = k > 0
  const head = useId()
  const put = (id: string, v: string[] | string | null) => set({ ...value, [id]: v })
  const toggleAll = () => set({ ...value, ...Object.fromEntries(cells.map((r) => [r.id, allOn ? [] : Object.keys(r.cells!)])) })
  return (
    <fieldset className="min-w-0" data-ask-view-changes={b.id} aria-labelledby={head}>
      <div className="mb-1 flex items-center gap-2 text-xs">
        <span id={head} className="font-medium">{b.label ?? w.changes}</span>
        {n > 0 && <span className="text-muted-foreground" data-ask-kept="">{fill(w.kept, { k, n })}</span>}
        {n > 1 && (
          <label className="ml-auto inline-flex items-center gap-1.5">
            <input type="checkbox" className={box} checked={allOn} disabled={disabled} data-ask-all=""
              ref={(el) => { if (el) el.indeterminate = someOn && !allOn }} onChange={toggleAll} />{w.all}
          </label>
        )}
      </div>
      <ul className="max-h-[40vh] overflow-y-auto rounded-md border" data-ask-rows="">
        {b.rows.map((r) => {
          const rowHead = `${head}-${r.id}`
          if (r.choice) {
            const now = value[r.id] as string | null | undefined
            return (
              <li key={r.id} className="border-t px-2 py-1.5 first:border-t-0" style={LAZY} data-ask-row={r.id}>
                <div className="flex items-start gap-2">
                  <span id={rowHead} className="min-w-0 flex-1 break-words">{r.text}</span>
                  {r.aside && <span className="text-muted-foreground shrink-0 text-xs tabular-nums" data-ask-aside="">{r.aside}</span>}
                </div>
                <div role="radiogroup" aria-labelledby={rowHead} className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs" data-ask-row-choice="">
                  {r.choice.options.map((o) => (
                    <label key={o.id} className="inline-flex cursor-pointer items-center gap-1.5">
                      <input type="radio" className={box} name={rowHead} checked={now === o.id} disabled={disabled} onChange={() => put(r.id, o.id)} />{o.text}
                    </label>
                  ))}
                </div>
              </li>
            )
          }
          const keys = Object.keys(r.cells!), on = new Set((value[r.id] as string[] | undefined) ?? [])
          const rowAll = keys.every((x) => on.has(x)), rowSome = keys.some((x) => on.has(x))
          return (
            <li key={r.id} className="border-t first:border-t-0" style={LAZY} data-ask-row={r.id}>
              <label className="hover:bg-accent/60 flex cursor-pointer items-start gap-2 px-2 pt-1.5 pb-0.5">
                <input type="checkbox" className={`${box} mt-0.5`} checked={rowAll} disabled={disabled} data-ask-row-all=""
                  ref={(el) => { if (el) el.indeterminate = rowSome && !rowAll }} onChange={() => put(r.id, rowAll ? [] : keys)} />
                <span className={`min-w-0 flex-1 font-medium break-words ${rowSome ? '' : 'text-muted-foreground'}`}>{r.text}</span>
                {r.aside && <span className="text-muted-foreground shrink-0 text-xs tabular-nums" data-ask-aside="">{r.aside}</span>}
              </label>
              <ul className="pb-1">
                {keys.map((key) => {
                  const c = r.cells![key]!, ticked = on.has(key)
                  return (
                    <li key={key}>
                      <label className="hover:bg-accent/60 flex cursor-pointer items-start gap-2 py-0.5 pr-2 pl-8 text-xs" data-ask-cell={key}>
                        <input type="checkbox" className={`${box} mt-px size-3.5`} checked={ticked} disabled={disabled}
                          onChange={() => put(r.id, keys.filter((x) => (x === key ? !ticked : on.has(x))))} />
                        <span className="text-muted-foreground w-24 shrink-0 truncate" title={label.get(key)}>{label.get(key) ?? key}</span>
                        <span className={`min-w-0 flex-1 break-words ${ticked ? '' : 'text-muted-foreground line-through'}`}>
                          <span className="text-muted-foreground">{c.was || w.empty}</span>
                          <span className="px-1">→</span>
                          <span>{c.now || w.empty}</span>
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </li>
          )
        })}
      </ul>
      <More n={b.more} w={w} />
    </fieldset>
  )
}

function Tree({ b, value, set, w, disabled }: { b: ViewTree; value: string[]; set: (v: string[]) => void; w: Words; disabled?: boolean }) {
  const all = useMemo(() => [...eachNode(b.nodes)], [b])
  const parents = useMemo(() => new Map(all.map(([n, p]) => [n.id, p])), [all])
  const big = all.length > BIG_TREE
  const [open, setOpen] = useState<Set<string>>(() => new Set(all.filter(([n]) => n.children?.length && (n.open ?? !big)).map(([n]) => n.id)))
  const [focus, setFocus] = useState(() => b.nodes[0]?.id ?? '')
  const on = useMemo(() => new Set(value), [value])
  const ref = useRef<HTMLUListElement>(null)
  const head = useId()

  const visible: [ViewNode, number][] = []
  const walk = (ns: ViewNode[], d: number) => { for (const n of ns) { visible.push([n, d]); if (n.children && open.has(n.id)) walk(n.children, d + 1) } }
  walk(b.nodes, 1)

  const under = (n: ViewNode): string[] => [...eachNode(n.children ?? [])].map(([x]) => x.id)
  const toggle = (n: ViewNode) => {
    const next = new Set(on)
    if (next.has(n.id)) { next.delete(n.id); for (const x of under(n)) next.delete(x) }
    else {
      next.add(n.id); for (const x of under(n)) next.add(x)
      for (let p = parents.get(n.id); p; p = parents.get(p.id)) next.add(p.id)  // (ticked: what it's under too)
    }
    set(all.map(([x]) => x.id).filter((id) => next.has(id)))
  }
  const flip = (id: string) => setOpen((o) => { const s = new Set(o); if (s.has(id)) s.delete(id); else s.add(id); return s })
  const go = (id: string) => { setFocus(id); requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`)?.focus()) }
  const keys = (e: KeyEvent, n: ViewNode, i: number) => {
    const kids = !!n.children?.length
    if (e.key === 'ArrowDown') { if (i + 1 < visible.length) go(visible[i + 1]![0].id) }
    else if (e.key === 'ArrowUp') { if (i > 0) go(visible[i - 1]![0].id) }
    else if (e.key === 'ArrowRight') { if (kids && !open.has(n.id)) flip(n.id); else if (kids) go(n.children![0]!.id) }
    else if (e.key === 'ArrowLeft') { if (kids && open.has(n.id)) flip(n.id); else { const p = parents.get(n.id); if (p) go(p.id) } }
    else if (e.key === 'Home') go(visible[0]![0].id)
    else if (e.key === 'End') go(visible[visible.length - 1]![0].id)
    else if (e.key === ' ' && b.checks && !disabled) toggle(n)
    else if (e.key === 'Enter' && kids) flip(n.id)
    else return
    e.preventDefault()
  }
  const mark = (n: ViewNode) => n.change === 'added' ? <span className="text-[var(--ask-ink)] shrink-0 text-xs font-medium whitespace-nowrap">+ {w.added}</span>
    : n.change === 'removed' ? <span className="text-destructive shrink-0 text-xs font-medium whitespace-nowrap">− {w.removed}</span>
    : n.change === 'renamed' ? <span className="text-muted-foreground max-w-[45%] shrink-0 truncate text-xs whitespace-nowrap" title={`${w.renamed} ${n.from}`}>{w.renamed} <span className="line-through">{n.from}</span> →</span>
    : n.change === 'moved' ? <span className="text-muted-foreground max-w-[45%] shrink-0 truncate text-xs whitespace-nowrap" title={`${w.moved} ${n.from}`}>{w.moved} {n.from}</span> : null

  return (
    <div data-ask-view-tree={b.id ?? ''}>
      {b.label && <p id={head} className="mb-1 text-xs font-medium">{b.label}{b.checks && b.id && <span className="text-muted-foreground ml-2 font-normal" data-ask-kept="">{fill(w.kept, { k: value.length, n: all.length })}</span>}</p>}
      <ul ref={ref} role="tree" aria-labelledby={b.label ? head : undefined} aria-multiselectable={b.checks || undefined} className="max-h-[40vh] overflow-y-auto rounded-md border py-1">
        {visible.map(([n, d], i) => {
          const kids = !!n.children?.length
          return (
            <li key={n.id} role="treeitem" aria-level={d} aria-expanded={kids ? open.has(n.id) : undefined} aria-checked={b.checks ? on.has(n.id) : undefined}
              tabIndex={n.id === focus ? 0 : -1} data-node={n.id} data-change={n.change ?? ''} onFocus={() => setFocus(n.id)} onKeyDown={(e) => keys(e, n, i)}
              style={{ ...LAZY, paddingInlineStart: `${(d - 1) * 16 + 4}px` }}
              className="focus-visible:bg-accent flex items-center gap-1.5 py-0.5 pe-2 outline-none">
              <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => kids && flip(n.id)} className={`grid size-5 shrink-0 place-items-center rounded ${kids ? 'hover:bg-accent' : 'invisible'} [&_svg]:size-3.5`}>
                <ChevronRight className={`transition-transform ${open.has(n.id) ? 'rotate-90' : ''}`} />
              </button>
              {b.checks && <input type="checkbox" tabIndex={-1} aria-hidden="true" className={box} checked={on.has(n.id)} disabled={disabled} onChange={() => toggle(n)} />}
              <span className={`min-w-0 truncate ${n.change === 'removed' ? 'line-through' : ''} ${b.checks && !on.has(n.id) ? 'text-muted-foreground' : ''}`}>{n.name}</span>
              {mark(n)}
            </li>
          )
        })}
      </ul>
      <More n={b.more} w={w} />
    </div>
  )
}

function Choice({ b, value, set, w, disabled }: { b: ViewChoice; value: ViewAnswer[string]; set: (v: ViewAnswer[string]) => void; w: Words; disabled?: boolean }) {
  const name = useId()
  const picked = new Set(Array.isArray(value) ? value : value == null ? [] : [String(value)])
  return (
    <fieldset className="min-w-0" data-ask-view-choice={b.id}>
      <legend className="mb-1 text-xs font-medium">{b.label}{b.required && <span className="text-muted-foreground ml-1 font-normal">({w.needed})</span>}</legend>
      <div className="flex flex-col gap-1">
        {b.options.map((o) => (
          <label key={o.id} className="hover:bg-accent/60 flex cursor-pointer items-start gap-2 rounded-md px-2 py-1" data-ask-option={o.id}>
            <input type={b.many ? 'checkbox' : 'radio'} name={name} className={`${box} mt-0.5`} checked={picked.has(o.id)} disabled={disabled}
              onChange={() => set(b.many ? b.options.map((x) => x.id).filter((id) => (id === o.id ? !picked.has(id) : picked.has(id))) : o.id)} />
            {o.picture && /^data:image\/(png|jpeg|webp);base64,/.test(o.picture) && (
              <img src={o.picture} alt="" className="h-10 max-w-32 shrink-0 rounded border bg-white object-contain" data-ask-option-picture="" />
            )}
            <span className="min-w-0"><span className="block break-words">{o.text}</span>{o.detail && <span className="text-muted-foreground block text-xs">{o.detail}</span>}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function Field({ b, value, set, w, disabled }: { b: ViewField; value: ViewAnswer[string]; set: (v: ViewAnswer[string]) => void; w: Words; disabled?: boolean }) {
  const id = useId()
  const cls = 'border-input w-full rounded-md border bg-[var(--background)] px-2 py-1 outline-none focus-visible:border-[var(--ask-ink)] focus-visible:ring-2 focus-visible:ring-[var(--ask-ink)]/30 disabled:opacity-60'
  const most = b.most ?? 2000
  const str = value == null ? '' : String(value)
  let input: ReactNode
  if (b.kind === 'long') input = <textarea id={id} rows={3} className={`${cls} resize-y`} value={str} maxLength={most} placeholder={b.placeholder} required={b.required} disabled={disabled} onChange={(e) => set(e.target.value || null)} />
  else if (b.kind === 'pick') input = (
    <select id={id} className={cls} value={str} required={b.required} disabled={disabled} onChange={(e) => set(e.target.value || null)}>
      <option value="">{b.placeholder || w.none}</option>
      {(b.options ?? []).map((o) => <option key={o.id} value={o.id}>{o.text}</option>)}
    </select>)
  else if (b.kind === 'number') input = <input id={id} type="number" inputMode="decimal" className={cls} value={str} min={b.min} max={b.max} step={b.step ?? 'any'} placeholder={b.placeholder} required={b.required} disabled={disabled}
    onChange={(e) => set(e.target.value === '' ? null : Number(e.target.value))} />
  else if (b.kind === 'date') input = <input id={id} type="date" className={cls} value={str} required={b.required} disabled={disabled} onChange={(e) => set(e.target.value || null)} />
  else if (b.kind === 'secret') input = <input id={id} type="password" autoComplete="new-password" spellCheck={false} className={cls} value={str} maxLength={most} required={b.required} disabled={disabled} onChange={(e) => set(e.target.value.replace(/\n/g, '') || null)} data-ask-secret="" />
  else input = <input id={id} type="text" className={cls} value={str} maxLength={most} placeholder={b.placeholder} required={b.required} disabled={disabled} onChange={(e) => set(e.target.value.replace(/\n/g, ' ') || null)} />
  return (
    <div className="min-w-0" data-ask-view-field={b.id}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium">{b.label}{b.required && <span className="text-muted-foreground ml-1 font-normal">({w.needed})</span>}</label>
      {input}
    </div>
  )
}

export default AskView
