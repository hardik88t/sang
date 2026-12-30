import { t } from '@sang/words';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { Button, Emblem, Face, Field, happening, Mark, Notice, PasswordField, type RoomView } from '@/ui';

/** The frame of every page before you're in: sign in, invite, sign-in link. Small and quick, with no
    part of the rest of the app in it. The room's film, when there is one, lights the page. */
function Door({
  title,
  note,
  room,
  children,
}: {
  title: string;
  note?: ReactNode;
  room?: RoomView | null;
  children: ReactNode;
}) {
  useEffect(() => {
    document.title = t('{title} · Sang', { title });
  }, [title]);
  const poster = room?.film?.poster;
  return (
    <main className="relative isolate grid min-h-dvh place-items-center overflow-hidden py-10 pr-(--edge-r) pl-(--edge-l)">
      {poster && (
        <img
          src={poster}
          alt=""
          className="-z-1 absolute inset-0 size-full scale-110 object-cover opacity-35 blur-2xl"
        />
      )}
      <div className="w-full max-w-sm">
        <Mark size={52} />
        <h1 className="mt-5 text-balance font-voice text-display">{title}</h1>
        {note && <div className="mt-2 text-body text-muted">{note}</div>}
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}

const NAME = {
  autoComplete: 'username',
  autoCapitalize: 'none',
  autoCorrect: 'off',
  spellCheck: false,
  minLength: 2,
  maxLength: 24,
} as const;

export interface SignInProps {
  busy: boolean;
  /** "Wrong username or password", or how long to wait. */
  error?: string | null;
  /** Why they were brought here: "Sign in to open Friday night". */
  why?: string;
  signUps: boolean;
  /** On a developer's machine a name is enough. */
  nameIsEnough?: boolean;
  onSignUp: () => void;
  onSignIn: (name: string, password: string) => void;
}
export function SignIn({ busy, error, why, signUps, nameIsEnough, onSignUp, onSignIn }: SignInProps) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSignIn(name.trim().toLowerCase(), password);
  };
  return (
    <Door title={t('Sign in to Sang')} note={why ?? t('Films, together, on the same second.')}>
      <form onSubmit={submit} className="space-y-4">
        <Field
          label={t('Username')}
          name="username"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          {...NAME}
        />
        <PasswordField
          label={t('Password')}
          name="password"
          required={!nameIsEnough}
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error}
        />
        <Button look="main" type="submit" wide busy={busy}>
          {t('Sign in')}
        </Button>
        {signUps ? (
          <Button look="quiet" wide onClick={onSignUp}>
            {t('Make an account')}
          </Button>
        ) : (
          <p className="text-center text-muted text-small">
            {t(
              'New here? Ask whoever runs this Sang for an invite link. They can send you a new way in if you forgot your password, too.',
            )}
          </p>
        )}
      </form>
    </Door>
  );
}

export interface JoinProps {
  /** Who sent it and to which room, as far as the invite says. */
  from?: string;
  room?: RoomView | null;
  /** The first account of a new Sang asks for its setup code. */
  setup?: boolean;
  busy: boolean;
  error?: { on: 'name' | 'password' | 'code' | 'all'; text: string } | null;
  onJoin: (who: { name: string; password: string; code?: string }) => void;
}
export function Join({ from, room, setup, busy, error, onJoin }: JoinProps) {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onJoin({ name: name.trim().toLowerCase(), password, ...(setup ? { code: code.trim() } : {}) });
  };
  const title = setup
    ? t('Set up Sang')
    : room
      ? from
        ? t('{name} saved you a seat', { name: from })
        : t('Someone saved you a seat')
      : from
        ? t('{name} invites you to Sang', { name: from })
        : t('Join Sang');
  return (
    <Door
      title={title}
      room={room}
      note={
        setup
          ? t('The first account runs this Sang.')
          : room
            ? undefined
            : t('Watch films with friends, wherever everyone is, on the same second.')
      }
    >
      {room && (
        <div className="mb-6 flex items-center gap-3 rounded-film bg-surface/90 p-3 ring-1 ring-line">
          <Emblem name={room.name} size={48} />
          <div className="min-w-0">
            <p className="truncate font-voice text-heading">{room.name}</p>
            <p className="line-clamp-2 text-muted text-small">
              {room.here.length
                ? happening(room)
                : room.last
                  ? t('Last watched {title}', { title: room.last })
                  : t('A room to watch together')}
            </p>
          </div>
        </div>
      )}
      <form onSubmit={submit} className="space-y-4">
        {setup && (
          <Field
            label={t('Setup code')}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="off"
            error={error?.on === 'code' ? error.text : null}
          />
        )}
        <Field
          label={t('Pick a username')}
          name="username"
          required
          hint={t('2 to 24 letters, numbers, - _ or a dot. Friends see it.')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error?.on === 'name' ? error.text : null}
          {...NAME}
        />
        <PasswordField
          label={t('Pick a password')}
          name="new-password"
          required
          minLength={8}
          autoComplete="new-password"
          hint={t('At least 8 characters')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={error?.on === 'password' ? error.text : null}
        />
        {error?.on === 'all' && <Notice tone="bad">{error.text}</Notice>}
        <Button look="main" type="submit" wide busy={busy}>
          {setup ? t('Make the first account') : room ? t('Join {name}', { name: room.name }) : t('Join')}
        </Button>
      </form>
    </Door>
  );
}

/** While a link is looked at, and when that didn't work. */
export function Looking({ failed, onRetry }: { failed?: string | null; onRetry: () => void }) {
  if (!failed) return <Door title={t('Opening your link')}>{null}</Door>;
  return (
    <Door title={t('Your link couldn’t be opened')} note={failed}>
      <Button look="main" wide onClick={onRetry}>
        {t('Try again')}
      </Button>
    </Door>
  );
}

/** An invite or sign-in link that can't be used, and what to do about it. */
export function DeadLink({ why, onSignIn }: { why: 'used' | 'expired' | 'unknown'; onSignIn: () => void }) {
  const text = {
    used: t('This link was already used. It works once.'),
    expired: t('This link has run out. They last a day.'),
    unknown: t('This link doesn’t work any more, or it was cut off when it was copied.'),
  }[why];
  return (
    <Door title={t('This link is closed')} note={`${text} ${t('Ask for a new one.')}`}>
      <Button wide onClick={onSignIn}>
        {t('I have an account')}
      </Button>
    </Door>
  );
}

/** One press, so a link that is opened by a preview or by mistake signs nobody in. */
export function SignInLink({
  name,
  current,
  busy,
  error,
  onUse,
  onStay,
}: {
  name: string;
  current?: string;
  busy: boolean;
  error?: string | null;
  onUse: () => void;
  onStay: () => void;
}) {
  return (
    <Door
      title={t('Sign in as {name}?', { name })}
      note={
        current && current !== name
          ? t('You’re signed in as {name} now. This changes it on this device.', { name: current })
          : t('The link works once.')
      }
    >
      <div className="mb-6 flex justify-center">
        <Face name={name} size={96} />
      </div>
      {error && (
        <Notice tone="bad" className="mb-4">
          {error}
        </Notice>
      )}
      <div className="space-y-2">
        <Button look="main" wide busy={busy} onClick={onUse}>
          {t('Sign in as {name}', { name })}
        </Button>
        {current && (
          <Button look="quiet" wide onClick={onStay}>
            {t('Stay {name}', { name: current })}
          </Button>
        )}
      </div>
    </Door>
  );
}
