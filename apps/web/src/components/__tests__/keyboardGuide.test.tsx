// The help for keeping a phone's keyboard off the video.
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { KeyboardGuide, KeyboardSpot } from '../KeyboardGuide';

const html = (el: React.ReactElement) => renderToString(el).replaceAll('<!-- -->', '');

describe('the keyboard guide', () => {
  it('shows the four steps in order, each with its own picture', () => {
    const page = html(<KeyboardGuide onClose={() => {}} onShowSpot={() => {}} />);
    const at = ['1. Tap the four squares', '2. Tap Floating', '3. Move it onto the chat', '4. Push it up a little'].map((t) => page.indexOf(t));
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(page.match(/viewBox="0 0 200 120"/g)).toHaveLength(4);
  });
  it('can be closed, and can mark the spot on the chat', () => {
    const page = html(<KeyboardGuide onClose={() => {}} onShowSpot={() => {}} />);
    expect(page).toContain('aria-label="Close"');
    expect(page).toContain('Show me where');
  });
  it('lets taps through the marked spot, all but its own button', () => {
    const spot = html(<KeyboardSpot onDone={() => {}} />);
    expect(spot).toMatch(/^<div class="pointer-events-none /);
    expect(spot).toMatch(/<button[^>]*class="pointer-events-auto [^>]*>Done</);
  });
});
