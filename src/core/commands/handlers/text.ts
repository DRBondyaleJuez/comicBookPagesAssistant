import { z } from 'zod';
import type { Draft } from 'immer';
import {
  AutoFitSchema,
  ElementIdSchema,
  FontIdSchema,
  FontRefSchema,
  PageIdSchema,
  ShadowSchema,
  TextStyleDefSchema,
  TextStyleIdSchema,
  TextStyleSchema,
  cloneTextStyle,
  findElement,
  refitGroups,
  type Element,
  type Project,
  type TextStyle,
  type TextStyleId,
} from '../../model';
import { refitTextElement } from '../../text';
import { CommandError, defineCommand } from '../types';
import { requirePage } from './helpers';

type TextLike = Extract<Element, { type: 'text' | 'balloon' }>;

/** Refits a text or balloon after its text or style changed. Balloons can add their own sizing. */
export const textRefitters: ((e: TextLike) => void)[] = [
  (e) => {
    if (e.type === 'text') refitTextElement(e);
  },
];

/** Resizes a text or balloon to its text, per its auto-fit settings. */
export function refit(e: TextLike) {
  for (const f of textRefitters) f(e);
}

function requireTextLike(elements: Draft<Element>[], id: string): Draft<TextLike> {
  const found = findElement(elements as Element[], id);
  if (!found) throw new CommandError('not-found', `Element ${id} does not exist`);
  const e = found.element;
  if (e.type !== 'text' && e.type !== 'balloon') {
    throw new CommandError('not-text', `Element ${id} has no text`, 'Select a text box or a balloon.');
  }
  return e as Draft<TextLike>;
}

function requireStyle(draft: Draft<Project>, id: TextStyleId) {
  const def = draft.textStyles.find((s) => s.id === id);
  if (!def) throw new CommandError('not-found', `Text style ${id} does not exist`);
  return def;
}

/** Every text and balloon in the project, at any depth. */
function* allTextLike(
  draft: Draft<Project>,
): Generator<{ e: Draft<TextLike>; pageElements: Draft<Element>[] }> {
  for (const page of Object.values(draft.pages)) {
    const stack: Draft<Element>[] = [...page.elements];
    while (stack.length) {
      const e = stack.pop()!;
      if (e.type === 'group') stack.push(...e.children);
      else if (e.type === 'text' || e.type === 'balloon')
        yield { e: e as Draft<TextLike>, pageElements: page.elements };
    }
  }
}

export const TextStylePatchSchema = TextStyleSchema.partial().extend({
  outline: TextStyleSchema.shape.outline.partial().optional(),
  shadow: ShadowSchema.partial().nullable().optional(),
});
export type TextStylePatch = z.infer<typeof TextStylePatchSchema>;

/** Applies a partial style (outline and shadow may be partial too). */
export function patchTextStyle(style: TextStyle, patch: TextStylePatch): TextStyle {
  const { outline, shadow, ...rest } = patch;
  const next: TextStyle = { ...cloneTextStyle(style), ...rest };
  if (outline) next.outline = { ...next.outline, ...outline };
  if (shadow === null) next.shadow = null;
  else if (shadow) {
    next.shadow = ShadowSchema.parse({
      color: '#17161c',
      opacity: 0.6,
      blur: 0.6,
      offsetX: 0.5,
      offsetY: 0.5,
      ...next.shadow,
      ...shadow,
    });
  }
  return TextStyleSchema.parse(next);
}

export const updateText = defineCommand({
  type: 'text.update',
  payload: z.object({
    pageId: PageIdSchema,
    ids: z.array(ElementIdSchema).min(1),
    patch: z.object({
      text: z.string().max(20000).optional(),
      style: TextStylePatchSchema.optional(),
      autoFit: AutoFitSchema.optional(),
      /** Link to a project text style (its look replaces the element's), or null to unlink. */
      styleId: TextStyleIdSchema.nullable().optional(),
    }),
    merge: z.string().optional(),
  }),
  label: ({ patch }) =>
    patch.text !== undefined
      ? 'Edit text'
      : patch.styleId
        ? 'Apply text style'
        : patch.autoFit !== undefined
          ? 'Change auto-fit'
          : 'Style text',
  mergeKey: (p) => (p.merge ? `text.update:${p.merge}` : undefined),
  apply: (draft, { pageId, ids, patch }) => {
    const page = requirePage(draft, pageId);
    const linked = patch.styleId ? requireStyle(draft, patch.styleId) : null;
    for (const id of ids) {
      const e = requireTextLike(page.elements, id);
      if (patch.text !== undefined) e.text = patch.text;
      if (patch.autoFit !== undefined && e.type === 'text') e.autoFit = patch.autoFit;
      if (linked) {
        e.style = cloneTextStyle(linked.style as TextStyle);
        e.styleId = linked.id;
      } else if (patch.styleId === null) {
        delete e.styleId;
      }
      if (patch.style) {
        e.style = patchTextStyle(e.style as TextStyle, patch.style);
        // Restyling one text by hand detaches it from its shared style.
        if (!linked) delete e.styleId;
      }
      refit(e as TextLike);
    }
    refitGroups(page.elements as Element[]);
  },
});

export const addTextStyle = defineCommand({
  type: 'textStyle.add',
  payload: z.object({
    style: TextStyleDefSchema,
    /** Elements to link to the new style. */
    link: z.object({ pageId: PageIdSchema, ids: z.array(ElementIdSchema) }).optional(),
  }),
  label: (p) => `Add text style "${p.style.name}"`,
  apply: (draft, { style, link }) => {
    if (draft.textStyles.some((s) => s.id === style.id)) {
      throw new CommandError('duplicate', `Text style ${style.id} already exists`);
    }
    if (draft.textStyles.some((s) => s.name.toLowerCase() === style.name.toLowerCase())) {
      throw new CommandError('duplicate-name', `There is already a style called "${style.name}"`);
    }
    draft.textStyles.push(style);
    if (link) {
      const page = requirePage(draft, link.pageId);
      for (const id of link.ids) requireTextLike(page.elements, id).styleId = style.id;
    }
    return { id: style.id };
  },
});

/** Renames or restyles a text style; every linked text and balloon follows. */
export const updateTextStyle = defineCommand({
  type: 'textStyle.update',
  payload: z.object({
    id: TextStyleIdSchema,
    name: z.string().trim().min(1).max(80).optional(),
    style: TextStylePatchSchema.optional(),
    merge: z.string().optional(),
  }),
  label: (p) => (p.name !== undefined && !p.style ? 'Rename text style' : 'Edit text style'),
  mergeKey: (p) => (p.merge ? `textStyle.update:${p.id}:${p.merge}` : undefined),
  apply: (draft, { id, name, style }) => {
    const def = requireStyle(draft, id);
    if (name !== undefined) {
      if (draft.textStyles.some((s) => s.id !== id && s.name.toLowerCase() === name.toLowerCase())) {
        throw new CommandError('duplicate-name', `There is already a style called "${name}"`);
      }
      def.name = name;
    }
    if (!style) return;
    def.style = patchTextStyle(def.style as TextStyle, style);
    const touched = new Set<Draft<Element>[]>();
    for (const { e, pageElements } of allTextLike(draft)) {
      if (e.styleId !== id) continue;
      e.style = cloneTextStyle(def.style as TextStyle);
      refit(e as TextLike);
      touched.add(pageElements);
    }
    for (const list of touched) refitGroups(list as Element[]);
  },
});

export const removeTextStyle = defineCommand({
  type: 'textStyle.remove',
  payload: z.object({ id: TextStyleIdSchema }),
  label: () => 'Delete text style',
  apply: (draft, { id }) => {
    requireStyle(draft, id);
    draft.textStyles = draft.textStyles.filter((s) => s.id !== id);
    // Linked text keeps its current look.
    for (const { e } of allTextLike(draft)) if (e.styleId === id) delete e.styleId;
  },
});

export const addFonts = defineCommand({
  type: 'font.add',
  payload: z.object({ fonts: z.array(FontRefSchema).min(1) }),
  label: (p) => (p.fonts.length > 1 ? `Add ${p.fonts.length} fonts` : `Add font "${p.fonts[0]!.family}"`),
  apply: (draft, { fonts }) => {
    for (const font of fonts) {
      if (draft.fonts.some((f) => f.id === font.id)) {
        throw new CommandError('duplicate', `Font ${font.id} already exists`);
      }
      if (font.source === 'user' && !font.hash) {
        throw new CommandError('no-file', 'An uploaded font needs the hash of its file');
      }
      const same = draft.fonts.find(
        (f) =>
          f.family === font.family &&
          (f.weight ?? 400) === (font.weight ?? 400) &&
          !!f.italic === !!font.italic,
      );
      if (same) {
        throw new CommandError(
          'duplicate-face',
          `${font.family} ${font.weight ?? 400}${font.italic ? ' italic' : ''} is already in the project`,
          'Remove the existing face first to replace it.',
        );
      }
      draft.fonts.push(font);
    }
  },
});

export const removeFonts = defineCommand({
  type: 'font.remove',
  payload: z.object({ ids: z.array(FontIdSchema).min(1) }),
  label: (p) => (p.ids.length > 1 ? `Remove ${p.ids.length} fonts` : 'Remove font'),
  apply: (draft, { ids }) => {
    for (const id of ids) {
      if (!draft.fonts.some((f) => f.id === id))
        throw new CommandError('not-found', `Font ${id} does not exist`);
    }
    // Text set in a removed font falls back to the default face until restyled.
    draft.fonts = draft.fonts.filter((f) => !ids.includes(f.id));
  },
});

export const textCommands = [
  updateText,
  addTextStyle,
  updateTextStyle,
  removeTextStyle,
  addFonts,
  removeFonts,
];
