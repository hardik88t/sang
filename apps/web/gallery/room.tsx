import { t } from '@sang/words';
import {
  ArrowUp,
  Captions,
  Download,
  Info,
  ListPlus,
  ListVideo,
  Lock,
  Maximize,
  MessageCircle,
  PhoneCall,
  Settings2,
  SmilePlus,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controls, FilmButton, NewDot } from '@/screens/room/Controls.tsx';
import { roomMenu } from '@/screens/room/menu.ts';
import { NoFilm } from '@/screens/room/NoFilm.tsx';
import { PeopleHere } from '@/screens/room/PeopleHere.tsx';
import { type Ending, RoomEnded } from '@/screens/room/RoomEnded.tsx';
import { RoomFrame } from '@/screens/room/RoomFrame.tsx';
import { useStage } from '@/screens/room/stage.ts';
import { UpNext } from '@/screens/room/UpNext.tsx';
import { Button, cx, Face, FilmRow, IconButton, say, span } from '@/ui';
import { FILMS, ME, ROOMS } from './data.ts';
import { person } from './long.ts';
import { go } from './router.tsx';

const nope = () => {};
const F = FILMS as Record<string, (typeof FILMS)[keyof typeof FILMS]>;
const NEXT = Object.values(F).slice(1, 4);

/** The frame of a room with stand-ins in its slots: the real circles, chat and player are drawn by their own parts. */
export function RoomScreen({ query, mini }: { query: URLSearchParams; mini: boolean }) {
  const on = query.get('film') !== 'none';
  const [playing, setPlaying] = useState(query.get('paused') === null);
  const ended = query.get('ended') as Ending | null;
  if (ended) return <RoomEnded why={ended} onAgain={nope} />;
  const film = F.lantern as (typeof FILMS)[keyof typeof FILMS];
  const here = query.get('alone') === null ? ['asha', 'mira', 'leo', 'noor'].map(person) : [ME];
  const share = () => say(t('Room link copied'));
  const solo = query.get('solo') !== null;
  return (
    <RoomFrame
      room={
        solo
          ? null
          : {
              id: 'friday',
              name: ROOMS[0]?.name ?? '',
              here,
              me: ME,
              line: query.get('notice') === 'lost' ? 'coming' : 'good',
            }
      }
      film={
        on
          ? { title: film.title, facts: `${span(6720)}${solo ? '' : ` · ${t('added by {name}', { name: 'mira' })}`}` }
          : null
      }
      running={on && playing}
      mini={mini}
      queued={on ? NEXT.length : 0}
      place={{ at: on ? 1 : 0, of: on ? NEXT.length + 1 : 0, name: on ? 'Rainy days' : undefined }}
      menu={roomMenu({
        addVideos: nope,
        playLink: nope,
        saveQueue: nope,
        share,
        details: () => go('/rooms/friday'),
        level: nope,
        reactions: nope,
        companion: { on: false, set: nope },
        settings: () => go('/you/settings'),
        leave: () => go('/'),
      })}
      stage={
        on ? <FakeFilm src={film.poster ?? ''} /> : <NoFilm room={ROOMS[0]?.name ?? ''} onPick={nope} onLink={nope} />
      }
      controls={on && <FakeControls playing={playing} onToggle={() => setPlaying((p) => !p)} />}
      over={on && <Over />}
      notice={
        query.get('notice') === 'lost' ? (
          t('Connection lost. Coming back…')
        ) : query.get('notice') ? (
          <>
            {t('Waiting for {names}', { names: 'leo' })}
            <Button small look="glass">
              {t('Play anyway')}
            </Button>
          </>
        ) : null
      }
      circles={!solo && <FakeCircles names={here.slice(0, Number(query.get('call') ?? 3))} />}
      side={{
        ...(solo ? {} : { chat: <FakeChat /> }),
        queue: (
          <ul>
            {NEXT.map((f) => (
              <FilmRow key={f.id} film={f} menu={[[{ label: t('Take out'), icon: Trash2, onSelect: nope }]]} />
            ))}
          </ul>
        ),
        ...(solo
          ? {}
          : {
              people: (
                <PeopleHere
                  onShare={share}
                  menuOf={(p) =>
                    p.me
                      ? []
                      : [
                          [
                            {
                              label: t('Block {name} from this room', { name: p.name }),
                              icon: Trash2,
                              danger: true,
                              onSelect: nope,
                            },
                          ],
                        ]
                  }
                  people={here.map((name, i) => ({
                    name,
                    me: i === 0,
                    inCall: i < 3,
                    muted: i === 1,
                    away: i === 3,
                    owner: i === 0,
                  }))}
                />
              ),
            }),
      }}
      filmMenu={[
        [
          { label: t('Film details'), icon: Info, onSelect: () => go('/video/lantern') },
          { label: t('Save to playlist'), icon: ListPlus, onSelect: nope },
          { label: t('Download'), icon: Download, note: t('To watch without internet, in Sang'), onSelect: nope },
        ],
      ]}
      next={<UpNext films={NEXT.map(({ id, title, poster }) => ({ id, title, poster }))} onPlay={nope} />}
      onSmall={() => go('/library')}
      onOpen={() => go('/r/friday')}
      onLeave={() => go('/?room=left')}
      onShare={share}
      onToggle={() => setPlaying((p) => !p)}
    />
  );
}

/** A tap shows the controls and hides them, as the player's own gestures do. */
function FakeFilm({ src }: { src: string }) {
  const { awake, wake, rest } = useStage();
  return (
    <button type="button" tabIndex={-1} aria-hidden onClick={awake ? rest : wake} className="size-full">
      <img src={src} alt="" className="size-full object-cover" />
    </button>
  );
}

function FakeControls({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  const { layout, side, setSide, awake } = useStage();
  const upright = layout === 'upright';
  const swap = (to: 'chat' | 'queue') => () => setSide(side === to ? null : to);
  return (
    <Controls
      playing={playing}
      onToggle={onToggle}
      time={layout === 'tall' ? '38:20' : '38:20 / 1:52:10'}
      seek={
        <div className={cx('group flex items-center', upright ? 'h-1' : 'h-5')}>
          <span className="relative h-1 w-full rounded-full bg-track">
            <span className="absolute inset-y-0 left-0 w-3/5 rounded-full bg-white/35" />
            <span className="absolute inset-y-0 left-0 w-[34%] rounded-full bg-accent" />
            {awake && <span className="-translate-1/2 absolute top-1/2 left-[34%] size-3.5 rounded-full bg-accent" />}
          </span>
        </div>
      }
      start={layout === 'wide' && <FilmButton label={t('Sound')} icon={Volume2} onClick={nope} />}
      end={
        <>
          <FilmButton label={t('Leave the call')} icon={PhoneCall} on onClick={nope} />
          {!upright && (
            <>
              <FilmButton label={t('Queue')} icon={ListVideo} on={side === 'queue'} onClick={swap('queue')} />
              <FilmButton
                label={t('Chat')}
                icon={MessageCircle}
                on={side === 'chat'}
                onClick={swap('chat')}
                dot={side !== 'chat' && <NewDot />}
              />
            </>
          )}
          {layout !== 'tall' && <FilmButton label={t('Captions')} icon={Captions} onClick={nope} />}
          <FilmButton label={t('Film settings')} icon={Settings2} onClick={nope} />
          {(layout === 'side' || layout === 'tall') && (
            <FilmButton label={t('Lock the screen')} icon={Lock} onClick={nope} />
          )}
          <FilmButton
            label={t('Fullscreen')}
            icon={Maximize}
            onClick={() =>
              void (document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen())
            }
          />
        </>
      }
    />
  );
}

/** Where the emoji bar and the chat's pop-ups lie when no chat is open. */
function Over() {
  const { layout, side } = useStage();
  if (layout === 'upright' || side === 'chat') return null;
  return (
    <>
      <div className="-translate-y-1/2 absolute top-1/2 right-[calc(10px+var(--cut-r))] flex flex-col gap-1.5 text-2xl opacity-80">
        {['😂', '😍', '😱', '🔥'].map((e) => (
          <span key={e} className="text-[26px] leading-none">
            {e}
          </span>
        ))}
      </div>
      <p
        className={cx(
          'words-on-film absolute bottom-[calc(var(--foot)+12px)] left-[calc(12px+var(--cut-l))] flex items-center gap-2 text-label transition-[bottom] duration-(--enter)',
        )}
      >
        <Face name="leo" size={20} /> <b>leo</b> the lighthouse again!
      </p>
    </>
  );
}

function FakeCircles({ names }: { names: readonly string[] }) {
  const [box, setBox] = useState<DOMRect | null>(null);
  useEffect(() => {
    const el = document.querySelector('[data-stage]');
    if (!el) return;
    // Small in a corner, the film leaves them where they were.
    const look = () => !document.querySelector('[data-corner]') && setBox(el.getBoundingClientRect());
    const watch = new ResizeObserver(look);
    watch.observe(el);
    watch.observe(document.body);
    return () => watch.disconnect();
  }, []);
  if (!box) return null;
  const size = Math.max(60, Math.min(96, 0.14 * Math.min(innerWidth, innerHeight)));
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-30 flex gap-2.5"
      style={{ top: box.top + 12, right: innerWidth - box.right + 12 }}
    >
      {names.map((n, i) => (
        <span
          key={n}
          className="rounded-full opacity-90 shadow-float"
          style={{ boxShadow: `0 0 0 2.5px var(${i === 1 ? '--ring-speaking' : '--ring-idle'})` }}
        >
          <Face name={n} size={size} />
        </span>
      ))}
    </div>
  );
}

const SAID = [
  ['mira', 'who left the kettle on 😅'],
  ['leo', 'mine, sorry! starting in a minute'],
  ['mira', 'the colours in this one'],
  ['asha', 'wait, was that the keeper’s brother?'],
  ['leo', '12:04 look at the window'],
  ['mira', 'NO WAY'],
];
function FakeChat() {
  return (
    <>
      <ol className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-hidden px-4 py-3">
        <li className="text-center text-muted text-small">
          {t('{names} joined', { names: t('{first} and {n} others', { first: 'asha', n: 3 }) })}
        </li>
        {SAID.map(([who, text]) => (
          <li key={text} className="flex gap-3">
            <Face name={who ?? ''} size={28} className="mt-0.5" />
            <span>
              <span className="block text-muted text-small">{who}</span>
              <span className="block text-label">{text}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="flex shrink-0 items-center gap-1 border-line border-t p-2 pb-[max(8px,var(--safe-b))]">
        <IconButton label={t('Reactions')} icon={SmilePlus} />
        <input
          aria-label={t('Chat message')}
          placeholder={t('Chat…')}
          className="h-11 min-w-0 flex-1 rounded-full bg-raised px-4 text-body outline-none placeholder:text-muted mouse:h-9 mouse:text-label"
        />
        <IconButton label={t('Send')} icon={ArrowUp} />
      </div>
    </>
  );
}
