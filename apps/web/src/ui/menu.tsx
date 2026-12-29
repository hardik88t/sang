import { Menu } from '@base-ui/react/menu';
import { EllipsisVertical } from 'lucide-react';
import { type ReactElement, type ReactNode, useState } from 'react';
import { type Icon, IconButton } from './button.tsx';
import { cx } from './cx.ts';
import { useWide } from './media.ts';
import { Sheet } from './sheet.tsx';

export interface MenuAction {
  label: string;
  icon: Icon;
  /** What it does or changes, when the label alone doesn't say. */
  note?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}
/** Groups are drawn with a line between them. Leave out what doesn't apply (false is skipped). */
export type MenuGroups = ReadonlyArray<ReadonlyArray<MenuAction | false | null | undefined>>;

const tidy = (groups: MenuGroups): MenuAction[][] =>
  groups.map((g) => g.filter((a): a is MenuAction => Boolean(a))).filter((g) => g.length > 0);

function Line({ action }: { action: MenuAction }) {
  const { icon: IconOf } = action;
  return (
    <>
      <IconOf size={20} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-body side:text-label">{action.label}</span>
        {action.note && <span className="block text-muted text-small">{action.note}</span>}
      </span>
    </>
  );
}

/** ⋮ on anything. A sheet with big rows on a phone, a pop-up beside the button on a laptop. */
export function MoreMenu({
  name,
  groups,
  header,
  className,
  look,
}: {
  name: string;
  groups: MenuGroups;
  header?: ReactNode;
  className?: string;
  look?: 'quiet' | 'film';
}) {
  return (
    <ActionMenu
      title={name}
      groups={groups}
      header={header}
      trigger={<IconButton label={`More for ${name}`} icon={EllipsisVertical} look={look} className={className} />}
    />
  );
}

export function ActionMenu({
  title,
  groups,
  header,
  trigger,
}: {
  title: string;
  groups: MenuGroups;
  header?: ReactNode;
  trigger: ReactElement<{ onClick?: () => void }>;
}) {
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const list = tidy(groups);
  if (!list.length) return null;
  if (wide) {
    return (
      <Menu.Root>
        <Menu.Trigger render={trigger} />
        <Menu.Portal>
          <Menu.Positioner sideOffset={4} align="end" collisionPadding={8} className="z-50 outline-none">
            <Menu.Popup className="max-h-(--available-height) w-68 origin-(--transform-origin) overflow-y-auto rounded-film bg-surface p-1.5 shadow-float outline-none ring-1 ring-line transition-[opacity,scale] duration-(--quick) data-starting-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:opacity-0">
              {list.map((g, i) => (
                <Menu.Group key={g[0]?.label} className={cx(i > 0 && 'mt-1.5 border-line border-t pt-1.5')}>
                  {g.map((a) => (
                    <Menu.Item
                      key={a.label}
                      disabled={a.disabled}
                      onClick={a.onSelect}
                      className={cx(
                        'flex min-h-10 cursor-pointer select-none items-center gap-3 rounded-field px-3 py-1.5 outline-none data-highlighted:bg-raised data-disabled:opacity-45',
                        a.danger && 'text-bad',
                      )}
                    >
                      <Line action={a} />
                    </Menu.Item>
                  ))}
                </Menu.Group>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    );
  }
  const Trigger = trigger.type as React.ElementType;
  return (
    <>
      <Trigger {...trigger.props} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={title}>
        {header}
        {list.map((g, i) => (
          <ul key={g[0]?.label} className={cx('-mx-3', i > 0 && 'mt-1.5 border-line border-t pt-1.5')}>
            {g.map((a) => (
              <li key={a.label}>
                <button
                  type="button"
                  disabled={a.disabled}
                  onClick={() => {
                    setOpen(false);
                    a.onSelect();
                  }}
                  className={cx(
                    'flex min-h-13 w-full items-center gap-4 rounded-field px-3 py-2 text-left active:bg-raised disabled:opacity-45',
                    a.danger && 'text-bad',
                  )}
                >
                  <Line action={a} />
                </button>
              </li>
            ))}
          </ul>
        ))}
      </Sheet>
    </>
  );
}
