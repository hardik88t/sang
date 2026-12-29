import { useSearch } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useEffect } from 'react';
import { kindOf } from '@/features/library/pasted.ts';
import { useSheets } from '@/shell/sheets.ts';
import { Button, ButtonLink, Empty, Page } from '@/ui';

/** What another app shared with Sang. It opens in the same box as everything pasted. */
export function SharePage() {
  const { text } = useSearch({ from: '/inside/framed/share' });
  const { open } = useSheets();
  const link = kindOf(text) !== null;
  useEffect(() => {
    // The shell closes what was open on the page before this one first.
    if (link) queueMicrotask(() => open({ is: 'add', text }));
  }, [link, text, open]);
  return (
    <Page title="Shared with Sang">
      <Empty
        icon={Plus}
        title={link ? 'Play it or add it' : 'There’s no link in that'}
        action={
          link ? (
            <Button look="main" onClick={() => open({ is: 'add', text })}>
              Open it again
            </Button>
          ) : (
            <ButtonLink href="/">Go to Home</ButtonLink>
          )
        }
      >
        {link ? 'It’s kept in your Library either way.' : 'Share a link to a video, a Drive folder, YouTube or a zip.'}
      </Empty>
    </Page>
  );
}
