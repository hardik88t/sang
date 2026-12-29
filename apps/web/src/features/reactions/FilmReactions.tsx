import type { Readable } from '@sang/kit';
import { ReactionLayer, type ReactionsClient } from '@sang/moments/web';
import '@sang/moments/web/moments.css';
import type { RoomClient } from '@sang/room-client';
import { useEffect, useRef } from 'react';
import { prefs } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';

/**
 * Everyone's reactions over the film. It fills the box it is placed in and takes no presses.
 * What plays the film carries `data-film`, so an effect can move the picture.
 */
export function FilmReactions({
  room,
  reactions,
  mini,
  strain,
}: {
  room: RoomClient;
  reactions: ReactionsClient;
  /** The film is in the mini player: nothing but small floating ones. */
  mini: boolean;
  /** True while this device drops the film's frames. */
  strain: Readable<boolean>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<ReactionLayer | null>(null);
  const chosen = useStore(prefs);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const made = new ReactionLayer(el, {
      film: () => {
        // The Android app's own picture lies under the page, and has to come along (features/phone/under.ts).
        document.dispatchEvent(new Event('film-moves'));
        return el.closest('[data-stage]')?.querySelectorAll<HTMLElement>('[data-film]') ?? [];
      },
      circles: () => document.querySelectorAll<HTMLElement>('[data-call-circle]'),
    });
    layer.current = made;
    const light = () => strain.get() && made.light();
    light();
    const stops = [
      strain.subscribe(light),
      reactions.onReaction((reaction) =>
        made.show(reaction, [...new Set(room.people.get().map((person) => person.account))]),
      ),
    ];
    return () => {
      for (const stop of stops) stop();
      made.dispose();
      layer.current = null;
    };
  }, [room, reactions, strain]);

  useEffect(() => {
    layer.current?.set({ reactions: chosen.reactions, effects: chosen.effects, mini });
  }, [chosen.reactions, chosen.effects, mini]);

  return <div ref={box} className="pointer-events-none absolute inset-0" />;
}
