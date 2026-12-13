// @corecat/client/vault: what an app locks in the browser with the account's vault password before it goes to the server (./seal), the
// vault's setup kept on the account by the server's core (one for every app of the account: GET/PUT /api/core/vault, through the hub),
// and a mosaic to show what's locked by (./mosaic). The dialog asking the password: @corecat/ui/components/vault-dialog.
//
//   const setup = await vaultSetup()                     the account's (null: none yet)
//   const { key } = await makeVault('…')                 the first time: made with this password, kept on the account
//   const key = await unlock(setup, '…')                 else (VaultError: not the password)
//   const sealed = await sealText(key, text, `signature ${id}`)      locked, bound to what it's about; openText(key, sealed, …)
//   const blob = await sealFile(key, bytes, `file ${id}`)            a file; openFile(key, bytes, …), isSealedFile(bytes)
//   await resetVault(accountPassword)                    the vault password forgotten: none any more (what it locked stays locked)
import { hub, HubError } from '../app'
import { create, unlock, VaultError, type VaultKey, type VaultSetup } from './seal'

export * from './seal'
export { mosaicOf } from './mosaic'

/** Where the vault's setup is kept: the account's, on its server (serverVault), or another (a test, a demo) */
export type VaultStore = {
  /** the setup kept (null: none yet) */
  read(): Promise<VaultSetup | null>
  /** a vault made with this password, kept; one there already (made meanwhile elsewhere): that one, if the password opens it
   *  (VaultError if not) */
  make(password: string): Promise<{ setup: VaultSetup; key: VaultKey }>
  /** the vault password forgotten: the vault gone, to be made anew (`accountPassword`: the account's sign-in password, asked first);
   *  what was locked with it can never be opened again. VaultError('wrong password'): not the account's password */
  reset(accountPassword: string): Promise<void>
}

const failed = (what: string, status: number) => new HubError(undefined, `${what} (the server said ${status})`)

/** The account's vault setup, from its server (null: none yet). HubError: not connected, or not answered */
export async function vaultSetup(): Promise<VaultSetup | null> {
  const r = await hub.api('GET', '/api/core/vault')
  if (r.status !== 200) throw failed('the vault could not be read', r.status)
  return (r.body as { vault: VaultSetup | null }).vault
}

/** A new vault with this password, kept on the account. One made meanwhile (another browser, another app): that one, if this password
 *  opens it, else VaultError (the dialog then asks for that one's password) */
export async function makeVault(password: string): Promise<{ setup: VaultSetup; key: VaultKey }> {
  const made = await create(password)
  const r = await hub.api('PUT', '/api/core/vault', { vault: made.setup })
  if (r.status === 409) {
    const there = (r.body as { vault: VaultSetup }).vault
    return { setup: there, key: await unlock(there, password) }
  }
  if (r.status !== 200) throw failed('the vault could not be made', r.status)
  return made
}

/** The vault password forgotten: the account's vault taken away, with the account's own sign-in password, to be made anew. What was
 *  locked with it can never be opened again (the app may delete it). VaultError: not the account's password */
export async function resetVault(accountPassword: string): Promise<void> {
  const r = await hub.api('POST', '/api/core/vault/reset', { password: accountPassword })
  if (r.status === 403) throw new VaultError('wrong password')
  if (r.status !== 200) throw failed('the vault could not be reset', r.status)
}

/** The account's, on its server */
export const serverVault: VaultStore = { read: vaultSetup, make: makeVault, reset: resetVault }

export { VaultError }
