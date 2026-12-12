import type { LucideIcon } from '@lucide/svelte';

export type MenuItem =
  | {
      kind?: 'item';
      label: string;
      /** The label is a name the user typed: never translated. */
      raw?: boolean;
      icon?: LucideIcon;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      /** Shows a check mark (for "current" choices in a list). */
      checked?: boolean;
      run: () => void;
    }
  | { kind: 'separator' }
  /** A non-interactive heading for the items that follow. */
  | { kind: 'label'; label: string }
  /** A row of color choices. */
  | {
      kind: 'swatches';
      label: string;
      colors: readonly string[];
      selected?: string;
      run: (color: string) => void;
    };
