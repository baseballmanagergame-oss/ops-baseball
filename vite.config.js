import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  // Never watch user ROMs: Windows can lock them while they're being copied, which crashes the watcher.
  server: { watch: { ignored: ['**/roms/**', '**/*.nes', '**/*.zip'] } },
})
