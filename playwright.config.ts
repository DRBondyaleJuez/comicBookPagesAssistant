import { defineConfig, devices } from '@playwright/test';

const PORT = 5199;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  expect: {
    // How far a pixel's color may be off: text edges differ a little between browser versions.
    toMatchSnapshot: { threshold: 0.15 },
  },
  snapshotPathTemplate: './tests/visual/baselines/{arg}{ext}',
  projects: [
    {
      name: 'chromium',
      // Locally, use the Edge that ships with Windows so no browser download is needed.
      // In CI, run `npx playwright install chromium` first.
      use: { ...devices['Desktop Chrome'], channel: process.env.CI ? undefined : 'msedge' },
    },
    {
      // The main workflows; the rest use Chromium features (folder access, its debugging protocol).
      name: 'firefox',
      testMatch: /(balloons|files|golden|home|layout|settings|shapes|smoke|sorter|templates|text)\.spec\.ts/,
      use: { ...devices['Desktop Firefox'] },
    },
    {
      // The baselines were drawn by Edge on Windows, so they are compared there, in CI too.
      // It draws without the graphics card: CI machines have none, and a card's
      // antialiasing differs from software drawing by hundreds of pixels per page.
      name: 'visual',
      testDir: './tests/visual',
      timeout: 120_000,
      use: {
        ...devices['Desktop Chrome'],
        channel: 'msedge',
        launchOptions: {
          args: ['--disable-gpu', '--disable-accelerated-2d-canvas', '--force-color-profile=srgb'],
        },
      },
    },
    {
      // Not tests: they take the pictures in docs/images (npm run docs:images).
      name: 'docs',
      testDir: './tests/docs',
      timeout: 60_000,
      use: { ...devices['Desktop Chrome'], channel: process.env.CI ? undefined : 'msedge' },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
