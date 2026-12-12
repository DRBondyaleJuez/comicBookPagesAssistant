import type { LucideIcon } from '@lucide/svelte';
import Hand from '@lucide/svelte/icons/hand';
import MessageCircle from '@lucide/svelte/icons/message-circle';
import MousePointer2 from '@lucide/svelte/icons/mouse-pointer-2';
import PenLine from '@lucide/svelte/icons/pen-line';
import Shapes from '@lucide/svelte/icons/shapes';
import SquareSplitHorizontal from '@lucide/svelte/icons/square-split-horizontal';
import Type from '@lucide/svelte/icons/type';
import Zap from '@lucide/svelte/icons/zap';
import type { ShapeKind } from '@core/model';
import type { ToolId } from '../stores/editor.svelte';

export interface ShapeKindInfo {
  kind: ShapeKind;
  label: string;
  key: string;
}

/** Shape tool variants; each key picks the shape tool with that kind. */
export const SHAPE_KINDS: readonly ShapeKindInfo[] = [
  { kind: 'rect', label: 'Rectangle', key: 'R' },
  { kind: 'ellipse', label: 'Ellipse', key: 'E' },
  { kind: 'star', label: 'Star / burst', key: 'K' },
  { kind: 'polygon', label: 'Polygon', key: 'Y' },
  { kind: 'path', label: 'Pen', key: 'P' },
];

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
  { id: 'split', label: 'Split panels', key: 'S', icon: SquareSplitHorizontal },
  { id: 'line', label: 'Divider lines', key: 'L', icon: PenLine },
  { id: 'shape', label: 'Shapes', key: 'R', icon: Shapes },
  { id: 'text', label: 'Text', key: 'T', icon: Type },
  { id: 'balloon', label: 'Balloons', key: 'B', icon: MessageCircle },
  { id: 'sfx', label: 'SFX lettering', key: 'X', icon: Zap },
];
