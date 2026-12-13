# Changelog

What changed in each release of corecat. Its four packages (`corecat-server`, `@corecat/ui`, `@corecat/client`,
`@corecat/extension`) have one version together. Each release's files (the server's wheel, the three packages' `.tgz`) are on
[GitHub Releases](https://github.com/nda111/corecat/releases).

## 1.2.3 (2026-12-13)

**@corecat/ui**
- A page's first loading circle (`.corecat-loading` straight in `#root`, in `index.html`) is in the middle of the screen, not near
  the top where `#root` has no height of its own. `corecatUi()` now puts a small style first in each page's head that draws it there
  before `styles.css` has come; `styles.css` says the same.
- It fades in as the page first draws, with no wait, and fades out as the app's first drawing takes its place. Only then does what
  came fade in, under 0.4s in all, the circle turning on from where it was. Where motion is off, it's all at once, as before.
- `lib/pages` now runs before an app's own script also when the app's script is in the head.
- Apps that set `#root > .corecat-loading { min-height: 100dvh; }` themselves (hubcat, pdfcat) may drop it after moving to this.
  It's the same rule, so keeping it meanwhile is harmless. An app's own first-paint style for the circle (tabcat's) is not needed
  any more either.

## 1.2.2 (2026-12-13)

**corecat-server**
- An app's plugin may say its pages can be framed by any page, a `file:` one too (`App(..., framed=True)`): at the server's own
  site they're then sent with no `frame-ancestors`. pdfcat's extension shows its viewer in a PDF's own tab this way, which the
  site refused before ("refused to connect"). The hub's pages, other apps' and the API are as they were.

## 1.2.1 (2026-12-13)

**@corecat/ui**
- A thing lifted for a drag keeps what's drawn on its canvases (a PDF's page showed blank).
- One with no background of its own, whose look is drawn by what's in it (a rounded page cell), is carried see-through, not on a
  square card with a square shadow.
- The count beside the pointer says what's carried: Ctrl held from the press on a thing not picked said `+0`.
- A box drawn to pick shows over a dialog (it's in the top layer), for a list in a dialog.

## 1.2.0 (2026-12-13)

**corecat-server**
- The vault password can be changed on the account page, where the account's other security settings are. You type the current
  vault password, the new one twice, and your sign-in password. Nothing locked has to be locked again, in any app. "Forgot your vault
  password?" starts the vault anew there, for every app. Both are in the security activity.
- `POST /api/core/vault/change` (the account's sign-in password, and the salt the change was made from: a 409 if it changed
  meanwhile). Only from the account page, not with a hub's token. `PUT` takes the new vaults as well as 1.1.0's.

**@corecat/client**
- A vault now has a key of its own, kept locked with what the vault password gives, so the password can change without the key
  (`changePassword`). Vaults made by 1.1.0 still open, and changing their password keeps what they locked.
- `accountPage('vault')`: the address of the account page on the account's server, for an app's account dialog to link to.

## 1.1.0 (2026-12-13)

**corecat-server**
- An account's vault: `GET` and `PUT /api/core/vault` keep the vault's salt and check, with no secret, so one vault password locks
  things for every app of the account. It's made once and never changed by the server. A hub's token may use it.
- A forgotten vault password: `POST /api/core/vault/reset`, with the account's own password, takes the vault away to be made anew.
  What was locked with it stays locked for good. It's in the security record.
- The database goes to version 4 (the account's vault). A server before 1.1.0 won't open it after; the copy kept before the change
  opens with it.

**@corecat/client**
- `@corecat/client/vault`: things locked in the browser with the account's vault password before they go to the server (scrypt and
  AES-GCM, each bound to what it's about), files and texts; the vault's setup read and made through the hub; `mosaicOf`, a picture
  shown as a few blocks of its colours beside what's locked; `resetVault` for a forgotten vault password. Taken from pdfcat.
- The hub lets an app read, make and reset the account's vault (needs the hub of this release).

**@corecat/ui**
- `vault-dialog`: the dialog asking the vault password from anywhere (`askVault()`), made the first time with it typed twice, and a
  field for a form that locks as it saves. In English and Korean.
- Lists: `onMove` is told the keys held at the drop. With `copy`, holding Ctrl shows the drop as a copy: what's carried stays where
  it is, the others make room among all, the count says +, and the copies land on the new things.
- Lists in a GlideList (`places`): a drop counts the things out of sight, and what's picked out of sight is carried too. The
  GlideList takes a list's props, its ref among them.
- Lists side by side (`area`): a drop between them goes to the nearest.
- Dragged things keep where they were seen (a GlideList's items, placed by a transform, were drawn elsewhere). Ctrl, Shift and Alt
  pressed or let go while held still count at once.

## 1.0.1 (2026-12-13)

**corecat-server**
- The admin page's "Update and restart" installs the release's own list of wheels (`requirements.txt` on the product's GitHub
  release), not a build from git, and never a package looked up by name. The new version keeps what's built into its wheels,
  such as the hub's pages, and gets exactly the apps the release was tested with.
- It also works for a server installed as a uv tool (hubcat's installers), whose Python has no pip. On Windows, where a running
  server can't be replaced, the page says to run the installer again, with the command to run.
- The package says what it is on PyPI: a description, the licence file, links to the source, the problems page and this changelog.

## 1.0.0 (2026-12-13)

The first release: the core that tabcat, pdfcat and bibcat 2.0 and hubcat 1.0 are built on, taken out of the apps' 1.x code.

**corecat-server**
- One server for every app, each app a plugin with its own API, tables and pages, and the range of corecat versions it fits.
- Accounts, two-step sign-in, invitations, the admin page, backups, Tailscale and a `<name>.local` address.
- Sync: an app's data kept the same in each of an account's browsers, and shared workspaces with their roles and mail.
- The bus: the apps asking each other through the server, across devices.
- A hub or an extension connects with a token of its own (PKCE).
- A server's own site: it can serve the hub and the apps' pages itself, at its own addresses.

**@corecat/ui**
- The apps' components and look: React, Tailwind and Radix. Each app has its own colour, and they all use the same fonts
  (Archivo, Pretendard) and icons.
- Lists, menus, dialogs, a sharing dialog, a tree picker, a sidebar that folds to its rail, toasts, tooltips, and loading.
- Loading between pages in every page built with its Vite plugin: the page being left is covered, and the page that comes fades in.

**@corecat/client**
- An app's page connects through the hub once, and every app is connected. The app's page never holds the token.
- Files go up and down with their progress. An app finds and asks the other apps by whatever way is open: the server, another tab,
  or an extension.
- Sync and shares in the browser. Signing out deletes the account's data from the browser and keeps changes not sent yet for that account.

**@corecat/extension**
- What the apps' Chrome extensions share: family protocol 1, its part of the WXT config, connecting the server itself, files, the bus,
  and a server's own site.
