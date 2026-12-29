import { useSearch } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useGo } from '@/app/go.ts';
import { kindOf } from '@/features/library/pasted.ts';
import { useSheets } from '@/shell/sheets.ts';
import { ownLink, shared } from './match.ts';

/** /share: someone chose Sang in another app's share menu. It goes where the same would go if it were pasted. */
export function SharePage() {
  const what = shared(useSearch({ from: '/inside/framed/share' }));
  const go = useGo();
  const sheets = useSheets();
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, for what was shared
  useEffect(() => {
    const own = ownLink(what, location.origin);
    void go(own ?? '/', { replace: true }).then(() => {
      if (own) return;
      if (kindOf(what)) sheets.open({ is: 'add', text: what });
      else sheets.search(what);
    });
  }, []);
  return null;
}
