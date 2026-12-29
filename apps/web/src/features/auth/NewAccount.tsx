import { routes } from '@sang/protocol';
import { useMutation } from '@tanstack/react-query';
import type { FormEvent } from 'react';
import { ApiError, api } from '../../app/api.ts';
import { Field, Send, typed, useEnter } from './parts.tsx';

/** The form that makes an account: by an invite, or as the first one here. */
export function NewAccount({ invite, needsSetupCode = false }: { invite?: string; needsSetupCode?: boolean }) {
  const enter = useEnter();
  const make = useMutation({
    mutationFn: (form: HTMLFormElement) =>
      api(routes.auth.signUp, {
        username: typed(form, 'username'),
        password: typed(form, 'password'),
        ...(invite === undefined ? {} : { invite }),
        ...(needsSetupCode ? { setupCode: typed(form, 'setupCode') } : {}),
      }),
    onSuccess: (me) => enter(me),
    onError: (error, form) => {
      const field = error instanceof ApiError && error.field ? form.elements.namedItem(error.field) : null;
      if (field instanceof HTMLInputElement) field.focus();
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    make.mutate(event.currentTarget);
  };
  return (
    <form className="grid gap-3" onSubmit={submit}>
      {needsSetupCode && <Field autoComplete="off" label="Setup code" name="setupCode" type="password" />}
      <Field
        autoCapitalize="none"
        autoComplete="username"
        hint="Others see it. 2 to 24 letters, numbers, dots, dashes or underscores"
        label="Username"
        maxLength={25}
        name="username"
        spellCheck={false}
      />
      <Field
        autoComplete="new-password"
        hint="At least 8 characters"
        label="Password"
        name="password"
        type="password"
      />
      <Send disabled={make.isPending}>Make my account</Send>
      <p role="alert">{make.error?.message}</p>
    </form>
  );
}
