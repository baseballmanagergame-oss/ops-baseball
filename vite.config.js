import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  // Never watch user ROMs: Windows can lock them while they're being copied, which crashes the watcher.
  server: { watch: { ignored: ['**/roms/**', '**/*.nes', '**/*.zip'] } },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-maskable.svg'],
      manifest: {
        name: 'O.P.S. Baseball',
        short_name: 'OPS Baseball',
        description: 'Play your own NES baseball ROM on phone or PC.',
        start_url: './',
        scope: './',
        display: 'fullscreen',
        orientation: 'any',
        background_color: '#0f3d2e',
        theme_color: '#0f3d2e',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,wasm}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        globIgnores: ['**/*.nes', '**/*.zip', 'teams/**'],
        runtimeCaching: [{
          urlPattern: /\/teams\/[^/]+\.json$/,
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'ops-teams', expiration: { maxEntries: 500 } },
        }],
      },
    }),
  ],
})
