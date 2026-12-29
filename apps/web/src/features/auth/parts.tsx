import type { Me } from '@sang/protocol';
import { useLocation, useRouter } from '@tanstack/react-router';
import type { ComponentProps, ReactNode } from 'react';
import { forgetEverything, meQuery, queryClient } from '../../app/queries.ts';

// Plain until the design thread's pieces are in ui/.

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-content-center p-6">
      <div className="grid w-72 gap-3">
        <h1 className="font-semibold text-2xl">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function Field({ label, hint, ...input }: { label: string; hint?: string } & ComponentProps<'input'>) {
  return (
    <label className="grid gap-1">
      {label}
      <input className="min-h-11 rounded-lg border border-line bg-raised px-3" required {...input} />
      {hint && <span className="text-soft text-sm">{hint}</span>}
    </label>
  );
}

export function Send({ children, ...button }: ComponentProps<'button'>) {
  return (
    <button
      className="min-h-11 cursor-pointer rounded-lg bg-accent text-on-accent disabled:cursor-default disabled:opacity-60"
      type="submit"
      {...button}
    >
      {children}
    </button>
  );
}

export const typed = (form: HTMLFormElement, name: string) => String(new FormData(form).get(name) ?? '');

/** What stands after the # in an invite or a sign-in link: browsers never send that part to a server. */
export const useWord = () => useLocation({ select: (location) => location.hash });

/** Goes in as this person. The page that let them in, and the word in its address, leave the history. */
export function useEnter() {
  const router = useRouter();
  return (me: Me, to = '/') => {
    forgetEverything();
    queryClient.setQueryData(meQuery.queryKey, me);
    router.history.replace(to);
  };
}
