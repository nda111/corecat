// A test extension built from @corecat/extension (as tabcat's would use it): its background answers family protocol 1, its page connects
// the user's server. Loaded unpacked into Chromium by e2e.py.
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    outDir: 'dist', emptyOutDir: true, modulePreload: false,
    rollupOptions: { input: { background: 'background.ts', page: 'page.html', bridge: 'bridge.ts', allow: 'allow.html', site: 'site.html' }, output: { entryFileNames: '[name].js', chunkFileNames: '[name].js' } },
  },
})
