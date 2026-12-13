// The account's own page on its server (its sign-in password, two-step sign-in, devices, the vault password): for an app's account
// dialog to link to, rather than having forms of its own for these.
import { hub } from './app'

/** Its address (null: not connected). `part`: where on it, 'vault' for the vault password */
export const accountPage = (part?: 'vault') => (hub.state.server ? `${hub.state.server.replace(/\/$/, '')}/account${part ? `#${part}` : ''}` : null)
