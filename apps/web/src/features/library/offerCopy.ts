import type { RouteOutput, routes } from '@sang/protocol';
import { t } from '@sang/words';
import { say } from '@/ui';

/** Sang has a link open that may not open again, for a few minutes. Copying it is one tap, and never by itself. */
export function offerCopy({ held }: Pick<RouteOutput<typeof routes.library.add>, 'held'>): boolean {
  if (!held) return false;
  // The queue's own rules need no page, so what does it comes with the tap.
  const onClick = () => void import('./doIt.ts').then(({ change }) => change((it) => it.keepCopy(held)));
  say(t('This link may open only once. Keep a copy now, and it plays for everyone'), {
    action: { label: t('Keep a copy'), onClick },
    stay: true,
  });
  return true;
}
