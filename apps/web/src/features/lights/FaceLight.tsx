import type { Readable } from '@sang/kit';
import { useEffect, useMemo } from 'react';
import { native } from '@/app/native.ts';
import { useStore } from '@/app/useStore.ts';
import { own } from '../reactions/special.ts';
import { barsAround, type Picture } from './bars.ts';
import { EDGE } from './Lights.tsx';
import './lights.css';

/** The blank bars beside the picture, all of a soft warm white. Place it where `Lights` goes, in its stead. */
export function FaceBars({ player, picture }: { player: HTMLElement | null; picture: Readable<Picture | null> }) {
  const at = useStore(picture);
  const bars = useMemo(
    () => (player && at ? barsAround({ w: player.clientWidth, h: player.clientHeight }, at) : []),
    [player, at],
  );
  return bars.map(({ fades, size }) => (
    <div key={fades} aria-hidden="true" className="sang-face-bar" data-at={fades} style={{ [EDGE[fades]]: size }} />
  ));
}

/** A thin ring of the same light around the whole screen, and in the app the screen as bright as it gets. */
export function FaceRing() {
  useEffect(() => {
    const { levels } = native();
    levels?.bright(true);
    return () => levels?.bright(false);
  }, []);
  return <div aria-hidden="true" className="sang-face-ring" />;
}

export const useFaceLight = () => useStore(own.light);
