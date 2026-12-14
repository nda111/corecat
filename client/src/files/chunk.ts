// Cutting a file into the store's blocks (see corecat's server/corecat/storage/blocks.py and .claude/tasks/63): content-defined
// (FastCDC, normalized), so the same bytes are cut the same way wherever they sit in a file, and every time. That's what makes an
// upload resume for free (begin again: the server already has the blocks sent before) and a changed file send only its changed blocks.
//
// The file is read a window at a time (16 MB), so memory stays the same for a file of any size; each block's SHA-256 is taken as it's
// cut, and the whole file's too (for an open file: the server checks it). Blocks aren't kept: only where each is (`start`, `size`), for
// the upload to read it again from the file when it's sent.

import { sha256 } from '@noble/hashes/sha2.js'

export const MIN = 1 << 20          // 1 MB
export const AVG = 1 << 22          // 4 MB
export const MAX = 8 << 20          // 8 MB: the most the server takes in one block
const WINDOW = 16 << 20

// (the gear table: 256 fixed random words, the same in every browser and on the server: never change it, or every block cuts anew)
const GEAR = (() => {
  const t = new Uint32Array(256)
  let x = 0x9e3779b9
  for (let i = 0; i < 256; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; t[i] = x >>> 0 }
  return t
})()
// (harder to cut before the average, easier after: block sizes gather around it; the top bits of the fingerprint are the ones tested)
const maskOf = (bits: number) => (((1 << bits) - 1) << (32 - bits)) >>> 0
const MASK_S = maskOf(24), MASK_L = maskOf(20)

export type Block = { hash: string; size: number; start: number }
export type Cut = { blocks: Block[]; size: number; sha256: string }

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')

/** Where the next cut falls in `buf` (a block's bytes so far, from its start): its end, or -1 if not yet (more bytes wanted) */
export function boundary(buf: Uint8Array, from: number, fp: { v: number }, end: boolean): number {
  const n = buf.length
  if (n <= MIN) return end ? n : -1
  let i = Math.max(from, MIN)
  let v = fp.v
  const stop = Math.min(n, MAX)
  for (; i < stop; i++) {
    v = ((v << 1) + GEAR[buf[i]!]!) >>> 0
    if ((v & (i < AVG ? MASK_S : MASK_L)) === 0) { fp.v = 0; return i + 1 }
  }
  fp.v = v
  if (n >= MAX) { fp.v = 0; return MAX }
  return end ? n : -1
}

/** A file's blocks, cut and hashed, as the store takes them. `onProgress`: bytes read so far, of all */
export async function cut(file: Blob, { onProgress, digest = defaultDigest }: { onProgress?: (done: number, all: number) => void; digest?: (b: Uint8Array) => Promise<string> } = {}): Promise<Cut> {
  if (file.size === 0) {
    const h = await digest(new Uint8Array(0))
    return { blocks: [{ hash: h, size: 0, start: 0 }], size: 0, sha256: h }
  }
  const whole = sha256.create()
  const blocks: Block[] = []
  let pending = new Uint8Array(0), pendingStart = 0, scanned = 0
  const fp = { v: 0 }
  for (let at = 0; at < file.size; at += WINDOW) {
    const next = new Uint8Array(await file.slice(at, Math.min(file.size, at + WINDOW)).arrayBuffer())
    whole.update(next)
    const joined = new Uint8Array(pending.length + next.length)
    joined.set(pending)
    joined.set(next, pending.length)
    pending = joined
    const last = at + WINDOW >= file.size
    for (;;) {
      const cutAt = boundary(pending, scanned, fp, last)
      if (cutAt < 0) { scanned = pending.length; break }
      const block = pending.subarray(0, cutAt)
      blocks.push({ hash: await digest(block), size: cutAt, start: pendingStart })
      pendingStart += cutAt
      pending = pending.slice(cutAt)
      scanned = 0
      if (!pending.length) break
    }
    onProgress?.(Math.min(file.size, at + WINDOW), file.size)
  }
  return { blocks, size: file.size, sha256: hex(whole.digest()) }
}

async function defaultDigest(b: Uint8Array): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', b as unknown as ArrayBuffer)))
}
