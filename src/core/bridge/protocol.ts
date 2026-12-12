/**
 * What the app and the MCP server say to each other over a WebSocket on this
 * computer.
 *
 * Pairing: the app shows a one-time code and waits on the server's ports. The
 * person gives the code to their agent, which hands it to the server. Each
 * side then proves it knows the code with an HMAC over both sides' random
 * numbers, so the code itself never crosses the connection. After that the
 * server hands over a key the app can come back with after a reload.
 */
import { z } from 'zod';

export const PROTOCOL_VERSION = 1;

/** The server takes the first free one, so several agents can run at once; the app tries them all. */
export const BRIDGE_PORTS = [17870, 17871, 17872, 17873, 17874] as const;
export const AGENT_PATH = '/agent';

/** Wrong codes the app accepts before it makes a new one. */
export const MAX_PAIR_ATTEMPTS = 5;

const ErrorInfoSchema = z.object({ code: z.string(), message: z.string(), hint: z.string().optional() });

/** From the server to the app. */
export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), version: z.number(), nonce: z.string() }),
  /** Proof of knowing the code (or the key of an earlier session). */
  z.object({ type: z.literal('pair'), proof: z.string(), client: z.string(), resumed: z.boolean() }),
  /** Both proofs were right: the key to come back with after a reload. */
  z.object({ type: z.literal('welcome'), key: z.string() }),
  z.object({ type: z.literal('call'), id: z.number(), method: z.string(), input: z.unknown().optional() }),
  z.object({
    type: z.literal('batch'),
    id: z.number(),
    steps: z.array(z.unknown()),
    label: z.string().optional(),
  }),
  z.object({ type: z.literal('bye') }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

/** From the app to the server. */
export const AppMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), version: z.number(), nonce: z.string(), resume: z.boolean() }),
  z.object({ type: z.literal('paired'), proof: z.string() }),
  z.object({ type: z.literal('refused') }),
  z.object({ type: z.literal('result'), id: z.number(), result: z.unknown().optional() }),
  z.object({ type: z.literal('error'), id: z.number(), error: ErrorInfoSchema }),
  z.object({ type: z.literal('bye') }),
]);
export type AppMessage = z.infer<typeof AppMessageSchema>;

/** Parses a message, or null when it is not one. */
export function parseMessage<T>(schema: z.ZodType<T>, data: unknown): T | null {
  if (typeof data !== 'string') return null;
  try {
    return schema.parse(JSON.parse(data));
  } catch {
    return null;
  }
}

/** Letters and digits that can't be mistaken for each other when read aloud. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 8;

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export const randomHex = (bytes = 16): string => hex(crypto.getRandomValues(new Uint8Array(bytes)));

/** A new one-time code, such as "K7QM-3XPD". */
export function makeCode(): string {
  let out = '';
  while (out.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      // Skip the bytes that would favour the first letters.
      if (b < 240 && out.length < CODE_LENGTH) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

/** A code as typed by a person or an agent, without dashes, spaces or case. */
export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Shows that `side` knows `secret`, for this connection only. */
export async function prove(
  secret: string,
  side: 'server' | 'app' | 'assistant-server' | 'assistant-app',
  serverNonce: string,
  appNonce: string,
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const text = `cbpm-bridge-${PROTOCOL_VERSION}:${side}:${serverNonce}:${appNonce}`;
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text))));
}

/** Compares proofs without stopping at the first difference. */
export function sameProof(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return diff === 0;
}
