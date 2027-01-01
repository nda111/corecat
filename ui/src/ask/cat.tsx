// AskCat (1.13.0): askcat's cat, a whole one sitting (head and ears, body, paws, tail), drawn from the user's design (2026-12-28,
// .claude/tasks/135_mockup). Always in askcat's colours, whatever app it's in: only what it holds is the app's (`item`). Its face says
// what it's doing; its ears twitch now and then and it breathes, unless less motion is asked (then it sits still).
//
//   <AskCat face="reading" item={{ at: 'paws', svg: <MyItem /> }} label="askcat" />
//
// An item is drawn in the cat's own 120×140 box. At 'paws' (pdfcat's sheet, dbcat's server): over its belly, its front paws then drawn
// over it at `paws` (their x: 42 and 78 unless said). At 'head' (bibcat's mortarboard): over its head, nothing over it.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useStill } from '../motion'

export type CatFace = 'resting' | 'reading' | 'searching' | 'thinking' | 'writing' | 'waiting' | 'happy' | 'puzzled'
export const CAT_FACES: CatFace[] = ['resting', 'reading', 'searching', 'thinking', 'writing', 'waiting', 'happy', 'puzzled']
export type CatItem = { at: 'paws' | 'head'; svg: ReactNode; paws?: [number, number] }

const INK = 'var(--cat-ink)'
const ink = { fill: INK, stroke: 'none' } as const
const white = { fill: 'var(--cat-shine)', stroke: 'none' } as const
const blush = { fill: '#f29bb0', stroke: 'none', opacity: 0.75 } as const

/** Each face, as the design has it (the reading one's monocle on its right eye, the other narrowed) */
function Face({ face, gaze, seen = 0 }: { face: CatFace; gaze?: { x: number; y: number } | null; seen?: number }) {
  // (resting, and looking at something (the command window, opened): its lids open over the first part of the turn, its pupils going
  // to it as the turn goes on; closed again the same way)
  if (face === 'resting' && seen > 0.02) {
    const open = Math.min(1, seen / 0.45), px = (gaze?.x ?? 0) * 3.5 * seen, py = (gaze?.y ?? 0) * 3.5 * seen
    return (
      <>
        <ellipse cx="44" cy="61" rx="7.5" ry={7.5 * open} style={white} /><ellipse cx="76" cy="61" rx="7.5" ry={7.5 * open} style={white} />
        <ellipse cx={44 + px} cy={61 + py} rx="4.5" ry={4.5 * open} style={ink} /><ellipse cx={76 + px} cy={61 + py} rx="4.5" ry={4.5 * open} style={ink} />
        {open < 1 && <path d="M38 60 Q44 65 50 60 M70 60 Q76 65 82 60" opacity={1 - open} />}
        <path d="M54 77 Q57 80 60 77 Q63 80 66 77" />
      </>
    )
  }
  switch (face) {
    case 'resting': return <path d="M38 60 Q44 65 50 60 M70 60 Q76 65 82 60 M54 77 Q57 80 60 77 Q63 80 66 77" />
    case 'reading': return (
      <>
        <path d="M37 51 L50 55 M38 62 Q44 59 50 62 M56 80 L64 80" />
        <circle cx="76" cy="61" r="4.5" style={ink} />
        <circle cx="76" cy="61" r="11" style={{ fill: '#ffffff', fillOpacity: 0.28, stroke: '#e0b24a', strokeWidth: 3 }} />
        <path d="M70 55 Q72 53 75 52.5" style={{ stroke: '#ffffff', strokeWidth: 2, opacity: 0.9 }} />
        <path d="M86 67 Q94 84 82 98" style={{ stroke: '#e0b24a', strokeWidth: 1.6 }} />
      </>
    )
    case 'searching': return (
      <>
        <g className="corecat-cat-look">
          <circle cx="44" cy="61" r="7.5" style={white} /><circle cx="76" cy="61" r="7.5" style={white} />
          <circle className="corecat-cat-pupil" cx="44" cy="61" r="4" style={ink} /><circle className="corecat-cat-pupil" cx="76" cy="61" r="4" style={ink} />
        </g>
        <path d="M56 79 L64 79" />
      </>
    )
    case 'thinking': return <><circle cx="48" cy="56" r="4.5" style={ink} /><circle cx="80" cy="56" r="4.5" style={ink} /><path d="M54 80 Q60 77 66 80" /></>
    case 'waiting': return (
      <>
        <circle cx="44" cy="61" r="6.5" style={ink} /><circle cx="76" cy="61" r="6.5" style={ink} />
        <circle cx="46.5" cy="58.5" r="2.2" style={white} /><circle cx="78.5" cy="58.5" r="2.2" style={white} />
        <ellipse cx="60" cy="80" rx="3.5" ry="4" style={ink} />
      </>
    )
    case 'writing': return (
      <>
        <path d="M37 58 L50 61 M83 58 L70 61" />
        <circle cx="44" cy="66" r="3.5" style={ink} /><circle cx="76" cy="66" r="3.5" style={ink} />
        <path d="M55 79 L65 79" /><path d="M60 79 Q61 86 65 82 Z" style={{ fill: '#f29bb0', stroke: 'none' }} />
      </>
    )
    case 'happy': return (
      <>
        <path d="M38 63 L44 56 L50 63 M70 63 L76 56 L82 63 M50 76 Q55 82 60 76 Q65 82 70 76" />
        <ellipse cx="33" cy="73" rx="6" ry="3.5" style={blush} /><ellipse cx="87" cy="73" rx="6" ry="3.5" style={blush} />
      </>
    )
    case 'puzzled': return <><circle cx="44" cy="61" r="5" style={ink} /><path d="M71 61 L81 61 M50 80 Q55 76 60 80 Q65 84 70 80" /></>
  }
}

export type AskCatProps = {
  face?: CatFace
  item?: CatItem
  /** its name for screen readers; none: drawn for the eyes only (aria-hidden) */
  label?: string
  /** px wide (its height: 140/120 of it) */
  size?: number
  /** (1.13.0) where it looks, from -1 to 1 each way (x: left to right, y: up to down): it turns its body and head that way, eased;
   *  changed while it's turning, it goes on from where it is. Null: straight ahead again */
  look?: { x: number; y: number } | null
  className?: string
}

// (the body as numbers, sitting straight (F) and turned three quarters to its left (L, the viewer's left): each shape the same commands
// with the same numbers, so any pose between is drawn by mixing them. Turned right: L mirrored)
type Pose = Record<string, number[]>
const F = {
  tail: [92, 128, 118, 124, 112, 98, 109, 86, 101, 92], body: [60, 110, 34, 27], belly: [60, 116, 17, 16], pawL: [47, 134, 9, 5.5], pawR: [73, 134, 9, 5.5],
  earL: [20, 50, 24, 10, 54, 34], earLi: [28, 40, 30, 21, 44, 33], earR: [100, 50, 96, 10, 66, 34], earRi: [92, 40, 90, 21, 76, 33],
  head: [60, 64, 48, 38], whisk: [12, 66, 28, 68, 12, 76, 28, 74, 108, 66, 92, 68, 108, 76, 92, 74], item: [0, 0],
} satisfies Pose
// (each of F's parts, none left out: the compiler says so)
const L: Record<keyof typeof F, number[]> = {
  // (the tail within its 120-wide box: nothing of it past the cat's own edge, pdfcat's finding)
  tail: [100, 126, 117, 117, 113, 88, 111, 74, 103, 81], body: [67, 111, 28, 26], belly: [46, 117, 10.5, 14.5], pawL: [37, 134, 9, 5.5], pawR: [60, 133, 6.5, 4.5],
  // (the head in three quarters to its left too (the user's, 1.13.0): its outline as round as ever, hardly narrower (no muzzle out
  // of it: the user's); its ears turned too (the user's): the far one (the left) narrower, smaller and leaning back, the near one further round, its back edge
  // shown; their insides narrow, toward the far side; the far whiskers from its
  // cheek; the face's parts each placed by FACE)
  earL: [31, 46, 38, 15, 51, 32], earLi: [34, 41, 37, 25, 42, 33], earR: [92, 48, 86, 9, 62, 33], earRi: [80, 39, 78, 22, 67, 33],
  head: [56, 64, 46, 38], whisk: [2, 68, 21, 71, 2, 78, 21, 76, 82, 67, 66, 70, 82, 75, 66, 74], item: [-6, 0],
}
// (the face in three parts, each moved and squeezed by itself as it turns: the far eye (and its cheek) close by the outline and
// narrow, the near one nearer the middle, the nose and mouth between, toward the far cheek. Each: the x it's about in F, where that goes at L,
// and how wide it's drawn there. Turned right: mirrored)
const FACE = { far: { at: 44, to: 27, s: 0.5 }, near: { at: 76, to: 54, s: 0.86 }, mouth: { at: 60, to: 28, s: 0.72 } }
/** One part's x mapping at turn p: [where its own x goes, its width] (for p < 0 the far part is the right one, mirrored) */
function facePart(part: keyof typeof FACE, p: number): [number, number] {
  const f = FACE[part], a = Math.abs(p)
  const at = p >= 0 ? f.at : 120 - f.at, to = p >= 0 ? f.to : 120 - f.to
  return [at, at + (to - at) * a]
}
// (which numbers are x: each pair's first, but an ellipse's rx and ry (its 3rd and 4th) are sizes, not mirrored)
const SIZES = new Set(['body', 'belly', 'pawL', 'pawR', 'head'])
function pose(p: number): Pose {
  const a = Math.abs(p), out: Pose = {}
  for (const k of Object.keys(F) as (keyof typeof F)[]) out[k] = F[k].map((f, i) => {
    const d = L[k][i]! - f
    const isX = i % 2 === 0 && !(SIZES.has(k) && i >= 2)
    return f + (isX ? d * p : d * a)
  })
  return out
}
const pts = (v: number[]) => v.map((n) => Math.round(n * 100) / 100)

/** How far it's turned, following where it's to look: one value, eased by a spring each frame (so a change mid-turn goes on from
 *  where it is and how fast it was going, never jumping); less motion asked: at once */
function useTurn(to: number, still: boolean) {
  const [p, setP] = useState(to)
  const at = useRef({ x: to, v: 0 }), frame = useRef(0)
  useEffect(() => {
    if (still) { at.current = { x: to, v: 0 }; setP(to); return }
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now
      const s = at.current
      s.v += ((to - s.x) * 60 - s.v * 15) * dt  // (about 0.6 s, its in-betweens seen; a change keeps its speed)
      s.x += s.v * dt
      if (Math.abs(to - s.x) < 0.002 && Math.abs(s.v) < 0.01) { s.x = to; s.v = 0; setP(to); return }
      setP(s.x)
      frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame.current)
  }, [to, still])
  return p
}

export function AskCat({ face = 'resting', item, label, size = 84, className, look }: AskCatProps) {
  const still = useStill()
  const clip = `corecat-cat-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const [left, right] = item?.paws ?? [42, 78]
  // (where it looks: turned toward it (left: p > 0), its head up a little for what's above, its pupils on it)
  const gx = Math.max(-1, Math.min(1, look?.x ?? 0)), gy = Math.max(-1, Math.min(1, look?.y ?? 0))
  const p = useTurn(look ? Math.max(-1, Math.min(1, -gx * 1.6)) : 0, still)  // (anything to its side: turned all the way)
  // (the head raised and tilted toward it too, around the neck, and the face up within it: so it reads as looking up, the eyes
  // adding the last bit: the user's, 1.13.0)
  const up = useTurn(look ? gy : 0, still), seen = useTurn(look ? 1 : 0, still)
  // (looking up at it: the head raised and tipped back around the neck, chin up (clockwise when turned to its left), the face high
  // in the head, all with the same springs: nothing switched at a threshold)
  const upness = Math.max(0, -up)
  const k = pose(p), lift = up * 7, tilt = p * 12 * upness
  const faceY = -7 * upness * seen + up * 1.5, faceSY = 1 - 0.08 * upness * seen
  const e = (v: number[]) => ({ cx: v[0], cy: v[1], rx: v[2], ry: v[3] })
  const tri = (v: number[]) => `M${pts(v.slice(0, 2)).join(' ')} L${pts(v.slice(2, 4)).join(' ')} L${pts(v.slice(4, 6)).join(' ')} Z`
  const t = pts(k.tail!), w = pts(k.whisk!)
  return (
    <svg
      viewBox="0 0 120 140" width={size} height={(size * 140) / 120} className={`corecat-cat ${className ?? ''}`} data-face={face}
      data-still={still ? '' : undefined} data-looking={look ? '' : undefined} data-turn={Math.round(p * 100) / 100} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <g className="corecat-cat-bob">
        <path d={`M${t[0]} ${t[1]} Q${t[2]} ${t[3]} ${t[4]} ${t[5]} Q${t[6]} ${t[7]} ${t[8]} ${t[9]}`} className="corecat-cat-tail" fill="none" strokeWidth="9" strokeLinecap="round" />
        <ellipse {...e(k.body!)} className="corecat-cat-body" />
        <ellipse {...e(k.belly!)} className="corecat-cat-belly" />
        <ellipse {...e(k.pawL!)} className="corecat-cat-body" />
        <ellipse {...e(k.pawR!)} className="corecat-cat-body" />
        <g transform={`translate(0 ${Math.round(lift * 100) / 100}) rotate(${Math.round(tilt * 100) / 100} 60 98)`}>
          <g className="corecat-cat-ear-l">
            <path d={tri(k.earL!)} className="corecat-cat-body corecat-cat-edge" strokeWidth="8" strokeLinejoin="round" />
            <path d={tri(k.earLi!)} className="corecat-cat-belly" />
          </g>
          <g className="corecat-cat-ear-r">
            <path d={tri(k.earR!)} className="corecat-cat-body corecat-cat-edge" strokeWidth="8" strokeLinejoin="round" />
            <path d={tri(k.earRi!)} className="corecat-cat-belly" />
          </g>
          <ellipse {...e(k.head!)} className="corecat-cat-body" />
          <path d={`M${w[0]} ${w[1]} L${w[2]} ${w[3]} M${w[4]} ${w[5]} L${w[6]} ${w[7]} M${w[8]} ${w[9]} L${w[10]} ${w[11]} M${w[12]} ${w[13]} L${w[14]} ${w[15]}`} style={{ stroke: INK }} strokeWidth="2" strokeLinecap="round" opacity=".35" />
          <g transform={`translate(0 ${Math.round(faceY * 100) / 100}) translate(60 64) scale(1 ${Math.round(faceSY * 1000) / 1000}) translate(-60 -64)`} fill="none" style={{ stroke: INK }} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" data-cat-face={face}>
            {/* (the face's three parts, each its own clip of the same face: the left side, the right, the nose and mouth below between
                 (x 46..74 from y 74: every face's mouth within it, nothing of an eye's or the monocle's)) */}
            <defs>
              <clipPath id={`${clip}-l`}><path d="M-20 -20 H60 V74 H46 V140 H-20 Z" /></clipPath>
              <clipPath id={`${clip}-r`}><path d="M60 -20 H140 V140 H74 V74 H60 Z" /></clipPath>
              <clipPath id={`${clip}-m`}><rect x="46" y="74" width="28" height="66" /></clipPath>
            </defs>
            {(['l', 'r', 'm'] as const).map((side) => {
              const part = side === 'm' ? 'mouth' : (side === 'l') === (p >= 0) ? 'far' : 'near'
              const [at, to] = facePart(part, p), w = 1 - (1 - FACE[part].s) * Math.abs(p)
              return (
                <g key={side} transform={`translate(${Math.round(to * 100) / 100} 0) scale(${Math.round(w * 1000) / 1000} 1) translate(${-at} 0)`}>
                  <g clipPath={`url(#${clip}-${side})`}><Face face={face} gaze={{ x: gx, y: gy }} seen={Math.max(0, Math.min(1, seen))} /></g>
                </g>
              )
            })}
          </g>
          {item?.at === 'head' && <g transform={`translate(${pts(k.item!)[0]} 0)`} data-cat-item="head">{item.svg}</g>}
        </g>
        {item && item.at !== 'head' && <g transform={`translate(${pts(k.item!)[0]} 0)`} data-cat-item={item.at}>{item.svg}</g>}
        {item?.at === 'paws' && (
          <g data-cat-paws="" transform={`translate(${pts(k.item!)[0]} 0)`}>
            <ellipse cx={left} cy="116" rx="7.5" ry="6" className="corecat-cat-body corecat-cat-paw" strokeWidth="1" />
            <ellipse cx={right} cy="116" rx="7.5" ry="6" className="corecat-cat-body corecat-cat-paw" strokeWidth="1" />
          </g>
        )}
      </g>
    </svg>
  )
}


export default AskCat
