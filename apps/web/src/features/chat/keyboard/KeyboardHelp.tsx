import { type Phrase, t } from '@sang/words';
import { Info } from 'lucide-react';
import { useState } from 'react';
import { Button, later } from '@/ui';

const KeyboardGuide = later(async () => (await import('./KeyboardGuide.tsx')).KeyboardGuide);

const TITLE: Phrase = 'Keep the keyboard off the film';

/** Beside the film on a touch screen, a keyboard that isn't floating covers half of both. An i at the chat's
    corner, before what closes it, opens the guide, and the guide can mark the place on the chat. `open`: that is how things lie now. The
    mark is still there after a look at the queue. */
export function KeyboardHelp({ open }: { open: boolean }) {
  const [help, setHelp] = useState<'guide' | 'place' | null>(null);
  if (!open) return null;
  if (help === 'place') return <Place onDone={() => setHelp(null)} />;
  return (
    <>
      <button
        type="button"
        title={t(TITLE)}
        aria-label={t(TITLE)}
        onClick={() => setHelp('guide')}
        className="tap absolute top-1 right-12 z-10 grid size-11 place-items-center text-muted"
      >
        <span className="grid size-7 place-items-center rounded-full bg-bg/80">
          <Info size={17.5} aria-hidden />
        </span>
      </button>
      <KeyboardGuide open={help === 'guide'} onClose={() => setHelp(null)} onShow={() => setHelp('place')} />
    </>
  );
}

/** Where the keyboard goes. Taps go through it, so the chat can be used while the keyboard is dragged there. Its
    height follows the chat's width, as a keyboard's does, so it stays when one that isn't floating yet makes the
    page shorter. It begins at the very top: the higher the keyboard, the more is left of the chat. */
const Place = ({ onDone }: { onDone: () => void }) => (
  <div className="pointer-events-none absolute inset-x-[5px] top-1 z-20 text-center">
    <div className="grid aspect-[3/2] place-items-center rounded-film border-2 border-link border-dashed bg-link/16 p-3">
      <span className="rounded-field bg-surface px-3 py-1.5 font-medium text-small leading-snug shadow-float">
        {t('Fit the letters and the handle in here')}
      </span>
    </div>
    <Button small onClick={onDone} className="pointer-events-auto mt-1.5 shadow-float">
      {t('Done')}
    </Button>
  </div>
);
