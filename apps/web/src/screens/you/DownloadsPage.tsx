import { t } from '@sang/words';
import { useQuery } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useEffect, useMemo } from 'react';
import { native } from '@/app/native.ts';
import { prefs, setPref } from '@/app/prefs.ts';
import { useStore } from '@/app/useStore.ts';
import { cardsQuery } from '@/features/downloads/cards.ts';
import { canKeep, device, type FilmHere, filmsHere, keeping } from '@/features/downloads/device.ts';
import { hereOf } from '@/features/downloads/here.ts';
import { deviceMenu } from '@/features/downloads/menu.ts';
import { downloadsOf } from '@/features/downloads/shown.ts';
import { useFilmsHere } from '@/features/downloads/useDevice.ts';
import { filmMenu } from '@/features/library/menus.ts';
import { useAround } from '@/features/library/useAround.ts';
import { Downloads } from './Downloads.tsx';

const FREE_MS = 10_000;
/** Chrome on phones and the Android app know a mobile connection from Wi-Fi. */
const knowsWifi = () =>
  Boolean(native().films) || Boolean((navigator as { connection?: { type?: string } }).connection?.type);

export function DownloadsPage() {
  const { viewer } = useRouteContext({ from: '/inside' });
  const around = useAround();
  const { tidy, wifiOnly } = useStore(prefs);
  const films = useFilmsHere();
  const everyones = useStore(filmsHere);
  // Someone is looking, so what stopped may try again.
  useEffect(() => void keeping().then((here) => here?.look()), []);

  // As the Library has them now: the names, how far they got, and what else can be done with them.
  const keys = useMemo(() => (films ?? []).map(({ key }) => key).sort(), [films]);
  const cards = useQuery(cardsQuery(keys)).data ?? new Map();
  const free = useQuery({ queryKey: [t('free space')], queryFn: device.free, refetchInterval: FREE_MS }).data ?? null;
  const known = filmMenu(cards.values(), around);
  const byKey = new Map(films?.map((film) => [film.key, film]));

  return (
    <Downloads
      can={canKeep()}
      of={
        films && everyones
          ? {
              state: 'ready',
              data: downloadsOf({
                ...{ films, cards, free, tidy, now: Date.now() },
                all: everyones,
                acts: ({ key }: FilmHere) => ({
                  keep: () => void device.keep(key),
                  pause: () => void device.pause(key),
                }),
              }),
            }
          : { state: canKeep() ? 'loading' : 'ready', data: NOTHING }
      }
      menuOf={(film) => {
        const menu = known(film);
        const here = byKey.get(film.id);
        return menu.length || !here ? menu : deviceMenu({ key: film.id, title: film.title }, hereOf(here));
      }}
      tidy={tidy}
      onTidy={(on) => setPref('tidy', on)}
      wifiOnly={knowsWifi() ? { on: wifiOnly, set: (on) => setPref('wifiOnly', on) } : undefined}
      onDeleteAll={() => void device.removeAll(viewer.username)}
    />
  );
}
const NOTHING = { here: [], running: [], part: [], used: 0, others: 0, free: null };
