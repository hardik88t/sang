import { Mic, MicOff, MoveDiagonal2, Video, VideoOff } from 'lucide-react';
import { type KeyboardEvent, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { hue, useAvatar } from '@/ui';
import { circleGestures } from './circleGestures.ts';
import { diameter, type Place, type Spot, shareOf } from './places.ts';

export interface CircleProps {
  name: string;
  mine: boolean;
  mic: boolean;
  cam: boolean;
  /** Someone in the call turned their mic off. */
  micOffBy: string | null;
  video: MediaStream | null;
  connecting: boolean;
  /** Their pictures can't get here. */
  onlyVoice: boolean;
  speaking: boolean;
  /** Holding it to talk, and live. */
  live: boolean;
  /** Its buttons are out. */
  picked: boolean;
  spot: Spot;
  onPick: () => void;
  onPlace: (place: Place) => void;
  onMic: () => void;
  onCam: () => void;
  onTalk: (on: boolean) => void;
}

const STEP = 16; // an arrow key moves it this far
const NOTCH = 10; // the wheel, or + and -
const EDGE = 6; // it stays this far from the window's
const ARROWS: { [key: string]: { x: number; y: number } } = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

export function Circle(props: CircleProps) {
  const {
    name,
    mine,
    mic,
    cam,
    micOffBy,
    video,
    connecting,
    onlyVoice,
    speaking,
    live,
    picked,
    spot,
    onPick,
    onPlace,
    onTalk,
  } = props;
  const box = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLButtonElement>(null);
  const [moving, setMoving] = useState<'drag' | 'size' | undefined>();
  const now = useRef(spot); // where it is under the finger
  if (!moving) now.current = spot;

  // Moves without drawing the page: only when it's let go is the place kept.
  const show = (cx: number, cy: number, d = now.current.d) => {
    now.current = { ...now.current, cx, cy, d };
    const el = box.current;
    if (!el) return;
    el.style.translate = `${cx - d / 2}px ${cy - d / 2}px`;
    el.style.width = el.style.height = `${d}px`;
  };
  const keep = () => {
    const { cx, cy, d } = now.current;
    setMoving(undefined);
    onPlace({ ...shareOf(cx, cy, { w: innerWidth, h: innerHeight }), d });
  };
  const resize = (d: number) => {
    show(now.current.cx, now.current.cy, Math.round(diameter(d)));
    keep();
  };

  /** As near to there as it fits in the window. */
  const showIn = (x: number, y: number) => {
    const r = now.current.d / 2 + EDGE;
    show(Math.max(r, Math.min(innerWidth - r, x)), Math.max(r, Math.min(innerHeight - r, y)));
  };

  const settle = useEffectEvent(() => {
    if (!moving) show(spot.cx, spot.cy, spot.d);
  });
  useLayoutEffect(() => settle());

  const canTalk = useEffectEvent(() => mine && !mic);
  const dragTo = useEffectEvent((x: number, y: number) => {
    setMoving('drag');
    showIn(x, y);
  });
  const drop = useEffectEvent(keep);
  const tap = useEffectEvent(onPick);
  const talk = useEffectEvent(onTalk);
  useEffect(() => {
    if (!face.current) return;
    return circleGestures(face.current, {
      centre: () => ({ x: now.current.cx, y: now.current.cy }),
      canTalk: () => canTalk(),
      drag: (x, y) => dragTo(x, y),
      drop: () => drop(),
      tap: () => tap(),
      talk: (on) => talk(on),
    });
  }, []);

  // The page would scroll under it otherwise, so it can't be a listener of React's.
  const notch = useEffectEvent((by: number) => resize(now.current.d + by));
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      notch(e.deltaY < 0 ? NOTCH : -NOTCH);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const move = ARROWS[e.key];
    if (move) {
      showIn(now.current.cx + move.x * STEP, now.current.cy + move.y * STEP);
      keep();
    } else if (e.key === '+' || e.key === '=') resize(now.current.d + NOTCH);
    else if (e.key === '-') resize(now.current.d - NOTCH);
    else if (e.key === 'm' && (mine || mic)) props.onMic();
    else if (e.key === 'c' && (mine || cam)) props.onCam();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={box}
      className="sang-circle"
      data-call-circle
      data-own-touch
      data-over={spot.overFilm || undefined}
      data-picked={picked || undefined}
      data-moving={moving}
    >
      <button
        ref={face}
        type="button"
        className="sang-circle-face"
        data-off-by={micOffBy ? '' : undefined}
        data-speaking={speaking || undefined}
        data-live={live || undefined}
        data-connecting={(connecting && !mine) || undefined}
        aria-expanded={picked}
        aria-label={`${mine ? 'You' : name}: mic ${mic ? 'on' : 'off'}, camera ${cam ? 'on' : 'off'}${connecting && !mine ? ', connecting' : ''}${onlyVoice ? ', voice only' : ''}`}
        title={`${mine ? 'You' : name}${onlyVoice ? ' · Voice only: your devices can’t reach each other directly' : ''} · Drag to move · Tap for its buttons${mine && !mic ? ' · Hold to talk' : ''}`}
        onClick={(e) => {
          if (e.detail === 0) onPick();
        }}
        onKeyDown={key}
      >
        <Portrait name={name} />
        {cam && video && <Picture stream={video} mine={mine} />}
      </button>
      {picked && (
        <Buttons
          {...props}
          centre={() => now.current}
          onSize={(d) => {
            setMoving('size');
            show(now.current.cx, now.current.cy, d);
          }}
          onSized={keep}
        />
      )}
    </div>
  );
}

/** While the camera is off. Its letter first, until the pictures have been fetched. */
function Portrait({ name }: { name: string }) {
  const src = useAvatar('face', name);
  if (src) return <img src={src} alt="" />;
  return (
    <span aria-hidden="true" style={{ background: `hsl(${hue(name)} 38% 38%)` }}>
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Only the picture: the voice has a player of its own. Shows once there is one to show. */
function Picture({ stream, mine }: { stream: MediaStream; mine: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    void el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  return (
    <video
      ref={ref}
      muted
      playsInline
      autoPlay
      disablePictureInPicture
      data-mine={mine || undefined}
      data-shown={shown || undefined}
      onLoadedData={() => setShown(true)}
    />
  );
}

function Buttons({
  name,
  mine,
  mic,
  cam,
  onMic,
  onCam,
  centre,
  onSize,
  onSized,
}: CircleProps & {
  centre: () => Spot;
  onSize: (d: number) => void;
  onSized: () => void;
}) {
  const sizing = useRef<number | null>(null);
  const end = (e: { pointerId: number }) => {
    if (sizing.current !== e.pointerId) return;
    sizing.current = null;
    onSized();
  };
  return (
    <>
      <button
        type="button"
        className="sang-circle-button"
        data-at="size"
        aria-label={mine ? 'Resize your circle' : `Resize ${name}’s circle`}
        title="Drag to resize"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          sizing.current = e.pointerId;
        }}
        onPointerMove={(e) => {
          if (sizing.current !== e.pointerId) return;
          const { cx, cy } = centre();
          onSize(Math.round(diameter(2 * Math.hypot(e.clientX - cx, e.clientY - cy))));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        <MoveDiagonal2 />
      </button>
      <button
        type="button"
        className="sang-circle-button"
        data-at="mic"
        disabled={!mine && !mic}
        onClick={onMic}
        aria-label={
          mine
            ? mic
              ? 'Mute yourself'
              : 'Turn your mic on'
            : mic
              ? `Mute ${name} for everyone`
              : `${name}’s mic is off`
        }
        title={
          mine
            ? mic
              ? 'Mute yourself'
              : 'Turn your mic on'
            : mic
              ? 'Mute for everyone'
              : 'Only they can turn it back on'
        }
      >
        {mic ? <Mic /> : <MicOff />}
      </button>
      <button
        type="button"
        className="sang-circle-button"
        data-at="cam"
        disabled={!mine && !cam}
        onClick={onCam}
        aria-label={
          mine
            ? cam
              ? 'Turn your camera off'
              : 'Turn your camera on'
            : cam
              ? `Turn off ${name}’s camera for everyone`
              : `${name}’s camera is off`
        }
        title={
          mine
            ? cam
              ? 'Turn your camera off'
              : 'Turn your camera on'
            : cam
              ? 'Turn their camera off for everyone'
              : 'Only they can turn it back on'
        }
      >
        {cam ? <Video /> : <VideoOff />}
      </button>
    </>
  );
}
