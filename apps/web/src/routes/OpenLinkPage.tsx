// /l/<key>: the link of an unlisted (or public) playlist or item. Opening it
// puts it in your Library, then goes to it.
import { useEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';

export function OpenLinkPage({ shareKey }: { shareKey: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const found = await api.openByLink(shareKey);
        if (gone) return;
        qc.setQueryData(['libraries'], found.libraries);
        void qc.invalidateQueries({ queryKey: ['movies'] });
        toast.success(`Opened ${found.name}`);
        if (found.kind === 'library') void navigate({ to: '/playlist/$id', params: { id: found.id }, replace: true });
        else void navigate({ to: '/video/$id', params: { id: found.id }, replace: true });
      } catch (e) {
        if (gone) return;
        toast.error(e instanceof Error && e.message ? e.message : 'That link didn’t open');
        void navigate({ to: '/library', replace: true });
      }
    })();
    return () => { gone = true; };
  }, [shareKey, navigate, qc]);

  return <p className="px-4 py-6 text-sm text-muted-foreground md:px-6">Opening the link…</p>;
}
