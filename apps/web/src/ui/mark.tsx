import { useId } from 'react';

/** Sang's mark: two play buttons, one behind the other, for two people pressing play together. */
export function Mark({ size = 28 }: { size?: number }) {
  const id = useId();
  return (
    <svg viewBox="0 0 512 512" width={size} height={size} role="img" aria-labelledby={id} className="shrink-0">
      <title id={id}>Sang</title>
      <rect width="512" height="512" rx="112" fill="#15131a" stroke="rgb(255 255 255 / .14)" strokeWidth="12" />
      <path
        fill="#f5a524"
        opacity=".45"
        d="M150 140Q150 116 171 128L328 220Q348 232 328 244L171 336Q150 348 150 324Z"
      />
      <path fill="#ffb938" d="M206 188Q206 164 227 176L384 268Q404 280 384 292L227 384Q206 396 206 372Z" />
    </svg>
  );
}

export const Wordmark = () => (
  <span aria-hidden className="flex items-center gap-2.5 font-voice text-title">
    <Mark /> Sang
  </span>
);
