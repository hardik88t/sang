import { routes } from '@sang/protocol';
import { useMutation } from '@tanstack/react-query';
import { ApiError, api, sentence } from '@/app/api.ts';
import { Join, type JoinProps } from '@/screens/entry/Entry.tsx';
import { useEnter } from './entering.ts';

const ON = { username: 'name', password: 'password', setupCode: 'code' } as const;
const isOurs = (field: string | undefined): field is keyof typeof ON => field !== undefined && field in ON;

interface NewAccountProps {
  /** The word of an invite, and who sent it. */
  invite?: string;
  from?: string;
  /** Nobody is here yet: this one runs the place. */
  first?: boolean;
  /** Where to go then. */
  to?: string | undefined;
}

/** Makes an account: by an invite, as the first one here, or because anyone may. */
export function NewAccount({ invite, from, first = false, to }: NewAccountProps) {
  const enter = useEnter();
  const make = useMutation({
    mutationFn: ({ name, password, code }: Parameters<JoinProps['onJoin']>[0]) =>
      api(routes.auth.signUp, {
        username: name,
        password,
        ...(invite === undefined ? {} : { invite }),
        ...(code === undefined ? {} : { setupCode: code }),
      }),
    onSuccess: (me) => enter(me, to),
  });
  const { error } = make;
  const field = error instanceof ApiError ? error.field : undefined;
  return (
    <Join
      {...(from === undefined ? {} : { from })}
      setup={first}
      busy={make.isPending}
      error={error && { on: isOurs(field) ? ON[field] : 'all', text: sentence(error) }}
      onJoin={(who) => make.mutate(who)}
    />
  );
}
