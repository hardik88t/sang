import type { OwnSession } from '@sang/protocol';
import { KeyRound, Laptop, Smartphone, Trash2, Tv } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { ago, Button, Empty, LinkRow, type Loaded, Page, PageState, RowBones, Rows, RowText, Tag } from '@/ui';
import { Brought, type BroughtProps } from './Brought.tsx';

export interface AccountProps {
  me: { name: string };
  of: Loaded<{ sessions: readonly OwnSession[] }>;
  now: number;
  /** They came by a sign-in link: a new password needs no old one for a while. */
  freshLink: boolean;
  /** What they had on the Sang before this one. null: nothing. */
  brought: Omit<BroughtProps, 'onBring'> | null;
  busy?: 'password' | 'delete' | 'bring' | null;
  error?: { on: 'now' | 'next'; text: string } | null;
  /** Resolves true when it's done, so the sheet can close. */
  onPassword: (now: string | null, next: string) => Promise<boolean>;
  onEnd: (session: string | 'others') => void;
  onDelete: (password: string) => Promise<boolean>;
  onBring: (password: string) => Promise<boolean>;
  /** A sheet opens: what went wrong in the last one is over. */
  onSheet: () => void;
}
// Few people open these, and a sheet is a fifth of what this page loads.
const PasswordSheet = lazy(async () => ({ default: (await import('./account-sheets.tsx')).PasswordSheet }));
const DeleteSheet = lazy(async () => ({ default: (await import('./account-sheets.tsx')).DeleteSheet }));
const BringSheet = lazy(async () => ({ default: (await import('./account-sheets.tsx')).BringSheet }));

const deviceIcon = (d: string) => (/tv/i.test(d) ? Tv : /android|iphone|ipad|phone/i.test(d) ? Smartphone : Laptop);

export function Account(p: AccountProps) {
  const [sheet, setSheet] = useState<'password' | 'delete' | 'bring' | null>(null);
  const open = (which: typeof sheet) => {
    p.onSheet();
    setSheet(which);
  };
  const close = () => setSheet(null);
  return (
    <Page title="Account" back={{ href: '/you', label: 'You' }} note={`Signed in as ${p.me.name}.`} width="list">
      <Rows>
        <LinkRow
          icon={KeyRound}
          label="Change password"
          note="Signs you out everywhere else"
          onClick={() => open('password')}
        />
      </Rows>
      <PageState of={p.of} skeleton={<RowBones n={2} />}>
        {({ sessions }) => (
          <Rows
            title="Where you’re signed in"
            action={
              sessions.length > 1 && (
                <Button small look="quiet" onClick={() => p.onEnd('others')}>
                  Sign out the others
                </Button>
              )
            }
          >
            {sessions.length ? (
              sessions.map((s) => (
                <div key={s.id} className="flex min-h-14 items-center gap-3 py-2">
                  <RowText
                    icon={deviceIcon(s.device)}
                    label={s.device}
                    note={s.here ? 'Now' : `Last used ${ago(s.seenAt, p.now)}`}
                  />
                  {s.here ? (
                    <Tag tone="good">This device</Tag>
                  ) : (
                    <Button small look="quiet" onClick={() => p.onEnd(s.id)} aria-label={`Sign out ${s.device}`}>
                      Sign out
                    </Button>
                  )}
                </div>
              ))
            ) : (
              <Empty title="Nowhere else" />
            )}
          </Rows>
        )}
      </PageState>
      {p.brought && <Brought {...p.brought} onBring={() => open('bring')} />}
      <Button look="danger" icon={Trash2} onClick={() => open('delete')}>
        Delete your account
      </Button>
      <Suspense fallback={null}>
        {sheet === 'password' && <PasswordSheet {...p} onClose={close} />}
        {sheet === 'delete' && <DeleteSheet {...p} onClose={close} />}
        {sheet === 'bring' && <BringSheet {...p} onClose={close} />}
      </Suspense>
    </Page>
  );
}
