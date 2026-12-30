// The steps of the switch from today's Sang to this one that aren't a deploy: docs/switch.md. Run by hand, one at a time,
// with .github/workflows/stable.yml. Each one can be taken back by another, and looks first whether it's safe.
import { type Cloudflare, cloudflare } from './cloudflare.ts';
import { SHARED, WORKER } from './config.ts';
import { isLive } from './live.ts';

/** Today's Sang, from `main`. */
export const TODAY = 'sang';
/** Its timer, as its wrangler.jsonc has it. */
const HOURLY = '0 * * * *';

export const STEPS = ['timer-off', 'timer-on', 'address-to-stable', 'address-back'] as const;
export type Step = (typeof STEPS)[number];

/** Null when it may be done, otherwise why not. */
export async function whyNot(step: Step, address: string, at: Cloudflare, shared = SHARED): Promise<string | null> {
  if (step === 'timer-on') {
    // Its nightly clean-up deletes every film that its own database doesn't know.
    return shared ? 'The new Sang keeps films in the same bucket, and today’s clean-up would delete them' : null;
  }
  if (step === 'timer-off') return null;
  if (step === 'address-back')
    return (await at.timersOf(TODAY)).length ? 'Today’s timer is on: turn it off first' : null;
  if (!shared) return 'SHARED in config.ts is still false';
  if ((await at.timersOf(TODAY)).length) return 'Today’s timer is on: turn it off first';
  if (!(await at.timersOf(WORKER.stable)).length) return 'Stable has no timer yet: put it live once more first';
  const now = await at.workerAt(address);
  return now === TODAY || now === WORKER.stable ? null : 'Neither of the two has the address now';
}

export async function take(step: Step, address: string, at: Cloudflare, shared = SHARED): Promise<void> {
  const why = await whyNot(step, address, at, shared);
  if (why) throw new Error(why);
  if (step === 'timer-off') return at.setTimers(TODAY, []);
  if (step === 'timer-on') return at.setTimers(TODAY, [HOURLY]);
  await at.moveAddress(address, step === 'address-back' ? TODAY : WORKER.stable);
}

async function main(asked: string | undefined) {
  const step = STEPS.find((one) => one === asked);
  const address = process.env.SANG_WORKER_DOMAIN;
  if (!step || !address) throw new Error(`Set SANG_WORKER_DOMAIN, and say which step: ${STEPS.join(', ')}`);
  const at = cloudflare();
  const version = step === 'address-to-stable' ? await at.variableOf(WORKER.stable, 'VERSION') : null;
  await take(step, address, at);
  console.info(`Done: ${step}`);
  if (!version) return;
  const wrong = await isLive(address, version, { patience: 120_000 });
  if (!wrong) return console.info(`Version ${version} answers at the main address`);
  await take('address-back', address, at);
  throw new Error(`The new Sang didn’t work there, and today’s has the address again. Last: ${wrong}`);
}
if (import.meta.main) await main(process.argv[2]);
