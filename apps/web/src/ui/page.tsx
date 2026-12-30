import { t } from '@sang/words';
import { ArrowLeft, CloudOff, RefreshCw } from 'lucide-react';
import { createContext, type ReactNode, use, useEffect, useId, useState } from 'react';
import { Button, type Icon } from './button.tsx';
import { cx } from './cx.ts';
import { Link } from './link.tsx';

/** What the shell puts at the end of the bar on a phone (search). */
export const BarEnd = createContext<ReactNode>(null);

type Width = 'full' | 'list' | 'detail';
const WIDTH: Record<Width, string> = {
  full: 'max-w-[1720px]',
  list: 'max-w-[calc(720px+var(--edge-l)+var(--edge-r))]',
  detail: 'max-w-[calc(1040px+var(--edge-l)+var(--edge-r))]',
};

interface PageProps {
  /** The h1, and the browser's own title. */
  title: string;
  /** Drawn instead of the title in the bar (Home's mark). The title is still read out. */
  mark?: ReactNode;
  /** A page below a tab: where it came from. The browser's Back does the same. */
  back?: { href: string; label: string };
  note?: ReactNode;
  /** One or two buttons. On a phone they stand in the bar. */
  actions?: ReactNode;
  /** A page with a picture on top: the title is drawn there (PageTitle) and the bar stays empty. */
  hero?: boolean;
  width?: Width;
  children: ReactNode;
}

/** Every page: one title, one width system, one bar. On a phone the bar stays in sight; on a laptop
    the sidebar does that work, and the title is large. */
export function Page({ title, mark, back, note, actions, hero, width = 'full', children }: PageProps) {
  const end = use(BarEnd);
  useEffect(() => {
    document.title = title === t('Home') ? 'Sang' : t('{title} · Sang', { title });
  }, [title]);
  const drawn = !mark && !hero;
  return (
    <div
      className={cx('pr-(--edge-r) pb-12 pl-(--edge-l)', mark && 'side:pt-[calc(28px+var(--safe-t))]', WIDTH[width])}
    >
      {!drawn && <h1 className="sr-only">{title}</h1>}
      <header
        className={cx(
          'bleed sticky top-0 z-20 mb-3 bg-bg pt-(--safe-t) side:static side:pt-[calc(28px+var(--safe-t))]',
          mark ? 'side:hidden' : back ? 'side:mb-4' : 'side:mb-6',
        )}
      >
        <div className="flex h-(--header-h) items-center gap-1 side:h-auto side:min-h-(--control) side:gap-3">
          {back && (
            <Link
              href={back.href}
              aria-label={t('Back to {place}', { place: back.label })}
              className={cx(
                'tap -ml-2.5 flex h-(--control-small) shrink-0 items-center gap-1.5 rounded-full px-2.5 text-label text-muted active:bg-raised mouse:hover:bg-raised mouse:hover:text-text',
                !hero && 'side:mr-1',
              )}
            >
              <ArrowLeft size={22} aria-hidden className="text-text" />
              {hero && <span>{back.label}</span>}
            </Link>
          )}
          <div className="min-w-0 flex-1">
            {drawn ? (
              <h1 className="truncate font-voice text-title side:whitespace-normal side:text-display">{title}</h1>
            ) : (
              mark
            )}
          </div>
          {actions}
          {!back && <div className="-mr-2.5 flex side:hidden">{end}</div>}
        </div>
      </header>
      {note && (
        <p className={cx('-mt-1 mb-5 max-w-prose text-label text-muted', back ? 'side:mb-7' : 'side:-mt-4')}>{note}</p>
      )}
      {children}
    </div>
  );
}

/** The title as a page with a picture draws it. Page itself says it, in every state, so this one is silent. */
export const PageTitle = ({ children }: { children: string }) => (
  // A file's name is long. As large as a film's it would fill a phone.
  <p aria-hidden className={cx('text-balance font-voice', children.length > 48 ? 'text-title' : 'text-display')}>
    {children}
  </p>
);

export function Heading({
  children,
  more,
  action,
}: {
  children: ReactNode;
  more?: { href: string; label: string };
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex min-h-9 items-center gap-3">
      <h2 className="min-w-0 flex-1 truncate font-voice text-heading">{children}</h2>
      {action}
      {more && (
        <Link
          href={more.href}
          className="tap flex h-9 items-center px-1 font-semibold text-label text-muted mouse:hover:text-text"
        >
          {t('See all')}
          <span className="sr-only"> {more.label}</span>
        </Link>
      )}
    </div>
  );
}

/** A sideways row. The next card always shows a little, so it's plain there is more. */
export function Shelf({
  title,
  more,
  action,
  card = 'film',
  children,
}: {
  title: ReactNode;
  more?: { href: string; label: string };
  action?: ReactNode;
  card?: 'film' | 'room' | 'door';
  children: ReactNode;
}) {
  const id = useId();
  const size = {
    film: 'auto-cols-[min(58vw,232px)]',
    room: 'auto-cols-[min(66vw,248px)]',
    door: 'auto-cols-[min(86vw,560px)]',
  }[card];
  return (
    <section aria-labelledby={id} className="mb-8">
      <div id={id}>
        <Heading more={more} action={action}>
          {title}
        </Heading>
      </div>
      <div
        className={cx(
          'no-bar bleed -my-2 grid snap-x snap-proximity grid-flow-col gap-3 overflow-x-auto py-2 *:snap-start tablet:gap-4',
          size,
        )}
      >
        {children}
      </div>
    </section>
  );
}

/** Rows of films or rooms: under each other, on a laptop two side by side. Each is as wide as the page allows, never as
    wide as the longest name in it (a grid without `grid-cols-1` is). */
export const List = ({ children }: { children: ReactNode }) => (
  <ul className="grid grid-cols-1 gap-x-8 laptop:grid-cols-2">{children}</ul>
);

/** What narrows a page down, in one line. On a phone it can be pushed sideways, as the tabs above it. */
export const Filters = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div
    className={cx(
      'no-bar bleed flex items-center gap-1.5 overflow-x-auto py-1 *:shrink-0 in-data-sheet:-mx-5 in-data-sheet:px-5 side:mx-0 side:flex-wrap side:overflow-visible side:px-0',
      className,
    )}
  >
    {children}
  </div>
);

export const Grid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(44%,216px),1fr))] gap-x-3 gap-y-6 tablet:gap-x-4">
    {children}
  </div>
);

/** Nothing here, not found, not allowed: what it is, and the one thing to do about it. */
export function Empty({
  icon: IconOf,
  title,
  children,
  action,
}: {
  icon?: Icon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center py-12 text-center">
      {IconOf && (
        <span className="mb-4 grid size-14 place-items-center rounded-full bg-raised text-muted">
          <IconOf size={26} aria-hidden />
        </span>
      )}
      <h2 className="font-voice text-title">{title}</h2>
      {children && <div className="mt-1.5 text-label text-muted">{children}</div>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export type Loaded<T> =
  /** `tried`: no answer so far, and it's asked for again. */
  | { state: 'loading'; tried?: boolean }
  | { state: 'failed'; retry: () => void; busy?: boolean; text?: string }
  | { state: 'offline' }
  | { state: 'ready'; data: T };

/** The states of anything that comes from the server. A failed request never looks like an empty page. */
export function PageState<T>({
  of,
  skeleton,
  offline,
  children,
}: {
  of: Loaded<T>;
  skeleton: ReactNode;
  offline?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (of.state === 'ready') return <>{children(of.data)}</>;
  if (of.state === 'loading') return <Waiting>{skeleton}</Waiting>;
  if (of.state === 'offline') {
    return (
      offline ?? (
        <Empty icon={CloudOff} title={t('You’re offline')}>
          {t('This page needs the internet. It opens by itself when you’re back.')}
        </Empty>
      )
    );
  }
  return (
    <div role="alert">
      <Empty
        icon={RefreshCw}
        title={t('Couldn’t reach Sang')}
        action={
          <Button look="main" busy={of.busy} onClick={of.retry}>
            {t('Try again')}
          </Button>
        }
      >
        {of.text ?? t('Nothing is lost: your films and rooms are safe.')}
      </Empty>
    </div>
  );
}

/** Grey shapes where the real things will be. After 8 seconds it says that it is slow. */
export function Waiting({ children }: { children: ReactNode }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div aria-busy="true">
      <p role="status" className={slow ? 'mb-4 text-label text-muted' : 'sr-only'}>
        {slow ? t('Still loading. The connection is slow.') : t('Loading')}
      </p>
      <div aria-hidden>{children}</div>
    </div>
  );
}

const ROUND = {
  chip: 'rounded-chip',
  field: 'rounded-field',
  film: 'rounded-film',
  emblem: 'rounded-emblem',
  full: 'rounded-full',
};
export const Bone = ({ round = 'chip', className }: { round?: keyof typeof ROUND; className?: string }) => (
  <span className={cx('skeleton block', ROUND[round], className)} />
);
export const CardBones = ({ n = 6 }: { n?: number }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <div key={i}>
        <Bone round="film" className="aspect-video" />
        <Bone className="mt-3 h-3.5 w-4/5" />
        <Bone className="mt-2 h-3 w-2/5" />
      </div>
    ))}
  </>
);
export const RowBones = ({ n = 6 }: { n?: number }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="flex items-center gap-3 py-2">
        <Bone round="field" className="aspect-video w-[min(28vw,112px)] tablet:w-36" />
        <div className="flex-1">
          <Bone className="h-3.5 w-3/5" />
          <Bone className="mt-2 h-3 w-1/3" />
        </div>
      </div>
    ))}
  </>
);
