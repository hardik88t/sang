import { makeCall } from '@sang/call/part';
import { makeChat, makeReactions } from '@sang/moments/part';
import type { MakePart } from '@sang/room';
import { makeDoing } from '@sang/sync/doing';
import { makePlayback } from '@sang/sync/room';

/**
 * What a room is made of, in the order they hear of things. Each area adds its own part here.
 * The chat is before the call: its line about someone who left says what became of the call.
 */
export const roomParts: readonly MakePart[] = [makePlayback, makeChat, makeReactions, makeCall, makeDoing];
