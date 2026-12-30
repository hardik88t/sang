import type { OwnSession } from '@sang/protocol';
import { heard, t } from '@sang/words';
import { KeyRound, Laptop, Smartphone, Trash2, Tv } from 'lucide-react';
import { useState } from 'react';
import { ago, Button, Empty, LinkRow, type Loaded, later, Page, PageState, RowBones, Rows, RowText, Tag } from '@/ui';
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
const sheets = () => import('./account-sheets.tsx');
const PasswordSheet = later(async () => (await sheets()).PasswordSheet);
const DeleteSheet = later(async () => (await sheets()).DeleteSheet);
const BringSheet = later(async () => (await sheets()).BringSheet);

const deviceIcon = (d: string) => (/tv/i.test(d) ? Tv : /android|iphone|ipad|phone/i.test(d) ? Smartphone : Laptop);

export function Account(p: AccountProps) {
  const [sheet, setSheet] = useState<'password' | 'delete' | 'bring' | null>(null);
  const open = (which: typeof sheet) => {
    p.onSheet();
    setSheet(which);
  };
  const close = () => setSheet(null);
  return (
    <Page
      title={t('Account')}
      back={{ href: '/you', label: t('You') }}
      note={t('Signed in as {name}.', { name: p.me.name })}
      width="list"
    >
      <Rows>
        <LinkRow
          icon={KeyRound}
          label={t('Change password')}
          note={t('Signs you out everywhere else')}
          onClick={() => open('password')}
        />
      </Rows>
      <PageState of={p.of} skeleton={<RowBones n={2} />}>
        {({ sessions }) => (
          <Rows
            title={t('Where you’re signed in')}
            action={
              sessions.length > 1 && (
                <Button small look="quiet" onClick={() => p.onEnd('others')}>
                  {t('Sign out the others')}
                </Button>
              )
            }
          >
            {sessions.length ? (
              sessions.map((s) => (
                <div key={s.id} className="flex min-h-14 items-center gap-4 py-2">
                  <RowText
                    icon={deviceIcon(s.device)}
                    label={heard(s.device)}
                    note={s.here ? t('Now') : t('Last used {ago}', { ago: ago(s.seenAt, p.now) })}
                  />
                  {s.here ? (
                    <Tag tone="good">{t('This device')}</Tag>
                  ) : (
                    <Button
                      small
                      look="quiet"
                      onClick={() => p.onEnd(s.id)}
                      aria-label={t('Sign out {device}', { device: heard(s.device) })}
                    >
                      {t('Sign out')}
                    </Button>
                  )}
                </div>
              ))
            ) : (
              <Empty title={t('Nowhere else')} />
            )}
          </Rows>
        )}
      </PageState>
      {p.brought && <Brought {...p.brought} onBring={() => open('bring')} />}
      <Button look="danger" icon={Trash2} onClick={() => open('delete')}>
        {t('Delete your account')}
      </Button>
      {sheet === 'password' && <PasswordSheet {...p} onClose={close} />}
      {sheet === 'delete' && <DeleteSheet {...p} onClose={close} />}
      {sheet === 'bring' && <BringSheet {...p} onClose={close} />}
    </Page>
  );
}
