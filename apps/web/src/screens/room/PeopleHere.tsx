import { t } from '@sang/words';
import {
  Download,
  EyeOff,
  LoaderCircle,
  MicOff,
  Phone,
  Rewind,
  Share2,
  TabletSmartphone,
  TriangleAlert,
  WifiOff,
} from 'lucide-react';
import { Button, Face, type Icon, type MenuGroups, MoreMenu } from '@/ui';

/** What may keep the film from going as it should with someone. `out`: Sang is out of their sight. */
export type FilmSign = 'weak' | 'out' | 'load' | 'behind';

export interface PersonHere {
  name: string;
  /** "You" is said instead of the name. */
  me?: boolean;
  /** Their line is cut; their place is kept for a moment. */
  away?: boolean;
  inCall?: boolean;
  muted?: boolean;
  twoDevices?: boolean;
  owner?: boolean;
  /** How much of the film that is on has been saved on their device. */
  pct?: number | null;
  film?: readonly FilmSign[];
}
type State = [Icon, string];

function signOf(sign: FilmSign): State {
  switch (sign) {
    case 'weak':
      return [TriangleAlert, t('Weak internet')];
    case 'out':
      return [EyeOff, t('Away from Sang')];
    case 'load':
      return [LoaderCircle, t('Film is loading')];
    case 'behind':
      return [Rewind, t('Behind the others')];
  }
}

function stateOf(p: PersonHere): State | null {
  if (p.inCall) return p.muted ? [MicOff, t('In the call, muted')] : [Phone, t('In the call')];
  return p.twoDevices ? [TabletSmartphone, t('On two devices')] : null;
}

/** Everyone inside. `menuOf` is empty for whoever may not send people out. */
export function PeopleHere({
  people,
  menuOf,
  onShare,
}: {
  people: readonly PersonHere[];
  menuOf: (person: PersonHere) => MenuGroups;
  onShare: () => void;
}) {
  return (
    <>
      <ul aria-label={t('People here')} className="pt-1">
        {people.map((p) => {
          const state = stateOf(p);
          const states: State[] = p.away
            ? [[WifiOff, t('Lost the connection')]]
            : [...(p.film ?? []).slice(0, 2).map(signOf), ...(state ? [state] : [])];
          return (
            <li key={p.name} className="flex min-h-14 items-center gap-3">
              <Face name={p.name} size={40} className={p.away ? 'opacity-45' : undefined} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.me ? t('You') : p.name}</span>
                {states.length > 0 ? (
                  <span className="flex flex-wrap gap-x-3 text-muted text-small">
                    {states.map(([StateIcon, words]) => (
                      <span key={words} className="flex items-center gap-1.5">
                        <StateIcon size={14} aria-hidden />
                        {words}
                      </span>
                    ))}
                  </span>
                ) : (
                  p.owner && <span className="block text-muted text-small">{t('Made this room')}</span>
                )}
              </span>
              {!p.away && typeof p.pct === 'number' && (
                <span
                  title={t('{pct}% of the film is saved on their device', { pct: p.pct })}
                  className="flex items-center gap-1 text-muted text-small"
                >
                  <Download size={14} aria-hidden />
                  <span aria-hidden className="numbers">
                    {p.pct}%
                  </span>
                  <span className="sr-only">{t('{pct}% of the film is saved on their device', { pct: p.pct })}</span>
                </span>
              )}
              <MoreMenu name={p.name} groups={menuOf(p)} className="-mr-2" />
            </li>
          );
        })}
      </ul>
      <Button icon={Share2} wide onClick={onShare} className="mt-3">
        {t('Share link')}
      </Button>
    </>
  );
}
