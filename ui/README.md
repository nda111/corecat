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

- `components/`: button, input, password-input, number-input, checkbox, radio, select, choice-menu, button-menu, action-menu, context-menu, segmented, slider, color-picker, copy-box, editable-text, dialog, side-panel, shelf, scroll-area, glide-list, sortable-list, selection-frame, zoom-control, toaster, tooltips, spinner, fading, and the sizing helpers (grows, resizes, sizes, widest, cross-fade, changing-text)
- `lib/`: app (the app's name), press (taps, long presses, drags), swallow (the click after a menu closes from outside), scroll-feel (scrolling with give, and a thin bar of its own), thumb (that bar for a page without React), wheel-zoom and pinch-layout (zooming with the wheel and two fingers), smoothly (another language, fading in), folding, drop-line, keys, pixels, color
- `motion.ts`: the shared transitions, and whether things move: on by default whatever the system says, or as the system says (`setMotion('on' | 'system')`, from the app's settings); every part asks `stillNow()`, motion's own animations `<MotionConfig reducedMotion={useReducedMotion()}>`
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
