export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  action?: ToastAction;
  timeoutMs: number;
}

let nextId = 1;

class ToastQueue {
  items = $state<Toast[]>([]);

  show(message: string, opts: { kind?: ToastKind; action?: ToastAction; timeoutMs?: number } = {}) {
    const toast: Toast = {
      id: nextId++,
      kind: opts.kind ?? 'info',
      message,
      action: opts.action,
      timeoutMs: opts.timeoutMs ?? (opts.action ? 8000 : 4000),
    };
    this.items.push(toast);
    if (toast.timeoutMs > 0) setTimeout(() => this.dismiss(toast.id), toast.timeoutMs);
    return toast.id;
  }

  dismiss(id: number) {
    this.items = this.items.filter((t) => t.id !== id);
  }
}

export const toasts = new ToastQueue();
