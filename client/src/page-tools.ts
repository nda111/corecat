// Tools this page answers (1.13.0; the server's on_pages.py): what only the app's page can do (pdfcat's WASM, fonts and OCR; tabcat
// opening tabs), given to askcat as tools all the same. The plugin says them (app.page_tool(...)); the page runs them:
//
//   servePageTools('pdfcat', {
//     tools: {
//       compress: {
//         card: async (args, lang) => ({ text: lang === 'ko' ? '…' : 'Make paper.pdf smaller (12 MB → about 4 MB)', marks: [] }),   (optional)
//         run: async (args, { lang, answer }) => ({ text: 'Made it 3.9 MB.', undo: { label: { en: 'Compress', ko: '압축' }, changes: [...] } }),
//       },
//     },
//     undo: async (changes, direction) => ({ done: changes.length, skipped: [] }),   (for its plugin's @app.undo handing steps here)
//   })
//
// The server asks the account's newest open page of the app, through the hub's bus, and waits for its answer (`seconds`); a page that
// throws answers with its error ({code, message}: a PageToolError, else 'failed' and its message). Only one call at a time per tool's
// page is not promised: a tool runs as often as asked. Gives back how to stop answering.
import { hub as theHub } from './app'

export type PageToolAnswer = { text?: string; data?: Record<string, unknown> | unknown[]; undo?: { label?: string | Partial<Record<'en' | 'ko', string>>; changes: unknown[] } }
export type PageToolCard = { text: string; view?: unknown; marks?: string[] }
export type PageTool = {
  card?: (args: Record<string, unknown>, lang: 'en' | 'ko') => PageToolCard | Promise<PageToolCard>
  /** how.working() (1.13.0): say it's still at it, a long one (OCR); the server waits up to the tool's limit (600 s at most) while it
   *  hears this at least every 30 s. servePageTools says so by itself every 15 s while run's promise is unsettled */
  run: (args: Record<string, unknown>, how: { lang: 'en' | 'ko'; answer: Record<string, unknown> | null; working: () => void }) => PageToolAnswer | Promise<PageToolAnswer>
}
export type PageTools = {
  tools: Record<string, PageTool>
  /** a step's changes undone or redone here (for the app's plugin's @app.undo, as it hands them to a page) */
  undo?: (changes: unknown[], direction: 'undo' | 'redo') => { done: number; skipped?: { id: string; why: string }[] } | Promise<{ done: number; skipped?: { id: string; why: string }[] }>
  /** the app's own words (core.on_page(user, app, '<what>', body)): their answers */
  other?: Record<string, (body: Record<string, unknown>) => unknown>
}

/** A page tool that didn't do it, with a code the model is told (one of the server's tool codes: 'not-found', 'bad-args', …) */
export class PageToolError extends Error {
  constructor(public code: string, message: string) { super(message) }
}

type Hub = { on(kind: 'server', fn: (kind: string, data: unknown) => void): () => void; api(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> }

export function servePageTools(app: string, tools: PageTools, options: { hub?: Hub } = {}): () => void {
  const hub: Hub = options.hub ?? (theHub as unknown as Hub)
  return hub.on('server', (kind, data) => {
    if (kind !== 'page' || !data || typeof data !== 'object') return
    void answer(hub, app, tools, data as Record<string, unknown>)
  })
}

async function answer(hub: Hub, app: string, t: PageTools, d: Record<string, unknown>) {
  const id = typeof d.id === 'string' ? d.id : ''
  if (!id) return
  const lang = d.lang === 'ko' ? 'ko' : 'en'
  const args = (d.args && typeof d.args === 'object' ? d.args : {}) as Record<string, unknown>
  let body: unknown
  try {
    const tool = typeof d.tool === 'string' ? t.tools[d.tool] : undefined
    let result: unknown
    if (d.what === 'card') result = tool?.card ? await tool.card(args, lang) : {}
    else if (d.what === 'run') {
      if (!tool) throw new PageToolError('no-tool', `This page has no tool ${String(d.tool)}.`)
      const working = () => { void hub.api('POST', `/api/${app}/_pages/${encodeURIComponent(id)}/working`).catch(() => {}) }
      const beat = setInterval(working, 15_000)
      try {
        result = await tool.run(args, { lang, answer: (d.answer && typeof d.answer === 'object' ? d.answer : null) as Record<string, unknown> | null, working })
      } finally {
        clearInterval(beat)
      }
    } else if (d.what === 'undo') {
      if (!t.undo) throw new PageToolError('no-tool', 'This page undoes nothing.')
      result = await t.undo(Array.isArray(d.changes) ? d.changes : [], d.direction === 'redo' ? 'redo' : 'undo')
    } else {
      const fn = typeof d.what === 'string' ? t.other?.[d.what] : undefined
      if (!fn) throw new PageToolError('no-tool', `This page doesn't answer ${String(d.what)}.`)
      result = await fn(d)
    }
    body = { result: result ?? {} }
  } catch (e) {
    body = { error: { code: e instanceof PageToolError ? e.code : 'failed', message: e instanceof Error ? e.message : String(e) } }
  }
  try { await hub.api('POST', `/api/${app}/_pages/${encodeURIComponent(id)}`, body) } catch { /* (the server will say it timed out) */ }
}
