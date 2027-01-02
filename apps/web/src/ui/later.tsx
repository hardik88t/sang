import { t } from '@sang/words';
import { type ComponentType, useEffect, useEffectEvent, useState } from 'react';
import { say } from './toast.tsx';

/** A part of the app that couldn't be fetched, as a sentence for the person. */
export class Unfetched extends Error {
  /** The server answers, but a newer Sang took the place of this one and its parts. Only loading the page again helps. */
  readonly replaced: boolean;

  constructor(replaced: boolean, cause: unknown) {
    super(
      replaced
        ? t('There’s a new Sang. Load the page again to go on')
        : t('Sang can’t be reached. Check your connection'),
      { cause },
    );
    this.replaced = replaced;
  }
}

/** Fetches a part of the app. When that fails it looks why, and tries once more if only the line had dropped. */
export async function fetched<T>(get: () => Promise<T>): Promise<T> {
  try {
    return await get();
  } catch (cause) {
    // This file is a part like any other: while the server has it, it has the others too.
    const self = await fetch(import.meta.url, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
    if (!self?.ok) throw new Unfetched(self?.status === 404, cause);
    return get().catch((again: unknown) => {
      throw new Unfetched(false, again);
    });
  }
}

/**
 * A part that is fetched when it is first opened: a sheet, a menu, a panel. React's own `lazy` takes the whole page down when
 * that fails, and never asks again. This says what's wrong, closes what was opened, and asks again the next time.
 */
export function later<P extends object>(get: () => Promise<ComponentType<P>>): ComponentType<P> {
  let Part: ComponentType<P> | undefined;
  return function Later(props: P) {
    const [, draw] = useState(false);
    const sheet: { open?: boolean; onClose?: () => void } = props;
    const open = sheet.open !== false;
    const giveUp = useEffectEvent((error: Unfetched) => {
      say(error.message, {
        bad: true,
        ...(error.replaced && { action: { label: t('Load again'), onClick: () => window.location.reload() } }),
      });
      sheet.onClose?.();
    });
    useEffect(() => {
      if (Part || !open) return undefined;
      let here = true;
      fetched(get).then(
        (part) => {
          Part = part;
          if (here) draw(true);
        },
        (error: Unfetched) => {
          if (here) giveUp(error);
        },
      );
      return () => {
        here = false;
      };
    }, [open]);
    return Part ? <Part {...props} /> : null;
  };
}
