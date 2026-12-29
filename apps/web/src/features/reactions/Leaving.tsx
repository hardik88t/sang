import { type ReactNode, useEffect, useState } from 'react';

/** Keeps something on the page until it has moved out: `children(true)` meanwhile. */
export function Leaving({
  show,
  ms = 160,
  children,
}: {
  show: boolean;
  ms?: number;
  children: (leaving: boolean) => ReactNode;
}) {
  const [there, setThere] = useState(show);
  if (show && !there) setThere(true);
  useEffect(() => {
    if (show || !there) return;
    const timer = setTimeout(() => setThere(false), ms);
    return () => clearTimeout(timer);
  }, [show, there, ms]);
  return there ? children(!show) : null;
}
