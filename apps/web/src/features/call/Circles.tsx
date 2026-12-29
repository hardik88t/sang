import type { CallSession } from '@sang/call/client';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Circle } from './Circle';
import { keepPlace, placeKeys, readPlace, spots, type Box, type Place, type Size } from './places';
import './circles.css';

export interface CirclesProps {
  call: CallSession;
  /** Your own name, and the name of anyone in the call by their id. */
  me: string;
  nameOf: (id: string) => string;
  avatar: (name: string) => ReactNode;
  /** The film's box; null while it isn't on the page. */
  player: HTMLElement | null;
  /** The film is in the mini player: the circles stay where they were, over the whole app. */
  mini: boolean;
}

/**
 * Everyone in the call as a circle over the film, anywhere on the screen. Others in the
 * order they joined, you last. One at a time shows its buttons.
 */
export function Circles({ call, me, nameOf, avatar, player, mini }: CirclesProps) {
  const self = useSyncExternalStore(call.self.subscribe, call.self.get);
  const others = useSyncExternalStore(call.others.subscribe, call.others.get);
  const speaking = useSyncExternalStore(call.speaking.subscribe, call.speaking.get);
  const { film, win } = useScene(self.inCall ? player : null);
  const corner = useRef<Box | null>(null);
  if (film && !mini) corner.current = film;
  const [picked, setPicked] = usePicked(`${self.inCall} ${mini}`);
  const [places, setPlaces] = useState<ReadonlyMap<string, Place>>(new Map());
  if (!self.inCall) return null;

  const names = others.map((o) => nameOf(o.id) || 'Friend');
  const keys = [...placeKeys(names), 'me'];
  const where = spots(keys.map((key) => places.get(key) ?? readPlace(key)), win, corner.current, mini ? null : film);
  const at = (i: number) => {
    const key = keys[i]!;
    return {
      spot: where[i]!,
      picked: picked === key,
      onPick: () => setPicked((was) => (was === key ? null : key)),
      onPlace: (place: Place) => {
        keepPlace(key, place);
        setPlaces((was) => new Map(was).set(key, place));
      },
    };
  };

  return (
    <div className="sang-circles" data-mini={mini || undefined} role="group" aria-label="In the call">
      {others.map((o, i) => (
        <Circle
          key={`${o.id} ${o.n}`} {...at(i)}
          name={names[i]!} mine={false} avatar={avatar(names[i]!)}
          mic={o.mic} cam={o.cam} micOffBy={o.micOffBy ?? null} video={o.video}
          connecting={o.link !== 'on'} speaking={speaking.has(o.id) && !self.deaf} live={false}
          onMic={() => call.turnOff(o.id, 'mic')} onCam={() => call.turnOff(o.id, 'cam')} onTalk={() => {}}
        />
      ))}
      <Circle
        key="me" {...at(others.length)}
        name={me} mine avatar={avatar(me)}
        mic={self.mic} cam={self.cam} micOffBy={null} video={self.video}
        connecting={false} speaking={false} live={self.talking}
        onMic={() => void call.toggleMic()} onCam={() => void call.toggleCam()} onTalk={(on) => void call.talk(on)}
      />
    </div>
  );
}

/** Whose buttons are out. A press anywhere else, Escape, or a new `scene` puts them away. */
function usePicked(scene: string) {
  const [picked, setPicked] = useState<string | null>(null);
  const [was, setWas] = useState(scene);
  if (was !== scene) {
    setWas(scene);
    setPicked(null);
  }
  useEffect(() => {
    if (!picked) return;
    const down = (e: PointerEvent) => { if (!(e.target as Element | null)?.closest('[data-call-circle]')) setPicked(null); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicked(null); };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key);
    };
  }, [picked]);
  return [picked, setPicked] as const;
}

interface Scene { film: Box | null; win: Size }

/** Where the film is in the window, and how big that is, looked at once a frame at most. */
function useScene(el: HTMLElement | null): Scene {
  const [scene, setScene] = useState<Scene>(() => look(el));
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = look(el);
      setScene((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    const soon = () => { frame ||= requestAnimationFrame(measure); };
    measure();
    const sizes = new ResizeObserver(soon);
    if (el) sizes.observe(el);
    window.addEventListener('resize', soon);
    window.addEventListener('scroll', soon, { passive: true, capture: true });
    document.addEventListener('fullscreenchange', soon);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      window.removeEventListener('resize', soon);
      window.removeEventListener('scroll', soon, true);
      document.removeEventListener('fullscreenchange', soon);
    };
  }, [el]);
  return scene;
}

function look(el: HTMLElement | null): Scene {
  const r = el?.getBoundingClientRect();
  return {
    film: r && r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null,
    win: { w: innerWidth, h: innerHeight },
  };
}
