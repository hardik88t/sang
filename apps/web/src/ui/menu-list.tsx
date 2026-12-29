import { Menu } from '@base-ui/react/menu';
import type { ReactNode, RefObject } from 'react';
import { cx } from './cx.ts';
import type { MenuAction } from './menu.tsx';
import { Sheet } from './sheet.tsx';

export interface MenuListProps {
  wide: boolean;
  open: boolean;
  onClose: () => void;
  title: string;
  list: MenuAction[][];
  header?: ReactNode;
  /** The button it belongs to: it opens beside it, and the focus goes back there. */
  anchor: RefObject<HTMLElement | null>;
}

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

/** Whether what they picked, or pressed beside the menu, has the focus by now: a box to write in keeps it. */
const taken = () => {
  const now = document.activeElement;
  return Boolean(now) && now !== document.body && !now?.closest('[role="menu"]');
};

/** What a menu shows once it's open. By itself so that a page full of closed menus doesn't have to load any of it. */
export function MenuList({ wide, open, onClose, title, list, header, anchor }: MenuListProps) {
  if (wide)
    return (
      <Menu.Root open={open} onOpenChange={(now) => now || onClose()}>
        <Menu.Portal>
          <Menu.Positioner
            anchor={anchor}
            sideOffset={4}
            align="end"
            collisionPadding={8}
            className="z-50 outline-none"
          >
            <Menu.Popup
              aria-label={title}
              finalFocus={() => !taken() && anchor.current}
              className="max-h-(--available-height) w-68 origin-(--transform-origin) overflow-y-auto rounded-film bg-surface p-1.5 shadow-float outline-none ring-1 ring-line transition-[opacity,scale] duration-(--quick) data-starting-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:opacity-0"
            >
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
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {header}
      {list.map((g, i) => (
        <ul key={g[0]?.label} className={cx('-mx-3', i > 0 && 'mt-1.5 border-line border-t pt-1.5')}>
          {g.map((a) => (
            <li key={a.label}>
              <button
                type="button"
                disabled={a.disabled}
                onClick={() => {
                  onClose();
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
  );
}
