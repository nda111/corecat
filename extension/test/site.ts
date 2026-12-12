// An app's page at a server's own site (another domain than *.ghyeok.com), with @corecat/client's family: its extension reached
// through the connection script once the site's allowed. Served from dist by e2e.py at http://127.0.0.1:<port>.
import { family } from '../../client/src/family'
import { hub } from '../../client/src/app'
Object.assign(window, {
  family, hub,
  state: () => family.extension('tabcat').then((x) => x.state),
  ask: async (type: string, body: object) => { const p = await family.find('tabcat'); return p ? { via: p.via, caps: p.caps, got: await p.ask(type, body) } : null },
})
window.dispatchEvent(new Event('t'))
