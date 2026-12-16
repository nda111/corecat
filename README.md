<p align="center"><picture>
<source media="(prefers-color-scheme: dark)" srcset="brand/corecat-dark.svg">
<img src="brand/corecat.svg" width="96" alt="">
</picture></p>

<h1 align="center">corecat</h1>

<p align="center">
The shared core of the CSW Studio apps.<br>
Accounts, sync and the bus between apps on the server; the look, the hub and the family on the page.
</p>

<p align="center">
<a href="https://hubcat.ghyeok.com/"><img src="https://img.shields.io/website?url=https%3A%2F%2Fhubcat.ghyeok.com%2F&label=hubcat.ghyeok.com&color=000000" alt="The hub"></a>
<a href="LICENSE"><img src="https://img.shields.io/github/license/nda111/corecat?color=000000" alt="Licence: AGPL-3.0"></a>
</p>

<p align="center">
<a href="https://hubcat.ghyeok.com/"><b>The hub</b></a> ·
<a href="https://github.com/nda111/hubcat"><b>hubcat</b></a> ·
<a href="https://github.com/nda111/corecat/issues">Report a problem</a>
</p>

---

corecat is what [tabcat](https://github.com/nda111/tabcat), [pdfcat](https://github.com/nda111/pdfcat),
[bibcat](https://github.com/nda111/bibcat) and [dbcat](https://github.com/nda111/dbcat) share, so a new CSW Studio app doesn't make accounts, a server, the links between apps or
its look again. It's a framework: nothing in it runs by itself. [hubcat](https://github.com/nda111/hubcat) puts it together with the
apps into one server, and into the hub at hubcat.ghyeok.com.

It's one of the CSW Studio family: [tabcat](https://github.com/nda111/tabcat) keeps your tabs,
[pdfcat](https://github.com/nda111/pdfcat) reads and edits PDFs, [bibcat](https://github.com/nda111/bibcat) keeps your papers,
[dbcat](https://github.com/nda111/dbcat) keeps your files, and
[hubcat](https://github.com/nda111/hubcat) is the server they share.

## What's in it

| | Package | What it does |
|---|---|---|
| 🖥️ | **`corecat-server`** (`server/`, Python) | One server for every app. Accounts, two-step sign-in, invitations, the admin page, backups, Tailscale. Each app's data kept the same in each of an account's browsers (sync), shares (a workspace, a collection) and their mail, and mail an app carries. Storage for the apps' files (1.6): kept once per account, any size, versions, the trash, shares and links, quotas. Each app as a plugin, with its own API, tables and answers. A hub or an app's extension connects with a token of its own (PKCE). The bus: the apps asking each other, through the server, across devices |
| 🎨 | **`@corecat/ui`** (`ui/`) | The apps' components and look (React, Tailwind, Radix), each app's colour, the fonts (Archivo, Pretendard), the icons from one drawing |
| 🔗 | **`@corecat/client`** (`client/`) | An app's page with the hub: connected once, every app connected; the server asked through the hub (the token never in the app's page), files up and down with their progress, and the server's storage (`@corecat/client/files`: cut by content, resumed); the other apps found and asked, whichever way there is (the server, another tab, an extension); sync |
| 🧩 | **`@corecat/extension`** (`extension/`) | What the apps' Chrome extensions share: family protocol 1, its part of the WXT config, connecting the server itself (`chrome.identity`), files and the bus |

How the pieces sit:

```
  pdfcat.ghyeok.com ─┐
  bibcat.ghyeok.com ─┼─ (hidden iframe) hubcat.ghyeok.com/hub ── https ──▶ the user's own server
  tabcat.ghyeok.com ─┤   @corecat/client                                   corecat-server + the apps' plugins
  dbcat.ghyeok.com ──┘   the token kept here only                          accounts, data, files, the bus
```

Apps are always opened at `*.ghyeok.com`; the server only holds accounts, data and files. Without a server, tabcat, pdfcat and bibcat
work in the browser alone; dbcat's files are on the server, so it needs one.

## Using it

- **An app's server part** is a plugin: `App(name, version, caps)`, its routes under `/api/<app>/`, its tables, its answers to the
  other apps. See the docstring of [`server/corecat/plugin.py`](server/corecat/plugin.py).
  Its pin of corecat (`corecat-server>=…` and the release's wheel in `[tool.uv.sources]`) pulls that corecat in wherever the plugin is
  installed: tried editable beside a newer server (`uv pip install -e`), it can take the server's corecat back down. Install it there
  with `--no-deps`.
  Shares: any app with `sync=True` has them; the server keeps a share's data as the app has it, its mail too (`/mail/send`, an app's
  own kind); a plugin may send that mail itself (`core.send_mail`).
- **An app's page**: [`ui/README.md`](ui/README.md) (the look: one Vite plugin, one CSS import) and
  [`client/README.md`](client/README.md) (`hub`, `family`, `createSync`).
- **An app's extension**: [`extension/README.md`](extension/README.md).
- **A product** (hubcat's `hubcat-server`) gives its name and its defaults before corecat's own, which belong to no product (named
  corecat, port 8000, Tailscale 443, no release looked up):

  ```python
  from corecat import cli, updates
  updates.configure(repo='nda111/hubcat', package='hubcat-server', version=__version__)   # its releases, for the admin page
  cli.main(name='hubcat', defaults={'port': 8123, 'tailscale_port': 10000, 'logo': LOGO, 'icon': ICON, 'preview': PREVIEW})
  ```

  The apps installed (their `corecat.apps` entry points) are found and put on it. `PREVIEW` is what a link to the server's pages
  shows in a chat app (KakaoTalk, Slack): a PNG, 1200 x 630, on white, the logo big at the left and the name beside it, made with
  `uv run python ui/icons/make.py LOGO.svg --color '#000' --preview hubcat --preview-to preview.png` (a site's `og:image` too;
  `\n` in the name makes two lines, `'Cats Save\nthe World'`).
- **Looking after it, on its own computer** (1.5.0): the product's second command (hubcat's `hubcat`). A menu in a terminal
  (whether the server runs, its versions, each app; an app turned off for a while or on again; updates; start, stop, restart and
  logs, as its installer runs it; the repairs), or one thing at a time for scripts (`status --json`, `apps off bibcat`,
  `update --check`, `restart`, `logs`). The product names its service as its installer made it:

  ```python
  from corecat import manage
  manage.main(name='hubcat', defaults={...}, services={'systemd': 'hubcat-server', 'launchd': 'com.ghyeok.hubcat-server', 'windows': 'hubcat server'})
  ```

  An app's plugin may say where its releases are (`App(..., repo='nda111/bibcat')`), for the command to tell of a newer one. An app
  can also be turned off from the admin page: its data kept, its API answering 503, gone from the apps the server tells of.
  See [`server/corecat/manage.py`](server/corecat/manage.py).
- **Moving 1.x servers in** (tabcat-server, bibcat-server): the product's command, one `--from` for each, read only:

  ```sh
  hubcat-server migrate --from tabcat ~/.tabcat --from bibcat ~/.local/share/bibcat-server --dry-run
  ```

  An account on both is made one (either password works until it signs in with one). Each app's synced data, shared
  workspaces and mail move as they were; its own tables and files (tabcat's browsers, bibcat's PDFs) through its plugin's
  `@app.from_1x`. See [`server/corecat/migrate.py`](server/corecat/migrate.py).
- **Its own site** (a domain of one's own): the server gives the hub's pages and the apps' too, each at an address of its own, all
  of one site (subdomains of one domain, or ports of one host); the apps still open at `*.ghyeok.com` as well.

  ```toml
  # config.toml (or --site-hub, --site-app tabcat=..., --hub-web; CORECAT_SITE_HUB, CORECAT_SITE_APPS, CORECAT_HUB_WEB)
  [site]
  hub = "https://hub.example.com"
  apps = { tabcat = "https://tabcat.example.com" }
  web = "/path/to/the/hub's/build"      # (the product gives it); each app's pages come with its plugin: App(..., web=...)
  ```

  A proxy (Caddy, nginx, tailscale serve) sends every address to the one server, which tells them apart by the address asked.
  The pages find their hub and the server at `/_corecat/site.json`; an app's extension reaches its pages there once the person
  allows that site (`allowSite`, a connection script). See [`server/corecat/site.py`](server/corecat/site.py).

- **Storage** (1.6.0): the apps' files on the server, of any size. Each app reaches its own space and what it made, what is handed
  to it (`grant`), and what is shared with the account through it; the files app (`App(..., drive=True)`) reaches all of the account's.
  An app's page uses [`@corecat/client/files`](client/src/files/index.ts):

  ```ts
  const files = createFiles('bibcat')
  const node = await files.upload(file, { onProgress })      // in blocks of 1-8 MB, only those the server lacks; resumable
  location.href = await files.url(node.id, { download: true })  // straight from the server, with Range, for 10 minutes
  ```

  Its API is `/api/<app>/store/...`; a signed address is `/api/core/files/blob/...`; a link opens at `/link#<token>`. Quotas (5 GB
  by default, or none), the trash, versions, a copy of the files to another folder, and moving them are on the admin page. The upkeep
  (expired uploads, the trash, old versions, unused blocks, the scrub, the copy) runs every hour. The design:
  [`server/corecat/storage/`](server/corecat/storage/).

An app takes corecat from this repository's releases: the packages' `.tgz` in its `package.json`, the server's wheel in its plugin's
`[tool.uv.sources]`. To try an unreleased corecat with the apps, `tools/stage` makes the release's four files from the branch checked out, in
`~/.cache/csw-studio/stage/corecat/<branch>/`, without changing anything in the repository.

## Working on it

Python is managed with [uv](https://docs.astral.sh/uv/); Node.js comes with it (`uv sync` in this folder puts it in `.venv`).

```sh
uv sync && export PATH=$PWD/.venv/bin:$PATH && npm install
npm run typecheck
npm run demo                 # the UI, each app's colours: http://localhost:8770/?app=pdfcat
npm run test -w @corecat/ui  # the UI in Chromium: the system's Back, long lists, the window on My files
npm run test:client          # the hub, the family, sync and storage (a file over 5 GB) in Chromium, against a server
npm run test:extension       # a test extension in Chromium: protocol 1, connecting, files, the bus

cd server && uv sync
uv run python tests/test_api.py        # accounts, admin, sync, shares, backups, fonts
uv run python tests/test_plugins.py    # apps as plugins
uv run python tests/test_connect.py    # connecting a hub or an extension: PKCE, tokens, CORS
uv run python tests/test_bus.py        # the bus
uv run python tests/test_migrate.py    # moving 1.x servers in
uv run python tests/test_store.py      # storage: blocks, the tree, versions, shares, links, quotas, the upkeep, moving it
uv run python tests/test_files.py      # storage's API: each app's, signed addresses, links, the admin's
uv run python tests/test_one_drive.py  # one drive: what apps pick and use, and their own files moved into it
uv run python tests/test_attacks.py    # what the security review found, tried again (a browser too, with Playwright there)
```

English and Korean only.

## Licence

© 2026 Yu Geunhyeok. [AGPL-3.0-only](LICENSE).

The fonts are under the SIL Open Font License 1.1 (their licences beside them, in `ui/src/fonts/`).
