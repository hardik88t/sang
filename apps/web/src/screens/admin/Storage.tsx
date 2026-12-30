import { type Phrase, t } from '@sang/words';
import {
  Brush,
  CalendarDays,
  Infinity as Forever,
  HardDriveDownload,
  Pin,
  Play,
  Shrink,
  Square,
  Trash2,
  UserRound,
} from 'lucide-react';
import {
  ago,
  Button,
  bytes,
  count,
  Empty,
  Filters,
  JobLine,
  type JobView,
  type Loaded,
  type MenuGroups,
  Meter,
  MoreMenu,
  Notice,
  Page,
  PageState,
  Pick,
  RowBones,
  Still,
  span,
  until,
} from '@/ui';

export interface CopyView {
  id: string;
  title: string;
  poster?: string | null;
  length?: number | null;
  bytes: number;
  addedAt: number;
  /** Null: for good. */
  goesAt: number | null;
  keep: 'auto' | 'week' | 'month' | 'forever';
  /** Null: their account is gone. */
  by: string | null;
  libraries: number;
  playing: boolean;
  hidden: boolean;
  zip?: string;
  job?: JobView;
  /** Its link stopped partway, so that's all there is of it. */
  half?: boolean;
  /** A second, smaller one that isn't there yet, so there's nothing to play. */
  unfinished?: boolean;
  /** What the admin tried with it, and why that came to nothing. */
  trouble?: string;
  /** Left out when it can't be made smaller. */
  shrink?: 'can' | 'going';
}
export type StorageSort = 'new' | 'old' | 'large' | 'small' | 'who';
export interface StorageView {
  sort: StorageSort;
  by: string;
  pinned: boolean;
}
export interface StorageProps {
  of: Loaded<{
    copies: readonly CopyView[];
    total: number;
    used: number;
    limit: number;
    /** What of it is people's own sound tracks. */
    sounds: number;
    /** Seconds of converting this month. Null: nothing is converted here. */
    converting: { used: number; limit: number } | null;
    people: ReadonlyArray<{ name: string | null; bytes: number }>;
    more?: () => void;
    loadingMore?: boolean;
  }>;
  view: StorageView;
  onView: (change: Partial<StorageView>) => void;
  now: number;
  onPlay: (id: string) => void;
  onShrink: (id: string) => void;
  onStopShrink: (id: string) => void;
  onKeep: (id: string, keep: 'week' | 'month' | 'forever') => void;
  onOnlyMine: (id: string) => void;
  /** Only Sang's copy. */
  onRemove: (id: string) => void;
  /** The copy, and the film from every Library. */
  onDelete: (id: string) => void;
  onCleanUp: () => void;
  cleaning?: boolean;
}

const GONE: Phrase = 'an account that’s gone';
export const copyName = ({ hidden, by, title }: Pick<CopyView, 'hidden' | 'by' | 'title'>) =>
  !hidden ? title : by ? t('Private to {name}', { name: by }) : t('Private to an account that’s gone');

export function Storage({ of, view, onView, now, cleaning, ...act }: StorageProps) {
  const menu = (c: CopyView): MenuGroups => [
    [
      !c.hidden && !c.unfinished && { label: t('Play'), icon: Play, onSelect: () => act.onPlay(c.id) },
      c.shrink === 'going'
        ? {
            label: t('Stop making it smaller'),
            icon: Square,
            note: t('The film stays as it is'),
            onSelect: () => act.onStopShrink(c.id),
          }
        : c.shrink === 'can' && {
            label: t('Shrink'),
            icon: Shrink,
            note: t('Make it take less space'),
            onSelect: () => act.onShrink(c.id),
          },
    ],
    [
      {
        label: t('Keep a week from now'),
        icon: CalendarDays,
        note: t('Can go sooner if space runs low'),
        onSelect: () => act.onKeep(c.id, 'week'),
      },
      {
        label: t('Keep 30 days from now'),
        icon: Pin,
        note: t('Never cleared to make room'),
        onSelect: () => act.onKeep(c.id, 'month'),
      },
      c.keep !== 'forever' && {
        label: t('Keep for good'),
        icon: Forever,
        note: t('Until you delete it'),
        onSelect: () => act.onKeep(c.id, 'forever'),
      },
    ],
    [
      !c.hidden && {
        label: t('Only in my Library'),
        icon: UserRound,
        note: t('Out of everyone else’s Library and playlists'),
        onSelect: () => act.onOnlyMine(c.id),
      },
      {
        label: t('Delete the copy'),
        icon: HardDriveDownload,
        note: t('The film stays, and plays from its own link'),
        onSelect: () => act.onRemove(c.id),
      },
      {
        label: t('Delete the film'),
        icon: Trash2,
        danger: true,
        note: t('The copy too, and from every Library'),
        onSelect: () => act.onDelete(c.id),
      },
    ],
  ];
  return (
    <Page
      title={t('Storage')}
      back={{ href: '/you', label: t('You') }}
      note={t('Films play from their own links. Sang keeps a copy only when someone asks for one.')}
      width="detail"
    >
      <PageState of={of} skeleton={<RowBones n={8} />}>
        {(d) => {
          const part = d.used / d.limit;
          return (
            <>
              <section className="mb-6 rounded-film bg-surface p-5">
                <div className="mb-3 flex flex-wrap items-center gap-3">
                  <p className="numbers min-w-0 flex-1">
                    <span className="font-voice text-title">{bytes(d.used)}</span>{' '}
                    <span className="text-label text-muted">
                      {t('of {size}', { size: bytes(d.limit) })} · {count(d.total, 'copy', 'copies')}
                      {d.sounds > 0 && ` · ${t('{size} of sound tracks', { size: bytes(d.sounds) })}`}
                    </span>
                  </p>
                  <Button small icon={Brush} busy={cleaning} onClick={act.onCleanUp}>
                    {t('Clean up')}
                  </Button>
                </div>
                <Meter
                  value={d.used}
                  max={d.limit}
                  label={t('Storage used')}
                  tone={part > 0.8 ? 'warn' : undefined}
                  big
                />
                {part > 0.8 && (
                  <p className="mt-2.5 text-small text-warn">
                    {part >= 1
                      ? t('It’s full, so no new copies are made.')
                      : t('Nearly full. The oldest copies go first.')}{' '}
                    {t('What you keep for 30 days or for good stays.')}
                  </p>
                )}
                <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-small *:min-w-0">
                  {d.people.map((p) => (
                    <li key={p.name}>
                      <span className="text-muted">{p.name ?? t(GONE)}</span>{' '}
                      <span className="numbers">{bytes(p.bytes)}</span>
                    </li>
                  ))}
                </ul>
                {d.converting && (
                  <p className="numbers mt-3 text-muted text-small">
                    {d.converting.used >= d.converting.limit
                      ? t(
                          'This month’s time for converting is used up. Until the next, only films that play everywhere are kept.',
                        )
                      : d.converting.used
                        ? t('Converting used {used} of {limit} this month', {
                            used: span(d.converting.used),
                            limit: span(d.converting.limit),
                          })
                        : t('Converting used nothing of {limit} this month', { limit: span(d.converting.limit) })}
                  </p>
                )}
              </section>
              <Filters className="mb-2">
                <Pick
                  label={t('Order')}
                  value={view.sort}
                  onChange={(e) => onView({ sort: e.target.value as StorageSort })}
                >
                  <option value="new">{t('Newest')}</option>
                  <option value="old">{t('Oldest')}</option>
                  <option value="large">{t('Largest')}</option>
                  <option value="small">{t('Smallest')}</option>
                  <option value="who">{t('By who added it')}</option>
                </Pick>
                <Pick label={t('Added by')} value={view.by} onChange={(e) => onView({ by: e.target.value })}>
                  <option value="">{t('Added by anyone')}</option>
                  {d.people.map(({ name }) =>
                    name === null ? null : (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ),
                  )}
                </Pick>
                <Button
                  small
                  icon={Pin}
                  aria-pressed={view.pinned}
                  onClick={() => onView({ pinned: !view.pinned })}
                  look={view.pinned ? 'chosen' : 'plain'}
                >
                  {t('Pinned')}
                </Button>
              </Filters>
              {!d.copies.length ? (
                view.by || view.pinned ? (
                  <Empty
                    title={t('Nothing here like that')}
                    action={<Button onClick={() => onView({ by: '', pinned: false })}>{t('Show everything')}</Button>}
                  />
                ) : (
                  <Empty icon={HardDriveDownload} title={t('No copies')}>
                    {t('Films play straight from their links. That costs no storage.')}
                  </Empty>
                )
              ) : (
                <ul className="divide-y divide-line">
                  {d.copies.map((c) => (
                    <li key={c.id} className="flex items-start gap-3 py-3 tablet:gap-4">
                      <Still title={copyName(c)} src={c.poster} length={c.length} bare size="row" />
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 font-semibold text-label tablet:text-body">{copyName(c)}</p>
                        <p className="numbers text-muted text-small">
                          {c.bytes ? `${bytes(c.bytes)} · ` : ''}
                          {c.by ?? t(GONE)}, {ago(c.addedAt, now)}
                          {c.playing && ` · ${t('Playing lately')}`}
                          {c.zip && ` · ${t('From {zip}', { zip: c.zip })}`}
                        </p>
                        {c.job ? (
                          <JobLine job={c.job} className="mt-1.5 max-w-md" />
                        ) : (
                          <p className="flex items-center gap-1.5 text-small">
                            {c.goesAt === null ? (
                              <>
                                <Forever size={15} aria-hidden /> {t('Kept for good')}
                              </>
                            ) : (
                              <span className={c.goesAt - now < 86_400_000 ? 'text-warn' : 'text-muted'}>
                                {c.half
                                  ? t('Stopped partway · goes {when}', { when: until(c.goesAt, now) })
                                  : t('Goes {when}', { when: until(c.goesAt, now) })}
                              </span>
                            )}
                          </p>
                        )}
                        {c.trouble && <p className="text-muted text-small">{c.trouble}</p>}
                      </div>
                      <MoreMenu name={copyName(c)} groups={menu(c)} className="-mt-1.5 -mr-2" />
                    </li>
                  ))}
                </ul>
              )}
              {d.more && (
                <Button className="mt-4" busy={d.loadingMore} onClick={d.more}>
                  {t('Show more')}
                </Button>
              )}
              {part >= 1 && (
                <Notice tone="warn" className="mt-6">
                  {t('New copies wait until there is space.')}
                </Notice>
              )}
            </>
          );
        }}
      </PageState>
    </Page>
  );
}
