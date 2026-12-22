import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Status = { state: string; pct: number } | null;
const starts: { src: string; status: (s: Status) => void }[] = [];
let report: (s: Status) => void = () => {};
vi.mock('../saver', () => ({
  canSaveFilms: () => true,
  driveFilmSrc: async () => null,
  createFilmSaver: (onChange: (s: Status) => void) => {
    report = onChange;
    return { start: (src: string) => { starts.push({ src, status: onChange }); return new Promise(() => {}); }, stop: () => onChange(null) };
  },
}));
vi.mock('../api', () => ({ api: { filmSource: async (m: string) => ({ src: `/media/${m}` }) } }));
vi.mock('sonner', () => ({ toast: { success: () => {}, error: () => {}, info: () => {}, warning: () => {} } }));

const tick = () => new Promise((r) => setTimeout(r, 0));
const kept = new Map<string, string>();
let dl: typeof import('../downloads');
const state = (m: string) => { const d = dl.getDownloads().items.get(m); return d && [d.state, d.pct]; };
const load = async () => { vi.resetModules(); starts.length = 0; dl = await import('../downloads'); };

beforeEach(async () => {
  kept.clear();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  await load();
});
afterEach(() => vi.unstubAllGlobals());

describe('pausing a download', () => {
  it('stops where it is, lets the next one go, and carries on after it', async () => {
    dl.enqueueDownloads([{ movie: 'a', title: 'A' }, { movie: 'b', title: 'B' }]);
    await tick();
    report({ state: 'saving', pct: 40 });
    expect(state('a')).toEqual(['downloading', 40]);
    dl.pauseDownload('a');
    await tick();
    expect(state('a')).toEqual(['paused', 40]);
    expect(state('b')).toEqual(['downloading', 0]);
    dl.enqueueDownload({ movie: 'a', title: 'A' });
    expect(state('a')).toEqual(['queued', 40]);
    report({ state: 'saved', pct: 100 });
    await tick();
    expect([state('a')![0], state('b')]).toEqual(['downloading', ['done', 100]]);
    expect(starts.map((s) => s.src)).toEqual(['/media/a', '/media/b', '/media/a']);
  });

  it('paused and carried on at once, before the film’s address was known: one download', async () => {
    const job = { movie: 'a', title: 'A' };
    dl.enqueueDownload(job);
    dl.pauseDownload('a');
    dl.enqueueDownload(job);
    await tick();
    expect(state('a')).toEqual(['downloading', 0]);
    expect(starts).toHaveLength(1);
    report({ state: 'saved', pct: 100 });
    await tick();
    expect(state('a')).toEqual(['done', 100]);
  });

  it('stays paused after a reload, and stopping it forgets it', async () => {
    dl.enqueueDownload({ movie: 'a', title: 'A' });
    await tick();
    report({ state: 'saving', pct: 25 });
    dl.pauseDownload('a');
    await load();
    expect(state('a')).toEqual(['paused', 25]);
    await tick();
    expect(starts).toHaveLength(0);
    dl.cancelDownload('a');
    expect([state('a'), kept.size]).toEqual([undefined, 0]);
  });
});
