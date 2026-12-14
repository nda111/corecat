// The client's test pages, built once (npm run test:build), served from one port at several *.csw.localhost names (each its own origin,
// all one site, as *.ghyeok.com are): hub.* is the hub, tabcat.* / bibcat.* / pdfcat.* stand in for the apps. See e2e.py.
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    outDir: 'dist', emptyOutDir: true,
    rollupOptions: { input: { hub: 'hub/index.html', connect: 'connect/index.html', connected: 'connected/index.html', app: 'app/index.html', sync: 'sync/index.html', files: 'files/index.html' } },
  },
})
