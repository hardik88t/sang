import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Icon } from './button.tsx';
import { cx } from './cx.ts';
import { RowText } from './field.tsx';
import { ROW } from './rows.tsx';

export interface Option<T extends string> {
  value: T;
  label: string;
  note?: ReactNode;
  icon?: Icon;
}

/** One of a few, each with a line that says what it means. */
export function ChoiceList<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<Option<T>>;
  onChange: (v: T) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(v as T)}
      className="divide-y divide-line"
    >
      {options.map((o) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: the radio is inside
        <label key={o.value} className={cx(ROW, 'cursor-pointer')}>
          <RowText icon={o.icon} label={o.label} note={o.note} />
          <Radio.Root
            value={o.value}
            className="grid size-6 shrink-0 place-items-center rounded-full border border-edge data-checked:border-accent-text data-checked:bg-accent"
          >
            <Radio.Indicator>
              <Check size={16} strokeWidth={3} className="text-on-accent" aria-hidden />
            </Radio.Indicator>
          </Radio.Root>
        </label>
      ))}
    </RadioGroup>
  );
}

/** Two to four short words side by side. */
export interface SegmentsProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
  /** Each as wide as its word: beside a name, on one line. */
  snug?: boolean;
  className?: string;
}
export function Segments<T extends string>({ label, value, options, onChange, snug, className }: SegmentsProps<T>) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      onValueChange={(v) => onChange(v as T)}
      className={cx(
        'grid grid-flow-col rounded-full bg-raised p-1',
        snug ? 'shrink-0 auto-cols-auto' : 'auto-cols-fr gap-1',
        className,
      )}
    >
      {options.map((o) => (
        <Radio.Root
          key={o.value}
          value={o.value}
          className={cx(
            'tap grid h-9 cursor-pointer place-items-center rounded-full font-semibold text-label text-muted transition-colors duration-(--quick) data-checked:bg-text data-checked:text-bg',
            snug ? 'px-2.5' : 'px-3',
          )}
        >
          {o.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
