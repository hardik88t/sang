import { fetched, say, type Unfetched } from '@/ui';

type Bring = typeof import('./bring.ts');

/** Uses `bring.ts`, which is fetched when something is brought: a room opens without it. */
export async function bringing(use: (bring: Bring) => Promise<unknown>): Promise<void> {
  let bring: Bring;
  try {
    bring = await fetched(() => import('./bring.ts'));
  } catch (error) {
    say((error as Unfetched).message, { bad: true });
    return;
  }
  await use(bring);
}
