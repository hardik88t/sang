import { t } from '@sang/words';
import { useEffect, useRef } from 'react';
import { Button } from './button.tsx';
import { useSteady } from './steady.ts';

/** The rest of a long list. It comes by itself as the end comes near. The button is for whoever is there first, and for
    another try when it didn't come. */
export function More({ onMore, busy, after }: { onMore: () => void; busy?: boolean | undefined; after: number }) {
  const end = useRef<HTMLDivElement>(null);
  const more = useSteady(onMore);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a longer list looks again, as its end can still be near. One that didn't get longer waits for a scroll or a tap
  useEffect(() => {
    const near = new IntersectionObserver(([seen]) => seen?.isIntersecting && more(), { rootMargin: '0px 0px 2000px' });
    if (end.current) near.observe(end.current);
    return () => near.disconnect();
  }, [after, more]);
  return (
    <div ref={end} className="mt-6 flex justify-center">
      <Button busy={busy} onClick={more}>
        {t('Show more')}
      </Button>
    </div>
  );
}
