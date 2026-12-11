// The demo of @corecat/ui: each component, in each app's colours (?app=pdfcat|bibcat|tabcat; none: the hub's), light or dark
// (?mode=dark). Run: npm run demo (from corecat/), then open the address it says.
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import corecatUi from '@corecat/ui/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [corecatUi(), react(), tailwindcss()],
  server: { port: 8770, strictPort: true },
})
