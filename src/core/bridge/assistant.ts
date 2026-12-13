/**
 * What the app and the assistant server say to each other. The server runs on
 * this computer, holds the credentials and talks to the Claude API; the app
 * keeps the comic and runs every tool call itself.
 *
 * Pairing is the other way round from the agent connection: the server shows
 * the one-time code in its terminal and the person types it into the app,
 * because here the app is what could spend the person's API credit.
 */
import { z } from 'zod';
import type { MethodName } from '../api';

export const ASSISTANT_VERSION = 1;
export const ASSISTANT_PATH = '/assistant';

/**
 * The API methods the assistant may use. They stay inside the open comic: it
 * can't open other comics, export files, fetch images or run raw commands. The
 * server offers only these and the app refuses anything else.
 */
export const ASSISTANT_METHODS = [
  'getProject',
  'getPage',
  'describeLayout',
  'findElements',
  'getSelection',
  'getSettings',
  'updateSettings',
  'addChapter',
  'addPages',
  'removePages',
  'listTemplates',
  'getPageSpec',
  'applyPageSpec',
  'applyTemplate',
  'splitPanel',
  'addDivider',
  'moveNode',
  'moveDivider',
  'mergePanels',
  'removeDividers',
  'setGutter',
  'updatePanels',
  'listAssets',
  'getAsset',
  'setPanelImage',
  'setImageFill',
  'listAdjustments',
  'addAdjustment',
  'removeAdjustments',
  'setFill',
  'addText',
  'addBalloon',
  'addSfx',
  'addShape',
  'addImage',
  'updateElement',
  'removeElements',
  'groupElements',
  'ungroupElements',
  'setPageNotes',
  'setPageTags',
  'undo',
  'renderPagePreview',
] as const satisfies readonly MethodName[];

export type AssistantMethod = (typeof ASSISTANT_METHODS)[number];

export const isAssistantMethod = (name: string): name is AssistantMethod =>
  (ASSISTANT_METHODS as readonly string[]).includes(name);

/** Why the assistant can't be used right now. */
export const UNAVAILABLE_REASONS = ['credentials', 'network', 'model', 'other'] as const;
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number];

/** How an answer ended. */
export const TURN_ENDS = [
  'end',
  'stopped',
  'refusal',
  'length',
  'steps',
  'credentials',
  'billing',
  'rate-limit',
  'overloaded',
  'network',
  'error',
] as const;
export type TurnEnd = (typeof TURN_ENDS)[number];

/** From the server to the app. */
export const AssistantServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), version: z.number(), nonce: z.string() }),
  z.object({ type: z.literal('paired'), proof: z.string(), key: z.string() }),
  z.object({ type: z.literal('refused') }),
  z.object({
    type: z.literal('status'),
    available: z.boolean(),
    model: z.string(),
    reason: z.enum(UNAVAILABLE_REASONS).optional(),
    detail: z.string().optional(),
  }),
  /** More of the answer, or of a note about what it is doing. */
  z.object({ type: z.literal('text'), kind: z.enum(['answer', 'note']), text: z.string() }),
  /** A new paragraph starts. */
  z.object({ type: z.literal('break') }),
  z.object({ type: z.literal('call'), id: z.number(), method: z.string(), input: z.unknown().optional() }),
  z.object({
    type: z.literal('batch'),
    id: z.number(),
    steps: z.array(
      z.object({ method: z.string(), input: z.unknown().optional(), as: z.string().optional() }),
    ),
    label: z.string().optional(),
  }),
  z.object({
    type: z.literal('done'),
    end: z.enum(TURN_ENDS),
    detail: z.string().optional(),
    /** The request was not taken into the conversation, so it can be sent again. */
    dropped: z.boolean(),
  }),
]);
export type AssistantServerMessage = z.infer<typeof AssistantServerMessageSchema>;

/** From the app to the server. */
export const AssistantAppMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), version: z.number(), nonce: z.string() }),
  z.object({ type: z.literal('pair'), proof: z.string(), resumed: z.boolean() }),
  /** Look again whether the assistant can be used. */
  z.object({ type: z.literal('check') }),
  z.object({
    type: z.literal('ask'),
    text: z.string().min(1).max(100_000),
    /** What the person is looking at: see AppState in the app. */
    state: z.unknown(),
  }),
  z.object({ type: z.literal('stop') }),
  /** Forget the conversation. */
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('result'), id: z.number(), result: z.unknown().optional() }),
  z.object({
    type: z.literal('error'),
    id: z.number(),
    error: z.object({ code: z.string(), message: z.string(), hint: z.string().optional() }),
  }),
  z.object({ type: z.literal('bye') }),
]);
export type AssistantAppMessage = z.infer<typeof AssistantAppMessageSchema>;
