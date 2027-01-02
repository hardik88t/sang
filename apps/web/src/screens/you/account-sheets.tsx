import { t } from '@sang/words';
import { type FormEvent, useId, useState } from 'react';
import { Button, PasswordField, Sheet } from '@/ui';
import type { AccountProps } from './Account.tsx';

interface BringProps extends Pick<AccountProps, 'me' | 'error'> {
  busy: boolean;
  /** Resolves true when it's done, so the sheet can close. */
  onBring: (password: string) => Promise<boolean>;
  onClose: () => void;
}

type SheetProps = AccountProps & { onClose: () => void };

export function PasswordSheet({ freshLink, busy, error, onPassword, onClose }: SheetProps) {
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
      title={t('Change password')}
      actions={
        <Button
          look="main"
          type="submit"
          form={form}
          busy={busy === 'password'}
          disabled={next.length < 8 || (!freshLink && !now)}
        >
          {t('Change it')}
        </Button>
      }
    >
      <form id={form} onSubmit={submit} className="space-y-4">
        {!freshLink && (
          <PasswordField
            label={t('Password now')}
            autoComplete="current-password"
            value={now}
            onChange={(e) => setNow(e.target.value)}
            error={error?.on === 'now' ? error.text : null}
          />
        )}
        <PasswordField
          label={t('New password')}
          autoComplete="new-password"
          hint={t('At least 8 characters. A few words are easier to remember than signs.')}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          error={freshLink || error?.on === 'next' ? error?.text : null}
        />
      </form>
    </Sheet>
  );
}

export function DeleteSheet({ busy, error, onDelete, onClose }: SheetProps) {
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
      title={t('Delete your account?')}
      note={t(
        'Your Library, playlists, rooms and history go with it, for everyone, and your films on this device. This can’t be undone.',
      )}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button look="danger" type="submit" form={form} busy={busy === 'delete'} disabled={!password}>
            {t('Delete account')}
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit}>
        <PasswordField
          label={t('Your password')}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error?.text}
        />
      </form>
    </Sheet>
  );
}

/** The old Sang knows them by the password they had there, which may be another one than here. */
export function BringSheet({ me, busy, error, onBring, onClose }: BringProps) {
  const form = useId();
  const [password, setPassword] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onBring(password)) onClose();
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={t('Bring my Library')}
      note={t(
        'Your videos, playlists and how far you got. They stay on the old Sang too, and nothing gets doubled here.',
      )}
      actions={
        <Button look="main" type="submit" form={form} busy={busy} disabled={!password}>
          {t('Bring it')}
        </Button>
      }
    >
      <form id={form} onSubmit={submit}>
        <PasswordField
          label={t('Password of {name} on the old Sang', { name: me.name })}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error?.text}
        />
      </form>
    </Sheet>
  );
}
