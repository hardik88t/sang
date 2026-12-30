import { t } from '@sang/words';
import { Button, Sheet } from '@/ui';
import { STEPS } from './steps.tsx';

/** How to put a phone's keyboard over the chat instead of the film. A page can't do it, so this shows how. */
export const KeyboardGuide = ({
  open,
  onClose,
  onShow,
}: {
  open: boolean;
  onClose: () => void;
  /** Marks the place on the chat itself. */
  onShow: () => void;
}) => (
  <Sheet
    open={open}
    onClose={onClose}
    title={t('Keep the keyboard off the film')}
    broad
    actions={
      <>
        <p className="self-center text-muted text-small">{t('Icons and names differ a little between keyboards.')}</p>
        <Button onClick={onShow}>{t('Show me where')}</Button>
      </>
    }
  >
    <ol className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-4">
      {STEPS.map(({ title, text, art }, i) => (
        <li key={title}>
          <svg viewBox="0 0 200 120" aria-hidden="true" className="block w-full rounded-field bg-bg">
            {art}
          </svg>
          <h3 className="mt-1.5 font-semibold text-small leading-tight">
            {i + 1}. {t(title)}
          </h3>
          <p className="mt-0.5 text-micro text-muted leading-snug">{t(text)}</p>
        </li>
      ))}
    </ol>
  </Sheet>
);
