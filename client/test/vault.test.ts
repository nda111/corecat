// The vault's locking (src/vault/seal.ts), alone, in Node (its WebCrypto and the same scrypt): node client/test/vault.test.ts.
// pdfcat's tests/vault.test.ts, made corecat's.
import * as vault from '../src/vault/seal.ts'

const failed: string[] = []
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failed.push(what) }
const throws = async (f: () => Promise<unknown>) => { try { await f(); return false } catch (e) { return e instanceof vault.VaultError } }
const text = (b: Uint8Array) => new TextDecoder().decode(b)

const { setup, key } = await vault.create('correct horse')
check(!JSON.stringify(setup).includes('correct horse') && Object.keys(setup).sort().join() === 'check,salt,v', 'what the account keeps: the salt and the check, no password, no key')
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
console.log(failed.length ? `${failed.length} failed` : 'all passed')
;(globalThis as unknown as { process: { exitCode: number } }).process.exitCode = failed.length ? 1 : 0
