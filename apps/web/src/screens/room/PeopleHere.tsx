import { t } from '@sang/words';
import { MicOff, Phone, Share2, TabletSmartphone, WifiOff } from 'lucide-react';
import { Button, Face, type Icon, type MenuGroups, MoreMenu } from '@/ui';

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
}

function stateOf(p: PersonHere): [Icon, string] | null {
  if (p.away) return [WifiOff, t('Lost the connection')];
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
          const StateIcon = state?.[0];
          return (
            <li key={p.name} className="flex min-h-14 items-center gap-3">
              <Face name={p.name} size={40} className={p.away ? 'opacity-45' : undefined} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.me ? t('You') : p.name}</span>
                {(state || p.owner) && (
                  <span className="flex items-center gap-1.5 text-muted text-small">
                    {StateIcon && <StateIcon size={14} aria-hidden />}
                    {state?.[1] ?? t('Made this room')}
                  </span>
                )}
              </span>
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
