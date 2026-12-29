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
/** Named after the film, cut where a word ends. */
export function nameAfter(title: string, most = ROOM_NAME_MAX): string {
  const name = title.trim();
  if (name.length <= most) return name || 'Film night';
  const cut = name.slice(0, most + 1).replace(/\s+\S*$/, '');
  return cut.length <= most ? cut : name.slice(0, most);
}
