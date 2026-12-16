# Changelog

What changed in each release of corecat. Its four packages (`corecat-server`, `@corecat/ui`, `@corecat/client`,
`@corecat/extension`) have one version together. Each release's files (the server's wheel, the three packages' `.tgz`) are on
[GitHub Releases](https://github.com/nda111/corecat/releases).

## 1.6.0 (not yet released)

Storage for the apps' files, on the server. The design: `.claude/tasks/63` and `64`. The apps need change nothing for it: bibcat's and
pdfcat's own PDFs (`/api/<app>/files`) stay as they are, and a server's data and its database backups go on as before. The database
goes to version 10 as the server first starts (a copy of it as it was is kept beside it).

**corecat-server**
- Storage (`corecat/storage/`):
  - Files of any size, kept in blocks of 1–8 MB, each kept once per account.
  - A tree for each app's space and for the person's own files; the trash (30 days); versions (the last 10, or those of the last
    30 days, whichever keeps more).
  - What an app reaches: its own space and what it made, wherever the person moved it; what is handed to it; and what's shared with
    the account through it. The files app (`App(drive=True)`) reaches all of it.
  - Shares with other accounts (viewer, editor); files locked in the browser stay locked to them.
  - Links anyone may open (an end date, a password), at `/link#<token>`.
  - Quotas: 5 GB an account by default; the admin may change it, for each account too, or have none. A floor of free disk space.
  - The change feed, and a notice on the bus at each change.
- Its API, `/api/<app>/store/...`:
  - Uploads block by block, resumed where they stopped. Starting one takes up to 32 MB of block list (a file of about 1.7 TB).
  - Signed addresses (`/api/core/files/blob/...`, 10 minutes) for the browser to read a file straight from the server with Range.
    Any page may read them (CORS), as a link's files.
  - Blocks sent and files read have their own limit (3,000 a minute per address), apart from the API's 240.
- The upkeep, every hour: expired uploads forgotten, the trash emptied, old versions pruned, unused blocks deleted (only once older
  than the database's backups reach back), blocks checked against their hashes (a damaged one put back from the copy), and new
  blocks copied to the admin's folder.
- The admin page's Storage:
  - each account's use and quota, and the defaults;
  - the folder the files are copied to;
  - the upkeep run at once;
  - moving the files to another folder, on the server's own computer. The server runs all the while; the files are checked as they
    are copied, and `store` is kept in `config.toml`.
- A link's page looks as the app the file is from: its name, logo and colour, light and dark (dbcat's, bibcat's), its source in the
  footer (`GET /api/core/links/<token>/about`; `App(color=(light, dark))` for an app outside the family). No empty room under its box.
- The admin page's Storage, from the user's first trial: each account's quota picked from the server pages' own menu; "GB" opens a
  number box at its left, from the server's default; the accounts under a heading that says what they are, in a box that scrolls.
- Stars (dbcat's favourites): an account's own, on any node it reaches (`PUT`/`DELETE …/store/{node}/star`, `GET …/store/starred`,
  the latest first; in the change feed). Lists, `get`, `shared` and `trash` say of each node `starred`, `linked` (a link that hasn't
  ended) and `shared` (with someone). The database goes to version 7 (`store_stars`).
- Who a node is shared with comes with each one's photo and colour.
- Recent (dbcat's): what an account used lately (a file opened or read through any app, one it made, changed, renamed or moved),
  the latest first (`GET …/store/recent`). The database goes to version 8 (`store_recent`).
- A file or folder shared with an account sends it mail, in the mailbox of the app it was shared through (a files app has a mailbox
  now, as an app with sync does): `{kind: 'store-share', node, name, node_kind, role}`. A role changed sends none.
- A plain file replaced by a locked version (locked in the browser) loses its plain versions: nothing readable of it stays. Its name
  is locked with it, in the same step (a locked upload with a locked name), and a plain version of a locked file brings its plain name
  back: never a moment with the content locked and the name not.
- A file's bytes (a signed address, a link) are kept by no cache (`private, no-store`) and send no referrer.
- The admin page: the apps the server hosts as cards, three to a row, each with its logo in its colour (light, dark); the number box
  of an account's quota as tall as its menu; less room above "Each account".
- An app's own files moved into the storage by its plugin (stage 3: bibcat's PDFs, pdfcat's bookshelf): `store.ingest(uid, app, path,
  name, ...)` puts a file the server has in the app's space, cut exactly as the browser cuts (`storage/chunk.py`, FastCDC: the same
  blocks, kept once), not held to the quota; the hook `@app.on('store_ready')` gives the plugin the storage once as the server starts,
  in a thread of its own.
- Small pictures (dbcat's grid): an image made small, a PDF's first page, WebP, 512 px at most each way, made by the server in the
  background after an upload and by the upkeep (none for locked files, nor videos). Each is read in a process of its own, with a
  time and memory limit, only the formats named (JPEG, PNG, GIF, WebP; PDF): what an upload may be made to do to a reader stays there.
  `Node.thumb` says there is one; `files.url(id, { thumb: true })` its signed address. `files.url(id, { preview: true })` (a look while
  going through files) isn't counted in Recent. corecat-server now needs Pillow and pypdfium2.
- One content, several nodes (hard links, the user's choice): an upload, a copy or an app's file moved in whose content the account
  has already points at that object, a node of its own in its own space (its name, folder, trash, star, shares, links); deleting one
  leaves the others; changing the content through one gives that one alone a new object; the content goes once no node points at it;
  counted once in the quota. Each of the account's file nodes says `also`: its other nodes on the same content, as far as the app
  reaches (dbcat: "also in pdfcat, bibcat").
- The database goes to version 9 (hubcat's review of the live schema): the same content one object (an account's duplicates from
  before hard links merged, their nodes and versions pointing at the oldest; the database refuses a second one); which blocks each
  object uses in rows of their own (`store_object_blocks`: GC reads them, not every object's JSON); indexes for finding references
  backwards; one plain name per folder held by the database too (a clash already there renamed "name (2)" first).
- The admin page's Storage says what's promised to the accounts (their quotas added up), between what's used and what's free, and when
  that's more than the disk has. Moving the files starts from this computer's disks (room, whether one can be unplugged or isn't there
  at start-up; one too small or not writable can't be picked). A store moved keeps a mark in its folder: its disk not connected, files
  wait (503), nothing is written to the empty mount point, and the upkeep takes nothing for damaged.
- A refusal from the server's guard (413, 429, 503) can be read by the page that asked (CORS), not seen as "not reached".
- One drive: the person's files are all in My files, and an app only points into it (`App(picks=True)`; design: `.claude/tasks/74`).
  - Such an app may look through My files (names, folders, small pictures); it reads a file once the person picks it, or it's used.
  - It says where it uses a file (`/uses`). The files app sees that, for a folder's files too, before they go to the trash. An app may
    restore a file it uses, and is told once one is gone for good.
  - New files with no folder said go to `AppData/<app>`. A file the server puts in (`ingest`) whose content is in My files already is
    that file; `replace` makes it a new version, and `about` keeps what a locked one was locked as (`store.tag` for those before).
  - What apps kept in spaces of their own moves into My files as the server starts, once the app's plugin says `picks`: the same content
    merged into the file already there (the oldest), one that two apps have into `AppData`, the rest into `AppData/<app>`. Ids, stars,
    shares, links, versions and the trash are kept; an id merged away still finds its file. The database as it was is kept beside it.
  - In My files an app deletes, renames and moves only what it made and no other app uses, whatever its plugin asks.
  - The files app's search by name (`find?everywhere=1`, the client's `files.search`): every space of the account, and what's shared
    with it, each with where it is and what may be done with it. Other apps' `find` is as it was.
  - The one a file or folder is shared with gets its `path` from what's shared down: no names of its owner's folders above that.
  - By the person's own hand, in corecat's window on My files, any file or folder of theirs is renamed, or put in the trash and back:
    calls of their own (`/{node}/by-hand`), the app's other ways held to what it made as before. `AppData` and the apps' folders in it
    stay (`fixed`). Who else uses a file is said first: of another app's uses, only how many.
- A folder says its size (`size`) in every list and by itself: the files in it at any depth as they are now, not their versions nor
  what's in the trash; an empty one 0. One query for a whole list. An app that only looks through My files isn't told (no `size`).
  Those a folder is shared with are told when something is moved out of it.
- The server's pages cut no text: a long name, username, device, address, hub or file goes on under itself, at any width. On a phone
  the admin page says when each account was last seen, and the record's device and address have a line each.

**@corecat/client**
- dbcat, the files app, is one of the apps (`APPS.dbcat`: dbcat.ghyeok.com). An app with a `Record<AppName, …>` of its own gives it
  an entry.
- `@corecat/client/files`, `createFiles(app)`:
  - `upload` cuts a file by its content (FastCDC) and sends only the blocks the server lacks, with progress; begun again, it sends
    only the rest. `seal` locks each block in the browser.
  - `url`: a signed address.
  - `star`, `starred`, `recent`; `nodeShares` (NodeShareDialog's backend).
  - Locked with the vault: `upload(file, { lock: { key, about } })` locks each block in the browser (the same block of the same file
    the same way each time: resumed uploads send only the rest), and the name; `openLocked(node, key, about)` reads it straight from
    the server and opens it block by block, fetching only from the server this browser is connected to, with no cookie, referrer,
    cache or redirect (an app's CSP lets its page reach `https:` for this); `sealName`, `openName`.
  - `spaces`: the spaces the app reaches, each its root (the files app: My files and every app's).
  - Also `list`, `mkdir`, `rename`, `move`, `copy`, `remove`, `restore`, `purge`, `versions`, `grant`, `share`, `link`, `usage`,
    `changes`.
- `files`: `find`, `pick`, `use`, `unuse`, `uses`, `usedBy`, `thumb`; a node's `path`, `in_trash`, `uses` and `about`.
- Switching account while an app is open in another tab: its shares (`createShareStreams`) let the one account go and start for the
  other. Before, they asked the server without a pause, and the shares were missing when the first account was back. A browser that
  lost them so has them back by itself.
- A late answer to a connection already replaced doesn't end the new one. A send that failed is tried again 15 seconds on, or
  as the connection is back, not at once and over and over while reads go through (the shares' list and mail: the same).
- `createSync`: switched straight to another account, the one before's data is cleared (`local.clear`), as at a sign-out, before the
  other's comes; `clear` is told whose it was. The server not answering meanwhile, nothing of the one's is taken for the other's.
- Files are locked as `drive` in every app unless it says otherwise, and what one was locked as is kept with it and in its name (`v2.`):
  any app with the vault opens it. `openLocked(node, key)` opens what dbcat and pdfcat 2.0 locked too.

**@corecat/ui**
- Long lists (`components/long-list.tsx`: `LongList`, `LongRow`; `NearList`, `useNear` for cards): what's in a row is in the page only
  near sight, its element always, so thousands are as quick as ten and all that's done with rows goes on with those out of sight.
  `useList` takes `reveal` (a LongList's `show`), and thousands can be dragged at once.
- `themes/dbcat.css`: dbcat's blue.
- The apps' one sidebar (`components/app-sidebar`: `SideHead`, `SideRow`, `SideFoot`): the same head, rows and foot in every app, the
  foot always Install the app, Mailbox, Account, Language, Settings, About (the user's order), in the same words.
- The account dialog takes `storage` ({used, quota, trashed, uploading}): for an app over the storage with no sync of its own (dbcat),
  what's kept on the server, in the sync's place.
- A dialog closing keeps its title and words as they were till it's gone (`useKept`, in `lib/kept`): the confirm fades out rather
  than going at once, NodeShareDialog keeps its name when the app has already let go of it.
- The system's Back: every `useBack` in a page is one, so the drawer's own (`<Drawer back>`) and an app's side by side share one step of
  history. Before, the drawer, shut, took back the step an app's panel had put there, and the next Back left the page (dbcat's report).
  The latest opened is closed first.
- The drawer takes a finger's pull while a menu only just closed is still in the page (it asked for any `[role=menu]`, open or not).
- ↑/↓ in a list, a grid, a tree or a menu inside a scroller (or anything marked `data-own-keys`) move only the pick: the scroller
  leaves those keys to it (they came to it first, before a React onKeyDown, and it scrolled, and bounced, at each press: pdfcat, bibcat
  and dbcat). The list keeps its pick in sight, and asks for the bounce at an end itself (`feel.bounce`).
- On a touch screen a dialog opening puts no text field in focus (Radix's first field, or a field's own autoFocus, at once or drawn
  a moment later: half a second after opening, focus no finger asked for goes back to the dialog): the keyboard stays down until the
  field is tapped (the user's word: rename and new folder too). With a mouse and keys, as before.
- The admin page laid out for a phone: no wider than the screen, a label over its value, a backup's and an account's storage rows as
  small cards, fields as wide as the card, buttons a finger's size on a touch screen.
- GlideList: an item coming into the page as the places change (out of range before: pdfcat's page grid going 1 → 2 a row on a phone)
  glides from where it was, as the ones already in it do.
- The system's Back on a touch screen lets go of what's picked in a list (`useList` holds it itself; `back: false` not to) before it
  goes anywhere: one order in every app, a menu or a dialog first, then what was opened last, then the page.
- `NodeShareDialog` (`@corecat/ui/share`): a file or folder of the storage shared, as ShareDialog looks and moves (the people found as
  a name is typed, photos, roles, rows growing in and out), at once rather than by invites; no ShareUiProvider needed. Its backend:
  `nodeShares(files, id)` from `@corecat/client/files`.
- `AccountDialog`: `onSwitch` is waited for and may say no (`false`), and `onDisconnect` is the same for disconnecting: an app puts
  what isn't saved aside first.
- How see-through what's dragged is: an app may set `--lifted-opacity` on `:root` (.6 by default).
- `@corecat/ui/drive`: My files in any app. `DriveView` (a shelf: folders, list or icons, search, recent, new folders, uploads) and the
  dialogs `pickFile()` and `pickFolder()` (with `DriveHost` once in the page), the same in every app.
- The system's Back, through Chrome's own button: the page was left with something still open, as Chrome skips a step of history added
  with no press since the last Back. So with one thing over another, and after a long press that the phone ended with `touchcancel`.
  On a touch screen `useBack` now keeps steps laid ahead in the history at any real press. With nothing open, Back leaves at once; in the first page of a tab, at the second press.
- `useBack`'s `held` may be a number, where each Back goes one back (folders gone into: how deep). `DriveView` gives its own.
- `useBack` is on for every touch screen, whatever its width and whatever `on` says: an app's `held` shouldn't ask for a narrow screen
  either. A list whose picked row says what's shown (a sidebar) gives `useList` `back: false`, or Back never leaves the page. An open
  listbox (a Select) closes with Back too.
- `Drawer`: a touch that comes down at the screen's side edges, where the system's Back is swiped in, isn't the drawer's, and one the system
  takes over (`touchcancel`) puts it back as it was. Before, that Back opened the drawer a little, and only closed it again.
  `atEdge(x)` in `lib/press`, for an app's own swipes.
- Back swiped in from the edge with a menu open closes the menu only. The finger's own touch had closed it, as a press outside does, and
  the Back after it closed the next thing too, or left the page.
- Back pressed right as the finger lifts from a tap closes what that tap opens, drawn already or a moment later; before, it left the page.
- A tap that opens something under the finger doesn't press what's there: the click the browser makes of it goes only to what the finger
  came down on. `useList` and `press()` do so themselves; an app opening on its own pointerup calls `onlyClickOn(target)` (`lib/press`).
- A box drawn to pick no longer makes the page flicker as the pointer wanders. While it's drawn `<html>` has `data-boxing`
  (`lib/marquee`: `boxing`, `useBoxing`, `startBoxing` for an app's own box), and `useSettled(value)` holds what hangs on how many are
  picked as it was at the press. What's covered shows it at once, nothing passed over is hovered, and Escape puts back what was picked
  before (`cancelled`, a selection's `unbox()`). `within`: the box stops at that element's edges.
- `ScrollArea`'s `sideways` has the slim bar along its bottom, not the browser's.
- `DriveView` shows a folder's size where the server says it.
- The window on My files (`@corecat/ui/drive`) is in dbcat's colours in every app, its menus and questions too, with dbcat's logo;
  the boxes one writes in are white. A new folder comes in the list at once, its name open to type; files and folders are renamed
  where they are (F2) and deleted (D, Delete) from the right-click menu, by keys, or a row's ⋮ on a touch screen, with Undo.
  A new folder is the first one in sight till it has its name; then, as one renamed, it glides to its place, the list scrolling
  with it where that's out of sight.
  `DriveWindow` and `DriveTitle` for an app's own dialog round a `DriveView`; `sealName` for names locked with the vault.
- `ChangingText keeps="letters"`: a name changed letter by letter. `lib/themed.ts`: a part of a page, its menus and dialogs too, in
  another app's colours.

**Tools**
- `tools/stage`: the release's four files made from the branch checked out, in `~/.cache/csw-studio/stage/corecat/<branch>/`, to try
  an unreleased corecat with the apps.

## 1.5.2 (2026-12-14)

Only the product's command changed (hubcat's `hubcat`); the apps needn't move to it.

**corecat-server**
- The command's menu: Esc or q in a submenu goes straight back. After something is shown, any key goes back, read as the menu
  reads keys: no line to type into, where arrows came out as `^[[A` and only Enter worked.
- Ctrl+C anywhere in the menu leaves it quietly, with the terminal as it was and exit 130, with no traceback. Ctrl+D at the username
  prompt goes back to the menu (hubcat's report 62).

## 1.5.1 (2026-12-14)

**@corecat/ui**
- A scroller pulled past an end by a finger gives again, as before 1.5.0 (a page at its top pulled down, a row at its start pulled
  across). 1.5.0's telling of which way a touch goes let the browser take the first few px for its own pan, after which the touch
  couldn't be held. Now a finger pushing out past the end, along the scroller's axis, is held from the first move; a touch going
  across is still let go (hubcat's report).

## 1.5.0 (2026-12-14)

From corecat's 58 and 60 (hubcat, the user's request).

**corecat-server**
- An app can be turned off for a while, and on again, by an admin: its data kept as it is, its tables untouched. While off, its
  API answers 503, it isn't among the apps the server tells of (`/api/core/hello`) nor on the bus, and its pages at the server's own
  site say so. The admin page has a switch beside each app (`PUT /api/core/admin/apps/<name>`); the security record has `app_off`
  and `app_on`. Kept in the settings, so the running server sees a change made in the database within a second, with no restart.
- `corecat.manage`: the product's command for looking after its server on its own computer (hubcat's `hubcat`). A menu in a terminal,
  moved with the arrow keys, under what's there (whether the server runs, the product's and corecat's versions, how it's installed,
  each app); or one thing for scripts: `status [--json]`, `apps [on|off APP]`, `update [--check]`, `start`, `stop`, `restart`,
  `logs`, and the repairs. Start, stop and logs as the product's installer runs it (systemd, launchd, Windows' Task Scheduler: the
  names the product gives). In English, or Korean by the system's language. It uses no package of its own.
- `App(..., repo='owner/name')`: where an app's releases are, for the command to tell of a newer one ("comes with the next release",
  or "waits for a person" for a new major).

**@corecat/ui**
- `scrollFeel`: a touch is a scroller's only if it goes along its axis (its first few px tell), so a sideways row inside a page that
  scrolls up and down, and the page, each take only their own. `inline: true`: such a row leaves the wheel's up and down to the
  page.

## 1.4.0 (2026-12-14)

From corecat's 53 to 57 (bibcat, tabcat and hubcat).

**corecat-server**
- The admin page shows the product's version (hubcat's, the one installed and updated), corecat's beside it when they differ. Its
  "Update and restart" waits for the product's version, so the page loads again as soon as the server is back, not after 90 s.
  `/api/core/server` says it as `product`; its `version` is corecat's, as before.

**@corecat/extension**
- `keepSites()` and `followSites()` (`@corecat/extension/sites`): the allowed sites' connection scripts are put back after the
  extension is updated or reloaded, or the browser starts. Chrome keeps the list and the permission but loses the scripts, so an
  allowed site stopped reaching the extension. They're put in the sites' open tabs too, and a site whose permission is gone is dropped.
  Call `followSites()` at the top of the background.

**@corecat/ui**
- The mailbox: an answered invite's buttons, or an app mail's, fade into the word ("Accepted", "Added"), the box's width gliding
  between them. A row with nothing to do takes no room.
- `AccountButton` and `MailButton` take a sidebar row's attributes (`data-tip-at`), `labelProps`, and `unstyled` (a plain button for an
  app that draws its rows). Their names are marked `data-rail-label` for `<Rail>`. `AccountDialog`'s `onSwitch` is called before
  switching account; what it gives back is called if the hub couldn't.
- A thing carried in a drag is a copy (`.corecat-lifted`) with its `data-*` and ids until it lands: said in the README, for apps' tests.

## 1.3.3 (2026-12-13)

**@corecat/ui**
- No thick ring, outline or coloured border shows on what has the focus, in corecat's parts or an app's:
  - corecat's parts no longer draw one;
  - styles.css keeps an app's own away too: its Tailwind focus rings and outlines, `border-ring`, and the browser's own outline.
  - An app's plain CSS that draws a shadow in `var(--ring)` on focus gets the usual border's grey; the app should take that rule away
    (tabcat's three).
- The keyboard's place in a menu is still its background. In a list, it's what's picked (the ring round the list's cursor is gone).

## 1.3.2 (2026-12-13)

**@corecat/ui**
- The mailbox's box glides one way as its last mail is deleted. "No mail" grows in as the rest folds away, and the room between the
  parts and between the rows folds with them, rather than jumping at the end (bibcat's 52; tabcat's mailbox too).

## 1.3.1 (2026-12-13)

**@corecat/client**
- `flatShares.route`: a root shared just now (the account's own until then, marked with its share now) goes to the account as its stub,
  where it goes, not as gone. Before, that came back from the server and took the whole share off the screen (bibcat's 51).

## 1.3.0 (2026-12-13)

From pdfcat's 2.0.0 report (44), bibcat's (48, 49, 50) and the user's feedback on bibcat 2.0.

**corecat-server**
- Shares are any app's. The server keeps a share's data as the app has it and doesn't look in it. The app says which root it is,
  with its name and symbol, as it shares it (`POST …/sync/shares`: `name`, `symbol`) and when they change
  (`PUT …/sync/shares/<id>/about`). tabcat 2.0's form (its root as `workspaces: [it]`, renamed by its `set` steps) is still read as
  before. Mail names the root as `root` (and still `workspace`). The server's words no longer say "workspace".
- An app's own mail: `POST /api/<app>/mail/send` (`to`, `body`: what it carries, the app's; `note`), in the other account's
  mailbox; answered in the app's word (`POST …/mail/<id>/answer`, `answer: 'added'`). A plugin may send it too (`core.send_mail`).
- The database moves to version 5 (`mail.body`, `mail.note`). A copy of it is kept first (`<name>.v4.bak`). A server from before
  this can't open it after.
- The bus: a hub says whose page it's in (`app`, as it signs in), and is sent only that app's messages. `sent` says how many it went
  to (`got`), so an ask that no page can answer fails at once rather than after its wait.

**@corecat/client**
- `flatShares` (`@corecat/client/share`): shares of flat data, a thing in several places at once (bibcat's references in
  collections). It says who owns what, each engine's part, and where a change made here goes. `shares(shape)` stays for a list of
  roots (tabcat's).
- The share API: `create(root, body, { name, symbol })`, `about(id, { name, symbol })`, `sendMail`, `answerMail`. `Mail` has
  `root`, and `body` and `note` for the app's own.
- `createSync`: `onFirst` may give back `LATER` to put the first-connect question off. This browser's data stays as it was, nothing
  is sent (status `'waiting'`), and it's asked again by `askAgain()` or the next start. `local.replace` and `local.apply` are told
  whether the engine is catching up (`{ catchingUp }`), so an app lights up only changes made elsewhere just now.
- `family`: an ask through the server that no page of the app can answer fails at once (`FamilyError('nobody')`). pdfcat's
  `toBibcat` then opens bibcat's tab at once rather than after 10 s.
- `@corecat/client/test-hub/build.mjs`: corecat's hub built for an app's own browser tests (pdfcat's and bibcat's copies can go).

**@corecat/ui**
- `@corecat/ui/account`: the account's button and dialog, one for every app (tabcat's, pdfcat's and bibcat's `Account.tsx` can go).
  Its photo is as big as the app's other sidebar icons (`--side-icon`, 16px by default).
- `components/confirm`: `confirm()` asked from anywhere, in `<ConfirmHost />`. The sharing dialogs, `KeptAside` and the account's
  disconnect use it unless the app gives its own (their `confirm` is optional now).
- `askFirst()` and `FirstConnectHost` (`@corecat/ui/first-connect`): the first-connect question, asked from the sync, shown once in
  the page.
- The sharing UI in the app's nouns (`ShareUiConfig.nouns`: "collection"; Korean particles fitted). The mailbox shows the app's own
  mail as the app says (`appMail`: its line, its button, its answer). `MailButton` and `MailIcon` put the badge on the icon's corner.
  `ShareButton` and `RoleChip` have all their look in share.css. `fillNodes`, `grows` and `useTimeAgo` are exported.
- Lists: a list whose element comes after its `useList` is called (in a dialog's content) takes drops. `carried(key)`: what a drag
  carries, as an app that picks its own way says, the selection left alone. A drop past a grid's last row is at its end.
- A menu fading out (closed by Escape, say) no longer takes the next press: pressed again at once, it opens again.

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
