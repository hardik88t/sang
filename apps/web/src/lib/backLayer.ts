// The phone's Back closes what's open over a room (upright fullscreen, the
// queue, Add videos) before it leaves the room. Each open layer holds one
// history entry with the same address; Back takes one off and closes the
// newest layer.
import { useEffect, useRef } from 'react';

type Layer = { close: () => void };
const layers: Layer[] = [];
let extra = 0;         // entries whose layer closed some other way
let skip = 0;          // our own steps back, not a press of Back
let listening = false;
let timer = 0;

const ours = () => Boolean((window.history.state as { sangLayer?: boolean } | null)?.sangLayer);

function onPop() {
  if (skip) { skip--; return; }
  layers.pop()?.close();
}

// Closed by a tap or a drag: take the unused entries off, all in one step (two
// quick steps back can count as one).
function tidy() {
  const n = extra;
  extra = 0;
  if (!n || !ours()) return;
  skip++;
  window.history.go(-n);
}

/** Open a layer. The answer closes it: `false` when the page itself has moved on. */
export function openLayer(close: () => void) {
  if (!listening) { listening = true; window.addEventListener('popstate', onPop); }
  const layer = { close };
  layers.push(layer);
  // One layer swapped for another keeps the entry it had.
  if (extra) extra--;
  else window.history.pushState({ ...(window.history.state || {}), sangLayer: true }, '');
  return (stepBack = true) => {
    const at = layers.indexOf(layer);
    if (at < 0) return;                       // Back closed it already
    layers.splice(at, 1);
    if (!stepBack) return;
    extra++;
    window.clearTimeout(timer);
    timer = window.setTimeout(tidy, 0);
  };
}

export function useBackLayer(open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const path = window.location.pathname;
    const done = openLayer(() => latest.current());
    return () => done(window.location.pathname === path);
  }, [open]);
}
