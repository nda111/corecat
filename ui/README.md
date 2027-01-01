# @corecat/ui

The CSW Studio apps' shared components and look (React 19, Tailwind 4, Radix, motion), from pdfcat's and bibcat's `packages/ui` made one. The package is TypeScript source: each app's Vite compiles it.

## In an app

1. **Take it** (a file of corecat's GitHub release, `X.Y.Z` its version; `@corecat/client` the same way):

   ```json
   "dependencies": {
     "@corecat/ui": "https://github.com/nda111/corecat/releases/download/vX.Y.Z/corecat-ui-X.Y.Z.tgz",
     "react": "^19.3.1", "react-dom": "^19.3.1", "radix-ui": "^1.8.3", "motion": "^15.0.1", "sonner": "^2.0.8", "lucide-react": "^1.88.0"
   }
   ```

   React and the libraries that keep state of their own are the app's (peerDependencies), one copy each.

2. **Vite**: `corecatUi()` first. Without it React is loaded twice (the app's, and corecat's own beside the linked folder) and the first hook fails with *Cannot read properties of null (reading 'useState')*.

   ```ts
   import corecatUi from '@corecat/ui/vite'
   export default defineConfig({ plugins: [corecatUi(), react(), tailwindcss()] })
   ```

   With corecat linked from the folder beside it (`file:../../../corecat/ui`, while a version is made), corecat's own development
   packages (react, motion, vite and their types) sit in its node_modules too, and an app may pick them up twice (pdfcat found it). Keep
   one of each: `resolve.dedupe: ['react', 'react-dom', 'motion', 'radix-ui', 'sonner']` in the app's Vite config, and in its
   tsconfig `paths` mapping `react`, `react-dom` and their `@types` to the app's own node_modules. From a release file it doesn't happen.

3. **CSS**: the look, then the app's colour.

   ```css
   @import "@corecat/ui/styles.css";
   @import "@corecat/ui/themes/pdfcat.css";   /* or bibcat, tabcat, dbcat; none: the hub's neutral ink */
   ```

   `styles.css` brings Tailwind, tells it to look in the components (`@source`), and sets the colours, radii, the dark theme (`data-theme` on `<html>`, else the system's) and hover only where something hovers (`data-touch` on `<html>` for phones).

   It also brings the fonts: Archivo for Latin letters, Pretendard for Korean (`src/fonts/`, SIL OFL 1.1, their licences beside them), kept here and bundled by the app's Vite: nothing is fetched from another site, so an app's CSP can keep `font-src 'self'`.

4. **Its name**, once, before anything shows: what the components keep in the browser goes under the app's own keys, as before (a side panel's width: `pdfcat:side:<id>`).

   ```ts
   import { setApp } from '@corecat/ui/lib/app'
   setApp('pdfcat')
   ```

5. **Use them**:

   ```tsx
   import { Button } from '@corecat/ui/components/button'
   import { transitions } from '@corecat/ui/motion'
   import { scrollFeel } from '@corecat/ui/lib/scroll-feel'
   ```

## What's in it

- `components/`: button, input, password-input, number-input (typed with arrows, or − number +; stepped, it rolls), rolling-number, checkbox, radio, select, choice-menu, tree-picker (one place out of many in a tree, searched: `TreePicker` a button opening it, `TreeList` the search and list alone; headings, set in by `trail`, symbols, keys), button-menu, action-menu, context-menu, segmented, slider, color-picker, copy-box, editable-text, dialog, side-panel, rail (a sidebar folding to its rail of icons as tabcat 1.x's: its words fade, then the app's own rail layout (`useRail().shut`), what's marked `data-rail-glide` gliding there; `lib/fold` for a panel the app draws itself), shelf, scroll-area, glide-list, sortable-list, sortable-tree (things in groups, groups in groups, as a sidebar has them: picked as any list, dragged into a group, before or after a row, or a level out by the pointer's place, never into itself; ← → open and close; `lib/tree` for the app's flat array: `treeOf`, `moveIn`), selection-frame, zoom-control, toaster (short messages as tabcat 1.x's: up to three, newest at the bottom, 6s, a click puts one away; call `toast()` from sonner; kept above an element marked `data-corecat-toasts-above`, such as a chat's field, or `bottom` px up), tooltips, spinner (inline, in a button or beside a word), loading (a page or a part of one on its way: a turning circle with the app's logo in it, set by `--app-logo` on :root, a whole address, see below; the same by `.corecat-loading` in index.html), vault-dialog (the account's vault password, asked from anywhere by `askVault()`, made the first time; `useVaultField` and `VaultField` for a form that locks as it saves; always "vault password", never a bare "password"; see `@corecat/client/vault`), fading, and the sizing helpers (grows, resizes, sizes, widest, cross-fade, changing-text: in pieces only while it changes, then its plain text again)
- `lib/`: app (the app's name), press (taps, long presses, drags), swallow (the click after a menu closes from outside; a menu already fading out takes no press, so it can be opened again at once), scroll-feel (scrolling with give, and a thin bar of its own), thumb (that bar for a page without React), wheel-zoom and pinch-layout (zooming with the wheel and two fingers), smoothly (another language, fading in), folding, drop-line, keys, pixels, color
- `motion.ts`: the shared transitions, and whether things move: on by default whatever the system says, or as the system says (`setMotion('on' | 'system')`, from the app's settings); every part asks `stillNow()`, motion's own animations `<MotionConfig reducedMotion={useReducedMotion()}>`
- `components/app-sidebar.tsx` (`SideHead`, `SideRow`, `SideFoot`, `SIDE_ROW`): the apps' one sidebar (decided 2026-12-14). The head: the
  logo 28px and the name 18px bold, both in the app's colour, 8px apart. Rows 36px, 16px icons, muted, lit where the app is. The foot
  in one order with the same words in every app: Install the app, What's new, Mailbox, Account, Language, Settings, About ("About",
  never "About <app>"); what an app hasn't is left out, the rest keeps the order. MailButton and AccountButton take `className={SIDE_ROW}`.
- `components/whats-new.tsx` (`News`, 1.7.0): what `SideFoot`'s `news` takes. Each version has a date and 3–5 features, each with
  its words in both languages and a `picture` (16:10, made at 800×500; .webp under ~150 KB, or a silent .webm under ~600 KB) or an
  `icon`. Its lightbulb glows while the newest version is newer than the newest seen in this browser (localStorage, per app), and
  goes out when its window is opened. Nothing opens by itself. The window pages through the newest version's features, then "Earlier".
  A browser's first visit (nothing of the site kept in it: no localStorage, no IndexedDB, nothing the app's `known` says) isn't lit;
  someone who used the app before is. `Bulb`, `useNews` and `NewsDialog` serve a page with no sidebar (hubcat's site).
  What the browser had is looked at before any of the app's code runs: `corecatUi()` has `lib/before` in the first of each page's
  scripts, so what the app and corecat's client keep as they load doesn't count.
- `components/drawer.tsx` (a side panel on a phone: follows the finger, Back closes it), `components/rail.tsx` (a sidebar folding to its icons), `components/choice-dialog.tsx` (one of several ways, a dangerous one asked again), `components/badge.tsx` (a count that pops and rolls)
- `components/long-list.tsx` (`LongList`, `LongRow`: a list of thousands as quick as ten, for any list that may pass a hundred. Each row keeps one light element in the page (its shell, as high as it was last seen), what's in it only near sight; so boxes, drags, drops, `scrollIntoView`, the browser's keeping of the place and a screen reader's count go on with rows out of sight. It does the rows' coming, going and gliding itself, in place of `AnimatePresence` and motion's `layout`; `still` while a drag is on. `far`: what a shell has while its content is out (role, `aria-label`, what the app looks rows up by). Its ref: `show(key)`, `meeting(box)`, `place(key)`, `across()`. A row keeps its content while focused, pressed, carried or with a menu open. What's in a row should be a memo component, and what's picked read in it (`createSelection`'s `useHas`), not by drawing the list again. `overflow-clip` on the rows, not `overflow-hidden` (which makes each a scrolling area of its own). The browser's own Ctrl+F finds only rows near sight. For cards of which only the body is left out: `NearList`, `useNear`. `test/long.py`)
- `lib/list.ts` (`useList`: a list picked by clicks, Shift, Ctrl/⌘, a box or keys, its things dragged themselves, see-through (`--lifted-opacity` on `:root`, .6 by default), within it or to another list while the others make room; Escape and they glide back; down, across or a grid; an app's own click rule (`click` as a function), what in a thing is its own control (`controls`); `onMove` told the keys held at the drop, and with `copy` Ctrl shows it as a copy (the things stay, the count says +); `places` for a list with only some things in the page (a GlideList's items, which it takes as its props); `area` for lists side by side, a drop between them going to the nearest; a grid's drop past its last row is at its end; `carried(key)` for an app that picks its own way (what a drag from a thing carries, the selection left alone); a list may come into the page after its useList is called (in a dialog's content); `useListBox`: one box across lists side by side, a board's columns), `lib/selection.ts` (what's picked, shared by lists that pick together), `lib/drag.ts` (dragging between places: the things themselves (`carry`) or a chip, a line or what it goes into lit, held over a tab it opens, what went elsewhere flies there; a thing carried is a copy of it (`.corecat-lifted`), its `data-*` and ids kept, there until it has landed: an app's tests or queries counting its things leave `.corecat-lifted` out), `lib/marquee.ts` (a box drawn to pick; while it's drawn only it and what it covers change: an app hangs its bars, panels, check boxes and dimming on `useSettled(picked.size)` or `html:not([data-boxing])`, and a box of its own says so with `startBoxing()`), `lib/leaving.ts` (going to another page: the loading circle over the whole page as the press is made; see below), `lib/back.ts` (the system's Back closes what's over the page first; every `useBack` in a page is one, the drawer's own and the app's side by side sharing one step of history, the latest opened closed first; on for any touch screen whatever `on` says, so `held` shouldn't ask for a narrow one; Back takes steps laid ahead in the history at a real press (Chrome's own button skips one added without); an app writing over `history.state` keeps what's in it (`history.replaceState(history.state, …)`). An app's own Escape handler leaves an Escape that's `defaultPrevented`, or a menu's, alone. Test it through an extension's `tabs.goBack`, as `test/back.py` does: Playwright's `go_back` and `evaluate` hide what a phone does. A page asking whether a menu is open asks `[role=menu][data-state=open]`: a menu just closed may still be in the page a moment, `data-state=closed`), `lib/scroll-feel.ts` with `axis: 'x'` (a row of tabs; `inline: true` for a sideways row inside a page that scrolls up and down: the wheel's up and down are the page's. A touch is any scroll-feel's only if it goes along its axis)
- `drive/` (`@corecat/ui/drive`: My files in any app). `<DriveHost files={createFiles(app)} lang nameOf />` once in the page; then `pickFile({ type, several, mode, start })` gives the nodes picked (the app may read them from then on) or null, and `pickFolder({ name, start: ['AppData', 'bibcat', 'PDFs'] })` gives `{ folder, name, replace, locked, upload }` or null (`lock: true`: "Lock with my vault" offered; the app locks it as `locked` says): `files.upload(blob, to.upload)` puts it there, or makes it a new version of the file of that name if the person said so. To move things: `pickFolder({ ok: 'Move', exclude: new Set(ids), not: parentId })`, no `name`. `<DriveView files lang type onOpen menu />` is the shelf itself; give it a height. `nameOf(node)`: a locked name, opened. The small pictures come through the hub as blobs: no change to an app's CSP. The window is in dbcat's blue whichever app opens it, menus and questions too: an app with a dialog of its own round a DriveView uses `DriveWindow` for its DialogContent and `DriveTitle` for its DialogTitle (the app's own buttons in it are then blue too). In it the person makes a folder (in the list at once, its name open; on the server only once it's kept), renames (F2) and deletes (D, Delete: to the trash, asked first if it's used elsewhere, with Undo), after the app's own `menu`; `edits={false}`: none of that. `sealName(node, name)` (DriveHost's too) locks a new name for one whose name is locked; without it those keep theirs. These go by `files.byHand`, calls for this window alone: an app's own code uses `rename`/`remove`, which the server holds to the files it made. What changes in it glides or fades (`components/long-list`, so thousands of files too); Back (a phone's, Alt+←, the mouse's) goes back the way one went in it, then closes the dialog; where something's saved (`name`), the files there are seen, faint, and with no `start` it opens where the app last saved. `onRenamed`, `onTrashed`, `onRestored` (DriveHost's too): what the person did to files the app shows. `ui/test/drive.py`, `ui/test/drive_window.py` (filmed).
- `share/` (`@corecat/ui/share`: the sharing dialogs, mailbox, badge, chips; `ShareUiConfig.Content`: the dialogs' box, for an app that scrolls its dialogs its own way; `nouns`: what's shared in the app's words, "collection", with Korean particles fitted; `appMail`: how the app's own mail reads and what its button does; `MailButton`/`MailIcon`: the mailbox's icon with its badge on its corner, the same in every app; `ShareButton` and `RoleChip` look and move the same wherever they're put: beside a root's name, in a row with it (`display: flex; align-items: center`); keep `ShareDialog` and `MailboxDialog` mounted and set `open={false}`, or they close without their animation) and `first-connect/` (`@corecat/ui/first-connect`: this browser's data and the account's, put together (`askFirst()`, `FirstConnectHost` once in the page); what was kept aside)
- `account/` (`@corecat/ui/account`: the account's button and dialog, the same in every app: who, which server, the sync, why the server can't be reached, the vault password, switching account, disconnecting. The app gives its words for what connecting gives, its logo, its view of the hub (`conn`) and what it keeps aside (children). Its icon, and the mailbox's, are as big as the app's other sidebar icons: `--side-icon`, 16px by default. `AccountButton` and `MailButton` take a row's attributes (`data-tip-at`, say), `labelProps`, and `unstyled` for an app that draws its rows itself; their names are `data-rail-label` for `<Rail>`. `onSwitch` is called before switching account, what it gives back if the hub couldn't) and `components/confirm.tsx` (`confirm()` asked from anywhere, in `<ConfirmHost />` once in the page: the sharing dialogs, KeptAside and the account's disconnect use it unless the app gives its own)
- `components/avatar.tsx`: someone's photo, else their letter in their own colour, soft; `components/tooltips.tsx`: every `title` in one styled tooltip (an icon, beside a side panel, by the pointer, a cut name in full: see its comment)
- `ask/` (`@corecat/ui/ask`, 1.11.0: `AskBox`, asking askcat from an app's page, with `@corecat/client`'s `createAsk`; 1.12.0:
  cards with views, a model's questions and `AskView` (`view.tsx`), `placement="panel"`, `chat`, `quick`, `prepare`, `refs`, a run's steps with Undo and Redo).
  `<AskBox app="pdfcat" context={parts} lang placement="inline" | "popover" anchor={rect} onClose />`. It is askcat's wherever it
  is: askcat's cornflower (`--ask-surface` #6495ed, `--ask-ink` #4a72d8; lighter in the dark) and its mark, not the app's colour.
  The context as chips (× takes one out); Enter asks, Shift+Enter a new line, nothing while a Korean word is composed; Esc stops an
  answer being written, else closes it. A change askcat wants to make shows as a card (Allow, Don't allow), every time: the box never
  lets one be done by itself, nor "for this chat". No askcat on the server, or turned off: nothing drawn. `ui/test/ask_box.py`.
  1.13.0: `CommandWindow` (`command.tsx`), askcat in every app, one design (as the user picked of the drafts: a small chat, the cat's
  face at its head, the question a bubble and the answer beside the face, the scope's chips over one large field with Attach, the
  model (`ask.models()`, kept per app and `account`; one: its name; none: no chip) and Send; a card in it with a switch per row; the
  system's Back on a touch screen closes its menu, the window, a card (tucked into the bubble) in turn, and opening it there puts no
  keyboard up): askcat's cat (`AskCat`, `cat.tsx`, always askcat's
  colours, holding the app's thing: `item={{ at: 'paws' | 'head', svg, paws? }}` in its 120×140 box) sitting at the bottom right;
  a click or ⌘K / Ctrl+K (not in a field, nor when the page took the key, nor over a dialog; a plain K is the page's) opens a box in
  the upper third (a sheet on a phone) with `scope()`'s chips (called each time it opens; a scope's context is by default a
  `scope` part, a reference, not the contents), `suggestions(scope)` and the commands asked before (the person's words only, per
  app and `account`; `forgetRecentCommands()` on signing out). Asked, the box flies into the cat, its face and bubble following
  `doing` (`kind`: think, read, search, write, change); a card grows out of the bubble, `preview(card, answer)` marking in the page
  what it would change (card: app, tool, args, marks, view; called again as the ticks change; returns the function clearing the
  marks). Done: an answer in words opens the box with it; a step, Done and its Undo in the bubble. `openCommand({ scope, prompt })`
  from the page's own code. `pinned` (pdfcat's reader): open at the right, no dimming, `--corecat-ask-pinned-width` on the root and
  `onPlace`. Where the cat sits: `--corecat-cat-right`, `--corecat-cat-bottom` (or `place`). Questions are asked `keep: false`;
  "Continue in askcat" keeps one first. `useAskRun` is the box's machinery, shared by both. AskView's `changes` block: many things ×
  their fields, was → now, a tick for each and for a row, or a row's own choice (merge, keep…). Also: `closeCommand()`, `onOpen`,
  `said` and a chat's earlier turns, `keep` (pdfcat's reader keeps its chat per PDF), a suggestion's `shown` (the words shown as
  asked; `prompt` what's sent), suggestions after an answer when pinned, Attach (`attach`: from My files where the page has a
  DriveHost, else from the computer, put in the app's own place first), a run's `files` with Download, a card's `lasting` line,
  `shortcutIn="fields"` (⌘K from the page's own fields too: else a field calls `openCommand()` from its own key handler),
  `onContinue(chat)` (askcat's own page goes to the chat itself).
  `ui/test/command.py`.
- `markdown/` (`@corecat/ui/markdown`, 1.11.0: `Markdown`, an answer drawn: GitHub's Markdown, maths by KaTeX (its fonts with the
  page), Korean emphasis; `writing` lets it out at a steady pace). No raw HTML, no pictures (shown as their words), links only http(s)
  and mailto, opened apart. AskBox loads it once the box is ready to be asked (a chunk of its own), so an app with no box carries none.
- `themes/`: each app's colour
- `icons/make.py`: an app's icons from one drawing, all the apps' the same size (see its docstring)

## Working on it

From corecat's folder: `uv sync` (Node.js and Playwright, in `.venv`), then with `.venv/bin` on the `PATH`:

```sh
npm install
npm run typecheck
npm run demo            # the demo at http://localhost:8770/?app=pdfcat (bibcat, tabcat; none: the hub) and &mode=dark
```

English and Korean only.

## The logo in `Loading`

`--app-logo` must hold a whole address. A relative `url()` in a custom property is resolved where it's *used* (`@corecat/ui/styles.css`,
under `assets/` once built), not where it's set, and Vite moves an inline `<style>` of `index.html` into `assets/` too. So an app sets
it from a one-line classic script in `index.html`'s `<head>`, before anything is drawn (the path is the app's own, from the page's
address; a page in a folder gives it from the root, `'/logo.svg'`):

```html
<script>document.documentElement.style.setProperty('--app-logo', 'url("' + new URL('icons/logo.svg', document.baseURI) + '")')</script>
```

## Loading with progress

`Loading` comes in two versions; an app picks one each time. Without `progress` it's the turning circle. With `progress` (0 to 1) a ring
fills from the top, clockwise, easing to each new value over a see-through track, and below it the app's name and the per cent, each digit
turning as a dial's: `<Loading progress={got / size} name="pdfcat" />`. `name` falls back to `<meta name="application-name">`. It's a
`progressbar` for a screen reader (`aria-valuenow`, the per cent). It counts down as well as up, but it's meant to go one way: an app with
several steps makes them one progress (downloading 0 to .6, reading .6 to .9...). The 0.2s before it shows, and the fades, are as ever.

In `index.html`, for the first screen (a script updates `--progress` and the per cent until the app takes over):

```html
<div id="root"><div class="corecat-loading corecat-loading-progress" role="progressbar" aria-label="Loading" style="--progress: 0">
  <span class="corecat-loading-mark"><svg viewBox="0 0 24 24" class="corecat-ring"><circle cx="12" cy="12" r="11" class="corecat-ring-track"/>
    <circle cx="12" cy="12" r="11" pathLength="100" class="corecat-ring-bar"/></svg><i class="corecat-loading-logo"></i></span>
  <span class="corecat-loading-name"><span>pdfcat</span><span class="corecat-loading-percent">0%</span></span></div></div>
```

`RollingNumber` has `by="digit"` for that per cent: each digit its own wheel.
A test reads how far it is from `aria-valuenow`, never the per cent's text: each wheel holds the digits it's turning between, so
its `textContent` is several numbers run together.

## Focus

Nothing draws a ring, an outline or a coloured border round what has the focus, in any app (styles.css takes them away, an app's
Tailwind `focus-visible:ring-…`, `focus:outline-…` and `border-ring` too). Don't add one; a menu shows where the keyboard is by its
item's background.

## Loading between pages

Done by corecat in every page of an app that builds with `corecatUi()` (vite.js puts `lib/pages.ts` in each `index.html`); the app
has nothing to add:
- **Leaving**: as the page starts going to another document (a link, `location.assign`, a reload, `hub.connect()`; the browser's
  Navigation API tells), the loading circle covers it until the next page draws: at once to another site, after 150ms within the
  same site (the browser's own fade between the site's pages, `@view-transition` in styles.css, comes first). Not for a `#`, a
  router's own move or a download. Still there after 20s (the going called off, a 204): taken away. Where the Navigation API isn't,
  only where the app calls `leaving()` (`lib/leaving.ts`) itself, which stays usable (a press that first asks something: its own
  small spinner while it asks).
- **Coming**: a page drawn whole at once fades in as it's first drawn. A page whose first drawing is its circle (`.corecat-loading`
  straight in `#root` in `index.html`) shows it from its first drawing, in the middle of the screen, fading in (0.24s, no wait), by a
  style `corecatUi()` puts first in the page's head, so before styles.css comes. When the app draws in its place, the circle fades
  out and then what took its place fades in, under 0.4s in all (the first `Loading` drawn takes over from it, as it is, and fades out
  the same when it goes). Not after the browser's fade between the site's pages, nor where motion is off. Don't hold a circle page's
  first drawing back (`blocking="render"`), and don't give `#root > .corecat-loading` a height of your own.
- `Loading` drawn later inside the app (data it waits for) shows only after 0.2s, fading in. `corecat-arrive` fades in one box of
  the app's own as it's first drawn, if it wants one more.
