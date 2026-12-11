import { defineConfig } from 'vite'

// base './' so the built app works from any folder (GitHub Pages: /benchmark/glasses/)
export default defineConfig({
  base: './',
  server: { host: true, port: 5173 },
  build: { target: 'es2020', outDir: 'dist' },
})
