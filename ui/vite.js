// The Vite plugin for an app using @corecat/ui: plugins: [corecatUi(), react(), tailwindcss()].
// The components are linked in from corecat's folder (file:../../corecat/ui), so their imports of React and the libraries that keep
// state of their own would find corecat's copies as well as the app's: two Reacts, and the first hook fails ("Cannot read properties
// of null (reading 'useState')"). Each is taken once, the app's own (resolve.dedupe).
// (@corecat/client too: the sharing UI's hub must be the app's one hub)
export const SHARED = ['react', 'react-dom', 'radix-ui', 'motion', 'sonner', 'lucide-react', '@corecat/client']

// Each of the app's pages also gets ./src/lib/pages.ts, before the app's own script (first in the head, where the app's may be too): the loading circle as the page goes to another,
// and its content fading in as it comes, with nothing for the app to do. And before it ./src/lib/before.ts (1.7.0): what the browser
// had of the site before the app's code could keep anything, for "What's new".
//
// And FIRST, a style of its own at the top of the page's head, for its first circle (index.html's `.corecat-loading`, straight in
// #root) before styles.css has come (in dev it comes with the script): in the middle of the screen, fading in as it's first drawn,
// with no wait. The same rules as styles.css's, which take over as it comes. (Motion off by the app's settings (data-motion, still
// only once the app's script has said so) and the system asking for less: no fade.)
export const FIRST = [
  'body{margin:0}',
  '#root>.corecat-loading:not(.corecat-loading-cover){display:flex;flex:1;align-items:center;justify-content:center;box-sizing:border-box;min-height:100dvh;padding:32px}',
  '#root>.corecat-loading:not(.corecat-loading-cover):not(.corecat-loading-later):not(.corecat-loading-now){animation:corecat-first-in .24s ease-out both}',
  '.corecat-loading-mark{position:relative;display:grid;place-items:center;width:80px;height:80px;color:var(--primary,currentColor)}',
  '.corecat-circle{position:absolute;inset:0;width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:1;stroke-linecap:round;animation:corecat-turn .8s linear infinite}',
  '.corecat-circle circle{opacity:.18}',
  '.corecat-loading-logo{width:42px;height:42px;background:currentColor;mask:var(--app-logo,linear-gradient(transparent,transparent)) center/contain no-repeat}',
  '@keyframes corecat-turn{to{rotate:360deg}}',
  // (the progress version: see styles.css)
  '#root>.corecat-loading-progress{flex-direction:column;gap:14px}',
  '.corecat-ring{position:absolute;inset:0;width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;rotate:-90deg}',
  '.corecat-ring-track{opacity:.18}',
  '.corecat-ring-bar{stroke-dasharray:100;stroke-dashoffset:calc(100 - 100 * var(--progress,0));opacity:clamp(0,calc(var(--progress,0) * 1000),1);transition:stroke-dashoffset .5s cubic-bezier(.22,1,.36,1)}',
  '.corecat-loading-name{display:flex;align-items:baseline;gap:6px;font-size:13px;font-weight:500}',
  '.corecat-loading-percent{display:inline-flex;opacity:.65;font-variant-numeric:tabular-nums}',
  '@keyframes corecat-first-in{from{opacity:0}}',
  '@media (prefers-reduced-motion:reduce){:root[data-motion="system"] #root>.corecat-loading{animation:none}:root[data-motion="system"] .corecat-ring-bar{transition:none}}',
].join('')

export default function corecatUi() {
  return {
    name: '@corecat/ui',
    config: () => ({ resolve: { dedupe: SHARED } }),
    transformIndexHtml: {
      order: 'pre',
      handler: () => [
        { tag: 'style', attrs: { 'data-corecat': 'first' }, children: FIRST, injectTo: 'head-prepend' },
        { tag: 'script', attrs: { type: 'module' }, children: "import '@corecat/ui/lib/before'; import '@corecat/ui/lib/pages'", injectTo: 'head-prepend' },
      ],
    },
  }
}
