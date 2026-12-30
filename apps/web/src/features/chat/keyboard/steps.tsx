// The pictures of the keyboard guide, drawn by hand. The names on them are those of Android's own keyboard.
import { type Phrase, t } from '@sang/words';
import type { ReactNode } from 'react';

const BOARD = 'var(--raised)';
const KEYS = 'color-mix(in srgb, var(--edge) 45%, var(--raised))';
const MARK = 'var(--link)';

/** Four rounded squares: the button that opens a keyboard's menu. */
function FourSquares({ x, y, size }: { x: number; y: number; size: number }) {
  const s = size * 0.42;
  const far = size - s;
  return (
    <g fill="currentColor">
      {[0, far].map((dy) =>
        [0, far].map((dx) => <rect key={`${dx}-${dy}`} x={x + dx} y={y + dy} width={s} height={s} rx={s * 0.28} />),
      )}
    </g>
  );
}

/** Three rows of letters and the space row, `w` wide from (x, y). */
function LetterRows({ x, y, w, row }: { x: number; y: number; w: number; row: number }) {
  const key = w / 10;
  const h = row * 0.76;
  const keys = (n: number, line: number) =>
    Array.from({ length: n }, (_, i) => (
      <rect
        key={`${line}-${i}`}
        x={x + (w - n * key) / 2 + i * key + key * 0.1}
        y={y + line * row}
        width={key * 0.8}
        height={h}
        rx={h * 0.22}
      />
    ));
  return (
    <g fill={KEYS}>
      {keys(10, 0)}
      {keys(9, 1)}
      {keys(7, 2)}
      <rect x={x + w * 0.02} y={y + 3 * row} width={w * 0.16} height={h} rx={h * 0.3} />
      <rect x={x + w * 0.22} y={y + 3 * row} width={w * 0.56} height={h} rx={h * 0.3} />
      <rect x={x + w * 0.82} y={y + 3 * row} width={w * 0.16} height={h} rx={h * 0.3} />
    </g>
  );
}

/** A phone held sideways: the video on the left, the chat on the right. */
function PhoneScene({ children }: { children: ReactNode }) {
  return (
    <>
      <rect x="6" y="14" width="188" height="92" rx="8" fill="var(--bg)" stroke="var(--line)" strokeWidth="1.5" />
      <path d="M14 14h110v92H14a8 8 0 0 1-8-8V22a8 8 0 0 1 8-8Z" fill={BOARD} />
      <path d="M58 52v16l14-8Z" fill="currentColor" opacity="0.45" />
      <g fill="currentColor" opacity="0.4">
        <rect x="132" y="76" width="34" height="3" rx="1.5" />
        <rect x="132" y="83" width="46" height="3" rx="1.5" />
      </g>
      <rect x="130" y="92" width="58" height="9" rx="4.5" fill="none" stroke="currentColor" opacity="0.5" />
      {children}
    </>
  );
}

const Handle = ({ x, y }: { x: number; y: number }) => (
  <rect x={x - 9} y={y} width="18" height="2.6" rx="1.3" fill="currentColor" />
);

/** The two curved marks you pull to make the keyboard bigger or smaller. */
const Corners = ({ x, y, w }: { x: number; y: number; w: number }) => (
  <g fill="none" stroke={MARK} strokeWidth="2.6" strokeLinecap="round">
    <path d={`M${x - 2} ${y - 7}q0 9 9 9`} />
    <path d={`M${x + w + 2} ${y - 7}q0 9-9 9`} />
  </g>
);

const Arrow = ({ d, head }: { d: string; head: string }) => (
  <g fill="none" stroke={MARK} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
    <path d={head} />
  </g>
);

/** Drawn when it's shown: by then the page has its language. */
const Floating = () => t('Floating');

/** How it goes, in order. */
export const STEPS: { title: Phrase; text: Phrase; art: ReactNode }[] = [
  {
    title: 'Tap the four squares',
    text: 'Tap the chat box first. The button is at the top left of your keyboard.',
    art: (
      <>
        <rect x="22" y="58" width="156" height="62" rx="8" fill={BOARD} />
        <g fill="currentColor" opacity="0.35">
          <rect x="66" y="66" width="24" height="4" rx="2" />
          <rect x="102" y="66" width="24" height="4" rx="2" />
          <rect x="138" y="66" width="24" height="4" rx="2" />
        </g>
        <LetterRows x={28} y={78} w={144} row={11} />
        <path d="M41 60 57 40" stroke={MARK} strokeWidth="1.6" />
        <circle cx="38" cy="68" r="8" fill="var(--surface)" stroke={MARK} strokeWidth="1.8" />
        <FourSquares x={34} y={64} size={8} />
        <circle cx="74" cy="28" r="23" fill="var(--surface)" stroke={MARK} strokeWidth="2.4" />
        <FourSquares x={62} y={16} size={24} />
      </>
    ),
  },
  {
    title: 'Tap Floating',
    text: 'The keyboard comes loose, so you can move it.',
    art: (
      <>
        <rect x="22" y="12" width="156" height="98" rx="8" fill={BOARD} />
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const x = 30 + (i % 3) * 48;
          const y = 20 + Math.floor(i / 3) * 43;
          if (i === 1) return null;
          return (
            <g key={i}>
              <rect x={x} y={y} width="44" height="38" rx="6" fill={KEYS} />
              <circle cx={x + 22} cy={y + 15} r="6" fill="currentColor" opacity="0.35" />
              <rect x={x + 11} y={y + 27} width="22" height="3" rx="1.5" fill="currentColor" opacity="0.35" />
            </g>
          );
        })}
        <rect x="76" y="18" width="48" height="42" rx="7" fill="var(--surface)" stroke={MARK} strokeWidth="2.4" />
        <rect x="88" y="24" width="24" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M92.5 29h15M96 33.5h8M94 43h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        <text x="100" y="55" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="currentColor">
          <Floating />
        </text>
      </>
    ),
  },
  {
    title: 'Move it onto the chat',
    text: 'Drag it by the handle. Pull a corner until it is as wide as the chat.',
    art: (
      <PhoneScene>
        <rect
          x="22"
          y="40"
          width="62"
          height="50"
          rx="6"
          fill="none"
          stroke="currentColor"
          strokeDasharray="3 3"
          opacity="0.5"
        />
        <rect x="126" y="19" width="66" height="54" rx="6" fill="var(--surface)" stroke="var(--line)" />
        <rect x="130" y="23" width="58" height="3" rx="1.5" fill="currentColor" opacity="0.35" />
        <LetterRows x={129} y={30} w={60} row={8.4} />
        <Handle x={159} y={67} />
        <Corners x={126} y={73} w={66} />
        <Arrow d="M88 65h30" head="m112 59 6 6-6 6" />
      </PhoneScene>
    ),
  },
  {
    title: 'Push it up a little',
    text: 'Let the top rows slide off the screen. Keep the letters and the handle.',
    art: (
      <PhoneScene>
        <path
          d="M126 13V6a5 5 0 0 1 5-5h56a5 5 0 0 1 5 5v7"
          fill="none"
          stroke="currentColor"
          strokeDasharray="3 3"
          opacity="0.5"
        />
        <path d="M133 7h52" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity="0.25" />
        <path d="M126 15h66v37a6 6 0 0 1-6 6h-54a6 6 0 0 1-6-6Z" fill="var(--surface)" stroke="var(--line)" />
        <LetterRows x={129} y={18} w={60} row={8.4} />
        <Handle x={159} y={53} />
        <g fill="currentColor" opacity="0.4">
          <rect x="132" y="63" width="42" height="3" rx="1.5" />
          <rect x="132" y="69.5" width="28" height="3" rx="1.5" />
        </g>
        <Arrow d="M112 62V32" head="m106 38 6-6 6 6" />
      </PhoneScene>
    ),
  },
];
