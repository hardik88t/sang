import { t } from '@sang/words';
import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { BarEnd, IconButton } from '@/ui';
import { placeOf } from './places.ts';
import { Sidebar, type SidebarProps } from './Sidebar.tsx';
import { TabBar } from './TabBar.tsx';

export interface FrameProps extends Omit<SidebarProps, 'place'> {
  /** The room or film that goes on while they look around: MiniFrame, or nothing. */
  mini?: ReactNode;
  children: ReactNode;
}

/** Around every page but the room itself, signing in, and an invite. */
export function Frame({ mini, children, ...side }: FrameProps) {
  const place = placeOf(side.path);
  return (
    <>
      <a
        href="#main"
        className="-translate-y-20 fixed top-2 left-[calc(8px+var(--safe-l))] z-50 rounded-full bg-text px-4 py-2 font-semibold text-bg text-label focus:translate-y-0"
      >
        {t('Skip to the page')}
      </a>
      <Sidebar {...side} place={place} />
      <BarEnd value={<IconButton label={t('Search, or paste a link')} icon={Search} onClick={side.onSearch} />}>
        <main
          id="main"
          tabIndex={-1}
          className="ml-(--side-w) min-h-dvh pb-[calc(var(--bar-h)+var(--safe-b)+var(--mini-h))] outline-none"
        >
          {children}
        </main>
      </BarEnd>
      {mini}
      <TabBar place={place} path={side.path} onAdd={side.onAdd} badge={{ you: Boolean(side.downloading) }} />
    </>
  );
}
