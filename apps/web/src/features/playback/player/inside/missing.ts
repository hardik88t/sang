/** What browsers tell about a film that plays, each in its own way. */
type Telling = HTMLVideoElement & {
  webkitAudioDecodedByteCount?: number;
  mozHasAudio?: boolean;
};
/** By then there would have been some sound to decode, if there was any. */
const HEARD_BY = 1;
const HAVE_CURRENT_DATA = 2;

/**
 * A browser that can't play a film's sound or its picture plays the rest and says nothing. True when one of them isn't
 * there: the film has none, or this browser can't play it.
 */
export function isMissing(el: HTMLVideoElement): boolean {
  if (el.readyState < HAVE_CURRENT_DATA) return false;
  if (el.videoWidth === 0) return true;
  const { webkitAudioDecodedByteCount: decoded, mozHasAudio } = el as Telling;
  if (mozHasAudio === false) return true;
  let played = 0;
  for (let i = 0; i < el.played.length; i++) played += el.played.end(i) - el.played.start(i);
  return decoded === 0 && played > HEARD_BY;
}
