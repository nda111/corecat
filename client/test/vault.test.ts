// The vault's locking (src/vault/seal.ts), alone, in Node (its WebCrypto and the same scrypt): node client/test/vault.test.ts.
// pdfcat's tests/vault.test.ts, made corecat's.
import * as vault from '../src/vault/seal.ts'

const failed: string[] = []
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed.push(what) }
const throws = async (f: () => Promise<unknown>) => { try { await f(); return false } catch (e) { return e instanceof vault.VaultError } }
const text = (b: Uint8Array) => new TextDecoder().decode(b)

const { setup, key } = await vault.create('correct horse')
check(!JSON.stringify(setup).includes('correct horse') && Object.keys(setup).sort().join() === 'check,key,salt,v' && setup.v === 2, 'what the account keeps: the salt, the key locked, the check; no password')
const name = await vault.sealText(key, '계약서.pdf', 'name f1'), file = new TextEncoder().encode('%PDF-1.7 hello')
const locked = new Uint8Array(await (await vault.sealFile(key, file, 'file f1')).arrayBuffer())
check(vault.isSealedFile(locked) && text(locked.subarray(0, 8)) === 'CCVAULT1' && !text(locked).includes('hello'), "a locked file: corecat's mark, nothing of itself shown")
check(!vault.isSealedFile(file), 'a file not locked: not taken for one')
check(await vault.openText(key, name, 'name f1') === '계약서.pdf', 'a text opens again')
check(text(await vault.openFile(key, locked, 'file f1')) === '%PDF-1.7 hello', 'a file opens again')
check(await throws(() => vault.openText(key, name, 'name f2')), "one thing's locked text can't be passed off as another's")
const changed = locked.slice(); changed[changed.length - 1]! ^= 1
check(await throws(() => vault.openFile(key, changed, 'file f1')), 'a changed file does not open')
const twice = await vault.sealText(key, '계약서.pdf', 'name f1')
check(twice.iv !== name.iv && twice.data !== name.data, 'each locked with an IV of its own')
// (the key isn't kept: the password asked again gives it, in another tab or app too (the same salt and check); a wrong one is told)
check(await throws(() => vault.unlock(setup, 'wrong horse')), 'a wrong password is told')
const again = await vault.unlock(setup, 'correct horse')
check(await vault.openText(again, name, 'name f1') === '계약서.pdf', 'the right password opens it again')
check(await vault.openText(await vault.unlock(JSON.parse(JSON.stringify(setup)), 'correct horse'), name, 'name f1') === '계약서.pdf', 'the setup as the server gives it back (JSON): the same')
const other = (await vault.create('correct horse')).key // (another vault, the same password: another salt, another key)
check(await throws(() => vault.openText(other, name, 'name f1')), "another vault's key doesn't open it")
check(await throws(() => vault.create('')), 'an empty password is refused')
check(!!(await vault.create('1')).setup, 'any password at all, however short: the person’s choice')

// the vault password changed: the same key, locked anew (what it locked still opens, with the new one only)
const moved = await vault.changePassword(setup, 'correct horse', 'battery staple')
check(moved.v === 2 && moved.salt !== setup.salt && JSON.stringify(moved.check) === JSON.stringify(setup.check), 'changed: a new salt, the key locked anew, the check as it was')
check(await vault.openText(await vault.unlock(moved, 'battery staple'), name, 'name f1') === '계약서.pdf', 'changed: what was locked before opens with the new one')
check(await throws(() => vault.unlock(moved, 'correct horse')), 'changed: the old one no longer opens it')
check(await throws(() => vault.changePassword(setup, 'wrong horse', 'x')), 'changing it: a wrong old one is told')
check(await throws(() => vault.changePassword(setup, 'correct horse', '')), 'changing it: an empty new one is refused')
// (a vault of 1.1.0 (v 1): the key the password's own. It still opens, and changing its password keeps that key)
const { scryptAsync } = await import('@noble/hashes/scrypt.js')
const salt = crypto.getRandomValues(new Uint8Array(16))
const oldRaw = await scryptAsync(new TextEncoder().encode('old one'), salt, { N: 2 ** 17, r: 8, p: 1, dkLen: 32 })
const oldKey = await crypto.subtle.importKey('raw', oldRaw, 'AES-GCM', false, ['encrypt', 'decrypt'])
const iv = crypto.getRandomValues(new Uint8Array(12))
const seal1 = async (text: string, about: string, at = crypto.getRandomValues(new Uint8Array(12))) =>
  ({ iv: vault.b64(at), data: vault.b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: at, additionalData: new TextEncoder().encode(about) }, oldKey, new TextEncoder().encode(text)))) })
const v1 = { v: 1 as const, salt: vault.b64(salt), check: await seal1('corecat vault v1', 'check', iv) }
const oldThing = await seal1('a cat', 'thing t1')
check(await vault.openText(await vault.unlock(v1, 'old one'), oldThing, 'thing t1') === 'a cat', "a 1.1.0 vault (v 1): still opens")
const v1moved = await vault.changePassword(v1, 'old one', 'new one')
check(v1moved.v === 2 && await vault.openText(await vault.unlock(v1moved, 'new one'), oldThing, 'thing t1') === 'a cat', 'its password changed: v 2, and what it locked still opens, with the new one')
check(await throws(() => vault.unlock(v1, 'not it')), 'a v 1 vault: a wrong password told')
console.log(failed.length ? `${failed.length} failed` : 'all passed')
;(globalThis as unknown as { process: { exitCode: number } }).process.exitCode = failed.length ? 1 : 0
