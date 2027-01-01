// @corecat/ui/markdown (1.11.0): an answer's Markdown, as askcat draws it: GitHub's (tables, lists, code, struck words), maths (KaTeX:
// $…$ and $$…$$, \( \) and \[ \] too), and emphasis as Korean is written (remark-cjk-friendly). Nothing in it runs or loads: no raw HTML,
// no pictures (one from elsewhere would be fetched from wherever the text says: its words are shown instead), links only http(s) and
// mailto, each opened apart (rel="noopener noreferrer"). KaTeX's fonts come with the page, never from a CDN.
//
//   const { Markdown } = await import('@corecat/ui/markdown')     // a subpath of its own: AskBox loads it as an answer first shows,
//   <Markdown text={answer} writing={!done} lang="ko" />            // so an app without one carries none of it
//
// While it's written (`writing`), what's come is let out at a steady pace (a model's bursts smoothed out), half a formula held back.
//
// refs (1.12.0): words the page makes into buttons of its own (pdfcat's "p. 7", "3쪽"): `find(text)` is called on each run of plain
// text (never in code, maths or a link), as it is drawn, so while it's written too; `pick(key)` when one is pressed.
//   <Markdown text={answer} refs={{ find: (t) => [{ start, end, key: 'page:7' }], pick: (key) => go(key) }} />
import 'katex/dist/katex.min.css'
import { Check, Copy } from 'lucide-react'
import { isValidElement, memo, useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import katex from 'katex'
import remarkCjk from 'remark-cjk-friendly/parseOnly'
import remarkCjkDeleted from 'remark-cjk-friendly-gfm-strikethrough/parseOnly'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { stillNow } from '../motion'

export type Lang = 'en' | 'ko'
export type MarkdownRefs = { find: (text: string) => { start: number; end: number; key: string }[]; pick: (key: string) => void }
const WORDS = { en: { copyCode: 'Copy code', copied: 'Copied' }, ko: { copyCode: '코드 복사', copied: '복사했어요' } }

const textOf = (n: ReactNode): string => (typeof n === 'string' ? n : Array.isArray(n) ? n.map(textOf).join('') : isValidElement<{ children?: ReactNode }>(n) ? textOf(n.props.children) : '')

/** A link's address, if it may be one: http(s) or mailto; anything else ('javascript:', 'data:', a path of this page's) is none */
export function safeHref(href: string | null | undefined): string | null {
  const h = (href ?? '').trim()
  return /^(https?:\/\/|mailto:)/i.test(h) ? h : null
}

/** A block of code, with Copy at its top right (one line: in its middle) */
function Code({ children, lang }: { children?: ReactNode; lang: Lang }) {
  const text = textOf(children).replace(/\n$/, ''), one = !text.includes('\n'), [copied, setCopied] = useState(false), w = WORDS[lang] ?? WORDS.en
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(timer) }, [copied])
  return (
    <div className="group/code relative" data-code="">
      <pre className="bg-muted overflow-x-auto rounded-md p-3 pr-12 font-mono text-[0.87em] leading-relaxed">{children}</pre>
      <button type="button" data-copy-code="" aria-label={copied ? w.copied : w.copyCode} title={w.copyCode} onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true))}
        className={`bg-card/80 text-muted-foreground hover:text-foreground absolute right-2 grid size-7 place-items-center rounded-md border opacity-60 transition-[opacity,color] duration-200 group-hover/code:opacity-100 focus-visible:opacity-100 [&_svg]:size-3.5 ${one ? 'top-1/2 -translate-y-1/2' : 'top-2'}`}>
        {copied ? <Check /> : <Copy />}
      </button>
    </div>
  )
}

/** A formula, drawn by KaTeX (its own escaping; `trust: false`: no \href, \url, \includegraphics, \html…). KaTeX called here, not
 *  through rehype-katex: that asks for KaTeX 0.16, which has GHSA-238p-pmpm-9mq7, and the KaTeX that draws must be the one whose CSS
 *  the page has (0.18 renamed its classes) */
const Formula = memo(function Formula({ tex, block }: { tex: string; block: boolean }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: block, throwOnError: false, errorColor: 'inherit', strict: false, trust: false, output: 'htmlAndMathml' }), [tex, block])
  return block ? <div className="my-1.5 overflow-x-auto" data-math="block" data-tex={tex} dangerouslySetInnerHTML={{ __html: html }} /> : <span data-math="inline" data-tex={tex} dangerouslySetInnerHTML={{ __html: html }} />
})

/** Copied, a formula is its TeX, $…$ or $$…$$ (1.13.0): KaTeX draws it twice, once to see and once (MathML) for screen readers, and
 *  the browser's own copy took both ("𝐵 𝐴 BA"). The rest of what's chosen copies as the browser lays it out (its lines kept) */
function copyTex(e: ClipboardEvent<HTMLDivElement>) {
  const chosen = getSelection()
  if (!chosen || chosen.isCollapsed || !chosen.rangeCount || !e.currentTarget.querySelector('[data-tex]')) return
  const range = chosen.getRangeAt(0), at = range.commonAncestorContainer
  const as = (m: Element) => { const t = (m as HTMLElement).dataset.tex ?? ''; return (m as HTMLElement).dataset.math === 'block' ? `$$${t}$$` : `$${t}$` }
  const one = (at instanceof Element ? at : at.parentElement)?.closest('[data-tex]')
  let text: string
  if (one) text = as(one)
  else {
    const part = range.cloneContents()
    if (!part.querySelector('[data-tex], .katex')) return
    part.querySelectorAll('[data-tex]').forEach((m) => m.replaceWith(as(m)))
    part.querySelectorAll('.katex-mathml').forEach((m) => m.remove())  // (a formula chosen only in part: what's seen of it, once)
    // (laid out off the page for its lines, then taken away)
    const box = document.createElement('div')
    box.style.cssText = 'position:fixed;left:-99999px;top:0;width:800px;white-space:normal'
    box.append(part)
    document.body.append(box)
    text = box.innerText
    box.remove()
  }
  e.clipboardData.setData('text/plain', text)
  e.preventDefault()
}
const isMath = (className: unknown, kind: 'math-inline' | 'math-display') => String(className ?? '').split(/[\s,]+/).includes(kind)

const drawn = (lang: Lang): Components => ({
  a: ({ href, children }) => { const h = safeHref(href); return h ? <a href={h} target="_blank" rel="noopener noreferrer" className="text-primary fades-underline rounded-xs outline-none focus-visible:ring-2 focus-visible:ring-current/40">{children}</a> : <span>{children}</span> },
  img: ({ alt }) => (alt ? <span className="text-muted-foreground">{alt}</span> : null),
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  code: ({ className, children }) => (isMath(className, 'math-inline') ? <Formula tex={textOf(children)} block={false} />
    : className ? <code className={className}>{children}</code> : <code className="bg-muted rounded px-1 py-0.5 font-mono text-[0.9em]">{children}</code>),
  pre: ({ children, node }) => {
    const c = node?.children[0] as { properties?: { className?: unknown } } | undefined
    if (isMath(c?.properties?.className, 'math-display')) return <Formula tex={textOf(children)} block />
    return <Code lang={lang}>{children}</Code>
  },
  p: ({ children }) => <p className="my-1.5">{children}</p>,
  ul: ({ children }) => <ul className="my-1.5 list-disc pl-6 [&_ul]:list-[circle]">{children}</ul>,
  ol: ({ children }) => <ol className="my-1.5 list-decimal pl-6">{children}</ol>,
  h1: ({ children }) => <h1 className="mt-2 text-[1.5em] leading-tight font-bold tracking-tight">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-2 border-b pb-1 text-[1.3em] leading-snug font-semibold">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-1 text-[1.15em] font-semibold">{children}</h3>,
  h4: ({ children }) => <h4 className="font-semibold">{children}</h4>,
  h5: ({ children }) => <h5 className="text-muted-foreground font-semibold">{children}</h5>,
  h6: ({ children }) => <h6 className="text-muted-foreground text-[0.9em] font-semibold">{children}</h6>,
  li: ({ children }) => <li className="my-0.5 marker:text-muted-foreground">{children}</li>,
  hr: () => <hr className="border-border my-2" />,
  blockquote: ({ children }) => <blockquote className="text-muted-foreground border-current/30 bg-muted/40 my-1.5 rounded-r-md border-l-[3px] py-1 pr-2 pl-3 [&>p]:my-1">{children}</blockquote>,
  table: ({ children }) => <div className="my-1.5 overflow-x-auto rounded-md border"><table className="w-full border-collapse text-[0.93em] [&_td]:border-t [&_td]:px-3 [&_td]:py-1.5 [&_th]:bg-muted/60 [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold [&_tr:nth-child(even)_td]:bg-muted/25">{children}</table></div>,
})

/** Maths as remark-math reads it, outside code: \( \) as $…$; \[ \], and $$…$$ alone on its line, as a block of its own, kept in the
 *  list or the quote it's in. In a table's row, where a block can't be, within the line (as askcat's) */
export function maths(text: string): string {
  const block = (all: string, inner: string, at: number, whole: string) => {
    const line = whole.slice(whole.lastIndexOf('\n', at - 1) + 1, at), after = whole.slice(at + all.length).split('\n', 1)[0]!
    if (line.trimStart().startsWith('|')) return `$${inner.trim()}$`
    if (all.startsWith('$$') && (after.trim() || !/^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?$/.test(line))) return all
    const pre = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?/.exec(line)![0].replace(/[^\s>]/g, ' ')
    return `${line.trim() && line.trim() !== '>' ? `\n${pre}` : ''}$$\n${inner.trim().split('\n').map((l) => pre + l.replace(/^[\s>]+/, '')).join('\n')}\n${pre}$$${after.trim() ? `\n${pre}` : ''}`
  }
  return text.split(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]+`)/).map((part, i) => (i % 2 ? part
    : part.replace(/\\\[([\s\S]+?)\\\]/g, block).replace(/(?<![\\$])\$\$([^$]+?)\$\$(?!\$)/g, (all, inner: string, at: number, whole: string) => (inner.startsWith('\n') ? all : block(all, inner, at, whole)))
      .replace(/\\\(([\s\S]+?)\\\)/g, (_, inner: string) => `$${inner.trim()}$`))).join('')
}

/** What's being written, up to a formula it's in the middle of (half a formula isn't one) */
function whole(text: string): string {
  const open = [text.lastIndexOf('\\['), text.lastIndexOf('\\(')].map((at, i) => (at >= 0 && text.indexOf(i ? '\\)' : '\\]', at) < 0 ? at : -1)).filter((at) => at >= 0)
  if ((text.match(/\$\$/g)?.length ?? 0) % 2) open.push(text.lastIndexOf('$$'))
  return open.length && (text.match(/```/g)?.length ?? 0) % 2 === 0 ? text.slice(0, Math.min(...open)) : text
}

const reads = [remarkGfm, remarkCjk, remarkCjkDeleted, [remarkMath, { singleDollarTextMath: true }]] as const

type HNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HNode[] }
const NOT_IN = new Set(['code', 'pre', 'a', 'button'])

/** The refs' spans made elements of their own (corecat-ref), in plain text only: a hast step after Markdown is read */
const withRefs = (find: MarkdownRefs['find']) => () => (tree: HNode) => {
  const walk = (n: HNode) => {
    if (!n.children || (n.type === 'element' && NOT_IN.has(n.tagName ?? ''))) return
    const out: HNode[] = []
    for (const c of n.children) {
      if (c.type !== 'text' || !c.value) { walk(c); out.push(c); continue }
      let spans: { start: number; end: number; key: string }[] = []
      try { spans = find(c.value).filter((x) => Number.isInteger(x.start) && Number.isInteger(x.end) && 0 <= x.start && x.start < x.end && x.end <= c.value!.length && typeof x.key === 'string').sort((a, b) => a.start - b.start) } catch { spans = [] }
      let at = 0
      for (const x of spans) {
        if (x.start < at) continue
        if (x.start > at) out.push({ type: 'text', value: c.value.slice(at, x.start) })
        out.push({ type: 'element', tagName: 'corecat-ref', properties: { dataRef: x.key }, children: [{ type: 'text', value: c.value.slice(x.start, x.end) }] })
        at = x.end
      }
      if (at < c.value.length) out.push(at ? { type: 'text', value: c.value.slice(at) } : c)
    }
    n.children = out
  }
  walk(tree)
}

const Drawn = memo(function Drawn({ text, lang, refs }: { text: string; lang: Lang; refs?: MarkdownRefs }) {
  const components = useMemo(() => {
    const c = drawn(lang)
    if (!refs) return c
    return { ...c, 'corecat-ref': ({ children, ...p }: { children?: ReactNode; 'data-ref'?: string }) => (
      <button type="button" data-ref={p['data-ref']} onClick={() => p['data-ref'] && refs.pick(p['data-ref'])}
        className="text-primary hover:bg-primary/10 inline rounded-xs px-0.5 underline decoration-dotted underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-current/40">{children}</button>) } as Components
  }, [lang, refs])
  const after = useMemo(() => (refs ? [withRefs(refs.find)] : []), [refs])
  // (skipHtml: raw HTML is dropped, not shown)
  return <ReactMarkdown remarkPlugins={reads as never} rehypePlugins={after as never} components={components} urlTransform={(u) => defaultUrlTransform(u)} skipHtml>{maths(text)}</ReactMarkdown>
})

/** What's been written so far, let out at a steady pace (faster the further behind): the whole at once once it's done */
function useSteady(text: string, writing: boolean) {
  const [shown, setShown] = useState(writing ? 0 : text.length), target = useRef(text.length)
  target.current = text.length
  useEffect(() => {
    if (!writing || stillNow()) { setShown(text.length); return }
    let frame = 0, last = performance.now()
    const step = (now: number) => {
      frame = requestAnimationFrame(step)
      const dt = Math.min(250, now - last); last = now
      setShown((n) => { const behind = target.current - n; return behind <= 0 ? n : Math.min(target.current, n + Math.max(1, Math.ceil(behind * dt / 400))) })
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [writing])
  return writing && !stillNow() ? Math.min(shown, text.length) : text.length
}

export function Markdown({ text, writing = false, lang = 'en', className, refs }: { text: string; /** still being written */ writing?: boolean; lang?: Lang; className?: string; /** words made buttons (keep it the same object between drawings) */ refs?: MarkdownRefs }) {
  const n = useSteady(text, writing)
  return (
    <div className={`corecat-markdown leading-relaxed break-words ${writing && n < text.length + 1 ? 'writing' : ''} ${className ?? ''}`} data-writing={writing ? '' : undefined} onCopy={copyTex}>
      <Drawn text={writing ? whole(text.slice(0, n)) : text} lang={lang} refs={refs} />
    </div>
  )
}

export default Markdown
