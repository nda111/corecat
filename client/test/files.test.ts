// @corecat/client/files' cutting (chunk.ts), in Node: the same bytes cut the same way every time; a few bytes put in at the front
// change the first blocks only (content-defined); sizes within the bounds; the blocks tile the file; hashes right; an empty file.
// Run: node client/test/files.test.ts (from corecat/), or as part of npm test
import { sha256 } from '@noble/hashes/sha2.js'
import { cut, MAX, MIN } from '../src/files/chunk.ts'

const failed: string[] = []
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed.push(what) }
const sha = (b: Uint8Array) => Array.from(sha256(b), (x) => x.toString(16).padStart(2, '0')).join('')
const randomBytes = (n: number) => { const b = new Uint8Array(n); for (let i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, i + 65536)); return b }

const data = randomBytes(48 << 20)
const a = await cut(new Blob([data]))
const b = await cut(new Blob([data]))
check(JSON.stringify(a) === JSON.stringify(b), `the same bytes: the same blocks (${a.blocks.length} of them)`)
check(a.blocks.every((x, i) => (i === a.blocks.length - 1 || x.size >= MIN) && x.size <= MAX), 'each block from 1 MB (but the last) to 8 MB')
check(a.blocks.reduce((s, x) => s + x.size, 0) === data.length && a.blocks.every((x, i) => i === 0 ? x.start === 0 : x.start === a.blocks[i - 1]!.start + a.blocks[i - 1]!.size),
  'the blocks tile the file')
check(a.blocks.every((x) => x.hash === sha(data.subarray(x.start, x.start + x.size))) && a.sha256 === sha(data), "each block's hash, and the whole file's")
const shifted = new Uint8Array(data.length + 7)
shifted.set(randomBytes(7))
shifted.set(data, 7)
const c = await cut(new Blob([shifted]))
const same = c.blocks.filter((x) => a.blocks.some((y) => y.hash === x.hash)).length
check(same >= a.blocks.length - 2, `7 bytes put in at the front: all but the first blocks the same (${same} of ${a.blocks.length})`)
const e = await cut(new Blob([]))
check(e.blocks.length === 1 && e.blocks[0]!.size === 0 && e.sha256 === sha(new Uint8Array(0)), 'an empty file: one empty block')
const small = await cut(new Blob([data.subarray(0, 1000)]))
check(small.blocks.length === 1 && small.blocks[0]!.size === 1000, 'a small file: one block')

console.log(failed.length ? `${failed.length} failed` : 'all passed')
;(globalThis as unknown as { process: { exit: (n: number) => void } }).process.exit(failed.length ? 1 : 0)
