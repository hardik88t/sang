// The phone's Back closes what's open over a page (a sheet, a menu, the queue,
// upright fullscreen) before it leaves the page. Each open layer holds one
// history entry with the same address; Back takes one off and closes the
// newest layer.
import { useEffect, useRef } from 'react';

type Layer = { close: () => void };
let layers: Layer[] = [];
let extra = 0;         // entries whose layer closed some other way
let skip = 0;          // our own steps back, not a press of Back
let listening = false;
let timer = 0;

const ours = () => Boolean((window.history.state as { sangLayer?: boolean } | null)?.sangLayer);

function onPop() {
  if (skip) skip--;
  else if (layers.length) { layers.pop()?.close(); return; }
  // An entry whose layer went when the page moved on: there's nothing to go back to.
  if (ours() && !layers.length) { skip++; window.history.go(-1); }
}

// Going to another page with a layer open: the page takes the layer's entry, so
// Back from there comes straight back here.
function listen() {
  listening = true;
  window.addEventListener('popstate', onPop);
  const push = window.history.pushState;
  window.history.pushState = function pushState(...args: Parameters<History['pushState']>) {
    if (!ours()) return push.apply(window.history, args);
    layers = [];
    extra = 0;
    return window.history.replaceState(...args);
  };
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

/** Open a layer. The answer closes it. */
export function openLayer(close: () => void) {
  if (!listening) listen();
  const layer = { close };
  layers.push(layer);
  // One layer swapped for another keeps the entry it had.
  if (extra) extra--;
  // The browser's own, not the router's: for the router nothing has moved, so
  // the page behind doesn't load again or jump to its top.
  else History.prototype.pushState.call(window.history, { ...(window.history.state || {}), sangLayer: true }, '');
  return () => {
    const at = layers.indexOf(layer);
    if (at < 0) return;                       // Back closed it, or the page has moved on
    layers.splice(at, 1);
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
    return openLayer(() => latest.current());
  }, [open]);
}
