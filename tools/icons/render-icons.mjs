// Renders the PWA icons (PNG) from public/favicon.svg. Run: node tools/icons/render-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const svg = readFileSync('public/favicon.svg', 'utf8');
const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'msedge' });
const page = await browser.newPage();

/** `maskable`: the art sits in the inner 80% safe zone on a full-bleed background. */
async function render(size, file, maskable = false) {
  const inner = maskable ? size * 0.72 : size;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;display:grid;place-items:center;width:${size}px;height:${size}px;` +
      `background:${maskable ? '#f2e9dc' : 'transparent'}">` +
      `<div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', '<svg width="100%" height="100%" ')}</div></body></html>`,
  );
  writeFileSync(file, await page.screenshot({ omitBackground: !maskable }));
}

await render(192, 'public/icons/icon-192.png');
await render(512, 'public/icons/icon-512.png');
await render(512, 'public/icons/maskable-512.png', true);
await render(180, 'public/icons/apple-touch-icon.png', true);
await browser.close();
