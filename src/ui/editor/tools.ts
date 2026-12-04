import type { LucideIcon } from '@lucide/svelte';
import Hand from '@lucide/svelte/icons/hand';
import MessageCircle from '@lucide/svelte/icons/message-circle';
import MousePointer2 from '@lucide/svelte/icons/mouse-pointer-2';
import PenLine from '@lucide/svelte/icons/pen-line';
import Shapes from '@lucide/svelte/icons/shapes';
import SquareSplitHorizontal from '@lucide/svelte/icons/square-split-horizontal';
import Type from '@lucide/svelte/icons/type';
import type { ToolId } from '../stores/editor.svelte';

export interface ToolInfo {
  id: ToolId;
  label: string;
  key: string;
  icon: LucideIcon;
  /** Roadmap phase that implements the tool; undefined when available now. */
  comingIn?: string;
}

export const TOOLS: readonly ToolInfo[] = [
  { id: 'select', label: 'Select', key: 'V', icon: MousePointer2 },
  { id: 'hand', label: 'Hand (pan)', key: 'H', icon: Hand },
  { id: 'split', label: 'Split panels', key: 'S', icon: SquareSplitHorizontal, comingIn: 'Phase 3' },
  { id: 'line', label: 'Divider lines', key: 'L', icon: PenLine, comingIn: 'Phase 3' },
  { id: 'shape', label: 'Shapes', key: 'R', icon: Shapes, comingIn: 'Phase 3' },
  { id: 'text', label: 'Text', key: 'T', icon: Type, comingIn: 'Phase 6' },
  { id: 'balloon', label: 'Balloons', key: 'B', icon: MessageCircle, comingIn: 'Phase 6' },
];
