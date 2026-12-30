import { groupBy } from '@sang/kit';
import { t } from '@sang/words';
import { Button, Empty, type Loaded, mix, Page, PageState, RowBones } from '@/ui';

export interface LogLine {
  id: string;
  who: string;
  /** "closed the room Film club". */
  did: string;
  /** Already said for this device's language and clock. */
  when: string;
  day: string;
}
export function AdminLog({
  of,
}: {
  of: Loaded<{ lines: readonly LogLine[]; more?: () => void; loadingMore?: boolean }>;
}) {
  return (
    <Page
      title={t('What admins did')}
      back={{ href: '/admin', label: t('Admin') }}
      note={t('Kept for 90 days.')}
      width="list"
    >
      <PageState of={of} skeleton={<RowBones n={8} />}>
        {({ lines, more, loadingMore }) =>
          lines.length ? (
            <>
              {[...groupBy(lines, (l) => l.day)].map(([day, of]) => (
                <section key={day} className="mb-6">
                  <h2 className="mb-1 font-semibold text-label text-muted">{day}</h2>
                  <ul className="divide-y divide-line rounded-film bg-surface px-4">
                    {of.map((l) => (
                      <li key={l.id} className="flex gap-4 py-2.5 text-label">
                        <span className="min-w-0 flex-1">
                          {mix('{who} {did}', { who: <b className="font-semibold">{l.who}</b>, did: l.did })}
                        </span>
                        <time className="numbers shrink-0 text-muted">{l.when}</time>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {more && (
                <Button busy={loadingMore} onClick={more}>
                  {t('Show more')}
                </Button>
              )}
            </>
          ) : (
            <Empty title={t('Nothing yet')} />
          )
        }
      </PageState>
    </Page>
  );
}
