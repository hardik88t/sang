import { t } from '@sang/words';
import { Still } from '@/ui';

export interface NextFilm {
  id: string;
  title: string;
  poster?: string | null;
  /** "added by leo" */
  sub?: string;
}

/** What waits in the queue, on a laptop with room to spare under the film. A tap puts it on. */
export function UpNext({ films, onPlay }: { films: readonly NextFilm[]; onPlay: (id: string) => void }) {
  if (!films.length) return null;
  return (
    <section aria-label={t('Next in the queue')}>
      <ul className="flex gap-4">
        {films.slice(0, 3).map((f, i) => (
          <li key={f.id} className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onPlay(f.id)}
              className="flex w-full items-center gap-3 rounded-film text-left mouse:hover:bg-raised"
            >
              <span className="w-32 shrink-0">
                <Still title={f.title} src={f.poster} bare />
              </span>
              <span className="min-w-0">
                <span className="block text-muted text-small">{i ? t('Then') : t('Next')}</span>
                <span className="line-clamp-2 font-semibold text-label">{f.title}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
