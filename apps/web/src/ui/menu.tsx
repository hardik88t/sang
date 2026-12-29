import { EllipsisVertical } from 'lucide-react';
import { lazy, type ReactElement, type ReactNode, Suspense, useRef, useState } from 'react';
import { type Icon, IconButton } from './button.tsx';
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

const tidy = (groups: MenuGroups): MenuAction[][] =>
  groups.map((g) => g.filter((a): a is MenuAction => Boolean(a))).filter((g) => g.length > 0);

const fetchList = () => import('./menu-list.tsx');
const MenuList = lazy(async () => ({ default: (await fetchList()).MenuList }));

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

/** Any button that opens a menu. */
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
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false); // stays after the first time, so it can leave as it came
  const list = tidy(groups);
  if (!list.length) return null;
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
        <Suspense>
          <MenuList
            wide={wide}
            open={open}
            onOpen={setOpen}
            title={title}
            list={list}
            header={header}
            anchor={button}
          />
        </Suspense>
      )}
    </>
  );
}
