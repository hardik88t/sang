import type { Stayed } from '@sang/protocol';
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
    <Rows title="From the old Sang">
      {bringing === 'waiting' ? (
        <div className="flex min-h-14 items-center py-2">
          <RowText icon={FolderInput} label="Your Library is on its way" note="It goes on by itself" />
        </div>
      ) : (
        <LinkRow
          icon={FolderInput}
          label={bringing === 'done' ? 'Bring my Library again' : 'Bring my Library'}
          note={
            bringing === 'done'
              ? 'Adds what is new there. What you have here stays as it is'
              : 'It didn’t come over yet. You need the password you had there'
          }
          onClick={onBring}
        />
      )}
      {stayed && (
        <div className="py-3 text-label text-muted">
          <p>These couldn’t come along:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {stayed.zips.length > 0 && (
              <li>
                {stayed.zips.join(', ')}: {stayed.zips.length === 1 ? 'a playlist' : 'playlists'} of a zip. Add the
                zip’s link here to have it again.
              </li>
            )}
            {stayed.films > 0 && <li>{count(stayed.films, 'film')} that only the old Sang keeps.</li>}
            {stayed.failed > 0 && (
              <li>
                {count(stayed.failed, 'playlist')} whose folder or list didn’t open. Bring your Library again later.
              </li>
            )}
          </ul>
        </div>
      )}
    </Rows>
  );
}
