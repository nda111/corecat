// @corecat/ui's test page, built once (npm run test -w @corecat/ui) and opened by first_circle.py: a page whose first drawing is
// index.html's loading circle, built with corecatUi() as an app's pages are.
import tailwindcss from '@tailwindcss/vite'
import corecatUi from '@corecat/ui/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [corecatUi(), tailwindcss()],
  build: { outDir: 'dist', emptyOutDir: true },
})
