// Views (1.12.0): the small declarative forms a tool's approval card or a model's question shows (the server's views.py says them
// in full). JSON only; drawn only by @corecat/ui/ask's AskView. The answer: { [block id]: value }, checked again on the server against
// the view askcat kept (never one from the page).

export type ViewText = { type: 'text'; text: string }
export type ViewTable = {
  type: 'table'; label?: string
  columns: { key: string; label: string; align?: 'start' | 'end' }[]
  rows: Record<string, string | number | boolean | null>[]
  more?: number
}
export type ViewCheckRow = { id: string; text: string; detail?: string; aside?: string; on?: boolean; locked?: boolean }
export type ViewChecks = { type: 'checks'; id: string; label?: string; rows: ViewCheckRow[]; more?: number }
export type ViewNode = {
  id: string; name: string
  change?: 'added' | 'moved' | 'renamed' | 'removed'
  from?: string; open?: boolean; on?: boolean
  children?: ViewNode[]
}
export type ViewTree = { type: 'tree'; id?: string; label?: string; checks?: boolean; nodes: ViewNode[]; more?: number }
/** picture (1.13.0): a small data: URL of the option, shown as it (pdfcat's kept signatures) */
export type ViewOption = { id: string; text: string; detail?: string; picture?: string }
export type ViewChoice = { type: 'choice'; id: string; label: string; options: ViewOption[]; many?: boolean; value?: string | string[]; required?: boolean }
export type ViewField = {
  type: 'field'; id: string; label: string
  /** secret (1.13.0): a password typed on the card, masked, given only to the tool */
  kind: 'text' | 'long' | 'number' | 'date' | 'pick' | 'secret'
  value?: string | number | null; placeholder?: string; required?: boolean; most?: number
  min?: number; max?: number; step?: number
  options?: { id: string; text: string }[]
}
/** Many things × their fields (1.13.0): each change as it was and as it would be, ticked one by one; or a row's own choice */
export type ViewChangeCell = { was: string; now: string }
export type ViewChangeRow =
  | { id: string; text: string; aside?: string; cells: Record<string, ViewChangeCell>; on?: false | string[]; choice?: undefined }
  | { id: string; text: string; aside?: string; choice: { options: { id: string; text: string }[]; value?: string }; cells?: undefined }
export type ViewChanges = { type: 'changes'; id: string; label?: string; fields: { key: string; label: string }[]; rows: ViewChangeRow[]; more?: number }
export type ViewBlock = ViewText | ViewTable | ViewChecks | ViewTree | ViewChoice | ViewField | ViewChanges
export type View = { v: 1; summary?: string; blocks: ViewBlock[] }

/** A changes block's answer: {row id: [field keys still ticked] | option id | null} */
export type ViewChangesValue = Record<string, string[] | string | null>
export type ViewValue = string | number | string[] | null | ViewChangesValue
export type ViewAnswer = Record<string, ViewValue>

const BLOCKS = new Set(['text', 'table', 'checks', 'tree', 'choice', 'field', 'changes'])

/** Whether this page can draw the view (its version and every block's type known): if not, the card's text is shown */
export function canDraw(view: unknown): view is View {
  const v = view as View | null
  return !!v && typeof v === 'object' && v.v === 1 && Array.isArray(v.blocks) && v.blocks.length > 0
    && v.blocks.every((b) => !!b && typeof b === 'object' && BLOCKS.has((b as { type: string }).type))
}

export function* eachNode(nodes: ViewNode[], parent: ViewNode | null = null): Generator<[ViewNode, ViewNode | null]> {
  for (const n of nodes) {
    yield [n, parent]
    if (n.children) yield* eachNode(n.children, n)
  }
}

/** The answer as the view stands, untouched: every row and node ticked unless it says on: false; the choices' and fields' values */
export function viewDefaults(view: View): ViewAnswer {
  const out: ViewAnswer = {}
  for (const b of view.blocks) {
    if (b.type === 'checks') out[b.id] = b.rows.filter((r) => r.on !== false).map((r) => r.id)
    else if (b.type === 'tree' && b.checks && b.id) {
      const off = new Set<string>()
      for (const [n, p] of eachNode(b.nodes)) if (n.on === false || (p && off.has(p.id))) off.add(n.id)
      out[b.id] = [...eachNode(b.nodes)].map(([n]) => n.id).filter((id) => !off.has(id))
    } else if (b.type === 'choice') out[b.id] = b.value ?? (b.many ? [] : null)
    else if (b.type === 'field') out[b.id] = b.value ?? null
    else if (b.type === 'changes') out[b.id] = Object.fromEntries(b.rows.map((r) => [r.id, rowDefault(r)]))
  }
  return out
}

/** A changes row as it stands: its choice's value; else its cells ticked (all, unless it says on: false or which) */
export function rowDefault(r: ViewChangeRow): string[] | string | null {
  if (r.choice) return r.choice.value ?? null
  const keys = Object.keys(r.cells)
  return r.on === false ? [] : Array.isArray(r.on) ? keys.filter((k) => (r.on as string[]).includes(k)) : keys
}

/** 'no' when the view has rows to tick and every such list was left empty (approving nothing); else 'once' */
export function answerSays(view: View, answer: ViewAnswer): 'once' | 'no' {
  const lists = view.blocks.filter((b) => b.type === 'checks' || (b.type === 'tree' && b.checks && b.id)).map((b) => (b as { id: string }).id)
  // (a changes block: nothing ticked in it, and no row to choose for, is approving none of it)
  for (const b of view.blocks) if (b.type === 'changes') { if (b.rows.some((r) => r.choice)) return 'once'; lists.push(b.id) }
  const empty = (x: ViewValue | undefined) => x == null || (Array.isArray(x) ? x.length === 0 : typeof x === 'object' && Object.values(x).every((y) => !y?.length))
  return lists.length > 0 && lists.every((id) => empty(answer[id])) ? 'no' : 'once'
}

/** The blocks still needing a value (required, left empty) */
export function viewMissing(view: View, answer: ViewAnswer): string[] {
  return view.blocks.filter((b) => (b.type === 'choice' || b.type === 'field') && b.required)
    .map((b) => (b as { id: string }).id)
    .filter((id) => { const x = answer[id]; return x == null || x === '' || (Array.isArray(x) && x.length === 0) })
}
