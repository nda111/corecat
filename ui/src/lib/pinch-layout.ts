// What's in a box that scrolls, as fingers pinch it: each page (an item of a GlideList) shown bigger or smaller where it'll be once it's
// zoomed, nearly, and nothing laid out meanwhile. Only the pages grow: the room between them, the names over them ([data-stays]) and
// what's under each ([data-caption], hidden meanwhile) stay as they are. In rows as they are: how many there are in one changes only once
// the fingers are lifted. Each is moved by its own translate and scale (which go before the transform it has, with which it's placed).

type Entry = {
  el: HTMLElement; fixed: boolean
  /** where it is in what's scrolled, and how big */
  left: number; top: number; w: number; h: number
  /** how high what's under it is */
  caption: number
  /** where its box is (unmoved), and how far its own transform takes it from there */
  base: { x: number; y: number }; moved: { x: number; y: number }
}
type Row = { top: number; h: number; caption: number; fixed: boolean; items: Entry[]; left: number; w: number; gaps: number[] }

/** `at`: the point held by the fingers, in the window (it stays under them). Null: there's nothing to place */
export function pinchLayout(scroller: HTMLElement, at: { x: number; y: number }) {
  const content = scroller.firstElementChild as HTMLElement | null
  if (!content) return null
  const origin = content.getBoundingClientRect(), held = { x: at.x - origin.left, y: at.y - origin.top }
  const entries: Entry[] = [...scroller.querySelectorAll<HTMLElement>('[data-glide-key], [data-stays]')].map((el) => {
    const r = el.getBoundingClientRect(), fixed = el.matches('[data-stays]'), box = fixed ? r : el.parentElement!.getBoundingClientRect()
    const under = el.querySelector('[data-caption]')?.getBoundingClientRect()
    return {
      el, fixed, left: r.left - origin.left, top: r.top - origin.top, w: r.width, h: r.height, caption: under ? Math.max(0, r.bottom - under.top) : 0,
      base: { x: box.left - origin.left, y: box.top - origin.top }, moved: fixed ? { x: 0, y: 0 } : { x: r.left - box.left, y: r.top - box.top },
    }
  })
  if (!entries.some((e) => !e.fixed)) return null
  // Rows, top to bottom (a name over a document is one of its own)
  const rows: Row[] = []
  for (const e of [...entries].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const row = !e.fixed && rows.findLast((r) => !r.fixed && Math.abs(r.top - e.top) < 2)
    if (row) row.items.push(e)
    else rows.push({ top: e.top, h: 0, caption: 0, fixed: e.fixed, items: [e], left: 0, w: 0, gaps: [] })
  }
  rows.sort((a, b) => a.top - b.top)
  for (const r of rows) {
    r.items.sort((a, b) => a.left - b.left)
    r.h = Math.max(...r.items.map((i) => i.h))
    r.caption = Math.max(...r.items.map((i) => i.caption))
    r.left = r.items[0]!.left
    r.w = r.items.at(-1)!.left + r.items.at(-1)!.w - r.left
    r.gaps = r.items.slice(1).map((i, k) => i.left - (r.items[k]!.left + r.items[k]!.w))
  }
  const between = rows.slice(1).map((r, k) => r.top - (rows[k]!.top + rows[k]!.h))
  const distance = (r: Row) => (held.y < r.top ? r.top - held.y : held.y > r.top + r.h ? held.y - r.top - r.h : 0)
  const nearest = (some: Row[]) => some.reduce((a, b) => (distance(b) < distance(a) ? b : a))
  const anchorRow = nearest(rows), across = nearest(rows.filter((r) => !r.fixed))
  const acrossItem = across.items.reduce((a, b) => (Math.abs(b.left + b.w / 2 - held.x) < Math.abs(a.left + a.w / 2 - held.x) ? b : a))
  for (const e of entries) {
    e.el.style.transformOrigin = '0 0'
    e.el.style.willChange = 'translate, scale'
  }

  return {
    /** the point held, in what's scrolled */
    held,
    /** at `s` times the size */
    place(s: number) {
      const high = (r: Row) => (r.fixed ? r.h : (r.h - r.caption) * s + r.caption)
      // up and down: the row under the fingers stays there (as far down it as they are), the others go on from it, as far apart as they are
      const tops = new Map<Row, number>(), a = rows.indexOf(anchorRow), into = held.y - anchorRow.top
      tops.set(anchorRow, anchorRow.fixed ? anchorRow.top : held.y - (into <= anchorRow.h - anchorRow.caption ? into * s : (anchorRow.h - anchorRow.caption) * s + into - (anchorRow.h - anchorRow.caption)))
      for (let k = a + 1; k < rows.length; k++) tops.set(rows[k]!, tops.get(rows[k - 1]!)! + high(rows[k - 1]!) + between[k - 1]!)
      for (let k = a - 1; k >= 0; k--) tops.set(rows[k]!, tops.get(rows[k + 1]!)! - between[k]! - high(rows[k]!))
      // across: the page under the fingers stays there too; the others in its row go on from it, and other rows are as they were to it
      const wide = (r: Row) => r.items.reduce((sum, i) => sum + i.w * s, 0) + r.gaps.reduce((sum, g) => sum + g, 0)
      const j = across.items.indexOf(acrossItem), first = held.x - (held.x - acrossItem.left) * s - across.items.slice(0, j).reduce((sum, i, k) => sum + i.w * s + across.gaps[k]!, 0)
      const middle = first + wide(across) / 2, wasMiddle = across.left + across.w / 2
      for (const r of rows) {
        const y = tops.get(r)!
        if (r.fixed) {
          for (const e of r.items) e.el.style.translate = `0px ${y - e.top}px`
          continue
        }
        let x = Math.abs(r.left - across.left) < 2 ? first : middle + (r.left + r.w / 2 - wasMiddle) * s - wide(r) / 2
        r.items.forEach((e, k) => {
          e.el.style.translate = `${x - e.base.x - s * e.moved.x}px ${y + (e.top - r.top) * s - e.base.y - s * e.moved.y}px`
          e.el.style.scale = String(s)
          x += e.w * s + (r.gaps[k] ?? 0)
        })
      }
    },
    /** as it was: laid out, it's moved by nothing of this */
    clear() {
      for (const e of entries) Object.assign(e.el.style, { translate: '', scale: '', transformOrigin: '', willChange: '' })
    },
  }
}
