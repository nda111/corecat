// The hub for an app's own browser tests: corecat's hub code (src/hub, as this package has it), built as corecat's client tests
// build it (client/test), to be served at http://hub.csw.localhost:<port> by the test. One thing differs from the real hub: it takes
// http://localhost:<any port> for the app named (where the test serves the app's pages), besides http://<app>.<anything>.localhost.
//
//   node node_modules/@corecat/client/test-hub/build.mjs --app bibcat --out /tmp/hub
//
// Its pages: hub/ (the iframe: runHub({ local: true, wait: 4000 })), connect/ (a server's address typed in #server, then Connect),
// connected/ (back from the server). Vite is the app's own (a peer here: the app builds with it anyway).
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'vite'

const { values: args } = parseArgs({ options: { app: { type: 'string' }, out: { type: 'string' } } })
if (!args.app || !/^[a-z][a-z0-9-]*$/.test(args.app) || !args.out) {
  console.error('usage: build.mjs --app <name> --out <folder>')
  process.exit(2)
}
const app = args.app
const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const LOCAL = '\0corecat-test-hub-apps'

await build({
  configFile: false,
  root: fileURLToPath(new URL('.', import.meta.url)),
  logLevel: 'warn',
  plugins: [{
    name: 'corecat-test-hub-apps',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === '../apps' && importer?.replaceAll('\\', '/').endsWith('/src/hub/index.ts')) return LOCAL
    },
    load(id) {
      if (id !== LOCAL) return
      const apps = JSON.stringify(SRC + 'apps.ts')
      return `export * from ${apps}
import { appAt as theirs } from ${apps}
export function appAt(origin, local, extra) { return theirs(origin, local, extra) ?? (local && /^http:\\/\\/localhost:\\d+$/.test(origin) ? ${JSON.stringify(app)} : null) }`
    },
  }],
  resolve: { alias: { '@hub': SRC + 'hub/index.ts' } },
  build: {
    outDir: args.out, emptyOutDir: true,
    rolldownOptions: { input: { hub: 'hub/index.html', connect: 'connect/index.html', connected: 'connected/index.html' } },
  },
})
