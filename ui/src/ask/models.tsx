// The model menu (1.13.0, the user's layout) and the effort menu: the command window's, and askcat's own chat page's, one look. Given
// the models (as _ask/models has them, or the page's own in the same shape) and what's chosen; they ask nothing themselves.
//   this server's first, flat; then the cloud, a submenu a company (`provider`): beside it on a computer (hover, →), in its place
//   on a phone (Back going up first); then the known providers not connected (`others`), each "Connect" (onConnect: the page opens
//   askcat's page at `connect`, a hash path)
// A locked one is shown greyed with a lock (why: `notes` by its company's name, said once at its submenu's top, or its own reason
// under it); one run outside the server, a globe; the default, a star.
import { Gauge, Globe, Lock, Star } from 'lucide-react'
import type { ReactNode } from 'react'
import type { AskEffort, AskModel, AskOtherProvider } from '@corecat/client'
import { ChoiceMenu } from '../components/choice-menu'
import { touchScreen } from '../lib/back'

export const MODEL_WORDS = {
  en: { model: 'Model', thisServer: 'This server', cloud: 'Cloud', others: 'Others', connect: 'Connect', locked: 'Locked: open askcat once to use it', byDefault: 'Default',
    outside: "This model runs outside your server ({provider}). What you're looking at may leave it.", outsideSome: 'e.g. OpenAI',
    effort: 'Effort', effortAuto: 'Default', low: 'Low', medium: 'Medium', high: 'High' },
  ko: { model: '모델', thisServer: '이 서버', cloud: '클라우드', others: '다른 서비스', connect: '연결', locked: '잠겨 있어요: askcat을 한 번 열면 쓸 수 있어요', byDefault: '기본',
    outside: '이 모델은 서버 밖({provider})에서 돌아요. 보고 있는 내용이 밖으로 나갈 수 있어요.', outsideSome: 'OpenAI 등',
    effort: '생각 깊이', effortAuto: '기본', low: '낮게', medium: '보통', high: '깊게' },
} as const
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '')

export type ModelMenuProps = {
  models: AskModel[]
  others?: AskOtherProvider[]
  value: string
  onChange: (id: string) => void
  /** one of `others` pressed: the page opens askcat's page at its connect step (a new tab from an app; in place in askcat's own) */
  onConnect?: (other: AskOtherProvider) => void
  lang: 'en' | 'ko'
  /** why some are locked, by their company's name (said once at its top); else each one's reason under it */
  notes?: Record<string, ReactNode>
  /** a row under it all (a way to askcat's page, say) */
  foot?: { label: string; icon?: React.ComponentType<{ className?: string }>; onSelect: () => void }
  /** the button that opens it */
  children: ReactNode
}

export function ModelMenu({ models, others = [], value, onChange, onConnect, lang, notes = {}, foot, children }: ModelMenuProps) {
  const t = MODEL_WORDS[lang] ?? MODEL_WORDS.en
  const cloud = (m: AskModel) => (m.group ?? (m.external ? 'cloud' : 'server')) === 'cloud'
  const options = [...models].sort((x, y) => Number(cloud(x)) - Number(cloud(y))).map((m) => ({
    value: m.id, label: m.name, group: cloud(m) ? t.cloud : t.thisServer, ...(cloud(m) && { sub: m.provider || t.cloud }),
    ...(m.locked && { disabled: true, ...(notes[m.provider] == null && m.reason && { note: m.reason }) }),
    ...((m.locked || m.external || m.default) && { marks: [m.locked ? { icon: Lock, label: t.locked } : null, m.external ? { icon: Globe, label: fill(t.outside, { provider: m.provider || t.outsideSome }) } : null, m.default ? { icon: Star, label: t.byDefault } : null] }),
  }))
  return (
    <ChoiceMenu label={t.model} value={value} onChange={onChange} returnFocus={!touchScreen()} groupNotes={notes} foot={foot}
      more={others.length && onConnect ? { heading: t.others, items: others.map((o) => ({ label: o.name, hint: t.connect, onSelect: () => onConnect(o) })) } : undefined}
      options={options}>
      {children}
    </ChoiceMenu>
  )
}

/** How hard it thinks: the levels the model takes, the one chosen ('' : askcat's default); `shown`, what it is now (askcat's say) */
export function EffortMenu({ levels, value, onChange, lang, shown, className }: {
  levels: AskEffort[]; value: AskEffort | ''; onChange: (e: AskEffort | '') => void; lang: 'en' | 'ko'; shown?: AskEffort; className?: string
}) {
  const t = MODEL_WORDS[lang] ?? MODEL_WORDS.en
  if (!levels.length) return null
  const now = value || shown
  const name = now ? t[now] : t.effortAuto
  return (
    <ChoiceMenu label={t.effort} value={value} onChange={(v) => onChange(v as AskEffort | '')} returnFocus={!touchScreen()} fit
      options={[{ value: '' as const, label: t.effortAuto }, ...levels.map((l) => ({ value: l, label: t[l] }))]}>
      <button type="button" aria-label={`${t.effort}: ${name}`} title={t.effort} data-command-effort={value}
        className={className ?? 'text-muted-foreground hover:bg-accent hover:text-foreground inline-flex h-8 max-w-[10rem] shrink-0 items-center gap-1 rounded-[10px] px-2 text-xs'}>
        <Gauge className="size-3.5 shrink-0" /><span className="truncate">{name}</span>
      </button>
    </ChoiceMenu>
  )
}
