/** What must be there by now. If it isn't, that's a mistake in this code, and it says so at once. */
export function sure<T>(it: T | null | undefined): T {
  if (it === null || it === undefined) throw new Error('Something that must be there is missing');
  return it;
}
