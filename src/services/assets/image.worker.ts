import { runImageTask, type ImageTask } from './processing';

interface Request {
  id: number;
  task: ImageTask;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = async ({ data: { id, task } }) => {
  try {
    scope.postMessage({ id, result: await runImageTask(task) });
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
