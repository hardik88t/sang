import { t } from '@sang/words';
import { type ComponentProps, useMemo, useState } from 'react';
import { native } from '@/app/native.ts';
import type { RoomSession } from '@/app/room.ts';
import { useSelect, useStore } from '@/app/useStore.ts';
import { NoFilm } from '@/screens/room/NoFilm.tsx';
import { later } from '@/ui';
import { useHearing } from '../call/CallButton.tsx';
import type { RoomChat } from '../chat/RoomChat.tsx';
import { CompanionStage } from '../companion/CompanionStage.tsx';
import { FilmSoundButton, type SoundButton } from '../playback/view/Sound.tsx';
import { useFilm } from '../playback/view/useFilm.tsx';
import { bringing } from '../queue/bringing.ts';
import type { SheetChoice } from '../queue/PlayOrAdd.tsx';
import { SeekMarks } from '../reactions/SeekMarks.tsx';
import { NoFilmControls, RoomButtons } from '../together/RoomButtons.tsx';

const PlayOrAddSheet = later<SheetChoice>(async () => (await import('../queue/PlayOrAdd.tsx')).PlayOrAddSheet);

type ChatFilm = Pick<ComponentProps<typeof RoomChat>, 'film' | 'onSeek' | 'onQueue' | 'onPlay'>;

/** The film with what a room has around it: the call's button, reactions along its line, moments in the chat. */
export function useRoomFilm(session: RoomSession, o: { me: string; name: string; onSmall: () => void }) {
  const { id, playback, call, companion } = session;
  const { player } = playback;
  const second = useStore(companion.on);
  const key = useSelect(player.room, (r) => r.film?.key ?? null);
  const elsewhere = useSelect(player.movie, (m) => m.on === 'tv');
  const film = useFilm({
    playback,
    native: native(),
    room: id,
    me: o.me,
    onSmall: o.onSmall,
    empty: (add, paste) => <NoFilm room={o.name} onPick={add} onLink={paste} />,
    buttons: <RoomButtons session={session} />,
    // The same one between renders, or the button would lose a finger that holds it.
    soundButton: useMemo((): SoundButton => {
      return (p) => <FilmSoundButton {...p} {...useHearing(call, p.label, p.onClick)} />;
    }, [call]),
    marks: <Marks session={session} />,
    ...(second ? { instead: <CompanionStage companion={companion} /> } : {}),
  });
  /** A link of the chat's they want to play, while others wait in the queue. */
  const [asked, setAsked] = useState({ open: false, link: '' });
  // The chat's lines are remembered by these, so they stay the same functions.
  const chat = useMemo(
    (): ChatFilm => ({
      film: key ? { id: key, position: player.time } : null,
      onSeek: player.seek,
      onQueue: (link) => void bringing((it) => it.queueLink(player, link)),
      onPlay: (link) => {
        if (player.room.get().queue?.items.length) setAsked({ open: true, link });
        else void bringing((it) => it.playLink(player, link));
      },
    }),
    [key, player],
  );
  return {
    ...film,
    slots: {
      ...film.slots,
      controls: film.slots.controls || <NoFilmControls session={session} />,
      // A companion is a remote: its controls stay, there is no picture for them to be in the way of.
      busy: film.slots.busy || second,
    },
    sheets: (
      <>
        {film.sheets}
        <PlayOrAddSheet
          {...asked}
          onClose={() => setAsked((was) => ({ ...was, open: false }))}
          player={player}
          plays={t('Play it now for everyone')}
          onPick={(way) => void bringing((it) => (way === 'now' ? it.playLink : it.queueLink)(player, asked.link))}
        />
      </>
    ),
    chat,
    /** There's a picture here to put light around. */
    lit: key !== null && !second && !elsewhere,
  };
}

function Marks({ session: { reactions, playback } }: { session: RoomSession }) {
  const { player } = playback;
  const marks = useStore(reactions.marks);
  const film = useSelect(player.room, (r) => r.film?.key ?? null);
  const length = useSelect(player.clock, (c) => c.length);
  return length ? <SeekMarks marks={marks} film={film} duration={length} /> : null;
}
