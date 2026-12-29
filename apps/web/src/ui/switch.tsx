import { Switch } from '@base-ui/react/switch';
import { useId } from 'react';
import { cx } from './cx.ts';
import { type RowProps, RowText } from './field.tsx';
import { ROW } from './rows.tsx';

/** The whole row flips the switch. */
export function SwitchRow({
  checked,
  onChange,
  disabled,
  ...text
}: RowProps & { checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the switch is inside
    <label className={cx(ROW, 'cursor-pointer', disabled && 'cursor-not-allowed opacity-55')}>
      <RowText {...text} id={id} />
      <Switch.Root
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-labelledby={id}
        className="flex h-7 w-12 shrink-0 items-center rounded-full border border-edge bg-pressed p-[3px] transition-colors duration-(--quick) data-checked:border-accent-text data-checked:bg-accent"
      >
        <Switch.Thumb className="size-5 rounded-full bg-text transition-[translate,background-color] duration-(--quick) ease-out data-checked:translate-x-5 data-checked:bg-on-accent" />
      </Switch.Root>
    </label>
  );
}
