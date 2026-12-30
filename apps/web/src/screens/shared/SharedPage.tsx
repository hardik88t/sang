import { routes } from '@sang/protocol';
import { t } from '@sang/words';
import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { useEffect } from 'react';
import { ask } from '@/app/api.ts';
import { useGo } from '@/app/go.ts';
import { orNone } from '@/app/loaded.ts';
import { playlistAt, videoAt } from '@/features/library/places.ts';
import { refresh } from '@/features/library/queries.ts';
import { Bone, Page, PageState } from '@/ui';
import { NotFound } from '../NotFound.tsx';

/** A link someone sent. Opening it puts it with what's shared with them, and goes to the thing itself. */
export function SharedPage() {
  const { share } = useParams({ from: '/inside/framed/l/$share' });
  const go = useGo();
  const of = orNone(useQuery({ ...ask(routes.library.open, { share }), staleTime: Number.POSITIVE_INFINITY }));
  const found = of.state === 'ready' ? of.data : null;
  useEffect(() => {
    if (!found) return;
    refresh();
    go(found.kind === 'video' ? videoAt(found.id) : playlistAt(found.id), { replace: true });
  }, [found, go]);
  if (of.state === 'ready' && !found) return <NotFound />;
  return (
    <Page title={t('Opening the link')}>
      <PageState of={of} skeleton={<Bone className="aspect-video max-w-2xl rounded-film" />}>
        {() => null}
      </PageState>
    </Page>
  );
}
