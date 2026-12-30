import { t } from '@sang/words';
import { EllipsisVertical } from 'lucide-react';
import { type ReactElement, type ReactNode, useRef, useState } from 'react';
import { type Icon, IconButton } from './button.tsx';
import { later } from './later.tsx';
import { useWide } from './media.ts';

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
/** As a function it's asked again when the menu opens, so a row needn't be drawn again for its menu. */
export type Menu = MenuGroups | (() => MenuGroups);

const tidy = (groups: MenuGroups): MenuAction[][] =>
  groups.map((g) => g.filter((a): a is MenuAction => Boolean(a))).filter((g) => g.length > 0);

const list = () => import('./menu-list.tsx');
const MenuList = later(async () => (await list()).MenuList);
/** As a finger or the focus comes near. If it fails here, opening it says so. */
const fetchList = () => void list().catch(() => {});

/** ⋮ on anything. A sheet with big rows on a phone, a pop-up beside the button on a laptop. */
export function MoreMenu({
  name,
  groups,
  header,
  className,
  look,
}: {
  name: string;
  groups: Menu;
  header?: ReactNode;
  className?: string;
  look?: 'quiet' | 'film';
}) {
  return (
    <ActionMenu
      title={name}
      groups={groups}
      header={header}
      trigger={
        <IconButton label={t('More for {name}', { name })} icon={EllipsisVertical} look={look} className={className} />
      }
    />
  );
}

/** Any button that opens a menu. */
export function ActionMenu({
  title,
  groups,
  header,
  trigger,
}: {
  title: string;
  groups: Menu;
  header?: ReactNode;
  trigger: ReactElement<{ onClick?: () => void }>;
}) {
  const wide = useWide();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false); // stays after the first time, so it can leave as it came
  const actions = tidy(typeof groups === 'function' ? groups() : groups);
  if (!actions.length) return null;
  const Trigger = trigger.type as React.ElementType;
  const show = () => {
    setUsed(true);
    setOpen(true);
  };
  return (
    <>
      <Trigger
        {...trigger.props}
        ref={button}
        aria-haspopup={wide ? 'menu' : 'dialog'}
        aria-expanded={open}
        onPointerEnter={fetchList}
        onFocus={fetchList}
        onClick={show}
        onKeyDown={(event: React.KeyboardEvent) => {
          if (event.key !== 'ArrowDown') return;
          event.preventDefault();
          show();
        }}
      />
      {used && (
        <MenuList
          wide={wide}
          open={open}
          onClose={() => setOpen(false)}
          title={title}
          list={actions}
          header={header}
          anchor={button}
        />
      )}
    </>
  );
}
