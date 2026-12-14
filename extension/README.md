# @corecat/extension

What the CSW Studio apps' Chrome extensions share: family protocol 1 (the apps' pages asking the extension straight, when there's no
server and no tab of the app), its part of the WXT config, and connecting the user's server from the extension itself.

## Family protocol 1

```ts
// background
import { answerFamily } from '@corecat/extension/family'
answerFamily({ app: 'pdfcat', caps: ['open'], asked: async (type, message, origin) => ({ ok: true }) })

// wxt.config.ts
import { familyHooks, familyManifest } from '@corecat/extension/wxt'
manifest: ({ mode }) => ({ ...yours, ...familyManifest(mode) }),   // externally_connectable (*.ghyeok.com; localhost in test builds), hello.json
hooks: familyHooks('pdfcat', version, ['open']),                   // hello.json, made as it's built
```

The apps' pages find it with `family.find()` in `@corecat/client` (its ID is in `client/src/apps.ts`).

## Connecting the server

The extension's pages aren't the hub's site, so they can't share the hub's connection. The extension goes through the same sign-in
(PKCE) in a window of the browser's (`chrome.identity.launchWebAuthFlow`) and gets a token of its own, for its own app only. The server
takes only the apps' known extensions (its `extensions` setting: the Chrome Web Store IDs; the admin adds one built to be tried).

```ts
import { connectServer, serverApi, disconnectServer, onServerChange } from '@corecat/extension/server'
await connectServer(typedAddress, 'pdfcat')     // from a click: the server's host permission is asked then
const r = await serverApi('GET', '/api/pdfcat/...')
await serverUpload(path, blob, { type, onProgress: (loaded, total) => ... })   // a file, as it is
const { body } = await serverDownload(path, { onProgress })                   // a Blob
```

Progress is told as it goes from the extension's pages (XMLHttpRequest); its service worker has none, so there it's told once, at the end.

Its manifest needs `identity` and `storage`, and the server's host as an optional host permission (`SERVER_PERMISSIONS` in `./wxt`).

## A server's own site

At a server's own site (another domain than `*.ghyeok.com`), externally_connectable doesn't reach the extension. The person allows
that site once, from the extension's `allow.html` (the app's page opens it: `family.allow` in `@corecat/client`); the extension
then puts a connection script in that site's pages, which carries family protocol 1's messages as externally_connectable would
(`answerFamily` answers both, the page's origin checked against the sites allowed).

```ts
// wxt.config.ts: SITE_PERMISSIONS (scripting; every site optional, asked one at a time), allow.html web accessible
manifest: ({ mode }) => ({ ...yours, ...SITE_PERMISSIONS, ...familyManifest(mode, { webAccessible: ['allow.html'] }) }),
// entrypoints/corecat-bridge.content.ts
import { runBridge } from '@corecat/extension/bridge'
export default defineContentScript({ registration: 'runtime', main: () => runBridge('tabcat') })
// allow.html's button
import { allowedSites, allowSite, disallowSite, siteAsked } from '@corecat/extension/sites'
await allowSite(siteAsked()!)              // the browser asks the person; then registered, kept across restarts
await allowedSites(); await disallowSite(origin)   // listed, and taken back (the extension's settings)
// the background, at its top: the scripts put back after an update or a reload (Chrome loses those registered at run time), and
// into the allowed sites' tabs open then
import { followSites } from '@corecat/extension/sites'
followSites()
```

Merging SITE_PERMISSIONS with SERVER_PERMISSIONS: join their lists (`permissions`, `optional_host_permissions`).

## The bus

Connected, an extension is on the server's bus with its own token, as the apps' pages are through the hub: the server's news for its
app, and asking the other apps or being asked.

```ts
import { serverBus } from '@corecat/extension/bus'
const bus = serverBus({ app: 'tabcat', device })        // device: this browser's id, as the app's sync gives it
bus.on('server', (kind, data) => ...)                     // 'head' ({ app, head }: sync now), 'tabs', 'shares'...
bus.answer('open', async (body, from) => ...)             // "open these tabs here", from another device, say
await bus.ask('bibcat', 'add', { works })
```

A message may name who of the app it's for: `at: 'extension'` or `'page'`, and one `device` (pages through the hub do the same:
`peer.ask(type, body, wait, { at, device })` in `@corecat/client`).

## Testing

From corecat's folder: `npm run test:extension` (builds a test extension from `extension/test`, loads it into Chromium, and runs
`extension/test/e2e.py` against a corecat server, the sign-in window included).
