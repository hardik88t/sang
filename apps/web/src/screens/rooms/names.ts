/** Suggestions for a room with no name yet. */
import { type Phrase, t } from '@sang/words';

const NAMES: readonly Phrase[] = [
  'Midnight Popcorn',
  'Cozy Sofa',
  'Starlight Cinema',
  'Friday Flicks',
  'Velvet Screen',
  'Late Night Reel',
  'Rooftop Cinema',
  'Silver Screen',
  'Golden Hour Watch',
  'Cloud Nine Theater',
  'Sunset Screening',
  'Blanket Fort',
  'Backrow Club',
  'Popcorn Palace',
  'Moonlit Matinee',
  'Weekend Binge',
];
/** One of these and one of those make some hundreds more. In Gujarati the first never changes with the second. */
const KINDS: readonly Phrase[] = [
  'Golden',
  'Silver',
  'Velvet',
  'Magic',
  'Pink',
  'Secret',
  'Happy',
  'Quiet',
  'Lucky',
  'Royal',
  'Wild',
  'Electric',
  'Cosmic',
  'Colourful',
  'Retro',
  'Turbo',
  'Monsoon',
  'Midnight',
  'Desert',
  'Neon',
];
const PLACES: readonly Phrase[] = [
  'Cinema',
  'Theater',
  'Club',
  'Popcorn',
  'Sofa',
  'Balcony',
  'Lounge',
  'Matinee',
  'Palace',
  'Fort',
  'Premiere',
  'Reel',
  'Show',
  'Studio',
  'Hideout',
  'Corner',
  'Garden',
  'Carnival',
  'Island',
  'Train',
  'Camp',
];
const words = (name: string) => name.toLowerCase().split(/\s+/);

/** One that shares no word with the names that are there, so that they don't all sound alike. */
export function suggestName(taken: readonly string[] = [], random = Math.random): string {
  const mixed = KINDS.flatMap((kind) => PLACES.map((place) => `${t(kind)} ${t(place)}`));
  const all = [...new Set([...NAMES.map((name) => t(name)), ...mixed])];
  const used = new Set(taken.flatMap(words));
  const other = all.filter((name) => !words(name).some((word) => used.has(word)));
  const free = other.length ? other : all.filter((name) => !taken.includes(name));
  return free[Math.floor(random() * free.length)] ?? t('Cozy Sofa');
}
export const ROOM_NAME_MAX = 40;
/** Named after the film, cut where a word ends. */
export function nameAfter(title: string, most = ROOM_NAME_MAX): string {
  const name = title.trim();
  if (name.length <= most) return name || t('Film night');
  const cut = name.slice(0, most + 1).replace(/\s+\S*$/, '');
  return cut.length <= most ? cut : name.slice(0, most);
}
