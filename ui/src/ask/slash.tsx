// The command window's "/" menu (1.13.0, the user's: csw-studio's .claude/tasks/05_skills.md): "/" as the field's first character
// opens it at once, above the field, every command and skill there as "/name — what it does", from the field up: the best nearest it,
// the commands nearest, the skills above them, each group's heading under its rows; typing on finds
// them, fuzzily, by the English name and by the title or the line in either language (askcat finds its skills in both; the window's
// own words in the page's). The focus stays in the field (a combobox: arrows move, Enter or Tab picks, Escape closes it; on a touch
// screen Back closes it first). At its foot, the skills' own ways: make one, manage them.
import { Plus, Settings2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { AskSkill } from '@corecat/client'
import { useBack } from '../lib/back'
import { useStill } from '../motion'

export type SlashItem = {
  /** what follows "/": English, lowercase, with hyphens */
  name: string
  /** one line, in the page's language */
  about: string
  group: 'command' | 'skill'
  /** words it's found by besides (its title, its line in the other language) */
  also?: string[]
  /** can't be used now, and why */
  off?: string
  icon?: ReactNode
  pinned?: boolean
}

/** How well `q` finds it (lower is better), or null: the name's start, in the name, its letters in order in the name, in its other words */
export function slashScore(item: SlashItem, q: string): number | null {
  q = q.trim().toLowerCase()
  if (!q) return 0
  const name = item.name.toLowerCase()
  if (name.startsWith(q)) return 0
  if (name.includes(q)) return 1
  const words = [item.about, ...(item.also ?? [])].map((x) => x.toLowerCase())
  if (words.some((w) => w.includes(q))) return 2
  if (inOrder(name, q)) return 3
  if (words.some((w) => inOrder(w.replace(/\s+/g, ''), q.replace(/\s+/g, '')))) return 4
  return null
}
const inOrder = (s: string, q: string) => {
  let i = 0
  for (const c of s) if (c === q[i]) i++
  return i === q.length
}

/** The items `q` finds, the commands first, each group by how well, then as given */
export function slashFind(items: SlashItem[], q: string): SlashItem[] {
  const scored = items.map((x, i) => ({ x, i, s: slashScore(x, q) })).filter((x) => x.s !== null)
  scored.sort((a, b) => (a.x.group === b.x.group ? 0 : a.x.group === 'command' ? -1 : 1) || a.s! - b.s! || a.i - b.i)
  return scored.map((x) => x.x)
}

/** The foot's buttons, in order: the keys go on to them past the list's last row (their indexes after the rows') */
export function slashFoot(o: { onMake?: () => void; onManage?: () => void }, t: { make: string; manage: string }) {
  return [
    ...(o.onMake ? [{ key: 'make', label: t.make, icon: <Plus />, run: o.onMake }] : []),
    ...(o.onManage ? [{ key: 'manage', label: t.manage, icon: <Settings2 />, run: o.onManage }] : []),
  ]
}

export const SLASH_WORDS = {
  en: { commands: 'Commands', skills: 'Skills', none: 'Nothing found', make: 'Make a skill', manage: 'Manage skills', label: 'Commands and skills', remove: 'Remove' },
  ko: { commands: '커맨드', skills: '스킬', none: '찾는 게 없어요', make: '스킬 만들기', manage: '스킬 관리', label: '커맨드와 스킬', remove: '빼기' },
} as const

export function SlashMenu({ id, items, active, onActive, onPick, onMake, onManage, lang }: {
  id: string; items: SlashItem[]; active: number; onActive: (i: number) => void; onPick: (x: SlashItem) => void
  onMake?: () => void; onManage?: () => void; lang: 'en' | 'ko'
}) {
  const t = SLASH_WORDS[lang] ?? SLASH_WORDS.en
  const list = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), was = useRef(0), still = useStill()
  // (the active one kept in sight as the arrows move it: the list's own scroll only, never what it's in (scrollIntoView moved the
  // whole window as it was typed in: the user's finding))
  useEffect(() => {
    const l = list.current, row = l?.querySelector<HTMLElement>(`[data-slash-index="${active}"]`)
    if (!l || !row) return
    // (as little as it takes, half a row more so the next one peeks in; smoothly, but at once with less motion asked. Scrolled elsewhere
    // by the wheel meanwhile: the next key brings it back)
    // (the list runs up from its foot (column-reverse: its scroll counted from the bottom), so by where things are on the screen)
    const behavior = still ? 'auto' : 'smooth'
    // (the first, the nearest the field: the very bottom, its heading in sight too)
    if (active === 0) return void l.scrollTo({ top: l.scrollHeight, behavior })
    const r = row.getBoundingClientRect(), b = l.getBoundingClientRect(), peek = r.height / 2
    const by = r.top - peek < b.top ? r.top - peek - b.top : r.bottom + peek > b.bottom ? r.bottom + peek - b.bottom : 0
    if (by) l.scrollBy({ top: by, behavior })
  }, [active, items.length, still])
  // (the pointer sets the active row only once it really moves: rows coming under a still pointer as the keys scroll the list don't)
  const at = useRef({ x: -1, y: -1 })
  const moved = (e: PointerEvent<HTMLElement>, i: number) => {
    if (e.clientX === at.current.x && e.clientY === at.current.y) return
    at.current = { x: e.clientX, y: e.clientY }
    if (i !== active) onActive(i)
  }
  // (its bottom held on the field's top, it grows and shrinks upward as what's found changes: only its top edge moves, easing; nothing
  // in the window under it moves, as it's laid over it)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const h = el.offsetHeight, from = was.current
    was.current = h
    if (!from || Math.abs(from - h) < 2 || still) return
    el.animate([{ height: `${from}px` }, { height: `${h}px` }], { duration: 160, easing: 'ease-out' })
  }, [items.length, still])
  const row = (x: SlashItem, i: number) => (
    <div key={`${x.group}:${x.name}`} id={`${id}-${i}`} role="option" aria-selected={i === active} aria-disabled={x.off ? true : undefined}
      data-slash-index={i} data-slash-item={x.name} data-slash-group={x.group}
      // (a press doesn't take the focus from the field)
      onPointerDown={(e) => e.preventDefault()} onPointerMove={(e) => moved(e, i)} onClick={() => onPick(x)}
      className={`flex cursor-default items-baseline gap-2 rounded-lg px-2 py-1 text-[13px] ${i === active ? 'bg-accent' : ''} ${x.off ? 'opacity-55' : ''}`}>
      <span className="shrink-0 font-mono text-[12.5px] font-semibold">/{x.name}</span>
      <span className="text-muted-foreground min-w-0 truncate">{x.off ? `${x.about} · ${x.off}` : x.about}</span>
    </div>
  )
  const firstSkill = items.findIndex((x) => x.group === 'skill')
  const foot = slashFoot({ onMake, onManage }, t)
  return (
    <div ref={box} className="bg-popover text-popover-foreground absolute right-0 bottom-full left-0 z-20 mb-1.5 flex max-h-[min(60vh,420px)] flex-col overflow-hidden rounded-xl border shadow-lg" data-command-slash="">
      {/* (from the bottom up: the first nearest the field; each group's heading under its rows; at its foot as it opens) */}
      <div ref={list} id={id} role="listbox" aria-label={t.label} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto p-1">
        {items.length === 0 && <p className="text-muted-foreground px-2 py-2 text-[13px]" data-slash-none="">{t.none}</p>}
        {items.flatMap((x, i) => [
          ...(i === 0 && x.group === 'command' ? [<p key="h:c" className="text-muted-foreground px-2 pt-0.5 pb-1 text-[11px] font-medium" role="presentation" data-slash-heading="command">{t.commands}</p>] : []),
          ...(i === firstSkill ? [<p key="h:s" className="text-muted-foreground px-2 pt-0.5 pb-1 text-[11px] font-medium" role="presentation" data-slash-heading="skill">{t.skills}</p>] : []),
          row(x, i),
        ])}
      </div>
      {(onMake || onManage) && (
        <div className="flex shrink-0 gap-1 border-t p-1 text-[12.5px]" data-slash-foot="">
          {foot.map((f, k) => {
            const i = items.length + k, on = i === active
            return (
              <button key={f.key} type="button" id={`${id}-${i}`} tabIndex={-1} onPointerDown={(e) => e.preventDefault()} onPointerMove={(e) => moved(e, i)} onClick={f.run}
                className={`hover:text-foreground inline-flex items-center gap-1.5 rounded-lg px-2 py-1 [&_svg]:size-3.5 ${on ? 'bg-accent text-foreground' : 'text-muted-foreground'}`}
                data-slash-index={i} {...{ [`data-slash-${f.key}`]: '' }} aria-current={on ? true : undefined}>{f.icon}{f.label}</button>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** One of the window's own commands for the menu: its English name, what it does, why it can't be used now (greyed), what it does
 *  given what was typed after it */
export type SlashCommand = { name: string; about: string; off?: string; run: (arg: string) => void }

export type SlashOptions = {
  /** the field's words, as the page keeps them */
  text: string
  setText: (text: string) => void
  lang: 'en' | 'ko'
  commands: SlashCommand[]
  /** the skills that fit here (askcat's _ask/skills, or the page's own), in their order */
  skills: AskSkill[]
  /** more found by the words typed (askcat finds them in both languages); none: only those given, found here */
  find?: (q: string) => Promise<AskSkill[]>
  /** sent: a question, or a skill run with what was typed after it */
  onSend: (text: string, skill?: { name: string; input: string }) => void
  /** a skill picked (its chip in the field): the page may choose what it needs (the window: the scope chip that gives it) */
  onPickSkill?: (skill: AskSkill) => void
  /** the foot's two (none: not there) */
  onMake?: () => void
  onManage?: () => void
  /** the field focused again (not on a touch screen: no keyboard comes up by itself) */
  focus?: () => void
  /** an id for the list, unique in the page */
  id: string
  /** false: never opens (nothing can be asked now) */
  enabled?: boolean
}

/**
 * The "/" menu for a field of the page's own (1.13.0): the command window's, and askcat's own chat page's, one look and the same keys.
 * Put `menu` in what holds the field (position: relative: it lies over what's above, its bottom on its top), `chip` before the field,
 * and spread `field` on the textarea (it takes Enter: what's typed is sent through onSend, or a command run). Escape closes the menu
 * (only it), and so does Back on a touch screen.
 *
 *   const slash = useSlash({ text, setText, lang, commands, skills, onSend: (t, skill) => ask(t, skill), id: 'mine' })
 *   <div className="relative">{slash.menu}{slash.chip}<textarea value={text} {...slash.field} /></div>
 */
export function useSlash(o: SlashOptions) {
  const { text, setText, lang } = o
  const t = SLASH_WORDS[lang] ?? SLASH_WORDS.en
  const [chip, setChip] = useState<AskSkill | null>(null)
  const [off, setOff] = useState(false)  // (Escape closed it: till "/" is typed again)
  const [at, setAt] = useState(0)
  const [found, setFound] = useState<AskSkill[]>([])
  const q = o.enabled !== false && !chip && text.startsWith('/') && !/\s/.test(text) ? text.slice(1) : null
  const open = q !== null && !off
  useEffect(() => { if (!text.startsWith('/')) setOff(false) }, [text])
  useEffect(() => setAt(0), [q])
  const find = useRef(o.find)
  find.current = o.find
  useEffect(() => {
    if (!open || !q || !find.current) { setFound([]); return }
    let live = true
    const timer = setTimeout(() => find.current?.(q).then((x) => { if (live) setFound(x) }, () => {}), 150)
    return () => { live = false; clearTimeout(timer) }
  }, [open, q])
  const known = [...o.skills, ...found]
  const items: SlashItem[] = (() => {
    if (!open) return []
    const all: SlashItem[] = [
      ...o.commands.map((c) => ({ name: c.name, about: c.about, group: 'command' as const, off: c.off })),
      ...o.skills.map((x) => ({ name: x.name, about: x.about || x.title, also: [x.title], group: 'skill' as const, pinned: x.pinned })),
    ]
    const here = slashFind(all, q ?? '')
    const more = found.filter((x) => !here.some((y) => y.group === 'skill' && y.name === x.name))
      .map((x) => ({ name: x.name, about: x.about || x.title, also: [x.title], group: 'skill' as const, pinned: x.pinned }))
    return [...here, ...more]
  })()
  const feet = slashFoot({ onMake: o.onMake, onManage: o.onManage }, t)
  const pickSkill = (sk: AskSkill, input = '') => { setChip(sk); setText(input); o.onPickSkill?.(sk); o.focus?.() }
  const runCommand = (c: SlashCommand, arg = '') => { setText(''); setOff(false); c.run(arg) }
  const pick = (x: SlashItem) => {
    if (x.group === 'command') { const c = o.commands.find((y) => y.name === x.name); if (c) runCommand(c); return }
    const sk = known.find((y) => y.name === x.name)
    if (sk) pickSkill(sk)
  }
  const sendSkill = (sk: AskSkill, input: string) => {
    const said = input.trim()
    setChip(null)
    o.onSend(`/${sk.name}${said ? ` ${said}` : ''}`, { name: sk.name, input: said })
  }
  /** What's in the field sent: a skill's chip and its input; "/command arg"; "/skill input"; else a question */
  const submit = () => {
    if (chip) return sendSkill(chip, text)
    const m = /^\/([a-z0-9][a-z0-9-]*)(?:\s+([\s\S]*))?$/.exec(text.trim())
    if (m) {
      const c = o.commands.find((y) => y.name === m[1])
      if (c) return runCommand(c, m[2] ?? '')
      const sk = known.find((x) => x.name === m[1])
      if (sk) return sendSkill(sk, m[2] ?? '')
    }
    o.onSend(text)
  }
  // (on a touch screen, Back closes the menu first)
  useBack(false, open, () => setOff(true))
  const n = items.length + feet.length
  // (where each is from the top down: the rows from the furthest to the first, then the foot's; ↑ goes up it, ↓ down, round at the ends)
  const down = (i: number) => (i < items.length ? items.length - 1 - i : i)
  const fromDown = (p: number) => (p < items.length ? items.length - 1 - p : p)
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (open && n) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setAt((i) => fromDown((down(Math.min(i, n - 1)) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n))
        return
      }
      // (Home: the first, nearest the field; End: the furthest)
      if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setAt(e.key === 'Home' || !items.length ? 0 : items.length - 1); return }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        const i = Math.min(at, n - 1)
        if (i >= items.length) feet[i - items.length]!.run()
        else pick(items[i]!)
        return
      }
    }
    if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOff(true); return }
    if (chip && e.key === 'Backspace' && !e.currentTarget.selectionStart && !e.currentTarget.selectionEnd) {
      e.preventDefault(); setText(`/${chip.name}${text ? ` ${text}` : ''}`); setChip(null); return
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim() || chip) submit() }
  }
  const onChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const v = e.target.value
    // ("/name " typed whole, a skill's: its chip, what follows its input)
    const m = !chip && /^\/([a-z0-9][a-z0-9-]*)\s([\s\S]*)$/.exec(v)
    if (m && !o.commands.some((c) => c.name === m[1])) {
      const sk = known.find((x) => x.name === m[1])
      if (sk) { pickSkill(sk, m[2] ?? ''); return }
    }
    setText(v)
  }
  const active = Math.min(at, Math.max(0, n - 1))
  return {
    open, skill: chip, setSkill: setChip, submit,
    menu: open ? <SlashMenu id={o.id} items={items} active={active} onActive={setAt} onPick={pick} lang={lang} onMake={o.onMake} onManage={o.onManage} /> : null,
    chip: chip ? (
      <span className="bg-[var(--ask-selected)] text-[var(--ask-ink)] mt-1 inline-flex h-6 max-w-[45%] shrink-0 items-center gap-0.5 rounded-md py-0 pr-0.5 pl-1.5 font-mono text-[12.5px] font-semibold"
        title={chip.about ? `${chip.title} · ${chip.about}` : chip.title} data-command-skill-chip={chip.name}>
        <span className="truncate">/{chip.name}</span>
        <button type="button" aria-label={`${t.remove}: /${chip.name}`} onClick={() => { setChip(null); o.focus?.() }} className="text-muted-foreground hover:text-foreground grid size-5 place-items-center rounded [&_svg]:size-3"><X /></button>
      </span>
    ) : null,
    /** what a skill picked says in the field, as its placeholder */
    placeholder: chip ? chip.about || chip.title : undefined,
    field: {
      onKeyDown, onChange, role: 'combobox' as const, 'aria-expanded': open, 'aria-controls': open ? o.id : undefined, 'aria-autocomplete': 'list' as const,
      'aria-activedescendant': open && n ? `${o.id}-${active}` : undefined,
    },
  }
}
