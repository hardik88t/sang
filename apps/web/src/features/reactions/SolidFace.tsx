import type { SVGProps } from 'react';

/** Reactions are out: a solid face, its eyes and mouth in the colour behind it (`--button`). */
export function SolidFace({ size = 24, ...rest }: SVGProps<SVGSVGElement> & { size?: number | string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" {...rest}>
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path
        d="M8 14s1.5 2 4 2 4-2 4-2M9 9.5h.01M15 9.5h.01"
        fill="none"
        stroke="var(--button, #000)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
