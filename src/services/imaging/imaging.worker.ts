import type { Adjustment } from '@core/model';
import { cpuRender } from './cpu';

interface Request {
  id: number;
  source: ImageBitmap;
  width: number;
  height: number;
  adjustments: Adjustment[];
  scale: number;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = async ({ data }) => {
  try {
    const result = await cpuRender(data.source, data.width, data.height, data.adjustments, data.scale);
    data.source.close();
    scope.postMessage({ id: data.id, result }, [result]);
  } catch (error) {
    scope.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
};
