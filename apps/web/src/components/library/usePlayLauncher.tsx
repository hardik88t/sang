// Playing a video from outside a room: it plays solo at once, with the rest of
// the playlist or folder it came from as the queue. With a room open in the mini
// player it asks first: add it to that room's queue, play it there for everyone,
// or watch it solo. Offline, only a copy saved on this device plays.
import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { ListPlus, Play, User } from 'lucide-react';
import { toast } from 'sonner';
import { roomSocket } from '@/lib/roomSocket';
import { playAllAfter, queueMessage, type PlayAllItem } from '@/lib/playAll';
import { listSavedFilms, type SavedFilmEntry } from '@/lib/saver';
import { SOLO_ROOM } from '@/lib/soloRoom';
import { useDownloads } from '@/lib/downloads';
import { useShell } from '@/components/ShellContext';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/primitives';

interface Pick {
  path: string;
  title: string;
  pos?: number;
  /** What comes after it, and from which playlist or folder. */
  rest?: PlayAllItem[];
  from?: string;
  /** The whole playlist, in order. */
  all?: PlayAllItem[];
}

export function usePlayLauncher() {
  const navigate = useNavigate();
  const { mini, activeWatch, openWatch } = useShell();
  const room = mini && mini.roomId !== SOLO_ROOM ? mini : null;
  const downloads = useDownloads();
  const [saved, setSaved] = useState<SavedFilmEntry[]>([]);
  const [pick, setPick] = useState<Pick | null>(null);

  useEffect(() => {
    void listSavedFilms().then(setSaved).catch(() => {});
  }, [downloads.finished]);

  const savedFor = (path: string) => saved.find((s) => s.movie === path || s.path === path) || saved.find((s) => s.path.includes(encodeURIComponent(path)));
  const at = (pos?: number) => (pos && pos > 30 ? { t: Math.floor(pos) } : {});

  const playIn = (roomId: string, { path, pos, rest = [], from = '', all }: Pick) => {
    playAllAfter(path, from, rest, all);
    void navigate({ to: '/r/$roomId', params: { roomId }, search: { play: path, ...at(pos) } });
  };
  const playSolo = ({ path, title, pos, rest = [], from = '', all }: Pick) => {
    playAllAfter(path, from, rest, all);
    const search = { play: path, ...(path.startsWith('url:') ? { title } : {}), ...at(pos) };
    // Already open on solo: play it even if it's the one it was opened with.
    if (activeWatch?.roomId === SOLO_ROOM) openWatch({ roomId: SOLO_ROOM, ...search, again: true });
    void navigate({ to: '/solo', search });
  };

  const launch = (path: string, title: string, pos?: number, rest?: PlayAllItem[], from?: string, all?: PlayAllItem[]) => {
    const it: Pick = { path, title, pos, rest, from, all };
    if (!navigator.onLine) {
      const sv = savedFor(path);
      if (sv) void navigate({ to: '/solo', search: { src: sv.path, movie: path, title, ...at(pos) } });
      else toast.info('You are offline — only downloaded films can play right now.');
      return;
    }
    if (room) setPick(it);
    else playSolo(it);
  };

  const sheet = (
    <Sheet open={Boolean(pick && room)} onClose={() => setPick(null)} title={room ? `You’re in ${room.roomName}` : ''} subtitle={pick?.title}>
      {pick && room && (
        <div className="space-y-2 px-5 pb-4">
          <Button
            className="w-full justify-start"
            onClick={() => {
              if (pick.rest?.length) roomSocket.send(queueMessage(pick.from || '', [pick, ...pick.rest]));
              else roomSocket.send({ type: 'queue-add', ...(pick.path.startsWith('url:') ? { url: pick.path.slice(4) } : { movie: pick.path }), title: pick.title });
              toast.success(`Added ${pick.rest?.length ? `${pick.rest.length + 1} videos` : `“${pick.title}”`} to the queue in ${room.roomName}`);
              setPick(null);
            }}
          >
            <ListPlus className="h-4 w-4" />
            Add to the room’s queue
          </Button>
          <Button variant="secondary" className="w-full justify-start" onClick={() => { setPick(null); playIn(room.roomId, pick); }}>
            <Play className="h-4 w-4" />
            Play now for everyone there
          </Button>
          <Button variant="outline" className="w-full justify-start" onClick={() => { setPick(null); playSolo(pick); }}>
            <User className="h-4 w-4" />
            Watch solo{room.inCall ? ' (leaves the room and its call)' : ' (leaves the room)'}
          </Button>
        </div>
      )}
    </Sheet>
  );

  return { launch, sheet, saved };
}
