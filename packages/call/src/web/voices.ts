// The others' voices. Each has a player of its own, apart from the circle that shows
// their picture, so a circle that is drawn again never cuts the sound.
import { createStore, type Readable } from '@sang/kit';

export class Voices {
  readonly #players = new Map<string, HTMLAudioElement>();
  readonly #blocked = createStore(false);
  #deaf = false;

  /** The browser holds the sound back until the person taps something: then `play`. */
  get blocked(): Readable<boolean> {
    return this.#blocked;
  }

  set(id: string, track: MediaStreamTrack | null): void {
    const had = this.#players.get(id);
    if (!track) {
      if (!had) return;
      had.pause();
      had.srcObject = null;
      this.#players.delete(id);
      if (!this.#players.size) this.#blocked.set(false);
      return;
    }
    if ((had?.srcObject as MediaStream | null)?.getAudioTracks()[0] === track) return;
    const player = had ?? new Audio();
    player.autoplay = true;
    player.muted = this.#deaf;
    player.srcObject = new MediaStream([track]);
    this.#players.set(id, player);
    void this.#start(player);
  }

  deafen(on: boolean): void {
    this.#deaf = on;
    for (const player of this.#players.values()) player.muted = on;
  }

  /** From a tap. */
  play(): void {
    this.#blocked.set(false);
    for (const player of this.#players.values()) if (player.paused) void this.#start(player);
  }

  async #start(player: HTMLAudioElement): Promise<void> {
    try {
      await player.play();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError' && [...this.#players.values()].includes(player))
        this.#blocked.set(true);
    }
  }
}
