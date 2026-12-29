import type { Clearing } from '@sang/protocol';
import { type CopyView, copyName } from '@/screens/admin/Storage.tsx';
import { bytes, Confirm, count } from '@/ui';

export type Asking = { what: 'mine' | 'delete'; copy: CopyView } | { what: 'clear'; clearing: Clearing };

const GROUPS: Record<Clearing['groups'][number]['why'], (n: number) => string> = {
  past: (n) => count(n, 'copy past its time', 'copies past their time'),
  failed: (n) => count(n, 'copy that never got here', 'copies that never got here'),
  twice: (n) => count(n, 'second copy of a film', 'second copies of films'),
  unwanted: (n) => count(n, 'film in nobody’s Library', 'films in nobody’s Library'),
  files: (n) => count(n, 'file no film needs any more', 'files no film needs any more'),
};

/** Before what can't be undone. */
export function AskFirst({
  asking,
  ...props
}: {
  asking: Asking;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const how = { open: true, ...props };
  if (asking.what === 'clear')
    return (
      <Confirm {...how} title={`Get ${bytes(asking.clearing.bytes)} back?`} verb="Clean up">
        <ul className="space-y-1">
          {asking.clearing.groups.map((group) => (
            <li key={group.why} className="numbers flex justify-between gap-4">
              <span>{GROUPS[group.why](group.count)}</span>
              <span>{bytes(group.bytes)}</span>
            </li>
          ))}
        </ul>
      </Confirm>
    );
  const name = copyName(asking.copy);
  return asking.what === 'mine' ? (
    <Confirm {...how} title={`Only in your Library: ${name}?`} verb="Only in mine">
      It goes out of everyone else’s Library, playlists and history, and the copy is yours. They can add it again by its
      link.
    </Confirm>
  ) : (
    <Confirm {...how} title={asking.copy.hidden ? 'Delete this private film?' : `Delete ${name}?`} verb="Delete">
      Sang’s copy goes, and the film goes out of every Library, playlist and history. Where it’s on, it stops. This
      can’t be undone.
    </Confirm>
  );
}
