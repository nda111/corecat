// The Vite plugin for an app using @corecat/ui: plugins: [corecatUi(), react(), tailwindcss()].
// The components are linked in from corecat's folder (file:../../corecat/ui), so their imports of React and the libraries that keep
// state of their own would find corecat's copies as well as the app's: two Reacts, and the first hook fails ("Cannot read properties
// of null (reading 'useState')"). Each is taken once, the app's own (resolve.dedupe).
// (@corecat/client too: the sharing UI's hub must be the app's one hub)
export const SHARED = ['react', 'react-dom', 'radix-ui', 'motion', 'sonner', 'lucide-react', '@corecat/client']

export default function corecatUi() {
  return {
    name: '@corecat/ui',
    config: () => ({ resolve: { dedupe: SHARED } }),
  }
}
