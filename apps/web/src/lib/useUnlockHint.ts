import { useCallback, useEffect, useRef, useState } from 'react';

const SHOWN_MS = 2000;

/** "Tap to unlock" on a locked player: shown for 2 seconds from the latest tap. */
export function useUnlockHint() {
  const [shown, setShown] = useState(false);
  const timer = useRef(0);
  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setShown(false);
  }, []);
  const show = useCallback(() => {
    window.clearTimeout(timer.current);
    setShown(true);
    timer.current = window.setTimeout(() => setShown(false), SHOWN_MS);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { shown, show, hide };
}
