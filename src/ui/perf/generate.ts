/**
 * Builds the performance test project in the browser: draws distinct JPEG
 * images, stores them like imported files, and saves a generated project
 * that uses them. Reached through `window.cbpmPerf` (dev builds, or with
 * ?perf in the address).
 */
import { newId, type AssetId, type AssetRef } from '@core/model';
import { generateLargeProject } from '@core/sample';
import { AssetService, getDatabase, type ProjectRepository } from '@services/storage';

export interface PerfProjectOptions {
  pages?: number;
  images?: number;
  /** Size of each image (px). */
  width?: number;
  height?: number;
  onProgress?: (done: number, total: number) => void;
}

/** One image: a hue gradient, a few discs and its number, so every file differs. */
async function drawImage(canvas: OffscreenCanvas, i: number): Promise<Blob> {
  const ctx = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  const hue = (i * 137.508) % 360;
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `hsl(${hue} 70% 60%)`);
  g.addColorStop(1, `hsl(${(hue + 60) % 360} 60% 25%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  let seed = i + 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 12; k++) {
    ctx.fillStyle = `hsl(${(hue + rand() * 180) % 360} 80% ${30 + rand() * 50}% / 0.7)`;
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, 20 + rand() * h * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.round(h / 5)}px sans-serif`;
  ctx.fillText(String(i + 1), w * 0.06, h * 0.9);
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
}

/** Creates the project (300 pages and 2,000 images by default) and returns its id. */
export async function generatePerfProject(repo: ProjectRepository, options: PerfProjectOptions = {}) {
  const count = options.images ?? 2000;
  const width = options.width ?? 1600;
  const height = options.height ?? 1200;
  const assets = new AssetService(getDatabase());
  const canvas = new OffscreenCanvas(width, height);
  const refs: AssetRef[] = [];
  for (let i = 0; i < count; i++) {
    const blob = await drawImage(canvas, i);
    const info = await assets.put(blob, { width, height, hasAlpha: false });
    refs.push({
      id: newId('asset') as AssetId,
      hash: info.hash,
      name: `perf-${String(i + 1).padStart(4, '0')}.jpg`,
      mime: 'image/jpeg',
      bytes: info.bytes,
      width,
      height,
      hasAlpha: false,
      createdAt: info.createdAt,
    });
    options.onProgress?.(i + 1, count);
  }
  const project = generateLargeProject(refs, { pages: options.pages ?? 300 });
  await repo.save(project);
  return project.id;
}
