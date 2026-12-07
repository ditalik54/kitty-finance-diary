import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const VERSION = new Date().toISOString()

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  plugins: [
    react(),
    tailwindcss(),
    viteSingleFile(),
    // version.json next to the page lets an open app notice that a newer build was published.
    { name: 'kitty-version', apply: 'build', generateBundle() { (this as unknown as { emitFile(f: object): void }).emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: VERSION }) }) } },
  ],
  build: { chunkSizeWarningLimit: 2000 },
  test: { environment: 'node' },
} as never)
