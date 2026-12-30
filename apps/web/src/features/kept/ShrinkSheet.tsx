import type { Smaller, Ways } from '@sang/protocol';
import { t } from '@sang/words';
import { useState } from 'react';
import { type CopyView, copyName } from '@/screens/admin/Storage.tsx';
import { Button, bytes, ChoiceList, Sheet, span } from '@/ui';

const nameOf = (to: Smaller) =>
  'most' in to ? `most-${to.most}` : `${to.height}${to.everywhere ? '-everywhere' : ''}`;

function wordsOf(to: Smaller): { label: string; note: string } {
  if ('most' in to)
    return { label: t('Fit in {size}', { size: bytes(to.most) }), note: t('Up to 1080p, plays on every device') };
  if (to.everywhere)
    return {
      label: t('{height}p for every device', { height: to.height }),
      note: t('Old phones and TVs too, but about twice as large'),
    };
  switch (to.height) {
    case 1080:
      return {
        label: t('{height}p, small', { height: 1080 }),
        note: t('Keeps more detail, and takes more space than 720p'),
      };
    case 720:
      return {
        label: t('{height}p, small', { height: 720 }),
        note: t('Best for most films: far smaller, and still looks good'),
      };
    default:
      return { label: t('{height}p, smallest', { height: 480 }), note: t('Fine on a phone, soft on a large screen') };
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
      title={t('Shrink {name}', { name: copyName(copy) })}
      note={t('{size} now, and it plays as it is meanwhile', { size: bytes(size) })}
      actions={
        chosen ? (
          <>
            {both && (
              <Button disabled={busy} onClick={() => onShrink(chosen.to, true)}>
                {t('Keep both')}
              </Button>
            )}
            <Button look="main" busy={busy} onClick={() => onShrink(chosen.to, false)}>
              {t('Replace it')}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>{t('Close')}</Button>
        )
      }
    >
      {chosen ? (
        <>
          <ChoiceList
            label={t('How small')}
            value={name}
            onChange={setName}
            options={fits.map(({ to, seconds }) => {
              const { label, note } = wordsOf(to);
              return {
                value: nameOf(to),
                label,
                note: t('{note}. About {time} of converting', { note, time: span(seconds) }),
              };
            })}
          />
          <div className="mt-4 space-y-2 text-label text-muted">
            <p>
              {fits.length < ways.length && `${t('The rest need more converting than is left.')} `}
              {t('{time} of converting is left this month.', { time: span(left) })}
            </p>
            <p>
              {t(
                '“Replace it” deletes the {size} once the small one is there, and the picture can’t go back to how it was.',
                { size: bytes(size) },
              )}
              {both && ` ${t('“Keep both” puts the small one in your Library, as a film of its own.')}`}
            </p>
            {'height' in chosen.to && (
              <p>
                {t('The sound becomes stereo, in every language it has.')}
                {!chosen.to.everywhere && ` ${t('The small film won’t play on older iPhones and some TVs.')}`}
              </p>
            )}
          </div>
        </>
      ) : (
        <p>
          {left < 60
            ? t('This needs about {time} of converting, and none is left this month. The next month starts anew.', {
                time: span(least),
              })
            : t(
                'This needs about {time} of converting, and only {left} is left this month. The next month starts anew.',
                { time: span(least), left: span(left) },
              )}
        </p>
      )}
    </Sheet>
  );
}
