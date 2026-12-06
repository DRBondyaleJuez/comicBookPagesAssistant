import type { Adjustment } from '@core/model';
import { keyMasks, type PreparedKey } from '@core/imaging';
import { cpuRender } from './cpu';

type Request =
  | {
      kind: 'render';
      id: number;
      source: ImageBitmap;
      width: number;
      height: number;
      adjustments: Adjustment[];
      scale: number;
    }
  | {
      kind: 'mask';
      id: number;
      pixels: Uint8ClampedArray;
      width: number;
      height: number;
      keys: PreparedKey[];
    };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'mask') {
      const mask = keyMasks({ width: data.width, height: data.height, data: data.pixels }, data.keys);
      scope.postMessage({ id: data.id, mask }, [mask.buffer]);
      return;
    }
    const result = await cpuRender(data.source, data.width, data.height, data.adjustments, data.scale);
    data.source.close();
    scope.postMessage({ id: data.id, result }, [result]);
  } catch (error) {
    scope.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
};
