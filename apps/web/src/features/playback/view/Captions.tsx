import { useSelect, useStore } from '@/app/useStore.ts';
import { CAPTION_SIZES, type Playback } from '../playback.ts';

/** What is said, over the lower edge of the film and above the controls. A size of its own for each person. */
export function Captions({ playback: { player, look } }: { playback: Playback }) {
  const { lines, on } = useStore(player.captions.state);
  const size = useSelect(look, (l) => l.captionSize);
  // YouTube draws its own.
  if (!on || !lines.length) return null;
  return (
    <div
      className="pointer-events-none absolute inset-x-[6%] bottom-[calc(var(--foot,0px)+3.5%)] text-center transition-[bottom] duration-(--enter)"
      style={{ fontSize: `calc(clamp(13px, 4.8cqh, 40px) * ${CAPTION_SIZES[size]})` }}
    >
      {lines.map((line, i) => (
        <p key={i} className="whitespace-pre-line leading-[1.35]">
          <span className="box-decoration-clone rounded-chip bg-film-shade px-[0.4em] py-[0.1em] text-on-film">
            {line}
          </span>
        </p>
      ))}
    </div>
  );
}
