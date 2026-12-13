/** `--assistant`: the terminal side of the app's assistant. */
import Anthropic from '@anthropic-ai/sdk';
import type { SocketOptions } from '../socket';
import { AssistantServer } from './server';

const SIGN_IN = `Claude can't be used yet. Sign in on this computer in either way, then press "Check again" in the app:
  ant auth login                  signs in with your Claude Console account (https://platform.claude.com)
  ANTHROPIC_API_KEY=<your key>    set it before starting this program`;

export async function runAssistant(options: SocketOptions, log: (text: string) => void) {
  const server = new AssistantServer({ ...options, client: () => new Anthropic(), log });
  const port = await server.start();
  if (port === null) throw new Error('Every port the app looks at is in use. Close other agent sessions.');
  const status = await server.status();
  log(`Comic Panel Manager assistant, on port ${port}.`);
  if (!status.available) {
    log(status.reason === 'credentials' ? SIGN_IN : `Claude can't be reached: ${status.detail}`);
  }
  log(`In the app, open the assistant and enter this code: ${server.code}`);
  log('Keep this window open while you use it. Ctrl+C stops it.');
  return server;
}
