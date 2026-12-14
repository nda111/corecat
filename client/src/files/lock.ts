// Files locked in the browser with the account's vault (@corecat/client/vault: its key never leaves the page), as the server's storage
// keeps them: block by block, so a locked file is resumed, deduped and read in ranges as an open one is.
//
// A locked block: 'CCBLK001', its length (4 bytes, big-endian: what follows the 12-byte IV), the IV, then what AES-GCM made of the
// block (and its tag), `about` (the app's own words for what it is, as pdfcat's 'file:<id>') bound in. Locked blocks laid end to end
// are the file as the server keeps it: read back, each is found by its length, opened, and the plain blocks make the file again.
//
// The same block of the same file is locked the same way each time (its IV made from it, with a key made from the whole file's hash
// and the vault's key): an upload cut off and begun again after a reload sends only what the server lacks. Two files never share an IV,
// so a block common to both shows nothing. (That key is made by sealing the file's hash with a fixed IV, its result never leaving the
// page: AES-GCM's rule against an IV used twice is about results someone else sees.)
import type { VaultKey } from '../vault/seal'

const MAGIC = new TextEncoder().encode('CCBLK001')
const HEAD = MAGIC.length + 4 + 12
const enc = new TextEncoder()
const bytes = (b: Uint8Array) => b as Uint8Array<ArrayBuffer>
const hexToBytes = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)))

/** The locker for one file's blocks: give each plain block, get it locked. `sha256`: the whole plain file's (hex), as cut() gives it */
export async function blockLocker(key: VaultKey, about: string, sha256: string): Promise<(block: Uint8Array) => Promise<Uint8Array>> {
  const made = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12), additionalData: enc.encode(`corecat block key|${about}`) }, key, bytes(hexToBytes(sha256))))
  const ivKey = await crypto.subtle.importKey('raw', bytes(made.slice(0, 32)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  made.fill(0)
  const ad = enc.encode(`corecat block|${about}`)
  return async (block) => {
    const iv = new Uint8Array(await crypto.subtle.sign('HMAC', ivKey, bytes(block))).slice(0, 12)
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: ad }, key, bytes(block)))
    const out = new Uint8Array(HEAD + data.length)
    out.set(MAGIC); new DataView(out.buffer).setUint32(MAGIC.length, 12 + data.length); out.set(iv, MAGIC.length + 4); out.set(data, HEAD)
    return out
  }
}

export class LockedError extends Error {}

/** A locked file's bytes, as they come (a stream: a download as it's made), opened block by block: the plain file, as a Blob.
 *  `onProgress`: bytes taken in so far. LockedError: not a locked file, another key or `about`, or changed */
export async function openBlocks(key: VaultKey, about: string, stream: ReadableStream<Uint8Array>, onProgress?: (done: number) => void): Promise<Blob> {
  const ad = enc.encode(`corecat block|${about}`)
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let buf = new Uint8Array(0), done = 0
  const take = async () => {
    for (;;) {
      if (buf.length < MAGIC.length + 4) return
      if (!MAGIC.every((b, i) => buf[i] === b)) throw new LockedError('not a locked file')
      const len = new DataView(buf.buffer, buf.byteOffset).getUint32(MAGIC.length)
      if (buf.length < MAGIC.length + 4 + len) return
      const iv = buf.subarray(MAGIC.length + 4, HEAD), data = buf.subarray(HEAD, MAGIC.length + 4 + len)
      try { parts.push(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv.slice()), additionalData: ad }, key, bytes(data.slice())))) }
      catch { throw new LockedError('it does not open') }
      buf = buf.slice(MAGIC.length + 4 + len)
    }
  }
  for (;;) {
    const { value, done: end } = await reader.read()
    if (end) break
    const joined = new Uint8Array(buf.length + value.length)
    joined.set(buf); joined.set(value, buf.length)
    buf = joined
    done += value.length
    onProgress?.(done)
    await take()
  }
  if (buf.length) throw new LockedError('cut short')
  return new Blob(parts as BlobPart[])
}
