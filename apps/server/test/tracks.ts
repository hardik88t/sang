import { routes } from '@sang/protocol';
import type { Visitor } from './helpers.ts';

// Sound tracks people bring to a video, for the tests.

const { sounds } = routes;
/** What passes for a sound file: its first bytes are, and every other says where it is. */
export function soundOf(size: number, starts: readonly number[] = [0xff, 0xfb]) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 997) bytes[i] = i % 251;
  bytes.set(starts);
  return bytes;
}
export const send = (who: Visitor, id: string, n: number, bytes: Uint8Array) =>
  who.fetch('PUT', `/api/sounds/${id}/pieces/${n}`, bytes, { 'content-type': 'audio/evil' });
export const said = async (answer: Response) => ((await answer.json()) as { error: { text: string } }).error.text;
/** Brings a sound file to a video, as the page does. */
export async function bring(who: Visitor, to: string, name = 'Hindi.mp3', bytes = soundOf(5000)) {
  const { id, piece } = await who.call(sounds.add, { key: to, name, size: bytes.length });
  for (let n = 0; n * piece < bytes.length; n++) {
    const answer = await send(who, id, n, bytes.slice(n * piece, (n + 1) * piece));
    if (answer.status !== 204) throw new Error(await said(answer));
  }
  await who.call(sounds.done, { id });
  return id;
}
