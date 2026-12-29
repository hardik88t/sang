import { routes } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { ask } from '../../app/api.ts';
import { NewAccount } from './NewAccount.tsx';
import { Page, useWord } from './parts.tsx';

const WHY = {
  used: 'It was already used: an invite works once.',
  expired: 'It has run out: an invite works for a day.',
  unknown: 'Check that the whole link was copied.',
  signin: 'It signs someone in, and isn’t an invite.',
};

/** /invite#word. Owner: the sign-in thread. */
export function InvitePage() {
  const word = useWord();
  const link = useQuery(ask(routes.auth.lookAtLink, { word }));
  if (link.isPending) return <Page title="Sang">Looking at your invite…</Page>;
  if (link.data?.is === 'invite')
    return (
      <Page title="Welcome to Sang">
        <p className="text-soft">You were invited. Choose a name and a password.</p>
        <NewAccount invite={word} />
      </Page>
    );
  return (
    <Page title="This invite doesn’t work">
      <p role="alert">{link.error?.message ?? (link.data && WHY[link.data.is])}</p>
      {link.data && <p className="text-soft">Ask whoever sent it for a new one.</p>}
    </Page>
  );
}
