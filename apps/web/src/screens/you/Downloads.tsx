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
  SwitchRow,
} from '@/ui';

export interface DownloadsData {
  here: readonly FilmView[];
  running: ReadonlyArray<{ film: FilmView; job: JobView }>;
  /** Part of them is here: they stopped, or were stopped. */
  part: ReadonlyArray<{ film: FilmView; job: JobView }>;
  /** Bytes of theirs on this device. */
  used: number;
  /** Bytes of the films other accounts have here. */
  others: number;
  /** Bytes left on this device. Null when it doesn't say: a browser's own number isn't true. */
  free: number | null;
}
export interface DownloadsProps {
  of: Loaded<DownloadsData>;
  /** False: this browser can't keep films. */
  can: boolean;
  menuOf: (film: FilmView) => MenuGroups;
  tidy: boolean;
  onTidy: (on: boolean) => void;
  /** Left out where every connection looks the same. */
  wifiOnly?: { on: boolean; set: (on: boolean) => void } | undefined;
  onDeleteAll: () => void;
}

export function Downloads({ of, can, menuOf, tidy, onTidy, wifiOnly, onDeleteAll }: DownloadsProps) {
  const [asking, setAsking] = useState(false);
  return (
    <Page title="Downloads" back={{ href: '/you', label: 'You' }} width="list">
      <PageState of={of} skeleton={<RowBones n={5} />}>
        {(d) => {
          const none = !d.here.length && !d.running.length && !d.part.length;
          return (
            <>
              {!can ? (
                <Empty icon={Download} title="This browser can’t keep films">
                  In a private window none can. Open Sang in an ordinary one, or in its Android app.
                </Empty>
              ) : none ? (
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
                  <p className="numbers flex justify-between gap-3 text-label">
                    <span className="font-semibold">
                      {count(d.here.length, 'video')}, {bytes(d.used)}
                    </span>
                    {d.free !== null && <span className="text-muted">{bytes(d.free)} free</span>}
                  </p>
                  {d.free !== null && (
                    <Meter
                      value={d.used + d.others}
                      max={d.used + d.others + d.free}
                      label="What Sang may use on this device"
                      tone={d.free < 1e9 ? 'warn' : undefined}
                      className="mt-2.5"
                    />
                  )}
                </section>
              )}
              <Going title="Downloading" items={d.running} menuOf={menuOf} />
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
              <Going title="Not finished" items={d.part} menuOf={menuOf} />
              {can && (
                <Rows title="Space" note="Films save whole while you watch, so they play again without internet.">
                  <SwitchRow
                    label="Delete films not watched in 7 days"
                    note="The ones you downloaded yourself stay"
                    checked={tidy}
                    onChange={onTidy}
                  />
                  {wifiOnly && (
                    <SwitchRow
                      label="Only over Wi-Fi"
                      note="On mobile data a film plays without being saved whole"
                      checked={wifiOnly.on}
                      onChange={wifiOnly.set}
                    />
                  )}
                  {d.others > 0 && (
                    <p className="numbers py-3 text-muted text-small">
                      Other accounts on this device: {bytes(d.others)}
                    </p>
                  )}
                </Rows>
              )}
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

function Going({
  title,
  items,
  menuOf,
}: {
  title: string;
  items: DownloadsData['running'];
  menuOf: DownloadsProps['menuOf'];
}) {
  if (!items.length) return null;
  return (
    <section className="mb-8">
      <Heading>{title}</Heading>
      <ul>
        {items.map(({ film, job }) => (
          <FilmRow key={film.id} film={film} menu={menuOf(film)} below={<JobLine job={job} />} />
        ))}
      </ul>
    </section>
  );
}
