// Faces and room patterns, drawn on the device from the name alone: the same name looks the same
// everywhere, offline too, and no picture is loaded. This file is its own piece of the app
// (see ../avatars.ts), because its shapes are heavier than most pages.
import { Avatar, Style, type StyleDefinition } from '@dicebear/core';
import glyphs from '@dicebear/styles/glyphs.json';
import pattern from './room-pattern.json';

const faces = new Style(glyphs as unknown as StyleDefinition);
const rooms = new Style(pattern as unknown as StyleDefinition);

export const draw = (kind: 'face' | 'room', seed: string): string =>
  new Avatar(kind === 'face' ? faces : rooms, { seed }).toDataUri();
