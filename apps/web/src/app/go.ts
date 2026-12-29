import { type NavigateOptions, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';

/** To a place of ours, written as a plain address. */
export function useGo() {
  const router = useRouter();
  return useCallback(
    (href: string, { replace = false } = {}): Promise<void> =>
      router.navigate({ href, replace } as unknown as NavigateOptions),
    [router],
  );
}
