import type { Readable } from '@sang/kit';
import type { TvNow, TvOrder } from './follow.ts';

/** What a TV is asked to play. `id` is how it's known again after a reload of this page. */
export interface TvFilm {
  id: string;
  url: string;
  type: string;
  title: string;
  pos: number;
  play: boolean;
}

/** A TV as the rest sees it: Google Cast here, the phone's own way in the Android app, a made-up one in tests. */
export interface Tv {
  /** `ready`: this browser can cast. `found`: there's a TV on this network. `name`: the TV it's on. */
  state: Readable<TvState>;
  /** Look for TVs. Nothing happens where that can't be done. */
  start(): void;
  /** The list to pick one from. false: none was picked. */
  choose(): Promise<boolean>;
  leave(): void;
  load(film: TvFilm): Promise<void>;
  /** The id of the film it has, or null. */
  has(): string | null;
  now(): TvNow | null;
  tell(order: TvOrder): void;
  clear(): void;
  sound(): { volume: number; muted: boolean };
  setSound(volume: number, muted: boolean): void;
}
export interface TvState {
  ready: boolean;
  found: boolean;
  name: string | null;
}
