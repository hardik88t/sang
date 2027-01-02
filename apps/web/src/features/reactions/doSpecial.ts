// What each of the emojis that do something does. Fetched with the first one that's tapped.
import { native } from '@/app/native.ts';
import type { RoomSession } from '@/app/room.ts';
import { addMark } from '../playback/marks.ts';
import { withFilm } from '../room/signs.ts';
import { changeBrightness, own, type Special } from './special.ts';

/** How much louder or softer the film gets in a browser. In the app it's the phone's own volume. */
const STEP = 0.1;
const AGAIN_SECS = 10;

export function doSpecial(what: Special, { client, playback: { player }, call, chat, reactions, doing }: RoomSession) {
  const { torch, levels } = native();
  const volume = (by: number) => {
    if (levels) return levels.volume(by);
    const { level, muted } = player.volume.get();
    player.setVolume((muted ? 0 : level) + by * STEP);
  };
  const turn = (which: keyof typeof own) => own[which].update((on) => !on);
  const does: Record<Special, () => void> = {
    // A phone may keep it off while the camera is open. Then nothing happens.
    torch: () => void torch?.().catch(() => {}),
    softer: () => volume(-1),
    louder: () => volume(1),
    dimmer: () => changeBrightness(-1),
    brighter: () => changeBrightness(1),
    light: () => turn('light'),
    faces: () => void (call.self.get().inCall && turn('noFaces')),
    hear: () => turn('hear'),
    moment: () => void (player.room.get().film && chat.say('.')),
    again: () => player.do({ do: 'by', secs: -AGAIN_SECS }),
    mark: () => void addMark(player),
    downloads() {
      if (player.movie.get().on === 'youtube') return; // it can't be downloaded
      const people = client.people.get();
      const names = [...new Set(people.filter((one) => !one.away && !one.companion).map((one) => one.name))];
      const list = names.map((name) => ({ name, me: false, owner: false }) as Parameters<typeof withFilm>[0][number]);
      const all = withFilm(list, people, doing.get(), player.room.get().view?.turn ?? 0);
      reactions.note(all.map(({ name, pct }) => ({ name, words: `${pct ?? 0}%` })));
    },
  };
  does[what]();
}
