// The vault's locking, alone (no server, no page): pdfcat's vault.ts (2026-12-13), made corecat's. What an app keeps on the user's server
// that the server must not be able to read (pdfcat: signatures and bookshelf files) is locked in the browser before it goes, with a
// password of the user's own: not the account's, and not a PDF's own password.
//
//   - The vault's key: 32 random bytes of its own, made a WebCrypto AES-GCM key that can't be taken out (non-extractable). It's kept
//     locked (`key`) with what the password gives: scrypt (N 2^17, r 8, p 1) of the password and a salt of 16 random bytes. So the
//     password can be changed (changePassword: the key locked anew, nothing locked with it touched). Not kept: the password is asked
//     each time something locked is opened or something is locked. A caller may keep the key for the task at hand (pdfcat: a locked
//     document open, to be saved locked again, until it's closed).
//   - 1.1.0's vaults (v 1) had the scrypt of the password as the key itself. They still open; changing the password makes one v 2,
//     with that same key kept locked, so what it locked still opens.
//   - Each thing locked: AES-256-GCM with an IV of its own (12 random bytes); what it's about (`about`: its kind, its id) bound to it
//     as additional data, so a locked thing can't be passed off as another.
//   - Whether a password is the one: a known text, locked with the key (`check`). Unlocking it is the test; the server can't make it.
//   - The salt and the check are the account's (the server's core keeps them: ./index), so the same password gives the same key in
//     every browser and every app of the account.
//   - Any password at all (not empty): its length and form are the user's to choose.
//   - Lost, the password can't be recovered, nor what was locked with it. Deleting needs no key.
import { scryptAsync } from '@noble/hashes/scrypt.js'

/** What the account keeps of the vault: nothing that opens without the password (v 1: corecat 1.1.0's, the key the password's own) */
export type VaultSetup = { v: 2; salt: string; key: Sealed; check: Sealed } | { v: 1; salt: string; check: Sealed }
/** Something locked: its IV and what came of it (base64) */
export type Sealed = { iv: string; data: string }
/** A key, for one task (or one open document): opaque, never kept by this module */
export type VaultKey = CryptoKey

const COST = { N: 2 ** 17, r: 8, p: 1, dkLen: 32 }, CHECK = 'corecat vault v1', MAGIC = new TextEncoder().encode('CCVAULT1')
const enc = new TextEncoder(), dec = new TextDecoder()
export const b64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s) }
export const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
/** (WebCrypto takes bytes over an ArrayBuffer of their own, as these are) */
const plain = (b: Uint8Array) => b as Uint8Array<ArrayBuffer>

/** What a password gives with the account's salt, as bytes (a second or so: scrypt is meant to be slow) */
const stretch = (password: string, salt: Uint8Array) => scryptAsync(enc.encode(password.normalize('NFC')), salt, COST)
/** 32 bytes made a key that can't be taken out (the bytes wiped) */
async function keyFrom(raw: Uint8Array): Promise<VaultKey> {
  try { return await crypto.subtle.importKey('raw', plain(raw), 'AES-GCM', false, ['encrypt', 'decrypt']) } finally { raw.fill(0) }
}
/** A key from a password and the account's salt */
const keyOf = async (password: string, salt: Uint8Array) => keyFrom(await stretch(password, salt))

async function seal(key: VaultKey, bytes: Uint8Array, about: string): Promise<Sealed> {
  const iv = random(12)
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(about) }, key, plain(bytes)))
  return { iv: b64(iv), data: b64(data) }
}
async function open(key: VaultKey, sealed: Sealed, about: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: plain(unb64(sealed.iv)), additionalData: enc.encode(about) }, key, plain(unb64(sealed.data))))
}

/** Thrown when the password isn't the one, or a locked thing was changed (it won't open) */
export class VaultError extends Error {}

/** The vault's own key locked with what this password gives, under a new salt: the setup's salt and key */
async function lockKey(raw: Uint8Array, password: string) {
  const salt = random(16)
  return { salt: b64(salt), key: await seal(await keyOf(password, salt), raw, 'key') }
}

/** The vault's own key, as bytes, from the password (VaultError: not the one). The caller wipes them */
async function rawKey(setup: VaultSetup, password: string): Promise<Uint8Array> {
  const salt = unb64(setup.salt)
  let raw: Uint8Array
  if (setup.v === 1) raw = await stretch(password, salt)
  else {
    try { raw = await open(await keyOf(password, salt), setup.key, 'key') } catch { throw new VaultError('wrong password') }
  }
  const key = await crypto.subtle.importKey('raw', plain(raw.slice()), 'AES-GCM', false, ['decrypt'])
  try { if (dec.decode(await open(key, setup.check, 'check')) !== CHECK) throw new Error() } catch { raw.fill(0); throw new VaultError('wrong password') }
  return raw
}

/** A new vault with this password: what the account keeps of it, and the key (for the task at hand) */
export async function create(password: string): Promise<{ setup: VaultSetup; key: VaultKey }> {
  if (!password) throw new VaultError('empty')
  const raw = random(32), locked = await lockKey(raw, password), key = await keyFrom(raw)
  return { setup: { v: 2, ...locked, check: await seal(key, enc.encode(CHECK), 'check') }, key }
}

/** The key, from the password (VaultError: not the one) */
export async function unlock(setup: VaultSetup, password: string): Promise<VaultKey> {
  return keyFrom(await rawKey(setup, password))
}

/** The vault with another password: the same key, locked with the new one (nothing locked with it changes). A v 1 vault becomes v 2.
 *  VaultError: the old one isn't the password, or the new one is empty */
export async function changePassword(setup: VaultSetup, from: string, to: string): Promise<VaultSetup> {
  if (!to) throw new VaultError('empty')
  const raw = await rawKey(setup, from)
  try { return { v: 2, ...(await lockKey(raw, to)), check: setup.check } } finally { raw.fill(0) }
}

/** Text (a signature's data, a picture) locked, for `about` (its kind and id) */
export const sealText = async (key: VaultKey, text: string, about: string) => seal(key, enc.encode(text), about)
export const openText = async (key: VaultKey, sealed: Sealed, about: string) => {
  try { return dec.decode(await open(key, sealed, about)) } catch { throw new VaultError('it does not open') }
}

/** A file's bytes locked as one blob: 'CCVAULT1', the IV, then what AES-GCM made (the file's content and its tag) */
export async function sealFile(key: VaultKey, bytes: Uint8Array, about: string): Promise<Blob> {
  const iv = random(12)
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(about) }, key, plain(bytes))
  return new Blob([MAGIC, iv, data], { type: 'application/octet-stream' })
}
export const isSealedFile = (bytes: Uint8Array) => bytes.length > MAGIC.length + 12 && MAGIC.every((b, i) => bytes[i] === b)
export async function openFile(key: VaultKey, bytes: Uint8Array, about: string): Promise<Uint8Array> {
  if (!isSealedFile(bytes)) throw new VaultError('not a locked file')
  const iv = bytes.subarray(MAGIC.length, MAGIC.length + 12), data = bytes.subarray(MAGIC.length + 12)
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: plain(iv), additionalData: enc.encode(about) }, key, plain(data))) } catch { throw new VaultError('it does not open') }
}
