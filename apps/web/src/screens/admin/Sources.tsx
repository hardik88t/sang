import type { KeySays, Sources as SourcesSaid } from '@sang/protocol';
import { locale, t } from '@sang/words';
import { Cloud, FileArchive, HardDrive, Link2, ListVideo, type LucideIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { ago, LinkRow, type Loaded, PageState, ROW, RowBones, Rows, RowText, Tag } from '@/ui';

type Tone = ComponentProps<typeof Tag>['tone'];
type Say = [tag: string, tone: Tone, note: string];

/** When Google counts anew: at midnight in California. */
export function googlesMidnight(now: number): number {
  const there = new Date(now).toLocaleTimeString('en-GB', {
    timeZone: 'America/Los_Angeles',
    hour: '2-digit',
    minute: '2-digit',
  });
  const [hours = 0, minutes = 0] = there.split(':').map(Number);
  return now - (now % 60_000) + (24 * 60 - hours * 60 - minutes) * 60_000;
}

/** How it is with the key, and what to do about it. */
const drive = (back: string): Record<KeySays, Say> => ({
  works: [t('On'), 'good', t('Films and folders shared by link.')],
  none: [t('Off'), undefined, t('It needs a key for Google’s Drive API, given to the server as DRIVE_KEY.')],
  trying: [t('Trying'), undefined, t('Google is being asked about the key right now.')],
  wrong: [
    t('Refused'),
    'bad',
    t(
      'Google doesn’t know the key: it was deleted, changed or has run out. Make a new one in Google Cloud and give it to the server as DRIVE_KEY.',
    ),
  ],
  site: [
    t('Refused'),
    'bad',
    t(
      'Google doesn’t take the key from this address. In Google Cloud, open the key and add this address to its websites.',
    ),
  ],
  service: [
    t('Refused'),
    'bad',
    t(
      'The key isn’t allowed to ask Drive. In Google Cloud, turn on the Google Drive API and add it to what the key may use.',
    ),
  ],
  spent: [
    t('Used up'),
    'warn',
    t(
      'The key has had all that Google allows in a day. Films from Drive come back by themselves at {back}. If this happens often, ask for more in Google Cloud, under Quotas.',
      { back },
    ),
  ],
  busy: [t('Busy'), 'warn', t('Google was asked too often just now. That passes by itself within minutes.')],
  refused: [
    t('Refused'),
    'bad',
    t(
      'Google refuses the key and doesn’t say why. See in Google Cloud whether the key and its project are still in order.',
    ),
  ],
  silent: [t('No answer'), 'warn', t('Google didn’t answer when Sang tried the key. That passes by itself.')],
});

/** Without the key videos play all the same, but playlists come only in part. */
const youtube = (back: string): Record<KeySays, Say> => {
  const again: Say = [
    t('Partly'),
    'warn',
    t('Videos play, but of a new playlist only the newest 15 come in, until Google takes the key again.'),
  ];
  const later: Say = [
    t('Partly'),
    'warn',
    t('Videos play, but of a new playlist only the newest 15 come in, for as long as Google is busy.'),
  ];
  return {
    works: [t('On'), 'good', t('Videos, and playlists as a whole.')],
    none: [
      t('Partly'),
      undefined,
      t('Videos play, but of a new playlist only the newest 15 come in. The rest needs the key that Drive needs too.'),
    ],
    trying: [t('On'), 'good', t('Videos play. Google is being asked about playlists right now.')],
    service: [
      t('Partly'),
      'warn',
      t(
        'Videos play, but of a new playlist only the newest 15 come in. For the rest, turn on the YouTube Data API v3 in Google Cloud and add it to what the key may use.',
      ),
    ],
    spent: [
      t('Partly'),
      'warn',
      t(
        'Videos play, but of a new playlist only the newest 15 come in: the key has had all that YouTube allows in a day. The rest come after {back}.',
        { back },
      ),
    ],
    wrong: again,
    site: again,
    refused: again,
    busy: later,
    silent: later,
  };
};

function Source({ icon, label, say: [tag, tone, note] }: { icon: LucideIcon; label: string; say: Say }) {
  return (
    <div className={ROW}>
      <RowText icon={icon} label={label} note={note} />
      <Tag tone={tone}>{tag}</Tag>
    </div>
  );
}

/** Where videos may come from: what is on, what is off, and what to do about it. */
export function Sources({ of, used, now }: { of: Loaded<SourcesSaid>; used?: string | undefined; now: number }) {
  const back = new Date(googlesMidnight(now)).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return (
    <Rows title={t('Where videos come from')}>
      <PageState of={of} skeleton={<RowBones n={5} />}>
        {(d) => {
          const [tag, tone, note] = drive(back)[d.drive];
          return (
            <>
              <Source
                icon={Cloud}
                label={t('Google Drive')}
                say={[tag, tone, d.triedAt ? `${note} ${t('Tried {ago}.', { ago: ago(d.triedAt, now) })}` : note]}
              />
              <Source icon={ListVideo} label={t('YouTube')} say={youtube(back)[d.youtube]} />
              <Source
                icon={Link2}
                label={t('Links to a video')}
                say={[t('On'), 'good', t('A film’s own address, or a stream.')]}
              />
              <Source
                icon={FileArchive}
                label={t('Links to a zip')}
                say={[t('On'), 'good', t('The videos inside play straight from it.')]}
              />
              {d.storage ? (
                <LinkRow
                  icon={HardDrive}
                  label={t('Storage')}
                  note={used ?? t('Films kept in Sang')}
                  href="/admin/storage"
                />
              ) : (
                <Source
                  icon={HardDrive}
                  label={t('Storage')}
                  say={[t('Off'), undefined, t('This Sang keeps no films: they only play from where they are.')]}
                />
              )}
            </>
          );
        }}
      </PageState>
    </Rows>
  );
}
