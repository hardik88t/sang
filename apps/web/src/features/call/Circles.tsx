import type { CallSession } from '@sang/call/web';
import { t } from '@sang/words';
import { useEffect, useRef, useState } from 'react';
import { useStore } from '@/app/useStore.ts';
import { Circle } from './Circle.tsx';
import { type Box, keepPlace, type Place, placeKeys, readPlace, type Size, smallSpots, spots } from './places.ts';
import './circles.css';

export interface CirclesProps {
  call: CallSession;
  /** Your own name, and the name of anyone in the call by their id. */
  me: string;
  nameOf: (id: string) => string;
  /** The film's box; null while it isn't on the page. */
  player: HTMLElement | null;
  /** The film is in the mini player: the circles stay over the whole app. */
  mini: boolean;
  /** All there is, in the app's small window: with the film, or without one. */
  alone: 'film' | 'faces' | null;
}

/** Where your own circle is kept, apart from anyone's name. */
const MINE = 'me';

/**
 * Everyone in the call as a circle over the film, anywhere on the screen. Others in the
 * order they joined, you last. One at a time shows its buttons.
 */
export function Circles({ call, me, nameOf, player, mini, alone }: CirclesProps) {
  const self = useStore(call.self);
  const others = useStore(call.others);
  const speaking = useStore(call.speaking);
  const { film, win } = useScene(self.inCall ? player : null);
  const corner = useRef<Box | null>(null);
  if (film && !mini && !alone) corner.current = film;
  const [picked, setPicked] = usePicked(`${self.inCall} ${mini}`);
  const [places, setPlaces] = useState<ReadonlyMap<string, Place>>(new Map());
  if (!self.inCall) return null;

  const names = others.map((o) => nameOf(o.id) || t('Friend'));
  const keys = [...placeKeys(names), MINE];
  const where = alone
    ? smallSpots(keys.length, win, alone)
    : spots(
        keys.map((key) => places.get(key) ?? readPlace(key)),
        win,
        corner.current,
        mini ? null : film,
        mini ? film : null,
      );
  const [mine, ...theirs] = where
    .map((spot, i) => {
      const key = keys[i] ?? MINE;
      return {
        spot,
        picked: picked === key,
        onPick: () => setPicked((was) => (was === key ? null : key)),
        onPlace: (place: Place) => {
          keepPlace(key, place);
          setPlaces((was) => new Map(was).set(key, place));
        },
      };
    })
    .reverse();
  if (!mine) return null;

  return (
    <section className="sang-circles" data-mini={mini || undefined} aria-label={t('In the call')}>
      {theirs.reverse().map((at, i) => {
        const [o, name] = [others[i], names[i]];
        if (!o || !name) return null;
        return (
          <Circle
            key={`${o.id} ${o.n}`}
            {...at}
            name={name}
            mine={false}
            mic={o.mic}
            cam={o.cam}
            micOffBy={o.micOffBy ?? null}
            video={o.video}
            connecting={o.link !== 'on' && o.link !== 'room'}
            onlyVoice={o.link === 'room'}
            speaking={speaking.has(o.id) && !self.deaf}
            live={false}
            onMic={() => call.turnOff(o.id, 'mic')}
            onCam={() => call.turnOff(o.id, 'cam')}
            onTalk={() => {}}
          />
        );
      })}
      <Circle
        key={MINE}
        {...mine}
        name={me}
        mine
        mic={self.mic}
        cam={self.cam}
        micOffBy={null}
        video={self.video}
        connecting={false}
        onlyVoice={false}
        speaking={false}
        live={self.talking}
        onMic={() => void call.toggle('mic')}
        onCam={() => void call.toggle('cam')}
        onTalk={(on) => void call.talk(on)}
      />
    </section>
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
    const down = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest('[data-call-circle]')) setPicked(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPicked(null);
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('keydown', key);
    };
  }, [picked]);
  return [picked, setPicked] as const;
}

interface Scene {
  film: Box | null;
  win: Size;
}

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
    const soon = () => {
      frame ||= requestAnimationFrame(measure);
    };
    measure();
    const sizes = new ResizeObserver(soon);
    if (el) sizes.observe(el);
    window.addEventListener('resize', soon);
    window.addEventListener('scroll', soon, { passive: true, capture: true });
    document.addEventListener('fullscreenchange', soon);
    // It slides when the chat comes up under it, and nothing says so before it has arrived.
    const slid = (e: Event) => el && (e.target as Element).contains(el) && soon();
    document.addEventListener('transitionend', slid);
    // Let go of, the small film slides to a corner.
    const letGo = async () => {
      const slides = document
        .getAnimations()
        .filter(({ effect }) => effect instanceof KeyframeEffect && el && effect.target?.contains(el));
      await Promise.allSettled(slides.map(({ finished }) => finished));
      soon();
    };
    window.addEventListener('pointerup', letGo);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      window.removeEventListener('resize', soon);
      window.removeEventListener('scroll', soon, true);
      document.removeEventListener('fullscreenchange', soon);
      document.removeEventListener('transitionend', slid);
      window.removeEventListener('pointerup', letGo);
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
