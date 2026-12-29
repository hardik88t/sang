import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useSheets } from '@/shell/sheets.ts';
import { shared } from './match.ts';

/** /share: someone chose Sang in another app's share menu. What they shared goes where a pasted link goes. */
export function SharePage() {
  const what = shared(useSearch({ from: '/inside/framed/share' }));
  const navigate = useNavigate();
  const sheets = useSheets();
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, for what was shared
  useEffect(() => {
    void navigate({ to: '/', replace: true }).then(() => sheets.search(what));
  }, []);
  return null;
}
