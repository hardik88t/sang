// The app's own player, which is fetched only in the app, for the first film it's asked about.
import type { PlayerLook } from '@sang/bridge';
import type { NativePlayer } from '@sang/bridge/web';
import type { Rect } from './box.ts';
import type { PhoneOptions, PhoneScreen } from './phone.ts';

interface InApp extends Omit<PhoneOptions, 'seen'> {
  box: HTMLElement;
  /** All of its picture, on the page. */
  whole(): Rect | null;
  /** It's there, and knows nothing yet. */
  came(): void;
}

export function createInApp(app: NativePlayer | null, { box, whole, came, ...options }: InApp) {
  let screen: PhoneScreen | null = null;
  let over = false;
  async function look(url: string, mime?: string): Promise<PlayerLook> {
    const [{ createPhoneScreen }, { createUnder }] = await Promise.all([
      import('./phone.ts'),
      import('@/features/phone/under.ts'),
    ]);
    if (!app || over) throw new Error('Nobody to ask');
    if (!screen) {
      const under = createUnder(app);
      screen = createPhoneScreen(app, {
        ...options,
        seen: (how) => (how === 'no' ? under.hide() : under.show(box, whole, how === 'yes')),
      });
      came();
    }
    return screen.look(url, mime);
  }
  return {
    /** Asks it what's in a film. null: there's no app, or it has no player. */
    look: app && look,
    /** null: nobody asked it yet. */
    screen: () => screen,
    destroy() {
      over = true;
      screen?.destroy();
    },
  };
}
