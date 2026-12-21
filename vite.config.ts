/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from "vite"
import { VitePWA } from 'vite-plugin-pwa'

// `npm run build:preview` makes a self-contained demo build (hash routes, no service worker)
// that can be opened from any static host for owner review.
export default defineConfig(({ mode }) => {
  const preview = mode === 'preview'
  return {
    base: preview ? './' : '/',
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    plugins: [
      react(),
      tailwindcss(),
      !preview &&
        VitePWA({
          registerType: 'autoUpdate',
          includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
          manifest: {
            name: 'WAN ADVERTISING HUB',
            short_name: 'WAN HUB',
            description: 'WAN ADVERTISING internal business hub',
            theme_color: '#1c1c1c',
            background_color: '#1c1c1c',
            display: 'standalone',
            start_url: '/',
            icons: [
              { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
              { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
          },
          workbox: {
            navigateFallback: '/index.html',
            // Never cache API or storage calls: data must always come from the server.
            runtimeCaching: [],
          },
        }),
    ],
    test: { environment: 'node' },
  }
})
