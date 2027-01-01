import { defineConfig, devices } from '@playwright/test';

/**
 * Tests the built site as a web server would serve it: from a folder of the
 * site, with its service worker. Builds it into dist first.
 */
const PORT = 5198;
const base = `${(process.env.BASE_PATH ?? '/comic-panels').replace(/\/+$/, '')}/`;

export default defineConfig({
  testDir: './tests/site',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Desktop Chrome'],
    channel: process.env.CI ? undefined : 'msedge',
    baseURL: `http://localhost:${PORT}${base}`,
  },
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    env: { BASE_PATH: base },
    url: `http://localhost:${PORT}${base}`,
    timeout: 180_000,
  },
});
