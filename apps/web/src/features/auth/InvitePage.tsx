import { routes } from '@sang/protocol';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useNavigate } from '@tanstack/react-router';
import { ask, sentence } from '@/app/api.ts';
import { DeadLink, Looking } from '@/screens/entry/Entry.tsx';
import { useWord } from './entering.ts';
import { NewAccount } from './NewAccount.tsx';

/** /invite#word. Owner: the sign-in thread. */
export function InvitePage() {
  const word = useWord();
  const navigate = useNavigate();
  const link = useQuery(ask(routes.auth.lookAtLink, { word }));
  if (!link.data) return <Looking failed={link.error && sentence(link.error)} onRetry={() => void link.refetch()} />;
  if (link.data.is === 'invite') return <NewAccount invite={word} from={link.data.from} />;
  // A sign-in link that was put behind the wrong address still does its work.
  if (link.data.is === 'signin') return <Navigate to="/signin" hash={word} replace />;
  return <DeadLink why={link.data.is} onSignIn={() => void navigate({ to: '/signin' })} />;
}
