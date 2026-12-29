import { Mic, MicOff, MoveDiagonal2, Video, VideoOff } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { circleGestures } from './circleGestures';
import { diameter, shareOf, type Place, type Spot } from './places';

export interface CircleProps {
  name: string;
  mine: boolean;
  mic: boolean;
  cam: boolean;
  /** Someone in the call turned their mic off. */
  micOffBy: string | null;
  video: MediaStream | null;
  connecting: boolean;
  speaking: boolean;
  /** Holding it to talk, and live. */
  live: boolean;
  /** Its buttons are out. */
  picked: boolean;
  spot: Spot;
  /** Shown while the camera is off. */
  avatar: ReactNode;
  onPick: () => void;
  onPlace: (place: Place) => void;
  onMic: () => void;
  onCam: () => void;
  onTalk: (on: boolean) => void;
}

const STEP = 16;                    // an arrow key moves it this far
const NOTCH = 10;                   // the wheel, or + and -

export function Circle(props: CircleProps) {
  const { name, mine, mic, cam, micOffBy, video, connecting, speaking, live, picked, spot, avatar, onPick } = props;
  const box = useRef<HTMLDivElement>(null);
  const face = useRef<HTMLButtonElement>(null);
  const [moving, setMoving] = useState<'drag' | 'size' | undefined>();
  const now = useRef(spot);                          // where it is under the finger
  const latest = useRef(props);
  latest.current = props;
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
    latest.current.onPlace({ ...shareOf(cx, cy, { w: innerWidth, h: innerHeight }), d });
  };
  const resize = (d: number) => {
    show(now.current.cx, now.current.cy, Math.round(diameter(d)));
    keep();
  };

  useLayoutEffect(() => { if (!moving) show(spot.cx, spot.cy, spot.d); });

  useEffect(() => circleGestures(face.current!, {
    centre: () => ({ x: now.current.cx, y: now.current.cy }),
    canTalk: () => latest.current.mine && !latest.current.mic,
    drag: (x, y) => {
      setMoving('drag');
      const r = now.current.d / 2 + 6;
      show(Math.max(r, Math.min(innerWidth - r, x)), Math.max(r, Math.min(innerHeight - r, y)));
    },
    drop: keep,
    tap: () => latest.current.onPick(),
    talk: (on) => latest.current.onTalk(on),
  }), []);

  // The page would scroll under it otherwise, so it can't be a listener of React's.
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      resize(now.current.d + (e.deltaY < 0 ? NOTCH : -NOTCH));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (move) {
      const r = now.current.d / 2 + 6;
      show(Math.max(r, Math.min(innerWidth - r, now.current.cx + move[0]! * STEP)), Math.max(r, Math.min(innerHeight - r, now.current.cy + move[1]! * STEP)));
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
      data-over={spot.overFilm || undefined}
      data-picked={picked || undefined}
      data-moving={moving}
      onPointerDown={stop}
      onClick={stop}
      onDoubleClick={stop}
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
        aria-label={`${mine ? 'You' : name}: mic ${mic ? 'on' : 'off'}, camera ${cam ? 'on' : 'off'}${connecting && !mine ? ', connecting' : ''}`}
        title={`${mine ? 'You' : name} · Drag to move · Tap for its buttons${mine && !mic ? ' · Hold to talk' : ''}`}
        onClick={(e) => { if (e.detail === 0) onPick(); }}
        onKeyDown={key}
      >
        {avatar}
        {cam && video && <Picture stream={video} mine={mine} />}
      </button>
      {picked && <Buttons {...props} centre={() => now.current} onSize={(d) => { setMoving('size'); show(now.current.cx, now.current.cy, d); }} onSized={keep} />}
    </div>
  );
}

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** Only the picture: the voice has a player of its own. Shows once there is one to show. */
function Picture({ stream, mine }: { stream: MediaStream; mine: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    el.srcObject = stream;
    void el.play().catch(() => {});
    return () => { el.srcObject = null; };
  }, [stream]);
  return (
    <video
      ref={ref} muted playsInline autoPlay disablePictureInPicture
      data-mine={mine || undefined}
      data-shown={shown || undefined}
      onLoadedData={() => setShown(true)}
    />
  );
}

function Buttons({ name, mine, mic, cam, onMic, onCam, centre, onSize, onSized }: CircleProps & {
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
        type="button" className="sang-circle-button" data-at="size"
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
        type="button" className="sang-circle-button" data-at="mic" disabled={!mine && !mic} onClick={onMic}
        aria-label={mine ? (mic ? 'Mute yourself' : 'Turn your mic on') : mic ? `Mute ${name} for everyone` : `${name}’s mic is off`}
        title={mine ? (mic ? 'Mute yourself' : 'Turn your mic on') : mic ? 'Mute for everyone' : 'Only they can turn it back on'}
      >
        {mic ? <Mic /> : <MicOff />}
      </button>
      <button
        type="button" className="sang-circle-button" data-at="cam" disabled={!mine && !cam} onClick={onCam}
        aria-label={mine ? (cam ? 'Turn your camera off' : 'Turn your camera on') : cam ? `Turn off ${name}’s camera for everyone` : `${name}’s camera is off`}
        title={mine ? (cam ? 'Turn your camera off' : 'Turn your camera on') : cam ? 'Turn their camera off for everyone' : 'Only they can turn it back on'}
      >
        {cam ? <Video /> : <VideoOff />}
      </button>
    </>
  );
}
