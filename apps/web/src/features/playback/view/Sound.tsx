import { t } from '@sang/words';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import type { ComponentType, HTMLAttributes, MouseEvent, ReactNode } from 'react';
import { useStore } from '@/app/useStore.ts';
import { type Icon, IconButton } from '@/ui';
import type { Player } from '../player/player.ts';

/** Another one can do more with a press, such as holding it to stop hearing the call. */
export type SoundButton = ComponentType<{ label: string; icon: Icon; onClick: (e: MouseEvent) => void }>;

export const FilmSoundButton = (
  p: { label: string; icon: Icon; dot?: ReactNode } & HTMLAttributes<HTMLButtonElement>,
) => <IconButton look="clear" {...p} />;

/**
 * How loud the film is here. With a mouse the line to set it opens beside the button; under a finger the button only
 * mutes, for a phone has its own keys.
 */
export function Sound({
  player,
  slider,
  button: Button = FilmSoundButton,
}: {
  player: Player;
  slider?: boolean;
  button?: SoundButton | undefined;
}) {
  const { level, muted } = useStore(player.volume);
  const heard = muted ? 0 : level;
  return (
    <div className="group/sound flex items-center">
      <Button
        label={muted ? t('Sound on') : t('Mute')}
        icon={heard === 0 ? VolumeX : heard < 0.5 ? Volume1 : Volume2}
        onClick={() => player.setMuted(!muted)}
      />
      {slider && (
        <input
          type="range"
          aria-label={t('Volume')}
          min={0}
          max={1}
          step={0.05}
          value={heard}
          onChange={(e) => player.setVolume(Number(e.target.value))}
          className="hidden h-9 w-0 cursor-pointer accent-(--on-film) opacity-0 transition-[width,opacity,margin] duration-(--quick) focus-visible:mx-2 focus-visible:w-20 focus-visible:opacity-100 mouse:block mouse:group-hover/sound:mx-2 mouse:group-hover/sound:w-20 mouse:group-hover/sound:opacity-100"
        />
      )}
    </div>
  );
}
