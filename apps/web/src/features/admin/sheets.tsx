import type { Account, AdminRoom, NewLink } from '@sang/protocol';
import { t } from '@sang/words';
import { Copy, Share2 } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import type { ApiError } from '@/app/api.ts';
import { canSend, copyLink, sendLink } from '@/app/share.ts';
import { roomName } from '@/screens/admin/Admin.tsx';
import { Button, Confirm, Field, PasswordField, Sheet, until } from '@/ui';

export interface MadeLink extends NewLink {
  /** Whose sign-in link it is. An invite is nobody's yet. */
  whose?: string;
}

/** The link that was just made. It can't be shown again: Sang keeps only its fingerprint. */
export function LinkSheet({ link, onClose }: { link: MadeLink; onClose: () => void }) {
  const { whose, path, expiresAt } = link;
  const url = `${location.origin}${path}`;
  const what = whose ? t('Sign-in link for {whose}', { whose }) : t('Invite link');
  const ends = t('It works once and ends {when}. It isn’t shown again.', { when: until(expiresAt, Date.now()) });
  const send = () => void sendLink(url, whose ? t('Sign in to Sang') : t('Join me on Sang'), t('Link copied'));
  return (
    <Sheet
      open
      onClose={onClose}
      title={what}
      actions={
        <>
          {canSend() && (
            <Button icon={Share2} onClick={send}>
              {t('Send it')}
            </Button>
          )}
          <Button look="main" icon={Copy} onClick={() => void copyLink(url, t('Link copied'))}>
            {t('Copy link')}
          </Button>
        </>
      }
    >
      <p className="mb-3 select-all break-all rounded-field bg-raised px-3.5 py-3 font-mono text-label" data-hold-menu>
        {url}
      </p>
      <p className="text-label text-muted">
        {whose
          ? t('Whoever opens it is signed in as {whose}, so send it only to them. {ends}', { whose, ends })
          : t('Whoever opens it can make an account. {ends}', { ends })}
      </p>
    </Sheet>
  );
}

/** An account with a password that the admin passes on. */
export function NewPersonSheet({
  busy,
  error,
  onMake,
  onClose,
}: {
  busy: boolean;
  error: ApiError | null;
  onMake: (username: string, password: string) => void;
  onClose: () => void;
}) {
  const form = useId();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onMake(username.trim().toLowerCase(), password);
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={t('Make an account')}
      note={t(
        'For someone an invite link doesn’t suit. Tell them the password yourself; they can change it under You.',
      )}
      actions={
        <Button look="main" type="submit" form={form} busy={busy} disabled={!username.trim() || !password}>
          {t('Make it')}
        </Button>
      }
    >
      <form id={form} onSubmit={submit} className="space-y-4">
        <Field
          label={t('Username')}
          hint={t('2 to 24 letters, numbers, - _ or a dot')}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={24}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          error={error?.field === 'password' ? null : error?.message}
        />
        <PasswordField
          label={t('Password')}
          hint={t('At least 8 characters')}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error?.field === 'password' ? error.message : null}
        />
      </form>
    </Sheet>
  );
}

interface AskProps {
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const DeletePerson = ({ person, ...ask }: AskProps & { person: Account }) => (
  <Confirm
    open
    title={t('Delete the account of {username}?', { username: person.username })}
    verb={t('Delete the account')}
    {...ask}
  >
    {t('Their Library, playlists, rooms and history go with it, for everyone. This can’t be undone.')}
  </Confirm>
);

export const CloseRoom = ({ room, ...ask }: AskProps & { room: AdminRoom }) => (
  <Confirm
    open
    title={
      room.shown
        ? t('Close {name}?', { name: roomName(room) })
        : t('Close this room of {owner}?', { owner: room.owner })
    }
    verb={t('Close the room')}
    {...ask}
  >
    {t('Everyone inside is sent out, and the room and its chat are deleted. This can’t be undone.')}
  </Confirm>
);
