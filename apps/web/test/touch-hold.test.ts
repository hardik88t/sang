import { describe, expect, it, vi } from 'vitest';
import { blocksHoldMenu, fromTouch, HOLD_MENU_OK, installTouchHold } from '../src/ui/gestures/touch-hold.ts';

// An element that is, or sits inside, something matching one of `kinds`.
const el = (...kinds: string[]) => ({
  closest: (sel: string) => (kinds.some((k) => sel.split(', ').includes(k)) ? {} : null),
});

describe('holding a finger on something', () => {
  it('never opens the browser popup on the film, cards, buttons or links inside Sang [Q-407]', () => {
    expect(blocksHoldMenu({ pointerType: 'touch', target: el() }, 0)).toBe(true);
    expect(blocksHoldMenu({ pointerType: 'pen', target: el() }, 0)).toBe(true);
  });

  it('leaves a mouse’s right-click alone [Q-408]', () => {
    expect(blocksHoldMenu({ pointerType: 'mouse', target: el() }, 0)).toBe(false);
    expect(blocksHoldMenu({ pointerType: 'mouse', target: el() }, Date.now())).toBe(false);
  });

  it('keeps it for typing boxes, chat text and links that leave Sang [Q-409]', () => {
    for (const kind of [
      'textarea',
      'input[type="url"]',
      'input:not([type])',
      'a[target="_blank"]',
      '[data-hold-menu]',
    ]) {
      expect(HOLD_MENU_OK.split(', ')).toContain(kind);
      expect(blocksHoldMenu({ pointerType: 'touch', target: el(kind) }, 0)).toBe(false);
    }
    expect(HOLD_MENU_OK).not.toContain('range'); // the seek bar is an input too
  });

  it('goes by the last touch in a browser that doesn’t say what opened the menu [Q-410]', () => {
    expect(fromTouch({ target: null }, 1000, 1500)).toBe(true);
    expect(fromTouch({ target: null }, 1000, 9000)).toBe(false);
    expect(fromTouch({ pointerType: '', target: null }, 0, 1500)).toBe(false);
  });

  it('works on text inside an element [Q-411]', () => {
    expect(blocksHoldMenu({ pointerType: 'touch', target: { parentElement: el('[data-hold-menu]') } }, 0)).toBe(false);
    expect(blocksHoldMenu({ pointerType: 'touch', target: { parentElement: el() } }, 0)).toBe(true);
  });

  it('stops only the popup: Sang’s own holds still get the event [Q-412]', () => {
    const doc = new EventTarget();
    const off = installTouchHold(doc as unknown as Document);
    let own = 0;
    doc.addEventListener('contextmenu', () => {
      own++;
    });
    const menu = (pointerType: string) => {
      const e = new Event('contextmenu', { cancelable: true });
      Object.defineProperty(e, 'pointerType', { value: pointerType });
      Object.defineProperty(e, 'target', { value: el() });
      doc.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(menu('touch')).toBe(true);
    expect(menu('mouse')).toBe(false);
    expect(own).toBe(2);
    off();
    expect(menu('touch')).toBe(false);
  });

  it('a link or a picture isn’t dragged off the page; selected words are, and a link that leaves Sang', () => {
    class Element extends EventTarget {
      own: string;
      constructor(own = '') {
        super();
        this.own = own;
      }
      closest = (sel: string) => (sel === this.own ? this : null);
    }
    vi.stubGlobal('Element', Element);
    const doc = new EventTarget();
    const off = installTouchHold(doc as unknown as Document);
    const drag = (target: unknown) => {
      const e = new Event('dragstart', { cancelable: true });
      Object.defineProperty(e, 'target', { value: target });
      doc.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(drag(new Element())).toBe(true);
    expect(drag(new Element('a[target="_blank"]'))).toBe(false);
    expect(drag({ nodeType: 3 })).toBe(false);
    off();
    expect(drag(new Element())).toBe(false);
    vi.unstubAllGlobals();
  });
});
