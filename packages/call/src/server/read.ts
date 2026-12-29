// A page's message about the call, checked. Anything else is no message.
import { z } from 'zod';
import type { CallToServer } from '../wire';

const id = z.string().min(1).max(64);
const device = z.enum(['mic', 'cam']);
const gen = z.number().int().nonnegative();
const candidate = z.object({
  candidate: z.string().max(1_000).optional(),
  sdpMid: z.string().max(32).nullish(),
  sdpMLineIndex: z.number().int().nullish(),
  usernameFragment: z.string().max(256).nullish(),
});
const signal = z.discriminatedUnion('k', [
  z.object({ k: z.literal('sdp'), gen, turn: gen, sdp: z.object({ type: z.enum(['offer', 'answer']), sdp: z.string().max(32_000) }) }),
  z.object({ k: z.literal('ice'), gen, list: z.array(candidate).max(64) }),
  z.object({ k: z.literal('again'), gen, fresh: z.boolean() }),
  z.object({ k: z.literal('want'), fps: z.number().int().min(0).max(30).nullable() }),
]);
const message = z.discriminatedUnion('type', [
  z.object({ type: z.literal('call.join'), mic: z.boolean(), cam: z.boolean(), video: z.boolean() }),
  z.object({ type: z.literal('call.set'), what: device, on: z.boolean(), own: z.literal(true).optional() }),
  z.object({ type: z.literal('call.leave') }),
  z.object({ type: z.literal('call.off'), id, what: device }),
  z.object({ type: z.literal('call.signal'), to: id, data: signal }),
]);

export function readCallMessage(raw: unknown): CallToServer | null {
  const read = message.safeParse(raw);
  return read.success ? read.data as CallToServer : null;
}
