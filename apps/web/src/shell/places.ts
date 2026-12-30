import type { Phrase } from '@sang/words';
import { CircleUserRound, House, LibraryBig, Tv } from 'lucide-react';
import type { Icon } from '@/ui';

export type Place = 'home' | 'rooms' | 'library' | 'you';
export interface PlaceLink {
  id: Place;
  label: Phrase;
  href: string;
  icon: Icon;
}
/** The four places. The + in the middle of the phone's bar is a thing to do, not a place. */
export const PLACES: readonly PlaceLink[] = [
  { id: 'home', label: 'Home', href: '/', icon: House },
  { id: 'rooms', label: 'Rooms', href: '/rooms', icon: Tv },
  { id: 'library', label: 'Library', href: '/library', icon: LibraryBig },
  { id: 'you', label: 'You', href: '/you', icon: CircleUserRound },
];

/** Which one is lit for an address. Every page belongs to one, so one is always lit. */
export function placeOf(path: string): Place | null {
  if (path === '/') return 'home';
  if (/^\/(rooms|r)(\/|$)/.test(path)) return 'rooms';
  if (/^\/(library|playlist|video|l|share)(\/|$)/.test(path)) return 'library';
  if (/^\/(you|admin|storage)(\/|$)/.test(path)) return 'you';
  return null;
}
