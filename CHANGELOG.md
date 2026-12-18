# Changelog

What changed in each release of corecat. Its four packages (`corecat-server`, `@corecat/ui`, `@corecat/client`,
`@corecat/extension`) have one version together. Each release's files (the server's wheel, the three packages' `.tgz`) are on
[GitHub Releases](https://github.com/nda111/corecat/releases).

## 1.8.0 (2026-12-18)

**@corecat/ui**
- `SortableTree` (`components/sortable-tree`): things in groups, and groups in groups, as a sidebar may have them.
  Each row is the app's own. They're picked as in any corecat list (a click, Ctrl and Shift, a box drawn,
  the keys, Back on a touch screen first lets go), and carried as the page's drag carries things. A drop goes into a group (the
  middle of its row, lit; held there a moment, a closed one opens), before or after a row, or, after the last in a group, as far
  out as the pointer is. Never into itself or what's in it. While one is carried, the others close up over it (and over what's in
  it, not seen meanwhile) and make room where it would go, as in any corecat list; a line in that room says how far out, after
  the last in a group. Rows that change places, by a drop or otherwise, glide there. → opens a group and goes into it; ← closes it
  and goes to its group.
  `lib/tree` keeps such a tree as a flat array: `treeOf` (children, what's shown, what's in what) and `moveIn` (a move done to it).
- `ChoiceMenu`: a choice may have `marks`, small signs at its end (a model that sees pictures, or makes them), muted, each said
  to a screen reader and told as the pointer rests on it. They're in one column down the menu (an empty place, null, keeps a sign
  in the same place in each). A choice may be `disabled`: shown, muted, not to be chosen, its marks and hint still told.
- `ButtonMenu` and `ChoiceMenu`: a finger (or a pen) opens them as a short touch is let go of, as any other button, not as it
  goes down. A touch held or moved opens nothing. The mouse and the keys open them as before.
- A menu's button pressed again while the menu fades out opens it, also when the button has an `id` of its own (it opened and shut
  at once).
- A finger lets go of what it carries where it last moved, even when the browser's pointerup carries no place of its own.
- A list with a give at its ends (`ScrollArea`) no longer pulls while a finger carries something held in it.

**@corecat/client**
- `files.upload(file, { join: true })`: if My files has a file of this content already, that one is the answer (`joined: true`) and no
  second one is made. Off by default.

**corecat-server**
- An upload may ask to join a file of the same content in My files (`join`): the account's own, open, not in the trash. Decided only
  once the whole content is there and checked, so naming a hash tells an app nothing; the app may then read that file, no more.
- A hub's page may send an app's own request headers, named `X-<app>-…` for an app that runs on the server: the
  server lets the browser send them across sites, as it does its own.

## 1.7.0 (2026-12-17)

**@corecat/ui**
- "What's new" in the sidebar's foot, right under "Install the app": a lightbulb that glows softly while there's news not yet
  opened here, and goes out once it's opened. It never opens by itself, and opens at any time. It's lit for someone who used the app
  before, and not on a browser's first visit, one with nothing of the app kept. An app gives `SideFoot` its `news`, `releases`, and
  `known` if it keeps something corecat can't see (no news: no row). `News`, and `Bulb`, `useNews` and `NewsDialog` for a page with no
  sidebar, are in `components/whats-new`. `corecatUi()` looks, in the first of each page's scripts, at what the browser had
  before the app's own code ran.
  - Its window, about 720 wide on a computer, shows the newest version's features a page each, with a picture or short video, or
    a large icon. Dots, ‹ ›, ←/→ and a swipe move between them, sliding and fading. A finger moves the page 1:1: let go past a
    third, or flicked, it goes on, else it springs back; past the first and the last it gives less the further it's pulled, and a
    move up or down stays a scroll. The last page, "Earlier", lists the versions before, and the releases' link.
  - The wheel turns its pages too, by whatever it comes from, on any screen: a notch a page; a trackpad's flick one page, never two.
    On a page that scrolls, the edges hold: what scrolls into one stops there, and a fresh push past it gives a little, stiffly,
    and goes on to the next page once pushed about three notches' worth. PageDown, PageUp and Space are as the wheel.
- `ScrollArea`'s `firm`: the same give at its ends, stiffer; what's scrolled into one stops there, with no bounce. `feelOf(el)`
  reaches a ScrollArea's feel from its scrolling element.
- Menus: a row may open a submenu (`MenuItem.items`, one level), in `ActionMenu` and `ButtonMenu`. Opened by a mouse or the keys,
  beside it (→, Enter; ← and Esc go back); opened by a finger, in its place, with a row back. `ButtonMenu` takes groups too.
- My files' menus in the apps' one order: Rename, then Move to trash alone at the end (it was "Delete"); what can't be done here
  isn't shown. On a narrow window, the sorts are in "Sort by".

`corecat-server`, `@corecat/client` and `@corecat/extension` are as in 1.6.0 (only their version changed). A server's database stays
at version 10.

## 1.6.0 (2026-12-17)

Storage for files, on the server: any size, shared between the apps and with other accounts. A new app, dbcat, is its files app.

**Please update a server on 1.5.2 or older:** this release also fixes security problems those have (see "Security" below).

**Before updating a server**
- Its database goes to version 10 at the first start (1.3.0 to 1.5.2 have 5). A server older than 1.6 doesn't open it any more. To go
  back: stop the server, put the copy made just before (`<database>.v5.bak`, beside it) in the database's place, delete the `-wal` and
  `-shm` files beside it if they're there, and start the older version. What was added or changed since the update isn't in that copy.
- An app's plugin may move its own files into the storage at that start (bibcat's PDFs and pdfcat's bookshelf do, from 2.1). The old
  files stay where they were, so they take room twice.
- Each account has 5 GB, unless the admin changes it. Files moved in by a plugin count, but aren't refused; an account over its quota
  after that can't add more until there's room, or more quota.
- Two packages more on the server, Pillow and pypdfium2, for the small pictures of files.
- The server's files become readable by its own user only, once, at the first start: its data folder, the database and its backups,
  the store, the apps' folders. Another program that read them as another user (a backup job, say) needs to run as the server's user;
  or give it access again after that start, which is then left as it is. Folders you chose yourself keep their mode.
- The first account is made at `http://localhost:<port>` on the server's computer, or at an address known for the server's
  (`public_url`, its name on the tailnet or the local network). Behind a proxy of one's own, say `public_url` first.

**corecat-server**
- Storage, at `/api/<app>/store`:
  - Uploads in blocks of 1–8 MB, each kept once for an account, so one cut off goes on where it stopped. Earlier versions (the last
    10, or 30 days' worth, whichever is more), the trash (30 days, or what the admin sets; each thing
    in it says when it goes for good, `goes`), stars, recent files, small pictures of images and PDFs, search by name, and each
    folder's size.
  - The person's files are in one place, My files. An app that picks from it (`App(picks=True)`) may see names and small pictures, and
    reads a file only once it's picked. It changes only what it made, or what was picked to be changed, and says where it uses a
    file, so that's told before the file goes to the trash. The files app (`App(drive=True)`) reaches everything.
  - Shares with other accounts, to look or to edit, with mail about it; links anyone can open, with a password and an end date if
    wanted. The one a folder is shared with isn't told the names of the folders above it.
  - Files may be locked in the browser with the vault, their names too: the server can't read them, make pictures of them or open
    them by a link.
  - Every hour the server empties the old trash, deletes what nothing uses, checks blocks for damage and copies new ones to the folder
    the admin chose.
- The admin page has Storage: each account's use and quota, the copy folder, the checks run at once, and moving the files to another
  disk while the server runs. With that disk not connected, files wait and nothing is taken for lost.
- The admin page fits a phone, its apps are cards with their logos, and the server's pages cut no long name or address short.
- A refusal by the server's guard (too many requests, say) can be read by the page that asked, rather than seem an unreachable server.
- Files are served with care: only pictures, sound, video, PDFs and texts are shown at the server's address, all else is a download,
  and none of them can run anything there. An address of a file ends at once when its share or link is taken back. In a folder shared
  to edit, only the owner locks files, and an editor moves things only within it.
- For a plugin: the hook `store_ready`; `store.ingest` to put a file in, refused if it would leave the disk under its floor
  (`DiskFull`, a 507; `store.fits` asks before, and the admin page says whose files wait); `store.hold`, room for files it keeps
  itself; `store.goes`, when a file in the trash goes for good; `corecat.served.file_answer`, how to send a person's file;
  `App(color=...)` for the look of its links' page.

**Security** (in corecat-server; 1.5.2 and older have these problems)
- Wrong passwords are slowed for each account, not only for each address they come from.
- The server's data, its database and its backups can be read by the server's own user only; other users of the same computer could.
- The first account can be made only at an address that's really the server's, so no website can make it through the browser of
  someone on that computer.
- A request that would take too much memory is refused before it's read, and one that stops coming is given up on. A lot of synced
  data no longer takes the server's memory as it's sent back, and nothing more is synced with under 256 MB of disk free.
- A server's own site no longer sends anyone on to another site.

**@corecat/client**
- `@corecat/client/files`: the storage from an app's page. Uploads with progress, signed addresses (10 minutes) read straight from the
  server, locked files, picking, using, search, versions, shares and links.
- dbcat is one of the apps. An app with a `Record<AppName, …>` of its own gives it an entry.
- Switching account with an app open in another tab no longer loses shares there, or asks the server without a pause; a browser that
  lost them has them back by itself.
- Switching straight to another account clears the one before's data first, as signing out does; a late answer to the old connection
  doesn't end the new one.
- Told of another browser's change while an older answer is still on its way, it asks again after that one; the change used to wait
  for the next look, up to a minute.
- A send that failed is tried again after 15 seconds or as the connection is back, not over and over.

**@corecat/ui**
- `@corecat/ui/drive`: My files in any app, in dbcat's colours. A list with heads to sort by, or icons; search, recent files, uploads
  by a button or dropped on it; folders made, renamed and deleted where they are, with Undo. What changes glides or fades, thousands
  of files too. Back, Alt+← and the mouse's Back go back the way one went. A slow server is said on the folder pressed, and one that
  can't be read leaves the list as it was.
  - `pickFile()` and `pickFolder()` are its dialogs. One that saves says where on its button, shows the files there (faint; pressed,
    one gives its name) and opens where the app last saved. `DriveView` is the list by itself.
  - For an app: `onRenamed`, `onTrashed`, `onRestored` on `DriveView` and `DriveHost`.
- Long lists (`LongList`, `NearList`): only what's near sight is in the page, so thousands of rows open and scroll as ten do. A row that
  comes is painted whole while its room opens, its name too.
- One sidebar for every app (`components/app-sidebar`), `NodeShareDialog` for the storage's shares, and dbcat's theme.
- The system's Back on a touch screen, of any width: closes one thing at a time, the latest first; lets go of what's picked; and
  leaves the page only with nothing open. `useBack` takes a number for folders gone into, and what it's of (`within`), so
  that in a dialog they go before it closes. A list whose picked row says what's shown (a sidebar) gives `useList` `back: false`, or
  Back never leaves the page.
- On a touch screen a dialog opens without the keyboard, a tap no longer presses what it just opened under the finger, and a swipe
  from the screen's edge is the system's, not the drawer's.
- Arrow keys in a list inside a scroller move only the pick, without the whole list jumping.
- A box drawn to pick doesn't flicker over what it passes, and Escape puts back what was picked before.
- A dialog keeps its words until it has faded out.
- `AccountDialog`: an app can put unsaved work aside first, or say no, before switching account (`onSwitch`) or disconnecting
  (`onDisconnect`).

`@corecat/extension` is as in 1.5.2.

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
