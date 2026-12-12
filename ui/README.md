# @corecat/ui

The CSW Studio apps' shared components and look (React 19, Tailwind 4, Radix, motion), from pdfcat's and bibcat's `packages/ui` made one. The package is TypeScript source: each app's Vite compiles it.

## In an app

1. **Take it** (while working on 2.0: corecat's folder beside the app's; at release, a GitHub release file):

   ```json
   "dependencies": {
     "@corecat/ui": "file:../../corecat/ui",
     "react": "^19.3.1", "react-dom": "^19.3.1", "radix-ui": "^1.8.3", "motion": "^15.0.1", "sonner": "^2.0.8", "lucide-react": "^1.88.0"
   }
   ```

   React and the libraries that keep state of their own are the app's (peerDependencies), one copy each.

2. **Vite**: `corecatUi()` first. Without it React is loaded twice (the app's, and corecat's own beside the linked folder) and the first hook fails with *Cannot read properties of null (reading 'useState')*.

   ```ts
   import corecatUi from '@corecat/ui/vite'
   export default defineConfig({ plugins: [corecatUi(), react(), tailwindcss()] })
   ```

3. **CSS**: the look, then the app's colour.

   ```css
   @import "@corecat/ui/styles.css";
   @import "@corecat/ui/themes/pdfcat.css";   /* or bibcat, tabcat; none: the hub's neutral ink */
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

- `components/`: button, input, password-input, number-input (typed with arrows, or − number +; stepped, it rolls), rolling-number, checkbox, radio, select, choice-menu, button-menu, action-menu, context-menu, segmented, slider, color-picker, copy-box, editable-text, dialog, side-panel, shelf, scroll-area, glide-list, sortable-list, selection-frame, zoom-control, toaster, tooltips, spinner (inline, in a button or beside a word), loading (a page or a part of one on its way: a turning circle with the app's logo in it, set by `--app-logo` on :root, a whole address, see below; the same by `.corecat-loading` in index.html), fading, and the sizing helpers (grows, resizes, sizes, widest, cross-fade, changing-text)
- `lib/`: app (the app's name), press (taps, long presses, drags), swallow (the click after a menu closes from outside), scroll-feel (scrolling with give, and a thin bar of its own), thumb (that bar for a page without React), wheel-zoom and pinch-layout (zooming with the wheel and two fingers), smoothly (another language, fading in), folding, drop-line, keys, pixels, color
- `motion.ts`: the shared transitions, and whether things move: on by default whatever the system says, or as the system says (`setMotion('on' | 'system')`, from the app's settings); every part asks `stillNow()`, motion's own animations `<MotionConfig reducedMotion={useReducedMotion()}>`
- `components/drawer.tsx` (a side panel on a phone: follows the finger, Back closes it), `components/rail.tsx` (a sidebar folding to its icons), `components/choice-dialog.tsx` (one of several ways, a dangerous one asked again), `components/badge.tsx` (a count that pops and rolls)
- `lib/list.ts` (`useList`: a list picked by clicks, Shift, Ctrl/⌘, a box or keys, its things dragged themselves, see-through, within it or to another list while the others make room; Escape and they glide back; down, across or a grid; an app's own click rule (`click` as a function), what in a thing is its own control (`controls`); `useListBox`: one box across lists side by side, a board's columns), `lib/selection.ts` (what's picked, shared by lists that pick together), `lib/drag.ts` (dragging between places: the things themselves (`carry`) or a chip, a line or what it goes into lit, held over a tab it opens, what went elsewhere flies there), `lib/marquee.ts` (a box drawn to pick), `lib/leaving.ts` (going to another page: the loading circle over the whole page as the press is made; see below), `lib/back.ts` (the system's Back closes what's over the page first), `lib/scroll-feel.ts` with `axis: 'x'` (a row of tabs)
- `share/` (`@corecat/ui/share`: the sharing dialogs, mailbox, badge, chips; `ShareUiConfig.Content`: the dialogs' box, for an app that scrolls its dialogs its own way) and `first-connect/` (`@corecat/ui/first-connect`: this browser's data and the account's, put together; what was kept aside)
- `components/avatar.tsx`: someone's photo, else their letter in their own colour, soft; `components/tooltips.tsx`: every `title` in one styled tooltip (an icon, beside a side panel, by the pointer, a cut name in full: see its comment)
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

## Loading between pages

A wait between pages is shown from the press, on the page being left, never only on the page that comes:

- Going to another page (another app, a server's sign-in, the hub, `hub.connect()`): call `leaving()` from `@corecat/ui/lib/leaving`
  just before the browser goes (or `leave(url)`, which goes too). The circle covers the page at once; the browser keeps showing it
  until the next page has drawn itself. Going called off (it failed): call what `leaving()` returned. Back to the page: it's gone.
- The page that comes has `.corecat-loading` in its own `index.html`, which shows at once (no fade, no wait), so the two look like
  one. Don't hold its first drawing back (`blocking="render"` on the module script): the circle would wait for the script.
- `Loading`, drawn later inside the app (data it waits for), shows only after 0.2s, fading in; the first one takes over the page's own.
- A press that first asks something (is there a server at that address?) keeps its own small spinner while it asks; `leaving()`
  once the going starts.
- The server's own pages do the same when they send the browser to another address (`go()` in `server/corecat/pages/pages.js`).
