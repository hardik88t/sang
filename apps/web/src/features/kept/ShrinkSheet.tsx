import type { Smaller, Ways } from '@sang/protocol';
import { useState } from 'react';
import { type CopyView, copyName } from '@/screens/admin/Storage.tsx';
import { Button, bytes, ChoiceList, Sheet, span } from '@/ui';

const nameOf = (to: Smaller) =>
  'most' in to ? `most-${to.most}` : `${to.height}${to.everywhere ? '-everywhere' : ''}`;

function wordsOf(to: Smaller): { label: string; note: string } {
  if ('most' in to) return { label: `Fit in ${bytes(to.most)}`, note: 'Up to 1080p, plays on every device' };
  if (to.everywhere)
    return { label: `${to.height}p for every device`, note: 'Old phones and TVs too, but about twice as large' };
  switch (to.height) {
    case 1080:
      return { label: '1080p, small', note: 'Keeps more detail, and takes more space than 720p' };
    case 720:
      return { label: '720p, small', note: 'Best for most films: far smaller, and still looks good' };
    default:
      return { label: '480p, smallest', note: 'Fine on a phone, soft on a large screen' };
  }
}

/** How small a film gets, and whether the large one stays. */
export function ShrinkSheet({
  copy,
  ways: { ways, left, both, bytes: size },
  busy,
  onShrink,
  onClose,
}: {
  copy: CopyView;
  ways: Ways;
  busy: boolean;
  onShrink: (to: Smaller, both: boolean) => void;
  onClose: () => void;
}) {
  const fits = ways.filter(({ seconds }) => seconds <= left);
  const [name, setName] = useState(fits[0] ? nameOf(fits[0].to) : '');
  const chosen = fits.find(({ to }) => nameOf(to) === name);
  const least = Math.min(...ways.map(({ seconds }) => seconds));
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Shrink ${copyName(copy)}`}
      note={`${bytes(size)} now, and it plays as it is meanwhile`}
      actions={
        chosen ? (
          <>
            {both && (
              <Button disabled={busy} onClick={() => onShrink(chosen.to, true)}>
                Keep both
              </Button>
            )}
            <Button look="main" busy={busy} onClick={() => onShrink(chosen.to, false)}>
              Replace it
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      {chosen ? (
        <>
          <ChoiceList
            label="How small"
            value={name}
            onChange={setName}
            options={fits.map(({ to, seconds }) => {
              const { label, note } = wordsOf(to);
              return { value: nameOf(to), label, note: `${note}. About ${span(seconds)} of converting` };
            })}
          />
          <div className="mt-4 space-y-2 text-label text-muted">
            <p>
              {fits.length < ways.length && 'The rest need more converting than is left. '}
              {span(left)} of converting is left this month.
            </p>
            <p>
              “Replace it” deletes the {bytes(size)} once the small one is there, and the picture can’t go back to how
              it was.{both && ' “Keep both” puts the small one in your Library, as a film of its own.'}
            </p>
            {'height' in chosen.to && (
              <p>
                The sound becomes stereo, in every language it has.
                {!chosen.to.everywhere && ' The small film won’t play on older iPhones and some TVs.'}
              </p>
            )}
          </div>
        </>
      ) : (
        <p>
          This needs about {span(least)} of converting, and {left < 60 ? 'none' : `only ${span(left)}`} is left this
          month. The next month starts anew.
        </p>
      )}
    </Sheet>
  );
}
