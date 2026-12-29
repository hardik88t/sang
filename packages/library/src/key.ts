import { type Answer, askJson, type Google, Problem, record } from './ask.ts';

/**
 * What Google makes of Sang's key. `wrong`: it doesn't know it. `site`: not from this address. `service`: not for this.
 * `spent`: the day's share is used up. `busy`: asked too often just now. `silent`: Google itself has a problem.
 */
export type KeyState = 'works' | 'wrong' | 'site' | 'service' | 'spent' | 'busy' | 'refused' | 'silent';

/** Read out of an answer of Drive or YouTube. A video that isn't there says that the key itself is fine. */
export function keyState({ ok, status, data }: Answer): KeyState {
  if (ok || status === 404) return 'works';
  if (status >= 500) return 'silent';
  const said = JSON.stringify(record(data.error));
  if (/API_KEY_INVALID|API key (not valid|not found|expired)/i.test(said)) return 'wrong';
  if (/accessNotConfigured|SERVICE_DISABLED|API_KEY_SERVICE_BLOCKED/.test(said)) return 'service';
  // `downloadQuotaExceeded` is about one film, not about the key.
  if (/"(dailyLimitExceeded|quotaExceeded)"|PerDay/.test(said)) return 'spent';
  if (status === 429 || /rateLimitExceeded/i.test(said)) return 'busy';
  if (/API_KEY_|ACCESS_DENIED|API key|referer/i.test(said)) return 'site';
  return 'refused';
}

const NOTHING = 'no-such-file-just-trying-the-key';
const DRIVE = `https://www.googleapis.com/drive/v3/files/${NOTHING}?fields=id&supportsAllDrives=true`;
const YOUTUBE = 'https://youtube.googleapis.com/youtube/v3/videos?part=id&id=-----------';

/** Asks Google for something that isn't there, the way it's asked for films: only the key is being tried. */
export async function tryKey(google: Google & { key: string }): Promise<{ drive: KeyState; youtube: KeyState }> {
  const ask = async (url: string, who: string): Promise<KeyState> => {
    try {
      return keyState(await askJson(google, `${url}&key=${encodeURIComponent(google.key)}`, who));
    } catch (error) {
      if (error instanceof Problem) return 'silent';
      throw error;
    }
  };
  const [drive, youtube] = await Promise.all([ask(DRIVE, 'Google Drive'), ask(YOUTUBE, 'YouTube')]);
  return { drive, youtube };
}
