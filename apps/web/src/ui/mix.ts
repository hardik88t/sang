import { type Hole, pieces, type Word } from '@sang/words';
import { createElement, Fragment, type ReactNode } from 'react';

/** `t` for a text with something drawn in the middle of it: a time that goes on, a name in bold. */
export const mix = <const T extends Word>(text: T, holes: Record<Hole<T>, ReactNode>) =>
  createElement(Fragment, null, ...pieces<T, ReactNode>(text, holes));
