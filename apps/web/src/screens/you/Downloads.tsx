import { Download, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  Button,
  ButtonLink,
  bytes,
  Confirm,
  count,
  Empty,
  FilmRow,
  type FilmView,
  Heading,
  JobLine,
  type JobView,
  type Loaded,
  type MenuGroups,
  Meter,
  Page,
  PageState,
  RowBones,
  Rows,
  Still,
  SwitchRow,
} from '@/ui';

export interface DownloadsData {
  here: readonly FilmView[];
  running: ReadonlyArray<{ film: FilmView; job: JobView }>;
  /** Part of them is here: they stopped, or were stopped. */
  part: ReadonlyArray<{ film: FilmView; job: JobView }>;
  used: number;
  /** What the browser lets Sang use in all. Null when it doesn't say. */
  room: number | null;
}
export interface DownloadsProps {
  of: Loaded<DownloadsData>;
  menuOf: (film: FilmView) => MenuGroups;
  tidy: boolean;
  onTidy: (on: boolean) => void;
  onDeleteAll: () => void;
}

export function Downloads({ of, menuOf, tidy, onTidy, onDeleteAll }: DownloadsProps) {
  const [asking, setAsking] = useState(false);
  return (
    <Page title="Downloads" back={{ href: '/you', label: 'You' }} width="list">
      <PageState of={of} skeleton={<RowBones n={5} />}>
        {(d) => {
          const none = !d.here.length && !d.running.length && !d.part.length;
          return (
            <>
              {none ? (
                <Empty
                  icon={Download}
                  title="Nothing downloaded yet"
                  action={
                    <ButtonLink look="main" href="/library?tab=videos">
                      Pick a film
                    </ButtonLink>
                  }
                >
                  Choose Download in a film’s ⋮ menu. It then plays without internet, in here.
                </Empty>
              ) : (
                <section className="mb-8 rounded-film bg-surface p-4">
                  <p className="numbers mb-2.5 flex justify-between gap-3 text-label">
                    <span className="font-semibold">
                      {count(d.here.length, 'video')}, {bytes(d.used)}
                    </span>
                    {d.room !== null && <span className="text-muted">{bytes(Math.max(0, d.room - d.used))} free</span>}
                  </p>
                  {d.room !== null && (
                    <Meter
                      value={d.used}
                      max={d.room}
                      label="Space used on this device"
                      tone={d.used / d.room > 0.9 ? 'warn' : undefined}
                    />
                  )}
                </section>
              )}
              <Going title="Downloading" items={d.running} />
              {d.here.length > 0 && (
                <section className="mb-8">
                  <Heading>On this device</Heading>
                  <ul>
                    {d.here.map((f) => (
                      <FilmRow key={f.id} film={f} menu={menuOf(f)} />
                    ))}
                  </ul>
                </section>
              )}
              <Going title="Not finished" items={d.part} />
              <Rows title="Space" note="Films save whole while you watch, so they play again without internet.">
                <SwitchRow
                  label="Delete films not watched in 7 days"
                  note="The ones you downloaded yourself stay"
                  checked={tidy}
                  onChange={onTidy}
                />
              </Rows>
              {!none && (
                <Button look="danger" icon={Trash2} onClick={() => setAsking(true)}>
                  Delete all downloads
                </Button>
              )}
              <Confirm
                open={asking}
                title="Delete all downloads?"
                verb="Delete all"
                onClose={() => setAsking(false)}
                onConfirm={() => {
                  setAsking(false);
                  onDeleteAll();
                }}
              >
                They come off this device only, and give back {bytes(d.used)}. Your Library and playlists stay as they
                are.
              </Confirm>
            </>
          );
        }}
      </PageState>
    </Page>
  );
}

function Going({ title, items }: { title: string; items: DownloadsData['running'] }) {
  if (!items.length) return null;
  return (
    <section className="mb-8">
      <Heading>{title}</Heading>
      <ul className="space-y-4">
        {items.map(({ film: f, job }) => (
          <li key={f.id} className="flex items-center gap-3">
            <Still title={f.title} src={f.poster} bare className="w-28 shrink-0 rounded-field tablet:w-36" />
            <div className="min-w-0 flex-1">
              <p className="mb-1 truncate font-semibold text-label tablet:text-body">{f.title}</p>
              <JobLine job={job} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
