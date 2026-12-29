/** Suggestions for a room with no name yet. */
const NAMES = [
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
/** Never the one they already have. */
export function suggestName(not = '', random = Math.random): string {
  const rest = NAMES.filter((n) => n !== not);
  return rest[Math.floor(random() * rest.length)] ?? 'Cozy Sofa';
}
export const ROOM_NAME_MAX = 40;
