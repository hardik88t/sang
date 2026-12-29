// What the room gives a part and asks of it, until packages/room is on the base branch.
export interface Member { id: string; account: string; name: string; companion: boolean; here: boolean }

export interface RoomContext<Out> {
  now(): number;
  members(): Member[];
  send(to: string | 'all' | { except: string }, msg: Out): void;
  changed(): void;
  rules: { chat: boolean };
}
/** What is on now, from the playback part. */
export interface FilmClock { film(): string | null; position(): number }
