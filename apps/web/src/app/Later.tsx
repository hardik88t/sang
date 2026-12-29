import { type ReactNode, Suspense, useState } from 'react';

/** What opens behind a tap, loaded with the first one. From then on it stays, so that it can leave as it came. */
export function Later({ when, children }: { when: boolean; children: ReactNode }) {
  const [used, setUsed] = useState(false);
  if (when && !used) setUsed(true);
  return used && <Suspense>{children}</Suspense>;
}
