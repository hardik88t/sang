// `?long`: every name as long as Sang lets it be, films named as files are, and rows that say everything they can.
// What fits with "Ember Road" says little about what people really have.

const ON = new URLSearchParams(location.search).has('long');

const film = (s: string) =>
  s.length > 50
    ? s
    : s.length % 2
      ? `${s.replaceAll(' ', '.')}.2019.Directors.Cut.2160p.WEB_DL.DDP5.1.Atmos.H.265_made_up`
      : `${s}, or how the people at the far end of the bay learned to live with the fog and each other`;
const fill = (s: string, with_: string, most: number) => (s + with_).slice(0, most);
export const person = (s: string) => (ON ? fill(s, '_mmmmmmmmmmmmmmmmmmmmmmmm', 24) : s);

const PEOPLE = new Set(['here', 'people', 'added', 'blocked', 'username', 'owner', 'by']);
const by = (key: string, s: string): string => {
  if (key === 'title' || key === 'last' || key === 'film') return film(s);
  if (key === 'name') return s.length > 30 ? s : fill(s, ' with everybody we have ever known at home', 40);
  if (key === 'sub') return `${s} · In Slow weekends with everybody and 12 more · Unlisted`;
  if (key === 'facts') return `${s} for the whole street`;
  return PEOPLE.has(key) ? person(s) : s;
};
function walk(at: unknown, key: string): unknown {
  if (typeof at === 'string') return by(key, at);
  if (Array.isArray(at)) return at.map((one) => walk(one, key));
  if (!at || typeof at !== 'object') return at;
  return Object.fromEntries(Object.entries(at).map(([k, v]) => [k, walk(v, k)]));
}
export const long = <T>(data: T): T => (ON ? (walk(data, '') as T) : data);
