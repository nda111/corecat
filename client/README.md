# @corecat/client

An app's page with the hub (hubcat.ghyeok.com) and the other CSW Studio apps; and the hub's own side. TypeScript, no React.

## In an app

```ts
import { hub, family } from '@corecat/client'

const state = await hub.ready()        // the hub's iframe put in (hidden); not loaded in time: { hub: false }, "web only"
hub.on('change', (s) => ...)           // connected, disconnected, another account, the bus, a problem (s.problem)
hub.on('reset', () => ...)             // what was missed while away can't be made up: look at the data afresh
hub.connect()                          // to the hub's /connect, back here once connected
hub.switchAccount()                    // another account of that server (its page asks which), back here; the token before ends
await hub.disconnect()                 // let go of the server, for every app at once (the token ended there)

const r = await hub.api('GET', '/api/bibcat/files')   // { status, body }: this app's own /api/<app>/... only (and GET /api/core/me)
await hub.upload(`/api/bibcat/files/${sha256}`, pdfBlob, { type: 'application/pdf', onProgress: (loaded, total) => ... })   // a file, as it is
const { status, body } = await hub.download(`/api/bibcat/files/${sha256}`, { onProgress })   // body: a Blob (or the server's answer if not ok)

const bibcat = await family.find('bibcat')             // server (its plugin, or a page through the bus) → a tab of it here → its extension → null
const got = await bibcat?.ask('add', { works })
family.answer('open', async (body, from) => ({ ... }))  // what this app answers, asked any of those ways
```

- `HubError` / `FamilyError` carry a `reason`: `local-network` (the user is to allow this app to reach the server's private address: show them how), `unreachable`, `not-connected`, `refused`, `timeout`.
- Take it from corecat's GitHub release: `"@corecat/client": "https://github.com/nda111/corecat/releases/download/vX.Y.Z/corecat-client-X.Y.Z.tgz"`.

## At a server's own site

Where the page isn't at `*.ghyeok.com`, `hub.ready()` puts in the hub its server's site says (`/_corecat/site.json`, read as the
page runs: nothing to build in); with none, "web only". The hub there takes the apps that site.json names.

```ts
import { appOrigin, hubOrigin, site } from '@corecat/client'
await appOrigin('bibcat')            // where bibcat opens from here: this site's address for it, else bibcat.ghyeok.com
await family.extension('tabcat')     // { state: 'ready' | 'needs-allow' | 'none' }: 'needs-allow', installed but not allowed here
await family.allow('tabcat')         // its window asking to allow this site (from a click); then this page loaded again reaches it
```

## Sync (an app's data, the same in each of the account's browsers)

```ts
import { createSync } from '@corecat/client/sync'

const sync = createSync<Library, Change>({
  app: 'bibcat',
  local: { copy, replace, apply, empty },   // the app's data: a whole copy, in its place, changes applied in order, nothing here yet
  keep: { load, save },                     // where the engine keeps what's not sent yet (the app's IndexedDB, say)
  // stream: `sync/shares/${id}`            // a shared workspace, the same way
})
await sync.start()                          // once connected; follows the connection from then on (another account: starts over)
sync.change(change)                         // a change made here: sent (waits, kept, while the server can't be reached)
sync.on((status) => ...)                    // 'off' | 'synced' | 'sending' | 'offline' | 'waiting'
```

`local.replace` and `local.apply` are told how what they're given came (`{ catchingUp }`, 1.3.0): true while the engine begins, takes a
whole copy, or pulls what it missed after a start, a reload or a reset; false for a change made elsewhere just now, once it's up to date.
Light up only what comes when it's false (the share streams pass the same).

Before something that could lose the account's data (a browser's put in its place): `await sync.save('replace')`; then `sync.saved()`,
`sync.savedState(id)` (as `/state` had it), `sync.dropSaved(id)`, kept on the server a while. A share's engine takes `readOnly`, `onRefused`;
`onFirst(mine)` is a browser's own data meeting an account's: it gives back changes to make over the account's, or `LATER` to put
the question off (this browser's data stays as it was, nothing is sent, status `'waiting'`, until `sync.askAgain()` or the next start).
Its question is `askFirst()` / `FirstConnectHost` in `@corecat/ui/first-connect`. Shared workspaces and the mailbox: `@corecat/client/share`; data kept aside
in this browser at a first connect: `@corecat/client/aside`. What an app locks in the browser before it goes to the server, with the
account's vault password (one for every app; the server's core keeps only its salt and check): `@corecat/client/vault` (the dialog
asking it: `@corecat/ui/components/vault-dialog`). The vault password is changed, or the vault started anew, on the server's account
page; an app links there with `accountPage('vault')` rather than having a form of its own.

It's told at once when the data moves on elsewhere (the server's `head`, on the bus), sends what waited as soon as the server's back,
sends a whole copy now and then (`copyEvery`), and a browser that had data of its own before it was ever connected starts the
account with it (if the account has none yet).

## Shares

`@corecat/client/share`: the server's share API (`shareApi(app)`), one engine per share (`createShareStreams`), the shares and the
mailbox kept up to date for the page (`createShareLive`). What a share's data is like is the app's: the server keeps it as JSON and
doesn't look in it. The app says which root it is and what to call it: `create(root, body, { name, symbol })`, and `about(id, { name })`
when it's renamed (mail about it calls it so). How the account's data and the shares' are told apart:
- data that's a list of self-contained roots (tabcat's workspaces): `shares(shape)` (split.ts);
- flat data, its things changed one at a time, a thing in several places at once (bibcat's references in collections): `flatShares`
  (flat.ts). Each thing shown has one owner (the account, or a share: its mark); the account keeps a stub where each shared root goes;
  each engine's changes touch only what it owns here; `route(changes, before)` says where a change made here goes. What may move
  between owners (refused, moved, copied) is the app's rule, done before `route`.

The app's own mail: `sendMail(to, body, note)`, `answerMail(id, word)`; `MailboxDialog` shows it as the app says
(`ShareUiConfig.appMail`).

A peer found by the server (its plugin lists the cap) but answered only by its pages: `ask` fails at once with `FamilyError('nobody')`
when no page of it is open (1.3.0: the hub says whose page it's in), rather than after its wait.

## Files (the server's storage, 1.6.0)

```ts
import { createFiles } from '@corecat/client/files'

const files = createFiles('bibcat')
const node = await files.upload(file, { parent, onProgress: (stage, done, all) => ... })   // 'hash', then 'send'
const url = await files.url(node.id)                                   // for <video>, a PDF viewer, a download
await files.grant(node.id, 'pdfcat')                                   // "open in pdfcat": handed, not copied
```

- A file is cut by its content into blocks of 1–8 MB, hashed, and only the blocks the server lacks are sent, three at once, each
  tried again if it fails. Begun again after a reload, or in another tab, it sends only the rest. Memory stays the same for a file
  of any size (tested past 5 GB).
- `url` is the file's own address on the server for 10 minutes. It doesn't go through the hub, reads ranges, and needs no sign-in.
- Locked in the browser: `seal(block)` locks each block before it's hashed and sent. Give the same bytes for the same block (its
  nonce from the block itself), or a resumed upload sends everything again. `sealedName` is the name, locked.
- A name taken: `conflict: 'rename'` (the default for uploads: "name (2).pdf") or `'fail'`. A new version: `replace` and `base`
  (409 if a newer one came meanwhile).
- `join: true` (1.8.0): if My files has a file of this content already, that one is the answer, with `joined: true`, and no second one
  is made. It's one of the account's own, open and not in the trash: one the app reads already first, then the oldest. The app may read
  it, as if the person had picked it; nothing about the file changes. The content is sent all the same unless the app can already read
  it: the server never says that a file is there by its hash alone. A server before 1.8.0 makes a new file.

## The hub (hubcat's site)

```ts
import { runHub, startConnect, finishConnect, disconnect, look, serverOrigin } from '@corecat/client/hub'
runHub()                                               // /hub/: the iframe's whole script
location.href = await startConnect(serverOrigin(typed), `${location.origin}/connected/`, back)   // /connect/
const { back } = await finishConnect(location.search)  // /connected/
await disconnect()                                     // /account/
```

The token stays in the hub's storage; the app's page never sees it.

Trying an app out at another address (a tailnet port, say): `runHub({ apps: extraApps('tabcat=https://a.ts.net:10011') })`, read
from a build setting. Only for builds made to try things out, never a released one: a page at an address given there is taken
for that app, and may use the account's API of that app.

## Testing

From corecat's folder: `npm run test:client` (builds `client/test`, then `client/test/e2e.py` in Chromium against a corecat server).

An app's own browser tests use corecat's hub, built for them: `node node_modules/@corecat/client/test-hub/build.mjs --app bibcat --out
<folder>`, then served at `http://hub.csw.localhost:<port>` (it takes `http://localhost:<any port>` for the app named).

A trap: a Playwright test that routes requests (`context.route`) and waits with `time.sleep` holds every routed request up, the hub's
too, so the sync never reaches the server. Wait with `page.wait_for_timeout`.

## Signing out

When the hub says the browser is signed out (the hub answered, and no server), `createSync` forgets: the changes not sent yet are
kept under the account's id (`Kept.held`) and sent when that account signs in again (never to another), the account's data is
cleared from the page (`Local.clear`, default `replace(null)`), and what's made after is the browser's own (`onFirst` at the next
sign-in). The hub not reached (offline) isn't a sign-out. `sync.forget()` does it at once, for an app that stops its engine itself;
`createShareStreams(...).forget()` the same for the shares. The app clears its other copies (undo history, caches).
