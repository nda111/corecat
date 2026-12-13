# Changelog

What changed in each release of corecat. Its four packages (`corecat-server`, `@corecat/ui`, `@corecat/client`,
`@corecat/extension`) have one version together. Each release's files (the server's wheel, the three packages' `.tgz`) are on
[GitHub Releases](https://github.com/nda111/corecat/releases).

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
