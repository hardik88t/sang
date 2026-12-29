import { routes } from '@sang/protocol';
import { useMutation } from '@tanstack/react-query';
import { ApiError, api, sentence } from '@/app/api.ts';
import { Join, type JoinProps } from '@/screens/entry/Entry.tsx';
import { useEnter } from './entering.ts';

const ON = { username: 'name', password: 'password', setupCode: 'code' } as const;
const isOurs = (field: string | undefined): field is keyof typeof ON => field !== undefined && field in ON;

/** Makes an account: by an invite, which says who it is from, or as the first one here. */
export function NewAccount({ invite, from }: { invite?: string; from?: string }) {
  const enter = useEnter();
  const make = useMutation({
    mutationFn: ({ name, password, code }: Parameters<JoinProps['onJoin']>[0]) =>
      api(routes.auth.signUp, {
        username: name,
        password,
        ...(invite === undefined ? {} : { invite }),
        ...(code === undefined ? {} : { setupCode: code }),
      }),
    onSuccess: (me) => enter(me),
  });
  const { error } = make;
  const field = error instanceof ApiError ? error.field : undefined;
  return (
    <Join
      {...(from === undefined ? {} : { from })}
      setup={invite === undefined}
      busy={make.isPending}
      error={error && { on: isOurs(field) ? ON[field] : 'all', text: sentence(error) }}
      onJoin={(who) => make.mutate(who)}
    />
  );
}
