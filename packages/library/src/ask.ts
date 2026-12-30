// Asking Google, YouTube or a link about a video.

import type { Said } from '@sang/words';

/** `gone`: the video itself doesn't open. The rest says nothing about the video: it's asked again another time. */
export type ProblemKind = 'gone' | 'busy' | 'refused' | 'off' | 'wrong';

/** What a site said, in words for people. */
export class Problem extends Error {
  declare message: Said;
  readonly kind: ProblemKind;
  /** It may still open in someone's own browser: some sites turn servers away. */
  readonly maybe: boolean;

  constructor(kind: ProblemKind, text: Said, { maybe = false } = {}) {
    super(text);
    this.kind = kind;
    this.maybe = maybe;
  }
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface Google {
  fetch: Fetch;
  /** Null: this Sang has none. */
  key: string | null;
  /** The key only works for Sang's own address. */
  referer: string;
}

export interface Answer {
  status: number;
  ok: boolean;
  data: Record<string, unknown>;
}

/** Throws `unreachable` when there's no answer at all. */
export async function askJson(
  { fetch, referer }: Pick<Google, 'fetch' | 'referer'>,
  url: string,
  who: string,
): Promise<Answer> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Referer: referer }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Problem('busy', `${who} didn’t answer. Try again in a while.`);
  }
  const data = (await res.json().catch(() => ({}))) as unknown;
  return { status: res.status, ok: res.ok, data: isRecord(data) ? data : {} };
}

export const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
export const listOf = (x: unknown): Record<string, unknown>[] => (Array.isArray(x) ? x.filter(isRecord) : []);
export const textOf = (x: unknown): string => (typeof x === 'string' ? x : '');
export const record = (x: unknown): Record<string, unknown> => (isRecord(x) ? x : {});
