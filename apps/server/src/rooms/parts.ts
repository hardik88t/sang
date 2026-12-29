import type { MakePart } from '@sang/room';
import { makePlayback } from '@sang/sync/room';

/** What a room is made of, in the order they hear of things. Each area adds its own part here. */
export const roomParts: readonly MakePart[] = [makePlayback];
