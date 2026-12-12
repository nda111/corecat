// The family's part of an app's WXT config, in one line each (pdfcat's and bibcat's wxt.config.ts had it written out):
//
//   import { familyManifest, familyHooks } from '@corecat/extension/wxt'
//   manifest: ({ mode }) => ({ ...yours, ...familyManifest(mode) }),
//   hooks: familyHooks('pdfcat', version, ['open']),
import { FAMILY, hello } from './family'

/** externally_connectable (the apps' pages; localhost too in a test or development build), hello.json readable by any page,
 *  and `identity` (connecting a server: see server.ts) */
export function familyManifest(mode: string, more: { webAccessible?: string[] } = {}) {
  const trying = mode === 'test' || mode === 'development'
  return {
    externally_connectable: { matches: [...FAMILY, ...(trying ? ['http://localhost/*'] : [])] },
    web_accessible_resources: [{ resources: ['hello.json', ...(more.webAccessible ?? [])], matches: ['<all_urls>'] }],
  }
}

/** The permissions connecting a server takes: `identity` (its sign-in, in a window of the browser's), and the server's host, asked for
 *  as it's connected (one server, not every site) */
export const SERVER_PERMISSIONS = { permissions: ['identity', 'storage'], optional_host_permissions: ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'] }

/** The permissions a server's own site takes (see ./sites): `scripting` (its connection script, put in as the user allows a site) and
 *  every site as an optional host permission, asked one at a time as the user allows it (none asked as it's installed). With it,
 *  allow.html web accessible: familyManifest(mode, { webAccessible: ['allow.html'] }). */
export const SITE_PERMISSIONS = { permissions: ['scripting', 'storage'], optional_host_permissions: ['https://*/*', 'http://*/*'] }

/** hello.json, made as the extension's built */
export function familyHooks(app: string, version: string, caps: readonly string[] = []) {
  return {
    'build:publicAssets': (_wxt: unknown, files: { relativeDest: string; contents: string }[]) => void files.push({ relativeDest: 'hello.json', contents: JSON.stringify(hello(app, version, caps)) }),
  }
}
