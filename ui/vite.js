// The Vite plugin for an app using @corecat/ui: plugins: [corecatUi(), react(), tailwindcss()].
// The components are linked in from corecat's folder (file:../../corecat/ui), so their imports of React and the libraries that keep
// state of their own would find corecat's copies as well as the app's: two Reacts, and the first hook fails ("Cannot read properties
// of null (reading 'useState')"). Each is taken once, the app's own (resolve.dedupe).
// (@corecat/client too: the sharing UI's hub must be the app's one hub)
export const SHARED = ['react', 'react-dom', 'radix-ui', 'motion', 'sonner', 'lucide-react', '@corecat/client']

// Each of the app's pages also gets ./src/lib/pages.ts, before the app's own script: the loading circle as the page goes to another,
// and its content fading in as it comes, with nothing for the app to do.
export default function corecatUi() {
  return {
    name: '@corecat/ui',
    config: () => ({ resolve: { dedupe: SHARED } }),
    transformIndexHtml: {
      order: 'pre',
      handler: () => [{ tag: 'script', attrs: { type: 'module' }, children: "import '@corecat/ui/lib/pages'", injectTo: 'head' }],
    },
  }
}
