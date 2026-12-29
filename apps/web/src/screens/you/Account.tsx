import { KeyRound, Laptop, Smartphone, Trash2, Tv } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import {
  ago,
  Button,
  Empty,
  LinkRow,
  type Loaded,
  Page,
  PageState,
  PasswordField,
  RowBones,
  Rows,
  RowText,
  Sheet,
  Tag,
} from '@/ui';

export interface SessionView {
  id: string;
  /** "Chrome on Android". */
  device: string;
  seenAt: number;
  here: boolean;
}
export interface AccountProps {
  me: { name: string };
  of: Loaded<{ sessions: readonly SessionView[] }>;
  now: number;
  /** They came by a sign-in link: a new password needs no old one for a while. */
  freshLink: boolean;
  busy?: 'password' | 'delete' | null;
  error?: string | null;
  /** Resolves true when it's done, so the sheet can close. */
  onPassword: (now: string | null, next: string) => Promise<boolean>;
  onEnd: (session: string | 'others') => void;
  onDelete: (password: string) => Promise<boolean>;
}
const deviceIcon = (d: string) => (/tv/i.test(d) ? Tv : /android|iphone|ipad|phone/i.test(d) ? Smartphone : Laptop);

export function Account(p: AccountProps) {
  const [sheet, setSheet] = useState<'password' | 'delete' | null>(null);
  const close = () => setSheet(null);
  return (
    <Page title="Account" back={{ href: '/you', label: 'You' }} note={`Signed in as ${p.me.name}.`} width="list">
      <Rows>
        <LinkRow
          icon={KeyRound}
          label="Change password"
          note="Signs you out everywhere else"
          onClick={() => setSheet('password')}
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
      <Button look="danger" icon={Trash2} onClick={() => setSheet('delete')}>
        Delete your account
      </Button>
      {sheet === 'password' && <PasswordSheet {...p} onClose={close} />}
      {sheet === 'delete' && <DeleteSheet {...p} onClose={close} />}
    </Page>
  );
}

function PasswordSheet({ freshLink, busy, error, onPassword, onClose }: AccountProps & { onClose: () => void }) {
  const form = useId();
  const [now, setNow] = useState('');
  const [next, setNext] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onPassword(freshLink ? null : now, next)) onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="Change password"
      actions={
        <Button
          look="main"
          type="submit"
          form={form}
          busy={busy === 'password'}
          disabled={next.length < 8 || (!freshLink && !now)}
        >
          Change it
        </Button>
      }
    >
      <form id={form} onSubmit={submit} className="space-y-4">
        {!freshLink && (
          <PasswordField
            label="Password now"
            autoComplete="current-password"
            value={now}
            onChange={(e) => setNow(e.target.value)}
            error={error}
          />
        )}
        <PasswordField
          label="New password"
          autoComplete="new-password"
          hint="At least 8 characters. A few words are easier to remember than signs."
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={freshLink ? error : null}
        />
      </form>
    </Sheet>
  );
}

function DeleteSheet({ busy, error, onDelete, onClose }: AccountProps & { onClose: () => void }) {
  const form = useId();
  const [password, setPassword] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onDelete(password)) onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title="Delete your account?"
      note="Your Library, playlists, rooms and history go with it, for everyone. This can’t be undone."
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="danger" type="submit" form={form} busy={busy === 'delete'} disabled={!password}>
            Delete account
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit}>
        <PasswordField
          label="Your password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error}
        />
      </form>
    </Sheet>
  );
}
