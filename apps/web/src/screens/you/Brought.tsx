import type { Stayed } from '@sang/protocol';
import { t } from '@sang/words';
import { FolderInput } from 'lucide-react';
import { count, LinkRow, Rows, RowText } from '@/ui';

export interface BroughtProps {
  bringing: 'waiting' | 'done' | 'failed';
  stayed: Stayed | null;
  onBring: () => void;
}

/** What someone had on the Sang before this one: on its way, here, or still to be fetched. */
export function Brought({ bringing, stayed, onBring }: BroughtProps) {
  return (
    <Rows title={t('From the old Sang')}>
      {bringing === 'waiting' ? (
        <div className="flex min-h-14 items-center py-2">
          <RowText icon={FolderInput} label={t('Your Library is on its way')} note={t('It goes on by itself')} />
        </div>
      ) : (
        <LinkRow
          icon={FolderInput}
          label={bringing === 'done' ? t('Bring my Library again') : t('Bring my Library')}
          note={
            bringing === 'done'
              ? t('Adds what is new there. What you have here stays as it is')
              : t('It didn’t come over yet. You need the password you had there')
          }
          onClick={onBring}
        />
      )}
      {stayed && (
        <div className="py-3 text-label text-muted">
          <p>{t('These couldn’t come along:')}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {stayed.zips.length > 0 && (
              <li>
                {stayed.zips.length === 1
                  ? t('{names}: a playlist of a zip. Add the zip’s link here to have it again.', {
                      names: stayed.zips.join(', '),
                    })
                  : t('{names}: playlists of a zip. Add the zip’s link here to have it again.', {
                      names: stayed.zips.join(', '),
                    })}
              </li>
            )}
            {stayed.films > 0 && (
              <li>{t('{films} that only the old Sang keeps.', { films: count(stayed.films, 'film') })}</li>
            )}
            {stayed.failed > 0 && (
              <li>
                {t('{playlists} whose folder or list didn’t open. Bring your Library again later.', {
                  playlists: count(stayed.failed, 'playlist'),
                })}
              </li>
            )}
          </ul>
        </div>
      )}
    </Rows>
  );
}
