// Whether the command window closes after a question is sent, on "Auto" (1.13.0, the user's): a first guess at send, by a small
// classifier shipped as data (no model asked, nothing fetched): logistic regression over the prompt's character 1–4-grams, hashed,
// trained offline on invented English and Korean prompts (ui/scripts/close-after: make_data.py, train.py; the weights in
// close-after.weights.ts). A question, or an answer to read: it stays open; a command that changes the page: it closes, so the page
// is seen changing. Unsure: it stays (the threshold leans that way). What askcat then does has the last word (the window's): an
// answer in words opens it again; a card tucks it into the cat.
//
//   closesAfter('Move these to Reading')   // true
//   closesAfter('요약해 줘')                 // false
import { B, I, N, T, W } from './close-after.weights'

let weights: Map<number, number> | null = null

/** FNV-1a, 32-bit, over code points: as train.py hashes */
function fnv(s: string) {
  let h = 2166136261
  for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0
  return h
}

/** The prompt's features: its character 1–4-grams (lowercased, spaces folded, a space each side), as buckets; as train.py has them */
function features(prompt: string) {
  const t = [...` ${prompt.toLowerCase().trim().split(/\s+/).join(' ')} `], out = new Set<number>()
  for (let n = 1; n <= 4; n++) for (let i = 0; i + n <= t.length; i++) out.add(fnv(t.slice(i, i + n).join('')) % N)
  return out
}

/** How likely it's a change to watch on the page, 0 to 1 */
export function closeScore(prompt: string): number {
  weights ??= new Map(I.map((i, k) => [i, W[k]!]))
  let z = B
  for (const f of features(prompt)) z += weights.get(f) ?? 0
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))))
}

/** True: the window may close once it's sent (a change to watch on the page); false: it stays (an answer to read, or unsure) */
export function closesAfter(prompt: string): boolean {
  return !!prompt.trim() && closeScore(prompt) > T
}

export type CloseMode = 'always' | 'auto' | 'never'
