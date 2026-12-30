import { type RouteOutput, routes } from '@sang/protocol';
import { heard, t } from '@sang/words';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api, sentence } from '@/app/api.ts';
import { useGo } from '@/app/go.ts';
import { offerCopy } from '@/features/library/offerCopy.ts';
import { kindOf, linksIn, momentIn } from '@/features/library/pasted.ts';
import { playlistAt, videoAt, watchAt } from '@/features/library/places.ts';
import { refresh } from '@/features/library/queries.ts';
import { type AddChoice, AddSheet } from '@/screens/library/AddSheet.tsx';
import { ownLink } from '@/screens/search/match.ts';
import { count, say } from '@/ui';
import type { SheetAsk } from './sheets.ts';

type Got = RouteOutput<typeof routes.library.add>;
type Ask = AddChoice & { anyway?: boolean };

/** Takes a pasted link: plays it, keeps it, or takes it into a room. Whatever is played is kept too. */
export function AddHost({
  ask: { text = '', to, now },
  open,
  onClose,
  onOpen,
}: {
  ask: Extract<SheetAsk, { is: 'add' }>;
  open: boolean;
  onClose: () => void;
  onOpen: (ask: SheetAsk) => void;
}) {
  const go = useGo();
  const add = useMutation({
    mutationFn: ({ link, name, whole, anyway }: Ask) =>
      api(routes.library.add, {
        links: linksIn(link, whole),
        ...(name ? { title: name } : {}),
        ...(to ? { playlist: to.id } : {}),
        ...(anyway ? { anyway } : {}),
      }),
    onSuccess: (got, choice) => {
      refresh();
      const [video] = got.videos;
      const [list] = got.playlists;
      if (!video && !list) return;
      onClose();
      if (list) return go(playlistAt(list.id));
      if (!video) return;
      const isOffered = offerCopy(got);
      if (choice.what === 'play') return go(watchAt(video.key, { at: momentIn(choice.link) }));
      if (choice.what === 'room')
        return onOpen({ is: 'intoRoom', bring: { title: video.title, what: { add: video.key } } });
      if (!isOffered) say(told(got, to?.name), { action: { label: t('Open'), onClick: () => go(videoAt(video.key)) } });
    },
  });
  // A room, an invite, a sign-in link: they lead somewhere here, and what they say is nobody else's business.
  const take = (choice: Ask) => {
    const own = ownLink(choice.link, location.origin);
    if (!own) return add.mutate(choice);
    onClose();
    go(own);
  };
  // From a search the link is there already, and so is what to do with it.
  const begun = useRef(false);
  useEffect(() => {
    if (!now || begun.current) return;
    begun.current = true;
    add.mutate({ link: text, name: '', what: now, whole: false });
  }, [now, text, add.mutate]);

  const none = add.data && !add.data.videos.length && !add.data.playlists.length;
  const [problem] = (none && add.data.problems) || [];
  const last = add.variables;
  return (
    <AddSheet
      open={open}
      onClose={onClose}
      kindOf={kindOf}
      start={text}
      busy={add.isPending ? add.variables.what : null}
      error={
        add.error
          ? sentence(add.error)
          : ((problem && heard(problem.text)) ?? (none ? t('Your Library is full') : null))
      }
      onAdd={take}
      onNewRoom={() => onOpen({ is: 'newRoom' })}
      {...(to ? { to: to.name } : {})}
      {...(problem?.maybe && last ? { onAnyway: () => add.mutate({ ...last, anyway: true }) } : {})}
    />
  );
}

function told({ videos, added, left, problems }: Got, list?: string): string {
  const said = added
    ? list
      ? t('Added {videos} to {list}', { videos: count(added, 'video'), list })
      : t('Added {videos} to your Library', { videos: count(added, 'video') })
    : videos.length > 1
      ? t('They were there already')
      : t('It was there already');
  const missed = left
    ? t('{videos} didn’t fit', { videos: count(left, 'video') })
    : problems.length
      ? t('{links} didn’t open', { links: count(problems.length, 'link') })
      : '';
  return missed ? `${said}. ${missed}` : said;
}
