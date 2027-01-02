import { t } from '@sang/words';
import { ListPlus, Play } from 'lucide-react';
import { useSelect } from '@/app/useStore.ts';
import { Button, count, Sheet } from '@/ui';
import type { Player } from '../playback/player/player.ts';
import type { Way } from './bring.ts';

/** What playing something now does to this many that wait. */
export const replaces = (waiting: number): string | undefined =>
  waiting ? t('It replaces the queue ({videos} waiting)', { videos: count(waiting, 'video') }) : undefined;

/** Under a button that plays something now: the queue never goes without a word. */
export function Replaces({ player }: { player: Player }) {
  const said = replaces(useSelect(player.room, ({ queue }) => queue?.items.length ?? 0));
  return said ? <p className="-mt-1 text-center text-muted text-small">{said}</p> : null;
}

interface Choice {
  player: Player;
  /** What playing it now is called here. */
  plays: string;
  /** What adding it is called. */
  adds?: string;
  /** What is on its way. */
  busy?: Way | null;
  onPick: (way: Way) => void;
}

/** What should happen with what they picked: it waits, or it plays now. */
export function PlayOrAdd({ player, plays, adds = t('Add it to the queue'), busy = null, onPick }: Choice) {
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Button look="main" wide icon={ListPlus} busy={busy === 'next'} onClick={() => onPick('next')}>
        {adds}
      </Button>
      <Button wide icon={Play} busy={busy === 'now'} onClick={() => onPick('now')}>
        {plays}
      </Button>
      <Replaces player={player} />
    </div>
  );
}

/** The same in a sheet of its own, for a link in the chat. */
export function PlayOrAddSheet({ open, onClose, link, onPick, ...choice }: SheetChoice) {
  return (
    <Sheet open={open} onClose={onClose} title={t('Play it now, or add it to the queue?')} note={link}>
      <PlayOrAdd
        {...choice}
        onPick={(way) => {
          onClose();
          onPick(way);
        }}
      />
    </Sheet>
  );
}
export interface SheetChoice extends Choice {
  open: boolean;
  onClose: () => void;
  link: string;
}
