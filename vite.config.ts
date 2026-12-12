import { fileURLToPath, URL } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** The folder of the site the app is served from: "/" unless BASE_PATH says otherwise. */
const base = `${(process.env.BASE_PATH ?? '').replace(/\/+$/, '')}/`;

export default defineConfig({
  base,
  // The libraries and fonts in the app ask for their licenses to come along (see the About dialog).
  build: { license: { fileName: 'licenses.txt' } },
  plugins: [
    svelte(),
    VitePWA({
      // The app asks before reloading into a new version (see src/ui/pwa.svelte.ts).
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Comic Book Panel Manager',
        short_name: 'Panels',
        description: 'Organize and lay out comic book pages.',
        theme_color: '#1b1a22',
        background_color: '#f2e9dc',
        display: 'standalone',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
        // Double-clicking a .cbpm file opens it in the installed app (Chrome and Edge).
        file_handlers: [
          {
            action: base,
            accept: { 'application/x-cbpm+zip': ['.cbpm'] },
          },
        ],
        launch_handler: { client_mode: 'focus-existing' },
      } as Record<string, unknown>,
      workbox: {
        // The app shell, workers and the bundled fonts: everything works offline.
        globPatterns: ['**/*.{js,css,html,svg,png,txt,woff,woff2,wasm}'],
        // Browsers read the WOFF2 files. Only the Latin WOFF files are used too, for SFX outlines.
        globIgnores: [
          '**/*-{latin-ext,cyrillic,cyrillic-ext,greek,greek-ext,hebrew,vietnamese,devanagari,math,symbols}-*.woff',
        ],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    alias: {
      '@core': r('./src/core'),
      '@canvas': r('./src/canvas'),
      '@ui': r('./src/ui'),
      '@services': r('./src/services'),
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
});
