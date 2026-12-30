import { t } from '@sang/words';
import { Eye, EyeOff, Search, X } from 'lucide-react';
import { type InputHTMLAttributes, type ReactNode, type Ref, useId, useState } from 'react';
import { type Icon, IconButton } from './button.tsx';
import { cx } from './cx.ts';

const BOX =
  'h-12 w-full min-w-0 border text-body text-text placeholder:text-faint mouse:h-11 ' +
  'focus:border-accent-text focus:outline-2 focus:outline-accent-text focus:outline-offset-0 aria-invalid:border-bad disabled:opacity-50';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: ReactNode;
  /** What is wrong and how to put it right. It is read out when it appears. */
  error?: string | null;
  end?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

/** A box with its name above it. A placeholder is only ever an example. */
export function Field({ label, hint, error, end, className, id, ...rest }: FieldProps) {
  const own = useId();
  const it = id ?? own;
  const said = error ? `${it}-error` : hint ? `${it}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={it} className="mb-1.5 block font-semibold text-label">
        {label}
      </label>
      <div className="relative flex items-center">
        <input
          id={it}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={said}
          className={cx(BOX, 'rounded-field border-edge bg-bg px-3.5', end && 'pr-14')}
          {...rest}
        />
        {end && <div className="absolute right-0.5">{end}</div>}
      </div>
      <div aria-live="polite">
        {error && (
          <p id={`${it}-error`} className="mt-1.5 text-bad text-small">
            {error}
          </p>
        )}
      </div>
      {!error && hint && (
        <p id={`${it}-hint`} className="mt-1.5 text-muted text-small">
          {hint}
        </p>
      )}
    </div>
  );
}

export function PasswordField(props: Omit<FieldProps, 'type' | 'end'>) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      {...props}
      type={shown ? 'text' : 'password'}
      end={
        <IconButton
          label={shown ? t('Hide the password') : t('Show the password')}
          icon={shown ? EyeOff : Eye}
          onClick={() => setShown((v) => !v)}
        />
      }
    />
  );
}

export function SearchField({
  value,
  onValue,
  label,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string;
  onValue: (v: string) => void;
  label: string;
  ref?: Ref<HTMLInputElement>;
}) {
  return (
    <div className={cx('relative flex items-center', className)}>
      <Search size={18} aria-hidden className="pointer-events-none absolute left-3.5 text-muted" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onValue(e.target.value)}
        enterKeyHint="search"
        autoComplete="off"
        className={cx(
          BOX,
          'rounded-full border-transparent bg-raised pr-11 pl-10.5 [&::-webkit-search-cancel-button]:hidden',
        )}
        {...rest}
      />
      {value && (
        <IconButton label={t('Clear the search')} icon={X} onClick={() => onValue('')} className="absolute right-0" />
      )}
    </div>
  );
}

export interface RowProps {
  icon?: Icon;
  label: string;
  note?: ReactNode;
}
export function RowText({ icon: IconOf, label, note, id }: RowProps & { id?: string }) {
  return (
    <>
      {IconOf && <IconOf size={20} aria-hidden className="shrink-0 text-muted" />}
      <span className="min-w-0 flex-1">
        <span id={id} className="block text-body">
          {label}
        </span>
        {note && <span className="block text-muted text-small">{note}</span>}
      </span>
    </>
  );
}
