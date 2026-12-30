import { derive } from '@sang/kit';
import { routes, SHARED } from '@sang/protocol';
import { t } from '@sang/words';
import { QueryObserver } from '@tanstack/react-query';
import { Info, ListPlus } from 'lucide-react';
import { ask } from '@/app/api.ts';
import { queryClient } from '@/app/queries.ts';
import type { Saving } from '@/shell/sheets.ts';
import type { MenuAction, MenuGroups } from '@/ui';
import { followLine } from '../../downloads/playerLine.ts';
import type { Player } from '../player/player.ts';

export interface FilmDoings {
  details: (key: string) => void;
  save: (saving: Saving) => void;
}
export type FilmMenu = (does: FilmDoings) => MenuGroups;

/**
 * What one can do with the film that is on here, as the Library offers it. Tells it now, and each time it's something else.
 * Being in the room may be all that lets them see the film: a friend's private one stays theirs, so the server is asked.
 */
export function followFilmMenu(player: Player, room: string | undefined, tell: (menu: FilmMenu) => void): () => void {
  const film = derive([player.room], ({ film: on }) => (on && !on.key.startsWith(SHARED) ? on : null));
  let download: MenuAction | false = false;
  let isTheirs = false;
  const say = () => {
    const at = isTheirs && film.get();
    const line = download;
    tell((does) => [
      [
        at && { label: t('Film details'), icon: Info, onSelect: () => does.details(at.key) },
        at && {
          label: t('Save to playlist'),
          icon: ListPlus,
          onSelect: () => does.save({ keys: [at.key], title: at.title }),
        },
        line,
      ],
    ]);
  };
  let stopAsking = () => {};
  const look = () => {
    stopAsking();
    const key = film.get()?.key;
    isTheirs = key !== undefined && !room;
    if (key && room) {
      const answers = new QueryObserver(queryClient, ask(routes.films.cards, { keys: key }));
      const hear = ({ data }: ReturnType<typeof answers.getCurrentResult>) => {
        isTheirs = Boolean(data?.videos.length);
        say();
      };
      stopAsking = answers.subscribe(hear);
      hear(answers.getCurrentResult());
    } else say();
  };
  look();
  const stops = [
    film.subscribe(look),
    followLine(player, room, (line) => {
      download = line;
      say();
    }),
    () => stopAsking(),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
