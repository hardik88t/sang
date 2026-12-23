// The top of a page: the same title, in the same place, with its button beside
// it, so going from one page to the next only the words change.
import type { ReactNode } from 'react';

export const PAGE = 'px-0 pb-10 pt-3 sm:px-3 md:px-6 md:pt-5';

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mx-3 mb-3 sm:mx-0">
      <div className="flex h-[40px] items-center gap-3">
        <h1 className="min-w-0 flex-1 truncate text-[26px] font-bold leading-[34px]">{title}</h1>
        {children}
      </div>
      {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
    </header>
  );
}
