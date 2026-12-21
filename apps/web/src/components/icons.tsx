// Filled versions of the toggle icons. A toggle that is on shows its filled
// icon in the same colour as when it is off; nothing else changes.
// (Lucide's own fill="currentColor" turns open strokes, like the mic's arc,
// into solid blobs, so these are drawn by hand to match Lucide's shapes.)
import { useId, type SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { className?: string };

function Svg({ children, ...props }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function MicFilled(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="9" y="2" width="6" height="13" rx="3" fill="currentColor" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" x2="12" y1="19" y2="22" />
    </Svg>
  );
}

export function VideoFilled(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" fill="currentColor" />
      <rect x="2" y="6" width="14" height="12" rx="2" fill="currentColor" />
    </Svg>
  );
}

export function EarFilled(props: IconProps) {
  const id = useId();
  return (
    <Svg {...props}>
      <defs>
        <mask id={id}>
          <rect width="24" height="24" fill="white" stroke="none" />
          <path d="M15 8.5a2.5 2.5 0 0 0-5 0v1a2 2 0 1 1 0 4" stroke="black" strokeWidth={2} fill="none" />
        </mask>
      </defs>
      <path d="M6 8.5a6.5 6.5 0 1 1 13 0c0 6-6 6-6 10a3.5 3.5 0 1 1-7 0Z" fill="currentColor" stroke="none" mask={`url(#${id})`} />
    </Svg>
  );
}

export function MessageSquareFilled(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" fill="currentColor" />
    </Svg>
  );
}

export function LibraryFilled(props: IconProps) {
  // Lucide's Library is four 2px book lines; the filled version draws each one
  // as a solid, wider book in the same spots, so "on" reads at a glance.
  return (
    <Svg {...props} stroke="none">
      <rect x="1.75" y="3" width="3.5" height="18" rx="1" fill="currentColor" />
      <rect x="6.25" y="7" width="3.5" height="14" rx="1" fill="currentColor" />
      <rect x="10.75" y="5" width="3.5" height="16" rx="1" fill="currentColor" />
      <path
        d="M15.66 5.86 18.06 5.18 22.34 20.14 19.94 20.82Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth={1}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ListVideoFilled(props: IconProps) {
  // Same lines and play mark as Lucide's ListVideo, drawn bolder with a solid
  // play mark, so the open queue is clearly "on".
  return (
    <Svg {...props} strokeWidth={3}>
      <path d="M12 12H3" />
      <path d="M16 6H3" />
      <path d="M12 18H3" />
      <path d="m16 12 5 3-5 3v-6Z" fill="currentColor" />
    </Svg>
  );
}

export function SmileFilled(props: IconProps) {
  // Eyes and mouth are cut out of the solid face. Every mask shape sets its own
  // stroke: the root's white stroke used to paint over the eye holes.
  const id = useId();
  return (
    <Svg {...props}>
      <defs>
        <mask id={id}>
          <rect width="24" height="24" fill="white" stroke="none" />
          <path d="M8 14s1.5 2 4 2 4-2 4-2" stroke="black" strokeWidth={2} fill="none" />
          <circle cx="9" cy="9.5" r="1.4" fill="black" stroke="none" />
          <circle cx="15" cy="9.5" r="1.4" fill="black" stroke="none" />
        </mask>
      </defs>
      <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" mask={`url(#${id})`} />
    </Svg>
  );
}

export function PictureInPictureFilled(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10c0 1.1.9 2 2 2h4" />
      <rect x="12" y="13" width="10" height="7" rx="2" fill="currentColor" />
    </Svg>
  );
}

export function RectangleHorizontalFilled(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="2" y="6" width="20" height="12" rx="2" fill="currentColor" />
    </Svg>
  );
}
