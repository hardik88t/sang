import { useEffect, useState } from 'react';

/** Nobody touched the circles for this long: the buttons go by themselves. */
export const AWAY_MS = 3000;

const onCircle = (e: Event) => Boolean((e.target as Element | null)?.closest?.('[data-call-circle]'));

/**
 * Whose buttons are out. A press anywhere else, Escape, a new `scene`, leaving Sang, or a while without a touch puts
 * them away. Brought by keys or a screen reader they wait: whoever uses those is still on the way to them.
 */
export function usePicked(scene: string) {
  const [picked, setPicked] = useState<{ key: string; byKeys: boolean } | null>(null);
  const [was, setWas] = useState(scene);
  if (was !== scene) {
    setWas(scene);
    setPicked(null);
  }
  useEffect(() => {
    if (!picked) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isHeld = false; // dragged, resized, or held to talk
    let byKeys = picked.byKeys;
    const away = () => setPicked(null);
    const again = () => {
      clearTimeout(timer);
      if (!isHeld && !byKeys) timer = setTimeout(away, AWAY_MS);
    };
    const down = (e: PointerEvent) => {
      if (!onCircle(e)) return away();
      isHeld = true;
      byKeys = false;
      again();
    };
    const up = () => {
      if (!isHeld) return;
      isHeld = false;
      again();
    };
    const move = (e: Event) => onCircle(e) && again();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return away();
      if (!onCircle(e)) return;
      byKeys = true;
      again();
    };
    again();
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('wheel', move, { capture: true, passive: true });
    document.addEventListener('keydown', key, true);
    // On the way to the small window over other apps, before the app says that it is one.
    window.addEventListener('blur', away);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('wheel', move, true);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', away);
    };
  }, [picked]);
  return {
    picked: picked?.key ?? null,
    pick: (key: string, byKeys: boolean) => setPicked((now) => (now?.key === key ? null : { key, byKeys })),
  };
}
